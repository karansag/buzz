import BuzzKit
import SwiftUI

/// The narrow layout's list of agents.
struct AgentsPage: View {
    let hub: Hub
    @Environment(Navigator.self) private var navigator
    @Environment(\.buzz) private var palette
    @State private var search = ""
    @State private var harness: Harness?
    @State private var sheet: Sheet?

    private enum Sheet: String, Identifiable {
        case newAgent, teams
        var id: String { rawValue }
    }

    var body: some View {
        @Bindable var navigator = navigator
        List {
            AgentSections(hub: hub, search: search, isShown: { $0.isShown(by: harness) }) { Navigator.Route.chat($0) }
                .listRowBackground(palette.panel)
        }
        .listStyle(.sidebar)
        .searchable(text: $search, isPresented: $navigator.isFinding, prompt: "Agent or team")
        .refreshable { await hub.refresh() }
        .overlay { if hub.snapshot == nil { ProgressView("Loading agents…") } }
        .buzzTitle("Agents")
        .buzzPage(palette)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) { HarnessFilter(agents: hub.snapshot?.agents ?? [], harness: $harness) }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Add", systemImage: "plus") {
                    Button("New agent…", systemImage: "person.badge.plus") { sheet = .newAgent }
                    Button("Teams…", systemImage: "person.3") { sheet = .teams }
                }
                .accessibilityIdentifier("agents-add")
            }
            ToolbarItem(placement: .topBarTrailing) { SettingsButton() }
        }
        .sheet(item: $sheet) { which in
            Group {
                switch which {
                case .newAgent: NewAgentSheet(hub: hub)
                case .teams: TeamsPage(hub: hub)
                }
            }
            .buzzTheme(palette)
        }
    }
}

/// Show the agents of one harness only.
struct HarnessFilter: View {
    let agents: [Agent]
    @Binding var harness: Harness?

    var body: some View {
        Menu {
            Picker("Harness", selection: $harness) {
                Text("All harnesses").tag(Harness?.none)
                ForEach(Harness.choices(agents)) { Text($0.label).tag(Harness?.some($0)) }
            }
        } label: {
            Label(harness?.label ?? "All harnesses",
                  systemImage: harness == nil ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
        }
        .accessibilityIdentifier("harness-filter")
    }
}

/// The narrow layout's last tab.
struct MorePage: View {
    let hub: Hub
    @Environment(\.buzz) private var palette

    var body: some View {
        List {
            Group {
                WebTabRows(hub: hub)
                UsageSection(hub: hub)
                Section {
                    SettingsButton()
                }
            }
            .listRowBackground(palette.panel)
        }
        .buzzTitle("More")
        .buzzPage(palette)
    }
}
