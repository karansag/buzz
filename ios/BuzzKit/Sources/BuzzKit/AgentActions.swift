import Foundation
import Observation

// The controls that stop or change an agent: stop, resume, go back to the
// harness before a switch, retire, compact, restart and switch harness.
//
// Rules (Full.org, "Controls that stop or change an agent"):
// - An action that stops or changes an agent asks first. Only `AgentControls`
//   makes an `AgentAction`, with the words to ask with, and only an
//   `AgentAction` can be carried out.
// - Restart and switch show the hub's plan first. The action holds that plan,
//   and a switch sends the plan's fingerprint: the hub refuses it when the
//   agent is no longer as in the plan.
// - No such request has an id. After an answer that is not clear the result
//   is "not confirmed", the state is read again, and nothing is sent again by
//   itself.

/// What an action did, in words ready to show.
public struct ControlResult: Hashable, Sendable {
    public enum Kind: Hashable, Sendable {
        case done
        /// The hub said no. Nothing happened.
        case refused
        /// No clear answer: it may have happened. Look at the agent before trying again.
        case notConfirmed
    }

    public var kind: Kind
    public var text: String
    /// After a retirement: the name the agent's messages are kept under.
    public var archive: String?
    /// After a retirement: the tasks that were reopened, by id.
    public var reopenedTasks: [TaskRef] = []
    /// The agent is no longer as in the plan: this is the plan for it now.
    public var newPlan: AgentAction?

    public struct TaskRef: Hashable, Sendable, Codable { public var id: Int, title: String }

    static func done(_ text: String) -> ControlResult { ControlResult(kind: .done, text: text) }
    static func refused(_ text: String) -> ControlResult { ControlResult(kind: .refused, text: text) }
    static func notConfirmed(_ text: String) -> ControlResult { ControlResult(kind: .notConfirmed, text: text) }
}

/// An action on one agent, with the words that ask the owner first. Made by
/// `AgentControls`, carried out by `AgentControls.perform`.
public struct AgentAction: Hashable, Sendable, Identifiable {
    public enum Kind: Hashable, Sendable {
        case stop, resume, goBack, retire, compact
        case restart(RestartPlan)
        case switchHarness(SwitchPlan)
    }

    public let agent: String
    public let kind: Kind
    /// The question to ask before it is done. Nil: it is done at once (resume).
    public let question: String?
    /// The word on the button that does it.
    public let button: String
    /// Red: it ends something.
    public let isDestructive: Bool
    /// Lines to show with the question; `isWarning` in the warning colour.
    public let lines: [Line]

    public struct Line: Hashable, Sendable {
        public var text: String
        public var isWarning: Bool
    }

    public var id: String { "\(agent) \(button)" }

    fileprivate init(_ agent: String, _ kind: Kind, question: String?, button: String, isDestructive: Bool = false, lines: [Line] = []) {
        self.agent = agent
        self.kind = kind
        self.question = question
        self.button = button
        self.isDestructive = isDestructive
        self.lines = lines
    }
}

/// The hub's plan for a restart, from a dry run.
public struct RestartPlan: Hashable, Sendable {
    public var machine: String
    public var pane: String
    /// The command and folder it starts.
    public var launch: String
    /// The agent was not idle, and the owner chose to restart it anyway.
    public var force: Bool
}

/// The hub's plan for a switch to another harness, from a dry run. The hub
/// adds fields over time; those the page shows are here.
public struct SwitchPlan: Hashable, Sendable, Codable {
    @Maybe public var fingerprint: String?
    @Maybe public var from: String?
    @Maybe public var to: String?
    @Maybe public var model: String?
    @Maybe public var turns: Int?
    @Maybe public var chars: Int?
    @Maybe public var dropped: Int?
    @Maybe public var maxChars: Int?
    @Maybe public var folder: String?
    /// It goes back to a copy of an earlier session on that harness.
    @Maybe public var returns: Bool?
    @Maybe public var returnNote: String?
    @Maybe public var givenNote: String?
    @Maybe public var copyNote: String?
    @Maybe public var accessNote: String?
    @Maybe public var modelNote: String?
    @Maybe public var effortNote: String?
    @Maybe public var startupNote: String?
    @Maybe public var imageNote: String?
    @Maybe public var budgetNote: String?
    /// After the switch the agent waits for the owner, for this reason.
    @Maybe public var reviewNote: String?
    @Maybe public var unchecked: String?
    /// Why it cannot be done.
    @Maybe public var skip: String?
    /// With `convert`: the conversation is converted, not continued.
    var convert = false

