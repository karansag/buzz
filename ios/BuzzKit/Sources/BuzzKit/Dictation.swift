import Foundation
import Observation
#if canImport(AVFAudio)
import AVFAudio
#endif

/// Records sound. The app has the real microphone; tests use a saved sound.
@MainActor public protocol SoundRecorder: AnyObject {
    /// Ask for the microphone if need be, and record into this file, as AAC in
    /// an ADTS stream: unlike m4a it can be read when the app ends in between.
    /// `ended` is called when it stops by itself, for example for a call.
    func start(_ file: URL, ended: @escaping @MainActor () -> Void) async throws(RecorderProblem)
    /// The file is complete when this returns.
    func stop()
}

public enum RecorderProblem: Error, Hashable, Sendable {
    /// The owner said no to the microphone.
    case denied
    case failed
}

/// Something the owner said, until its words are in the draft.
public struct Recording: Identifiable, Hashable, Sendable, Codable {
    public let id: String
    public let destination: Destination
    public let date: Date
    public internal(set) var state = State.recording
    /// Why there are no words, ready to show.
    public internal(set) var problem: String?
    /// It is tried again by itself.
    public internal(set) var goesOn = false
    var milliseconds = 0
    var tries = 0
    var nextTry = Date.distantPast
    /// Tried often enough for now. It goes on when the app comes to the front again.
    var rests = false
    /// Saved before they go into the draft: a second try could hear other words.
    var words: String?
    /// Written before the microphone opens. Nil in a note of an older version.
    private var said: Receiver?
    /// Who gets its words. It changes only when the owner picks another one in
    /// the field while it belongs there (`Dictation.pick`).
    var receiver: Receiver {
        get { said ?? Receiver(destination) }
        set { said = newValue }
    }

    init(id: String, for receiver: Receiver, date: Date) {
        (self.id, destination, self.date, said) = (id, receiver.destination, date, receiver)
    }

    public enum State: String, Sendable, Codable { case recording, waiting, failed }

    /// Its first try is not over: the words come in a moment.
    public var isFresh: Bool { state == .waiting && tries == 0 && words == nil }
}

/// Speak instead of type, as in web/src/voice.js. The owner taps, speaks and
/// taps again. The hub writes down what was said, and the words go into the
/// draft at the cursor. Nothing is sent, unless the owner taps Send meanwhile:
/// then the text is a message that waits in the outbox for its words (`Hub.send`).
///
/// The sound is a file from the first moment on. It is deleted when the words
/// are saved in the draft or the message, when the owner deletes it, or after seven days.
@MainActor @Observable public final class Dictation {
    /// What the owner is recording now. One at a time in the whole app.
    public private(set) var current: Current?
    /// Those without their words in a draft, oldest first.
    public private(set) var recordings: [Recording] = []
    /// Why the microphone did not start, for its field.
    public private(set) var problem: (destination: Destination, why: Problem)?
    /// Where words went in last, for a field that has to move its cursor.
    public private(set) var placed: Placed?
    /// The app's microphone. Without one there is no button.
    public var recorder: (any SoundRecorder)?
    /// What the hub's voice can do. Nil: not known yet.
    public private(set) var offer: VoiceOffer?
    /// Speech and kept recordings share one output. Both yield to the microphone.
    public let reader: MessageReader

    public struct Current: Hashable, Sendable {
        public let id: String
        public let destination: Destination
        /// Nil until the microphone is open.
        public internal(set) var began: Date?
    }

    public struct Placed: Hashable, Sendable {
        public let id: String
        public let destination: Destination
        /// Just after the words, counted as UIKit does (UTF-16).
        public let cursor: Int
    }

    public enum Problem: Error, Hashable, Sendable {
        case denied, failed, nothingHeard, hubCannot, busy
        case notSaved(String)
    }

    /// The cursor of each text field (UTF-16). Words go there, else to the end.
    /// A field sets it when its cursor moves, and keeps it when it loses the focus.
    @ObservationIgnored public var cursors: [Destination: Int] = [:]

    nonisolated public static let longest: TimeInterval = 120
    nonisolated static let keeps: TimeInterval = 7 * 24 * 3600

