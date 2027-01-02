import BuzzKit
import SwiftUI

/// A sheet with fields and one button that sends them. `TaskActions` keeps the
/// words until the hub has them, also when the sheet goes away: an iPad window
/// that gets narrow closes it.
private struct SendingSheet<Fields: View>: View {
    let title: String
    let verb: String
    let canSend: Bool
    let isSending: Bool
    let problem: String?
    let send: () -> Void
    @ViewBuilder let fields: () -> Fields
    @Environment(\.dismiss) private var dismiss
    @Environment(\.buzz) private var palette

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    if let problem { Notice(message: problem).accessibilityIdentifier("task-problem") }
                    fields()
                }
                .listRowBackground(palette.panel)
            }
            .disabled(isSending)
            .buzzTitle(title)
            .buzzPage(palette)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }.disabled(isSending)
                }
                ToolbarItem(placement: .confirmationAction) {
                    if isSending {
                        ProgressView()
                    } else {
                        Button(verb, action: send)
                            .keyboardShortcut(.return, modifiers: .command)
                            .disabled(!canSend)
                            .accessibilityIdentifier("send-task")
                    }
                }
            }
        }
        .interactiveDismissDisabled(isSending)
    }
}

/// A new task. What is written stays on the device until the hub has the task.
struct NewTaskSheet: View {
    let hub: Hub
    let place: NewTaskPlace
    let made: (BuzzTask) -> Void
    private let fresh: NewTask
    @State private var draft: NewTask
    @State private var problem: String?
    @State private var isSending = false
    /// This draft is on its way from elsewhere: from another window, or from
    /// this sheet before it was closed by a change of the layout.
    @State private var waits: Bool
    /// What the other window sent, when it is not what stands here.
    @State private var isOther = false
    @FocusState private var writesTitle: Bool
    @Environment(\.dismiss) private var dismiss

    init(hub: Hub, place: NewTaskPlace, made: @escaping (BuzzTask) -> Void) {
        self.hub = hub
        self.place = place
        self.made = made
        self.fresh = Self.fresh(hub, place)
        _waits = State(initialValue: hub.taskActions.creating == place)
        _draft = State(initialValue: hub.taskActions.draft(for: place) ?? fresh)
    }

    private static func fresh(_ hub: Hub, _ place: NewTaskPlace) -> NewTask {
        switch place {
        case .anywhere: NewTask()
        case .team(let id): NewTask(target: .team(id), team: id)
        case .agent(let name):
            // A queen's task goes to the team, which the queen parcels out.
            NewTask(target: hub.snapshot?.teams.first { $0.queen == name }.map { .team($0.id) } ?? .agent(name))
        }
    }

    var body: some View {
        SendingSheet(title: "New task", verb: "Create", canSend: draft.canSend && hub.drafts.adding[.newTask(place)] == nil, isSending: isSending || waits, problem: problem, send: send) {
            if draft.attempt != nil, problem == nil {
                Notice(message: "This task was sent once, and no answer came. “Create” first looks if it is there.")
            }
            Section {
                TextField("What needs doing?", text: $draft.title, axis: .vertical)
                    .focused($writesTitle)
                    .accessibilityIdentifier("new-task-title")
                TextField("Details", text: $draft.details, axis: .vertical)
                    .lineLimit(4...)
                    .accessibilityIdentifier("new-task-details")
            }
            Section {
                // Without a style of its own a button takes the taps of its whole row.
                WithFiles(hub: hub, destination: .newTask(place)) { AddFiles() }.buttonStyle(.borderless)
            }
            Section { TargetPicker(hub: hub, target: $draft.target) }
        }
        .onAppear { writesTitle = draft.title.isEmpty }
        .onChange(of: hub.taskActions.creating == place) { _, isCreating in
            if isCreating {
                waits = !isSending
                isOther = waits && hub.taskActions.draft(for: place).map { !draft.isEmpty && !$0.says(draft) } == true
            } else if waits {
                // Made: nothing is left to do here. Else the owner tries again.
                waits = false
                if isOther {
                    isOther = false
                    // These words are still to be sent, and the saved draft was the other one.
                    do { try hub.taskActions.keep(draft, for: place) } catch { problem = error.localizedDescription }
                    draft = hub.taskActions.draft(for: place) ?? draft
                } else if let kept = hub.taskActions.draft(for: place) { draft = kept } else { dismiss() }
            }
        }
        .onChange(of: draft) { _, next in
            guard !isSending, !waits else { return }
            do { try hub.taskActions.keep(next, for: place) } catch { problem = error.localizedDescription }
        }
    }

