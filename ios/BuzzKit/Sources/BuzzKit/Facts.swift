import Foundation

// What the full app shows beyond the basics: one `facts` for each model, read
// from the same object of the hub's answer. All of it may be missing.

/// A field that is nil when it is missing, null or of another type.
@propertyWrapper public struct Maybe<Value: Codable & Hashable & Sendable>: Codable, Hashable, Sendable {
    public var wrappedValue: Value?
    public init(wrappedValue: Value?) { self.wrappedValue = wrappedValue }
}

// The code that Swift writes for a model calls these two for its `@Maybe` fields.
extension KeyedDecodingContainer {
    func decode<Value>(_ type: Maybe<Value>.Type, forKey key: Key) throws -> Maybe<Value> {
        if let value = maybe(key, Value.self) { return Maybe(wrappedValue: value) }
        // SQLite's 0 and 1.
        if Value.self == Bool.self, let number = maybe(key, Int.self) { return Maybe(wrappedValue: (number != 0) as? Value) }
        return Maybe(wrappedValue: nil)
    }
}

extension KeyedEncodingContainer {
    mutating func encode<Value>(_ field: Maybe<Value>, forKey key: Key) throws {
        try encodeIfPresent(field.wrappedValue, forKey: key)
    }
}

extension Agent {
    public struct Facts: Hashable, Sendable, Codable {
        @Maybe public var effort: String?
        /// Where its terminal is, for example "work:3.1".
        @Maybe public var pane: String?
        @Maybe public var folder: String?
        @Maybe public var registered: Date?
        @Maybe public var instructions: String?
        /// The owner's own line about it.
        @Maybe public var ownerNote: String?
        /// How many status lines the hub has of it.
        @Maybe public var statusLineCount: Int?
        /// What the hub knows about its conversation that the owner should read.
        @Maybe public var conversationNote: String?
        /// Why it cannot move to another harness. Nil: it can.
        @Maybe public var noSwitch: String?
        /// The harness it came from and can go back to.
        @Maybe public var switchedFrom: String?
        /// How many messages it got or sent since then.
        @Maybe public var sinceSwitch: Int?
        /// What to type so that it compacts its context. Nil: it cannot.
        @Maybe public var compactCommand: String?
        /// The keys of its harness that the terminal offers.
        @Maybe public var controlKeys: [ControlKey]?
        /// The hub's own, not to be retired with the others.
        @Maybe public var isReserved: Bool?

        public init() {}

        enum CodingKeys: String, CodingKey {
            case effort, pane = "pane_label", folder = "cwd", registered = "registered_at", instructions, ownerNote = "owner_note"
            case statusLineCount = "summary_total", conversationNote = "conversation_note", noSwitch = "no_switch"
            case switchedFrom = "switched_from", sinceSwitch = "since_switch", compactCommand = "compact_command"
            case controlKeys = "control_keys", isReserved = "reserved"
        }
    }

    public struct ControlKey: Hashable, Sendable, Codable {
        /// As the hub wants it back, for example "C-c".
        public var key: String
        public var label: String
        /// What it does.
        public var title: String?

        public init(key: String, label: String, title: String? = nil) {
            self.key = key
            self.label = label
            self.title = title
        }
    }
}

extension Message {
    public struct Facts: Hashable, Sendable, Codable {
        /// The agent asked for an alert with it.
        @Maybe public var notifies: Bool?
        /// When the hub typed it.
        @Maybe public var typed: Date?
        @Maybe public var heldSince: Date?
        /// It was typed, and the hub waits to see it in the agent's history.
        @Maybe public var awaitsHistory: Bool?
        @Maybe public var isInHistory: Bool?
        /// The owner cancelled it, and the hub has not done so yet.
        @Maybe public var isCancelling: Bool?
        @Maybe public var pinned: Date?

        public init() {}

        enum CodingKeys: String, CodingKey {
            case notifies = "notify", typed = "typed_at", heldSince = "held_since", awaitsHistory = "history_wait"
            case isInHistory = "in_history", isCancelling = "cancel_wanted", pinned = "pinned_at"
        }
    }
}

/// A machine with agents.
public struct Machine: Identifiable, Hashable, Sendable, Codable {
    public var id: String { name }
    public var name: String
    /// The hub runs on it.
    public var isLocal: Bool
    public var isConnected: Bool
    /// It runs an older Buzz than the hub.
    public var isOutdated: Bool
    public var lastSeen: Date?
    /// The folders a new agent may start in.
    public var spawnFolders: [String]
    public var harnesses: [String]

    public init(name: String, isLocal: Bool = false, isConnected: Bool = true, isOutdated: Bool = false, lastSeen: Date? = nil,
                spawnFolders: [String] = [], harnesses: [String] = []) {
        self.name = name
        self.isLocal = isLocal
        self.isConnected = isConnected
        self.isOutdated = isOutdated
        self.lastSeen = lastSeen
        self.spawnFolders = spawnFolders
        self.harnesses = harnesses
    }

    enum CodingKeys: String, CodingKey {
        case name, isLocal = "local", isConnected = "connected", isOutdated = "outdated", lastSeen = "last_seen"
        case spawnFolders = "spawn_dirs", harnesses
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(name: try c.decode(String.self, forKey: .name), isLocal: c.flag(.isLocal), isConnected: c.flag(.isConnected),
                  isOutdated: c.flag(.isOutdated), lastSeen: c.maybe(.lastSeen), spawnFolders: c.list(.spawnFolders),
                  harnesses: c.list(.harnesses))
    }
}

/// An agent that is gone; its messages stay.
public struct RetiredAgent: Identifiable, Hashable, Sendable, Codable {
    /// The name its messages are kept under.
    public var id: String
    public var name: String
    public var retired: Date

    public init(id: String, name: String, retired: Date) {
        self.id = id
        self.name = name
        self.retired = retired
    }

    enum CodingKeys: String, CodingKey { case id = "archive_id", name = "original_id", retired = "retired_at" }
}
