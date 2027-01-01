import BuzzKit
import SwiftUI

/// What the owner began to do with a task, and how it went. The list and the
/// task's own page each have one: the sheets, questions and errors of every
/// button come up in the same way.
@MainActor @Observable final class TaskDesk {
    let hub: Hub
    var editing: BuzzTask?
    var completing: BuzzTask?
    var trashing: BuzzTask?
    /// A problem, or something to know about what was done.
    var words: String?
    /// The owner deleted a task: its page closes.
    @ObservationIgnored var trashed: () -> Void = {}

    init(_ hub: Hub) { self.hub = hub }

    func run(_ work: @escaping @MainActor (TaskActions) async throws -> Void) {
        words = nil
        Task {
            do { try await work(hub.taskActions) } catch { words = error.localizedDescription }
        }
    }

    func complete(_ task: BuzzTask) {
        // The hub wants a note. A task that has one can be completed at once.
        if task.note == nil { completing = task } else { run { _ = try await $0.complete(task) } }
    }
}

extension View {
    func taskDesk(_ desk: TaskDesk) -> some View { modifier(DeskParts(desk: desk)) }
}

private struct DeskParts: ViewModifier {
    @Bindable var desk: TaskDesk
    @Environment(\.buzz) private var palette

    func body(content: Content) -> some View {
        content
            .sheet(item: $desk.editing) { TaskEditor(hub: desk.hub, original: $0).buzzTheme(palette) }
            .sheet(item: $desk.completing) { NoteSheet(hub: desk.hub, task: $0).buzzTheme(palette) }
            .alert("Tasks", isPresented: Binding(get: { desk.words != nil }, set: { if !$0 { desk.words = nil } })) {
                Button("OK") {}
            } message: {
                Text(desk.words ?? "")
            }
            .alert(
                "Delete task for ever?", isPresented: Binding(get: { desk.trashing != nil }, set: { if !$0 { desk.trashing = nil } }),
                presenting: desk.trashing
            ) { task in
                Button("Delete #\(String(task.id))", role: .destructive) { desk.run { [desk] actions in
                    try await actions.trash(task)
                    desk.trashed()
                } }
                Button("Cancel", role: .cancel) {}
            } message: { task in
                Text("#\(String(task.id)): \(task.title)\nThis cannot be undone. Chats and working files are kept.")
            }
    }
}

/// The actions on one task, for a menu.
struct TaskMenuItems: View {
    let desk: TaskDesk
    let task: BuzzTask

    var body: some View {
        let busy = desk.hub.taskActions.busy.contains(task.id)
        Group {
            switch task.status {
            case .done:
                Button("Reopen", systemImage: "arrow.uturn.backward") { desk.run { _ = try await $0.reopen(task) } }
            default:
                if task.status == .open {
                    Button("Start work", systemImage: "play") { desk.run { _ = try await $0.start(task) } }
                        .disabled(task.target == .nobody)
                }
                Button("Complete…", systemImage: "checkmark") { desk.complete(task) }
                AssignMenu(desk: desk, task: task)
            }
            Button("Edit…", systemImage: "pencil") { desk.editing = task }.disabled(task.needsText)
            ShareLink(item: desk.hub.address.page(ofTask: task.id)) { Label("Share link", systemImage: "square.and.arrow.up") }
            Divider()
            Button("Delete…", systemImage: "trash", role: .destructive) { desk.trashing = task }
        }
        .disabled(busy)
    }
}

struct AssignMenu: View {
    let desk: TaskDesk
    let task: BuzzTask

    var body: some View {
        Menu("Assign to", systemImage: "person.crop.circle.badge.plus") {
            TargetPicker(
                hub: desk.hub,
                target: Binding(get: { task.target }, set: { next in if next != task.target { desk.run { _ = try await $0.assign(task, to: next) } } }))
        }
    }
}

/// Who a task is for: nobody, a team or an agent.
struct TargetPicker: View {
    let hub: Hub
    @Binding var target: TaskTarget

    var body: some View {
        let agents = hub.snapshot?.agents ?? [], teams = hub.snapshot?.teams ?? []
        let isKnown = switch target {
        case .nobody: true
        case .agent(let name): agents.contains { $0.id == name && $0.isRunning }
        case .team(let id): teams.contains { $0.id == id }
        }
        Picker("Assign to", selection: $target) {
            Text("Nobody").tag(TaskTarget.nobody)
            if !isKnown { Text(name(of: target)).tag(target) }
            Section("Teams") {
                ForEach(teams) { team in
                    Text(team.name + (team.queen.map { " · \($0)" } ?? "")).tag(TaskTarget.team(team.id))
                }
            }
            Section("Agents") {
                ForEach(agents.filter(\.isRunning).sorted { $0.id < $1.id }) { agent in
                    Text(agent.id + (hub.team(agent.teamID)?.queen == agent.id ? " · queen" : "")).tag(TaskTarget.agent(agent.id))
                }
            }
        }
    }

    private func name(of target: TaskTarget) -> String {
        switch target {
        case .nobody: "Nobody"
        case .agent(let name): hub.agent(name) == nil ? "\(name) (gone)" : "\(name) (stopped)"
        case .team(let id): "Team \(id) (gone)"
        }
    }
}
