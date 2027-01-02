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
        .navigationDestination(item: $older) { PassageView(hub: hub, agent: agent, target: $0) }
        .task { await chat.open() }
        .task(id: messages.count) { await MessageText.prepare(messages.reversed().map(\.text)) }
        .onDisappear { chat.close() }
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

    @State private var notHere = false

    /// A comment further up: the earlier ones come first, as on the web page.
    private func openComment(_ reply: Int, in thread: TaskThread, _ showRow: ShowRow) {
        notHere = false
        Task {
            while !thread.comments.contains(where: { $0.id == reply }) && thread.earlier > 0 && !thread.isLoading {
                let before = thread.comments.count
                await thread.loadEarlier()
                if thread.comments.count == before { break }
            }
            if thread.comments.contains(where: { $0.id == reply }) {
                showRow(reply)
            } else {
                // Only when the whole thread is here: not after a failed load.
                notHere = thread.earlier == 0 && thread.problem == nil && !thread.isLoading
            }
        }
    }

    private var current: BuzzTask? {
        hub.snapshot?.tasks.first { $0.id == id }
    }

    var body: some View {
        let thread = hub.thread(of: id)
        Transcript(newest: thread.comments.last?.id) {
            if let loadError { Notice(message: loadError) }
            if let task = current ?? detail {
                VStack(alignment: .leading, spacing: 12) {
                    Text(task.title).font(.headline).accessibilityIdentifier("sample-thread")
                    Text(task.status.label).font(.subheadline.bold()).foregroundStyle(palette.textDim)
                    if let text = task.details ?? detail?.details { MessageText(text).textSelection(.enabled) }
                    if let note = task.note ?? detail?.note { MessageText(note).textSelection(.enabled) }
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
            if thread.isLoading {
                ProgressView()
            } else if thread.earlier > 0 {
                Button("Earlier comments") {
                    Task { await thread.loadEarlier() }
                }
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
        .task(id: current?.updated) {
            guard current == nil || current?.needsText == true else { return }
            loadError = nil
            do { detail = try await hub.task(id) } catch {
                if !Task.isCancelled { loadError = error.localizedDescription }
            }
        }
        .buzzTitle("Task #\(String(id))")
        .buzzPage(palette)
        .safeAreaInset(edge: .bottom) {
            SendField(hub: hub, destination: .task(id), prompt: "Add a comment")
                .padding(.horizontal)
                .padding(.vertical, 6)
                .background(palette.bg2)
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
            .environment(\.openTask, TaskOpener(newest: hub.snapshot?.tasks.map(\.id).max() ?? 0) { task = $0 })
            .navigationDestination(item: $task) { ThreadView(hub: hub, id: $0) }
    }
}
