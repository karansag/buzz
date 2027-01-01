import BuzzKit
import SwiftUI
import UIKit

/// A message, comment or task text with its Markdown, as the web page shows it.
struct MessageText: View {
    let text: String
    let hub: Hub
    @Environment(Navigator.self) private var navigator

    var body: some View {
        // Numbers go up. A "#12" above the newest task is no task.
        let newest = hub.snapshot?.tasks.map(\.id).max() ?? 0
        BlockStack(blocks: Self.read(text).blocks, newestTask: newest)
            .textSelection(.enabled)
            .environment(\.openURL, OpenURLAction { url in
                guard let task = TaskLink.id(url) else { return .systemAction }
                navigator.task = task
                return .handled
            })
    }

    private final class Box {
        let value: Markdown
        init(_ value: Markdown) { self.value = value }
    }
    private static let known: NSCache<NSString, Box> = {
        let cache = NSCache<NSString, Box>()
        cache.countLimit = 1000
        return cache
    }()

    /// The state comes every two seconds; each text is read once.
    private static func read(_ text: String) -> Markdown {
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
    let newestTask: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(blocks.indices, id: \.self) { BlockView(block: blocks[$0], newestTask: newestTask) }
        }
    }
}

private struct BlockView: View {
    let block: Markdown.Block
    let newestTask: Int
    @Environment(\.buzz) private var palette

    var body: some View {
        switch block {
        case .paragraph(let runs):
            line(runs)
        case .heading(let level, let runs):
            line(runs).font(.system(level < 3 ? .title3 : .headline, design: .default, weight: .bold))
                .accessibilityAddTraits(.isHeader)
        case .code(let code, _):
            CodeBlock(code: code)
        case .quote(let inside):
            BlockStack(blocks: inside, newestTask: newestTask)
                .foregroundStyle(palette.textDim)
                .padding(.leading, 11)
                .overlay(alignment: .leading) { palette.line.frame(width: 3) }
        case .list(let items, let start):
            VStack(alignment: .leading, spacing: 5) {
                ForEach(items.indices, id: \.self) { i in
                    HStack(alignment: .firstTextBaseline, spacing: 7) {
                        Text(start.map { "\(String($0 + i))." } ?? "•").foregroundStyle(palette.textDim)
                        BlockStack(blocks: items[i], newestTask: newestTask)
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
                part.backgroundColor = palette.line.opacity(0.5)
            }
            if !look.isEmpty { part.inlinePresentationIntent = look }
            switch run.link {
            case .web(let url)?: part.link = url
            case .task(let id)? where id <= newestTask: part.link = TaskLink.url(id)
            default: break
            }
            if part.link != nil { part.foregroundColor = palette.accent }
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
                        cell(head[i]).bold().gridColumnAlignment(alignment(columns[i]))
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
        WidestCell(most: 280) { Text(styled(runs)) }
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
    @State private var copied = false
    @Environment(\.buzz) private var palette

    var body: some View {
        ScrollView(.horizontal) {
            Text(code).font(.system(.callout, design: .monospaced)).fixedSize()
                .padding(9).padding(.trailing, 34)
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .background(palette.bg, in: RoundedRectangle(cornerRadius: 7))
        .overlay { RoundedRectangle(cornerRadius: 7).strokeBorder(palette.line) }
        .overlay(alignment: .topTrailing) {
            Button("Copy this code", systemImage: copied ? "checkmark" : "doc.on.doc") {
                UIPasteboard.general.string = code
                copied = true
            }
            .labelStyle(.iconOnly).font(.caption)
            .padding(7).background(palette.bg, in: RoundedRectangle(cornerRadius: 7))
            .padding(3)
            .accessibilityIdentifier("copy-code")
        }
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
    }
}
