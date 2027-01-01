#if DEBUG
    import BuzzKit
    import Foundation

    extension Snapshot {
        /// More invented data for the tests and pictures of this part: the
        /// controls, the terminal's keys, a stopped agent after a switch, a
        /// machine that is away, and a task finished since the last visit.
        mutating func addAgentSamples() {
            for index in agents.indices { agents[index].machine = "meadow-box" }
            if let dewdrop = agents.firstIndex(where: { $0.id == "Dewdrop" }) {
                agents[dewdrop].facts.compactCommand = "/compact"
                agents[dewdrop].facts.controlKeys = [
                    Agent.ControlKey(key: "C-c", label: "Ctrl+C", title: "Stop the current turn"),
                    Agent.ControlKey(key: "S-Tab", label: "Shift+Tab", title: "Change the mode"),
                ]
            }
            var thistle = Agent(id: "Thistle", teamID: 101, harness: "codex", machine: "barn-box", isRunning: false,
                                offlineReason: "its pane no longer exists")
            thistle.facts.switchedFrom = "claude"
            thistle.facts.sinceSwitch = 2
            agents.append(thistle)
            machines = [Machine(name: "meadow-box", isLocal: true, harnesses: ["claude", "codex", "pi", "agy"]),
                        Machine(name: "barn-box", isConnected: false, isOutdated: true, lastSeen: .now - 7200)]
            tasks.append(BuzzTask(id: 39, title: "Sort the seed packets by month", note: "Sorted, with a list of the gaps.",
                                  assignee: "Seedling", teamID: 101, status: .done, updated: .now - 1800))
        }
    }
#endif
