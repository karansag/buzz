import Foundation
import Testing
@testable import BuzzKit

/// A hub whose state has these agents: stoat runs and works, wren is stopped
/// after a failed switch, moss is stopped, and heron is the hub's own.
@MainActor private func hubWithAgents(_ fake: Fake) async -> Hub {
    fake.on("/api/state") { _ in
        state(agents: [
            agent("stoat").merging(["node": "field-box", "compact_command": "/compact"]) { _, new in new },
            agent("wren", alive: false).merging(["flavor": "codex", "switched_from": "claude", "since_switch": 3]) { _, new in new },
            agent("moss", alive: false),
            agent("heron", alive: false).merging(["reserved": true]) { _, new in new },
        ])
    }
    let hub = hub(fake)
    await hub.refresh()
    return hub
}

private func states(_ fake: Fake) -> Int { fake.requests("/api/state").count }

@MainActor @Suite struct AskingFirst {
    let fake = Fake()

    @Test func eachActionFitsTheAgentAsItIs() async {
        let hub = await hubWithAgents(fake)
        let stoat = hub.controls(of: "stoat"), wren = hub.controls(of: "wren")
        #expect(stoat.ask(.stop)?.question?.hasPrefix("Stop stoat on field-box?") == true)
        #expect(stoat.ask(.stop)?.isDestructive == true)
        #expect(stoat.ask(.resume) == nil && stoat.ask(.goBack) == nil)
        #expect(stoat.ask(.compact)?.question == "Compact stoat's context? This types /compact into its pane.")
        #expect(wren.ask(.stop) == nil && wren.ask(.compact) == nil)
        #expect(wren.ask(.resume)?.question == nil)
        let back = wren.ask(.goBack)
        #expect(back?.button == "Go back to claude")
        #expect(back?.question?.contains("codex received and did since: 3 messages") == true)
        #expect(hub.controls(of: "moss").ask(.goBack) == nil)
        #expect(hub.controls(of: "stoat") === stoat) // one for each agent, as long as the hub
    }

    @Test func nothingIsSentUntilAnActionIsPerformed() async {
        let hub = await hubWithAgents(fake)
        _ = hub.controls(of: "stoat").ask(.stop)
        _ = hub.controls(of: "stoat").ask(.retire)
        #expect(fake.requests("/agents").isEmpty)
    }
}

@MainActor @Suite struct Stopping {
    let fake = Fake()

    @Test func aStopIsSentOnceAndTheStateIsReadAgain() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/stop") { _ in .json(["ok": true, "already_stopped": false]) }
        let controls = hub.controls(of: "stoat")
        let before = states(fake)
        let result = await controls.perform(try #require(controls.ask(.stop)))
        #expect(result == .done("Stopped. Messages and tasks are kept."))
        #expect(fake.requests("/agents/stoat/stop").map(\.method) == ["POST"])
        #expect(states(fake) == before + 1)
        #expect(controls.result == result && controls.busy == nil)
    }

    @Test func aLostAnswerIsNotConfirmedAndNotSentAgain() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/stop") { _ in throw URLError(.timedOut) }
        let controls = hub.controls(of: "stoat")
        let before = states(fake)
        let result = await controls.perform(try #require(controls.ask(.stop)))
        #expect(result?.kind == .notConfirmed)
        #expect(result?.text == "Stop not confirmed. Look at the agent before trying again.")
        #expect(fake.requests("/agents/stoat/stop").count == 1)
        #expect(states(fake) == before + 1)
        try await Task.sleep(for: .milliseconds(50))
        #expect(fake.requests("/agents/stoat/stop").count == 1)
    }

