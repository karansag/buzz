import Foundation
import Testing
@testable import BuzzKit

@MainActor @Suite struct AgentDetails {
    let fake = Fake()

    private func hubWithAgents() async -> Hub {
        fake.on("/api/state") { _ in
            let reply = state(agents: [agent("stoat").merging(["model": "opus"]) { _, new in new },
                                       agent("reed").merging(["flavor": "hermes"]) { _, new in new }])
            var all = try JSONSerialization.jsonObject(with: reply.body) as! [String: Any]
            all["nodes"] = [["name": "hub-box", "local": true, "connected": true],
                            ["name": "field-box", "connected": true, "harnesses": ["claude", "codex"], "spawn_dirs": ["/work/a"]],
                            ["name": "shed", "connected": false]]
            return .json(all, etag: "\"1\"")
        }
        let hub = hub(fake)
        await hub.refresh()
        return hub
    }

    @Test func theOwnersNote() async {
        let hub = await hubWithAgents()
        fake.on("/agents/stoat/owner-note") { _ in .json(["ok": true, "owner_note": "slow today"]) }
        #expect(await hub.setOwnerNote("slow today", for: "stoat") == .done("Note saved."))
        let sent = fake.requests("/agents/stoat/owner-note")
        #expect(sent.map(\.method) == ["PUT"] && sent.first?.json["text"] as? String == "slow today")
        #expect(await hub.setOwnerNote("", for: "stoat") == .done("Note cleared."))
        #expect(await hub.setOwnerNote(String(repeating: "x", count: 1001), for: "stoat").kind == .refused)
        #expect(fake.requests("/agents/stoat/owner-note").count == 2)
        fake.on("/agents/stoat/owner-note") { _ in throw URLError(.timedOut) }
        #expect(await hub.setOwnerNote("again", for: "stoat") == .notConfirmed("The note is not confirmed. Look at it again."))
    }

    @Test func keptStatusLines() async throws {
        let hub = await hubWithAgents()
        fake.on("/api/summaries") { _ in
            .json(["summaries": ["stoat": [["text": "testing", "source": "agent", "ts": 20.0], ["text": "note", "source": "owner", "ts": 30.0],
                                           ["broken": true]]]])
        }
        let lines = try await hub.statusLines(of: "stoat")
        #expect(lines.map(\.text) == ["note", "testing"] && lines.map(\.source) == ["noted by you", "said by the agent"])
        #expect(fake.requests("/api/summaries").first?.path == "/api/summaries?user=stoat")
    }

    @Test func theModel() async throws {
        let hub = await hubWithAgents()
        fake.on("/agents/stoat/switch-model") { _ in .json(["ok": true, "model": "sonnet"]) }
        fake.on("/agents/reed/model") { _ in .json(["ok": true]) }
        #expect(await hub.changeModel(of: "stoat", to: " sonnet ") == .done("stoat now runs sonnet."))
        #expect(fake.requests("/agents/stoat/switch-model").first?.json["model"] as? String == "sonnet")
        #expect(await hub.changeModel(of: "stoat", to: "opus") == .done("Nothing changed."))
        #expect(await hub.changeModel(of: "reed", to: "big-one") == .done("The label says big-one."))
        #expect(fake.requests("/agents/reed/model").count == 1)
        fake.on("/agents/stoat/switch-model") { _ in .json(["detail": ["error": "the picker did not open", "screen": "> /model"]], status: 502) }
        let failed = await hub.changeModel(of: "stoat", to: "haiku")
        #expect(failed.kind == .notConfirmed && failed.text.hasSuffix("Last screen:\n> /model"))
        fake.on("/agents/stoat/switch-model") { _ in .json(["detail": ["error": "unknown model"]], status: 422) }
        #expect(await hub.changeModel(of: "stoat", to: "haiku") == .refused("Could not change the model of stoat: unknown model"))
    }

    /// One thing at a time happens to an agent: a slow model change holds
    /// the lock, so a second change or a Stop waits, also from a new sheet.
    @Test func theModelChangeHoldsTheLock() async throws {
        let hub = await hubWithAgents()
        fake.on("/agents/stoat/switch-model") { _ in
            try await Task.sleep(for: .milliseconds(200))
            return .json(["ok": true, "model": "sonnet"])
        }
        let controls = hub.controls(of: "stoat")
        let first = Task { await controls.changeModel(to: "sonnet") }
        await eventually("busy") { controls.busy != nil }
        #expect(await hub.controls(of: "stoat").changeModel(to: "haiku") == .refused("Another action on stoat is still running."))
        let stop = try #require(controls.ask(.stop))
        #expect(await controls.perform(stop) == nil)
        #expect(await first.value == .done("stoat now runs sonnet."))
        #expect(controls.busy == nil && fake.requests("/agents/stoat/switch-model").count == 1)
        #expect(fake.requests("/agents/stoat/stop").isEmpty)
    }

    @Test func spawnOptions() async throws {
        let hub = await hubWithAgents()
        fake.on("/api/spawn-options") { _ in
            .json(["harnesses": [["flavor": "codex", "models": ["m1", "m2"], "efforts": ["low", "high"], "model_efforts": ["m2": ["high"]]]],
                   "switch_models": ["codex": ["m1"]], "terminals": ["hub-box": [["name": "rex", "available": false, "reason": "no server"]]]])
        }
        let options = try await hub.spawnOptions()
        #expect(options.harnesses.first?.levels(for: nil) == ["low", "high"] && options.harnesses.first?.levels(for: "m2") == ["high"])
        #expect(options.terminals["hub-box"]?.first?.isAvailable == false && options.switchModels["codex"] == ["m1"])
    }

