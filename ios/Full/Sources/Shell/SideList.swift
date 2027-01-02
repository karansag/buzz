import BuzzKit
import SwiftUI

/// The side list of the wide layout.
struct SideList: View {
    let hub: Hub
    @Environment(Navigator.self) private var navigator
    @Environment(\.buzz) private var palette
    @State private var search = ""
    @State private var harness: Harness?

    var body: some View {
        @Bindable var navigator = navigator
        List(selection: $navigator.place) {
            if search.isEmpty {
                Section {
                    ForEach([Navigator.Page.overview, .chats, .tasks], id: \.self) { page in
                        let chosen = navigator.place == .page(page)
                        NavigationLink(value: Navigator.Place.page(page)) {
                            Label(page.title, systemImage: page.symbol)
                                .foregroundStyle(palette.text)
                                .badge(page == .overview ? hub.waitingCount : 0)
                        }
                        .listRowBackground(
                            RoundedRectangle(cornerRadius: 12)
                                .fill(palette.accent.opacity(chosen ? 0.22 : 0))
                        )
                        .accessibilityIdentifier("page-\(page.rawValue)")
                    }
                }
                WebTabRows(hub: hub)
            }
            AgentSections(hub: hub, search: search, isShown: { $0.isShown(by: harness) },
                          isChosen: { navigator.place == .agent($0) }) { Navigator.Place.agent($0) }
            if search.isEmpty { UsageSection(hub: hub) }
        }
        .listStyle(.sidebar)
        // Above the list, so it stays in view while the list scrolls.
        .safeAreaInset(edge: .top, spacing: 0) {
            SupervisorBar(hub: hub, search: search, selected: hub.snapshot?.supervisor.map { navigator.place == .agent($0) } ?? false) {
                navigator.place = .agent($0)
            }
        }
        .scrollContentBackground(.hidden)
        .background(palette.bg2)
        .searchable(text: $search, isPresented: $navigator.isFinding, placement: .sidebar, prompt: "Agent or team")
        .refreshable {
            await hub.refresh()
            if search.isEmpty { await hub.refreshUsage() }
        }
        .navigationTitle("Buzz")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { AgentListMenu(hub: hub, filter: $harness) }
            ToolbarItem(placement: .topBarTrailing) { SettingsButton() }
        }
    }
}

struct SettingsButton: View {
    @Environment(Navigator.self) private var navigator

    var body: some View {
        Button("Settings", systemImage: "gearshape") { navigator.showsSettings = true }
            .accessibilityIdentifier("settings")
    }
}

/// The hub's website tabs. A tab covers the window.
struct WebTabRows: View {
    let hub: Hub
    @Environment(Navigator.self) private var navigator

    var body: some View {
        if let tabs = hub.snapshot?.tabs, !tabs.isEmpty {
            Section("Website tabs") {
                ForEach(tabs, id: \.self) { name in
                    Button {
                        navigator.openWebsite(name)
                    } label: {
                        Label(name, systemImage: "globe")
                    }
                    .accessibilityIdentifier("web-\(name)")
                }
            }
        }
    }
}

/// The agents by team, the queen first. The order does not follow the
/// messages, so a row never moves away under a finger.
struct AgentSections<Value: Hashable>: View {
    let hub: Hub
    let search: String
    /// A filter beside the search.
    var isShown: (Agent) -> Bool = { _ in true }
    /// The agent whose chat is open beside the list.
    var isChosen: (String) -> Bool = { _ in false }
    let value: (String) -> Value
    @AppStorage("folded-teams") private var folded = ""

    private struct Team: Identifiable {
        let id: Int
        let title: String
        let agents: [Agent]
        let queen: String?
    }

