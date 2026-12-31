import BuzzKit
import SwiftUI

struct TasksView: View {
    let hub: Hub
    @State private var includeDone = false
    @State private var search = ""

    @State private var archive: [BuzzTask] = []
    @State private var loading = false
    @State private var problem: String?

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
            Toggle("Include finished tasks", isOn: $includeDone)
                .accessibilityIdentifier("sample-tasks")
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
                NavigationLink(value: Route.thread(task.id)) {
                    TaskRow(task: task)
                }
            }
        }
        .navigationTitle("Tasks")
        .searchable(text: $search, prompt: "Title, number or assignee")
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