    @Test func aNewAgentGoesOnce() async throws {
        let hub = await hubWithAgents()
        fake.on("/agents/spawn") { _ in .json(["ok": true, "user_id": "finch", "launch": "ok", "pane_label": "work:9.1"]) }
        var new = NewAgent()
        new.harness = "codex"
        new.machine = "field-box"
        new.folder = "/work/a"
        #expect(await hub.spawn(new) == .done("Started finch in work:9.1."))
        let sent = try #require(fake.requests("/agents/spawn").first?.json)
        #expect(sent["flavor"] as? String == "codex" && sent["node"] as? String == "field-box" && sent["cwd"] as? String == "/work/a")
        new.machine = "hub-box" // the hub's own: no node is named
        _ = await hub.spawn(new)
        #expect(fake.requests("/agents/spawn").last?.json["node"] == nil)
        fake.on("/agents/spawn") { _ in throw URLError(.timedOut) }
        #expect(await hub.spawn(new).kind == .notConfirmed)
        fake.on("/agents/spawn") { _ in .json(["ok": true, "user_id": "finch", "launch": "unknown", "launch_error": "no report"]) }
        #expect(await hub.spawn(new).kind == .notConfirmed)
        fake.on("/agents/spawn") { _ in .json(["detail": ["error": "could not create a tmux window", "status": "unknown"]], status: 502) }
        #expect(await hub.spawn(new).kind == .notConfirmed)
        fake.on("/agents/spawn") { _ in .json(["detail": ["error": "/tmp is not a start folder on hub-box"]], status: 422) }
        #expect(await hub.spawn(new) == .refused("Could not start an agent: /tmp is not a start folder on hub-box"))
        #expect(fake.requests("/agents/spawn").count == 6)
    }

    @Test func wordsOutliveTheApp() async {
        let folder = Folder()
        let first = hub(fake, folder: folder.url)
        first.keptWords["note stoat", saved: ""] = "half a thou"
        // iOS ends the app in the back; the next start has the words.
        let next = hub(fake, folder: folder.url)
        #expect(next.keptWords["note stoat", saved: ""] == "half a thou")
        // Only what was sent goes: words typed on during the save stay.
        next.keptWords["note stoat", saved: ""] = "half a thought, more"
        next.keptWords.forget("note stoat", sent: "half a thou")
        #expect(next.keptWords["note stoat", saved: "half a thou"] == "half a thought, more")
        next.keptWords.forget("note stoat", sent: "half a thought, more")
        #expect(!next.keptWords.isChanged("note stoat"))
        #expect(hub(fake, folder: folder.url).keptWords["note stoat", saved: "x"] == "x")
    }

    @Test func wordsOutliveTheirForm() async {
        let hub = await hubWithAgents()
        let kept = hub.keptWords
        #expect(kept["note stoat", saved: "old"] == "old" && !kept.isChanged("note stoat"))
        kept["note stoat", saved: "old"] = "half a thou"
        // A new view of the form, later: the words are still there.
        #expect(hub.keptWords["note stoat", saved: "old"] == "half a thou" && hub.keptWords.isChanged("note stoat"))
        // Back to what is saved: nothing is kept.
        kept["note stoat", saved: "old"] = "old"
        #expect(!kept.isChanged("note stoat"))
        kept["note stoat", saved: "old"] = "new"
        kept.forget("note stoat", sent: "new")
        #expect(kept["note stoat", saved: "new"] == "new" && !kept.isChanged("note stoat"))
    }

    @Test func twoQuickTapsStartOneAgent() async throws {
        let hub = await hubWithAgents()
        fake.on("/agents/spawn") { _ in
            try await Task.sleep(for: .milliseconds(100))
            return .json(["ok": true, "user_id": "finch", "launch": "ok", "pane_label": "work:9.1"])
        }
        async let first = hub.spawn(NewAgent())
        try await Task.sleep(for: .milliseconds(20))
        #expect(hub.isSpawning)
        #expect(await hub.spawn(NewAgent()) == .refused("A new agent is already starting. Wait for its answer."))
        #expect(await first == .done("Started finch in work:9.1."))
        #expect(fake.requests("/agents/spawn").count == 1 && !hub.isSpawning)
    }

    @Test func whereANewAgentCannotStart() async {
        let hub = await hubWithAgents()
        #expect(hub.whyNoSpawn(on: nil, harness: "pi") == nil)
        #expect(hub.whyNoSpawn(on: "field-box", harness: "pi") == "field-box cannot start pi.")
        #expect(hub.whyNoSpawn(on: "shed", harness: "claude") == "shed is not connected.")
        #expect(hub.whyNoSpawn(on: "attic", harness: "claude") == "attic is no longer enrolled.")
        var new = NewAgent()
        new.machine = "shed"
        #expect(await hub.spawn(new).kind == .refused)
        #expect(fake.requests("/agents/spawn").isEmpty)
    }
}
