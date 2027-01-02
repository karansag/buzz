import BuzzKit
import SwiftUI

// The sheets for the actions that show the hub's plan first: restart and
// switch harness. A new plan from the hub is shown and waits for a new yes;
// it is never carried out by itself.

extension ControlResult {
    var title: String {
        switch kind {
        case .done: "Done"
        case .refused: "Not done"
        case .notConfirmed: "Not confirmed"
        }
    }
}

/// True while the optional has a value; false clears it.
func presence<Value: Sendable>(of value: Binding<Value?>) -> Binding<Bool> {
    Binding(get: { value.wrappedValue != nil }, set: { if !$0 { value.wrappedValue = nil } })
}

extension View {
    /// What an action did, as an alert.
    func resultAlert(_ result: Binding<ControlResult?>) -> some View {
        alert(result.wrappedValue?.title ?? "", isPresented: presence(of: result), presenting: result.wrappedValue) { _ in
            Button("OK") {}
        } message: { Text($0.text) }
    }
}

/// What an action did, as a row in a sheet.
struct ResultRow: View {
    let result: ControlResult
    @Environment(\.buzz) private var palette

    var body: some View {
        Label(result.text, systemImage: result.kind == .done ? "checkmark.circle" : "exclamationmark.triangle")
            .foregroundStyle(result.kind == .done ? palette.text : palette.danger)
            .accessibilityIdentifier("control-result")
    }
}

/// The question and the lines of a plan.
struct PlanRows: View {
    let action: AgentAction
    @Environment(\.buzz) private var palette

    var body: some View {
        Section {
            if let question = action.question { Text(question) }
            ForEach(action.lines, id: \.self) { line in
                Text(line.text)
                    .font(.system(.callout, design: .monospaced))
                    .foregroundStyle(line.isWarning ? palette.danger : palette.textDim)
                    .textSelection(.enabled)
            }
        }
    }
}

struct RestartSheet: View {
    let hub: Hub
    let agent: String
    @State private var planning: RestartPlanning?
    @State private var force = false
    @State private var result: ControlResult?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.buzz) private var palette

    var body: some View {
        let controls = hub.controls(of: agent)
        NavigationStack {
            Form {
                Group {
                    switch planning {
                    case nil:
                        ProgressView("Asking the hub for its plan…")
                    case .cannot(let why)?:
                        Text(why)
                    case .needsForce(let why)?:
                        Text(why)
                        Toggle("Force restart", isOn: $force).accessibilityIdentifier("restart-force")
                    case .plan(let action)?:
                        PlanRows(action: action)
                        Section {
                            Button(action.button, role: .destructive) { restart(action, controls) }
                                .disabled(controls.busy != nil || (result != nil && result?.newPlan == nil))
                                .accessibilityIdentifier("restart-now")
                        }
                    }
                    if let busy = controls.busy { ProgressView(busy) }
                    if let result { ResultRow(result: result) }
                }
                .listRowBackground(palette.panel)
            }
            .buzzTitle("Restart \(agent)")
            .buzzPage(palette)
            .task(id: force) {
                guard result == nil else { return }
                planning = nil
                let next = await controls.planRestart(force: force)
                // A newer request replaced this one: its answer is old.
                guard !Task.isCancelled else { return }
                planning = next
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(result == nil ? "Cancel" : "Close") { dismiss() }.disabled(controls.busy != nil)
                }
            }
        }
        .interactiveDismissDisabled(controls.busy != nil)
    }

    private func restart(_ action: AgentAction, _ controls: AgentControls) {
        Task {
            guard let outcome = await controls.perform(action) else { return }
            result = outcome
            // Shown, and it waits for a new yes.
            if let next = outcome.newPlan { planning = .plan(next) }
        }
    }
}

struct SwitchSheet: View {
    let hub: Hub
    let agent: Agent
    @State private var choice = Choice()
    @State private var models: [String: [String]] = [:]
    @State private var planning: SwitchPlanning?
    @State private var result: ControlResult?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.buzz) private var palette

    private struct Choice: Hashable {
        var target = ""
        var model = ""
        var convert = false
    }

    var body: some View {
        let controls = hub.controls(of: agent.id)
        NavigationStack {
            Form {
                Group {
                    if let why = controls.whyNoSwitch { Text(why).foregroundStyle(palette.danger) }
                    Section {
                        Picker("Harness", selection: $choice.target) {
                            Text("Choose").tag("")
                            ForEach(AgentControls.switchTargets.filter { $0 != agent.harness }, id: \.self) { Text($0).tag($0) }
                        }
                        .accessibilityIdentifier("switch-target")
                        if !choice.target.isEmpty {
                            Picker("Model", selection: $choice.model) {
                                Text("Harness default").tag("")
                                ForEach(models[choice.target] ?? [], id: \.self) { Text($0).tag($0) }
                            }
                        }
                    }
                    .disabled(controls.busy != nil)
                    switch planning {
                    case .plan(let action)?:
                        if case .switchHarness(let plan) = action.kind, plan.returns == true || choice.convert {
                            Toggle("Convert the conversation instead", isOn: $choice.convert).disabled(controls.busy != nil)
                        }
                        PlanRows(action: action)
                        Section {
                            Button(action.button, role: .destructive) { apply(action, controls) }
                                .disabled(controls.busy != nil || (result != nil && result?.newPlan == nil))
                                .accessibilityIdentifier("switch-now")
                        }
                    case .cannot(let why)?:
                        Text(why)
                    case nil:
                        if !choice.target.isEmpty { ProgressView("Asking the hub for its plan…") }
                    }
                    if let busy = controls.busy { ProgressView(busy) }
                    if let result { ResultRow(result: result) }
                }
                .listRowBackground(palette.panel)
            }
            .buzzTitle("Switch \(agent.id)")
            .buzzPage(palette)
            .task { models = (try? await hub.spawnOptions())?.switchModels ?? [:] }
            .task(id: choice) {
                guard !choice.target.isEmpty else { planning = nil; return }
                planning = nil
                result = nil
                let next = await controls.planSwitch(to: choice.target, model: choice.model.isEmpty ? nil : choice.model, convert: choice.convert)
                guard !Task.isCancelled else { return }
                planning = next
            }
            .onChange(of: choice.target) {
                choice.model = ""
                choice.convert = false
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(result == nil ? "Cancel" : "Close") { dismiss() }.disabled(controls.busy != nil)
                }
            }
        }
        .interactiveDismissDisabled(controls.busy != nil)
    }

    private func apply(_ action: AgentAction, _ controls: AgentControls) {
        Task {
            guard let outcome = await controls.perform(action) else { return }
            result = outcome
            if let next = outcome.newPlan { planning = .plan(next) }
        }
    }
}
