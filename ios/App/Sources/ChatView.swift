import BuzzKit
import SwiftUI

struct ChatView: View {
    let hub: Hub
    @Environment(\.buzz) private var palette
    let agent: String
    @State private var older: Int?

    var body: some View {
        let chat = hub.chat(with: agent)
        let messages = chat.messages
        let canReply = hub.agent(agent) != nil
        Transcript(newest: chat.messages.last?.id, alignBottom: true) {
            if chat.isLoading {
                ProgressView()
            } else if chat.hasOlder {
                Button("Earlier messages") {
                    Task { await chat.loadOlder() }
                }
                .frame(maxWidth: .infinity)
            }
            if let error = chat.problem {
                Notice(message: error.localizedDescription)
            } else if !chat.isLoading && chat.messages.isEmpty && chat.outgoing.isEmpty {
                Text("No messages yet").foregroundStyle(palette.textDim)
            }
            ForEach(messages.enumerated(), id: \.element.id) { index, message in
                let showTime = message.beginsGroup(after: index == 0 ? nil : messages[index - 1])
                if message.id == chat.messages.last?.id {
                    MessageRow(hub: hub, message: message, showTime: showTime, answerIn: canReply ? agent : nil) { older = $0 }
                        .onScrollVisibilityChange(threshold: 0.1) { visible in
                            if visible { hub.markRead(agent) }
                        }
                } else {
                    MessageRow(hub: hub, message: message, showTime: showTime, answerIn: canReply ? agent : nil) { older = $0 }
                }
            }
            ForEach(chat.outgoing) { item in
                PendingRow(hub: hub, item: item)
            }
        }
        .opensTasks(hub)
        .navigationDestination(item: $older) { target in
            PassageFrame(hub: hub, agent: agent, target: target) { MessageRow(hub: hub, message: $0, showTime: true) }.chatAudio(hub)
        }
        .task { await chat.open() }
        .task(id: messages.count) { await MessageText.prepare(messages.reversed().map(\.text)) }
        .onDisappear { chat.close() }
        .chatAudio(hub)
        .navigationTitle(agent)
        .buzzPage(palette)
        .toolbar {
            ToolbarItem(placement: .principal) {
                VStack(spacing: 0) {
                    Text(agent).font(.teamTitle).lineLimit(1)
                        .accessibilityIdentifier("chat-title-\(agent)")
                    if let record = hub.agent(agent) {
                        Text(record.model ?? record.harness).font(.system(.caption2, design: .monospaced))
                            .foregroundStyle(palette.textDim)
                    }
                }.lineLimit(1)
            }
            if canReply {
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink(value: Route.screen(agent)) {
                        Label("Live screen", systemImage: "terminal")
                    }
                    .accessibilityIdentifier("sample-chat")
                }
            }
        }
        .safeAreaInset(edge: .bottom) {
            if canReply {
                SendField(hub: hub, destination: .agent(agent), prompt: "Message \(agent)")
                    .padding(.horizontal)
                    .padding(.vertical, 6)
                    .background(palette.bg2)
            } else {
                Text("Read only").foregroundStyle(palette.textDim)
            }
        }
    }
}

struct ThreadView: View {
    let hub: Hub
    @Environment(\.buzz) private var palette
    let id: Int
    @State private var detail: BuzzTask?
    @State private var loadError: String?
    @State private var desk: TaskDesk
    @State private var isTrashed = false
    @State private var notHere = false
    @Environment(\.dismiss) private var dismiss

    init(hub: Hub, id: Int) {
        self.hub = hub
        self.id = id
        _desk = State(initialValue: TaskDesk(hub))
    }

    /// A comment further up: the earlier ones come first, as on the web page.
    private func openComment(_ reply: Int, in thread: TaskThread, _ showRow: ShowRow) {
        notHere = false
        Task {
            switch await thread.find(reply) {
            case true?: showRow(reply)
            case false?: notHere = true
            case nil: break
            }
        }
    }

    private var current: BuzzTask? {
        hub.snapshot?.tasks.first { $0.id == id }
    }

    /// The state leaves old tasks out, and the texts of some.
    private var whole: BuzzTask? {
        guard var task = current else { return detail }
        if task.needsText, let detail, detail.updated == task.updated { (task.details, task.note, task.needsText) = (detail.details, detail.note, false) }
        return task
    }

