import BuzzKit
import SwiftUI

/// A sheet with fields and one button that sends them. It stays, with its
/// words, until the hub has them.
private struct SendingSheet<Fields: View>: View {
    let title: String
    let verb: String
    let canSend: Bool
    let isSending: Bool
    let problem: String?
    /// Words that a swipe would lose.
    let isDirty: Bool
    let send: () -> Void
    @ViewBuilder let fields: () -> Fields
    @Environment(\.dismiss) private var dismiss
    @Environment(\.buzz) private var palette

    var body: some View {
        NavigationStack {
            Form {
                if let problem { Notice(message: problem).accessibilityIdentifier("task-problem") }
                fields()
            }
            .disabled(isSending)
            .buzzTitle(title)
            .buzzPage(palette)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }.disabled(isSending)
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
        .interactiveDismissDisabled(isSending || isDirty)
    }
}

/// A new task. What is written stays on the device until the hub has the task.
struct NewTaskSheet: View {
    let hub: Hub
    let place: NewTaskPlace
    let made: (BuzzTask) -> Void
    @State private var draft: NewTask
    @State private var problem: String?
    @State private var isSending = false
    @FocusState private var writesTitle: Bool
    @Environment(\.dismiss) private var dismiss

    init(hub: Hub, place: NewTaskPlace, made: @escaping (BuzzTask) -> Void) {
        self.hub = hub
        self.place = place
        self.made = made
        let fresh: NewTask = switch place {
        case .anywhere: NewTask()
        case .team(let id): NewTask(target: .team(id), team: id)
        case .agent(let name):
            // A queen's task goes to the team, which the queen parcels out.
            NewTask(target: hub.snapshot?.teams.first { $0.queen == name }.map { .team($0.id) } ?? .agent(name))
        }
        _draft = State(initialValue: hub.taskActions.draft(for: place) ?? fresh)
    }

    var body: some View {
        SendingSheet(title: "New task", verb: "Create", canSend: draft.canSend, isSending: isSending, problem: problem, isDirty: false, send: send) {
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
            Section { TargetPicker(hub: hub, target: $draft.target) }
        }
        .onAppear { writesTitle = draft.title.isEmpty }
        .onChange(of: draft) { _, next in
            guard !isSending else { return }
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

/// The title and the text of a task.
struct TaskEditor: View {
    let hub: Hub
    @State private var original: BuzzTask
    @State private var title: String
    @State private var details: String
    @State private var problem: String?
    @State private var newer: BuzzTask?
    @State private var isSending = false
    @Environment(\.dismiss) private var dismiss

    init(hub: Hub, original: BuzzTask) {
        self.hub = hub
        _original = State(initialValue: original)
        _title = State(initialValue: original.title)
        _details = State(initialValue: original.details ?? "")
    }

    private var isDirty: Bool { title != original.title || details != original.details ?? "" }

    var body: some View {
        SendingSheet(
            title: "Edit #\(String(original.id))", verb: "Save", canSend: isDirty && newer == nil && title.contains { !$0.isWhitespace },
            isSending: isSending, problem: problem, isDirty: isDirty, send: send
        ) {
            if let newer {
                Section("The task as it is now") {
                    Text(newer.title).bold()
                    if let text = newer.details { Text(text) }
                    Button("Keep my words and save over it") { take(newer, mine: true) }
                    Button("Use these words", role: .destructive) { take(newer, mine: false) }
                }
                .textSelection(.enabled)
            }
            Section("Title") { TextField("Title", text: $title, axis: .vertical).accessibilityIdentifier("edit-task-title") }
            Section("Text") { TextField("Text", text: $details, axis: .vertical).lineLimit(6...).accessibilityIdentifier("edit-task-details") }
        }
    }

    private func take(_ task: BuzzTask, mine: Bool) {
        original = task
        newer = nil
        problem = nil
        if mine { send() } else { (title, details) = (task.title, task.details ?? "") }
    }

    private func send() {
        isSending = true
        problem = nil
        Task {
            defer { isSending = false }
            do {
                _ = try await hub.taskActions.edit(original, title: title, details: details)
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
    @State private var note = ""
    @State private var problem: String?
    @State private var isSending = false
    @FocusState private var writes: Bool
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let isBlank = note.allSatisfy(\.isWhitespace)
        SendingSheet(title: "Complete #\(String(task.id))", verb: "Complete", canSend: !isBlank, isSending: isSending, problem: problem, isDirty: !isBlank, send: send) {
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
