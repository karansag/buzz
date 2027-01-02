import BuzzKit
import SwiftUI

/// Two hub settings: compact idle agents, and help for stuck agents. Each
/// change waits for the hub's answer; after an unclear one it shows what the
/// hub has now.
struct AutomationSheet: View {
    let hub: Hub
    @State private var compaction: IdleCompaction?
    @State private var help: StuckHelp?
    @State private var minTokens = ""
    @State private var idleMinutes = ""
    @State private var problem: String?
    @State private var saving = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.buzz) private var palette

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    if let problem { Text(problem).foregroundStyle(palette.danger).accessibilityIdentifier("automation-problem") }
                    if let compaction {
                        Section {
                            Toggle("Compact idle agents", isOn: Binding(get: { compaction.isOn }, set: { on in
                                change { await hub.changeIdleCompaction(on: on) }
                            }))
                            .accessibilityIdentifier("idle-compaction")
                            LabeledContent("At least tokens") {
                                TextField("tokens", text: $minTokens).keyboardType(.numberPad).multilineTextAlignment(.trailing)
                            }
                            LabeledContent("Idle minutes") {
                                TextField("minutes", text: $idleMinutes).keyboardType(.numberPad).multilineTextAlignment(.trailing)
                            }
                            Button("Save") {
                                change { await hub.changeIdleCompaction(minTokens: Int(minTokens), idleMinutes: Int(idleMinutes)) }
                            }
                            .disabled(Int(minTokens) == compaction.minTokens && Int(idleMinutes) == compaction.idleMinutes)
                            ForEach(compaction.harnesses, id: \.flavor) { mode in
                                LabeledContent(mode.flavor, value: mode.note)
                            }
                        } header: {
                            Text("Idle compaction")
                        }
                        if !compaction.recent.isEmpty {
                            Section("Recent compactions") {
                                ForEach(compaction.recent) { attempt in
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("\(attempt.agent) · \(attempt.result)")
                                        if let detail = attempt.detail { Text(detail).font(.caption).foregroundStyle(palette.textDim) }
                                    }
                                }
                            }
                        }
                    }
                    if let help {
                        Section {
                            Toggle("Help stuck agents", isOn: Binding(get: { help.isOn }, set: { on in
                                changeHelp(on)
                            }))
                            .accessibilityIdentifier("stuck-help")
                            ForEach(help.looks) { look in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(look.agent).font(.system(.subheadline, design: .monospaced).bold())
                                    Text(look.question).font(.callout)
                                    if let rule = look.rule { Text(rule).font(.caption).foregroundStyle(palette.textDim) }
                                }
                                .accessibilityElement(children: .combine)
                            }
                        } header: {
                            Text("Stuck agents")
                        }
                    }
                    if compaction == nil && help == nil && problem == nil { ProgressView() }
                }
                .listRowBackground(palette.panel)
            }
            .disabled(saving)
            .buzzTitle("Automation")
            .buzzPage(palette)
            .task { await load() }
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    private func load() async {
        do {
            show(try await hub.idleCompaction())
            help = try await hub.stuckHelp()
            problem = nil
        } catch {
            problem = "Could not read the settings: \(error.localizedDescription)"
        }
    }

    private func show(_ value: IdleCompaction?) {
        guard let value else { return }
        compaction = value
        minTokens = String(value.minTokens)
        idleMinutes = String(value.idleMinutes)
    }

    private func change(_ work: @escaping @MainActor () async -> SettingResult<IdleCompaction>) {
        guard !saving else { return }
        saving = true
        Task {
            let result = await work()
            show(result.value)
            problem = result.problem
            saving = false
        }
    }

    private func changeHelp(_ on: Bool) {
        guard !saving else { return }
        saving = true
        Task {
            let result = await hub.changeStuckHelp(on: on)
            if let value = result.value { help = value }
            problem = result.problem
            saving = false
        }
    }
}