    @Test func theHubsWordsDecide() async throws {
        let hub = await hubWithAgents(fake)
        let controls = hub.controls(of: "stoat")
        let stop = try #require(controls.ask(.stop))
        fake.on("/agents/stoat/stop") { _ in .json(["detail": ["error": "node field-box is not connected"]], status: 409) }
        #expect(await controls.perform(stop) == .refused("Could not stop stoat: node field-box is not connected"))
        fake.on("/agents/stoat/stop") { _ in .json(["detail": ["error": "could not stop tmux pane", "status": "unknown"]], status: 502) }
        #expect(await controls.perform(stop)?.kind == .notConfirmed)
        fake.on("/agents/stoat/stop") { _ in .json(["detail": ["error": "could not stop tmux pane", "status": "failed", "detail": "pane busy"]], status: 500) }
        let failed = await controls.perform(stop)
        #expect(failed?.kind == .notConfirmed && failed?.text.contains("could not stop tmux pane: pane busy") == true)
        fake.on("/agents/stoat/stop") { _ in HubReply(status: 502, body: Data("<html>".utf8)) }
        #expect(await controls.perform(stop)?.kind == .notConfirmed)
        fake.on("/agents/stoat/stop") { _ in .json(["ok": true, "already_stopped": true]) }
        #expect(await controls.perform(stop) == .done("Already stopped."))
    }

    @Test func oneActionAtATime() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/stop") { _ in
            try await Task.sleep(for: .milliseconds(100))
            return .json(["ok": true])
        }
        let controls = hub.controls(of: "stoat")
        let stop = try #require(controls.ask(.stop))
        async let first = controls.perform(stop)
        try await Task.sleep(for: .milliseconds(20))
        #expect(controls.busy == "stopping…")
        #expect(await controls.perform(stop) == nil)
        #expect(await first?.kind == .done)
        #expect(fake.requests("/agents/stoat/stop").count == 1)
    }

    @Test func theButtonsWaitForTheNewState() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/stop") { _ in .json(["ok": true]) }
        let controls = hub.controls(of: "stoat")
        let stop = try #require(controls.ask(.stop))
        let before = states(fake)
        fake.on("/api/state") { _ in
            try await Task.sleep(for: .milliseconds(150))
            return state(agents: [agent("stoat", alive: false)])
        }
        async let done = controls.perform(stop)
        while states(fake) == before { try await Task.sleep(for: .milliseconds(5)) }
        #expect(controls.busy != nil && controls.result == nil) // the state is being read again
        _ = await done
        #expect(controls.busy == nil && controls.ask(.stop) == nil)
    }

    @Test func anActionIsForItsOwnAgentOnly() async throws {
        let hub = await hubWithAgents(fake)
        let stop = try #require(hub.controls(of: "stoat").ask(.stop))
        #expect(await hub.controls(of: "moss").perform(stop) == nil)
        #expect(fake.requests("/agents").isEmpty)
    }
}

@MainActor @Suite struct ResumingAndRetiring {
    let fake = Fake()

