import BuzzKit
import SwiftUI

/// What the hub knows about an agent, the owner's note, its model and its
/// earlier status lines.
struct AgentDetails: View {
    let hub: Hub
    let agent: Agent
    @Environment(\.dismiss) private var dismiss
    @Environment(\.buzz) private var palette

    var body: some View {
        NavigationStack {
            List {
                Group {
                    Section {
                        row("Status", agent.status.label)
                        row("Error", agent.activity.error)
                        row("Not running because", agent.isRunning ? nil : agent.offlineReason)
                        row("Status line", agent.statusLine?.text)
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
                    Section("Your note") { NoteEditor(hub: hub, agent: agent) }
                    Section("Model") { ModelEditor(hub: hub, agent: agent) }
                    Section("Status lines") { KeptLines(hub: hub, agent: agent.id) }
                    AgentTasks(hub: hub, name: agent.id)
                }
                .listRowBackground(palette.panel)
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

/// The owner's note about the agent, 1000 characters at most.
private struct NoteEditor: View {
    let hub: Hub
    let agent: Agent
    @State private var saving = false
    @State private var result: ControlResult?
    @Environment(\.buzz) private var palette

    private var key: String { "note \(agent.id)" }
    private var saved: String { hub.agent(agent.id)?.facts.ownerNote ?? "" }
    /// Kept by the hub object: it outlives this row and the sheet.
    private var text: String { hub.keptWords[key, saved: saved] }

    var body: some View {
        let saved = saved
        let text = text
        TextField("A line about \(agent.id), for you", text: Binding(get: { hub.keptWords[key, saved: saved] },
                                                                  set: { hub.keptWords[key, saved: saved] = $0 }), axis: .vertical)
            .lineLimit(1...5)
            .disabled(saving)
            .accessibilityIdentifier("owner-note")
        if text.count > Hub.noteLimit {
            Text("\(text.count) of \(Hub.noteLimit) characters").foregroundStyle(palette.danger)
        }
        HStack {
            Button("Save note") { save(text) }
                .disabled(saving || text == saved || text.count > Hub.noteLimit)
                .accessibilityIdentifier("save-note")
            Spacer()
            if !saved.isEmpty { Button("Clear", role: .destructive) { save("") }.disabled(saving) }
        }
        .buttonStyle(.borderless)
        if let result { ResultRow(result: result) }
    }

    private func save(_ value: String) {
        saving = true
        Task {
            let outcome = await hub.setOwnerNote(value, for: agent.id)
            // Kept until the hub has it; after a no or an unclear answer the words stay.
            if outcome.kind == .done { hub.keptWords.forget(key, sent: value) }
            result = outcome
            saving = false
        }
    }
}

/// The model: in the running session for the harnesses that can change it,
/// else only the label.
private struct ModelEditor: View {
    let hub: Hub
    let agent: Agent
    @State private var model = ""
    @State private var known: [String] = []
    @State private var result: ControlResult?

    var body: some View {
        let switches = Hub.modelSwitching.contains(agent.harness.lowercased())
        // The agent's lock: it outlives this sheet, and Stop, Restart and
        // Switch wait for it too.
        let controls = hub.controls(of: agent.id)
        let changing = controls.busy != nil
        HStack {
            TextField("Model", text: $model)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .disabled(changing)
                .accessibilityIdentifier("model-field")
                .task { known = await load() }
            if !known.isEmpty {
                Menu("Models", systemImage: "list.bullet") {
                    ForEach(known, id: \.self) { name in Button(name) { model = name } }
                }
                .labelStyle(.iconOnly)
            }
        }
        Button(switches ? "Switch the model" : "Change the label") {
            Task {
                result = await controls.changeModel(to: model)
                    ?? .refused("Another action on \(agent.id) is still running.")
            }
        }
        .disabled(changing || model.trimmingCharacters(in: .whitespaces) == (agent.model ?? "") || (switches && !agent.isRunning))
        if let doing = controls.busy { ProgressView(doing) }
        if !switches {
            Text("Only the label changes. Switch the real model in the agent's terminal first.").font(.footnote)
        }
        if let result { ResultRow(result: result) }
    }

    init(hub: Hub, agent: Agent) {
        self.hub = hub
        self.agent = agent
        _model = State(initialValue: agent.model ?? "")
    }

}

extension ModelEditor {
    /// The models the harness lists, asked when the sheet opens.
    fileprivate func load() async -> [String] {
        let options = try? await hub.spawnOptions()
        return options?.harnesses.first { $0.flavor == agent.harness.lowercased() }?.models ?? []
    }
}

/// Every status line the hub keeps of the agent, newest first.
private struct KeptLines: View {
    let hub: Hub
    let agent: String
    @State private var lines: [KeptLine]?
    @State private var problem: String?
    @Environment(\.buzz) private var palette

    var body: some View {
        Group {
            if let lines {
                if lines.isEmpty { Text("None kept.").foregroundStyle(palette.textDim) }
                ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(line.text)
                        Text("\(line.source) · \(line.date, format: .dateTime.day().month().hour().minute())")
                            .font(.caption).foregroundStyle(palette.textDim)
                    }
                    .accessibilityElement(children: .combine)
                }
            } else if let problem {
                Text(problem).foregroundStyle(palette.danger)
            } else {
                ProgressView()
            }
        }
        .task {
            do { lines = try await hub.statusLines(of: agent) } catch { problem = error.localizedDescription }
        }
    }
}
