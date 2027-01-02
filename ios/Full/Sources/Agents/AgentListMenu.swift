import BuzzKit
import SwiftUI

/// One button for the agent list, in both sizes: the harness filter, a new
/// agent and the teams. The sheets hang on the button, not on a row of the
/// menu, which goes away when the menu closes.
struct AgentListMenu: View {
    let hub: Hub
    @Binding var filter: Harness?
    @State private var sheet: Sheet?
    @Environment(\.buzz) private var palette

    private enum Sheet: String, Identifiable {
        case newAgent, teams
        var id: String { rawValue }
    }

    var body: some View {
        Menu {
            Picker("Harness", selection: $filter) {
                Text("All harnesses").tag(Harness?.none)
                ForEach(Harness.choices(hub.snapshot?.agents ?? [])) { Text($0.label).tag(Harness?.some($0)) }
            }
            .pickerStyle(.menu)
            Section {
                Button("New agent…", systemImage: "person.badge.plus") { sheet = .newAgent }
                Button("Teams…", systemImage: "person.3") { sheet = .teams }
            }
        } label: {
            // A filter that is on shows, or agents seem to be missing.
            Label(filter.map { "Only \($0.label)" } ?? "Agents",
                  systemImage: filter == nil ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
        }
        .accessibilityIdentifier("agent-list-menu")
        .accessibilityValue(filter?.label ?? "All harnesses")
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