    private var groups: [Team] {
        guard let snapshot = hub.snapshot else { return [] }
        let words = search.lowercased().split(separator: " ")
        func found(_ agent: Agent, _ team: String) -> Bool {
            let all = [agent.id, team, agent.machine, agent.harness, agent.model ?? "", agent.facts.ownerNote ?? ""].joined(separator: " ").lowercased()
            return isShown(agent) && words.allSatisfy { all.contains($0) }
        }
        var rest = snapshot.agents.filter { agent in !snapshot.teams.contains { $0.id == agent.teamID } }
        var groups = snapshot.teams.map { team in
            let members = team.ordered(snapshot.agents).filter { found($0, team.name) }
            return Team(id: team.id, title: team.name, agents: members, queen: team.queen)
        }
        rest = rest.filter { found($0, "") }.sorted { $0.id < $1.id }
        groups.append(Team(id: 0, title: "No team", agents: rest, queen: nil))
        return groups.filter { !$0.agents.isEmpty }
    }

    var body: some View {
        let chats = Dictionary(hub.chats.map { ($0.name, $0) }, uniquingKeysWith: { a, _ in a })
        let groups = groups
        ForEach(groups) { group in
            Section(isExpanded: isOpen(group.id)) {
                ForEach(group.agents) { agent in
                    let queen = agent.id == group.queen
                    NavigationLink(value: value(agent.id)) {
                        AgentLine(agent: agent, chat: chats[agent.id], isQueen: queen)
                    }
                    .accessibilityIdentifier("agent-\(agent.id)")
                    .modifier(QueenRow(queen: queen, chosen: isChosen(agent.id)))
                }
            } header: {
                Text(group.title).font(.teamTitle)
            }
        }
        if groups.isEmpty, hub.snapshot != nil {
            if search.isEmpty { Text("No agents") } else { ContentUnavailableView.search(text: search) }
        }
    }

    private func isOpen(_ team: Int) -> Binding<Bool> {
        let ids = Set(folded.split(separator: ",").compactMap { Int($0) })
        return Binding {
            !search.isEmpty || !ids.contains(team)
        } set: { open in
            guard search.isEmpty else { return }
            folded = (open ? ids.subtracting([team]) : ids.union([team])).sorted().map(String.init).joined(separator: ",")
        }
    }
}

/// A queen's row in its colour. The mark replaces the list's own selection
/// colour, so it draws the selection itself.
private struct QueenRow: ViewModifier {
    let queen: Bool
    let chosen: Bool

    func body(content: Content) -> some View {
        if queen {
            content.listRowBackground(QueenMark(selected: chosen))
                .listRowSeparator(.hidden, edges: .bottom)
        } else {
            content
        }
    }
}

struct AgentLine: View {
    let agent: Agent
    let chat: ChatSummary?
    let isQueen: Bool
    @Environment(\.buzz) private var palette
    @Environment(\.dynamicTypeSize) private var typeSize

    private var isUnread: Bool { (chat?.unread ?? 0) > 0 }
    private var line: String? { agent.facts.ownerNote ?? agent.statusLine?.text }

    var body: some View {
        HStack(spacing: 8) {
            if !typeSize.isAccessibilitySize {
                Bee(harness: agent.harness, machine: agent.machine, working: agent.status == .working)
            }
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) {
                    Text(agent.id)
                        .font(.system(.subheadline, design: .monospaced, weight: isUnread ? .bold : .regular))
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 1).truncationMode(.middle)
                    if isQueen {
                        Image(systemName: "crown.fill").font(.caption2).foregroundStyle(palette.accent)
                            .accessibilityLabel("Team queen")
                    }
                }
                if let line, !line.isEmpty {
                    Text(line).font(.system(.caption)).foregroundStyle(palette.textDim).lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                }
            }
            Spacer(minLength: 0)
            if agent.status == .needsAttention || (chat?.questions ?? 0) > 0 {
                Image(systemName: "questionmark.circle.fill").foregroundStyle(palette.accent)
                    .accessibilityLabel("Needs you")
            } else if agent.activity.error != nil, agent.isRunning {
                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(palette.danger)
                    .accessibilityLabel("Error")
            } else if agent.status == .stopped {
                Image(systemName: "moon.zzz").foregroundStyle(palette.textDim)
                    .accessibilityLabel(agent.status.label)
            }
            if isUnread {
                Circle().fill(palette.accent).frame(width: 8, height: 8).accessibilityLabel("Unread")
            }
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
