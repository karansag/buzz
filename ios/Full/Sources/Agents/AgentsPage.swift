import BuzzKit
import SwiftUI

/// The narrow layout's list of agents.
struct AgentsPage: View {
    let hub: Hub
    @Environment(Navigator.self) private var navigator
    @Environment(\.buzz) private var palette
    @State private var search = ""
    @State private var harness: Harness?

    var body: some View {
        @Bindable var navigator = navigator
        List {
            AgentSections(hub: hub, search: search, isShown: { $0.isShown(by: harness) }) { Navigator.Route.chat($0) }
        }
        .listStyle(.sidebar)
        .searchable(text: $search, isPresented: $navigator.isFinding, prompt: "Agent or team")
        .refreshable { await hub.refresh() }
        .overlay { if hub.snapshot == nil { ProgressView("Loading agents…") } }
        .buzzTitle("Agents")
        .buzzPage(palette)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { AgentListMenu(hub: hub, filter: $harness) }
            ToolbarItem(placement: .topBarTrailing) { SettingsButton() }
        }
    }
}

/// The narrow layout's last tab.
struct MorePage: View {
    let hub: Hub
    @Environment(\.buzz) private var palette

    var body: some View {
        List {
            WebTabRows(hub: hub)
            UsageSection(hub: hub)
            Section {
                SettingsButton()
            }
        }
        .buzzTitle("More")
        .buzzPage(palette)
    }
}
