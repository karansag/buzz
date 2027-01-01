import BuzzKit
import SwiftUI

/// One message of a chat.
struct ChatRow: View {
    let hub: Hub
    let message: Message
    let showTime: Bool
    @Environment(\.buzz) private var palette
    @State private var confirming = false
    @State private var cancelling = false
    @State private var problem: String?

    private var mine: Bool { message.isFromOwner }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if showTime {
                Text(message.date, format: .dateTime.month(.abbreviated).day().hour().minute())
                    .font(.caption).foregroundStyle(palette.textDim)
            }
            if let reply = message.replyTo {
                Label(MessageText.line(reply.text), systemImage: "arrowshape.turn.up.left")
                    .font(.callout).lineLimit(3).foregroundStyle(palette.textDim)
            }
            // Its links and the button of a code block stay apart for VoiceOver.
            MessageText(message.text)
                .accessibilityElement(children: .contain)
                .accessibilityLabel(mine ? "You" : message.sender)
            if !message.attachments.isEmpty {
                Label("Attachments available on the web (\(message.attachments.count))", systemImage: "paperclip")
                    .font(.caption).foregroundStyle(palette.textDim)
            }
            if let status = message.status.label {
                Text(status).font(.caption.bold()).foregroundStyle(.tint)
                if let reason = message.statusReason { Text(reason).font(.caption) }
            }
            if mine, message.status == .held { cancel }
            ReadAloudButton(hub: hub, message: message)
        }
        .padding(.horizontal, 11).padding(.vertical, 8)
        .background(mine ? palette.accent.opacity(0.14) : palette.panel, in: RoundedRectangle(cornerRadius: 10))
        .overlay { if !mine { RoundedRectangle(cornerRadius: 10).strokeBorder(palette.line) } }
        .contextMenu {
            Button("Copy message", systemImage: "doc.on.doc") { UIPasteboard.general.string = message.text }
        }
        .padding(mine ? .leading : .trailing, 26)
        .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("message-\(message.id)")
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
        if let problem { Notice(message: problem) }
    }
}