    @Test func resumeAndGoBack() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/wren/resume") { _ in .json(["ok": true, "launch": "ok", "pane_label": "work:4.1"]) }
        let wren = hub.controls(of: "wren")
        #expect(await wren.perform(try #require(wren.ask(.resume))) == .done("Resuming in work:4.1."))
        #expect(fake.requests("/agents/wren/resume").last?.body == nil)
        fake.on("/agents/wren/resume") { _ in .json(["ok": true, "launch": "unknown", "pane_label": "work:4.2"]) }
        #expect(await wren.perform(try #require(wren.ask(.goBack)))?.kind == .notConfirmed)
        let back = try #require(fake.requests("/agents/wren/resume").last)
        #expect(back.json["source"] as? Bool == true && back.json["apply"] as? Bool == true)
    }

    @Test func retireOne() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/moss/retire") { _ in
            .json(["ok": true, "archive_id": "moss~2", "reopened_tasks": [["id": 12, "title": "Count the reeds"]]])
        }
        let moss = hub.controls(of: "moss")
        let retire = try #require(moss.ask(.retire))
        let result = try #require(await moss.perform(retire))
        #expect(result.archive == "moss~2" && result.reopenedTasks == [.init(id: 12, title: "Count the reeds")])
        #expect(result.text == "Retired. Its messages are kept. Reopened and unassigned: #12 Count the reeds")
    }

    @Test func retireAllOffline() async throws {
        let hub = await hubWithAgents(fake)
        let names = hub.offlineAgents(in: 3)
        #expect(names == ["moss", "wren"]) // not heron, the hub's own
        #expect(Hub.retireQuestion(names).hasPrefix("Retire moss, wren? They leave the list and their teams."))
        fake.on("/recipients/retire") { _ in .json(["ok": true, "retired": ["moss"], "kept_live": ["wren"], "unknown": [], "failures": [:]]) }
        let result = await hub.retire(names)
        #expect(result == ControlResult(kind: .done, text: "Retired: moss. Still running, so not retired: wren."))
        #expect(fake.requests("/recipients/retire").first?.json["user_ids"] as? [String] == names)
        fake.on("/recipients/retire") { _ in .json(["ok": true, "retired": [], "kept_live": [], "unknown": ["moss", "wren"], "failures": [:]]) }
        #expect(await hub.retire(names) == ControlResult(kind: .refused, text: "Not known to the hub: moss, wren."))
        fake.on("/recipients/retire") { _ in throw URLError(.networkConnectionLost) }
        #expect(await hub.retire(names).kind == .notConfirmed)
        #expect(fake.requests("/recipients/retire").count == 3)
    }

    @Test func compactTypesTheHarnesssCommand() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/terminal") { _ in .json(["ok": true, "user_id": "stoat"]) }
        let stoat = hub.controls(of: "stoat")
        let compact = try #require(stoat.ask(.compact))
        // In the back nothing is typed, as in the terminal.
        #expect(await stoat.perform(compact) == .refused("Buzz is in the back. Nothing is typed."))
        #expect(fake.requests("/agents/stoat/terminal").isEmpty)
        hub.start()
        await eventually("live") { hub.connection == .live }
        #expect(await stoat.perform(compact)?.kind == .done)
        #expect(fake.requests("/agents/stoat/terminal").map { $0.json["text"] as? String } == ["/compact"])
        await hub.pause()
    }
}

@MainActor @Suite struct Restarting {
    let fake = Fake()

