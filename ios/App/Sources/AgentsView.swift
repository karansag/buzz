import BuzzKit
import SwiftUI

struct AgentsView: View {
    let hub: Hub
    @State private var recentFirst = false
    @State private var search = ""

    var body: some View {
        let rows = hub.chats.filter { row in
            search.isEmpty || row.name.localizedCaseInsensitiveContains(search)
                || hub.team(row.agent?.teamID)?.name.localizedCaseInsensitiveContains(search) == true
        }
        List {
            if hub.snapshot == nil {
                if case .connecting = hub.connection {
                    ProgressView("Loading agents…")
                } else {
                    Text("No saved agent list yet. Pull down to try again.")
                }
            } else if rows.isEmpty {
                if search.isEmpty {
                    ContentUnavailableView("No agents", systemImage: "person.2")
                } else {
                    ContentUnavailableView.search(text: search)
                }
            } else if recentFirst {
                agents(rows)
            } else {
                ForEach(hub.snapshot?.teams ?? []) { team in
                    let members = rows.filter { $0.agent?.teamID == team.id }
                    if !members.isEmpty {
                        Section(team.name) { agents(members) }
                    }
                }
                let others = rows.filter { hub.team($0.agent?.teamID) == nil }
                if !others.isEmpty {
                    Section("Other conversations") { agents(others) }
                }
            }
        }
        .navigationTitle("Agents")
        .searchable(text: $search, prompt: "Agent or team")
        .refreshable { await hub.refresh() }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("List order", systemImage: "arrow.up.arrow.down") {
                    Picker("List order", selection: $recentFirst) {
                        Text("By team").tag(false)
                        Text("Recent activity").tag(true)
                    }
                }
                .accessibilityIdentifier("sample-agents")
            }
        }
    }

    private func agents(_ rows: [ChatSummary]) -> some View {
        ForEach(rows) { row in
            NavigationLink(value: Route.chat(row.name)) {
                AgentRow(
                    name: row.name, harness: row.agent?.harness ?? "",
                    status: row.agent?.status.label ?? "Read only",
                    preview: row.latest.map { ($0.isFromOwner ? "You: " : "") + $0.text }
                        ?? row.agent?.statusLine?.text,
                    date: row.latest?.date, unread: row.unread > 0
                )
            }
        }
    }
}
