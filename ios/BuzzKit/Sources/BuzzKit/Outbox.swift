import Foundation
import Observation

/// A message or comment on its way to the hub.
public struct OutgoingItem: Identifiable, Hashable, Sendable, Codable {
    /// The client id. Every attempt has the same, so the hub takes the text once.
    public let id: String
    public let destination: Destination
    public internal(set) var text: String
    /// The message or comment it answers, to show above it.
    public let quote: Message.Quote?
    public let readers: CommentReaders?
    /// Nil in an item that an older version saved.
    private let files: [AttachedFile]?
    public var attached: [AttachedFile] { files ?? [] }
    public let date: Date
    /// The newest message of the agent that the owner had seen.
    let seenMessage: Int?
    public internal(set) var state: State = .waiting
    var attempts = 0
    /// Sent while the owner spoke: the recording whose words belong to it.
    let spoken: Spoken?

    struct Spoken: Hashable, Sendable, Codable {
        let recording: String
        /// Where in the text its words go (UTF-16). Nil: to the end.
        var cursor: Int?
        /// For an answer: the question was on the list when the owner sent it.
        var wasAsked = false
    }

    var replyTo: Int? { quote?.id }
    var receiver: Receiver { Receiver(destination, quote: quote, readers: readers) }

    public enum State: Hashable, Sendable, Codable {
        /// Its words are not written down yet: see `Hub.recording(of:)`.
        /// Later texts do not wait for it.
        case writingDown
        /// It waits its turn.
        case waiting
        case sending
        /// Not clear if the hub has it. It goes out again by itself.
        case retrying(String)
        /// Not clear if the hub has it. The owner says if it goes out again.
        case unclear(String)
        /// The hub said no, in these words. Nothing was sent.
        case refused(String)
        /// The owner takes it back; the hub is asked first.
        case takingBack
        /// An earlier draft: the owner took it back, and it is not in the field
        /// (`Hub.obstacle`). It never goes out from here, and holds nothing back.
        case setAside(needsWords: Bool)
        /// The hub has it. It goes away when the chat or thread shows it.
        case sent
    }

    /// The words of its recording are still to come.
    public var awaitsWords: Bool { [.writingDown, .setAside(needsWords: true)].contains(state) }
    public var isSetAside: Bool { if case .setAside = state { true } else { false } }

    /// The owner can send it again or take it back.
    public var needsOwner: Bool {
        switch state {
        case .unclear, .refused: true
        default: false
        }
    }

    public init(to destination: Destination, _ text: String, quote: Message.Quote? = nil, readers: CommentReaders? = nil,
                attached: [AttachedFile] = [], seenMessage: Int? = nil, date: Date = .now, state: State = .waiting) {
        self.init(to: destination, text, quote: quote, readers: readers, attached: attached, seenMessage: seenMessage, date: date, state: state, spoken: nil)
    }

    init(for receiver: Receiver, _ text: String, attached: [AttachedFile] = [], seenMessage: Int? = nil, spoken: Spoken?) {
        self.init(to: receiver.destination, text, quote: receiver.quote, readers: receiver.readers, attached: attached, seenMessage: seenMessage, spoken: spoken)
    }

    init(to destination: Destination, _ text: String, quote: Message.Quote?, readers: CommentReaders?, attached: [AttachedFile] = [], seenMessage: Int?,
         date: Date = .now, state: State = .waiting, spoken: Spoken?) {
        id = UUID().uuidString.lowercased()
        self.destination = destination
        self.text = text
        self.quote = quote
        self.readers = readers
        files = attached.isEmpty ? nil : attached
        self.seenMessage = seenMessage
        self.date = date
        self.state = spoken == nil ? state : .writingDown
        self.spoken = spoken
    }
}

/// What an answer to a send proves.
enum Outcome: Sendable, Equatable {
    /// The hub has it. `note`: something the owner should know.
    case sent(note: String? = nil)
    case refused(String)
    case unclear(String)