    @Test func thePlanFirstThenTheRestart() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/restart") { request in
            request.json["dry_run"] as? Bool == true
                ? .json(["ok": true, "status": "planned", "node": "field-box", "pane": "%7", "launch": "cd /work && claude --resume s1"])
                : .json(["ok": true, "status": "restarted", "node": "field-box", "pane": "%7"])
        }
        let stoat = hub.controls(of: "stoat")
        guard case .plan(let action) = await stoat.planRestart() else { Issue.record("no plan"); return }
        #expect(action.kind == .restart(RestartPlan(machine: "field-box", pane: "%7", launch: "cd /work && claude --resume s1", force: false)))
        // The owner sees the command that is compared before the restart.
        #expect(action.lines.map(\.text) == ["field-box · pane %7", "cd /work && claude --resume s1"])
        #expect(fake.requests("/agents/stoat/restart").count == 1)
        #expect(await stoat.perform(action) == .done("Restarted on field-box in pane %7."))
        let sent = fake.requests("/agents/stoat/restart").map(\.json)
        // The plan is read once more just before the restart.
        #expect(sent.map { $0["dry_run"] as? Bool } == [true, true, false] && sent.map { $0["force"] as? Bool } == [false, false, false])
    }

    @Test func aBusyAgentNeedsForce() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/restart") { request in
            request.json["force"] as? Bool == true
                ? .json(["ok": true, "status": "planned", "node": "field-box", "pane": "%7", "launch": "claude --resume s1"])
                : .json(["ok": true, "status": "skipped", "forceable": true, "activity": "working", "reason": "busy"])
        }
        let stoat = hub.controls(of: "stoat")
        #expect(await stoat.planRestart() == .needsForce("The agent is working now. Restarting may interrupt an active turn."))
        guard case .plan(let action) = await stoat.planRestart(force: true) else { Issue.record("no forced plan"); return }
        #expect(action.lines.contains { $0.isWarning })
        _ = await stoat.perform(action)
        #expect(fake.requests("/agents/stoat/restart").last?.json["force"] as? Bool == true)
    }

    @Test func aRestartTheHubCannotConfirm() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/restart") { request in
            request.json["dry_run"] as? Bool == true
                ? .json(["ok": true, "status": "planned", "node": "field-box", "pane": "%7", "launch": "claude --resume s1"])
                : .json(["ok": false, "status": "unknown", "reason": "pane respawned but the session did not re-register"])
        }
        let stoat = hub.controls(of: "stoat")
        guard case .plan(let action) = await stoat.planRestart() else { Issue.record("no plan"); return }
        let result = await stoat.perform(action)
        #expect(result?.kind == .notConfirmed)
        #expect(result?.text.contains("did not re-register") == true)
        #expect(fake.requests("/agents/stoat/restart").count == 3)
    }

    @Test func aPlanThatChangedIsNotRestarted() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/restart") { _ in .json(["ok": true, "status": "planned", "node": "field-box", "pane": "%7", "launch": "claude --resume s1"]) }
        let stoat = hub.controls(of: "stoat")
        guard case .plan(let action) = await stoat.planRestart() else { Issue.record("no plan"); return }
        fake.on("/agents/stoat/restart") { request in
            request.json["dry_run"] as? Bool == true
                ? .json(["ok": true, "status": "planned", "node": "field-box", "pane": "%9", "launch": "codex resume other"])
                : .json(["ok": true, "status": "restarted"])
        }
        let result = try #require(await stoat.perform(action))
        #expect(result.kind == .refused && result.text.hasPrefix("The plan changed meanwhile. Nothing was restarted."))
        guard case .restart(let fresh)? = result.newPlan?.kind else { Issue.record("no new plan"); return }
        #expect(fresh.pane == "%9" && fresh.launch == "codex resume other")
        #expect(fake.requests("/agents/stoat/restart").allSatisfy { $0.json["dry_run"] as? Bool == true })
        // The agent became busy meanwhile: nothing is restarted either.
        fake.on("/agents/stoat/restart") { _ in .json(["ok": true, "status": "skipped", "forceable": true, "activity": "working"]) }
        #expect(await stoat.perform(action)?.kind == .refused)
        #expect(fake.requests("/agents/stoat/restart").allSatisfy { $0.json["dry_run"] as? Bool == true })
    }

    @Test func aSkipIsNoPlan() async {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/restart") { _ in .json(["ok": true, "status": "skipped", "reason": "its pane is not verified"]) }
        #expect(await hub.controls(of: "stoat").planRestart() == .cannot("Could not plan a restart: its pane is not verified."))
        #expect(await hub.controls(of: "moss").planRestart() == .cannot("The agent is not running."))
    }
}

private func plan(_ fingerprint: String, from: String = "claude", to: String = "codex") -> [String: Any] {
    ["fingerprint": fingerprint, "from_flavor": from, "to": to, "turns": 40, "chars": 52_000, "dropped": 2,
     "max_chars": 60_000, "cwd": "/work/meadow", "review_note": "a draft was left in its input"]
}

@MainActor @Suite struct Switching {
    let fake = Fake()

