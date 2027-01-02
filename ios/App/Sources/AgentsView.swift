import BuzzKit
import SwiftUI

struct AgentsView: View {
    let hub: Hub
    @Environment(\.buzz) private var palette
    @Environment(\.sidebarSelection) private var selection
    @State private var recentFirst = false
    @State private var searching = false
    @State private var search = ""
    @State private var scrolling = false
    @State private var pressed: String?
    @State private var held: [ChatSummary]?

    var body: some View {
        let rows = (held ?? hub.chats).filter { row in
            search.isEmpty || row.name.localizedCaseInsensitiveContains(search)
                || hub.team(row.agent?.teamID)?.name.localizedCaseInsensitiveContains(search) == true
        }
        List {
            if hub.snapshot == nil {
                if case .connecting = hub.connection {
                    ProgressView("Loading agents…").buzzRow(palette)
                } else {
                    Text("No saved agent list yet. Pull down to try again.").buzzRow(palette)
                }
            } else if rows.isEmpty {
                ContentUnavailableView(search.isEmpty ? "No agents" : "No match", systemImage: "person.2")
                    .buzzRow(palette)
            } else if recentFirst {
                agents(rows)
            } else {
                ForEach(hub.snapshot?.teams ?? []) { team in
                    let members = rows.filter { $0.agent?.teamID == team.id }
                    if !members.isEmpty { teamRows(team.name, members) }
                }
                let others = rows.filter { hub.team($0.agent?.teamID) == nil }
                if !others.isEmpty { teamRows("Other conversations", others) }
            }
        }
        .modifier(RevealSelection(tab: .agents))
        .listStyle(.plain)
        // Above the list, so it stays in view while the list scrolls.
        .safeAreaInset(edge: .top, spacing: 0) { SupervisorPin(hub: hub, search: search) }
        // Pin the list before the scroll threshold, then through deceleration.
        // A new row must not move the target of a tap to another agent.
        .environment(\.defaultMinListRowHeight, 0)
        .onScrollPhaseChange { _, phase in scrolling = phase != .idle }
        .onChange(of: pressed != nil || scrolling) { _, busy in held = busy ? hub.chats : nil }
        .onDisappear {
            pressed = nil
            scrolling = false
            held = nil
        }
        .refreshable { await hub.refresh() }
        .buzzTitle("Agents")
        .buzzPage(palette)
        .filterBar("Agent or team", text: $search, active: $searching)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Sort", systemImage: "arrow.up.arrow.down") {
                    Picker("Order", selection: $recentFirst) {
                        Text("By team").tag(false)
                        Text("Recent activity").tag(true)
                    }
                }
                .accessibilityIdentifier("sample-agents")
            }
        }
    }

    @ViewBuilder private func teamRows(_ title: String, _ rows: [ChatSummary]) -> some View {
        Text(title).font(.teamTitle).foregroundStyle(palette.textDim)
            .lineLimit(2)
            .frame(maxWidth: .infinity, minHeight: 28, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
            .listRowBackground(palette.panel)
            .listRowSeparator(.hidden)
            .listRowInsets(EdgeInsets(top: 0, leading: 14, bottom: 0, trailing: 14))
        agents(rows)
    }

    private func agents(_ rows: [ChatSummary]) -> some View {
        ForEach(rows) { row in
            let queen = hub.snapshot?.teams.contains { $0.queen == row.name } == true
            let beside = selection != nil
            SidebarLink(value: Route.chat(row.name)) {
                // Beside a chat the row is a button whose background is the
                // selection's: there the mark is drawn inside, with the row's
                // own padding so it reaches the edges.
                AgentRow(row: row, queen: queen)
                    .padding(.horizontal, beside ? 14 : 0).padding(.vertical, beside ? 3 : 0)
                    .background { if beside && queen { QueenMark(selected: selection?.wrappedValue == .chat(row.name)) } }
            }
            .buttonStyle(RowPress(id: row.name, pressed: $pressed))
            .accessibilityIdentifier("agent-\(row.name)")
            .modifier(QueenRow(queen: queen && !beside))
            // The list's line would cross the bottom of the queen's frame.
            .listRowSeparator(queen ? .hidden : .automatic, edges: .bottom)
            .listRowInsets(beside ? EdgeInsets() : EdgeInsets(top: 3, leading: 14, bottom: 3, trailing: 14))
            .id(row.name)
        }
    }
}

// Observe the link's existing press. A gesture on the whole list can
// intercept the tap or prevent the list from starting a scroll.
private struct RowPress: ButtonStyle {
    let id: String
    @Binding var pressed: String?

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(configuration.isPressed ? 0.7 : 1)
            .onChange(of: configuration.isPressed) { _, down in
                if down { pressed = id } else if pressed == id { pressed = nil }
            }
            .onDisappear { if pressed == id { pressed = nil } }
    }
}

/// On the iPhone a row is a link with iOS's arrow at its edge: the mark is the
/// row's background, so it spans the arrow too.
private struct QueenRow: ViewModifier {
    let queen: Bool
    @Environment(\.buzz) private var palette

    func body(content: Content) -> some View {
        if queen {
            content.listRowBackground(QueenMark(selected: false)).listRowSeparatorTint(palette.line)
        } else {
            content.listRowBackground(palette.bg).listRowSeparatorTint(palette.line)
        }
    }
}