    public init() {}

    enum CodingKeys: String, CodingKey {
        case fingerprint, from = "from_flavor", to, model, turns, chars, dropped, maxChars = "max_chars", folder = "cwd", returns
        case returnNote = "return_note", givenNote = "given_note", copyNote = "copy_note", accessNote = "access_note"
        case modelNote = "model_note", effortNote = "effort_note", startupNote = "startup_note", imageNote = "image_note"
        case budgetNote = "budget_note", reviewNote = "review_note", unchecked, skip
    }

    /// What the page says about the plan, in its order.
    func lines(for agent: Agent) -> [AgentAction.Line] {
        var all: [AgentAction.Line] = []
        func add(_ text: String?, warning: Bool = false, note: Bool = true) {
            guard let text, !text.isEmpty else { return }
            all.append(.init(text: note && !warning ? "Note: \(text)." : "\(text).", isWarning: warning))
        }
        let place = folder.map { " Folder: \($0)." } ?? ""
        if returns == true {
            all.append(.init(text: "\(agent.id): \(returnNote ?? "goes back to its earlier session").\(place)", isWarning: false))
            if let dropped, dropped > 0 {
                all.append(.init(text: "\(dropped) of the turns since then dropped to fit \(maxChars ?? 0) characters.", isWarning: true))
            }
        } else {
            let carried = "Moves \(turns ?? 0) turns (\(chars ?? 0) characters) from \(from ?? agent.harness) to \(to ?? "?")."
            all.append(.init(text: carried + place, isWarning: false))
            all.append(.init(text: "\(dropped ?? 0) older turns dropped to fit \(maxChars ?? 0) characters.", isWarning: (dropped ?? 0) > 0))
            add(returnNote)
        }
        add(givenNote)
        add(copyNote)
        add(accessNote, warning: true)
        add(modelNote, warning: true)
        add(effortNote)
        add(startupNote)
        add(imageNote)
        add(budgetNote, warning: true)
        if let reviewNote, !reviewNote.isEmpty {
            all.append(.init(text: "\(agent.id) will wait for you after the switch: \(reviewNote).", isWarning: true))
        }
        add(unchecked, warning: true)
        if agent.status == .working {
            all.append(.init(text: "This agent is working. Switching will interrupt its active turn.", isWarning: true))
        }
        return all
    }
}

/// What a restart dry run found.
public enum RestartPlanning: Hashable, Sendable {
    /// Ask with this action.
    case plan(AgentAction)
    /// The agent is not idle, or the hub could not see that it is. Only a
    /// forced restart is possible: plan again with `force`.
    case needsForce(String)
    case cannot(String)
}

/// What a switch dry run found.
public enum SwitchPlanning: Hashable, Sendable {
    case plan(AgentAction)
    case cannot(String)
}

/// The controls of one agent. `Hub.controls(of:)` gives it, so that it lives as
/// long as the hub: one action at a time, also when a view is made again.
@MainActor @Observable public final class AgentControls {
    public let agent: String
    /// What is in flight, for example "stopping". Nil: nothing.
    public private(set) var busy: String?
    /// The result of the last action, until the next one starts.
    public private(set) var result: ControlResult?

    @ObservationIgnored private weak var hub: Hub?

    init(_ agent: String, hub: Hub) {
        self.agent = agent
        self.hub = hub
    }

    /// The harnesses a switch can go to.
    public static let switchTargets = ["claude", "codex", "pi", "agy"]

    // MARK: Asking first

