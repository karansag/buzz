import BuzzKit
import SwiftUI

extension Agent.Status {
    var label: String {
        switch self {
        case .working: "Working"
        case .idle: "Idle"
        case .needsAttention: "Needs attention"
        case .stopped: "Stopped"
        case .unknown: "Status unknown"
        }
    }
}

extension BuzzTask.Status {
    var label: String {
        switch self {
        case .pickedUp: "In progress"
        case .done: "Done"
        case .open: "Open"
        case .other: "Other"
        }
    }
}

extension Message.Status {
    var label: String? {
        switch self {
        case .delivered: nil
        case .held: "Waiting for the agent"
        case .pending: "Sending…"
        case .unknown: "Delivery unconfirmed"
        case .failed: "Not delivered"
        case .cancelled: "Cancelled"
        case .other: "Status unknown"
        }
    }
}

struct MessageRow: View {
    let hub: Hub
    let message: Message
    let showTime: Bool
    /// The chat's agent, when the owner can write to it.
    var answerIn: String?
    /// Open an older message, one not in the chat's part on screen.
    var openOlder: ((Int) -> Void)?
    @Environment(\.showRow) private var showRow

    var body: some View {
        Bubble(
            by: message.isFromOwner ? "You" : message.sender,
            date: message.date,
            text: message.text,
            mine: message.isFromOwner,
            reply: message.replyTo,
            status: message.status.label,
            detail: message.statusReason,
            hub: hub, files: message.attachments, chat: true, showTime: showTime,
            audio: ReadAloudAction(hub: hub, message: message),
            answer: answerIn.map { agent in
                { quoting in
                    if quoting { hub.quote(message.asQuote, fullText: message.text, in: .agent(agent)) }
                    else { hub.reply(to: message.asQuote, in: .agent(agent)) }
                }
            },
            openReply: openOlder == nil ? nil : message.replyTo.map { reply in { open(reply.id) } }
        )
        .accessibilityIdentifier("message-\(message.id)")
        .lit(message.id)
        if let problem = hub.reader.problem, problem.id == message.id {
            Text(problem.text).font(.caption)
        }
        if message.isFromOwner && message.status == .held { CancelHeld(hub: hub, message: message) }
    }

    /// In this chat's part on screen: scroll there. Older: a page around it.
    private func open(_ id: Int) {
        let agent = message.isFromOwner ? message.recipient : message.sender
        if hub.chat(with: agent).messages.contains(where: { $0.id == id }) { showRow(id) } else { openOlder?(id) }
    }
}

/// For a message that the hub holds: it is not typed yet.
struct CancelHeld: View {
    let hub: Hub
    let message: Message
    @State private var confirming = false
    @State private var cancelling = false
    @State private var problem: String?

    var body: some View {
        Button(cancelling ? "Cancelling…" : "Cancel held message", role: .destructive) { confirming = true }
            .disabled(cancelling)
            .confirmationDialog("Cancel the held message?", isPresented: $confirming) {
                Button("Cancel held message", role: .destructive) {
                    cancelling = true
                    problem = nil
                    Task {
                        defer { cancelling = false }
                        do { try await hub.cancel(message) } catch { problem = error.localizedDescription }
                    }
                }
            }
        if let problem { Notice(message: problem) }
    }
}

struct TaskRow: View {
    let task: BuzzTask
    @Environment(\.buzz) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(task.title).font(.system(.subheadline, design: .monospaced, weight: .medium))
            HStack {
                Text("#\(String(task.id))" + (task.assignee.map { " · " + $0 } ?? ""))
                if task.status != .open {
                    Text("· " + task.status.label)
                        .foregroundStyle(palette.textDim)
                }
                Spacer(minLength: 0)
                if task.commentCount > 0 {
                    HStack(spacing: 4) {
                        Image(systemName: "bubble.left")
                        Text(String(task.commentCount))
                    }
                        .accessibilityLabel("\(task.commentCount) comments")
                }
            }
            .font(.system(.caption, design: .monospaced))
            .foregroundStyle(palette.textDim)
        }
        .frame(minHeight: 48)
        .accessibilityElement(children: .combine)
    }
}
