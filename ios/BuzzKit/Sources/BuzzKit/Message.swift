import Foundation

/// One message as the hub has it.
public struct Message: Identifiable, Hashable, Sendable, Codable {
    public static let owner = "owner"

    public var id: Int
    public var sender: String
    public var recipient: String
    /// Markdown.
    public var text: String
    /// The short label a sender may give, for example "task #12".
    public var context: String?
    public var date: Date
    public var status: Status
    /// Why it is held, or why it was not delivered.
    public var statusReason: String?
    public var attachments: [String]
    /// The message this one answers.
    public var replyTo: Quote?
    public var clientID: String?
    public var facts = Facts()
    /// Grows with every change of any message.
    var revision: Int

    public var isFromOwner: Bool { sender == Self.owner }

    public enum Status: String, Sendable, Codable {
        case delivered
        /// The hub has it and types it when the agent is ready.
        case held
        /// The hub is typing it now.
        case pending
        /// It was typed, but the hub could not see if it arrived.
        case unknown
        case failed, cancelled
        /// A word this version does not know.
        case other
    }

    public struct Quote: Hashable, Sendable, Codable {
        public var id: Int
        public var sender: String
        /// The start of the text.
        public var text: String

        public init(id: Int, sender: String, text: String) {
            self.id = id
            self.sender = sender
            self.text = text
        }
    }

    public init(id: Int, from sender: String, to recipient: String = Message.owner, _ text: String, context: String? = nil,
                date: Date = .now, status: Status = .delivered, statusReason: String? = nil, attachments: [String] = [],
                replyTo: Quote? = nil, clientID: String? = nil) {
        self.id = id
        self.sender = sender
        self.recipient = recipient
        self.text = text
        self.context = context
        self.date = date
        self.status = status
        self.statusReason = statusReason
        self.attachments = attachments
        self.replyTo = replyTo
        self.clientID = clientID
        revision = 0
    }

    enum CodingKeys: String, CodingKey {
        case id, sender, recipient, text = "content", context, date = "ts", status, attachments, clientID = "client_id"
        case replyTo = "reply_to", quote = "reply_preview", revision = "rev"
        case deliveryError = "delivery_error", heldReason = "held_reason"
    }

    struct Preview: Codable { var sender: String?, content: String? }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let status = c.maybe(.status, Status.self) ?? .other
        var quote: Quote?
        if let id = c.maybe(.replyTo, Int.self) {
            let preview = c.maybe(.quote, Preview.self)
            quote = Quote(id: id, sender: preview?.sender ?? "", text: preview?.content ?? "")
        }
        self.init(id: try c.decode(Int.self, forKey: .id), from: c.maybe(.sender) ?? "", to: c.maybe(.recipient) ?? "",
                  c.maybe(.text) ?? "", context: c.maybe(.context), date: c.maybe(.date) ?? .distantPast, status: status,
                  statusReason: c.maybe(status == .held ? .heldReason : .deliveryError), attachments: c.list(.attachments),
                  replyTo: quote, clientID: c.maybe(.clientID))
        revision = c.maybe(.revision) ?? 0
        facts = try Facts(from: decoder)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(sender, forKey: .sender)
        try c.encode(recipient, forKey: .recipient)
        try c.encode(text, forKey: .text)
        try c.encodeIfPresent(context, forKey: .context)
        try c.encode(date, forKey: .date)
        try c.encode(status, forKey: .status)
        try c.encodeIfPresent(statusReason, forKey: status == .held ? .heldReason : .deliveryError)
        try c.encode(attachments, forKey: .attachments)
        try c.encodeIfPresent(clientID, forKey: .clientID)
        try c.encodeIfPresent(replyTo?.id, forKey: .replyTo)
        try c.encodeIfPresent(replyTo.map { Preview(sender: $0.sender, content: $0.text) }, forKey: .quote)
        try c.encode(revision, forKey: .revision)
        try facts.encode(to: encoder)
    }
}

/// Something an agent asked the owner.
public struct Question: Identifiable, Hashable, Sendable, Codable {
    /// Stays the same while the question waits.
    public var id: String { entry.map { "q\($0)" } ?? "m\(message.id)" }
    public var agent: String
    /// The question alone, one line.
    public var text: String
    /// The whole message it comes from. An answer replies to this one.
    public var message: Message
    /// Why it is on the list, when somebody else put it there.
    public var reason: String?
    public var taskIDs: [Int]
    /// The owner wrote something later that may be the answer.
    public var maybeAnswered: Bool
    /// The hub keeps this question on its list, so the owner can close it
    /// without an answer (`Hub.close`).
    public var canClose: Bool { entry != nil && version != nil }

    /// Its number and version on the hub's list. Nil: the hub only saw that
    /// the agent's last message asks something.
    var entry: Int?
    var version: Int?
    var why: String
    public internal(set) var isClosed: Bool
    /// The message with which the hub's nightly brief settled it.
    public var settledBy: Evidence?

    public struct Evidence: Hashable, Sendable, Codable {
        public var id: Int
        /// Nil: that message is gone.
        public var sender: String?
        public var date: Date?

        enum CodingKeys: String, CodingKey { case id, sender, date = "ts" }
    }

    /// The hub's list also has closed questions, and chats that merely end
    /// with an agent's message.
    var isOpen: Bool { !isClosed && why != "last" }

    public init(agent: String, text: String, message: Message, reason: String? = nil, taskIDs: [Int] = [],
                maybeAnswered: Bool = false, listed entry: Int? = nil) {
        self.agent = agent
        self.text = text
        self.message = message
        self.reason = reason
        self.taskIDs = taskIDs
        self.maybeAnswered = maybeAnswered
        self.entry = entry
        version = entry == nil ? nil : 1
        why = "asked"
        isClosed = false
    }

    enum CodingKeys: String, CodingKey {
        case entry = "id", version, agent = "user_id", text = "question", message, reason, taskIDs = "task_ids"
        case maybeAnswered = "maybe_answered", why, isClosed = "closed", settledBy = "resolution"
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        agent = try c.decode(String.self, forKey: .agent)
        message = try c.decode(Message.self, forKey: .message)
        // Here the hub leaves out who wrote it.
        if message.sender.isEmpty { message.sender = agent }
        if message.recipient.isEmpty { message.recipient = Message.owner }
        text = c.maybe(.text) ?? message.text
        reason = c.maybe(.reason)
        taskIDs = c.list(.taskIDs)
        maybeAnswered = c.flag(.maybeAnswered)
        entry = c.maybe(.entry)
        version = c.maybe(.version)
        why = c.maybe(.why) ?? "asked"
        isClosed = c.flag(.isClosed)
        settledBy = c.maybe(.settledBy)
    }
}

extension Message {
    /// The first bubble after a change of speaker, a break or midnight gets a time.
    public func beginsGroup(after previous: Message?, calendar: Calendar = .current) -> Bool {
        guard let previous, previous.sender == sender, previous.recipient == recipient,
              calendar.isDate(date, inSameDayAs: previous.date) else { return true }
        return !(0..<300).contains(date.timeIntervalSince(previous.date))
    }
}