    /// The action to ask about, or nil when it does not fit the agent as it is now.
    public func ask(_ kind: SimpleKind) -> AgentAction? {
        guard let agent = hub?.agent(agent) else { return nil }
        let name = agent.id
        switch kind {
        case .stop:
            guard agent.isRunning else { return nil }
            return AgentAction(name, .stop, question: Self.stopQuestion(agent), button: "Stop", isDestructive: true)
        case .resume:
            guard !agent.isRunning else { return nil }
            return AgentAction(name, .resume, question: nil, button: "Resume")
        case .goBack:
            guard !agent.isRunning, let earlier = agent.facts.switchedFrom else { return nil }
            return AgentAction(name, .goBack, question: Self.goBackQuestion(agent, to: earlier), button: "Go back to \(earlier)")
        case .retire:
            return AgentAction(name, .retire, question: "Retire \(name)? This stops its pane if it runs, archives its history, "
                               + "reopens its unfinished tasks, and frees the name for a new agent.", button: "Retire", isDestructive: true)
        case .compact:
            guard agent.isRunning, let command = agent.facts.compactCommand else { return nil }
            return AgentAction(name, .compact, question: "Compact \(name)'s context? This types \(command) into its pane.", button: "Compact")
        }
    }

    public enum SimpleKind: Hashable, Sendable { case stop, resume, goBack, retire, compact }

    static func stopQuestion(_ agent: Agent) -> String {
        let machine = agent.machine.isEmpty ? "an unknown machine" : agent.machine
        return "Stop \(agent.id) on \(machine)? This kills its tmux pane and ends its session. Messages and tasks are kept. "
            + "\"Resume\" brings it back."
    }

    static func goBackQuestion(_ agent: Agent, to earlier: String) -> String {
        let count = agent.facts.sinceSwitch ?? 0
        return "Go back to \(earlier) for \(agent.id)? Its session from before the switch does not have what \(agent.harness) "
            + "received and did since: \(count) message\(count == 1 ? "" : "s"). They stay in the history here."
    }

    /// Why a switch is not possible now. Nil: it is.
    public var whyNoSwitch: String? {
        guard let agent = hub?.agent(agent) else { return "The agent is gone." }
        if let reason = agent.facts.noSwitch { return "\(reason)." }
        return agent.isRunning ? nil : "The agent is not running."
    }

    /// Ask the hub for a restart plan. Nothing is restarted.
    public func planRestart(force: Bool = false) async -> RestartPlanning {
        guard let hub, let current = hub.agent(agent), current.isRunning else { return .cannot("The agent is not running.") }
        struct Body: Encodable, Sendable { var force: Bool, dry_run: Bool }
        struct Answer: Decodable {
            @Maybe var status: String?
            @Maybe var reason: String?
            @Maybe var forceable: Bool?
            @Maybe var activity: String?
            @Maybe var node: String?
            @Maybe var pane: String?
            @Maybe var launch: String?
        }
        let answer: Answer
        do {
            let reply = try await hub.client.change("POST", "/agents/\(HubClient.escaped(agent))/restart", Body(force: force, dry_run: true))
            answer = try JSONDecoder.buzz.decode(Answer.self, from: reply.body)
        } catch {
            return .cannot("Could not get a restart plan: \(HubError(error).localizedDescription)")
        }
        if answer.status == "planned", let launch = answer.launch, !launch.isEmpty {
            let plan = RestartPlan(machine: answer.node ?? current.machine, pane: answer.pane ?? "", launch: launch, force: force)
            // The command is compared before the restart: the owner sees it too.
            var lines = [AgentAction.Line(text: "\(plan.machine) · pane \(plan.pane)", isWarning: false),
                         AgentAction.Line(text: plan.launch, isWarning: false)]
            if force { lines.append(.init(text: "Restarting may interrupt an active turn.", isWarning: true)) }
            return .plan(AgentAction(agent, .restart(plan),
                                     question: "Restart \(agent)? This starts its harness again in the same pane and resumes its "
                                     + "saved session. Work running in the pane stops.",
                                     button: "Restart", isDestructive: true, lines: lines))
        }
        if answer.status == "skipped", answer.forceable == true, !force {
            let activity = answer.activity ?? "unknown"
            let why = activity == "unknown" ? "The hub could not see that the agent is idle."
                : activity == "idle" ? "The agent is idle but not ready: \(answer.reason ?? "no reason given")."
                : "The agent is \(activity.replacingOccurrences(of: "_", with: " ")) now."
            return .needsForce(why + " Restarting may interrupt an active turn.")
        }
        return .cannot("Could not plan a restart: \(answer.reason ?? "the hub gave no plan").")
    }

