import Foundation

// Teams: make, edit, order and remove them, and move an agent to one. Also
// the harness filter of the agent list.
//
// Rules (Full.org):
// - A change of a team sends only the fields that changed. Sending the same
//   queen again makes the hub send the queen's start message again.
// - Removing a team asks first. Moving a queen out of its team warns first;
//   the web page does not.
// - No request has an id: after an unclear answer it is "not confirmed", the
//   state is read again, and nothing is sent again by itself.

/// The owner's edit of one team, as a form holds it.
public struct TeamEdit: Hashable, Sendable {
    public var name: String
    /// Nil: no queen.
    public var queen: String?
    /// Sent with a new queen: what the team is for.
    public var objective = ""
    /// The team as it was when the form opened. A field the owner did not
    /// touch is not sent, even when the team changed meanwhile elsewhere:
    /// else a rename would bring an old queen back.
    private let openName: String
    private let openQueen: String?

    public init(_ team: Team) {
        name = team.name
        queen = team.queen
        openName = team.name
        openQueen = team.queen
    }

    /// The fields the owner changed, as the hub takes them; not those that
    /// the team has already. Empty: nothing to save.
    func changes(from team: Team) -> [String: String?] {
        var body: [String: String?] = [:]
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if name != openName && name != team.name { body["name"] = name }
        let queen = queen.flatMap { $0.isEmpty ? nil : $0 }
        if queen != openQueen && queen != team.queen {
            body["queen"] = .some(queen)
            if queen != nil {
                let objective = objective.trimmingCharacters(in: .whitespacesAndNewlines)
                body["objective"] = .some(objective.isEmpty ? nil : objective)
            }
        }
        return body
    }
}

/// A removal of a team, with the question to ask first. Made by `Hub.askToRemove`.
public struct TeamRemoval: Hashable, Sendable {
    public let team: Int
    public let question: String
    fileprivate init(team: Int, question: String) {
        self.team = team
        self.question = question
    }
}

/// A move of an agent to a team, or out of all teams. Made by `Hub.askToMove`.
public struct TeamMove: Hashable, Sendable {
    public let agent: String
    /// Nil: out of every team.
    public let team: Int?
    /// Ask this first when it is there: the agent is a queen and leaves its team.
    public let warning: String?
    fileprivate init(agent: String, team: Int?, warning: String?) {
        self.agent = agent
        self.team = team
        self.warning = warning
    }
}

/// The null that `[String: String?]` needs to send.
private struct Fields: Encodable, Sendable {
    var values: [String: String?]
    func encode(to encoder: any Encoder) throws {
        struct Key: CodingKey {
            var stringValue: String
            var intValue: Int? { nil }
            init(stringValue: String) { self.stringValue = stringValue }
            init?(intValue: Int) { nil }
        }
        var c = encoder.container(keyedBy: Key.self)
        for (key, value) in values {
            if let value { try c.encode(value, forKey: Key(stringValue: key)) } else { try c.encodeNil(forKey: Key(stringValue: key)) }
        }
    }
}