    @ObservationIgnored private let client: HubClient
    @ObservationIgnored private let storage: Storage
    @ObservationIgnored private let sounds: URL
    @ObservationIgnored private let timing: Timing
    /// Recordings whose words went into a draft that could not be saved yet.
    @ObservationIgnored private(set) var unsaved: Set<String> = []
    /// Its words belong to a message that the owner has sent already.
    @ObservationIgnored var isSent: (Recording) -> Bool = { _ in false }
    /// Puts the words into the draft or the message. False: they could not be saved there.
    @ObservationIgnored var place: (Recording, String) -> Bool = { _, _ in false }
    /// Its words are saved in their place. False: its note could not be deleted yet.
    @ObservationIgnored var didSave: (Recording, Bool) -> Void = { _, _ in }
    /// Who gets the text of a field now.
    @ObservationIgnored var receiver: (Destination) -> Receiver = { Receiver($0) }
    /// The words can go into their field: see `Drafts.takes`.
    @ObservationIgnored var fits: (Receiver) -> Bool = { _ in true }
    /// A recording begins while the field shows these readers. False: not saved.
    @ObservationIgnored var willSpeak: (Destination, CommentReaders?) -> Bool = { _, _ in true }
    /// It ended with no sound.
    @ObservationIgnored var saidNothing: (Destination) -> Void = { _ in }
    /// The recordings that belong to the text in their field: what the owner
    /// picks there counts for them. It ends when that text is sent or deleted,
    /// with the first failed try, and with the app.
    @ObservationIgnored private var inField: Set<String> = []

    @ObservationIgnored private var isOn = false
    /// Counts the pauses: a request that one fell into says nothing about the hub.
    @ObservationIgnored private var pauses = 0
    @ObservationIgnored private var isOpening = false
    @ObservationIgnored private var limit: Task<Void, Never>?
    @ObservationIgnored private var flight: Task<Void, Never>?
    @ObservationIgnored private var timer: Task<Void, Never>?
    @ObservationIgnored private var asked = Date.distantPast

    init(_ client: HubClient, storage: Storage, timing: Timing) {
        reader = MessageReader(client)
        self.client = client
        self.storage = storage
        self.timing = timing
        sounds = storage.folder ?? FileManager.default.temporaryDirectory.appending(path: "buzz-sound-\(UUID().uuidString)", directoryHint: .isDirectory)
        recordings = storage.readAll(as: Recording.self).sorted { $0.date < $1.date }
        for recording in recordings where recording.state == .recording {
            // The app ended while the owner spoke. What was said until then is there.
            if size(recording) > 0 { update(recording.id) { $0.state = .waiting } } else { drop(recording) }
        }
        // Sounds without a note. One whose note cannot be read now stays: the
        // next start may read it. But not longer than the others.
        let known = Set(recordings.map(\.id)), names = (try? FileManager.default.contentsOfDirectory(atPath: sounds.path)) ?? []
        for name in names where name.hasSuffix(".aac") {
            let id = String(name.dropLast(4)), sound = sounds.appending(path: name)
            guard !known.contains(id) else { continue }
            // The id of an older version has no time, but can begin with digits.
            let time = id.split(separator: "-").first.flatMap { Int($0) } ?? 0
            let isOld = time > 1_000_000_000 && Date.now.timeIntervalSince1970 - Double(time) > Self.keeps
            if names.contains(id + ".json"), !isOld { continue }
            try? FileManager.default.removeItem(at: sound)
            try? storage.remove(id + ".json")
        }
    }

    // MARK: The button

    /// Hidden only when the hub has no voice at all. Without an answer yet, or
    /// without a network, the owner can speak: the recording waits.
    public var isOffered: Bool { recorder != nil && offer?.exists != false }

    /// Ask the hub what it can do, at most once in a minute.
    public func look() async {
        guard Date.now.timeIntervalSince(asked) > 60 else { return }
        asked = .now
        if let next = await client.voice() { offer = next } else { asked = .distantPast }
    }

    public func isRecording(for destination: Destination) -> Bool { current?.destination == destination }

    /// The phone still opens the microphone: there is nothing to send yet.
    public func isOpening(for destination: Destination) -> Bool { isRecording(for: destination) && current?.began == nil }

    /// The owner speaks, or the words of it are on their way to this field.
    /// `Hub.send` takes them along.
    public func isBusy(for destination: Destination) -> Bool { isRecording(for: destination) || underWay(for: destination) != nil }

    /// What the owner just said, while its words are still to come.
    func underWay(for destination: Destination) -> Recording? {
        recordings.last { $0.destination == destination && $0.isFresh && !isSent($0) && fits($0.receiver) }
    }

    /// Without words after a try, and not part of a message.
    public func failed(for destination: Destination) -> [Recording] {
        recordings.filter { $0.destination == destination && $0.state == .failed && !isSent($0) }
    }