    @Test func thePlanFirstThenTheSwitchWithItsFingerprint() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/switch") { request in
            request.json["dry_run"] as? Bool == true ? .json(["ok": true, "applied": false, "plan": plan("f1")])
                : .json(["ok": true, "applied": true, "status": "switched", "plan": plan("f1")])
        }
        let stoat = hub.controls(of: "stoat")
        guard case .plan(let action) = await stoat.planSwitch(to: "codex", model: "gpt-9") else { Issue.record("no plan"); return }
        #expect(action.question == "Switch stoat from claude to codex with gpt-9?")
        #expect(action.lines.first?.text == "Moves 40 turns (52000 characters) from claude to codex. Folder: /work/meadow.")
        #expect(action.lines.contains(.init(text: "stoat will wait for you after the switch: a draft was left in its input.", isWarning: true)))
        #expect(action.lines.contains(.init(text: "This agent is working. Switching will interrupt its active turn.", isWarning: true)))
        let result = await stoat.perform(action)
        #expect(result == .done("Now on codex · waits for you: a draft was left in its input"))
        let sent = fake.requests("/agents/stoat/switch").map(\.json)
        #expect(sent[0]["dry_run"] as? Bool == true && sent[0]["fingerprint"] == nil)
        #expect(sent[1]["dry_run"] as? Bool == false && sent[1]["fingerprint"] as? String == "f1")
        #expect(sent.allSatisfy { $0["model"] as? String == "gpt-9" && $0["to"] as? String == "codex" })
    }

    @Test func aSwitchThatMayNotComeUpIsNotConfirmed() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/switch") { request in
            request.json["dry_run"] as? Bool == true ? .json(["ok": true, "applied": false, "plan": plan("f1")])
                : .json(["ok": true, "applied": true, "status": "registering", "warning": "codex runs but has not registered yet", "plan": plan("f1")])
        }
        let stoat = hub.controls(of: "stoat")
        guard case .plan(let action) = await stoat.planSwitch(to: "codex") else { Issue.record("no plan"); return }
        #expect(await stoat.perform(action)?.kind == .notConfirmed)
    }

    @Test func aChangedAgentGivesANewPlanAndNoSwitch() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/switch") { request in
            request.json["dry_run"] as? Bool == true ? .json(["ok": true, "applied": false, "plan": plan("f1")])
                : .json(["detail": ["error": "stoat got a message", "changed": true, "plan": plan("f2")]], status: 409)
        }
        let stoat = hub.controls(of: "stoat")
        guard case .plan(let action) = await stoat.planSwitch(to: "codex") else { Issue.record("no plan"); return }
        let answer = await stoat.perform(action)
        let result = try #require(answer)
        #expect(result.kind == .refused)
        guard case .switchHarness(let next)? = result.newPlan?.kind else { Issue.record("no new plan"); return }
        #expect(next.fingerprint == "f2")
        #expect(fake.requests("/agents/stoat/switch").count == 2)
    }

    @Test func aLostSwitchIsNotConfirmed() async throws {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/switch") { request in
            if request.json["dry_run"] as? Bool == true { return .json(["ok": true, "applied": false, "plan": plan("f1")]) }
            throw URLError(.timedOut)
        }
        let stoat = hub.controls(of: "stoat")
        guard case .plan(let action) = await stoat.planSwitch(to: "codex") else { Issue.record("no plan"); return }
        #expect(await stoat.perform(action)?.kind == .notConfirmed)
        fake.on("/agents/stoat/switch") { _ in .json(["detail": ["error": "it did not register", "status": "unknown", "plan": plan("f1")]], status: 502) }
        #expect(await stoat.perform(action)?.kind == .notConfirmed)
        #expect(fake.requests("/agents/stoat/switch").count == 3)
    }

    @Test func aPlanThatDoesNotMatchIsNoPlan() async {
        let hub = await hubWithAgents(fake)
        fake.on("/agents/stoat/switch") { _ in .json(["ok": true, "applied": false, "plan": plan("f1", from: "pi")]) }
        let stoat = hub.controls(of: "stoat")
        #expect(await stoat.planSwitch(to: "codex") == .cannot("The hub did not give a matching switch plan."))
        #expect(await stoat.planSwitch(to: "claude") == .cannot("stoat cannot switch to claude."))
        fake.on("/agents/stoat/switch") { _ in .json(["detail": ["error": "the conversation is too long", "plan": plan("f1")]], status: 409) }
        #expect(await stoat.planSwitch(to: "codex") == .cannot("Could not get a switch plan: the conversation is too long"))
        #expect(await hub.controls(of: "moss").planSwitch(to: "codex") == .cannot("The agent is not running."))
    }
}