    private func send() {
        isSending = true
        problem = nil
        Task {
            defer { isSending = false }
            do {
                let task = try await hub.taskActions.create(draft, from: place)
                made(task)
                dismiss()
            } catch {
                problem = error.localizedDescription
                // The draft now knows how the attempt went.
                if let kept = hub.taskActions.draft(for: place) { draft = kept }
            }
        }
    }
}

/// The attach button with words beside it: a form has room for them.
private struct AddFiles: View {
    @Environment(\.attachPlace) private var place
    @Environment(\.buzz) private var palette

    var body: some View {
        HStack {
            if let place { AttachButton(place: place) }
            Text("Photos and files").foregroundStyle(palette.textDim).accessibilityHidden(true)
        }
    }
}

/// The title and the text of a task.
struct TaskEditor: View {
    let hub: Hub
    let id: Int
    @State private var edit: TaskWords.Edit
    @State private var problem: String?
    @State private var newer: BuzzTask?
    @State private var isSending = false
    @Environment(\.dismiss) private var dismiss

    init(hub: Hub, task: BuzzTask) {
        self.hub = hub
        id = task.id
        _edit = State(initialValue: hub.taskActions.words(for: task.id).edit ?? .init(task))
    }

    var body: some View {
        SendingSheet(
            title: "Edit #\(String(id))", verb: "Save", canSend: edit.isChanged && newer == nil && edit.title.contains { !$0.isWhitespace },
            isSending: isSending, problem: problem, send: send
        ) {
            if let newer {
                Section("The task as it is now") {
                    Text(newer.title).bold()
                    if let text = newer.details { Text(text) }
                    Button("Keep my words and save over it") {
                        edit.original = newer
                        send()
                    }
                    Button("Use these words", role: .destructive) { start(newer) }
                }
                .textSelection(.enabled)
            }
            Section("Title") { TextField("Title", text: $edit.title, axis: .vertical).accessibilityIdentifier("edit-task-title") }
            Section("Text") { TextField("Text", text: $edit.details, axis: .vertical).lineLimit(6...).accessibilityIdentifier("edit-task-details") }
            if edit.isChanged, newer == nil { Button("Discard my changes", role: .destructive) { start(edit.original) } }
        }
        .onChange(of: edit) { _, next in
            guard !isSending else { return }
            var words = hub.taskActions.words(for: id)
            words.edit = next
            do { try hub.taskActions.keep(words, for: id) } catch { problem = error.localizedDescription }
        }
    }

    private func start(_ task: BuzzTask) {
        edit = .init(task)
        newer = nil
        problem = nil
    }

    private func send() {
        isSending = true
        newer = nil
        problem = nil
        Task {
            defer { isSending = false }
            do {
                _ = try await hub.taskActions.edit(edit.original, title: edit.title, details: edit.details)
                dismiss()
            } catch {
                if case TaskActions.Problem.changed(let now) = error { newer = now }
                problem = error.localizedDescription
            }
        }
    }
}

/// Completing a task takes a note.
struct NoteSheet: View {
    let hub: Hub
    let task: BuzzTask
    @State private var note: String
    @State private var problem: String?
    @State private var isSending = false
    @FocusState private var writes: Bool
    @Environment(\.dismiss) private var dismiss

    init(hub: Hub, task: BuzzTask) {
        self.hub = hub
        self.task = task
        _note = State(initialValue: hub.taskActions.words(for: task.id).note ?? "")
    }

    var body: some View {
        SendingSheet(
            title: "Complete #\(String(task.id))", verb: "Complete", canSend: note.contains { !$0.isWhitespace },
            isSending: isSending, problem: problem, send: send
        ) {
            Section {
                TextField("How to check the result, and where to look", text: $note, axis: .vertical)
                    .lineLimit(4...)
                    .focused($writes)
                    .accessibilityIdentifier("task-note")
            } header: {
                Text(task.title)
            }
        }
        .onAppear { writes = true }
        .onChange(of: note) { _, next in
            var words = hub.taskActions.words(for: task.id)
            words.note = next
            do { try hub.taskActions.keep(words, for: task.id) } catch { problem = error.localizedDescription }
        }
    }

    private func send() {
        isSending = true
        problem = nil
        Task {
            defer { isSending = false }
            do {
                _ = try await hub.taskActions.complete(task, note: note)
                dismiss()
            } catch { problem = error.localizedDescription }
        }
    }
}
