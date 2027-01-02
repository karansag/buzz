import BuzzKit
import SwiftUI

/// What the owner can do with an agent. Part C of ../../../Full.org adds the
/// controls: stop, resume, restart, switch and the others.
struct AgentMenu: View {
    let hub: Hub
    let agent: Agent
    @Binding var showsPeers: Bool
    let showDetails: () -> Void

    var body: some View {
        Menu("Actions", systemImage: "ellipsis.circle") {
            Toggle("Other agents", systemImage: "person.2", isOn: $showsPeers)
                .accessibilityIdentifier("peer-messages")
            Button("Details", systemImage: "info.circle", action: showDetails)
        }
        .accessibilityIdentifier("agent-menu")
    }
}
