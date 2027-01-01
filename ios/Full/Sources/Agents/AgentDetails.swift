import BuzzKit
import SwiftUI

/// What the hub knows about an agent. Part C adds its note and status lines.
struct AgentDetails: View {
    let hub: Hub
    let agent: Agent
    @Environment(\.dismiss) private var dismiss
    @Environment(\.buzz) private var palette

    var body: some View {
        NavigationStack {
            List {
                Section {
                    row("Status", agent.status.label)
                    row("Error", agent.activity.error)
                    row("Not running because", agent.isRunning ? nil : agent.offlineReason)
                    row("Status line", agent.statusLine?.text)
                    row("Your note", agent.facts.ownerNote)
                    row("Conversation", agent.facts.conversationNote)
                }
                Section {
                    row("Team", hub.team(agent.teamID)?.name)
                    row("Harness", agent.harness)
                    row("Model", [agent.model, agent.facts.effort].compactMap(\.self).joined(separator: ", "))
                    row("Context", [agent.contextText, agent.activity.contextWindow.map { "of " + $0 }].compactMap(\.self).joined(separator: " "))
                    row("Machine", agent.machine)
                    row("Terminal", agent.facts.pane)
                    row("Folder", agent.facts.folder)
                    if let date = agent.facts.registered {
                        LabeledContent("Here since") { Text(date, format: .dateTime.day().month().hour().minute()) }
                    }
                }
                AgentTasks(hub: hub, name: agent.id)
            }
            .buzzTitle(agent.id)
            .buzzPage(palette)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.accessibilityIdentifier("close-details") } }
        }
    }

    @ViewBuilder private func row(_ name: String, _ value: String?) -> some View {
        if let value, !value.isEmpty {
            ViewThatFits(in: .horizontal) {
                LabeledContent(name, value: value).lineLimit(1)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                    Text(value).foregroundStyle(palette.textDim)
                }
            }
            .textSelection(.enabled)
        }
    }
}
