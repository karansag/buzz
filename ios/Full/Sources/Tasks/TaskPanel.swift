import BuzzKit
import SwiftUI

/// A task beside the page (wide) or in a sheet (narrow). Part A adds its
/// thread and its actions.
struct TaskPanel: View {
    let hub: Hub
    let id: Int
    @Environment(Navigator.self) private var navigator
    @Environment(\.buzz) private var palette

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let task = hub.snapshot?.tasks.first(where: { $0.id == id }) {
                        Text(task.title).font(.headline).accessibilityIdentifier("task-panel-\(id)")
                        Text([task.status.label, task.assignee].compactMap(\.self).joined(separator: " · "))
                            .font(.subheadline).foregroundStyle(palette.textDim)
                        if let text = task.details { MessageText(text).textSelection(.enabled) }
                    } else {
                        Text("This task is not in the hub's current list.").foregroundStyle(palette.textDim)
                    }
                }
                .padding()
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buzzTitle("Task #\(String(id))")
            .buzzPage(palette)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Close", systemImage: "xmark") { navigator.task = nil }.accessibilityIdentifier("close-task")
                }
            }
        }
    }
}
