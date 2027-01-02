import Foundation
import Observation

// The agent's details sheet and the new-agent sheet: the owner's note, the
// kept status lines, the model, and starting a new agent.
//
// None of these requests has an id. After an unclear answer the result is
// "not confirmed" and the state is read again; nothing is sent again by
// itself. This matters most for a new agent: a second try could open a
// second window.

/// A status line the hub keeps, with where it came from.
public struct KeptLine: Hashable, Sendable, Codable {
    public var text: String
    public var date: Date
    /// "said by the agent", "noted by you", "from its pane title".
    public var source: String

    enum CodingKeys: String, CodingKey { case text, date = "ts", source }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        text = try c.decode(String.self, forKey: .text)
        date = c.maybe(.date) ?? .distantPast
        let from: String = c.maybe(.source) ?? ""
        source = ["owner": "noted by you", "agent": "said by the agent", "title": "from its pane title"][from] ?? from
    }
}

/// What a new agent can be: the harnesses with their models and levels, the
/// models a switch can take, and the terminals on each machine.
public struct SpawnOptions: Hashable, Sendable, Decodable {
    public var harnesses: [HarnessOption]
    /// For a switch to each harness.
    public var switchModels: [String: [String]]
    /// For each connected machine.
    public var terminals: [String: [TerminalOption]]

    public struct HarnessOption: Hashable, Sendable, Decodable {
        public var flavor: String
        public var models: [String]
        /// The levels a new agent with no model named can take.
        public var efforts: [String]
        /// The models that take other levels.
        public var modelEfforts: [String: [String]]

        /// The levels for this model, or for the harness's own default model.
        public func levels(for model: String?) -> [String] { model.flatMap { modelEfforts[$0] } ?? efforts }

        enum CodingKeys: String, CodingKey { case flavor, models, efforts, modelEfforts = "model_efforts" }
        public init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            flavor = try c.decode(String.self, forKey: .flavor)
            models = c.list(.models)
            efforts = c.list(.efforts)
            modelEfforts = c.maybe(.modelEfforts) ?? [:]
        }
    }

    public struct TerminalOption: Hashable, Sendable, Decodable {
        public var name: String
        public var isAvailable: Bool
        public var reason: String?

        enum CodingKeys: String, CodingKey { case name, isAvailable = "available", reason }
        public init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decode(String.self, forKey: .name)
            isAvailable = c.flag(.isAvailable)
            reason = c.maybe(.reason)
        }
    }

    enum CodingKeys: String, CodingKey { case harnesses, switchModels = "switch_models", terminals }
    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard c.contains(.harnesses) else { throw HubError.notBuzz(status: 200) }
        harnesses = c.list(.harnesses)
        switchModels = c.maybe(.switchModels) ?? [:]
        terminals = (c.maybe(.terminals, [String: [Lossy<TerminalOption>]].self) ?? [:]).mapValues { $0.compactMap(\.value) }
    }
}

/// The owner's choices for a new agent.
public struct NewAgent: Hashable, Sendable {
    public var harness = "claude"
    /// Nil: the harness's default.
    public var model: String?
    /// Nil: the harness's default level.
    public var effort: String?
    /// Nil: the hub's own machine.
    public var machine: String?
    /// Nil: the machine's first start folder.
    public var folder: String?
    public var terminal = "tmux"

    public init() {}
}

extension Hub {
    public static let noteLimit = 1000

    /// Save the owner's note about an agent. An empty one clears it.
    public func setOwnerNote(_ text: String, for agent: String) async -> ControlResult {
        struct Body: Encodable, Sendable { var text: String }
        guard text.count <= Self.noteLimit else {
            return .refused("The note is too long: \(text.count) characters, the limit is \(Self.noteLimit).")
        }
        return await detailChange("PUT", "/agents/\(HubClient.escaped(agent))/owner-note", Body(text: text),
                                  done: text.isEmpty ? "Note cleared." : "Note saved.", what: "The note", failed: "Could not save the note")
    }

    /// Every status line the hub keeps of an agent, newest first.
    public func statusLines(of agent: String) async throws(HubError) -> [KeptLine] {
        struct Answer: Decodable, Sendable {
            var summaries: [String: [KeptLine]]
            enum CodingKeys: CodingKey { case summaries }
            init(from decoder: any Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                guard c.contains(.summaries) else { throw HubError.notBuzz(status: 200) }
                summaries = c.dictionary(.summaries, of: [Lossy<KeptLine>].self).mapValues { $0.compactMap(\.value) }
            }
        }
        do {
            let answer = try await client.get("/api/summaries?user=\(HubClient.escaped(agent))", as: Answer.self)
            return (answer.summaries[agent] ?? []).sorted { $0.date > $1.date }
        } catch { throw HubError(error) }
    }

    /// The harnesses whose model the hub can change in the running session.
    /// For the others the model is a label only.
    public static let modelSwitching = ["claude", "codex", "pi", "agy"]

