import BuzzKit
import SwiftUI

/// Start a new agent: harness, model, level, machine, folder and terminal,
/// from what the hub offers. The button waits while one is starting.
struct NewAgentSheet: View {
    let hub: Hub
    @State private var new = NewAgent()
    @State private var options: SpawnOptions?
    @State private var problem: String?
    @State private var result: ControlResult?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.buzz) private var palette

    var body: some View {
        let machines = (hub.snapshot?.machines ?? []).filter(\.isConnected)
        let machine = machines.first { $0.name == new.machine } ?? machines.first { $0.isLocal }
        let harness = options?.harnesses.first { $0.flavor == new.harness }
        let levels = harness?.levels(for: new.model) ?? []
        let terminals = machine.flatMap { options?.terminals[$0.name] } ?? []
        let why = hub.whyNoSpawn(on: new.machine, harness: new.harness)
        NavigationStack {
            Form {
                Group {
                    if let problem { Text(problem).foregroundStyle(palette.danger) }
                    Section {
                        Picker("Harness", selection: $new.harness) {
                            ForEach(options?.harnesses.map(\.flavor) ?? [new.harness], id: \.self) { Text($0).tag($0) }
                        }
                        .accessibilityIdentifier("new-harness")
                        Picker("Model", selection: $new.model) {
                            Text("Harness default").tag(String?.none)
                            ForEach(harness?.models ?? [], id: \.self) { Text($0).tag(String?.some($0)) }
                        }
                        if !levels.isEmpty {
                            Picker("Level", selection: $new.effort) {
                                Text("Default").tag(String?.none)
                                ForEach(levels, id: \.self) { Text($0).tag(String?.some($0)) }
                            }
                        }
                    }
                    Section {
                        Picker("Machine", selection: $new.machine) {
                            Text("The hub's own").tag(String?.none)
                            ForEach(machines.filter { !$0.isLocal }) { Text($0.name).tag(String?.some($0.name)) }
                        }
                        if let folders = machine?.spawnFolders, !folders.isEmpty {
                            Picker("Folder", selection: $new.folder) {
                                Text("The first: \(folders[0])").tag(String?.none)
                                ForEach(folders.dropFirst(), id: \.self) { Text($0).tag(String?.some($0)) }
                            }
                        }
                        if !terminals.isEmpty {
                            Picker("Terminal", selection: $new.terminal) {
                                ForEach(terminals, id: \.name) { option in
                                    Text(option.isAvailable ? option.name : "\(option.name): \(option.reason ?? "not there")")
                                        .tag(option.name)
                                        .selectionDisabled(!option.isAvailable)
                                }
                            }
                        }
                    }
                    Section {
                        if let why { Text(why).foregroundStyle(palette.danger) }
                        Button {
                            start()
                        } label: {
                            if hub.isSpawning { ProgressView("Starting…") } else { Text("Start the agent") }
                        }
                        .disabled(hub.isSpawning || why != nil || result?.kind == .done)
                        .accessibilityIdentifier("start-agent")
                        if let result { ResultRow(result: result) }
                    }
                }
                .listRowBackground(palette.panel)
            }
            .buzzTitle("New agent")
            .buzzPage(palette)
            .task {
                do { options = try await hub.spawnOptions() } catch { problem = "Could not read what the hub offers: \(error.localizedDescription)" }
            }
            .onChange(of: new.harness) {
                new.model = nil
                new.effort = nil
            }
            .onChange(of: new.model) { new.effort = nil }
            .onChange(of: new.machine) {
                new.folder = nil
                new.terminal = "tmux"
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    // While it starts, its answer must still be shown.
                    Button(result?.kind == .done ? "Close" : "Cancel") { dismiss() }.disabled(hub.isSpawning)
                }
            }
        }
        .interactiveDismissDisabled(hub.isSpawning)
    }

    private func start() {
        let new = new
        Task { result = await hub.spawn(new) }
    }
}