    private struct Delivery: Decodable {
        var status: String?, delivery_error: String?, recipient: String?
        var ok: Bool?, deliveries: [Delivery]?
        enum CodingKeys: CodingKey { case status, delivery_error, recipient, ok, deliveries, detail }
        struct Detail: Decodable { var status: String? }

        init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            status = c.maybe(.status) ?? c.maybe(.detail, Detail.self)?.status
            delivery_error = c.maybe(.delivery_error)
            recipient = c.maybe(.recipient)
            ok = c.maybe(.ok)
            deliveries = c.maybe(.deliveries)
        }
    }

    /// The answer of `/owner/send`. The words in it count, not the HTTP status:
    /// a message that was not typed comes back with 200.
    init(message reply: HubReply) {
        let answer = try? JSONDecoder.buzz.decode(Delivery.self, from: reply.body)
        switch answer?.status {
        case "delivered", "held", "pending", "unknown", "cancelled": self = .sent()
        // Nothing was typed; the next attempt may do it.
        case "failed": self = .unclear(answer?.delivery_error ?? "The agent did not get it.")
        default: self = Self.failure(reply)
        }
    }

    /// The answer to a comment.
    init(comment reply: HubReply) {
        guard (200..<300).contains(reply.status), let answer = try? JSONDecoder.buzz.decode(Delivery.self, from: reply.body),
              answer.ok == true else { self = Self.failure(reply); return }
        let missed = (answer.deliveries ?? []).filter { ["failed", "cancelled"].contains($0.status) }.compactMap(\.recipient)
        self = .sent(note: missed.isEmpty ? nil : "Posted, but not delivered to \(missed.joined(separator: ", ")).")
    }

    private static func failure(_ reply: HubReply) -> Outcome {
        let error: HubError = (200..<300).contains(reply.status) ? .notBuzz(status: reply.status) : HubError(status: reply.status, body: reply.body)
        // A 4xx without the hub's words can come from something in between.
        return error.isUnclear ? .unclear(error.localizedDescription) : .refused(error.localizedDescription)
    }
}

/// Every text the owner sent, saved before the first attempt and until the hub
/// has it. To each agent or thread they go one at a time and in order: one that
/// waits for the owner holds back the later ones.
@MainActor @Observable public final class Outbox {
    public private(set) var items: [OutgoingItem] = []
    /// How many files of an item the hub has, while it goes out.
    public private(set) var uploads: [String: Int] = [:]
    /// Items that the owner took back while this device could not save that.
    /// After a new start they may go out.
    public private(set) var problems: [String: String] = [:]

    @ObservationIgnored private let storage: Storage
    @ObservationIgnored private let client: HubClient?
    @ObservationIgnored private let timing: Timing
    @ObservationIgnored private var retries: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var working: [Destination.Queue: Task<Void, Never>] = [:]
    @ObservationIgnored var onSent: (OutgoingItem, String?) -> Void = { _, _ in }

    /// An item left for good, and nobody needs its files.
    @ObservationIgnored var onSettled: (OutgoingItem) -> Void = { _ in }
    /// Every saved item could be read.
    @ObservationIgnored let isWhole: Bool

    private static let notTakenBack = "Not taken back: the hub gave no clear answer."

    init(_ storage: Storage, client: HubClient?, timing: Timing) {
        self.storage = storage
        self.client = client
        self.timing = timing
        let saved = storage.readAll(as: OutgoingItem.self)
        isWhole = storage.count == saved.count
        items = saved.filter { $0.state != .sent }.sorted { $0.date < $1.date }
        // The app ended before these had an answer.
        for i in items.indices {
            switch items[i].state {
            case .waiting where items[i].attempts == 0: break
            case .refused, .unclear, .writingDown, .setAside: break
            case .takingBack: items[i].state = .unclear(Self.notTakenBack)
            default: items[i].state = .retrying("The app ended before the hub answered.")
            }
        }
    }

    public func items(for destination: Destination) -> [OutgoingItem] { items.filter { $0.destination.queue == destination.queue } }

    /// Waits until no text is on the wire. The app calls it when it goes into
    /// the background, inside the extra time that iOS gives.
    public func finishSending() async {
        while let task = working.values.first { await task.value }
    }

