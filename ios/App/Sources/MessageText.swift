import BuzzKit
import SwiftUI
import UIKit

extension EnvironmentValues {
    /// Opens the task of a "#12" in a text. Without it, such a number is text.
    @Entry var openTask: TaskOpener?
}

struct TaskOpener: Equatable {
    /// The highest number there is. A higher one is no task.
    let newest: Int
    let open: @MainActor (Int) -> Void

    // The texts are drawn again only when a new task arrives.
    nonisolated static func == (a: Self, b: Self) -> Bool { a.newest == b.newest }
}

/// A message, comment or task text with its Markdown, as the web page shows it.
struct MessageText: View {
    private let blocks: [Markdown.Block]
    @Environment(\.openTask) private var openTask

    init(_ text: String) { blocks = Self.read(text).blocks }

    var body: some View {
        Group {
            if blocks.count == 1 { BlockView(block: blocks[0]) } else { BlockStack(blocks: blocks) }
        }
        .environment(\.openURL, OpenURLAction { url in
            if let task = TaskLink.id(url) { openTask?.open(task); return .handled }
            // The parser makes no other links. This stays true if it ever does.
            return ["http", "https"].contains(url.scheme?.lowercased()) ? .systemAction : .discarded
        })
    }

    /// One paragraph without a link. VoiceOver reads it as one with its bubble.
    static func isSimple(_ text: String) -> Bool {
        let blocks = read(text).blocks
        guard blocks.count < 2 else { return false }
        guard case .paragraph(let runs)? = blocks.first else { return blocks.isEmpty }
        return runs.allSatisfy { $0.link == nil }
    }

    /// The words alone in one line, for a list or a quote.
    static func line(_ text: String) -> String { read(text).line }

    /// Read long texts before they scroll into view, away from the main thread.
    @concurrent static func prepare(_ texts: [String]) async {
        for text in texts where !Task.isCancelled { _ = read(text) }
    }

    private final class Box: Sendable {
        let value: Markdown
        init(_ value: Markdown) { self.value = value }
    }
    /// NSCache may be used from every thread.
    nonisolated(unsafe) private static let known: NSCache<NSString, Box> = {
        let cache = NSCache<NSString, Box>()
        cache.countLimit = 2000
        return cache
    }()

    /// The state comes every two seconds; each text is read once.
    private nonisolated static func read(_ text: String) -> Markdown {
        if let box = known.object(forKey: text as NSString) { return box.value }
        let value = Markdown(text)
        known.setObject(Box(value), forKey: text as NSString)
        return value
    }
}

/// A link inside the app. It never reaches the system.
private enum TaskLink {
    static func url(_ id: Int) -> URL? { URL(string: "buzz-task:\(id)") }
    static func id(_ url: URL) -> Int? {
        url.scheme == "buzz-task" ? Int(url.absoluteString.dropFirst("buzz-task:".count)) : nil
    }
}

private struct BlockStack: View {
    let blocks: [Markdown.Block]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(blocks.indices, id: \.self) { BlockView(block: blocks[$0]) }
        }
    }
}

private struct BlockView: View {
    let block: Markdown.Block
    @Environment(\.openTask) private var openTask
    @ScaledMetric(relativeTo: .callout) private var widest: CGFloat = 260
    @Environment(\.buzz) private var palette

    var body: some View {
        switch block {
        case .paragraph(let runs):
            line(runs)
        case .heading(let level, let runs):
            line(runs).font(.system(level < 3 ? .title3 : .headline, design: .default, weight: .bold))
                .accessibilityAddTraits(.isHeader)
        case .code(let code, let language):
            CodeBlock(code: code, language: language)
        case .math(_, let source):
            Text(source).font(.system(.callout, design: .monospaced)).fixedSize(horizontal: false, vertical: true)
        case .quote(let inside):
            BlockStack(blocks: inside)
                .foregroundStyle(palette.textDim)
                .padding(.leading, 11)
                .overlay(alignment: .leading) { palette.line.frame(width: 3) }
        case .list(let items, let start):
            VStack(alignment: .leading, spacing: 5) {
                ForEach(items.indices, id: \.self) { i in
                    HStack(alignment: .firstTextBaseline, spacing: 7) {
                        Text(start.map { "\(String($0 + i))." } ?? "•").foregroundStyle(palette.textDim)
                        BlockStack(blocks: items[i])
                    }
                }
            }
        case .table(let head, let rows, let columns):
            table(head, rows, columns)
        case .rule:
            palette.line.frame(height: 1).accessibilityHidden(true)
        }
    }

