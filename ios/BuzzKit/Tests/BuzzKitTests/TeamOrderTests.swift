import Testing
@testable import BuzzKit

@Suite struct TeamOrderTests {
    @Test func followsSidebarOrderAndWrapsInBothDirections() {
        let agents = ["A", "B", "C", "D", "E"].map { Agent(id: $0, teamID: 1) }
        let team = Team(id: 1, name: "Samples", queen: "C", members: ["B", "A", "A", "Z", "C"])
        let state = Snapshot(agents: agents + [Agent(id: "Z")], teams: [team])
        #expect(state.teammates(of: "A") == ["C", "B", "A", "D", "E"])
        #expect(state.neighbor(of: "E", forward: true) == "C")
        #expect(state.neighbor(of: "C", forward: false) == "E")
        #expect(state.neighbor(of: "A", forward: false) == "B")
        #expect(state.neighbor(of: "Z", forward: true) == nil)
        #expect(state.neighbor(of: "retired", forward: false) == nil)
        let alone = Snapshot(agents: [agents[0]], teams: [team])
        #expect(alone.neighbor(of: "A", forward: true) == nil)
    }
}