    /// Throws when the text could not be saved. It is then not sent.
    func add(_ item: OutgoingItem) throws {
        try storage.write(item, item.id + ".json")
        items.append(item)
        pump(item.destination.queue)
    }

    /// The words of a recording, all in one step: with them the text is
    /// complete. It goes out with `goOn`, once the recording is deleted.
    /// Throws when it could not be saved; then nothing has changed.
    func complete(_ item: OutgoingItem, with text: String) throws {
        var whole = item
        whole.text = text
        // As for a typed text: after a long time the owner says if it still fits.
        whole.state = item.isSetAside ? .setAside(needsWords: false) : isYoung(item) ? .waiting : .unclear("It was not sent in time.")
        try storage.write(whole, item.id + ".json")
        if let i = items.firstIndex(where: { $0.id == item.id }) { items[i] = whole }
    }

    func item(of recording: Recording) -> OutgoingItem? { items.first { $0.spoken?.recording == recording.id } }

    func goOn(after recording: Recording) { if let item = item(of: recording) { pump(item.destination.queue) } }

    public func sendAgain(_ id: String) {
        guard let item = item(id), item.needsOwner else { return }
        // Whatever waited too long goes out now, whatever its age.
        change(id) { $0.state = .waiting }
        pump(item.destination.queue)
    }

    public enum TakenBack: Sendable, Equatable {
        /// It never goes out.
        case yes
        /// The agent has it, or may get it.
        case tooLate
        /// The hub gave no clear answer. It stays here and is not sent.
        case notKnown
        /// It stays here as an earlier draft: the field has a text for someone
        /// else, or this device could not save the change (`problems`).
        case kept
    }

    /// Set a text aside, so that it never goes out. The hub is asked first when
    /// it may have the message. It has no way to take a comment back: one that
    /// is unclear is set aside all the same, and the answer is `notKnown`.
    func setAside(_ id: String) async -> TakenBack {
        guard let item = item(id), item.state != .sending, item.state != .takingBack else { return .notKnown }
        guard item.state != .sent else { return .tooLate }
        retries.removeValue(forKey: id)?.cancel()
        // A refusal speaks for its own attempt; the answer of an earlier one may be lost.
        var surely = item.attempts == 0 || item.isSetAside
        if case .refused = item.state, item.attempts == 1 { surely = true }
        if surely { return hold(item, .yes) }
        guard case .agent = item.destination.queue else { return hold(item, .notKnown) }
        change(id) { $0.state = .takingBack }
        switch await client?.withdraw(id) ?? .notKnown {
        case .cancelled: return hold(item, .yes)
        case .tooLate:
            change(id) { $0.state = .sent }
            remove(id)
            pump(item.destination.queue)
            return .tooLate
        case .notKnown:
            change(id) { $0.state = .unclear(Self.notTakenBack) }
            return .notKnown
        }
    }

    private func hold(_ item: OutgoingItem, _ answer: TakenBack) -> TakenBack {
        guard let i = items.firstIndex(where: { $0.id == item.id }) else { return answer }
        items[i].state = .setAside(needsWords: item.awaitsWords)
        do {
            try storage.write(items[i], item.id + ".json")
            problems[item.id] = nil
        } catch { problems[item.id] = error.localizedDescription }
        pump(item.destination.queue)
        return answer
    }

    /// The hub is not in use: nothing goes out again by itself until it is.
    /// Another outbox may work with the same files meanwhile.
    @ObservationIgnored var isPaused = false {
        didSet { if isPaused { stopRetries() } }
    }

    private func stopRetries() {
        for task in retries.values { task.cancel() }
        retries = [:]
    }

    /// The connection is back, or the app is: try now what waits for a retry.
    func wake() {
        guard !isPaused else { return }
        stopRetries()
        for item in items {
            guard isYoung(item) else {
                switch item.state {
                case .retrying(let why): change(item.id) { $0.state = .unclear(why) }
                case .waiting: change(item.id) { $0.state = .unclear("It was not sent in time.") }
                default: break
                }
                continue
            }
            if case .retrying = item.state { change(item.id) { $0.state = .waiting } }
        }
        for queue in Set(items.map(\.destination.queue)) { pump(queue) }
    }

