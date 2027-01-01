import Foundation
import Testing
@testable import BuzzKit

private func read<T: Decodable>(_ json: String, as: T.Type = T.self) throws -> T { try JSONDecoder.buzz.decode(T.self, from: Data(json.utf8)) }

@Suite struct AllFields {
    @Test func anAgentsFacts() throws {
        let full: Agent = try read(#"""
            {"user_id": "stoat", "pane_alive": true, "effort": "high", "pane_label": "work:3.1", "cwd": "/meadow", "registered_at": 5, "owner_note": "Careful.",
             "summary_total": 12, "no_switch": null, "switched_from": "pi", "since_switch": 4, "compact_command": "/compact", "reserved": 1,
             "control_keys": [{"key": "C-c", "label": "Ctrl+C", "title": "Stop"}],
             "activity": {"status": "working", "queued": true, "context": {"percent": 41.5, "window": "200k", "estimated": true}}}
            """#)
        #expect(full.facts.effort == "high" && full.facts.pane == "work:3.1" && full.facts.folder == "/meadow" && full.facts.ownerNote == "Careful.")
        #expect(full.facts.registered == Date(timeIntervalSince1970: 5) && full.facts.statusLineCount == 12 && full.facts.noSwitch == nil)
        #expect(full.facts.switchedFrom == "pi" && full.facts.sinceSwitch == 4 && full.facts.isReserved == true)
        #expect(full.facts.controlKeys == [.init(key: "C-c", label: "Ctrl+C", title: "Stop")])
        #expect(full.activity.contextWindow == "200k" && full.activity.contextIsEstimate && full.activity.hasQueued)
        #expect(try JSONDecoder.buzz.decode(Agent.self, from: JSONEncoder.buzz.encode(full)) == full)
        let odd: Agent = try read(#"{"user_id": "stoat", "effort": 3, "cwd": "/meadow", "registered_at": "soon", "control_keys": "none", "reserved": "maybe"}"#)
        var expected = Agent.Facts()
        expected.folder = "/meadow"
        #expect(odd.facts == expected)
    }

    @Test func aMessagesFacts() throws {
        let sent: Message = try read(#"{"id": 4, "notify": 1, "typed_at": 7, "held_since": null, "history_wait": 1, "in_history": 0, "cancel_wanted": 0}"#)
        #expect(sent.facts.notifies == true && sent.facts.typed == Date(timeIntervalSince1970: 7) && sent.facts.awaitsHistory == true)
        #expect(sent.facts.isInHistory == false && sent.facts.isCancelling == false && sent.facts.heldSince == nil)
        #expect(try JSONDecoder.buzz.decode(Message.self, from: JSONEncoder.buzz.encode(sent)) == sent)
    }

    @Test func aTasksOtherFields() throws {
        let task: BuzzTask = try read(#"{"id": 1, "attachments": ["a.png"], "worktree": "/meadow/1", "last_ping_at": 3, "last_reply_at": 4}"#)
        #expect(task.attachments == ["a.png"] && task.worktree == "/meadow/1")
        #expect(task.lastPing == Date(timeIntervalSince1970: 3) && task.lastReply == Date(timeIntervalSince1970: 4))
        #expect(try JSONDecoder.buzz.decode(BuzzTask.self, from: JSONEncoder.buzz.encode(task)) == task)
    }

    private func answer(_ version: String, have: Bool = false) -> HubReply {
        let ask: [String: Any] = ["user_id": "stoat", "why": "asked", "message": message(1)]
        let sections: [String: Any] = [
            "nodes": [["name": "studio", "local": true, "connected": true, "spawn_dirs": ["/meadow"]], ["name": "shed", "connected": false, "outdated": true, "last_seen": 3]],
            "pins": [message(2).merging(["pinned_at": 9]) { a, _ in a }], "tabs": ["usage"],
            "retired_agents": [["archive_id": "stoat~1", "original_id": "stoat", "retired_at": 2]],
            "waiting": [ask.merging(["id": 5, "version": 1]) { a, _ in a }, ask.merging(["why": "last"]) { _, b in b },
                        ask.merging(["id": 6, "version": 2, "closed": true, "resolution": ["id": 9, "sender": "otter", "ts": 4]]) { a, _ in a }],
        ]
        let other: [String: Any] = ["boot": "b", "stamps": sections.mapValues { _ in version }, "restart_since": have ? NSNull() : 8 as Any]
        return .json(other.merging(have ? [:] : sections) { a, _ in a }, etag: version)
    }

    @Test func theStatesOtherSections() throws {
        var memory = StateMemory()
        #expect(try memory.apply(answer("v1"), at: Date(timeIntervalSince1970: 50)))
        let first = try #require(memory.snapshot)
        #expect(first.machines.map(\.name) == ["studio", "shed"] && first.machines[0].isLocal && first.machines[0].spawnFolders == ["/meadow"])
        #expect(!first.machines[1].isConnected && first.machines[1].isOutdated)
        #expect(first.pins.map(\.id) == [2] && first.pins[0].facts.pinned == Date(timeIntervalSince1970: 9) && first.tabs == ["usage"])
        #expect(first.retired == [RetiredAgent(id: "stoat~1", name: "stoat", retired: Date(timeIntervalSince1970: 2))])
        #expect(first.questions.map(\.entry) == [5] && first.resting.map(\.entry) == [nil, 6] && first.resting[1].settledBy?.sender == "otter")
        #expect(first.needsRestartSince == Date(timeIntervalSince1970: 8))
        #expect(try JSONDecoder.buzz.decode(Snapshot.self, from: JSONEncoder.buzz.encode(first)) == first)
        // The hub leaves out what the app has. Those parts stay.
        #expect(try memory.apply(answer("v1", have: true), at: .now))
        #expect(memory.snapshot?.machines == first.machines && memory.snapshot?.pins == first.pins && memory.snapshot?.needsRestartSince == nil)
    }

    @Test func aStateSavedByAnOlderVersionLoads() throws {
        let old: Snapshot = try read(#"{"date": 3, "agents": [{"user_id": "stoat", "pane_alive": true}], "teams": [], "messages": [], "tasks": [], "taskCounts": {}, "questions": []}"#)
        #expect(old.agents.map(\.id) == ["stoat"] && old.pins.isEmpty && old.screenAlerts.isEmpty)
    }

    @Test func aChangeSaysNoInTheHubsWords() async throws {
        struct Body: Encodable, Sendable { var text: String }
        let fake = Fake(), client = HubClient(here, transport: fake)
        fake.on("/agents/stoat/terminal") { _ in .json(["ok": true]) }
        try await client.change("POST", "/agents/stoat/terminal", Body(text: "hi"))
        let sent = try #require(fake.requests("/agents/stoat/terminal").first)
        #expect(sent.method == "POST" && sent.json["text"] as? String == "hi" && sent.headers["Content-Type"] == "application/json")
        fake.on("/agents/stoat/terminal") { _ in .json(["ok": false, "error": "no session"]) }
        await #expect(throws: HubError.refused(status: 200, "no session")) { try await client.change("POST", "/agents/stoat/terminal") }
        fake.on("/agents/stoat/terminal") { _ in .json(["detail": ["error": "busy"]], status: 409) }
        await #expect(throws: HubError.refused(status: 409, "busy")) { try await client.change("POST", "/agents/stoat/terminal") }
        #expect(try await client.ask("POST", "/agents/stoat/terminal").status == 409)
        fake.on("/agents/stoat/terminal") { _ in .json(["ok": false, "error": ["error": "no pane"]]) }
        await #expect(throws: HubError.refused(status: 200, "no pane")) { try await client.change("POST", "/agents/stoat/terminal") }
        fake.on("/agents/stoat/terminal") { _ in throw URLError(.timedOut) }
        let lost = await #expect(throws: HubError.self) { try await client.change("POST", "/agents/stoat/terminal") }
        #expect(lost?.isUnclear == true)
        #expect(fake.requests("/agents/stoat/terminal").count == 6) // each was sent once
    }

    /// Whoever asks while the hub is being asked wants to see what happened
    /// since: it needs a look that began after its call.
    @MainActor @Test func aRefreshNeverEndsWithAnOlderLook() async {
        for _ in 0..<200 {
            let fake = Fake(), one = hub(fake)
            // Each answer has the number of its look.
            fake.on("/api/state") { _ in
                let look = fake.requests("/api/state").count
                try await Task.sleep(for: .microseconds(200))
                return state(etag: "\"\(look)\"", version: "v\(look)", messages: [message(look)])
            }
            @MainActor func ask() async -> Bool {
                let begun = fake.requests("/api/state").count
                await one.refresh()
                return (one.snapshot?.messages.last?.id ?? 0) > begun
            }
            async let first = ask()
            while fake.requests("/api/state").isEmpty { await Task.yield() }
            async let second = ask()
            async let third = ask()
            #expect(await [first, second, third] == [true, true, true])
        }
    }

    @MainActor @Test func aPartLivesAsLongAsTheHub() {
        final class Controls {}
        final class Other {}
        let one = hub(Fake()), first = one.part("controls stoat") { Controls() }
        #expect(one.part("controls stoat") { Controls() } === first)
        #expect(one.part("controls otter") { Controls() } !== first && one.part("other stoat") { Other() } !== first)
        #expect(hub(Fake()).part("controls stoat") { Controls() } !== first)
    }

    @Test func aChangeIsDoneOnlyWhenBuzzSaysSo() async throws {
        let fake = Fake(), client = HubClient(here, transport: fake), path = "/agents/stoat/restart"
        func problem(_ reply: HubReply) async -> HubError? {
            fake.on(path) { _ in reply }
            do { try await client.change("POST", path); return nil } catch { return HubError(error) }
        }
        // The hub answers so when it replaced the program but did not see it start.
        for status in ["unknown", "superseded"] {
            let lost = await problem(.json(["ok": false, "status": status, "user_id": "stoat", "reason": "no answer from the pane"]))
            #expect(lost == .notConfirmed("no answer from the pane") && lost?.isUnclear == true)
        }
        #expect(await problem(.json(["detail": ["error": "launched, not recorded", "status": "unknown"]], status: 409)) == .notConfirmed("launched, not recorded"))
        for page in ["<html>Welcome to our network</html>", "", "[1]", "null"] {
            let odd = await problem(HubReply(status: 200, body: Data(page.utf8)))
            #expect(odd == .notBuzz(status: 200) && odd?.isUnclear == true)
        }
        #expect(await problem(.json(["user_id": "stoat"])) == nil)
        #expect(await problem(.json(["ok": true, "status": "unknown"])) == nil)
    }
}
