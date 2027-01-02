import BuzzKit
import SwiftUI
import UIKit

/// A task with its thread: beside the page (wide) or in a sheet (narrow).
struct TaskPanel: View {
    let hub: Hub
    let id: Int
    @State private var desk: TaskDesk
    /// The task by itself: the lists leave old ones out, or their texts.
    @State private var whole: BuzzTask?
    @State private var problem: HubError?
    @Environment(Navigator.self) private var navigator
    @Environment(\.buzz) private var palette

    init(hub: Hub, id: Int) {
        self.hub = hub
        self.id = id
        _desk = State(initialValue: TaskDesk(hub))
    }

    private var listed: BuzzTask? { hub.taskList.tasks.first { $0.id == id } }

    private var task: BuzzTask? {
        guard var task = listed else { return whole }
        if task.needsText, let whole, whole.updated == task.updated { (task.details, task.note, task.needsText) = (whole.details, whole.note, false) }
        return task
    }

    var body: some View {
        let task = task, thread = hub.thread(of: id)
        NavigationStack {
            Transcript(newest: thread.comments.last?.id, fromTop: true, mine: thread.outgoing.last?.id) {
                if let problem, task?.needsText != false {
                    if case .refused(404, _) = problem {
                        Text("There is no task #\(String(id)).").foregroundStyle(palette.textDim)
                    } else {
                        Notice(message: problem.localizedDescription) { Task { await load() } }
                    }
                }
                if let task {
                    TaskHead(hub: hub, task: task, desk: desk, thread: thread)
                    Divider()
                    comments(thread)
                } else if problem == nil {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if let task {
                    CommentField(hub: hub, task: task, thread: thread)
                        .padding(.horizontal).padding(.vertical, 6)
                        .background(palette.bg2)
                }
            }
            .buzzTitle("Task #\(String(id))")
            .buzzPage(palette)
            .toolbar {
                if let task {
                    ToolbarItem(placement: .topBarTrailing) {
                        Menu("Actions", systemImage: "ellipsis.circle") { TaskMenuItems(desk: desk, task: task) }
                            .accessibilityIdentifier("task-menu")
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Close", systemImage: "xmark") { navigator.task = nil }.accessibilityIdentifier("close-task")
                }
            }
        }
        .taskDesk(desk)
        .onAppear { desk.trashed = { [navigator] in navigator.task = nil } }
        .task(id: listed.map { [$0.updated.timeIntervalSince1970, $0.needsText ? 1 : 0] } ?? []) {
            if listed?.needsText != false { await load() }
        }
        .task { await thread.open() }
        .onDisappear { thread.close() }
    }

    private func load() async {
        problem = nil
        do { whole = try await hub.task(id) } catch {
            guard !Task.isCancelled else { return }
            problem = error
            // Somebody deleted it.
            if case .refused(404, _) = error { whole = nil }
        }
    }

    @ViewBuilder private func comments(_ thread: TaskThread) -> some View {
        if let problem = thread.problem {
            Notice(message: problem.localizedDescription) { Task { await thread.reload() } }
        }
        if thread.isLoading, !thread.isLoaded {
            ProgressView().frame(maxWidth: .infinity)
        } else if thread.earlier > 0 {
            Button("\(thread.earlier) earlier comments") { Task { await thread.loadEarlier() } }
                .disabled(thread.isLoading)
                .frame(maxWidth: .infinity, minHeight: 44)
        } else if thread.isLoaded, thread.comments.isEmpty, thread.outgoing.isEmpty {
            Text("No comments yet").foregroundStyle(palette.textDim)
        }
        ForEach(thread.comments) { CommentRow(hub: hub, thread: thread, comment: $0) }
        ForEach(thread.outgoing) { PendingRow(hub: hub, item: $0) }
        if let notice = thread.notice { Text(notice).font(.callout).foregroundStyle(palette.textDim) }
    }
}

/// What the task is, above its thread.
private struct TaskHead: View {
    let hub: Hub
    let task: BuzzTask
    let desk: TaskDesk
    let thread: TaskThread
    @Environment(Navigator.self) private var navigator
    @Environment(\.buzz) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(task.title).font(.headline).textSelection(.enabled).accessibilityIdentifier("task-panel-\(task.id)")
            VStack(alignment: .leading, spacing: 2) {
                Text([task.status.label, holder].compactMap(\.self).joined(separator: " · "))
                    .font(.subheadline).accessibilityIdentifier("task-state")
                Text("Changed \(task.updated, format: .dateTime.day().month().hour().minute())").font(.caption)
                if let folder = task.worktree { Text(folder).font(.caption).textSelection(.enabled) }
            }
            .foregroundStyle(palette.textDim)
            if !task.dependsOn.isEmpty {
                ViewThatFits(in: .horizontal) {
                    HStack { needs }
                    VStack(alignment: .leading) { needs }
                }
                .font(.footnote)
            }
            if hub.taskActions.busy.contains(task.id) { ProgressView() }
            ViewThatFits(in: .horizontal) {
                HStack { buttons }
                VStack(alignment: .leading) { buttons }
            }
            .buttonStyle(.bordered)
            .disabled(hub.taskActions.busy.contains(task.id))
            PingButton(hub: hub, task: task, thread: thread, desk: desk)
            if let note = task.note, !note.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text(task.status == .done ? "Result" : "Note").font(.caption.bold()).foregroundStyle(palette.textDim)
                    MessageText(note).textSelection(.enabled)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(palette.panel, in: RoundedRectangle(cornerRadius: 10))
            }
            if task.needsText { ProgressView() } else if let text = task.details, !text.isEmpty { MessageText(text).textSelection(.enabled) }
            if !task.attachments.isEmpty { HubFiles(hub: hub, names: task.attachments) }
        }
    }

    private var holder: String? {
        let team = hub.team(task.teamID)?.name
        guard let name = task.assignee else { return team ?? "nobody has it" }
        return team.map { "\(name), \($0)" } ?? name
    }

    @ViewBuilder private var needs: some View {
        Text("Needs first:").foregroundStyle(palette.textDim)
        ForEach(task.dependsOn, id: \.self) { id in Button("#\(String(id))") { navigator.task = id }.frame(minHeight: 44) }
    }

    @ViewBuilder private var buttons: some View {
        switch task.status {
        case .done: Button("Reopen") { desk.run { _ = try await $0.reopen(task) } }
        default:
            if task.status == .open, task.target != .nobody { Button("Start work") { desk.run { _ = try await $0.start(task) } } }
            Button("Complete…") { desk.complete(task) }.accessibilityIdentifier("complete-task")
            AssignMenu(desk: desk, task: task).accessibilityIdentifier("assign-task")
        }
    }
}

