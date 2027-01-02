import Foundation
import Testing
@testable import BuzzKit

@MainActor @Suite struct Speaking {
    let fake = Fake(), folder = Folder(), microphone = SavedSound()
    let stoat = Destination.agent("stoat")

    init() {
        fake.on("/api/state") { _ in state() }
        fake.on("/voice") { _ in .json(["stt": true]) }
        fake.on("/voice/transcribe") { _ in .json(["text": " the dusk visits\n"]) }
    }

    private func open(_ timing: Timing = .fast, starts: Bool = true) -> Hub {
        let hub = hub(fake, timing, folder: folder.url)
        hub.dictation.recorder = microphone
        if starts { hub.start() }
        return hub
    }
    private var files: [String] {
        let place = folder.url.appending(path: "recordings").path
        return ((try? FileManager.default.contentsOfDirectory(atPath: place)) ?? []).sorted()
    }
    private var sent: [HubRequest] { fake.requests("/voice/transcribe") }

    @Test func keptSoundPlaysLocallyAndYieldsBeforeTheMicrophoneOpens() async throws {
        @MainActor final class Output: SpeechOutput {
            let microphone: SavedSound
            var played: [Data] = []
            var stoppedWhileOpen: Bool?
            init(_ microphone: SavedSound) { self.microphone = microphone }
            func play(_ audio: Data) async throws {
                played.append(audio)
                try await Task.sleep(for: .seconds(10))
            }
            func stop() { stoppedWhileOpen = microphone.isOpen }
        }

        fake.on("/voice/transcribe") { _ in .json(["detail": "Invalid recording"], status: 400) }
        let hub = open(), voice = hub.dictation, speaker = Output(microphone)
        await voice.start(for: stoat)
        voice.stop()
        await eventually { !voice.failed(for: stoat).isEmpty }
        let saved = try #require(voice.failed(for: stoat).first)
        voice.play(saved, on: speaker)
        await eventually { speaker.played.count == 1 }
        #expect(speaker.played == [SavedSound.sound] && hub.reader.recording == saved.id)
        #expect(sent.count == 1 && fake.requests("/voice/speak").isEmpty)
        await voice.start(for: stoat)
        #expect(speaker.stoppedWhileOpen == false && microphone.isOpen)
        voice.play(saved, on: speaker)
        #expect(hub.reader.recording == nil)
        voice.stop()
        voice.play(saved, on: speaker)
        await eventually { speaker.played.count == 2 }
        voice.delete(saved)
        voice.play(saved, on: speaker)
        #expect(hub.reader.recording == nil && voice.failed(for: stoat).allSatisfy { $0.id != saved.id })
        await hub.pause()
    }

    @Test func wordsGoToTheCursorAndNothingIsSent() async throws {
        let hub = open(), voice = hub.dictation
        hub.drafts[stoat].text = "Count today"
        voice.cursors[stoat] = 5
        await voice.start(for: stoat)
        #expect(microphone.isOpen && voice.current?.began != nil && voice.isBusy(for: stoat) && !voice.isBusy(for: .agent("otter")))
        #expect(files.count == 2) // the sound and its note, while the owner still speaks
        voice.stop()
        #expect(!microphone.isOpen && voice.isBusy(for: stoat))
        await eventually("the words") { !voice.isBusy(for: stoat) }
        #expect(hub.drafts[stoat] == Draft("Count the dusk visits today"))
        #expect(voice.placed?.cursor == 21 && voice.cursors[stoat] == 21)
        #expect(files.isEmpty && voice.recordings.isEmpty && fake.requests("/owner/send").isEmpty && hub.outbox.items.isEmpty)
        let request = try #require(sent.first)
        #expect(sent.count == 1 && request.body == SavedSound.sound && request.headers["Content-Type"] == "audio/aac" && request.headers["X-Recording-Try"] == "1" && request.timeout > 60)
        await hub.pause()
    }

    @Test func whereWordsGo() {
        func put(_ text: String, _ at: Int?) -> String {
            let (new, cursor) = Dictation.insert("x y", into: text, at: at), i = String.Index(utf16Offset: cursor, in: new)
            return new[..<i] + "|" + new[i...]
        }
        #expect(put("", nil) == "x y|" && put("a", nil) == "a x y|" && put("a ", nil) == "a x y|" && put("a\n", 2) == "a\nx y|")
        #expect(put("ab", 0) == "x y| ab" && put("ab", 1) == "a x y| b" && put("a b", 1) == "a x y| b" && put("ab", 99) == "ab x y|" && put("ab", -1) == "ab x y|")
        #expect(put("👩‍🌾b", 2) == "x y| 👩‍🌾b" && put("👩‍🌾b", 5) == "👩‍🌾 x y| b") // never inside an emoji
    }

