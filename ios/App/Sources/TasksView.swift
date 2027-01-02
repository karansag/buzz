import BuzzKit
import SwiftUI

struct TasksView: View {
    let hub: Hub
    @Environment(\.buzz) private var palette
    @State private var searching = false
    @State private var includeDone = false
    @State private var search = ""

    @State private var archive: [BuzzTask] = []
    @State private var loading = false
    @State private var problem: String?
    @State private var adding = false
    /// The task just made, on a phone. An iPad shows it beside the list.
    @State private var made: Int?
    @Environment(\.sidebarSelection) private var selection

    private var tasks: [BuzzTask] {
        let recent = hub.snapshot?.tasks ?? []
        guard includeDone else { return recent }
        let known = Set(recent.map(\.id))
        return recent + archive.filter { !known.contains($0.id) }
    }

    var body: some View {
        let shown = tasks.filter { task in
            (includeDone || task.status != .done)
                && (search.isEmpty || task.title.localizedCaseInsensitiveContains(search)
                    || "#\(task.id)".contains(search)
                    || task.assignee?.localizedCaseInsensitiveContains(search) == true)
        }
        List {
            if loading { ProgressView("Loading finished tasks…") }
            if includeDone, let problem {
                Notice(message: problem) { Task { await loadArchive() } }
            }
            if shown.isEmpty && !loading && hub.snapshot != nil {
                if !search.isEmpty {
                    ContentUnavailableView.search(text: search)
                } else {
                    ContentUnavailableView("No tasks here", systemImage: "checklist")
                }
            }
            ForEach(shown) { task in
                SidebarLink(value: Route.thread(task.id)) {
                    TaskRow(task: task)
                }
                .accessibilityIdentifier("task-\(task.id)")
                .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
                .buzzRow(palette)
                .id(task.id)
            }
        }
        .modifier(RevealSelection(tab: .tasks))
        .listStyle(.plain)
        .buzzTitle("Tasks")
        .buzzPage(palette)
        .filterBar("Title, number or assignee", text: $search, active: $searching)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("New task", systemImage: "plus") { adding = true }.accessibilityIdentifier("new-task")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu(
                    "Filter",
                    systemImage: includeDone
                        ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle"
                ) {
                    Toggle("Include finished tasks", isOn: $includeDone)
                }
                .accessibilityIdentifier("sample-tasks")
            }
        }
        .sheet(isPresented: $adding) {
            NewTaskSheet(hub: hub, place: .anywhere) { task in
                if let selection { selection.wrappedValue = .thread(task.id) } else { made = task.id }
            }
            .buzzTheme(palette)
        }
        .navigationDestination(item: $made) { ThreadView(hub: hub, id: $0) }
        .task(id: includeDone) {
            if includeDone { await loadArchive() }
        }
        .refreshable {
            await hub.refresh()
            if includeDone { await loadArchive() }
        }
    }

    private func loadArchive() async {
        loading = true
        defer { loading = false }
        problem = nil
        do { archive = try await hub.allTasks() } catch {
            if !Task.isCancelled { problem = error.localizedDescription }
        }
    }
}
