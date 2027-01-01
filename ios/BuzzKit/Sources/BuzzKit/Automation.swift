import Foundation

// Two things the hub can do by itself, with the owner's switch for each:
// compact the context of idle queens and the supervisor, and help agents that
// are stuck at a question on their screen. Both are settings of the hub, so
// they count for every device.
//
// A setting is sent once. After an unclear answer the app reads the setting
// again and shows what the hub has; it does not send it again.

/// The hub's compaction of idle agents: its settings, what each harness gets,
/// and what it did lately.
public struct IdleCompaction: Hashable, Sendable, Decodable {
    public var isOn: Bool
    /// From this many tokens in the context.
    public var minTokens: Int
    public var idleMinutes: Int
    public var harnesses: [HarnessMode]
    /// Each queen's and the supervisor's state at the last check.
    public var agents: [AgentState]
    public var recent: [Attempt]

    public static let leastTokens = 1000
    public static let minutes = 1...(24 * 60)

    public struct HarnessMode: Hashable, Sendable, Decodable { public var flavor: String, mode: String, note: String }

    public struct AgentState: Hashable, Sendable, Decodable {
        public var agent: String
        public var state: String
        public var reason: String?
        enum CodingKeys: String, CodingKey { case agent = "user_id", state, reason }
    }

    public struct Attempt: Hashable, Sendable, Decodable, Identifiable {
        public var id: Int
        public var agent: String
        public var date: Date?
        public var result: String
        public var detail: String?
        public var tokens: Int?
        enum CodingKeys: String, CodingKey { case id, agent = "user_id", date = "claimed_at", result, detail, tokens }
        public init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(Int.self, forKey: .id)
            agent = c.maybe(.agent) ?? ""
            date = c.maybe(.date)
            result = c.maybe(.result) ?? ""
            detail = c.maybe(.detail)
            tokens = c.maybe(.tokens)
        }
    }

    enum CodingKeys: String, CodingKey { case settings, harnesses, agents, recent }
    enum SettingKeys: String, CodingKey { case enabled, minTokens = "min_tokens", idleMinutes = "idle_minutes" }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let settings = try c.nestedContainer(keyedBy: SettingKeys.self, forKey: .settings)
        isOn = settings.flag(.enabled)
        minTokens = settings.maybe(.minTokens) ?? 0
        idleMinutes = settings.maybe(.idleMinutes) ?? 0
        harnesses = c.list(.harnesses)
        agents = c.list(.agents)
        recent = c.list(.recent)
    }
}

/// The hub's help for stuck agents: on or off, and what it decided lately.
public struct StuckHelp: Hashable, Sendable, Decodable {
    public var isOn: Bool
    public var looks: [Look]

    public struct Look: Hashable, Sendable, Decodable, Identifiable {
        public var id: Int
        public var agent: String
        public var date: Date?
        public var question: String
        public var rule: String?
        public var key: String?
        public var result: String
        enum CodingKeys: String, CodingKey { case id, agent, date = "started", question, rule, key, result }
        public init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(Int.self, forKey: .id)
            agent = c.maybe(.agent) ?? ""
            date = c.maybe(.date)
            question = c.maybe(.question) ?? ""
            rule = c.maybe(.rule)
            key = c.maybe(.key)
            result = c.maybe(.result) ?? ""
        }
    }

    enum CodingKeys: String, CodingKey { case isOn = "enabled", looks }
    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard c.contains(.isOn) else { throw HubError.notBuzz(status: 200) }
        isOn = c.flag(.isOn)
        looks = c.list(.looks)
    }
}

/// A setting after a change: what the hub has now, and what to say.
public struct SettingResult<Value: Hashable & Sendable>: Hashable, Sendable {
    /// What the hub has. Nil when it could not be read.
    public var value: Value?
    /// Nil when the change went through.
    public var problem: String?
}

extension Hub {
    public func idleCompaction() async throws(HubError) -> IdleCompaction {
        do { return try await client.get("/idle-compact", as: IdleCompaction.self) } catch { throw HubError(error) }
    }

    /// Change one or more settings; nil keeps one as it is.
    public func changeIdleCompaction(on: Bool? = nil, minTokens: Int? = nil, idleMinutes: Int? = nil) async -> SettingResult<IdleCompaction> {
        struct Body: Encodable, Sendable { var enabled: Bool?, min_tokens: Int?, idle_minutes: Int? }
        if let minTokens, minTokens < IdleCompaction.leastTokens {
            return SettingResult(value: try? await idleCompaction(), problem: "At least \(IdleCompaction.leastTokens) tokens.")
        }
        if let idleMinutes, !IdleCompaction.minutes.contains(idleMinutes) {
            return SettingResult(value: try? await idleCompaction(), problem: "Between 1 minute and a day.")
        }
        guard on != nil || minTokens != nil || idleMinutes != nil else { return SettingResult(value: try? await idleCompaction()) }
        return await changeSetting("/idle-compact", Body(enabled: on, min_tokens: minTokens, idle_minutes: idleMinutes)) {
            try await idleCompaction()
        }
    }

    public func stuckHelp() async throws(HubError) -> StuckHelp {
        do { return try await client.get("/unblock", as: StuckHelp.self) } catch { throw HubError(error) }
    }

    public func changeStuckHelp(on: Bool) async -> SettingResult<StuckHelp> {
        struct Body: Encodable, Sendable { var enabled: Bool }
        return await changeSetting("/unblock", Body(enabled: on)) { try await stuckHelp() }
    }

    /// PUT once; the answer is the new view. When it is not clear, read the
    /// view again to show what the hub has.
    private func changeSetting<Value: Decodable & Hashable & Sendable>(_ path: String, _ body: some Encodable & Sendable,
                                                                      read: () async throws -> Value) async -> SettingResult<Value> {
        do {
            let reply = try await client.change("PUT", path, body)
            if let value = try? JSONDecoder.buzz.decode(Value.self, from: reply.body) { return SettingResult(value: value) }
            return SettingResult(value: try? await read(), problem: "Not confirmed. This is what the hub has now.")
        } catch {
            let error = HubError(error)
            let problem = error.isUnclear ? "Not confirmed. This is what the hub has now." : "Not changed: \(error.localizedDescription)"
            return SettingResult(value: try? await read(), problem: problem)
        }
    }
}