    /// Ask the hub for a switch plan. Nothing is switched.
    public func planSwitch(to target: String, model: String? = nil, convert: Bool = false) async -> SwitchPlanning {
        if let why = whyNoSwitch { return .cannot(why) }
        guard let hub, let current = hub.agent(agent) else { return .cannot("The agent is gone.") }
        guard Self.switchTargets.contains(target), target != current.harness else { return .cannot("\(agent) cannot switch to \(target).") }
        let reply: HubReply
        do {
            reply = try await hub.client.ask("POST", "/agents/\(HubClient.escaped(agent))/switch",
                                             SwitchBody(to: target, model: model, convert: convert, fingerprint: nil))
        } catch {
            return .cannot("Could not get a switch plan: \(HubError(error).localizedDescription)")
        }
        let answer = try? JSONDecoder.buzz.decode(SwitchAnswer.self, from: reply.body)
        do { _ = try HubClient.judge(reply) } catch {
            return .cannot("Could not get a switch plan: \(HubError(error).localizedDescription)")
        }
        guard var plan = answer?.plan, answer?.applied == false, plan.from == current.harness, plan.to == target,
              plan.fingerprint != nil else { return .cannot("The hub did not give a matching switch plan.") }
        plan.convert = convert
        plan.model = model
        return .plan(switchAction(plan, current))
    }

    private func switchAction(_ plan: SwitchPlan, _ agent: Agent) -> AgentAction {
        AgentAction(agent.id, .switchHarness(plan), question: "Switch \(agent.id) from \(agent.harness) to \(plan.to ?? "?")"
                    + (plan.model.map { " with \($0)" } ?? "") + "?", button: "Switch", isDestructive: true, lines: plan.lines(for: agent))
    }

    // MARK: Doing

    /// Carry out an action the owner said yes to. One at a time: while one is
    /// in flight, another does nothing and returns nil.
    @discardableResult
    public func perform(_ action: AgentAction) async -> ControlResult? {
        guard busy == nil, action.agent == agent, let hub else { return nil }
        busy = Self.doing[action.button] ?? "working…"
        result = nil
        let outcome = await carryOut(action, hub)
        // Whatever the answer said: the list shows what is true now, before
        // the buttons work again.
        await hub.refresh()
        result = outcome
        busy = nil
        return outcome
    }

    /// Change the model, or only its label, under the same lock as the other
    /// actions: it may take 90 s, and the details sheet can be closed and
    /// opened again meanwhile. Another action running: refused.
    public func changeModel(to model: String) async -> ControlResult {
        guard busy == nil, let hub else { return .refused("Another action on \(agent) is still running.") }
        busy = "changing the model…"
        result = nil
        let outcome = await hub.changeModel(of: agent, to: model)
        await hub.refresh()
        result = outcome
        busy = nil
        return outcome
    }

    private static let doing = ["Stop": "stopping…", "Resume": "resuming…", "Retire": "retiring…", "Compact": "compacting…",
                                "Restart": "restarting…", "Switch": "switching…"]