    /// The hub does one recording at a time.
    @Test func aBusyHubIsNoFailure() async {
        let turns = Turns([429, 429, 429, 429, 429, 429, 429, 429])
        fake.on("/voice/transcribe") { _ in turns.next() ?? .json(["text": "ok"]) }
        var timing = Timing.fast
        timing.hubBusy = .milliseconds(5)
        let hub = open(timing), voice = hub.dictation
        await voice.start(for: stoat)
        voice.stop()
        for _ in 0..<5 { #expect(voice.recordings.first.map { $0.state == .waiting && $0.problem == nil } ?? true); try? await Task.sleep(for: .milliseconds(4)) }
        await eventually("its turn") { hub.drafts[stoat].text == "ok" }
        #expect(sent.count == 9 && sent.allSatisfy { $0.headers["X-Recording-Try"] == "1" })
        await hub.pause()
    }

    @Test func oneAtATimeInOrder() async {
        let gate = AsyncStream<Void>.makeStream(), most = Turns([])
        fake.on("/voice/transcribe") { request in
            most.enter()
            for await _ in gate.stream { break }
            most.leave()
            return .json(["text": "\(request.headers["X-Recording-Ms"]!.isEmpty ? "" : "w")"])
        }
        let hub = open(), voice = hub.dictation, otter = Destination.agent("otter")
        for place in [stoat, otter, .agent("newt")] { await voice.start(for: place); voice.stop() }
        #expect(voice.recordings.map(\.destination) == [stoat, otter, .agent("newt")])
        await eventually("on its way") { sent.count == 1 }
        gate.continuation.yield()
        await eventually("the next") { sent.count == 2 }
        #expect(hub.drafts[stoat].text == "w" && hub.drafts[otter].text == "")
        gate.continuation.yield(); await eventually("the last") { sent.count == 3 }
        #expect(hub.drafts[otter].text == "w" && hub.drafts[.agent("newt")].text == "") // oldest first
        gate.continuation.yield()
        await eventually("all") { voice.recordings.isEmpty }
        #expect(hub.drafts[stoat].text == "w" && hub.drafts[.agent("newt")].text == "w" && most.most == 1)
        await hub.pause()
    }

    @Test func aFailedOneIsKeptAndTriedAgain() async throws {
        fake.on("/voice/transcribe") { _ in throw HubError.offline }
        let hub = open(), voice = hub.dictation
        await voice.start(for: stoat)
        voice.stop()
        await eventually("failed") { voice.recordings.first?.state == .failed }
        #expect(voice.recordings[0].goesOn && voice.recordings[0].problem == "This device has no network." && !voice.isBusy(for: stoat))
        // Typing and sending go on meanwhile.
        hub.drafts[stoat].text = "Typed"
        // `fast` has one wait, so the second try is the last one by itself.
        await eventually("it rests") { voice.recordings.first?.goesOn == false }
        try await Task.sleep(for: .milliseconds(60))
        #expect(sent.count == 2 && files.count == 2)
        fake.on("/voice/transcribe") { _ in .json(["text": "and said"]) }
        voice.tryAgain(voice.recordings[0])
        #expect(voice.isBusy(for: stoat))
        await eventually("the words") { hub.drafts[stoat].text == "Typed and said" }
        #expect(files.isEmpty)
        await hub.pause()
    }

    /// No need to wait a minute when the hub is back after two seconds.
    @Test func itGoesOnWhenTheHubAnswersAgain() async {
        fake.on("/voice/transcribe") { _ in .json(["detail": ["error": "speech to text is not running"]], status: 503) }
        var timing = Timing.fast
        timing.retries = [.seconds(999)]
        let hub = open(timing), voice = hub.dictation
        await eventually("live") { hub.connection == .live } // the first answer wakes it too
        await voice.start(for: stoat)
        voice.stop()
        await eventually("failed") { voice.recordings.first?.state == .failed }
        #expect(voice.recordings[0].goesOn) // the hub's own words, but no final no
        fake.on("/api/state") { _ in throw HubError.noAnswer }
        await eventually("away") { if case .away = hub.connection { true } else { false } }
        #expect(sent.count == 1)
        fake.on("/voice/transcribe") { _ in .json(["text": "back"]) }
        fake.on("/api/state") { _ in state() }
        await eventually("the words") { hub.drafts[stoat].text == "back" }
        await hub.pause()
    }

    @Test func aRestingOneGoesOnWhenTheAppComesBack() async {
        fake.on("/voice/transcribe") { _ in HubReply(status: 200, body: Data("<html>login".utf8)) }
        var hub = open()
        await hub.dictation.start(for: stoat)
        hub.dictation.stop()
        await eventually("it rests") { hub.dictation.recordings.first?.rests == true }
        await hub.pause()
        fake.on("/voice/transcribe") { _ in .json(["text": "here"]) }
        hub = open() // the app was ended and opened again
        #expect(!hub.dictation.isBusy(for: stoat))
        await eventually("the words") { hub.drafts[stoat].text == "here" }
        await hub.pause()
    }

    @Test func whatIsNotTriedAgain() async throws {
        let hub = open(), voice = hub.dictation
        fake.on("/voice/transcribe") { _ in .json(["detail": ["error": "recording too large"]], status: 413) }
        await voice.start(for: stoat)
        voice.stop()
        await eventually("refused") { voice.recordings.first?.problem == "recording too large" }
        fake.on("/voice/transcribe") { _ in .json(["text": "  "]) }
        await voice.start(for: stoat)
        voice.stop()
        await eventually("silence") { voice.recordings.last?.problem == "No speech was heard." }
        #expect(voice.recordings.allSatisfy { !$0.goesOn && !$0.rests } && hub.drafts[stoat] == Draft())
        try await Task.sleep(for: .milliseconds(60))
        #expect(sent.count == 2)
        voice.delete(voice.recordings[0])
        voice.delete(voice.recordings[0])
        #expect(files.isEmpty)
        await hub.pause()
    }

    /// The app ends, or goes to the back, while the owner speaks.
    @Test func whatWasSaidUntilThenIsKept() async {
        var hub: Hub? = open(.still)
        await hub!.dictation.start(for: stoat)
        hub = nil // ended by iOS: no stop
        #expect(files.count == 2)
        hub = open(.still, starts: false)
        #expect(hub!.dictation.recordings.map(\.state) == [.waiting] && sent.isEmpty)
        hub!.start()
        await eventually("the words") { hub!.drafts[stoat].text == "the dusk visits" }

        await hub!.dictation.start(for: stoat)
        await hub!.pause()
        #expect(!microphone.isOpen)
        await hub!.dictation.finish() // the moment that iOS gives
        #expect(hub!.drafts[stoat].text == "the dusk visits the dusk visits" && sent.count == 2)
        hub!.start()

        // A call comes in, and the field goes away.
        await hub!.dictation.start(for: stoat)
        microphone.ended?()
        #expect(hub!.dictation.current == nil && hub!.dictation.recordings.count == 1)
        await eventually("heard") { hub!.dictation.recordings.isEmpty }
        await hub!.dictation.start(for: stoat)
        hub!.dictation.leave(.agent("otter"))
        #expect(microphone.isOpen)
        hub!.dictation.leave(stoat)
        #expect(!microphone.isOpen && hub!.dictation.recordings.count == 1)
        await hub!.pause()
    }

    /// A pause cuts the request: that says nothing about the hub.
    @Test func aRequestThatAPauseCutIsNotATry() async {
        let gate = AsyncStream<Void>.makeStream()
        fake.on("/voice/transcribe") { _ in for await _ in gate.stream { break }; throw HubError.noAnswer }
        let hub = open(.still), voice = hub.dictation
        await voice.start(for: stoat)
        voice.stop()
        await eventually("on its way") { sent.count == 1 }
        await hub.pause()
        gate.continuation.yield()
        await voice.finish()
        #expect(voice.recordings[0].tries == 0 && voice.recordings[0].state == .waiting && sent.count == 1)

        // The same for one that the pause itself ended.
        voice.delete(voice.recordings[0])
        hub.start()
        await voice.start(for: stoat)
        await hub.pause()
        await eventually("on its way") { sent.count == 2 }
        gate.continuation.yield()
        await voice.finish()
        #expect(voice.recordings[0].tries == 0 && voice.recordings[0].state == .waiting)
    }

    /// One recording never becomes two texts.
    @Test func theAppEndsWhileTheWordsGoIn() async throws {
        var hub = open(.still)
        await hub.dictation.start(for: stoat)
        hub.dictation.stop()
        var note = hub.dictation.recordings[0]
        await eventually("the words") { hub.dictation.recordings.isEmpty }
        await hub.pause()
        // As if it ended after the draft was saved, before the recording was deleted.
        let storage = Storage(folder: folder.url.appending(path: "recordings"))
        note.words = "the dusk visits"
        try storage.write(note, note.id + ".json")
        var draft = hub.drafts[stoat]
        draft.heard = [note.id]
        hub.drafts[stoat] = draft
        hub = open(.still)
        #expect(hub.drafts[stoat] == Draft("the dusk visits") && hub.dictation.recordings.isEmpty && files.isEmpty && sent.count == 1)
        await hub.pause()

        // Before the draft was saved: they still go in, without a second request.
        note.words = "once"
        try storage.write(note, note.id + ".json")
        hub = open(.still)
        #expect(hub.drafts[stoat] == Draft("the dusk visits once") && files.isEmpty && sent.count == 1)
        await hub.pause()
    }

    @Test func aDraftThatCannotBeSaved() async throws {
        let hub = open(.still), voice = hub.dictation, drafts = folder.url.appending(path: "drafts")
        await eventually("live") { hub.connection == .live }
        try Data().write(to: drafts) // a file where the folder should be
        await voice.start(for: stoat)
        voice.stop()
        await eventually("in the field") { hub.drafts[stoat].text == "the dusk visits" }
        #expect(hub.drafts.problem != nil && voice.recordings.count == 1 && files.count == 2) // the sound stays
        #expect(!voice.isBusy(for: stoat)) // the words are in the field, so it can be sent
        try FileManager.default.removeItem(at: drafts)
        voice.wake()
        #expect(hub.drafts[stoat] == Draft("the dusk visits") && hub.drafts.problem == nil && files.isEmpty)

        // The owner sends the text before the recording is gone: it does not come again.
        try FileManager.default.removeItem(at: drafts)
        try Data().write(to: drafts)
        await voice.start(for: stoat)
        voice.stop()
        await eventually("in the field") { hub.drafts[stoat].text == "the dusk visits the dusk visits" }
        try FileManager.default.removeItem(at: drafts)
        try hub.send(stoat) // and the app may end right here
        #expect(hub.drafts[stoat] == Draft() && files.isEmpty && sent.count == 2)
        await hub.pause()
    }

    /// Found by a second reader: a good save of another draft is no news about this one.
    @Test func anotherDraftCannotClearTheOnlyCopyOfSpeech() async throws {
        let app = open(.still), place = folder.url.appending(path: "drafts").appending(path: stoat.fileName)
        await eventually("live") { app.connection == .live }
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true) // only this draft cannot be saved
        await app.dictation.start(for: stoat)
        app.dictation.stop()
        await eventually("in the field") { app.drafts[stoat].text == "the dusk visits" }
        app.drafts[.agent("otter")].text = "Other"
        app.dictation.wake()
        #expect(app.drafts.problem != nil && app.dictation.recordings.count == 1 && files.count == 2)
        // The other way round, too: this problem does not keep the sound of another draft.
        await app.dictation.start(for: .agent("otter"))
        app.dictation.stop()
        await eventually("the other one") { app.drafts[.agent("otter")] == Draft("Other the dusk visits") }
        #expect(app.dictation.recordings.map(\.destination) == [stoat] && files.count == 2)
        await app.pause()

        // The app ends here: the words come again from their note, without a new request.
        try FileManager.default.removeItem(at: place)
        let again = open(.still)
        await eventually("again") { again.drafts[stoat].text == "the dusk visits" }
        #expect(again.drafts.problem == nil && files.isEmpty && sent.count == 2)
        await again.pause()
    }