    public func dismissProblem() { problem = nil }

    /// `readers`: those that a comment's field shows, picked or not. The words
    /// are for them.
    public func start(for destination: Destination, showing readers: CommentReaders? = nil) async {
        problem = nil
        func fail(_ why: Problem) { problem = (destination, why) }
        guard let recorder else { return }
        guard current == nil, !isOpening else { return fail(.busy) }
        guard offer?.stt != false else {
            asked = .distantPast // it may run again by the next tap
            fail(.hubCannot)
            await look()
            return
        }
        guard willSpeak(destination, readers) else { return } // `pick` says why
        let recording = Recording(id: FileStore.newID(), for: receiver(destination), date: .now)
        do {
            try FileManager.default.createDirectory(at: sounds, withIntermediateDirectories: true)
            try storage.write(recording, recording.id + ".json")
            storage.leaveOutOfBackup()
        } catch {
            saidNothing(destination)
            return fail(.notSaved(error.localizedDescription))
        }
        reader.stop()
        recordings.append(recording)
        inField.insert(recording.id)
        current = Current(id: recording.id, destination: destination)
        isOpening = true
        defer { isOpening = false }
        do throws(RecorderProblem) {
            try await recorder.start(file(recording)) { [weak self] in self?.stop(recording.id) }
        } catch {
            if current?.id == recording.id { current = nil }
            drop(recording)
            saidNothing(destination)
            return fail(error == .denied ? .denied : .failed)
        }
        guard current?.id == recording.id else {
            // The owner left while the phone asked for the microphone.
            recorder.stop()
            drop(recording)
            return saidNothing(destination)
        }
        current?.began = .now
        limit = Task { [weak self, longest = timing.longestRecording] in
            try? await Task.sleep(for: longest)
            if !Task.isCancelled { self?.stop(recording.id) }
        }
    }

    /// The second tap. What was said is kept.
    public func stop() { if let current { stop(current.id) } }

    /// The field goes away. What was said is kept.
    public func leave(_ destination: Destination) { if isRecording(for: destination) { stop() } }

    private func stop(_ id: String) {
        guard let now = current, now.id == id else { return }
        current = nil
        limit?.cancel()
        // Not open yet: `start` cleans up.
        guard let began = now.began, let recording = recordings.first(where: { $0.id == id }) else { return }
        recorder?.stop()
        guard size(recording) > 0 else {
            drop(recording)
            saidNothing(now.destination)
            problem = (now.destination, .nothingHeard)
            return
        }
        update(id) {
            $0.state = .waiting
            $0.milliseconds = Int(Date.now.timeIntervalSince(began) * 1000)
        }
        go()
    }

    // MARK: What was recorded

    /// Only play an existing, unsent recording from this hub.
    public func play(_ recording: Recording, on speaker: any SpeechOutput) {
        guard current == nil, let kept = failed(for: recording.destination).first(where: { $0.id == recording.id }) else { return }
        reader.play(kept.id, file: file(kept), on: speaker)
    }

    /// The owner does not want to wait for the next try, or it was the last one.
    public func tryAgain(_ recording: Recording) {
        if reader.recording == recording.id { reader.stop() }
        update(recording.id) {
            guard $0.state == .failed else { return }
            ($0.state, $0.problem, $0.goesOn, $0.rests, $0.tries, $0.nextTry) = (.waiting, nil, false, false, 0, .distantPast)
        }
        go()
    }

    /// False: its note is still on the disk, so it stays here, too. Else its
    /// words would come after a new start.
    @discardableResult
    public func delete(_ recording: Recording) -> Bool {
        guard current?.id != recording.id else { return false }
        guard !drop(recording) else { return true }
        update(recording.id) { $0.problem = "This device could not delete it. Try again." }
        return false
    }

    /// The app is in front.
    func resume() {
        isOn = true
        // One that was sent stays until the owner says what becomes of the message.
        for old in recordings where old.id != current?.id && !isSent(old) && Date.now.timeIntervalSince(old.date) > Self.keeps { drop(old) }
        for recording in recordings where recording.rests { update(recording.id) { ($0.goesOn, $0.rests, $0.tries) = (true, false, 1) } }
        wake()
    }

    /// The hub answers again: no need to wait for the next try.
    func wake() {
        for recording in recordings where recording.state == .failed && recording.goesOn {
            update(recording.id) { $0.nextTry = .distantPast }
        }
        go()
    }

