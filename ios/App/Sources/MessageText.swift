import BuzzKit
import SwiftUI
import UIKit

extension EnvironmentValues {
    /// Opens the task of a "#12" in a text. Without it, such a number is text.
    @Entry var openTask: TaskOpener?
    /// False for a message with a great many formulas: they stay as written.
    @Entry fileprivate var drawsFormulas = true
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
    private let drawsFormulas: Bool
    @Environment(\.openTask) private var openTask

    init(_ text: String) {
        let box = Self.known(text)
        blocks = box.value.blocks
        drawsFormulas = box.formulas <= 100
    }

    var body: some View {
        Group {
            if blocks.count == 1 { BlockView(block: blocks[0]) } else { BlockStack(blocks: blocks) }
        }
        .environment(\.drawsFormulas, drawsFormulas)
        .font(.system(.body)) // The app's own font has a fixed width, which is for code here.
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
        let value: Markdown, formulas: Int
        init(_ value: Markdown) { self.value = value; formulas = value.formulas }
    }
    /// NSCache may be used from every thread.
    nonisolated(unsafe) private static let boxes: NSCache<NSString, Box> = {
        let cache = NSCache<NSString, Box>()
        cache.countLimit = 2000
        return cache
    }()

    /// The state comes every two seconds; each text is read once.
    private nonisolated static func known(_ text: String) -> Box {
        if let box = boxes.object(forKey: text as NSString) { return box }
        let box = Box(Markdown(text))
        boxes.setObject(box, forKey: text as NSString)
        return box
    }
    private nonisolated static func read(_ text: String) -> Markdown { known(text).value }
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
    @ScaledMetric(relativeTo: .callout) private var widest: CGFloat = 260
    @Environment(\.buzz) private var palette

    var body: some View {
        switch block {
        case .paragraph(let runs):
            FormulaLine(runs: runs)
        case .heading(let level, let runs):
            FormulaLine(runs: runs, size: level < 3 ? 20 : 17).font(.system(level < 3 ? .title3 : .headline, design: .default, weight: .bold))
                .accessibilityAddTraits(.isHeader)
        case .code(let code, let language):
            CodeBlock(code: code, language: language)
        case .math(let tex, let source):
            FormulaBlock(formula: .init(tex: tex), source: source)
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
        WidestCell(most: widest) { FormulaLine(runs: runs, size: 16, inCell: true) }
    }

    private func alignment(_ column: Markdown.Column) -> HorizontalAlignment {
        switch column {
        case .plain, .left: .leading
        case .center: .center
        case .right: .trailing
        }
    }
}

/// Text with its formulas. Until a formula is drawn, and if it cannot be, it
/// shows as it was written.
private struct FormulaLine: View {
    let runs: [Markdown.Run]
    var inCell = false
    @ScaledMetric private var size: CGFloat
    @State private var pictures: [Formulas.Key: Formulas.Picture] = [:]
    @Environment(\.drawsFormulas) private var drawsFormulas
    @Environment(\.openTask) private var openTask
    @Environment(\.buzz) private var palette
    /// A wider formula gets its own line, where it can move sideways.
    private static let widest: CGFloat = 250
    /// Each drawn formula puts one more text around those before it.
    private static let most = 40

    init(runs: [Markdown.Run], size: CGFloat = 17, inCell: Bool = false) {
        var left = Self.most
        self.runs = runs.map { run in
            guard run.math != nil else { return run }
            left -= 1
            var run = run
            if left < 0 { run.math = nil }
            return run
        }
        self.inCell = inCell
        _size = ScaledMetric(wrappedValue: size, relativeTo: .body)
    }

    private enum Part { case text([Markdown.Run]), wide(Markdown.Formula, String) }

    var body: some View {
        let parts = parts
        Group {
            if parts.count == 1, case .text(let runs) = parts[0] {
                text(runs)
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(parts.indices, id: \.self) { i in
                        switch parts[i] {
                        case .text(let runs): text(runs)
                        case .wide(let formula, let source): FormulaBlock(formula: formula, source: source, size: size)
                        }
                    }
                }
            }
        }
        .task(id: keys) {
            for key in keys where pictures[key] == nil {
                guard !Task.isCancelled else { return }
                if let picture = await Formulas.shared.picture(key) { pictures[key] = picture }
            }
        }
    }

    private func key(_ formula: Markdown.Formula) -> Formulas.Key { .init(formula, size: size * Formulas.toText, color: UIColor(palette.text)) }
    private var keys: [Formulas.Key] { !drawsFormulas ? [] : runs.compactMap { $0.math.map(key) } }
    private func picture(_ formula: Markdown.Formula) -> Formulas.Picture? { !drawsFormulas ? nil : pictures[key(formula)] ?? Formulas.known(key(formula)) }

    private var parts: [Part] {
        var all: [Part] = [], line: [Markdown.Run] = []
        for run in runs {
            guard !inCell, let math = run.math, let picture = picture(math), picture.width > Self.widest else {
                var run = run
                // A new line after a formula on its own one.
                if line.isEmpty, !all.isEmpty, run.math == nil { run.text = String(run.text.trimmingPrefix(while: \.isWhitespace)) }
                if run.math != nil || !run.text.isEmpty { line.append(run) }
                continue
            }
            if !line.isEmpty { all.append(.text(line)) }
            line = []
            all.append(.wide(math, run.text))
        }
        return line.isEmpty && !all.isEmpty ? all : all + [.text(line)]
    }

    private func text(_ runs: [Markdown.Run]) -> some View {
        var all = Text(""), plain: [Markdown.Run] = []
        for run in runs {
            guard let math = run.math, let picture = picture(math), picture.width <= Self.widest else { plain.append(run); continue }
            all = Text("\(all)\(Text(styled(plain)))\(Text(picture.view(run.text)).baselineOffset(-picture.baseline))")
            plain = []
        }
        let words = Text(styled(plain))
        return (plain.count == runs.count ? words : Text("\(all)\(words)")).fixedSize(horizontal: false, vertical: true)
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
}

/// A formula on its own line. A wide one moves sideways.
private struct FormulaBlock: View {
    let formula: Markdown.Formula
    let source: String
    @ScaledMetric private var size: CGFloat
    private let fixed: CGFloat?
    @State private var drawn: Formulas.Picture?
    @Environment(\.drawsFormulas) private var drawsFormulas
    @Environment(\.buzz) private var palette

    /// `size` is already scaled to the owner's text size.
    init(formula: Markdown.Formula, source: String, size: CGFloat? = nil) {
        self.formula = formula
        self.source = source
        fixed = size
        _size = ScaledMetric(wrappedValue: 17, relativeTo: .body)
    }

    var body: some View {
        let key = Formulas.Key(formula, size: (fixed ?? size) * Formulas.toText, color: UIColor(palette.text))
        Group {
            if drawsFormulas, let picture = drawn ?? Formulas.known(key) {
                ScrollView(.horizontal) { picture.view(source) }
                    .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            } else {
                Text(source).font(.system(.callout, design: .monospaced)).fixedSize(horizontal: false, vertical: true)
            }
        }
        .task(id: key) {
            guard drawsFormulas else { return }
            drawn = Formulas.known(key)
            if drawn == nil { drawn = await Formulas.shared.picture(key) }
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
    /// For the button, behind the longest line.
    @ScaledMetric(relativeTo: .caption) private var room: CGFloat = 34
    @Environment(\.buzz) private var palette

    var body: some View {
        ScrollView(.horizontal) {
            Text(parts.map(palette.colored) ?? AttributedString(code)).font(.system(.callout, design: .monospaced)).fixedSize()
                .padding(9).padding(.trailing, room)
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
