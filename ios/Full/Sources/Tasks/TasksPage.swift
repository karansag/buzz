import BuzzKit
import SwiftUI

/// All tasks of the hub: by team, or as one list, with search and filters.
struct TasksPage: View {
    let hub: Hub
    @State private var desk: TaskDesk
    @State private var adding: Adding?
    /// The teams the owner opened. They start closed, as a summary.
    @AppStorage("open-task-teams") private var opened = ""
    /// With a filter every team with a match is open, except those closed since.
    @State private var closed: Set<Int> = []
    /// How many finished tasks a team shows.
    @State private var doneShown: [Int: Int] = [:]
    @State private var minute = Date.now
    @Environment(Navigator.self) private var navigator
    @Environment(\.buzz) private var palette

    private struct Adding: Identifiable { var place: NewTaskPlace; var id: NewTaskPlace { place } }

    init(hub: Hub) {
        self.hub = hub
        _desk = State(initialValue: TaskDesk(hub))
    }

    var body: some View {
        @Bindable var list = hub.taskList
        let results = list.results, query = TaskQuery(list.filter.text)
        // Read here, so that a new minute makes the rows anew.
        let now = max(minute, .now)
        List {
            if let problem = list.problem {
                Notice(message: "The list may not be complete. " + problem.localizedDescription) { Task { await list.reload() } }
                    .buzzRow(palette)
            }
            if !results.groups.isEmpty {
                ForEach(results.groups) { group in section(group, query, now) }
            } else {
                ForEach(results.hits) { row($0, query, now) }
            }
            if list.isLoading {
                ProgressView(query.isEmpty ? "Loading older tasks…" : "Searching older tasks…")
                    .frame(maxWidth: .infinity)
                    .buzzRow(palette)
            }
        }
        .listStyle(.plain)
        .overlay {
            if results.hits.isEmpty, !list.isLoading, list.problem == nil, results.groups.isEmpty {
                ContentUnavailableView(
                    list.filter.isNarrow ? "No task matches" : "No tasks", systemImage: "checklist",
                    description: list.filter.isNarrow ? Text("Try other words or fewer filters.") : nil)
            }
        }
        .searchable(text: $list.filter.text, placement: .navigationBarDrawer(displayMode: .always), prompt: "Words, agent, #number or link")
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .onChange(of: list.filter) { closed = []; doneShown = [:] }
        .refreshable {
            await hub.refresh()
            await list.reload()
        }
        .buzzTitle(list.filter.isNarrow || list.filter.team != nil ? "\(results.hits.count) of \(list.tasks.count) tasks" : "Tasks")
        .buzzPage(palette)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { FilterMenu(hub: hub, list: list) }
            ToolbarItem(placement: .topBarTrailing) {
                Button("New task", systemImage: "plus") { adding = Adding(place: list.filter.team.map { .team($0) } ?? .anywhere) }
                    // Cmd+N alone opens a window.
                    .keyboardShortcut("n", modifiers: [.command, .shift])
                    .accessibilityIdentifier("new-task")
            }
        }
        .sheet(item: $adding) { adding in
            NewTaskSheet(hub: hub, place: adding.place) { task in
                Task {
                    // Two sheets cannot change places at the same moment.
                    try? await Task.sleep(for: .milliseconds(600))
                    navigator.task = task.id
                }
            }
            .buzzTheme(palette)
        }
        .taskDesk(desk)
        .everyMinute($minute)
        .task { await list.open() }
        .onDisappear { list.close() }
    }

    // MARK: Teams

    private func isOpen(_ group: TaskGroup) -> Bool {
        hub.taskList.filter.isNarrow ? !closed.contains(group.id) : openTeams.contains(group.id)
    }

    private var openTeams: Set<Int> { Set(opened.split(separator: ",").compactMap { Int($0) }) }

    private func turn(_ group: TaskGroup) {
        if hub.taskList.filter.isNarrow { closed.formSymmetricDifference([group.id]) } else {
            opened = openTeams.symmetricDifference([group.id]).sorted().map(String.init).joined(separator: ",")
        }
    }

    @ViewBuilder private func section(_ group: TaskGroup, _ query: TaskQuery, _ now: Date) -> some View {
        let isOpen = isOpen(group)
        Section {
            // A row, not the section's header: on an iPad a button in the header
            // got no touches.
            Button { withAnimation { turn(group) } } label: { TeamHeader(group: group, isOpen: isOpen) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("task-team-\(group.id)")
                .accessibilityValue(isOpen ? "Open" : "Closed")
                .accessibilityAddTraits(.isHeader)
                .listRowBackground(palette.bg2)
                .listRowInsets(EdgeInsets(top: 3, leading: 14, bottom: 3, trailing: 14))
                .listRowSeparatorTint(palette.line)
            if isOpen {
                ForEach(group.active) { row($0, query, now, inTeam: true) }
                let most = doneShown[group.id] ?? 5
                if !group.done.isEmpty {
                    Text("Done · \(group.done.count)").font(.caption.bold()).foregroundStyle(palette.textDim).buzzRow(palette)
                    ForEach(group.done.prefix(most)) { row($0, query, now, inTeam: true) }
                    if group.done.count > most {
                        Button("Show \(min(20, group.done.count - most)) more") { doneShown[group.id] = most + 20 }
                            .frame(minHeight: 44)
                            .buzzRow(palette)
                    }
                }
                if group.active.isEmpty, group.done.isEmpty { Text("No tasks").foregroundStyle(palette.textDim).buzzRow(palette) }
            } else {
                ForEach(group.working.prefix(4)) { row(TaskHit(task: $0, isDeeper: false), query, now, inTeam: true) }
                if group.working.count > 4 {
                    Text("\(group.working.count - 4) more in progress").font(.caption).foregroundStyle(palette.textDim).buzzRow(palette)
                }
            }
        }
    }

    // MARK: A task

    private func row(_ hit: TaskHit, _ query: TaskQuery, _ now: Date, inTeam: Bool = false) -> some View {
        let task = hit.task
        return Button { navigator.task = task.id } label: {
            VStack(alignment: .leading, spacing: 2) {
                TaskRow(task: task)
                if !inTeam, let team = hub.team(task.teamID) { Text(team.name).font(.caption).foregroundStyle(palette.textDim) }
                if hit.isDeeper, let text = found(in: task, query) {
                    Text(text).font(.caption).foregroundStyle(palette.textDim).lineLimit(3)
                }
                if let hours = task.quietHours(at: now) { Text("No update for \(hours) h").font(.caption).foregroundStyle(palette.alert) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("task-\(task.id)")
        .listRowSeparatorTint(palette.line)
        .listRowBackground(navigator.task == task.id ? palette.accent.opacity(0.14) : palette.bg)
        .listRowInsets(EdgeInsets(top: 3, leading: 14, bottom: 3, trailing: 14))
        .contextMenu { TaskMenuItems(desk: desk, task: task) }
        // No full swipe: some of these act at once.
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            if task.status == .done {
                Button("Reopen") { desk.run { _ = try await $0.reopen(task) } }
            } else {
                Button("Complete") { desk.complete(task) }.tint(palette.accentDim)
                if task.status == .open, task.target != .nobody { Button("Start") { desk.run { _ = try await $0.start(task) } } }
            }
        }
    }

    /// The part of the note or the text that the search found.
    private func found(in task: BuzzTask, _ query: TaskQuery) -> String? {
        [task.note, task.details].compactMap(\.self).first { !query.matches(in: $0).isEmpty }.map { query.excerpt(of: $0) }
    }
}

private struct TeamHeader: View {
    let group: TaskGroup
    let isOpen: Bool
    @Environment(\.buzz) private var palette

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Image(systemName: "chevron.right").font(.caption).rotationEffect(.degrees(isOpen ? 90 : 0)).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(group.team?.name ?? "No team").font(.teamTitle)
                Text("\(group.counts[.pickedUp] ?? 0) in progress · \(group.counts[.open] ?? 0) open · \(group.counts[.done] ?? 0) done")
                    .font(.system(.caption, design: .monospaced)).foregroundStyle(palette.textDim)
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(palette.text)
        .frame(minHeight: 44)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }
}

private struct FilterMenu: View {
    let hub: Hub
    @Bindable var list: TaskList

    var body: some View {
        let results = list.results
        Menu("Filter", systemImage: "line.3.horizontal.decrease.circle" + (isOn ? ".fill" : "")) {
            Picker("Status", selection: $list.filter.status) {
                Text("All · \(results.anyStatus)").tag(BuzzTask.Status?.none)
                ForEach([BuzzTask.Status.open, .pickedUp, .done], id: \.self) { status in
                    Text("\(status.label) · \(results.byStatus[status] ?? 0)").tag(Optional(status))
                }
            }
            Picker("Agent", selection: $list.filter.agent) {
                Text("All agents · \(results.anyAgent)").tag(String?.none)
                ForEach(results.byAgent) { Text("\($0.name) · \($0.count)").tag(Optional($0.name)) }
            }
            .pickerStyle(.menu)
            Picker("Team", selection: $list.filter.team) {
                Text("All teams").tag(Int?.none)
                ForEach(hub.snapshot?.teams ?? []) { Text($0.name).tag(Optional($0.id)) }
            }
            .pickerStyle(.menu)
            Section {
                Toggle("Group by team", isOn: $list.filter.byTeam)
                Toggle("Oldest first", isOn: $list.filter.oldestFirst)
                Toggle("Search in descriptions" + (results.inDescriptions.map { " · \($0) more" } ?? ""), isOn: $list.filter.inDescriptions)
            }
            if isOn {
                Button("Clear filters", systemImage: "xmark") {
                    var next = TaskFilter()
                    next.byTeam = list.filter.byTeam
                    next.oldestFirst = list.filter.oldestFirst
                    next.inDescriptions = list.filter.inDescriptions
                    list.filter = next
                }
            }
        }
        .accessibilityIdentifier("task-filter")
    }

    private var isOn: Bool { list.filter.status != nil || list.filter.agent != nil || list.filter.team != nil }
}