    /// The app leaves the front, where iOS lets it record no longer. What was
    /// just said still goes out: iOS gives the app a moment (`finish`).
    func suspend() {
        reader.stop()
        stop()
        isOn = false
        pauses += 1
        timer?.cancel()
    }

    /// Until the request on the wire has its answer.
    public func finish() async { await flight?.value }

    // MARK: -

    /// The hub takes one recording at a time, and so does this.
    private func go() {
        for recording in recordings where recording.words != nil { putIntoDraft(recording) }
        guard isOn, flight == nil else { return }
        timer?.cancel()
        let open = recordings.filter { $0.words == nil && $0.id != current?.id }
        // The hub was too busy for this one: it keeps its turn.
        guard let next = open.first(where: { $0.state == .waiting }) ?? open.filter({ $0.state == .failed && $0.goesOn }).min(by: { $0.nextTry < $1.nextTry }) else { return }
        let wait = next.nextTry.timeIntervalSinceNow
        if wait > 0 {
            timer = Task { [weak self] in
                try? await Task.sleep(for: .seconds(wait))
                if !Task.isCancelled { self?.go() }
            }
            return
        }
        flight = Task {
            await hear(next)
            flight = nil
            go()
        }
    }

    private func hear(_ recording: Recording) async {
        let id = recording.id, pause = pauses
        guard let sound = try? Data(contentsOf: file(recording)), !sound.isEmpty else {
            return update(id) { ($0.state, $0.goesOn, $0.problem) = (.failed, false, "The sound is no longer on this device.") }
        }
        let answer = await client.transcribe(sound, milliseconds: recording.milliseconds, attempt: recording.tries + 1)
        // Gone when the owner deleted it meanwhile.
        switch answer {
        case .words(let text):
            guard let words = text.trimmed else { return fail(id, "No speech was heard.") }
            update(id) { $0.words = words }
        case .busy: update(id) { $0.nextTry = .now + timing.hubBusy / .seconds(1) }
        case .again(let why):
            if pause == pauses, isOn { fail(id, why, goesOn: true) }
        case .refused(let why): fail(id, why)
        }
    }

    /// The owner picks another receiver in a field. What belongs to its text
    /// gets it, too, and at once in its note: the app may end before the words
    /// are there. False: this device could not save that, so nothing changes.
    func pick(_ receiver: Receiver) -> Bool {
        let mine = recordings.filter { $0.destination == receiver.destination && inField.contains($0.id) }
        do {
            for var recording in mine {
                recording.receiver = receiver
                try storage.write(recording, recording.id + ".json")
            }
        } catch {
            for recording in mine { try? storage.write(recording, recording.id + ".json") }
            problem = (receiver.destination, .notSaved(error.localizedDescription))
            return false
        }
        for i in recordings.indices where mine.contains(where: { $0.id == recordings[i].id }) { recordings[i].receiver = receiver }
        return true
    }

    /// The text of this field is sent or deleted. What is still to come for it
    /// keeps its receiver, and does not belong to the next text. What the owner
    /// says just now does: that goes on.
    func letGo(of destination: Destination) {
        for recording in recordings where recording.destination == destination && recording.id != current?.id { inField.remove(recording.id) }
    }

    /// Something for the text in this field is still to come.
    func isAwaited(in destination: Destination) -> Bool { recordings.contains { $0.destination == destination && inField.contains($0.id) } }

    func isInField(_ recording: Recording) -> Bool { inField.contains(recording.id) }

    /// Its note first, as in `pick`.
    func give(_ recording: Recording, _ receiver: Receiver) throws {
        guard let i = recordings.firstIndex(where: { $0.id == recording.id }) else { return }
        var next = recordings[i]
        next.receiver = receiver
        try storage.write(next, next.id + ".json")
        recordings[i] = next
    }

    private func fail(_ id: String, _ why: String, goesOn: Bool = false) {
        inField.remove(id)
        update(id) {
            $0.tries += 1
            $0.state = .failed
            $0.problem = why
            $0.goesOn = goesOn && $0.tries <= timing.retries.count
            $0.rests = goesOn && !$0.goesOn
            $0.nextTry = .now + timing.retries[min($0.tries, timing.retries.count) - 1] / .seconds(1)
        }
    }

    /// Recordings whose words the draft had only in memory. Once the draft is
    /// saved, or its text is sent, they must not come again at the next start.
    func letGo() { for recording in recordings where unsaved.contains(recording.id) { putIntoDraft(recording) } }