    /// The device has room again: the next good save takes the others along.
    @Test func aGoodSaveTriesTheOthersAgain() throws {
        let first = hub(fake, folder: folder.url), place = folder.url.appending(path: "drafts").appending(path: stoat.fileName)
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        first.drafts[stoat].text = "One"
        first.drafts[.agent("otter")].text = "Two"
        #expect(first.drafts.problem != nil && !first.drafts.isSaved(stoat) && first.drafts.isSaved(.agent("otter")))
        try FileManager.default.removeItem(at: place)
        first.drafts[.agent("otter")].text = "Two!"
        #expect(first.drafts.problem == nil && first.drafts.isSaved(stoat))
        #expect(hub(fake, folder: folder.url).drafts[stoat] == Draft("One"))
    }

    /// A note that cannot be read now, for example while the phone is locked.
    @Test func aSoundWithAnUnreadableNoteStays() async throws {
        let place = folder.url.appending(path: "recordings")
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        // The id begins with its time; an older version had none in it.
        let new = FileStore.newID(), old = FileStore.newID(.now.addingTimeInterval(-8 * 86400)), without = UUID().uuidString
        for id in [new, old, without] {
            try SavedSound.sound.write(to: place.appending(path: id + ".aac"))
            try Data("{".utf8).write(to: place.appending(path: id + ".json"))
        }
        _ = hub(fake, folder: folder.url)
        #expect(Set(files) == [new + ".aac", new + ".json", without + ".aac", without + ".json"])
    }