/// Asks the task's holder for an update. The hub takes one in ten minutes.
private struct PingButton: View {
    let hub: Hub
    let task: BuzzTask
    let thread: TaskThread
    let desk: TaskDesk
    @Environment(\.buzz) private var palette

    var body: some View {
        TimelineView(.everyMinute) { tick in
            let hours = task.quietHours(at: max(tick.date, .now))
            let state = hub.taskActions.pingState(of: task, in: hub.snapshot, thread: thread)
            if state != .never {
                VStack(alignment: .leading, spacing: 4) {
                    if let hours { Text("No update for \(hours) h").font(.caption).foregroundStyle(palette.alert) }
                    switch state {
                    case .ready(let name):
                        Button("Ask \(name) for an update") {
                            desk.run { [desk] actions in if let words = try await actions.ping(task) { desk.words = words } }
                        }
                        .buttonStyle(.bordered)
                        .disabled(hub.taskActions.busy.contains(task.id))
                        .accessibilityIdentifier("ping-task")
                    case .asked(let date):
                        Text("You asked for an update at \(date, format: .dateTime.hour().minute())").font(.caption).foregroundStyle(palette.textDim)
                            .accessibilityIdentifier("task-asked")
                    case .offline(let name): Text("\(name) is not running").font(.caption).foregroundStyle(palette.textDim)
                    case .nobody, .never: EmptyView()
                    }
                }
            }
        }
    }
}