    private func putIntoDraft(_ recording: Recording) {
        guard let words = recording.words else { return }
        inField.remove(recording.id)
        guard place(recording, words) else { return }
        // From here on the draft has them, and it says so until the recording is gone.
        guard drop(recording) else {
            unsaved.insert(recording.id) // they are where they belong: not once more
            return didSave(recording, false)
        }
        unsaved.remove(recording.id)
        didSave(recording, true)
    }

    func couldNotSave(_ recording: Recording, _ why: String) {
        update(recording.id) { $0.problem = "This device could not save it: " + why }
    }

    func didPlace(_ recording: Recording, cursor: Int) {
        unsaved.insert(recording.id)
        cursors[recording.destination] = cursor
        placed = Placed(id: recording.id, destination: recording.destination, cursor: cursor)
    }

    private func file(_ recording: Recording) -> URL { sounds.appending(path: recording.id + ".aac") }

    private func size(_ recording: Recording) -> Int {
        (try? FileManager.default.attributesOfItem(atPath: file(recording).path)[.size] as? Int) ?? 0
    }

    private func update(_ id: String, _ change: (inout Recording) -> Void) {
        guard let i = recordings.firstIndex(where: { $0.id == id }) else { return }
        change(&recordings[i])
        // When this fails, the older note still leads to the sound.
        try? storage.write(recordings[i], id + ".json")
    }

    /// The note goes first: without it a new start knows nothing of the sound,
    /// and deletes it. False: the note is still there, and so it stays here, too.
    @discardableResult
    private func drop(_ recording: Recording) -> Bool {
        do { try storage.remove(recording.id + ".json") } catch { return false }
        if reader.recording == recording.id { reader.stop() }
        recordings.removeAll { $0.id == recording.id }
        inField.remove(recording.id)
        try? FileManager.default.removeItem(at: file(recording))
        return true
    }

    /// Put words into a text at the cursor (UTF-16), with a space on each side
    /// where one is missing. Returns the cursor just after them.
    static func insert(_ words: String, into text: String, at cursor: Int?) -> (text: String, cursor: Int) {
        var at = text.endIndex
        if let cursor, cursor >= 0, cursor < text.utf16.count {
            let near = String.Index(utf16Offset: cursor, in: text)
            // Never into the middle of an emoji.
            at = text.indices.last { $0 <= near } ?? text.startIndex
        }
        let before = text[..<at], after = text[at...]
        let start = before + (before.last.map(\.isWhitespace) == false ? " " : "") + words
        return (String(start + (after.first.map(\.isWhitespace) == false ? " " : "") + after), start.utf16.count)
    }
}

extension Dictation.Problem: LocalizedError {
    public var errorDescription: String? {
        switch self {
        case .denied: "Buzz may not use the microphone. You can allow it in Settings."
        case .failed: "The microphone could not start. Another app or a call may be using it."
        case .nothingHeard: "Nothing was recorded."
        case .hubCannot: "Speech to text is not running on the hub."
        case .busy: "Another recording is running. Stop it first."
        case .notSaved(let why): "This device could not save a recording. " + why
        }
    }
}

/// The hub's answer to `GET /voice`.
public struct VoiceOffer: Hashable, Sendable, Decodable {
    /// False: this hub has no voice routes.
    public var exists = true
    /// Speech to text, and text to speech.
    public var stt = false, tts = false
    public var voices: [String] = []
    public var defaultVoice: String?
    /// The longest text for one request to read aloud.
    public var maxText = 5000

    enum CodingKeys: String, CodingKey { case stt, tts, voices, defaultVoice = "default_voice", maxText = "max_text" }

    init(exists: Bool) { self.exists = exists }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        stt = try c.decode(Bool.self, forKey: .stt)
        tts = c.flag(.tts)
        voices = c.list(.voices)
        defaultVoice = c.maybe(.defaultVoice)
        maxText = c.maybe(.maxText) ?? 5000
    }
}

extension HubClient {
    /// What the hub's voice can do. Nil: it did not say.
    func voice() async -> VoiceOffer? {
        do { return try await get("/voice", as: VoiceOffer.self) } catch {
            if case .refused(404, _) = HubError(error) { return VoiceOffer(exists: false) }
            return nil
        }
    }

    enum Heard: Sendable {
        case words(String)
        /// The hub has another recording. Wait; this is no failure.
        case busy
        case again(String), refused(String)
    }

