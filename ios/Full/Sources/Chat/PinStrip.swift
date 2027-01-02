import BuzzKit
import SwiftUI

/// The pins of a chat in one line above it. A pin opens on its own, so the
/// chat keeps its place.
struct PinStrip: View {
    let hub: Hub
    let pins: [Message]
    @Environment(\.buzz) private var palette
    @State private var shown: Message?

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                Image(systemName: "pin.fill").font(.caption).foregroundStyle(palette.accent).accessibilityHidden(true)
                ForEach(pins) { pin in
                    Button { shown = pin } label: {
                        Text(pin.pinLine).font(.system(.caption)).lineLimit(1).frame(maxWidth: 220)
                            .padding(.horizontal, 10).frame(minWidth: 44, minHeight: 44)
                            .background(palette.panel, in: Capsule())
                            .overlay { Capsule().strokeBorder(palette.line) }
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Opens the pinned message")
                    .accessibilityIdentifier("pinned-\(pin.id)")
                }
            }
            .padding(.horizontal).padding(.vertical, 5)
        }
        .scrollIndicators(.hidden)
        .background(palette.bg2)
        .sheet(item: $shown) { PinnedMessage(hub: hub, message: $0).buzzTheme(palette) }
    }
}

private struct PinnedMessage: View {
    let hub: Hub
    let message: Message
    @Environment(\.buzz) private var palette
    @Environment(\.dismiss) private var dismiss
    @State private var problem: String?
    @State private var isWorking = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if let problem { Notice(message: problem) }
                    ChatRow(hub: hub, message: message, showTime: true, inPassage: true)
                }
                .padding()
            }
            .passages(hub)
            .buzzTitle("Pinned")
            .buzzPage(palette)
            .opensFiles()
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Unpin") {
                        isWorking = true
                        problem = nil
                        Task {
                            defer { isWorking = false }
                            do { try await hub.setPinned(message, false); dismiss() } catch { problem = "Could not unpin. \(error.localizedDescription)" }
                        }
                    }
                    .disabled(isWorking)
                }
                ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
