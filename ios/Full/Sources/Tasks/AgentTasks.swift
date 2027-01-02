import BuzzKit
import SwiftUI

/// The tasks of one agent, for the sheet with its details.
struct AgentTasks: View {
    let hub: Hub
    let name: String
    /// The task in this sheet, apart from the window's own.
    @State private var navigator = Navigator()
    @State private var isAdding = false
    @Environment(\.buzz) private var palette

    var body: some View {
        // The state has the unfinished ones and those of the last day.
        let tasks = (hub.snapshot?.tasks ?? []).filter { $0.assignee == name }.sorted { $0.id > $1.id }
        Section("Tasks") {
            ForEach(tasks) { task in
                Button { navigator.task = task.id } label: { TaskRow(task: task).contentShape(.rect) }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("agent-task-\(task.id)")
            }
            // A sheet on the section would be one on each row.
            Button("New task…", systemImage: "plus") { isAdding = true }
                .sheet(isPresented: Binding(get: { navigator.task != nil }, set: { if !$0 { navigator.task = nil } })) {
                    if let task = navigator.task { TaskPanel(hub: hub, id: task).id(task).environment(navigator).buzzTheme(palette) }
                }
                .sheet(isPresented: $isAdding) { NewTaskSheet(hub: hub, place: .agent(name)) { _ in }.buzzTheme(palette) }
        }
        .listRowBackground(palette.panel)
    }
}