    var body: some View {
        let thread = hub.thread(of: id), task = isTrashed ? nil : whole
        Transcript(newest: thread.comments.last?.id) {
            if let loadError { Notice(message: loadError) }
            if isTrashed { Text("You deleted this task.").foregroundStyle(palette.textDim) }
            if let task {
                VStack(alignment: .leading, spacing: 12) {
                    Text(task.title).font(.headline).accessibilityIdentifier("sample-thread")
                    Text(task.status.label).font(.subheadline.bold()).foregroundStyle(palette.textDim)
                        .accessibilityIdentifier("task-state")
                    if let text = task.details { MessageText(text).textSelection(.enabled) }
                    if let note = task.note { MessageText(note).textSelection(.enabled) }
                    if !task.attachments.isEmpty { HubFiles(hub: hub, names: task.attachments) }
                }
                Divider()
            }
            if let problem = thread.problem {
                Notice(message: problem.localizedDescription) { Task { await thread.reload() } }
            }
            if let notice = thread.notice { Text(notice).font(.callout) }
            if notHere {
                Notice(message: "That comment is no longer on this thread.")
            }
            // Not at each reload: it would move the rows below it.
            if thread.isLoading, !thread.isLoaded {
                ProgressView()
            } else if thread.earlier > 0 {
                Button("Earlier comments") {
                    Task { await thread.loadEarlier() }
                }
                .disabled(thread.isLoading)
            }
            ForEach(thread.comments) { comment in
                InTranscript { showRow in Bubble(
                    by: comment.isFromOwner ? "You" : comment.author, date: comment.date,
                    text: comment.text, mine: comment.isFromOwner,
                    reply: comment.replyTo.flatMap { thread.comment($0)?.asQuote },
                    hub: hub, files: comment.attachments,
                    answer: { quoting in
                        if quoting { hub.quote(comment.asQuote, fullText: comment.text, in: .task(id)) }
                        else { hub.reply(to: comment.asQuote, in: .task(id)) }
                    },
                    openReply: comment.replyTo.map { reply in { openComment(reply, in: thread, showRow) } }
                ) }
                .accessibilityIdentifier("comment-\(comment.id)")
                .lit(comment.id)
            }
            ForEach(thread.outgoing) { item in
                PendingRow(hub: hub, item: item)
            }
        }
        .opensTasks(hub)
        .task { await thread.open() }
        .task(id: thread.comments.count) { await MessageText.prepare(thread.comments.reversed().map(\.text)) }
        .onDisappear { thread.close() }
        .taskDesk(desk)
        .onAppear {
            desk.trashed = {
                isTrashed = true
                dismiss() // not beside a list
            }
        }
        // Also after a change of a task that the state leaves out.
        .task(id: [current?.updated.timeIntervalSince1970 ?? 0, hub.taskActions.busy.contains(id) ? 1 : 0]) {
            guard current == nil || current?.needsText == true, !isTrashed, !hub.taskActions.busy.contains(id) else { return }
            loadError = nil
            do { detail = try await hub.task(id) } catch {
                if !Task.isCancelled { loadError = error.localizedDescription }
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
        }
        .safeAreaInset(edge: .bottom) {
            if !isTrashed {
                CommentField(hub: hub, id: id, task: task)
                    .padding(.horizontal)
                    .padding(.vertical, 6)
                    .background(palette.bg2)
            }
        }
    }
}

extension View {
    /// A "#12" in the texts of this page opens the task on top of it.
    func opensTasks(_ hub: Hub) -> some View { modifier(OpensTasks(hub: hub)) }
}

private struct OpensTasks: ViewModifier {
    let hub: Hub
    @State private var task: Int?

    func body(content: Content) -> some View {
        content
            .environment(\.openTask, TaskOpener(newest: hub.newestTask) { task = $0 })
            .navigationDestination(item: $task) { ThreadView(hub: hub, id: $0) }
    }
}

extension View {
    /// Keep Stop within reach even when the message scrolls away.
    func chatAudio(_ hub: Hub) -> some View {
        self.task { await hub.dictation.look() }
            .toolbar {
                if hub.reader.reading != nil {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Stop reading", systemImage: "stop.fill") { hub.reader.stop() }
                            .accessibilityIdentifier("stop-reading")
                    }
                }
            }
            .onDisappear {
                if hub.reader.reading != nil { hub.reader.stop() }
            }
    }
}