    /// Change the model of an agent's session, or only its label.
    /// Only through `AgentControls.changeModel(to:)`, which holds the lock.
    func changeModel(of agent: String, to model: String) async -> ControlResult {
        struct Body: Encodable, Sendable { var model: String }
        let model = model.trimmingCharacters(in: .whitespacesAndNewlines)
        let harness = self.agent(agent)?.harness.lowercased() ?? ""
        let switches = Self.modelSwitching.contains(harness)
        if model == (self.agent(agent)?.model ?? "") { return .done("Nothing changed.") }
        if switches, model.isEmpty { return .refused("Name a model.") }
        let path = "/agents/\(HubClient.escaped(agent))/\(switches ? "switch-model" : "model")"
        let result: ControlResult
        do {
            let reply = try await client.ask("POST", path, Body(model: model), timeout: AgentControls.launchTimeout)
            struct Detail: Codable, Hashable, Sendable { @Maybe var screen: String? }
            struct Refusal: Decodable { @Maybe var detail: Detail? }
            let screen = (try? JSONDecoder.buzz.decode(Refusal.self, from: reply.body))?.detail?.screen
            do {
                _ = try HubClient.judge(reply)
                result = .done(switches ? "\(agent) now runs \(model)." : "The label says \(model).")
            } catch {
                let error = HubError(error)
                let last = screen.map { "\n\nLast screen:\n\($0)" } ?? ""
                result = error.isUnclear ? .notConfirmed("The model change is not confirmed. Look at the agent.\(last)")
                    : .refused("Could not change the model of \(agent): \(error.localizedDescription)\(last)")
            }
        } catch {
            result = .notConfirmed("The model change is not confirmed. Look at the agent.")
        }
        await refresh()
        return result
    }

    /// What a new agent can be. Asked each time the sheet opens: the lists
    /// come from each harness's settings, which change outside Buzz.
    public func spawnOptions() async throws(HubError) -> SpawnOptions {
        do { return try await client.get("/api/spawn-options", as: SpawnOptions.self) } catch { throw HubError(error) }
    }

    /// Why a new agent cannot start on this machine now. Nil: it can.
    public func whyNoSpawn(on machine: String?, harness: String) -> String? {
        guard let machine else { return nil }
        guard let found = snapshot?.machines.first(where: { $0.name == machine }) else { return "\(machine) is no longer enrolled." }
        if found.isLocal { return nil }
        if !found.isConnected { return "\(machine) is not connected." }
        if !found.harnesses.contains(harness) { return "\(machine) cannot start \(harness)." }
        return nil
    }

    /// Start a new agent. Never sent again by itself: a second try could open
    /// a second window.
    public func spawn(_ new: NewAgent) async -> ControlResult {
        if let why = whyNoSpawn(on: new.machine, harness: new.harness) { return .refused(why) }
        return await once("spawn", busy: "A new agent is already starting. Wait for its answer.") { await starting(new) }
    }

    private func starting(_ new: NewAgent) async -> ControlResult {
        struct Body: Encodable, Sendable {
            var flavor: String, model: String?, effort: String?, node: String?, cwd: String?, terminal: String
        }
        struct Answer: Decodable {
            @Maybe var user_id: String?
            @Maybe var launch: String?
            @Maybe var launch_error: String?
            @Maybe var pane_label: String?
            @Maybe var effort_note: String?
        }
        let local = new.machine.flatMap { name in snapshot?.machines.first { $0.name == name }?.isLocal } ?? true
        let body = Body(flavor: new.harness, model: new.model, effort: new.effort, node: local ? nil : new.machine, cwd: new.folder,
                        terminal: new.terminal)
        let result: ControlResult
        do {
            let reply = try await client.change("POST", "/agents/spawn", body, timeout: AgentControls.launchTimeout)
            if let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body), let name = answer.user_id {
                let note = answer.effort_note.map { " \($0)." } ?? ""
                result = answer.launch == "ok" ? .done("Started \(name) in \(answer.pane_label ?? "a new window").\(note)")
                    : .notConfirmed("\(name) has a window, but its launch did not report back: \(answer.launch_error ?? "no report"). "
                                    + "Look at its screen.")
            } else {
                result = .notConfirmed("The new agent is not confirmed. Look at the list of agents before trying again.")
            }
        } catch {
            let error = HubError(error)
            result = error.isUnclear ? .notConfirmed("The new agent is not confirmed. \(error.localizedDescription) "
                                                     + "Look at the list of agents before trying again.")
                : .refused("Could not start an agent: \(error.localizedDescription)")
        }
        await refresh()
        return result
    }

    private func detailChange(_ method: String, _ path: String, _ body: some Encodable & Sendable, done: String, what: String,
                              failed: String) async -> ControlResult {
        let result: ControlResult
        do {
            try await client.change(method, path, body)
            result = .done(done)
        } catch {
            let error = HubError(error)
            result = error.isUnclear ? .notConfirmed("\(what) is not confirmed. Look at it again.")
                : .refused("\(failed): \(error.localizedDescription)")
        }
        await refresh()
        return result
    }
}

/// Words the owner writes in a form, such as a note or a team's objective.
/// They outlive the form's view (a row that scrolls away, a sheet that
/// closes, a window that turns) and the app, on this device, until the hub
/// has them. The terminal line is not kept here: it can be a password.
@MainActor @Observable public final class KeptWords {
    private var words: [String: String]
    @ObservationIgnored private let storage: Storage
    static let file = "words.json"

    init(_ storage: Storage) {
        self.storage = storage
        words = storage.read(Self.file) ?? [:]
    }

    /// What the owner wrote, or the saved value while they wrote nothing else.
    public subscript(key: String, saved saved: String) -> String {
        get { words[key] ?? saved }
        set { change(key, newValue == saved ? nil : newValue) }
    }

    /// The owner wrote something that is not saved.
    public func isChanged(_ key: String) -> Bool { words[key] != nil }

    /// The hub has `sent` now. Words written after it stay.
    public func forget(_ key: String, sent: String) {
        if words[key] == sent { change(key, nil) }
    }

    private func change(_ key: String, _ value: String?) {
        guard words[key] != value else { return }
        words[key] = value
        try? storage.write(words, Self.file)
    }
}

extension Hub {
    public var keptWords: KeptWords { part("kept words") { KeptWords(storage.within("overview")) } }
}
