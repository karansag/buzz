import Foundation
import Testing
@testable import BuzzKit

// Part C's requests with the real server (Tests/hub.py), in the same suite
// as the others, because they share the hub and its "lose" switch. No queen
// changes here (they type a prompt), and nothing is typed into tapir.
extension PrivateHub {
    private func control(_ json: String) async throws {
        let reply = try await NetworkTransport().send(HubRequest(method: "POST", path: "/_test", headers: ["Content-Type": "application/json"],
                                                                 body: Data(json.utf8)), to: address)
        #expect(reply.status == 200)
    }

    private func typed() async throws -> [String] {
        struct Seen: Decodable { struct Typed: Decodable { var agent: String, text: String }; var typed: [Typed] }
        let reply = try await NetworkTransport().send(HubRequest(path: "/_test"), to: address)
        return try JSONDecoder().decode(Seen.self, from: reply.body).typed.map { "\($0.agent): \($0.text)" }
    }

    private func started() async -> Hub {
        let hub = hub(NetworkTransport(), .fast, folder: folder.url, at: address)
        hub.start()
        await eventually("live") { hub.connection == .live }
        return hub
    }

    @Test func teamsWithTheRealHub() async throws {
        let hub = await started()
        #expect(await hub.createTeam("Hedge") == .done("Team Hedge made."))
        let hedge = try #require(hub.snapshot?.teams.first { $0.name == "Hedge" })
        var edit = TeamEdit(hedge)
        edit.name = "Hedgerow"
        #expect(await hub.save(edit, of: hedge) == .done("Saved."))
        #expect(hub.team(hedge.id)?.name == "Hedgerow")
        let before = try #require(hub.snapshot?.teams.map(\.id))
        #expect(await hub.reorderTeams(before.reversed()) == .done("Order saved."))
        #expect(await hub.reorderTeams(before) == .done("Order saved."))
        let otter = try #require(hub.agent("otter")?.teamID)
        #expect(await hub.move(hub.askToMove("otter", to: hedge.id)) == .done("Moved otter to Hedgerow."))
        #expect(hub.agent("otter")?.teamID == hedge.id)
        #expect(hub.askToMove("ferret", to: hedge.id).warning?.hasPrefix("ferret is the queen of Meadow.") == true)
        #expect(await hub.move(hub.askToMove("otter", to: otter)).kind == .done)
        #expect(await hub.remove(hub.askToRemove(try #require(hub.team(hedge.id)))) == .done("Removed Hedgerow."))
        #expect(hub.team(hedge.id) == nil && hub.agent("otter")?.teamID == otter)
        #expect(await hub.createTeam("Meadow").kind == .refused)
        await hub.pause()
    }

    @Test func detailsAndSettingsWithTheRealHub() async throws {
        let hub = await started()
        #expect(await hub.setOwnerNote("  counts   the reeds ", for: "otter") == .done("Note saved."))
        await eventually("the note") { await hub.refresh(); return hub.agent("otter")?.facts.ownerNote == "counts the reeds" }
        #expect(await hub.setOwnerNote("", for: "otter") == .done("Note cleared."))
        // The hub keeps the owner's note as a status line too.
        #expect(try await hub.statusLines(of: "otter").contains { $0.text == "counts the reeds" && $0.source == "noted by you" })
        #expect(try await hub.spawnOptions().harnesses.contains { $0.flavor == "claude" })

        let compaction = try await hub.idleCompaction()
        let changed = await hub.changeIdleCompaction(on: !compaction.isOn, minTokens: compaction.minTokens + 1000)
        #expect(changed.problem == nil && changed.value?.isOn == !compaction.isOn && changed.value?.minTokens == compaction.minTokens + 1000)
        _ = await hub.changeIdleCompaction(on: compaction.isOn, minTokens: compaction.minTokens)
        let help = try await hub.stuckHelp()
        #expect(await hub.changeStuckHelp(on: !help.isOn).value?.isOn == !help.isOn)
        #expect(await hub.changeStuckHelp(on: help.isOn).value?.isOn == help.isOn)
        await hub.pause()
    }

    @Test func typingWithTheRealHub() async throws {
        let hub = await started()
        let input = hub.terminal(of: "otter")
        input.line = "/status one"
        #expect(await input.sendLine())
        try await control(#"{"lose": 1}"#)
        input.line = "/status two"
        #expect(await input.sendLine() == false)
        #expect(input.problem == "The line may have been typed: not confirmed. Check the screen first." && input.line == "/status two")
        try await Task.sleep(for: .milliseconds(200))
        let lines = try await typed()
        #expect(lines.filter { $0 == "otter: /status one" }.count == 1 && lines.filter { $0 == "otter: /status two" }.count == 1)
        await hub.pause()
    }

    @Test func aRestartPlanWithTheRealHub() async throws {
        let hub = await started()
        // The private hub's panes are not real: the hub cannot verify them,
        // so it gives its reason and no plan. Nothing is restarted.
        let planning = await hub.controls(of: "otter").planRestart()
        guard case .cannot(let why) = planning else { Issue.record("a plan for a pane that is not real: \(planning)"); return }
        #expect(why.hasPrefix("Could not plan a restart: "))
        await hub.pause()
    }
}
