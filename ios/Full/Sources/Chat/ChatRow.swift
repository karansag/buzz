import BuzzKit
import SwiftUI

/// One message of a chat.
struct ChatRow: View {
    let hub: Hub
    let message: Message
    let showTime: Bool
    /// The owner can write in this chat: Reply and Quote.
    var canReply = false
    /// Around a searched message, or a pin on its own; the chat itself is not there to scroll.
    var inPassage = false
    var peerAgent: String? = nil
    var canSendNow = false
    @State private var action: WaitingAction?
    @State private var note: String?
    @Environment(\.scenePhase) private var phase
    @Environment(\.buzz) private var palette
    @Environment(\.showRow) private var showRow
    @State private var confirming = false
    @State private var cancelling = false
    @State private var problem: String?

    private var mine: Bool { message.isFromOwner }
    private var right: Bool { mine || peerAgent == message.sender }
    private var writable: Bool { peerAgent == nil && hub.canMessage(message.page) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if peerAgent != nil {
                Text("\(message.sender) → \(message.recipient)").font(.caption.bold())
            }
            if showTime || hub.isPinned(message) {
                HStack(spacing: 6) {
                    if hub.isPinned(message) { Image(systemName: "pin.fill").foregroundStyle(palette.accent).accessibilityLabel("Pinned") }
                    Text(message.date, format: .dateTime.month(.abbreviated).day().hour().minute())
                }
                .font(.caption).foregroundStyle(palette.textDim)
            }
            if let reply = message.replyTo {
                if let open = opener(reply.id) { QuoteLine(reply: reply, open: open) } else if peerAgent == nil {
                    // Not in the part on screen. A link and not a button: each window has its own path.
                    NavigationLink(value: Navigator.Route.passage(message.page, reply.id)) { QuoteLine(reply: reply) }
                        .buttonStyle(.plain)
                        .accessibilityHint("Shows that message")
                        .accessibilityIdentifier("quote-\(reply.id)")
                } else {
                    QuoteLine(reply: reply)
                }
            }
            // Its links and the button of a code block stay apart for VoiceOver.
            if !message.text.isEmpty {
                MessageText(message.text)
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel(mine ? "You" : message.sender)
            }
            if !message.attachments.isEmpty { HubFiles(hub: hub, names: message.attachments) }
            if let status = message.status.label {
                Text(status).font(.caption.bold()).foregroundStyle(.tint)
                if let reason = message.statusReason { Text(reason).font(.caption) }
            }
            if peerAgent == nil, mine, message.status == .held { cancel }
            if let note { Text(note).font(.caption) }
            ReadAloudButton(hub: hub, message: message)
            if let problem { Notice(message: problem) }
        }
        .padding(.horizontal, 11).padding(.vertical, 8)
        .background(mine ? palette.accent.opacity(0.14) : palette.panel, in: RoundedRectangle(cornerRadius: 10))
        .overlay { if !mine { RoundedRectangle(cornerRadius: 10).strokeBorder(palette.line) } }
        .answering(canReply && writable ? { answer($0) } : nil, copy: message.text, openReply: message.replyTo.flatMap { opener($0.id) }) {
            if writable {
                let controls = hub.messageActions(for: message.page)
                if controls.canMarkSeen(message) {
                    Button("Mark seen", systemImage: "checkmark") { action = .seen }
                        .disabled(controls.busy != nil)
                }
                if canSendNow {
                    Button("Send now", systemImage: "paperplane") { action = .send }
                        .disabled(controls.busy != nil)
                }
                let pinned = hub.isPinned(message)
                Button(pinned ? "Unpin" : "Pin", systemImage: pinned ? "pin.slash" : "pin") {
                    problem = nil
                    Task {
                        do { try await hub.setPinned(message, !pinned) } catch {
                            problem = "Could not \(pinned ? "unpin" : "pin") the message. \(error.localizedDescription)"
                        }
                    }
                }
            }
        }
        .confirmationDialog(action?.question(for: message.page) ?? "", isPresented: Binding(
            get: { action != nil }, set: { if !$0 { action = nil } }
        ), titleVisibility: .visible, presenting: action) { choice in
            Button(choice.title) { perform(choice) }
        }
        .padding(right ? .leading : .trailing, 26)
        .frame(maxWidth: .infinity, alignment: right ? .trailing : .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("message-\(message.id)")
        .lit(message.id)
    }

    private func answer(_ quoting: Bool) {
        if quoting { hub.quote(message.asQuote, fullText: message.text, in: .agent(message.page)) }
        else { hub.reply(to: message.asQuote, in: .agent(message.page)) }
    }

    /// Only a message in the part of the chat on screen can be shown.
    private func opener(_ id: Int) -> (() -> Void)? {
        let chat = peerAgent.map { hub.peerChat(with: $0) } ?? hub.chat(with: message.page)
        return !inPassage && chat.messages.contains { $0.id == id } ? { showRow(id) } : nil
    }

    private enum WaitingAction {
        case seen, send
        var title: String { self == .seen ? "Mark seen" : "Send now" }
        func question(for name: String) -> String {
            self == .seen ? "Stop waiting for this message in the agent’s transcript before a restart or switch?"
                : "Have \(name) take all queued messages now?"
        }
    }

    private func perform(_ choice: WaitingAction) {
        note = nil
        problem = nil
        Task {
            guard phase == .active, writable else { return }
            let controls = hub.messageActions(for: message.page)
            do {
                switch choice {
                case .seen:
                    try await controls.markSeen(message)
                    note = "Marked seen"
                case .send:
                    let result = try await controls.sendNow(message)
                    note = result == .empty ? "Nothing is queued any more." : "Sent"
                }
            } catch {
                if choice == .send, (error as? HubError)?.isUnclear != false {
                    problem = "Send not confirmed. Check the screen first."
                } else {
                    problem = error.localizedDescription
                }
            }
        }
    }

    @ViewBuilder private var cancel: some View {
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
    }
}
