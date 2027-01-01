import BuzzKit
import SwiftUI

struct ChatView: View {
    let hub: Hub
    @Environment(\.buzz) private var palette
    let agent: String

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
                    MessageRow(hub: hub, message: message, showTime: showTime)
                        .onScrollVisibilityChange(threshold: 0.1) { visible in
                            if visible { hub.markRead(agent) }
                        }
                } else {
                    MessageRow(hub: hub, message: message, showTime: showTime)
                }
            }
            ForEach(chat.outgoing) { item in
                PendingRow(hub: hub, item: item)
            }
        }
        .opensTasks(hub)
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
            if thread.isLoading {
                ProgressView()
            } else if thread.earlier > 0 {
                Button("Earlier comments") {
                    Task { await thread.loadEarlier() }
                }
            }
            ForEach(thread.comments) { comment in
                Bubble(
                    by: comment.isFromOwner ? "You" : comment.author, date: comment.date,
                    text: comment.text, mine: comment.isFromOwner,
                    reply: comment.replyTo.flatMap { thread.comment($0)?.text },
                    attachmentCount: comment.attachments.count
                )
                .accessibilityIdentifier("comment-\(comment.id)")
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