    private func carryOut(_ action: AgentAction, _ hub: Hub) async -> ControlResult {
        let path = "/agents/\(HubClient.escaped(agent))"
        switch action.kind {
        case .stop:
            struct Answer: Decodable { @Maybe var already_stopped: Bool? }
            return await run(hub, "POST", path + "/stop", nil, what: "Stop", failed: "Could not stop \(agent)") { (answer: Answer) in
                .done(answer.already_stopped == true ? "Already stopped." : "Stopped. Messages and tasks are kept.")
            }
        case .resume, .goBack:
            struct Body: Encodable, Sendable { var source: Bool, apply: Bool }
            struct Answer: Decodable { @Maybe var launch: String?; @Maybe var pane_label: String?; @Maybe var status: String? }
            let back = action.kind == .goBack
            return await run(hub, "POST", path + "/resume", back ? Body(source: true, apply: true) : nil, what: "Resume",
                             failed: "Could not resume \(agent)") { (answer: Answer) in
                let pane = answer.pane_label ?? "a new window"
                return answer.launch == "ok" ? .done("Resuming in \(pane).")
                    : .notConfirmed("Window \(pane) opened; the launch was not confirmed. Look at its screen.")
            }
        case .retire:
            struct Answer: Decodable { @Maybe var archive_id: String?; @Maybe var reopened_tasks: [ControlResult.TaskRef]? }
            return await run(hub, "POST", path + "/retire", nil, what: "Retirement", failed: "Could not retire \(agent)") { (answer: Answer) in
                var done = ControlResult.done("Retired. Its messages are kept.")
                done.archive = answer.archive_id
                done.reopenedTasks = answer.reopened_tasks ?? []
                if !done.reopenedTasks.isEmpty {
                    done.text += " Reopened and unassigned: " + done.reopenedTasks.map { "#\($0.id) \($0.title)" }.joined(separator: ", ")
                }
                return done
            }
        case .compact:
            guard let command = hub.agent(agent)?.facts.compactCommand else { return .refused("\(agent) has no compact command now.") }
            // It types into the terminal, so the terminal's rules hold.
            if let why = hub.terminal(of: agent).whyNot { return .refused(why) }
            struct Body: Encodable, Sendable { var text: String }
            struct Answer: Decodable {}
            return await run(hub, "POST", path + "/terminal", Body(text: command), what: "Compact",
                             failed: "Could not compact \(agent)") { (_: Answer) in .done("\(command) typed into \(agent)'s pane.") }
        case .restart(let plan):
            // The hub has no fingerprint for a restart: look at its plan once
            // more, and restart only the one the owner read.
            switch await planRestart(force: plan.force) {
            case .plan(let now):
                guard case .restart(let fresh) = now.kind, fresh == plan else {
                    var changed = ControlResult.refused("The plan changed meanwhile. Nothing was restarted. Read the new plan, then restart again.")
                    changed.newPlan = now
                    return changed
                }
            case .needsForce(let why), .cannot(let why):
                return .refused("Nothing was restarted. \(why)")
            }
            struct Body: Encodable, Sendable { var force: Bool, dry_run: Bool }
            struct Answer: Decodable { @Maybe var status: String?; @Maybe var node: String?; @Maybe var pane: String?; @Maybe var reason: String? }
            return await run(hub, "POST", path + "/restart", Body(force: plan.force, dry_run: false), what: "Restart",
                             failed: "Could not restart \(agent)", timeout: Self.launchTimeout) { (answer: Answer) in
                let place = "on \(answer.node ?? plan.machine) in pane \(answer.pane ?? plan.pane)"
                switch answer.status {
                case "restarted": return .done("Restarted \(place).")
                case "registering": return .done("Restarted \(place): \(answer.reason ?? "it has not registered yet").")
                case "skipped": return .refused("Restart skipped: \(answer.reason ?? "the agent can no longer be restarted").")
                default: return .notConfirmed("Restart not confirmed. \(answer.reason ?? "Look at the agent before trying again.")")
                }
            }
        case .switchHarness(let plan):
            return await performSwitch(plan, hub, path)
        }
    }

    /// A launch waits up to 30 s for the new harness to register.
    static let launchTimeout: TimeInterval = 90

