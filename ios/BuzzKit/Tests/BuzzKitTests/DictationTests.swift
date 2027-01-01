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

    @Test func wordsGoToTheCursorAndNothingIsSent() async throws {
        let hub = open(), voice = hub.dictation
        hub.drafts[stoat].text = "Count today"
        voice.cursors[stoat] = 5
        var wasOpen: Bool?
        voice.stopSound = { [microphone] in wasOpen = microphone.isOpen }
        await voice.start(for: stoat)
        #expect(wasOpen == false) // all sound stops before the microphone opens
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
        try hub.send(stoat)
        voice.wake()
        #expect(hub.drafts[stoat] == Draft() && files.isEmpty && sent.count == 2)
        await hub.pause()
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
        var old = Recording(id: "old", destination: stoat, date: .now.addingTimeInterval(-8 * 86400))
        old.state = .failed
        try storage.write(old, "old.json")
        try SavedSound.sound.write(to: storage.folder!.appending(path: "old.aac"))
        try SavedSound.sound.write(to: storage.folder!.appending(path: "nobody.aac"))
        let hub = open(.still)
        #expect(files.isEmpty)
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