extension Hub {
    /// Make a new team.
    public func createTeam(_ name: String) async -> ControlResult {
        struct Body: Encodable, Sendable { var name: String }
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return .refused("A team needs a name.") }
        return await once("new team", busy: "A new team is already on its way. Wait for its answer.") {
            await teamChange("POST", "/teams", Body(name: name), done: "Team \(name) made.",
                             unclear: "Team not confirmed. Look at the team list before trying again.", failed: "Could not make the team")
        }
    }

    /// Save the fields of the edit that changed; nothing when none did.
    public func save(_ edit: TeamEdit, of team: Team) async -> ControlResult {
        guard !edit.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return .refused("A team needs a name.") }
        let changes = edit.changes(from: team)
        guard !changes.isEmpty else { return .done("Nothing changed.") }
        return await teamChange("PATCH", "/teams/\(team.id)", Fields(values: changes), done: "Saved.",
                                unclear: "Saving not confirmed. Look at the team before trying again.", failed: "Could not save \(team.name)")
    }

    public func askToRemove(_ team: Team) -> TeamRemoval {
        TeamRemoval(team: team.id, question: "Remove team \(team.name)? Its agents keep running.")
    }

    public func remove(_ removal: TeamRemoval) async -> ControlResult {
        let name = team(removal.team)?.name ?? "the team"
        return await teamChange("DELETE", "/teams/\(removal.team)", nil, done: "Removed \(name).",
                                unclear: "Removal not confirmed. Look at the team list before trying again.", failed: "Could not remove \(name)")
    }

    /// Put the teams in this order, as after a drag in the list.
    public func reorderTeams(_ ids: [Int]) async -> ControlResult {
        struct Body: Encodable, Sendable { var order: [Int] }
        return await teamChange("POST", "/teams/reorder", Body(order: ids), done: "Order saved.",
                                unclear: "The order is not confirmed. Look at the list before moving more teams.",
                                failed: "Could not save the order")
    }

    /// The move, with a warning when the agent is the queen of the team it leaves.
    public func askToMove(_ agent: String, to team: Int?) -> TeamMove {
        let from = self.agent(agent)?.teamID.flatMap { self.team($0) }
        var warning: String?
        if let from, from.queen == agent, from.id != team {
            warning = "\(agent) is the queen of \(from.name). Moving it leaves \(from.name) without a queen, and \(agent) is told to hand over."
        }
        return TeamMove(agent: agent, team: team, warning: warning)
    }

    public func move(_ move: TeamMove) async -> ControlResult {
        struct Body: Encodable, Sendable {
            var team_id: Int?
            func encode(to encoder: any Encoder) throws {
                enum Keys: CodingKey { case team_id }
                var c = encoder.container(keyedBy: Keys.self)
                try c.encode(team_id, forKey: .team_id) // null: out of every team
            }
        }
        let place = move.team.flatMap { team($0)?.name }.map { "to \($0)" } ?? "out of its team"
        return await teamChange("POST", "/agents/\(HubClient.escaped(move.agent))/team", Body(team_id: move.team), done: "Moved \(move.agent) \(place).",
                                unclear: "The move is not confirmed. Look at the list before trying again.", failed: "Could not move \(move.agent)")
    }

    private func teamChange(_ method: String, _ path: String, _ body: (any Encodable & Sendable)?, done: String, unclear: String,
                            failed: String) async -> ControlResult {
        let result: ControlResult
        do {
            try await client.change(method, path, body)
            result = .done(done)
        } catch {
            let error = HubError(error)
            result = error.isUnclear ? .notConfirmed(unclear) : .refused("\(failed): \(error.localizedDescription)")
        }
        await refresh()
        return result
    }
}

// MARK: The harness filter

/// A harness, as the list's filter and the bees show it.
public struct Harness: Hashable, Sendable, Identifiable {
    public var id: String
    public var label: String

    /// Each one that can be started, and "generic" for the rest.
    public static let all = [Harness(id: "claude", label: "Claude"), Harness(id: "codex", label: "Codex"), Harness(id: "pi", label: "Pi"),
                             Harness(id: "agy", label: "Antigravity"), Harness(id: "hermes", label: "Hermes"),
                             Harness(id: "generic", label: "Generic")]

    /// The harness an agent counts under.
    public static func of(_ agent: Agent) -> Harness {
        let key = agent.harness.lowercased()
        return all.first { $0.id == key } ?? all.last!
    }

    /// What the filter offers: every one, and "generic" only while a generic agent runs.
    public static func choices(_ agents: [Agent]) -> [Harness] {
        let generic = agents.contains { $0.isRunning && of($0).id == "generic" }
        return all.filter { $0.id != "generic" || generic }
    }
}

extension Agent {
    /// Does a filter for `harness` show it? Nil shows all.
    public func isShown(by harness: Harness?) -> Bool { harness.map { Harness.of(self) == $0 } ?? true }
}