    /// Two for one field, and the draft cannot be saved: both sounds stay.
    @Test func twoThatCannotBeSaved() async throws {
        var hub = open(.still)
        let drafts = folder.url.appending(path: "drafts")
        await eventually("live") { hub.connection == .live }
        try Data().write(to: drafts)
        for _ in 0..<2 { await hub.dictation.start(for: stoat); hub.dictation.stop() }
        await eventually("both in the field") { hub.drafts[stoat].text == "the dusk visits the dusk visits" }
        hub.dictation.wake()
        #expect(hub.drafts.problem != nil && hub.dictation.recordings.count == 2 && files.count == 4)
        await hub.pause()

        // Typing saves the draft, and the app ends before the sounds are deleted.
        try FileManager.default.removeItem(at: drafts)
        hub.drafts[stoat].text += "!"
        #expect(hub.drafts.problem == nil && files.count == 4)
        hub = open(.still)
        #expect(hub.drafts[stoat] == Draft("the dusk visits the dusk visits!") && files.isEmpty && sent.count == 2)
        await hub.pause()
    }

    @Test func noMicrophone() async {
        let hub = open(), voice = hub.dictation
        microphone.problem = .denied
        await voice.start(for: stoat)
        #expect(voice.problem?.why == .denied && voice.problem?.destination == stoat && voice.current == nil && files.isEmpty)
        microphone.problem = nil
        microphone.sound = Data()
        await voice.start(for: stoat)
        #expect(voice.problem == nil)
        await voice.start(for: .agent("otter"))
        #expect(voice.problem?.why == .busy && voice.current?.destination == stoat)
        voice.stop()
        #expect(voice.problem?.why == .nothingHeard && files.isEmpty && sent.isEmpty)
        await hub.pause()
    }

    /// The owner leaves while the phone asks for the microphone.
    @Test func aLateYes() async {
        let hub = open(), voice = hub.dictation, answer = AsyncStream<Void>.makeStream()
        microphone.asks = answer.stream
        let opening = Task { await voice.start(for: stoat) }
        await eventually("asked") { voice.isRecording(for: stoat) }
        #expect(voice.current?.began == nil)
        voice.leave(stoat)
        answer.continuation.yield()
        await opening.value
        #expect(!microphone.isOpen && voice.current == nil && voice.recordings.isEmpty && files.isEmpty)
        await hub.pause()
    }

    @Test func itEndsByItself() async {
        var timing = Timing.still
        timing.longestRecording = .milliseconds(30)
        let hub = open(timing)
        await hub.dictation.start(for: stoat)
        await eventually("the words") { hub.drafts[stoat].text == "the dusk visits" }
        #expect(!microphone.isOpen)
        await hub.pause()
    }

    @Test func whatTheHubOffers() async {
        let hub = open(.still), voice = hub.dictation
        #expect(voice.isOffered) // not known yet
        fake.on("/voice") { _ in .json(["stt": false]) }
        await voice.look()
        #expect(voice.isOffered && voice.offer?.tts == false)
        await voice.start(for: stoat)
        #expect(voice.problem?.why == .hubCannot && !microphone.isOpen)
        fake.on("/voice") { _ in .json(["detail": "Not Found"], status: 404) }
        await voice.start(for: stoat)
        #expect(!voice.isOffered)
        voice.recorder = nil
        #expect(!hubWithout().dictation.isOffered)
        await hub.pause()
    }
    private func hubWithout() -> Hub { hub(fake) }

