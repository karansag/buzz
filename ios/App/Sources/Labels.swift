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
    @State private var confirming = false
    @State private var cancelling = false
    @State private var problem: String?

    var body: some View {
        Bubble(
            by: message.isFromOwner ? "You" : message.sender,
            date: message.date,
            text: message.text,
            mine: message.isFromOwner,
            reply: message.replyTo?.text,
            status: message.status.label,
            detail: message.statusReason,
            attachmentCount: message.attachments.count, chat: true, showTime: showTime
        )
        .accessibilityIdentifier("message-\(message.id)")
        if message.isFromOwner && message.status == .held {
            Button(cancelling ? "Cancelling…" : "Cancel held message", role: .destructive) {
                confirming = true
            }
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