private struct CommentRow: View {
    let hub: Hub
    let thread: TaskThread
    let comment: BuzzKit.Comment
    @State private var notHere = false
    @Environment(\.showRow) private var showRow
    @Environment(\.buzz) private var palette

    var body: some View {
        let mine = comment.isFromOwner
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(mine ? "You" : comment.author).font(.subheadline.bold())
                TimeLabel(date: comment.date)
            }
            if let id = comment.replyTo {
                QuoteLine(reply: thread.comment(id)?.asQuote ?? .init(id: id, sender: "an earlier comment", text: "")) { open(id) }
            }
            if notHere { Text("That comment is no longer on this thread.").font(.caption).foregroundStyle(palette.alert) }
            if comment.isPing { Text("Asked for an update").italic() } else { MessageText(comment.text) }
            if !comment.attachments.isEmpty { HubFiles(hub: hub, names: comment.attachments) }
            if mine, !comment.readers.isEmpty {
                Text("To " + comment.readers.joined(separator: ", ")).font(.caption).foregroundStyle(palette.textDim)
            }
        }
        .padding(.horizontal, 11).padding(.vertical, 8)
        .background(mine ? palette.accent.opacity(0.14) : palette.panel, in: RoundedRectangle(cornerRadius: 10))
        .overlay { if !mine { RoundedRectangle(cornerRadius: 10).strokeBorder(palette.line) } }
        .answering(
            { answer($0) }, copy: comment.text, openReply: comment.replyTo.map { id in { open(id) } }
        ) {
            Button("Copy link", systemImage: "link") { UIPasteboard.general.url = hub.address.page(ofTask: thread.task, comment: comment.id) }
        }
        .padding(mine ? .leading : .trailing, 26)
        .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("comment-\(comment.id)")
        .lit(comment.id)
    }

    /// The comment that this one answers, also from further up.
    private func open(_ id: Int) {
        notHere = false
        Task {
            switch await thread.find(id) {
            case true?: showRow(id)
            case false?: notHere = true
            case nil: break
            }
        }
    }

    private func answer(_ quoting: Bool) {
        let place = Destination.task(thread.task)
        if quoting { hub.quote(comment.asQuote, fullText: comment.text, in: place) } else { hub.reply(to: comment.asQuote, in: place) }
    }
}

/// A comment, and who gets it.
private struct CommentField: View {
    let hub: Hub
    let task: BuzzTask
    let thread: TaskThread

    var body: some View {
        let place = Destination.task(task.id), draft = hub.drafts[place]
        let choices = thread.choices(for: task, team: hub.team(task.teamID)?.name, replyingTo: draft.replyTo?.sender)
        let chosen = choices.first { $0.kind == draft.readers } ?? choices[0]
        VStack(alignment: .leading, spacing: 4) {
            Menu {
                Picker("Who gets it", selection: Binding(get: { chosen.kind }, set: { hub.drafts[place].readers = $0 })) {
                    ForEach(choices) { Text($0.label).tag($0.kind) }
                }
            } label: {
                Label("To \(chosen.label)", systemImage: "chevron.up.chevron.down").font(.caption).lineLimit(1)
            }
            .disabled(choices.count < 2)
            .frame(minHeight: 32)
            .accessibilityIdentifier("comment-readers")
            SendField(hub: hub, destination: place, prompt: "Add a comment") { () throws(Hub.SendProblem) in
                try hub.comment(on: task.id, to: chosen)
            }
        }
        // The usual reader of a reply is the one who wrote that comment.
        .onChange(of: draft.replyTo?.id) { hub.drafts[place].readers = nil }
    }
}