    private func performSwitch(_ plan: SwitchPlan, _ hub: Hub, _ path: String) async -> ControlResult {
        guard let target = plan.to, let fingerprint = plan.fingerprint else { return .refused("The plan is not complete.") }
        let body = SwitchBody(to: target, model: plan.model, convert: plan.convert, fingerprint: fingerprint)
        let reply: HubReply
        do { reply = try await hub.client.ask("POST", path + "/switch", body, timeout: Self.launchTimeout) } catch {
            return .notConfirmed("Switch not confirmed. Look at the agent before trying again.")
        }
        let answer = try? JSONDecoder.buzz.decode(SwitchAnswer.self, from: reply.body)
        do { _ = try HubClient.judge(reply) } catch {
            let error = HubError(error)
            // The agent changed since the plan: show the new one, switch nothing.
            if answer?.changed == true, var next = answer?.plan, next.from == hub.agent(agent)?.harness, let current = hub.agent(agent) {
                next.convert = plan.convert
                next.model = plan.model
                var refused = ControlResult.refused("\(error.localizedDescription). Read the new plan, then switch again.")
                refused.newPlan = switchAction(next, current)
                return refused
            }
            return error.isUnclear ? .notConfirmed("Switch not confirmed. \(error.localizedDescription)")
                : .refused("Could not switch \(agent): \(error.localizedDescription)")
        }
        guard answer?.applied == true, answer?.plan?.to == target else {
            return .notConfirmed("Switch not confirmed. Look at the agent before trying again.")
        }
        let waits = answer?.plan?.reviewNote.map { " · waits for you: \($0)" } ?? ""
        // "registering" or "blocked": it may not come up.
        if let warning = answer?.warning, !warning.isEmpty { return .notConfirmed("Now on \(target) · \(warning)\(waits)") }
        return .done("Now on \(target)\(waits.isEmpty ? "." : waits)")
    }

    /// One request with the usual three results. `what` names the action in
    /// "… not confirmed".
    private func run<Answer: Decodable>(_ hub: Hub, _ method: String, _ path: String, _ body: (any Encodable & Sendable)?,
                                        what: String, failed: String, timeout: TimeInterval? = nil,
                                        _ done: (Answer) -> ControlResult) async -> ControlResult {
        do {
            let reply = try await hub.client.change(method, path, body, timeout: timeout)
            guard let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body) else {
                return .notConfirmed("\(what) not confirmed. Look at the agent before trying again.")
            }
            return done(answer)
        } catch {
            let error = HubError(error)
            if error.isUnclear {
                let reason: String = switch error {
                case .notConfirmed(let words?), .refused(_, let words): " \(words)."
                default: ""
                }
                return .notConfirmed("\(what) not confirmed.\(reason) Look at the agent before trying again.")
            }
            return .refused("\(failed): \(error.localizedDescription)")
        }
    }
}

struct SwitchBody: Encodable, Sendable {
    var to: String, model: String?, convert: Bool, fingerprint: String?

    func encode(to encoder: any Encoder) throws {
        enum Keys: String, CodingKey { case to, model, convert, dry_run, fingerprint }
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(to, forKey: .to)
        if let model, !model.isEmpty { try c.encode(model, forKey: .model) }
        if convert { try c.encode(true, forKey: .convert) }
        try c.encode(fingerprint == nil, forKey: .dry_run)
        try c.encodeIfPresent(fingerprint, forKey: .fingerprint)
    }
}

/// The answer to a switch, and to a refused one: the plan may be in `detail`.
struct SwitchAnswer: Decodable {
    var applied: Bool?
    var plan: SwitchPlan?
    var warning: String?
    var changed: Bool?

    enum Keys: String, CodingKey { case applied, plan, warning, changed, detail }

    init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        let detail = try? c.nestedContainer(keyedBy: Keys.self, forKey: .detail)
        applied = c.maybe(.applied)
        plan = c.maybe(.plan) ?? detail?.maybe(.plan)
        warning = c.maybe(.warning)
        changed = detail?.maybe(.changed)
    }
}