    func transcribe(_ sound: Data, milliseconds: Int, attempt: Int) async -> Heard {
        struct Answer: Decodable { var text: String }
        let headers = ["Content-Type": "audio/aac", "X-Recording-Ms": String(milliseconds), "X-Recording-Chunks": "1",
                       "X-Recording-Muted": "0", "X-Recording-Try": String(attempt)]
        do {
            // The hub allows a minute for the words.
            let reply = try await raw(HubRequest(method: "POST", path: "/voice/transcribe", headers: headers, body: sound, timeout: 75))
            if reply.status == 200, let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body) { return .words(answer.text) }
            if reply.status == 429 { return .busy }
            throw HubError(status: reply.status, body: reply.body)
        } catch {
            let why = HubError(error)
            // Only the hub's own clear "no" is final.
            if case .refused(let status, _) = why, status != 499, !why.isUnclear { return .refused(why.localizedDescription) }
            return .again(why.localizedDescription)
        }
    }
}

extension Hub {
    /// The recording that a message still waits for. Nil for one that
    /// `awaitsWords`: its sound is gone, so its words cannot come any more.
    public func recording(of item: OutgoingItem) -> Recording? {
        guard item.awaitsWords else { return nil }
        return dictation.recordings.first { $0.id == item.spoken?.recording }
    }

    /// Words into the message that the owner has sent already. False: not saved.
    private func put(_ words: String, of recording: Recording, into item: OutgoingItem) -> Bool {
        // It had them, and the app ended before the recording was deleted.
        guard item.awaitsWords, let spoken = item.spoken else { return true }
        let next = Dictation.insert(words, into: item.text, at: spoken.cursor)
        if spoken.wasAsked, !item.isSetAside, case .answer(_, let message) = item.destination, !questions.contains(where: { $0.message.id == message }) {
            // The question was closed meanwhile. As with a typed answer, the
            // owner sees that, and says if it still goes out.
            if drafts[item.destination].heard?.contains(recording.id) == true || dictation.unsaved.contains(recording.id) {
                drafts.saveAgain(item.destination)
            } else {
                var whole = item
                whole.text = next.text
                guard let start = drafts.putBack(whole, heard: recording.id) else { return false }
                dictation.didPlace(recording, cursor: start + next.cursor)
            }
            guard drafts.isSaved(item.destination) else { return false }
            return outbox.remove(item.id)
        }
        do { try outbox.complete(item, with: next.text.trimmingCharacters(in: .whitespacesAndNewlines)) } catch {
            dictation.couldNotSave(recording, error.localizedDescription)
            return false
        }
        return true
    }

    /// Words into the field, in one step with the note that they are there. So
    /// when the app ends right after it, they do not go in again. When the field
    /// has a text for someone else, they wait as an earlier draft.
    func put(_ words: String, of recording: Recording) -> Bool {
        if let item = outbox.item(of: recording) { return put(words, of: recording, into: item) }
        let place = recording.destination
        // `unsaved`: they were in it, and the owner has sent the text since.
        if drafts[place].heard?.contains(recording.id) == true || dictation.unsaved.contains(recording.id) {
            drafts.saveAgain(place)
            return drafts.isSaved(place)
        }
        let added = drafts.add(for: recording.receiver) { draft in
            let next = Dictation.insert(words, into: draft.text, at: dictation.cursors[place])
            draft.text = next.text
            draft.heard = (draft.heard ?? []).union([recording.id])
            return next.cursor
        }
        guard let added else { return setAside(words, of: recording) }
        dictation.didPlace(recording, cursor: added)
        return drafts.isSaved(place)
    }

    /// It knows the recording, so that the words are there once, also when the
    /// app ends before the recording is deleted.
    private func setAside(_ words: String, of recording: Recording) -> Bool {
        var item = OutgoingItem(for: recording.receiver, words, spoken: .init(recording: recording.id))
        item.state = .setAside(needsWords: false)
        do { try outbox.add(item) } catch {
            dictation.couldNotSave(recording, error.localizedDescription)
            return false
        }
        return true
    }
}

extension String {
    /// Without the space around it. Nil when nothing is left.
    var trimmed: String? {
        let text = trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : text
    }
}

#if canImport(AVFAudio)
extension Dictation {
    /// For Apple's recorder, which takes the kind of file from the name's end
    /// (".aac"). Speech needs no more; two minutes are about half a megabyte.
    nonisolated public static var soundSettings: [String: Any] {
        [AVFormatIDKey: Int(kAudioFormatMPEG4AAC), AVSampleRateKey: 24_000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32_000]
    }
}
#endif
