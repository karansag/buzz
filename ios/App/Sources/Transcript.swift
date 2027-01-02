import BuzzKit
import SwiftUI

/// Align short chats with the composer. Follow the end only while the reader
/// is already there. Fetching older messages doesn't change the newest ID.
/// `fromTop`: it begins with something to read first, such as a task.
struct Transcript<ID: Hashable, Rows: View>: View {
    let newest: ID?
    var alignBottom = false
    var fromTop = false
    /// The newest text the owner sent from here: it comes into view.
    var mine: OutgoingItem.ID?
    @ViewBuilder let rows: () -> Rows
    @State private var atEnd = true
    @State private var missed = false
    /// The row just shown by a tap on a quote.
    @State private var lit: Int?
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
            .environment(\.lit, lit)
            .environment(\.showRow, ShowRow { id in
                withAnimation(.snappy) { proxy.scrollTo(id, anchor: .center) }
                lit = id
                Task {
                    try? await Task.sleep(for: .seconds(2))
                    if lit == id { withAnimation { lit = nil } }
                }
            })
            .opensFiles()
            .scrollDismissesKeyboard(.interactively)
            .defaultScrollAnchor(fromTop ? .top : .bottom, for: .initialOffset)
            .defaultScrollAnchor(alignBottom ? .bottom : .top, for: .alignment)
            // Keyboard and growing composer resize the viewport. Follow it
            // only when reading the newest messages.
            .defaultScrollAnchor(atEnd && !fromTop ? .bottom : nil, for: .sizeChanges)
            .onScrollGeometryChange(for: Bool.self) { geometry in
                geometry.contentSize.height - geometry.visibleRect.maxY < 48
            } action: { _, nearEnd in
                atEnd = nearEnd
                if nearEnd { missed = false }
            }
            .onChange(of: newest) { old, new in
                guard new != nil, old != nil || !fromTop else { return }
                if atEnd || old == nil {
                    proxy.scrollTo(bottom, anchor: .bottom)
                } else {
                    missed = true
                }
            }
            .onChange(of: mine) { _, sent in if sent != nil { proxy.scrollTo(bottom, anchor: .bottom) } }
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

/// Bring a row of this transcript into sight, by its message or comment id.
struct ShowRow {
    let show: (Int) -> Void
    func callAsFunction(_ id: Int) { show(id) }
}

extension EnvironmentValues {
    @Entry var showRow = ShowRow { _ in }
    @Entry var lit: Int?
}

/// A row that needs its transcript's `showRow`, from a page outside it.
struct InTranscript<Content: View>: View {
    @Environment(\.showRow) private var showRow
    @ViewBuilder let content: (ShowRow) -> Content
    var body: some View { content(showRow) }
}

extension View {
    /// Mark the row a tap on a quote just showed.
    func lit(_ id: Int) -> some View { modifier(Lit(id: id)) }
}

private struct Lit: ViewModifier {
    let id: Int
    @Environment(\.lit) private var lit
    @Environment(\.buzz) private var palette

    func body(content: Content) -> some View {
        content
            .background(palette.accent.opacity(lit == id ? 0.18 : 0), in: RoundedRectangle(cornerRadius: 12))
            .id(id)
    }
}

struct Bubble: View {
    let by: String
    let date: Date
    let text: String
    let mine: Bool
    var reply: Message.Quote?
    var status: String?
    var detail: String?
    /// The hub that has the files.
    var hub: Hub?
    var files: [String] = []
    var chat = false
    var showTime = true
    var audio: ReadAloudAction?
    /// Reply to this one; `true`: quote it. Nil: it cannot be answered here.
    var answer: ((_ quoting: Bool) -> Void)?
    /// Show the message that this one answers.
    var openReply: (() -> Void)?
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
            if let reply { QuoteLine(reply: reply, open: openReply) }
            if text.isEmpty {
                // Only files, or words that are still to come.
            } else if simple {
                MessageText(text)
                    .accessibilityLabel(chat && grouped ? "\(by): \(MessageText.line(text))" : MessageText.line(text))
            } else {
                MessageText(text)
            }
            if let hub, !files.isEmpty { HubFiles(hub: hub, names: files) }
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
        .answering(answer, copy: text, openReply: reply == nil ? nil : openReply) { audio }
        .padding(mine ? .leading : .trailing, 26)
        .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        // Lists, tables, links and code stay apart for VoiceOver; so does a
        // quote that can be opened, as its own button.
        .accessibilityElement(children: grouped ? .combine : .contain)
        .accessibilityLabel(by, isEnabled: chat && !grouped)
    }