extension Hub {
    /// Retire these agents, which do not run. The hub keeps any that runs.
    /// Ask first with `retireQuestion`.
    public func retire(_ names: [String]) async -> ControlResult {
        struct Body: Encodable, Sendable { var user_ids: [String] }
        struct Answer: Decodable {
            @Maybe var retired: [String]?
            @Maybe var kept_live: [String]?
            @Maybe var unknown: [String]?
            @Maybe var failures: [String: String]?
        }
        guard !names.isEmpty else { return .refused("No agent to retire.") }
        let result = await retiring(Body(user_ids: names), as: Answer.self) { answer in
            var parts: [String] = []
            let retired = answer.retired ?? []
            if !retired.isEmpty { parts.append("Retired: \(retired.joined(separator: ", ")).") }
            if let live = answer.kept_live, !live.isEmpty { parts.append("Still running, so not retired: \(live.joined(separator: ", ")).") }
            if let unknown = answer.unknown, !unknown.isEmpty { parts.append("Not known to the hub: \(unknown.joined(separator: ", ")).") }
            for (name, why) in (answer.failures ?? [:]).sorted(by: { $0.key < $1.key }) { parts.append("Could not retire \(name): \(why).") }
            // Done when some were retired, also when others were kept; the words name them.
            return ControlResult(kind: retired.isEmpty ? .refused : .done, text: parts.isEmpty ? "Nothing was retired." : parts.joined(separator: " "))
        }
        await refresh()
        return result
    }

    private func retiring<Answer: Decodable>(_ body: some Encodable & Sendable, as: Answer.Type,
                                             _ done: (Answer) -> ControlResult) async -> ControlResult {
        do {
            let reply = try await client.change("POST", "/recipients/retire", body)
            guard let answer = try? JSONDecoder.buzz.decode(Answer.self, from: reply.body) else {
                return .notConfirmed("Retirement not confirmed. Look at the list before trying again.")
            }
            return done(answer)
        } catch {
            let error = HubError(error)
            return error.isUnclear ? .notConfirmed("Retirement not confirmed. Look at the list before trying again.")
                : .refused("Could not retire: \(error.localizedDescription)")
        }
    }

    /// The agents of a team that do not run, for "retire all". `team` nil: those in no team.
    public func offlineAgents(in team: Int?) -> [String] {
        let teams = Set((snapshot?.teams ?? []).map(\.id))
        return (snapshot?.agents ?? []).filter { agent in
            !agent.isRunning && agent.facts.isReserved != true
                && (team.map { agent.teamID == $0 } ?? !teams.contains(agent.teamID ?? -1))
        }.map(\.id).sorted()
    }

    /// The question before `retire(_:)`.
    public static func retireQuestion(_ names: [String]) -> String {
        let shown = names.count > 6 ? "\(names.prefix(6).joined(separator: ", ")) and \(names.count - 6) more" : names.joined(separator: ", ")
        let many = names.count > 1
        return "Retire \(shown)? \(many ? "They leave" : "It leaves") the list and \(many ? "their teams" : "its team"). "
            + "History is archived, unfinished tasks are reopened, and the names can be used again."
    }
}

extension Hub {
    /// The controls of one agent, the same object as long as the hub lives.
    public func controls(of agent: String) -> AgentControls { part("controls \(agent)") { AgentControls(agent, hub: self) } }
}

/// Requests that must not go out twice at once, by name, for as long as the hub lives.
@MainActor @Observable final class Locks {
    var held: Set<String> = []
}

extension Hub {
    var locks: Locks { part("locks") { Locks() } }

    /// Do `work` unless one with the same key is on its way; then say so and send nothing.
    func once(_ key: String, busy: String, _ work: () async -> ControlResult) async -> ControlResult {
        guard !locks.held.contains(key) else { return .refused(busy) }
        locks.held.insert(key)
        let result = await work()
        locks.held.remove(key)
        return result
    }

    /// A new agent is on its way: the start button waits.
    public var isSpawning: Bool { locks.held.contains("spawn") }
    /// A new team is on its way.
    public var isCreatingTeam: Bool { locks.held.contains("new team") }
}
