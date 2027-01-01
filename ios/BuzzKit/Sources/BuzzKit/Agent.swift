import Foundation

public struct Agent: Identifiable, Hashable, Sendable, Codable {
    /// Its handle, for example "otter".
    public var id: String
    public var teamID: Int?
    /// "claude", "codex", "pi", ...
    public var harness: String
    public var model: String?
    /// The machine it runs on.
    public var machine: String
    /// Its terminal is there. When not, `offlineReason` may say why.
    public var isRunning: Bool
    public var offlineReason: String?
    public var activity: Activity
    /// The line the agent last set with `buzz status`.
    public var statusLine: StatusLine?
    public var facts = Facts()

    /// What to show: `stopped` when it does not run, else what the hub saw.
    public var status: Status { isRunning ? activity.status : .stopped }

    public enum Status: String, Sendable, Codable, CaseIterable {
        case working, idle, needsAttention = "needs_attention", stopped, unknown
    }

    public struct Activity: Hashable, Sendable, Codable {
        public var status: Status
        /// With `needsAttention`: what the agent asks on its screen.
        public var detail: String?
        /// The error its last turn ended with.
        public var error: String?
        public var since: Date?
        /// How full the model's context is, 0 to 100.
        public var contextPercent: Double?
        /// The size of the context as the harness writes it, for example "200k".
        public var contextWindow: String?
        /// The hub worked the percentage out; the harness does not show it.
        public var contextIsEstimate = false
        /// A message waits in the harness for the end of the turn.
        public var hasQueued = false

        public init(_ status: Status = .unknown, detail: String? = nil, error: String? = nil, since: Date? = nil,
                    contextPercent: Double? = nil) {
            self.status = status
            self.detail = detail
            self.error = error
            self.since = since
            self.contextPercent = contextPercent
        }

        enum CodingKeys: String, CodingKey { case status, detail, error, since, context, queued }
        struct Context: Codable { var percent: Double?, window: String?, estimated: Bool? }

        public init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            let context = c.maybe(.context, Context.self)
            self.init(c.maybe(.status) ?? .unknown, detail: c.maybe(.detail), error: c.maybe(.error), since: c.maybe(.since),
                      contextPercent: context?.percent)
            contextWindow = context?.window
            contextIsEstimate = context?.estimated == true
            hasQueued = c.flag(.queued)
        }

        public func encode(to encoder: any Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(status, forKey: .status)
            try c.encodeIfPresent(detail, forKey: .detail)
            try c.encodeIfPresent(error, forKey: .error)
            try c.encodeIfPresent(since, forKey: .since)
            if contextPercent != nil || contextWindow != nil {
                try c.encode(Context(percent: contextPercent, window: contextWindow, estimated: contextIsEstimate), forKey: .context)
            }
            try c.encode(hasQueued, forKey: .queued)
        }
    }

    public struct StatusLine: Hashable, Sendable, Codable {
        public var text: String
        public var date: Date?

        public init(_ text: String, date: Date? = nil) {
            self.text = text
            self.date = date
        }

        enum CodingKeys: String, CodingKey { case text, date = "ts" }
    }

    public init(id: String, teamID: Int? = nil, harness: String = "claude", model: String? = nil, machine: String = "",
                isRunning: Bool = true, offlineReason: String? = nil, activity: Activity = .init(.idle), statusLine: StatusLine? = nil) {
        self.id = id
        self.teamID = teamID
        self.harness = harness
        self.model = model
        self.machine = machine
        self.isRunning = isRunning
        self.offlineReason = offlineReason
        self.activity = activity
        self.statusLine = statusLine
    }

    enum CodingKeys: String, CodingKey {
        case id = "user_id", teamID = "team_id", harness = "flavor", model, machine = "node", isRunning = "pane_alive"
        case offlineReason = "offline_reason", activity, statusLines = "summaries"
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(id: try c.decode(String.self, forKey: .id), teamID: c.maybe(.teamID), harness: c.maybe(.harness) ?? "",
                  model: c.maybe(.model), machine: c.maybe(.machine) ?? "", isRunning: c.flag(.isRunning),
                  offlineReason: c.maybe(.offlineReason), activity: c.maybe(.activity) ?? Activity(),
                  statusLine: c.list(.statusLines, of: StatusLine.self).first)
        facts = try Facts(from: decoder)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encodeIfPresent(teamID, forKey: .teamID)
        try c.encode(harness, forKey: .harness)
        try c.encodeIfPresent(model, forKey: .model)
        try c.encode(machine, forKey: .machine)
        try c.encode(isRunning, forKey: .isRunning)
        try c.encodeIfPresent(offlineReason, forKey: .offlineReason)
        try c.encode(activity, forKey: .activity)
        try c.encode(statusLine.map { [$0] } ?? [], forKey: .statusLines)
        try facts.encode(to: encoder)
    }
}

public struct Team: Identifiable, Hashable, Sendable, Codable {
    public var id: Int
    public var name: String
    /// The handle of the agent that leads it.
    public var queen: String?
    public var members: [String]

    public init(id: Int, name: String, queen: String? = nil, members: [String] = []) {
        self.id = id
        self.name = name
        self.queen = queen
        self.members = members
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(id: try c.decode(Int.self, forKey: .id), name: c.maybe(.name) ?? "", queen: c.maybe(.queen), members: c.list(.members))
    }
}
