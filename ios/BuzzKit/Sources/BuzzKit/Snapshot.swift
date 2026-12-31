import Foundation

/// Everything the hub's `/api/state` told, at one moment.
public struct Snapshot: Sendable, Codable, Equatable {
    /// When the hub last said that this is how things are.
    public var date: Date
    public var agents: [Agent]
    /// In the owner's order.
    public var teams: [Team]
    /// The newest messages of all chats, also between agents, oldest first.
    public var messages: [Message]
    /// The unfinished tasks and those closed in the last day.
    public var tasks: [BuzzTask]
    /// How many tasks there are in all.
    public var taskCounts: [BuzzTask.Status: Int]
    public var questions: [Question]
    /// The agent the owner asks about all others.
    public var supervisor: String?

    // Optional so snapshots saved before the app read this section still load.
    fileprivate var stuck: [Blockage]?

    public struct ScreenAlert: Identifiable, Equatable, Sendable {
        public let id: String
        public let detail: String
        public let running: Bool
    }

    public var screenAlerts: [ScreenAlert] {
        let blocked = stuck ?? []
        let names = Set(blocked.map(\.user_id))
        let prompts = agents.filter { $0.status == .needsAttention && !names.contains($0.id) }
            .sorted { ($0.activity.since ?? .distantPast) < ($1.activity.since ?? .distantPast) }
        return prompts.map {
            let text = $0.activity.detail ?? ""
            return ScreenAlert(id: $0.id, detail: text.isEmpty ? "Waiting for input" : text, running: true)
        } + blocked.map {
            ScreenAlert(id: $0.user_id, detail: "\($0.why) · \($0.minutes) min · \($0.waiting) waiting", running: $0.running)
        }
    }

    public init(date: Date = .now, agents: [Agent] = [], teams: [Team] = [], messages: [Message] = [], tasks: [BuzzTask] = [],
                taskCounts: [BuzzTask.Status: Int]? = nil, questions: [Question] = [], supervisor: String? = nil) {
        self.date = date
        self.agents = agents
        self.teams = teams
        self.messages = messages
        self.tasks = tasks
        self.taskCounts = taskCounts ?? Dictionary(grouping: tasks, by: \.status).mapValues(\.count)
        self.questions = questions
        self.supervisor = supervisor
    }
}

private struct Blockage: Codable, Equatable, Sendable {
    let user_id: String
    let why: String
    let minutes: Int
    let waiting: Int
    let running: Bool
}

/// Puts the hub's answers together. The hub sends only the sections that
/// changed since the copy the app names in X-State-Have; messages can come as
/// the changed rows and the ids of all rows (web/src/state-delta.js is the
/// page's version of this).
struct StateMemory: Sendable {
    private(set) var snapshot: Snapshot?
    private var agents: [Agent] = []
    private var activity: [String: Agent.Activity] = [:]
    private var boot = ""
    private var stamps: [String: String] = [:]
    private var etag: String?

    var headers: [String: String] {
        guard let etag, let snapshot else { return [:] }
        let revision = snapshot.messages.map(\.revision).max() ?? 0
        let have = ["boot:\(boot)", "rev:\(revision)"] + stamps.sorted { $0.key < $1.key }.map { "\($0.key):\($0.value)" }
        return ["If-None-Match": etag, "X-State-Have": have.joined(separator: ",")]
    }

    /// The hub said that nothing changed.
    mutating func confirm(at date: Date) { snapshot?.date = date }

    /// False: the answer builds on a copy this memory does not hold. Forget
    /// everything then, and ask again.
    mutating func apply(_ reply: HubReply, at date: Date) throws -> Bool {
        guard let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body) else {
            throw HubError.notBuzz(status: reply.status)
        }
        let known = answer.boot == boot ? stamps : [:]
        var next = known.isEmpty ? Snapshot(date: date) : snapshot ?? Snapshot(date: date)
        for (section, stamp) in answer.stamps where !answer.sections.contains(section) {
            if known[section] == stamp { continue }
            guard section == "messages", let delta = answer.delta, let full = Self.rebuild(next.messages, delta) else { return false }
            next.messages = full
        }
        if answer.sections.contains("recipients") { agents = answer.agents }
        if answer.sections.contains("activity") { activity = answer.activity }
        next.date = date
        next.agents = agents.map { agent in
            var agent = agent
            agent.activity = activity[agent.id] ?? Agent.Activity()
            return agent
        }
        if answer.sections.contains("teams") { next.teams = answer.teams }
        if answer.sections.contains("messages") { next.messages = answer.messages }
        if answer.sections.contains("tasks") { next.tasks = answer.tasks }
        if answer.sections.contains("task_counts") {
            next.taskCounts = Dictionary(answer.taskCounts.map { (BuzzTask.Status(rawValue: $0.key) ?? .other, $0.value) }, uniquingKeysWith: +)
        }
        if answer.sections.contains("stuck") { next.stuck = answer.stuck }
        if answer.sections.contains("waiting") { next.questions = answer.waiting.filter(\.isOpen) }
        if answer.sections.contains("supervisor") { next.supervisor = answer.supervisor }
        snapshot = next
        boot = answer.boot
        stamps = answer.stamps
        etag = reply.headers["etag"]
        return true
    }

    private static func rebuild(_ held: [Message], _ delta: Delta) -> [Message]? {
        let old = Dictionary(held.map { ($0.id, $0) }, uniquingKeysWith: { _, b in b })
        let fresh = Dictionary(delta.items.map { ($0.id, $0) }, uniquingKeysWith: { _, b in b })
        var all: [Message] = []
        for pair in delta.window {
            guard pair.count == 2, let message = fresh[pair[0]] ?? old[pair[0]], message.revision == pair[1] else { return nil }
            all.append(message)
        }
        return all
    }

    struct Delta: Decodable {
        var window: [[Int]]
        var items: [Message]

        enum CodingKeys: CodingKey { case window, items }

        init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            window = try c.decode([[Int]].self, forKey: .window)
            items = c.list(.items)
        }
    }

    private struct Answer: Decodable {
        var boot: String
        var stamps: [String: String]
        /// The sections this answer has, also those the app does not read.
        var sections: Set<String>
        var delta: Delta?
        var agents: [Agent], activity: [String: Agent.Activity], teams: [Team], messages: [Message], tasks: [BuzzTask]
        var stuck: [Blockage]
        var taskCounts: [String: Int], waiting: [Question], supervisor: String?

        struct Key: CodingKey {
            var stringValue: String
            var intValue: Int? { nil }
            init(_ name: String) { stringValue = name }
            init?(stringValue: String) { self.init(stringValue) }
            init?(intValue: Int) { nil }
        }

        struct Supervisor: Decodable { var user_id: String? }

        init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: Key.self)
            boot = try c.decode(String.self, forKey: Key("boot"))
            stamps = try c.decode([String: String].self, forKey: Key("stamps"))
            sections = Set(c.allKeys.map(\.stringValue)).intersection(stamps.keys)
            delta = c.maybe(Key("messages_delta"))
            agents = c.list(Key("recipients")).filter { $0.id != Message.owner }
            activity = c.dictionary(Key("activity"))
            teams = c.list(Key("teams"))
            messages = c.list(Key("messages"))
            tasks = c.list(Key("tasks"))
            taskCounts = c.dictionary(Key("task_counts"))
            stuck = c.list(Key("stuck"))
            waiting = c.list(Key("waiting"))
            supervisor = c.maybe(Key("supervisor"), Supervisor.self)?.user_id
        }
    }
}