    /// One element for VoiceOver only when nothing inside needs its own:
    /// no files, no quote that opens.
    private var grouped: Bool { MessageText.isSimple(text) && files.isEmpty && (reply == nil || openReply == nil) }

    private var author: some View {
        Text(by).font(.subheadline.bold())
    }

    private var timestamp: some View {
        Text(date, format: .dateTime.month(.abbreviated).day().hour().minute())
            .font(.caption).foregroundStyle(palette.textDim)
    }
}

/// Who and what a message answers. A tap shows it, when it can be found.
struct QuoteLine: View {
    let reply: Message.Quote
    var open: (() -> Void)?
    @Environment(\.buzz) private var palette

    var body: some View {
        let who = reply.sender == Message.owner ? "You" : reply.sender
        let line = HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: "arrowshape.turn.up.left").accessibilityHidden(true)
            Text("\(Text(who).bold())\(reply.text.isEmpty ? "" : ": " + MessageText.line(reply.text))")
        }
        .font(.callout).lineLimit(3).foregroundStyle(palette.textDim)
        .padding(.leading, 8)
        .overlay(alignment: .leading) { Rectangle().fill(palette.line).frame(width: 2) }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Reply to \(who == "You" ? "you" : who): \(MessageText.line(reply.text))")
        if let open {
            Button(action: open) { line.frame(minWidth: 44, minHeight: 44).contentShape(Rectangle()) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("quote-\(reply.id)")
        } else {
            line
        }
    }
}

extension View {
    /// Reply, Quote and Copy in the long-press menu, a swipe to the right,
    /// and the same as VoiceOver actions. `answer` nil: only Copy.
    /// `more`: further buttons, in both places.
    func answering<More: View>(
        _ answer: ((_ quoting: Bool) -> Void)?, copy text: String, openReply: (() -> Void)? = nil,
        @ViewBuilder more: () -> More = { EmptyView() }
    ) -> some View {
        modifier(Answering(answer: answer, text: text, openReply: openReply, more: more()))
    }
}

private struct Answering<More: View>: ViewModifier {
    let answer: ((_ quoting: Bool) -> Void)?
    let text: String
    let openReply: (() -> Void)?
    let more: More
    @Environment(\.buzz) private var palette
    /// Back to 0 by itself, also when the system breaks the drag off.
    @GestureState private var pull: CGFloat = 0
    private static var enough: CGFloat { 64 }

    /// A table, a code block or a formula moves sideways inside the message:
    /// pulling it back must not set a reply. The swipe is for plain texts.
    private var swipes: Bool { answer != nil && MessageText.isSimple(text) }

    private static func reach(_ drag: DragGesture.Value) -> CGFloat {
        drag.translation.width > 2 * abs(drag.translation.height) ? min(max(drag.translation.width, 0), enough * 1.3) : 0
    }

    func body(content: Content) -> some View {
        content
            .contextMenu {
                if let answer {
                    Button("Reply", systemImage: "arrowshape.turn.up.left") { answer(false) }
                    // Only files: nothing to quote or copy.
                    if !text.isEmpty { Button("Quote", systemImage: "text.quote") { answer(true) } }
                }
                if !text.isEmpty { Button("Copy message", systemImage: "doc.on.doc") { UIPasteboard.general.string = text } }
                more
            }
            // As in Messages. Only a clearly sideways pull, so the list still scrolls.
            .offset(x: pull)
            .background(alignment: .leading) {
                if pull > 0 {
                    Image(systemName: "arrowshape.turn.up.left.fill").foregroundStyle(palette.accent)
                        .opacity(min(1, pull / Self.enough)).padding(.leading, 4)
                }
            }
            .animation(.snappy, value: pull == 0)
            .simultaneousGesture(swipes ? DragGesture(minimumDistance: 24)
                .updating($pull) { drag, pull, _ in pull = Self.reach(drag) }
                .onEnded { drag in if Self.reach(drag) >= Self.enough { answer?(false) } } : nil)
            .sensoryFeedback(.impact, trigger: pull >= Self.enough) { _, reached in reached }
            .accessibilityActions {
                if let answer {
                    Button("Reply") { answer(false) }
                    if !text.isEmpty { Button("Quote") { answer(true) } }
                }
                if let openReply { Button("Show the message it answers", action: openReply) }
                more
            }
    }
}
