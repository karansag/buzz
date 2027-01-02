import BuzzKit
import SwiftUI

/// The owner's chat with one agent.
struct ChatPane: View {
    let hub: Hub
    let name: String
    let canReply: Bool
    let peers: Bool
    @Environment(\.buzz) private var palette
    @State private var margin: CGFloat = 0

    var body: some View {
        let chat = peers ? hub.peerChat(with: name) : hub.chat(with: name)
        let queued = canReply ? hub.messageActions(for: name).queuedID : nil
        let messages = chat.messages
        Transcript(newest: messages.last?.id, alignBottom: true) {
            if chat.isLoading {
                ProgressView().frame(maxWidth: .infinity)
            } else if chat.hasOlder {
                Button("Earlier messages") { Task { await chat.loadOlder() } }
                    .frame(maxWidth: .infinity)
            }
            if let problem = chat.problem {
                Notice(message: problem.localizedDescription) { Task { await chat.loadOlder() } }
            } else if !chat.isLoading, messages.isEmpty, chat.outgoing.isEmpty {
                Text("No messages yet").foregroundStyle(palette.textDim)
            }
            ForEach(messages.enumerated(), id: \.element.id) { index, message in
                ChatRow(hub: hub, message: message, showTime: message.beginsGroup(after: index == 0 ? nil : messages[index - 1]),
                        canReply: canReply, peerAgent: peers ? name : nil, canSendNow: queued == message.id)
                    .onScrollVisibilityChange(threshold: 0.1) { visible in
                        if !peers, visible, message.id == chat.messages.last?.id { hub.markRead(name) }
                    }
            }
            if canReply { ForEach(chat.outgoing) { PendingRow(hub: hub, item: $0) } }
        }
        .contentMargins(.horizontal, margin, for: .scrollContent)
        .onGeometryChange(for: CGFloat.self) { max(0, ($0.size.width - 860) / 2) } action: { margin = $0 }
        .safeAreaInset(edge: .top, spacing: 0) {
            let pins = peers ? [] : hub.pins(with: name)
            if !pins.isEmpty { PinStrip(hub: hub, pins: pins) }
        }
        .task(id: name) { await chat.open() }
        .onDisappear { chat.close() }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            Group {
                if canReply {
                    SendField(hub: hub, destination: .agent(name), prompt: "Message \(name)")
                } else {
                    Text(peers ? "Other agents · Read only" : "Read only").foregroundStyle(palette.textDim)
                }
            }
            .readingWidth(860)
            .padding(.horizontal).padding(.vertical, 6)
            .background(palette.bg2)
        }
    }
}