    /// The hub's own copies show now, or had the time to.
    func settle(_ shown: Set<String>) {
        for item in items where item.state == .sent && (shown.contains(item.id) || Date.now.timeIntervalSince(item.date) > 120) {
            items.removeAll { $0.id == item.id }
            onSettled(item)
        }
    }

    // MARK: -

    /// A text this old does not go out by itself any more: it may not fit now.
    private func isYoung(_ item: OutgoingItem) -> Bool { Date.now.timeIntervalSince(item.date) < timing.sendsByItself }

    func item(_ id: String) -> OutgoingItem? { items.first { $0.id == id } }

    private func change(_ id: String, _ edit: (inout OutgoingItem) -> Void) {
        guard let i = items.firstIndex(where: { $0.id == id }) else { return }
        edit(&items[i])
        // The file has the text since `add`; an older state in it is safe,
        // because the id stays the same.
        try? storage.write(items[i], id + ".json")
    }

    /// False: its file is still there, so the item stays, too. Else it would
    /// go out after a new start.
    @discardableResult
    func remove(_ id: String) -> Bool {
        do { try storage.remove(id + ".json") } catch {
            problems[id] = error.localizedDescription
            return false
        }
        items.removeAll { $0.id == id }
        problems[id] = nil
        return true
    }

    private func pump(_ queue: Destination.Queue) {
        guard working[queue] == nil, let client,
              let head = items.first(where: { $0.destination.queue == queue && $0.state != .sent && $0.state != .writingDown && !$0.isSetAside }), head.state == .waiting else { return }
        var sending = head
        sending.state = .sending
        sending.attempts += 1
        do { try storage.write(sending, head.id + ".json") } catch where head.attempts == 0 {
            // Its file would go on saying that it never went out.
            change(head.id) { $0.state = .refused("This device could not save it: \(error.localizedDescription)") }
            return
        } catch {}
        if let i = items.firstIndex(where: { $0.id == head.id }) { items[i] = sending }
        working[queue] = Task { [sending] in
            let outcome = await client.deliver(sending) { done in await MainActor.run { self.uploads[sending.id] = done } }
            uploads[sending.id] = nil
            working[queue] = nil
            finish(sending, outcome)
            pump(queue)
        }
    }

    private func finish(_ item: OutgoingItem, _ outcome: Outcome) {
        switch outcome {
        case .sent(let note):
            change(item.id) { $0.state = .sent }
            try? storage.remove(item.id + ".json") // the hub keeps it now
            onSent(item, note)
        case .refused(let why): change(item.id) { $0.state = .refused(why) }
        case .unclear(let why):
            guard isYoung(item) else { change(item.id) { $0.state = .unclear(why) }; return }
            change(item.id) { $0.state = .retrying(why) }
            if isPaused { return }
            let delay = timing.retries[min(item.attempts, timing.retries.count) - 1]
            retries[item.id] = Task {
                try? await Task.sleep(for: delay)
                guard !Task.isCancelled, case .retrying = self.item(item.id)?.state else { return }
                retries[item.id] = nil
                change(item.id) { $0.state = .waiting }
                pump(item.destination.queue)
            }
        }
    }
}

/// How long things wait. Tests make them short.
struct Timing: Sendable {
    /// Between two looks at the hub while it answers.
    var state: Duration = .seconds(2)
    /// After the first, second, ... look without an answer. The last repeats.
    var away: [Duration] = [1, 2, 4, 8, 15, 30].map { .seconds($0) }
    var screen: Duration = .seconds(2)
    /// Before a text goes out again. The last repeats.
    var retries: [Duration] = [2, 5, 15, 30, 60].map { .seconds($0) }
    var sendsByItself: TimeInterval = 3600
    /// Before a recording goes out again that the hub had no time for.
    var hubBusy: Duration = .seconds(2)
    var longestRecording: Duration = .seconds(Dictation.longest)
}
