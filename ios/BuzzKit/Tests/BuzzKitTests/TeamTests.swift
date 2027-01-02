import Foundation
import Testing
@testable import BuzzKit

@MainActor @Suite struct Teams {
    let fake = Fake()

    /// Team 3, Meadow, has stoat as its queen, and wren in it.
    private func hubWithTeams() async -> Hub {
        fake.on("/api/state") { _ in state(agents: [agent("stoat"), agent("wren")]) }
        let hub = hub(fake)
        await hub.refresh()
        return hub
    }

    private func meadow(_ hub: Hub) throws -> Team { try #require(hub.team(3)) }

    @Test func anEditSendsOnlyWhatChanged() async throws {
        let hub = await hubWithTeams()
        fake.on("/teams/3") { _ in .json(["ok": true, "team": ["id": 3, "name": "Pond"]]) }
        let team = try meadow(hub)
        var edit = TeamEdit(team)
        #expect(await hub.save(edit, of: team) == .done("Nothing changed."))
        #expect(fake.requests("/teams").isEmpty)
        edit.name = " Pond "
        edit.objective = "not sent: the queen stays"
        #expect(await hub.save(edit, of: team) == .done("Saved."))
        let renamed = try #require(fake.requests("/teams/3").last)
        #expect(renamed.method == "PATCH" && renamed.json.keys.sorted() == ["name"] && renamed.json["name"] as? String == "Pond")
    }

    /// The queen changed on the web page while the form was open: a rename
    /// must not bring the old queen back.
    @Test func aChangeElsewhereIsNotUndone() throws {
        let opened = Team(id: 3, name: "Meadow", queen: "heron", members: ["heron", "wren"])
        var edit = TeamEdit(opened)
        let now = Team(id: 3, name: "Meadow", queen: "wren", members: ["heron", "wren"])
        edit.name = "Pond"
        #expect(edit.changes(from: now) == ["name": "Pond"])
        // What the owner picked is sent, unless the team has it already.
        edit.queen = "kestrel"
        #expect(edit.changes(from: now).keys.sorted() == ["name", "objective", "queen"])
        edit.queen = "wren"
        #expect(edit.changes(from: now) == ["name": "Pond"])
        // A name changed elsewhere stays, when the owner did not touch it.
        var other = TeamEdit(opened)
        other.queen = nil
        #expect(other.changes(from: Team(id: 3, name: "Brook", queen: "heron", members: [])) == ["queen": String?.none])
    }

    @Test func aNewQueenTakesItsObjective() async throws {
        let hub = await hubWithTeams()
        fake.on("/teams/3") { _ in .json(["ok": true]) }
        let team = try meadow(hub)
        var edit = TeamEdit(team)
        edit.queen = "wren"
        edit.objective = "  Keep the pond clean "
        _ = await hub.save(edit, of: team)
        #expect(fake.requests("/teams/3").last?.json as? [String: String] == ["queen": "wren", "objective": "Keep the pond clean"])
        edit.objective = ""
        _ = await hub.save(edit, of: team)
        let sent = try #require(fake.requests("/teams/3").last)
        #expect(sent.json.keys.sorted() == ["objective", "queen"] && sent.json["objective"] is NSNull)
        edit.queen = nil
        _ = await hub.save(edit, of: team)
        let none = try #require(fake.requests("/teams/3").last)
        #expect(none.json.keys.sorted() == ["queen"] && none.json["queen"] is NSNull)
    }

    @Test func anEmptyNameIsNotSent() async throws {
        let hub = await hubWithTeams()
        var edit = TeamEdit(try meadow(hub))
        edit.name = "  "
        #expect(await hub.save(edit, of: try meadow(hub)).kind == .refused)
        #expect(await hub.createTeam(" ").kind == .refused)
        #expect(fake.requests("/teams").isEmpty)
    }

    @Test func makeReorderAndRemove() async throws {
        let hub = await hubWithTeams()
        fake.on("/teams") { _ in .json(["ok": true, "team": ["id": 4, "name": "Hedge"]]) }
        #expect(await hub.createTeam(" Hedge ") == .done("Team Hedge made."))
        #expect(fake.requests("/teams").last?.json["name"] as? String == "Hedge")
        #expect(await hub.reorderTeams([4, 3]) == .done("Order saved."))
        #expect(fake.requests("/teams/reorder").last?.json["order"] as? [Int] == [4, 3])
        let removal = hub.askToRemove(try meadow(hub))
        #expect(removal.question == "Remove team Meadow? Its agents keep running.")
        #expect(fake.requests("/teams/3").isEmpty)
        #expect(await hub.remove(removal) == .done("Removed Meadow."))
        #expect(fake.requests("/teams/3").map(\.method) == ["DELETE"])
    }

    @Test func aLostAnswerIsNotConfirmedAndReadsTheStateAgain() async throws {
        let hub = await hubWithTeams()
        fake.on("/teams") { _ in throw URLError(.timedOut) }
        let before = fake.requests("/api/state").count
        #expect(await hub.createTeam("Hedge") == .notConfirmed("Team not confirmed. Look at the team list before trying again."))
        #expect(fake.requests("/teams").count == 1 && fake.requests("/api/state").count == before + 1)
        fake.on("/teams") { _ in .json(["detail": ["error": "a team named Hedge exists"]], status: 409) }
        #expect(await hub.createTeam("Hedge") == .refused("Could not make the team: a team named Hedge exists"))
    }

    @Test func twoQuickTapsMakeOneTeam() async throws {
        let hub = await hubWithTeams()
        fake.on("/teams") { _ in
            try await Task.sleep(for: .milliseconds(100))
            return .json(["ok": true, "team": ["id": 4, "name": "Hedge"]])
        }
        async let first = hub.createTeam("Hedge")
        try await Task.sleep(for: .milliseconds(20))
        #expect(hub.isCreatingTeam)
        #expect(await hub.createTeam("Hedge").kind == .refused)
        #expect(await first == .done("Team Hedge made."))
        #expect(fake.requests("/teams").count == 1)
    }

    @Test func movingAQueenWarnsFirst() async throws {
        let hub = await hubWithTeams()
        fake.on("/agents/stoat/team") { _ in .json(["ok": true]) }
        fake.on("/agents/wren/team") { _ in .json(["ok": true]) }
        let queen = hub.askToMove("stoat", to: nil)
        #expect(queen.warning == "stoat is the queen of Meadow. Moving it leaves Meadow without a queen, and stoat is told to hand over.")
        #expect(hub.askToMove("stoat", to: 3).warning == nil)
        #expect(hub.askToMove("wren", to: nil).warning == nil)
        #expect(fake.requests("/agents").isEmpty)
        #expect(await hub.move(queen) == .done("Moved stoat out of its team."))
        #expect(fake.requests("/agents/stoat/team").last?.json["team_id"] is NSNull)
        #expect(await hub.move(hub.askToMove("wren", to: 3)) == .done("Moved wren to Meadow."))
        #expect(fake.requests("/agents/wren/team").last?.json["team_id"] as? Int == 3)
    }

    @Test func theHarnessFilter() {
        let agents = [Agent(id: "stoat", harness: "claude"), Agent(id: "wren", harness: "Codex"), Agent(id: "moss", harness: "shell", isRunning: false)]
        #expect(Harness.choices(agents).map(\.id) == ["claude", "codex", "pi", "agy", "hermes"])
        #expect(Harness.choices(agents + [Agent(id: "reed", harness: "")]).last?.id == "generic")
        let codex = Harness.all[1]
        #expect(agents.filter { $0.isShown(by: codex) }.map(\.id) == ["wren"])
        #expect(agents.filter { $0.isShown(by: nil) }.count == 3)
        #expect(Harness.of(agents[2]).id == "generic")
    }
}
