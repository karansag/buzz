import BuzzKit
import SwiftUI

struct TeamMenu: View {
    @Environment(\.horizontalSizeClass) private var width
    let hub: Hub
    let agent: Agent
    @Environment(Navigator.self) private var navigator

    var body: some View {
        let names = hub.snapshot?.teammates(of: agent.id) ?? []
        if names.count > 1 {
            Menu {
                Section(hub.team(agent.teamID)?.name ?? "Team") {
                    ForEach(names, id: \.self) { name in
                        Button {
                            navigator.switchAgent(from: agent.id, to: name, narrow: width != .regular)
                        } label: {
                            if name == agent.id { Label(name, systemImage: "checkmark") }
                            else { Text(name) }
                        }
                        .disabled(name == agent.id)
                        .accessibilityIdentifier("teammate-\(name)")
                    }
                }
            } label: {
                Label("Team members", systemImage: "chevron.down")
                    .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityIdentifier("team-members")
        }
    }
}

/// Commands follow the focused window, even when the same hub is in two scenes.
struct AgentWindow {
    let hub: Hub
    let narrow: Bool
}

extension FocusedValues {
    @Entry var agentWindow: AgentWindow?
}