    @Test func anAnswerKeepsItsQuestion() async throws {
        let hub = open(.still), voice = hub.dictation
        let asked = Message(id: 9, from: "stoat", "Dusk too?")
        hub.take(Snapshot(agents: [Agent(id: "stoat")], questions: [Question(agent: "stoat", text: "Dusk too?", message: asked, taskIDs: [], listed: 7)]))
        let place = Destination.answer(agent: "stoat", message: 9)
        await voice.start(for: place)
        voice.stop()
        hub.take(Snapshot(agents: [Agent(id: "stoat")]))
        await eventually("the words") { hub.drafts[place].text == "the dusk visits" }
        #expect(hub.answerCards.first?.originalText == "Dusk too?")
        await hub.pause()
    }

    @Test func oldOnesGo() async throws {
        let storage = Storage(folder: folder.url.appending(path: "recordings"))
        var old = Recording(id: "old", for: Receiver(stoat), date: .now.addingTimeInterval(-8 * 86400))
        old.state = .failed
        try storage.write(old, "old.json")
        try SavedSound.sound.write(to: storage.folder!.appending(path: "old.aac"))
        try SavedSound.sound.write(to: storage.folder!.appending(path: "nobody.aac"))
        let hub = open(.still)
        #expect(files.isEmpty)
        await hub.pause()
    }
}

/// Send while the owner speaks, or while the words are still to come (#1390).
@MainActor @Suite struct SendingWhileSpeaking {
    let fake = Fake(), folder = Folder(), microphone = SavedSound(), gate = AsyncStream<Void>.makeStream()
    let stoat = Destination.agent("stoat")

    init() {
        fake.on("/api/state") { _ in state() }
        fake.on("/voice") { _ in .json(["stt": true]) }
        fake.on("/voice/transcribe") { [gate] _ in
            for await _ in gate.stream { break }
            return .json(["text": " the dusk visits\n"])
        }
        fake.on("/owner/send") { _ in .json(["ok": true, "status": "delivered"]) }
    }

    private func open(_ timing: Timing = .still) -> Hub {
        let hub = hub(fake, timing, folder: folder.url)
        hub.dictation.recorder = microphone
        hub.start()
        return hub
    }
    private func names(_ part: String) -> [String] {
        ((try? FileManager.default.contentsOfDirectory(atPath: folder.url.appending(path: part).path)) ?? []).sorted()
    }
    private func hear() { gate.continuation.yield() }
    private var sent: [String] { fake.requests("/owner/send").map { $0.json["content"] as? String ?? "?" } }
    private var asked: Int { fake.requests("/voice/transcribe").count }

    @Test func whileTheOwnerSpeaks() async throws {
        let hub = open(), voice = hub.dictation
        hub.drafts[stoat] = Draft("Count  today", replyTo: Message.Quote(id: 5, sender: "stoat", text: "What?"))
        voice.cursors[stoat] = 6
        await voice.start(for: stoat)
        let item = try hub.send(stoat)
        // At once: the field is free, and the text waits on the device.
        #expect(!microphone.isOpen && hub.drafts[stoat] == Draft() && voice.cursors[stoat] == nil && !voice.isBusy(for: stoat))
        #expect(item.state == .writingDown && hub.chat(with: "stoat").outgoing.map(\.id) == [item.id] && hub.recording(of: item)?.state == .waiting)
        #expect(names("outbox").count == 1 && names("recordings").count == 2 && sent.isEmpty)
        // The next one is written and sent meanwhile; it does not wait.
        hub.drafts[stoat].text = "Next"
        try hub.send(stoat)
        await eventually("the next") { sent == ["Next"] }
        hub.drafts[stoat].text = "Third"
        hear()
        await eventually("sent") { sent.count == 2 }
        #expect(sent[1] == "Count the dusk visits today")
        let request = fake.requests("/owner/send")[1]
        #expect(request.json["client_id"] as? String == item.id && request.json["reply_to"] as? Int == 5)
        await eventually("settled") { hub.outbox.items.allSatisfy { $0.state == .sent } }
        #expect(hub.drafts[stoat] == Draft("Third") && names("outbox").isEmpty && names("recordings").isEmpty && asked == 1 && voice.placed == nil)
        await hub.pause()
    }

    /// After Stop, with an empty field. The hub fails once in between.
    @Test func whileTheWordsAreWrittenDown() async throws {
        let hub = open(.fast), voice = hub.dictation
        fake.on("/voice/transcribe") { [gate] request in
            for await _ in gate.stream { break }
            return request.headers["X-Recording-Try"] == "1" ? .json(["detail": ["error": "down"]], status: 503) : .json(["text": "Said"])
        }
        await voice.start(for: stoat)
        voice.stop()
        await eventually("on its way") { asked == 1 }
        let item = try hub.send(stoat)
        #expect(item.text == "" && !voice.isBusy(for: stoat))
        #expect(throws: Hub.SendProblem.empty) { try hub.send(stoat) } // a second tap
        // The owner speaks again at once: that is for the next message.
        await voice.start(for: stoat)
        hear()
        await eventually("tried again") { asked == 2 }
        #expect(sent.isEmpty && voice.failed(for: stoat).isEmpty)
        hear()
        await eventually("sent") { sent == ["Said"] }
        voice.stop()
        await eventually("the next") { asked == 3 }
        hear()
        await eventually("tried again") { asked == 4 }
        hear()
        await eventually("in the field") { hub.drafts[stoat].text == "Said" }
        #expect(sent == ["Said"])
        await hub.pause()
    }

