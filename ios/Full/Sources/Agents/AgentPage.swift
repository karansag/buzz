import BuzzKit
import SwiftUI

/// An agent: its chat, and the ways to its terminal and details.
struct AgentPage: View {
    let hub: Hub
    let name: String
    @Environment(\.buzz) private var palette
    @State private var showsDetails = false
    @State private var peerAgent: String?
    @State private var isFinding = false
    @State private var result: ControlResult?

    var body: some View {
        let agent = hub.canMessage(name) ? hub.agent(name) : nil
        let peers = peerAgent == name && agent != nil
        ChatPane(hub: hub, name: name, canReply: agent != nil && !peers, peers: peers)
            .id(peers ? "peers-\(name)" : "owner-\(name)")
            .navigationTitle(hub.chatTitle(name))
            .buzzPage(palette)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    HStack(spacing: 0) {
                        Button { showsDetails = true } label: { title(agent) }
                            .buttonStyle(.plain)
                            .disabled(agent == nil)
                            .accessibilityIdentifier("chat-title-\(name)")
                        if let agent { TeamMenu(hub: hub, agent: agent) }
                    }
                }
                if !peers {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Search in this chat", systemImage: "magnifyingglass") { isFinding = true }
                            .accessibilityIdentifier("find-in-chat")
                    }
                }
                if let agent {
                    ToolbarItem(placement: .topBarTrailing) {
                        NavigationLink(value: Navigator.Route.screen(name)) { Label("Terminal", systemImage: "terminal") }
                            .accessibilityIdentifier("open-terminal")
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        AgentMenu(hub: hub, agent: agent, showsPeers: Binding(get: { peers }, set: { peerAgent = $0 ? name : nil }), result: $result) { showsDetails = true }
                    }
                }
            }
            .sheet(isPresented: $isFinding) { FindPage(hub: hub, name: name).buzzTheme(palette) }
            .resultAlert($result)
            .sheet(isPresented: $showsDetails) {
                if let agent { AgentDetails(hub: hub, agent: agent).buzzTheme(palette) }
            }
    }

    private func title(_ agent: Agent?) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                Text(hub.chatTitle(name)).font(.teamTitle)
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
