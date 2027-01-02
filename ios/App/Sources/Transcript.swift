import SwiftUI

/// Align short chats with the composer. Follow the end only while the reader
/// is already there. Fetching older messages doesn't change the newest ID.
struct Transcript<ID: Hashable, Rows: View>: View {
    let newest: ID?
    var alignBottom = false
    @ViewBuilder let rows: () -> Rows
    @State private var atEnd = true
    @State private var missed = false
    @Namespace private var bottom

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    rows()
                    Color.clear.frame(height: 1).id(bottom)
                }
                .padding()
            }
            .scrollDismissesKeyboard(.interactively)
            .defaultScrollAnchor(.bottom, for: .initialOffset)
            .defaultScrollAnchor(alignBottom ? .bottom : .top, for: .alignment)
            // Keyboard and growing composer resize the viewport. Follow it
            // only when reading the newest messages.
            .defaultScrollAnchor(atEnd ? .bottom : nil, for: .sizeChanges)
            .onScrollGeometryChange(for: Bool.self) { geometry in
                geometry.contentSize.height - geometry.visibleRect.maxY < 48
            } action: { _, nearEnd in
                atEnd = nearEnd
                if nearEnd { missed = false }
            }
            .onChange(of: newest) { old, new in
                guard new != nil else { return }
                if atEnd || old == nil {
                    proxy.scrollTo(bottom, anchor: .bottom)
                } else {
                    missed = true
                }
            }
            .overlay(alignment: .bottom) {
                if !atEnd {
                    Button {
                        proxy.scrollTo(bottom, anchor: .bottom)
                    } label: {
                        Label(missed ? "New below" : "Latest", systemImage: "arrow.down")
                    }
                    .buttonStyle(.borderedProminent)
                    .padding(.bottom, 6)
                }
            }
        }
    }
}

struct Bubble: View {
    let by: String
    let date: Date
    let text: String
    let mine: Bool
    var reply: String?
    var status: String?
    var detail: String?
    var attachmentCount = 0
    var chat = false
    var showTime = true
    @Environment(\.buzz) private var palette

    var body: some View {
        let simple = MessageText.isSimple(text)
        VStack(alignment: .leading, spacing: 6) {
            if chat {
                if showTime { timestamp }
            } else {
                ViewThatFits(in: .horizontal) {
                    HStack {
                        author
                        timestamp
                    }
                    VStack(alignment: .leading) {
                        author
                        timestamp
                    }
                }
            }
            if let reply {
                Label(MessageText.line(reply), systemImage: "arrowshape.turn.up.left")
                    .font(.callout).lineLimit(3).foregroundStyle(palette.textDim)
            }
            if text.isEmpty {
                // Only words that are still to come.
            } else if simple {
                MessageText(text)
                    .accessibilityLabel(chat ? "\(by): \(MessageText.line(text))" : MessageText.line(text))
            } else {
                MessageText(text)
            }
            if attachmentCount > 0 {
                Label("Attachments available on the web (\(attachmentCount))", systemImage: "paperclip")
                    .font(.caption).foregroundStyle(palette.textDim)
            }
            if let status {
                Text(status).font(.caption.bold()).foregroundStyle(.tint)
                if let detail { Text(detail).font(.caption) }
            }
        }
        .padding(.horizontal, 11).padding(.vertical, 8)
        .background(
            mine ? palette.accent.opacity(0.14) : palette.panel,
            in: RoundedRectangle(cornerRadius: 10)
        )
        .overlay {
            if !mine { RoundedRectangle(cornerRadius: 10).strokeBorder(palette.line) }
        }
        .contextMenu {
            Button("Copy message", systemImage: "doc.on.doc") { UIPasteboard.general.string = text }
        }
        .padding(mine ? .leading : .trailing, 26)
        .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        // Lists, tables, links and code stay apart for VoiceOver.
        .accessibilityElement(children: simple ? .combine : .contain)
        .accessibilityLabel(by, isEnabled: !simple)
    }

    private var author: some View {
        Text(by).font(.subheadline.bold())
    }

    private var timestamp: some View {
        Text(date, format: .dateTime.month(.abbreviated).day().hour().minute())
            .font(.caption).foregroundStyle(palette.textDim)
    }
}