    @Test func itIsAMomentTooEarlyOrThereIsNothing() async throws {
        let hub = open(), voice = hub.dictation, answer = AsyncStream<Void>.makeStream()
        hub.drafts[stoat].text = "Typed"
        microphone.asks = answer.stream
        let opening = Task { await voice.start(for: stoat) }
        await eventually("asked") { voice.isOpening(for: stoat) }
        #expect(throws: Hub.SendProblem.notRecording) { try hub.send(stoat) }
        answer.continuation.yield()
        await opening.value
        #expect(microphone.isOpen && !voice.isOpening(for: stoat))
        voice.stop()
        hear()
        await eventually("the words") { voice.recordings.isEmpty }
        (microphone.asks, microphone.sound) = (nil, Data())
        await voice.start(for: stoat)
        #expect(throws: Hub.SendProblem.nothingHeard) { try hub.send(stoat) }
        #expect(voice.problem?.why == .nothingHeard && hub.drafts[stoat].text == "Typed the dusk visits" && hub.outbox.items.isEmpty && sent.isEmpty)
        await hub.pause()
    }

    /// Nothing half is sent, and both the text and the sound stay.
    @Test func noWordsCome() async throws {
        var hub = open()
        fake.on("/voice/transcribe") { _ in .json(["text": " "]) }
        hub.drafts[stoat].text = "Typed"
        await hub.dictation.start(for: stoat)
        let item = try hub.send(stoat)
        await eventually("silence") { hub.recording(of: item)?.state == .failed }
        #expect(hub.recording(of: item)?.problem == "No speech was heard." && hub.dictation.failed(for: stoat).isEmpty)
        await hub.pause()
        hub = open() // also after a new start of the app
        #expect(hub.outbox.items.map(\.state) == [.writingDown] && hub.outbox.items[0].text == "Typed" && names("recordings").count == 2)
        hub.outbox.wake()
        #expect(sent.isEmpty && hub.outbox.items[0].state == .writingDown)

        fake.on("/voice/transcribe") { _ in .json(["text": "and said"]) }
        hub.dictation.tryAgain(try #require(hub.recording(of: item)))
        await eventually("sent") { sent == ["Typed and said"] }
        await hub.pause()
    }

    @Test func theOwnerTakesItBack() async throws {
        let hub = open(), voice = hub.dictation
        hub.drafts[stoat].text = "ab cd"
        voice.cursors[stoat] = 2
        await voice.start(for: stoat)
        let first = try hub.send(stoat)
        hub.drafts[stoat].text = "Newer"
        #expect(await hub.takeBack(first, intoDraft: true) == .yes)
        #expect(hub.drafts[stoat].text == "Newer\n\nab cd" && hub.outbox.items.isEmpty && voice.isBusy(for: stoat))
        hear()
        await eventually("the words") { voice.recordings.isEmpty }
        #expect(hub.drafts[stoat].text == "Newer\n\nab the dusk visits cd" && sent.isEmpty)

        await voice.start(for: stoat)
        let second = try hub.send(stoat)
        await eventually("on its way") { asked == 2 }
        #expect(await hub.takeBack(second, intoDraft: false) == .yes)
        #expect(names("outbox").isEmpty && names("recordings").isEmpty)
        hear()
        await voice.finish()
        #expect(hub.drafts[stoat] == Draft() && sent.isEmpty && hub.outbox.items.isEmpty)
        await hub.pause()
    }

    /// The owner sends and locks the phone: iOS gives the app a moment.
    @Test func theAppGoesToTheBack() async throws {
        let hub = open()
        await hub.dictation.start(for: stoat)
        try hub.send(stoat)
        await eventually("on its way") { asked == 1 }
        await hub.pause()
        hear()
        await hub.finish()
        #expect(sent == ["the dusk visits"] && names("outbox").isEmpty && names("recordings").isEmpty)
    }

    /// The app ends at each step between the tap and the send.
    @Test func theAppEnds() async throws {
        var hub: Hub? = open()
        fake.on("/voice/transcribe") { _ in throw HubError.offline }
        hub!.drafts[stoat].text = "Typed"
        await hub!.dictation.start(for: stoat)
        let item = try hub!.send(stoat)
        await eventually("failed") { hub!.recording(of: item)?.state == .failed }
        var note = try #require(hub!.recording(of: item))
        let sound = try Data(contentsOf: folder.url.appending(path: "recordings/\(note.id).aac"))
        await hub!.pause()
        hub = nil
        #expect(names("outbox").count == 1 && sent.isEmpty)
        // It had the words, but not yet in the message.
        let recordings = Storage(folder: folder.url.appending(path: "recordings"))
        note.words = "once"
        try recordings.write(note, note.id + ".json")
        fake.on("/owner/send") { _ in throw HubError.noAnswer }
        hub = open()
        await eventually("tried") { sent == ["Typed once"] }
        #expect(names("recordings").isEmpty)
        await hub!.pause()
        // The message had them, but the recording was not deleted.
        try recordings.write(note, note.id + ".json")
        try sound.write(to: recordings.folder!.appending(path: note.id + ".aac"))
        fake.on("/owner/send") { _ in .json(["ok": true, "status": "delivered"]) }
        hub = open()
        await eventually("sent") { hub!.outbox.items.allSatisfy { $0.state == .sent } }
        #expect(Set(sent) == ["Typed once"] && Set(fake.requests("/owner/send").compactMap { $0.json["client_id"] as? String }) == [item.id])
        #expect(hub!.drafts[stoat] == Draft() && names("recordings").isEmpty && names("outbox").isEmpty)
        await hub!.pause()
    }

    /// Without its sound a message never goes out as it is.
    @Test func theSoundIsGone() async throws {
        let hub = open(), voice = hub.dictation
        hub.drafts[stoat].text = "Typed"
        await voice.start(for: stoat)
        let item = try hub.send(stoat)
        voice.delete(voice.recordings[0])
        hub.outbox.wake()
        hub.outbox.sendAgain(item.id)
        #expect(hub.recording(of: item) == nil && hub.outbox.items.map(\.state) == [.writingDown] && sent.isEmpty)
        #expect(await hub.takeBack(item, intoDraft: true) == .yes)
        #expect(hub.drafts[stoat].text == "Typed" && hub.outbox.items.isEmpty)
        await hub.pause()
    }

    @Test func aFullDevice() async throws {
        let hub = open(), voice = hub.dictation, outbox = folder.url.appending(path: "outbox"), aside = folder.url.appending(path: "aside")
        hub.drafts[stoat].text = "Typed"
        await voice.start(for: stoat)
        let item = try hub.send(stoat)
        try FileManager.default.moveItem(at: outbox, to: aside)
        try Data().write(to: outbox) // a file where the folder should be
        hear()
        await eventually("not saved") { hub.recording(of: item)?.problem != nil }
        #expect(hub.outbox.items.map(\.text) == ["Typed"] && sent.isEmpty && names("recordings").count == 2)
        try FileManager.default.removeItem(at: outbox)
        try FileManager.default.moveItem(at: aside, to: outbox)
        voice.tryAgain(try #require(hub.recording(of: item)))
        await eventually("sent") { sent == ["Typed the dusk visits"] }
        #expect(asked == 1 && names("recordings").isEmpty)

        // It cannot even be queued: the text stays in the field, and the words come there.
        try FileManager.default.removeItem(at: outbox)
        try Data().write(to: outbox)
        hub.drafts[stoat].text = "Second"
        await voice.start(for: stoat)
        #expect(throws: Hub.SendProblem.self) { try hub.send(stoat) }
        hear()
        await eventually("in the field") { hub.drafts[stoat].text == "Second the dusk visits" }
        #expect(sent.count == 1)
        await hub.pause()
    }

    private func ask(_ hub: Hub, _ isOpen: Bool) {
        let asked = Message(id: 9, from: "stoat", "Dusk too?")
        hub.take(Snapshot(agents: [Agent(id: "stoat")], questions: isOpen ? [Question(agent: "stoat", text: "Dusk too?", message: asked, taskIDs: [], listed: 7)] : []))
    }

    @Test func anAnswer() async throws {
        let hub = open(), voice = hub.dictation, place = Destination.answer(agent: "stoat", message: 9)
        await eventually("live") { hub.connection == .live }
        ask(hub, true)
        await voice.start(for: place)
        try hub.send(place)
        hear()
        await eventually("sent") { sent == ["the dusk visits"] }
        #expect(fake.requests("/owner/send")[0].json["reply_to"] as? Int == 9)

        // Closed meanwhile: it waits as an earlier draft, as a typed answer does.
        hub.drafts[place].text = "Yes,"
        await voice.start(for: place)
        try hub.send(place)
        ask(hub, false)
        hear()
        await eventually("back") { hub.drafts[place].text == "Yes, the dusk visits" }
        #expect(sent.count == 1 && hub.outbox.items.allSatisfy { $0.state == .sent } && names("recordings").isEmpty && names("outbox").isEmpty)
        #expect(hub.answerCards.first?.originalText == "Dusk too?" && hub.drafts[place].heard == nil)

        // The owner sees that it is closed, and sends all the same.
        await voice.start(for: place)
        try hub.send(place)
        hear()
        await eventually("sent") { sent.count == 2 }
        #expect(sent[1] == "Yes, the dusk visits the dusk visits")
        await hub.pause()
    }

    /// Its question was closed, and the draft cannot be saved. The message and
    /// the sound stay until it can.
    @Test func anAnswerThatCannotGoBack() async throws {
        let hub = open(), place = Destination.answer(agent: "stoat", message: 9)
        let file = folder.url.appending(path: "drafts").appending(path: place.fileName)
        await eventually("live") { hub.connection == .live }
        ask(hub, true)
        hub.drafts[place].text = "Yes,"
        await hub.dictation.start(for: place)
        try hub.send(place)
        ask(hub, false)
        try FileManager.default.createDirectory(at: file, withIntermediateDirectories: true)
        hear()
        await eventually("heard") { hub.dictation.recordings.first?.words != nil && hub.drafts.problem != nil }
        hub.dictation.wake()
        #expect(hub.drafts[place] == Draft() && hub.outbox.items.count == 1 && names("outbox").count == 1 && names("recordings").count == 2)
        try FileManager.default.removeItem(at: file)
        hub.dictation.wake()
        #expect(hub.drafts[place].text == "Yes, the dusk visits" && hub.drafts.problem == nil)
        #expect(hub.outbox.items.isEmpty && names("outbox").isEmpty && names("recordings").isEmpty && sent.isEmpty)
        await hub.pause()
    }

    /// The files wait with the text until the words are there (#1391).
    @Test func filesGoAlong() async throws {
        fake.on("/attachments") { _ in .json(["ok": true, "name": "a.file.rain.csv"]) }
        fake.on("/tasks/7/comments") { _ in .json(["ok": true], status: 201) }
        let hub = open(), voice = hub.dictation
        // A comment needs words, and these are on their way.
        for place in [stoat, .task(7)] {
            try await hub.attach(Data("rain".utf8), name: "rain.csv", to: place)
            await voice.start(for: place)
            let item = try hub.send(place)
            #expect(item.state == .writingDown && item.attached.count == 1 && hub.drafts[place].isBlank && names("files").count == 1)
            #expect(fake.requests("/attachments").count == (place == stoat ? 0 : 1))
            hear()
            let path = place == stoat ? "/owner/send" : "/tasks/7/comments"
            // The app reads the thread right after a comment.
            func posts() -> [HubRequest] { fake.requests(path).filter { $0.method == "POST" } }
            await eventually("sent") { posts().count == 1 }
            #expect(posts()[0].json["attachments"] as? [String] == ["a.file.rain.csv"])
            await eventually("settled") { hub.outbox.items.allSatisfy { $0.state == .sent } }
            hub.take(Snapshot(messages: [Message(id: 1, from: "owner", to: "stoat", "", clientID: item.id)]))
        }
        #expect(names("files").isEmpty)

        // Back into the field, and then away for good.
        for intoDraft in [true, false] {
            if hub.drafts[stoat].attached.isEmpty { try await hub.attach(Data("rain".utf8), name: "rain.csv", to: stoat) }
            await voice.start(for: stoat)
            let item = try hub.send(stoat)
            #expect(await hub.takeBack(item, intoDraft: intoDraft) == .yes)
            #expect(hub.drafts[stoat].attached.count == (intoDraft ? 1 : 0) && names("files").count == (intoDraft ? 1 : 0))
            if intoDraft { hear(); await eventually("words") { hub.drafts[stoat].hasText } }
        }
        await hub.pause()
    }

    @Test func aTaskComment() async throws {
        fake.on("/tasks/7/comments") { _ in .json(["ok": true, "comment": ["id": 3, "author": "owner", "body": "x", "created_at": 1]]) }
        let hub = open()
        await hub.dictation.start(for: .task(7))
        try hub.send(.task(7))
        hear()
        await eventually("posted") { fake.requests("/tasks/7/comments").contains { $0.json["body"] as? String == "the dusk visits" } }
        await hub.pause()
    }

    /// After an hour the owner says if it still goes out.
    @Test func anOldOne() async throws {
        var timing = Timing.still
        timing.sendsByItself = 0
        let hub = open(timing)
        await hub.dictation.start(for: stoat)
        let item = try hub.send(stoat)
        hear()
        await eventually("asks") { hub.outbox.items.first?.needsOwner == true }
        #expect(hub.outbox.items[0].text == "the dusk visits" && sent.isEmpty && names("recordings").isEmpty)
        hub.outbox.sendAgain(item.id)
        await eventually("sent") { sent == ["the dusk visits"] }
        await hub.pause()
    }
}

/// Answers in turn, and how many requests were there at once.
private final class Turns: @unchecked Sendable {
    private let lock = NSLock()
    private var statuses: [Int], now = 0
    private(set) var most = 0
    init(_ statuses: [Int]) { self.statuses = statuses }
    func next() -> HubReply? { lock.withLock { statuses.isEmpty ? nil : .json(["detail": ["error": "busy"]], status: statuses.removeFirst()) } }
    func enter() { lock.withLock { now += 1; most = max(most, now) } }
    func leave() { lock.withLock { now -= 1 } }
}

#if canImport(AVFAudio)
import AVFAudio

/// Only Apple's system can say if its recorder makes such a file, and if its
/// decoder reads the saved sound.
@Suite struct AppleSound {
    @Test func theRecorderTakesOurSettings() throws {
        let folder = Folder(), file = folder.url.appending(path: "a.aac")
        try FileManager.default.createDirectory(at: folder.url, withIntermediateDirectories: true)
        let recorder = try AVAudioRecorder(url: file, settings: Dictation.soundSettings)
        #expect(recorder.prepareToRecord())
        #expect(recorder.settings[AVFormatIDKey] as? Int == Int(kAudioFormatMPEG4AAC) && FileManager.default.fileExists(atPath: file.path))
    }

    /// An AAC stream from Apple's encoder can be read although it was cut.
    @Test func aCutFileCanBeRead() throws {
        let folder = Folder(), file = folder.url.appending(path: "b.aac"), cut = folder.url.appending(path: "c.aac")
        try FileManager.default.createDirectory(at: folder.url, withIntermediateDirectories: true)
        do {
            let writer = try AVAudioFile(forWriting: file, settings: Dictation.soundSettings)
            let sound = try #require(AVAudioPCMBuffer(pcmFormat: writer.processingFormat, frameCapacity: 48_000))
            sound.frameLength = 48_000
            for i in 0..<48_000 { sound.floatChannelData![0][i] = sin(Float(i) / 20) / 4 }
            try writer.write(from: sound)
        }
        let all = try Data(contentsOf: file)
        // Each part of an ADTS stream begins like this.
        #expect(all.count > 1000 && all[0] == 0xFF && all[1] & 0xF0 == 0xF0)
        try all.prefix(all.count * 6 / 10).write(to: cut)
        #expect(try AVAudioFile(forReading: cut).length > 20_000)
    }
}
#endif
