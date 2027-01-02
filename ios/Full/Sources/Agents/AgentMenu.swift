import BuzzKit
import SwiftUI

/// What the owner can do with an agent. Each action that stops or changes it
/// asks first, with the words of the web page; restart and switch show the
/// hub's plan first, in a sheet.
struct AgentMenu: View {
    let hub: Hub
    let agent: Agent
    @Binding var showsPeers: Bool
    /// Owned by the page: the menu goes away with a retired agent, the answer must not.
    @Binding var result: ControlResult?
    let showDetails: () -> Void
    @State private var asking: AgentAction?
    @State private var moving: TeamMove?
    @State private var sheet: Sheet?
    @Environment(\.buzz) private var palette

    private enum Sheet: String, Identifiable {
        case restart, switchHarness
        var id: String { rawValue }
    }

    var body: some View {
        let controls = hub.controls(of: agent.id)
        let busy = controls.busy != nil
        Menu {
            Toggle("Other agents", systemImage: "person.2", isOn: $showsPeers)
                .accessibilityIdentifier("peer-messages")
            Button("Details", systemImage: "info.circle", action: showDetails)
            Section {
                if let resume = controls.ask(.resume) {
                    Button("Resume", systemImage: "play.circle") { run(resume, controls) }
                }
                if let back = controls.ask(.goBack) {
                    Button("\(back.button)…", systemImage: "arrow.uturn.backward") { asking = back }
                }
                if agent.isRunning {
                    Button("Restart…", systemImage: "arrow.clockwise") { sheet = .restart }
                }
                Button("Switch harness…", systemImage: "arrow.left.arrow.right") { sheet = .switchHarness }
                    .disabled(controls.whyNoSwitch != nil)
                if let compact = controls.ask(.compact) {
                    Button("Compact…", systemImage: "arrow.down.right.and.arrow.up.left") { asking = compact }
                }
            }
            .disabled(busy)
            Menu("Move to team", systemImage: "person.3") {
                ForEach(hub.snapshot?.teams ?? []) { team in
                    Button(team.name) { move(hub.askToMove(agent.id, to: team.id)) }.disabled(team.id == agent.teamID)
                }
                Button("No team") { move(hub.askToMove(agent.id, to: nil)) }.disabled(agent.teamID == nil)
            }
            Section {
                if let stop = controls.ask(.stop) {
                    Button("Stop…", systemImage: "stop.circle", role: .destructive) { asking = stop }
                }
                if let retire = controls.ask(.retire) {
                    Button("Retire…", systemImage: "archivebox", role: .destructive) { asking = retire }
                }
            }
            .disabled(busy)
        } label: {
            if let doing = controls.busy {
                ProgressView().accessibilityLabel(doing)
            } else {
                Label("Actions", systemImage: "ellipsis.circle")
            }
        }
        .accessibilityIdentifier("agent-menu")
        .confirmationDialog(asking?.button ?? "", isPresented: presence(of: $asking), titleVisibility: .visible, presenting: asking) { action in
            Button(action.button, role: action.isDestructive ? .destructive : nil) { run(action, controls) }
            Button("Cancel", role: .cancel) {}
        } message: { action in
            Text(action.question ?? "")
        }
        .confirmationDialog("Move \(agent.id)?", isPresented: presence(of: $moving), titleVisibility: .visible, presenting: moving) { move in
            Button("Move", role: .destructive) { Task { result = await hub.move(move) } }
            Button("Cancel", role: .cancel) {}
        } message: { move in
            Text(move.warning ?? "")
        }
        .sheet(item: $sheet) { which in
            Group {
                switch which {
                case .restart: RestartSheet(hub: hub, agent: agent.id)
                case .switchHarness: SwitchSheet(hub: hub, agent: agent)
                }
            }
            .buzzTheme(palette)
        }
    }

    /// A queen leaving its team asks first; another move goes at once.
    private func move(_ move: TeamMove) {
        if move.warning != nil { moving = move } else { Task { result = await hub.move(move) } }
    }

    private func run(_ action: AgentAction, _ controls: AgentControls) {
        Task { if let outcome = await controls.perform(action) { result = outcome } }
    }
}