    private func line(_ runs: [Markdown.Run]) -> some View {
        Text(styled(runs)).fixedSize(horizontal: false, vertical: true)
    }

    private func styled(_ runs: [Markdown.Run]) -> AttributedString {
        var all = AttributedString()
        for run in runs {
            var part = AttributedString(run.text)
            var look: InlinePresentationIntent = []
            if run.style.contains(.bold) { look.insert(.stronglyEmphasized) }
            if run.style.contains(.italic) { look.insert(.emphasized) }
            if run.style.contains(.struck) { look.insert(.strikethrough) }
            if run.style.contains(.code) {
                look.insert(.code)
                part.foregroundColor = palette.mdCode
            } else if run.math != nil {
                look.insert(.code) // the written text of a formula
            } else if run.style.contains(.bold) {
                part.foregroundColor = palette.mdStrong
            }
            if !look.isEmpty { part.inlinePresentationIntent = look }
            switch run.link {
            case .web(let url)?: part.link = url
            case .task(let id)? where id <= openTask?.newest ?? 0: part.link = TaskLink.url(id)
            default: break
            }
            if part.link != nil { part.foregroundColor = palette.mdLink; part.underlineStyle = Text.LineStyle.single }
            all.append(part)
        }
        return all
    }

    /// Wider than the screen: it moves sideways on its own.
    private func table(_ head: [[Markdown.Run]], _ rows: [[[Markdown.Run]]], _ columns: [Markdown.Column]) -> some View {
        ScrollView(.horizontal) {
            Grid(alignment: .topLeading, horizontalSpacing: 14, verticalSpacing: 6) {
                GridRow {
                    ForEach(columns.indices, id: \.self) { i in
                        cell(head[i]).bold().foregroundStyle(palette.mdTh).gridColumnAlignment(alignment(columns[i]))
                    }
                }
                ForEach(rows.indices, id: \.self) { r in
                    palette.line.frame(height: 1).gridCellUnsizedAxes(.horizontal)
                    GridRow {
                        ForEach(columns.indices, id: \.self) { i in cell(rows[r][i]) }
                    }
                }
            }
            .font(.callout)
            .padding(.bottom, 4)
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
    }

    private func cell(_ runs: [Markdown.Run]) -> some View {
        WidestCell(most: widest) { Text(styled(runs)) }
    }

    private func alignment(_ column: Markdown.Column) -> HorizontalAlignment {
        switch column {
        case .plain, .left: .leading
        case .center: .center
        case .right: .trailing
        }
    }
}

/// As wide as its text, and no wider than `most`. A long text takes more lines.
private struct WidestCell: Layout {
    let most: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let text = subviews.first else { return .zero }
        let whole = text.sizeThatFits(.unspecified)
        return whole.width <= most ? whole : text.sizeThatFits(ProposedViewSize(width: most, height: nil))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    }
}

private struct CodeBlock: View {
    let code: String
    let language: String?
    @State private var copied = false
    @State private var parts: [CodeColors.Part]?
    @Environment(\.buzz) private var palette

    var body: some View {
        ScrollView(.horizontal) {
            Text(parts.map(palette.colored) ?? AttributedString(code)).font(.system(.callout, design: .monospaced)).fixedSize()
                .padding(9).padding(.trailing, 34)
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .background(palette.bg, in: RoundedRectangle(cornerRadius: 7))
        .overlay { RoundedRectangle(cornerRadius: 7).strokeBorder(palette.line) }
        .overlay(alignment: .topTrailing) {
            Button(copied ? "Copied" : "Copy this code", systemImage: copied ? "checkmark" : "doc.on.doc") {
                UIPasteboard.general.string = code
                copied = true
            }
            .labelStyle(.iconOnly).font(.caption)
            .padding(7).background(palette.bg, in: RoundedRectangle(cornerRadius: 7))
            .padding(3)
            .accessibilityIdentifier("copy-code")
        }
        .task(id: code) { parts = await CodeColors.shared.parts(of: code, language: language) }
        .task(id: copied) {
            guard copied else { return }
            #if DEBUG
                // A slow simulator can take longer than two seconds to read the label.
                if CommandLine.arguments.contains("-buzz-sample") { return }
            #endif
            try? await Task.sleep(for: .seconds(2))
            copied = false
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
