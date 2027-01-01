import BuzzKit
import SwiftUI

/// An agent: its chat, and the ways to its terminal and details.
struct AgentPage: View {
    let hub: Hub
    let name: String
    @Environment(\.buzz) private var palette
    @State private var showsDetails = false
    @State private var result: ControlResult?

    var body: some View {
        let agent = hub.agent(name)
        ChatPane(hub: hub, name: name, canReply: agent != nil)
            .navigationTitle(name)
            .buzzPage(palette)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Button { showsDetails = true } label: { title(agent) }
                        .buttonStyle(.plain)
                        .disabled(agent == nil)
                        .accessibilityIdentifier("chat-title-\(name)")
                }
                if let agent {
                    ToolbarItem(placement: .topBarTrailing) {
                        NavigationLink(value: Navigator.Route.screen(name)) { Label("Terminal", systemImage: "terminal") }
                            .accessibilityIdentifier("open-terminal")
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        AgentMenu(hub: hub, agent: agent, result: $result) { showsDetails = true }
                    }
                }
            }
            .resultAlert($result)
            .sheet(isPresented: $showsDetails) {
                if let agent { AgentDetails(hub: hub, agent: agent).buzzTheme(palette) }
            }
    }

    private func title(_ agent: Agent?) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                Text(name).font(.teamTitle)
                if hub.team(agent?.teamID)?.queen == name {
                    Image(systemName: "crown.fill").font(.caption2).foregroundStyle(palette.accent).accessibilityLabel("Team queen")
                }
            }
            if let agent {
                Text(([agent.status.label, agent.model ?? agent.harness] + (agent.contextText.map { [$0] } ?? [])).joined(separator: " · "))
                    .font(.system(.caption2, design: .monospaced))
                    .foregroundStyle((agent.activity.contextPercent ?? 0) >= 90 ? palette.danger : palette.textDim)
            }
        }
        .lineLimit(1)
        .accessibilityElement(children: .combine)
    }
}

extension Agent {
    /// How full the context is, for example "41 %". "≈": the hub worked it out.
    var contextText: String? {
        activity.contextPercent.map { (activity.contextIsEstimate ? "≈" : "") + "\(Int($0.rounded())) %" }
    }
}
