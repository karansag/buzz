import Foundation

/// A message body as blocks, by the same rules as the web page
/// (web/src/markdown.js): a single new line is a line break, HTML is text,
/// pictures are not loaded, and only web addresses become links.
/// A formula keeps its written text beside its LaTeX.
public struct Markdown: Hashable, Sendable {
    public indirect enum Block: Hashable, Sendable {
        case paragraph([Run])
        case heading(Int, [Run])
        case code(String, language: String?)
        case quote([Block])
        /// `start` is the first number; nil for bullets.
        case list([[Block]], start: Int?)
        case table(head: [[Run]], rows: [[[Run]]], columns: [Column])
        /// A formula on its own lines. `source` is how it was written.
        case math(String, source: String)
        case rule
    }

    public enum Column: Hashable, Sendable { case plain, left, center, right }

    public struct Style: OptionSet, Hashable, Sendable {
        public let rawValue: Int
        public init(rawValue: Int) { self.rawValue = rawValue }
        public static let bold = Style(rawValue: 1), italic = Style(rawValue: 2), struck = Style(rawValue: 4), code = Style(rawValue: 8)
    }

    public enum Link: Hashable, Sendable {
        case web(URL)
        /// "#12" that means a task by its context. Whoever shows it checks
        /// that the task exists.
        case task(Int)
    }

    /// Text of one look. A "\n" in it is a line break.
    public struct Run: Hashable, Sendable {
        public var text: String
        public var style: Style = []
        public var link: Link?
        /// The LaTeX of a formula; `text` is how it was written.
        public var math: Formula?
    }

    public struct Formula: Hashable, Sendable {
        public let tex: String
        public let display: Bool
    }

    public let blocks: [Block]

    public init(_ text: String) {
        let source = shellNewlines(text).replacing("\r\n", with: "\n").replacing("\r", with: "\n")
        var lines = source.split(separator: "\n", omittingEmptySubsequences: false).map { Array($0)[...] }
        if lines.last?.isEmpty == true { lines.removeLast() }
        blocks = BlockReader.read(lines, depth: 0)
    }
}

extension [Markdown.Run] {
    public var plain: String { map(\.text).joined() }
}

extension Markdown {
    /// The words of all blocks in one line, without the signs.
    public var line: String { Self.words(blocks).joined(separator: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ") }

    private static func words(_ blocks: [Block]) -> [String] {
        blocks.flatMap { block -> [String] in
            switch block {
            case .paragraph(let runs), .heading(_, let runs): [runs.plain]
            case .code(let text, _), .math(_, let text): [text]
            case .quote(let inside): words(inside)
            case .list(let items, _): items.flatMap(words)
            case .table(let head, let rows, _): ([head] + rows).flatMap { $0.map(\.plain) }
            case .rule: []
            }
        }
    }
}

/// `buzz send --message "a\n\nb"` keeps "\n" as two characters. A message with
/// no real line break gets its lines back, outside of `code`. (web/src/newlines.js)
func shellNewlines(_ text: String) -> String {
    guard text.contains("\\n"), !text.contains(where: \.isNewline) else { return text }
    let all = Array(text)
    var out = "", at = 0
    while at < all.count {
        // Up to the next code span, which stays as it is.
        let end = all[at...].firstIndex(of: "`") ?? all.count
        out += brokenLines(all[at..<end])
        guard end < all.count else { break }
        guard let close = all[(end + 1)...].firstIndex(of: "`") else { return out + brokenLines(all[end...]) }
        out += String(all[end...close])
        at = close + 1
    }
    return out
}

private func brokenLines(_ text: ArraySlice<Character>) -> String {
    var out = "", mathEnd = text.startIndex, start = text.startIndex, i = text.startIndex
    while i < text.endIndex {
        if i >= mathEnd { mathEnd = MathSyntax.at(text, i, start: start)?.end ?? 0 }
        guard text[i] == "\\", i + 1 < text.endIndex else { out.append(text[i]); i += 1; continue }
        if text[i + 1] == "n", !(i < mathEnd && MathSyntax.isCommand(text, at: i)) { out.append("\n"); start = i + 2 } else { out.append(contentsOf: text[i...(i + 1)]) }
        i += 2
    }
    return out
}

private typealias Line = ArraySlice<Character>

extension ArraySlice<Character> {
    /// Columns of empty space at the start. A tab goes to the next fourth one.
    fileprivate var indent: Int {
        var columns = 0
        for c in self {
            if c == " " { columns += 1 } else if c == "\t" { columns += 4 - columns % 4 } else { break }
        }
        return columns
    }
    fileprivate var unindented: Line { drop { $0 == " " || $0 == "\t" } }
    /// Without this many columns. Tabs after them stay, for code.
    fileprivate func cut(_ columns: Int) -> Line {
        var line = self, gone = 0
        while gone < columns, let c = line.first, c == " " || c == "\t" {
            line.removeFirst()
            gone += c == " " ? 1 : 4 - gone % 4
        }
        return gone > columns ? Line(repeatElement(" ", count: gone - columns)) + line : line
    }
    fileprivate var isBlank: Bool { allSatisfy(\.isWhitespace) }
    fileprivate var trimmed: Line {
        var line = drop(while: \.isWhitespace)
        while line.last?.isWhitespace == true { line.removeLast() }
        return line
    }
}

// MARK: Blocks

private enum BlockReader {
    /// Nobody writes this deep. It keeps a hostile text cheap.
    static let deepest = 12

    static func read(_ lines: [Line], depth: Int) -> [Markdown.Block] {
        var blocks: [Markdown.Block] = [], at = 0
        while at < lines.count {
            let line = lines[at]
            if line.isBlank { at += 1; continue }
            if line.indent >= 4 {
                var end = at + 1, last = end
                while end < lines.count, lines[end].isBlank || lines[end].indent >= 4 {
                    end += 1
                    if !lines[end - 1].isBlank { last = end }
                }
                blocks.append(.code(text(lines[at..<last].map { $0.cut(4) }), language: nil))
                at = last
            } else if let math = Formula(lines, at) {
                blocks.append(math.block)
                at = math.end
            } else if let fence = Fence(line) {
                var end = at + 1
                while end < lines.count, !fence.closes(lines[end]) { end += 1 }
                blocks.append(.code(text(lines[(at + 1)..<max(at + 1, end)].map { $0.cut(Swift.min(fence.indent, $0.indent)) }), language: fence.language))
                at = end + 1
            } else if let (level, title) = heading(line) {
                blocks.append(.heading(level, InlineReader.read(title)))
                at += 1
            } else if isRule(line) {
                blocks.append(.rule)
                at += 1
            } else if depth < deepest, quoted(line) != nil {
                var inside = Inside()
                while at < lines.count {
                    if let more = quoted(lines[at]) { inside.append(more) }
                    else if inside.goesOn(lines[at]) { inside.append(lines[at].unindented) }
                    else { break }
                    at += 1
                }
                blocks.append(.quote(read(inside.lines, depth: depth + 1)))
            } else if depth < deepest, let first = Marker(line) {
                var items: [[Markdown.Block]] = []
                while at < lines.count, let marker = Marker(lines[at]), marker.kind == first.kind, !isRule(lines[at]) {
                    var inside = Inside()
                    inside.append(lines[at].dropFirst(marker.width))
                    at += 1
                    while at < lines.count {
                        let line = lines[at]
                        if line.isBlank {
                            // An item may not begin with an empty line and go on after it.
                            if inside.lines.count == 1, inside.lines[0].isBlank { break }
                            inside.append([])
                        } else if line.indent >= marker.width { inside.append(line.cut(marker.width)) }
                        else if inside.goesOn(line) { inside.append(line.unindented) }
                        else { break }
                        at += 1
                    }
                    items.append(read(inside.lines, depth: depth + 1))
                    while at < lines.count, lines[at].isBlank { at += 1 }
                }
                blocks.append(.list(items, start: first.number))
            } else if let table = Table(lines, at) {
                blocks.append(table.block)
                at = table.end
            } else {
                var end = at + 1, level: Int?
                while end < lines.count, !lines[end].isBlank {
                    if let found = underline(lines[end]) { level = found; break }
                    if interrupts(lines, end, depth: depth) { break }
                    end += 1
                }
                let runs = InlineReader.read(Array(lines[at..<end].joined(separator: ["\n"])))
                blocks.append(level.map { .heading($0, runs) } ?? .paragraph(runs))
                at = level == nil ? end : end + 1
            }
        }
        return blocks
    }

    static func text(_ lines: [Line]) -> String { lines.map { String($0) }.joined(separator: "\n") }

    /// The lines of a quote or a list item, without their marks.
    struct Inside {
        private(set) var lines: [Line] = []
        private var fence: Fence?

        mutating func append(_ line: Line) {
            lines.append(line)
            if let open = fence { if open.closes(line) { fence = nil } } else { fence = Fence(line) }
        }

        /// A line without the mark still belongs to the paragraph above it.
        func goesOn(_ line: Line) -> Bool {
            guard fence == nil, var text = lines.last, !line.isBlank, Marker(line) == nil, !interrupts([line], 0, depth: 0) else { return false }
            // The innermost text of the last line must be a paragraph.
            for _ in 0..<deepest {
                guard let inner = quoted(text) ?? (isRule(text) ? nil : Marker(text).map { [text] in text.dropFirst($0.width) }) else { break }
                text = inner
            }
            return !text.isBlank && heading(text) == nil && !isRule(text) && Fence(text) == nil
                && (text.indent < 4 || lines.count > 1 && !lines[lines.count - 2].isBlank)
        }
    }

    /// Whether this line ends a paragraph above it.
    static func interrupts(_ lines: [Line], _ at: Int, depth: Int) -> Bool {
        let line = lines[at]
        if line.indent >= 4 { return false }
        if Fence(line) != nil || heading(line) != nil || isRule(line) || Formula(lines, at) != nil { return true }
        if depth < deepest {
            if quoted(line) != nil { return true }
            if let marker = Marker(line), marker.number ?? 1 == 1, !line.dropFirst(marker.width).isBlank { return true }
        }
        return Table(lines, at) != nil
    }

    static func quoted(_ line: Line) -> Line? {
        guard line.indent < 4 else { return nil }
        var rest = line.unindented
        guard rest.popFirst() == ">" else { return nil }
        if rest.first == " " || rest.first == "\t" { rest.removeFirst() }
        return rest
    }

    static func heading(_ line: Line) -> (Int, [Character])? {
        guard line.indent < 4 else { return nil }
        let rest = line.trimmed, level = rest.prefix { $0 == "#" }.count
        guard 1...6 ~= level, rest.count == level || rest[rest.startIndex + level].isWhitespace else { return nil }
        var title = rest.dropFirst(level).trimmed
        let end = title.reversed().prefix { $0 == "#" }.count
        if end == title.count { title = [] } else if end > 0, title[title.endIndex - end - 1].isWhitespace { title = title.dropLast(end).trimmed }
        return (level, Array(title))
    }

    static func isRule(_ line: Line) -> Bool {
        guard line.indent < 4 else { return false }
        let marks = line.filter { !$0.isWhitespace }
        return marks.count >= 3 && "-*_".contains(marks[0]) && marks.allSatisfy { $0 == marks[0] }
    }

    static func underline(_ line: Line) -> Int? {
        let marks = line.trimmed
        guard line.indent < 4, let first = marks.first, first == "=" || first == "-", marks.allSatisfy({ $0 == first }) else { return nil }
        return first == "=" ? 1 : 2
    }

    /// "$$ … $$" or "\\[ … \\]" that starts a line and ends one.
    struct Formula {
        let block: Markdown.Block, end: Int

        init?(_ lines: [Line], _ at: Int) {
            let first = lines[at].unindented, open = Array(first.prefix(2))
            guard lines[at].indent < 4, open == ["$", "$"] || open == ["\\", "["] else { return nil }
            let close: [Character] = open[0] == "$" ? open : ["\\", "]"]
            var inside: [Character] = []
            for n in at..<lines.count {
                let line = n == at ? first.dropFirst(2) : lines[n].unindented
                if n > at, line.isBlank || line.starts(with: ["\\", "["]) { return nil }
                if line.contains("`") { return nil }
                if n > at { inside.append("\n") }
                guard let stop = MathSyntax.close(line, from: line.startIndex, close) else { inside += line; continue }
                let after = String(line[(stop + 2)...].trimmed)
                guard after.isEmpty || [".", ",", ";", ":"].contains(after) else { return nil }
                inside += line[..<stop]
                guard let tex = MathSyntax.display(inside[...], dollars: open[0] == "$") else { return nil }
                block = .math(tex + after, source: String(open + inside + close) + after)
                end = n + 1
                return
            }
            return nil
        }
    }

    struct Fence {
        let sign: Character, count: Int, indent: Int, language: String?

        init?(_ line: Line) {
            indent = line.indent
            let rest = line.unindented
            guard indent < 4, let first = rest.first, first == "`" || first == "~" else { return nil }
            sign = first
            count = rest.prefix { $0 == first }.count
            let info = rest.dropFirst(count).trimmed
            guard count >= 3, first == "~" || !info.contains("`") else { return nil }
            language = info.isEmpty ? nil : String(info.prefix { !$0.isWhitespace })
        }

        func closes(_ line: Line) -> Bool {
            let marks = line.trimmed
            return line.indent < 4 && marks.count >= count && marks.allSatisfy { $0 == sign }
        }
    }

    /// "- ", "* ", "+ ", "1. " or "1) ".
    struct Marker {
        let kind: Character, number: Int?, width: Int

        init?(_ line: Line) {
            let indent = line.indent, rest = line.unindented
            guard indent < 4, let first = rest.first else { return nil }
            var length = 1
            if "-*+".contains(first) { kind = first; number = nil } else {
                let digits = rest.prefix { $0.isASCII && $0.isNumber }
                guard 1...9 ~= digits.count, let end = rest.dropFirst(digits.count).first, end == "." || end == ")" else { return nil }
                kind = end; number = Int(String(digits)); length = digits.count + 1
            }
            let after = rest.dropFirst(length)
            guard after.first?.isWhitespace ?? true else { return nil }
            let space = after.prefix(while: \.isWhitespace).count
            // Five spaces or more: the item begins with code.
            width = indent + length + (after.isBlank || space > 4 ? 1 : space)
        }
    }

    struct Table {
        let block: Markdown.Block, end: Int

        init?(_ lines: [Line], _ at: Int) {
            guard at + 1 < lines.count, lines[at].indent < 4, lines[at + 1].indent < 4, lines[at].contains("|") else { return nil }
            let below = lines[at + 1].trimmed
            guard below.contains("-"), below.contains("|") || below.contains(":"), below.allSatisfy({ "|-: ".contains($0) }), !(below.first == "-" && below.dropFirst().first == " ") else { return nil }
            var columns: [Markdown.Column] = []
            for cell in Self.cells(below) {
                let dashes = cell.filter { $0 == "-" }.count, left = cell.first == ":", right = cell.last == ":"
                guard dashes > 0, cell.count == dashes + (left ? 1 : 0) + (right ? 1 : 0) else { return nil }
                columns.append(left && right ? .center : right ? .right : left ? .left : .plain)
            }
            let head = Self.cells(lines[at].trimmed)
            guard head.count == columns.count else { return nil }
            var rows: [[[Markdown.Run]]] = [], end = at + 2
            while end < lines.count, !lines[end].isBlank, lines[end].indent < 4, !Self.ends(lines[end]) {
                let cells = Self.cells(lines[end].trimmed)
                rows.append(columns.indices.map { $0 < cells.count ? InlineReader.read(cells[$0]) : [] })
                end += 1
            }
            block = .table(head: head.map { InlineReader.read($0) }, rows: rows, columns: columns)
            self.end = end
        }

        private static func ends(_ line: Line) -> Bool {
            Fence(line) != nil || heading(line) != nil || isRule(line) || quoted(line) != nil
                || Marker(line) != nil
        }

        private static func cells(_ line: Line) -> [[Character]] {
            var cells: [[Character]] = [[]], escaped = false
            let inMath = MathSyntax.bars(in: line)
            for (i, c) in zip(line.indices, line) {
                if c == "|", !inMath.contains(i) {
                    if escaped { cells[cells.count - 1].removeLast(); cells[cells.count - 1].append(c) } else { cells.append([]) }
                } else { cells[cells.count - 1].append(c) }
                escaped = c == "\\" && !escaped
            }
            if cells.count > 1, cells[0][...].isBlank { cells.removeFirst() }
            if cells.count > 1, cells.last![...].isBlank { cells.removeLast() }
            return cells.map { Array($0[...].trimmed) }
        }
    }
}

// MARK: Text

private struct InlineReader {
    static func read(_ text: [Character]) -> [Markdown.Run] {
        var reader = InlineReader(text: text)
        reader.scan()
        return TaskReferences.mark(reader.runs())
    }

    private struct Piece {
        var text: String, style: Markdown.Style = [], link: Markdown.Link? = nil, math: Markdown.Formula? = nil
        // A run of "*", "_" or "~" that may open or close.
        var sign: Character?, left = 0, length = 0, opens = false, closes = false
    }
    private struct Span { let from: Int, to: Int, style: Markdown.Style, link: Markdown.Link? }
    private struct Bracket { let piece: Int, at: Int; var live = true }

    let text: [Character]
    private var at = 0
    private var pieces: [Piece] = []
    private var spans: [Span] = []
    private var brackets: [Bracket] = []
    private var plain = ""
    /// Lengths of backtick runs that close nowhere. Keeps many of them cheap.
    private var unclosed: Set<Int> = []

    private init(text: [Character]) { self.text = Array(text[...].trimmed) }

    private mutating func flush() {
        if !plain.isEmpty { pieces.append(Piece(text: plain)); plain = "" }
    }

    private mutating func scan() {
        while at < text.count {
            let c = text[at]
            switch c {
            case "\n":
                while plain.last == " " { plain.removeLast() }
                plain.append("\n")
                at += 1
                while at < text.count, text[at] == " " || text[at] == "\t" { at += 1 }
            case "$", "\\":
                if let found = MathSyntax.at(text[...], at) {
                    flush()
                    pieces.append(Piece(text: String(text[at..<found.end]), math: .init(tex: found.tex, display: found.display)))
                    at = found.end
                    continue
                }
                if c == "$" { // "$$" that opens nothing is text as a whole
                    repeat { plain.append("$"); at += 1 } while at < text.count && text[at] == "$"
                    continue
                }
                let next = at + 1 < text.count ? text[at + 1] : " "
                if next == "\n" { at += 1 } // the line break follows
                else if next.isASCII, next.isPunctuation || next.isSymbol { plain.append(next); at += 2 }
                else { plain.append(c); at += 1 }
            case "`": code()
            case "*", "_", "~": delimiter(c)
            case "[":
                flush()
                brackets.append(Bracket(piece: pieces.count, at: at))
                pieces.append(Piece(text: "["))
                at += 1
            case "]": closeBracket()
            case "<":
                if let end = text[(at + 1)...].firstIndex(where: { "<> \n".contains($0) }), text[end] == ">",
                   let url = Self.web(String(text[(at + 1)..<end])) {
                    flush()
                    pieces.append(Piece(text: String(text[(at + 1)..<end]), link: .web(url)))
                    at = end + 1
                } else if let end = mail() { // its brackets are signs, not text
                    plain += String(text[(at + 1)..<end])
                    at = end + 1
                } else { plain.append(c); at += 1 }
            case "&":
                if let (sign, length) = entity() { plain.append(sign); at += length } else { plain.append(c); at += 1 }
            case "h", "H":
                if let end = address() {
                    flush()
                    let all = String(text[at..<end])
                    pieces.append(Piece(text: all, link: Self.web(all).map { .web($0) }))
                    at = end
                } else { plain.append(c); at += 1 }
            default: plain.append(c); at += 1
            }
        }
        flush()
        emphasize(from: 0)
    }

    private mutating func code() {
        let length = text[at...].prefix { $0 == "`" }.count
        var i = at + length
        if !unclosed.contains(length) {
            while i < text.count {
                guard text[i] == "`" else { i += 1; continue }
                let run = text[i...].prefix { $0 == "`" }.count
                if run == length {
                    var inside = text[(at + length)..<i].map { $0 == "\n" ? " " : $0 }[...]
                    if inside.first == " ", inside.last == " ", !inside.isBlank { inside = inside.dropFirst().dropLast() }
                    let all = String(inside), whole = String(inside.trimmed)
                    flush()
                    // A web address alone in backticks is a link too.
                    let url = whole.contains(where: \.isWhitespace) ? nil : Self.web(whole)
                    pieces.append(Piece(text: all, style: .code, link: url.map { .web($0) }))
                    at = i + run
                    return
                }
                i += run
            }
            unclosed.insert(length)
        }
        plain += String(repeating: "`", count: length)
        at += length
    }

    private mutating func delimiter(_ sign: Character) {
        let length = text[at...].prefix { $0 == sign }.count
        let before = at > 0 ? text[at - 1] : " ", after = at + length < text.count ? text[at + length] : " "
        at += length
        guard sign != "~" || length > 1 else { plain.append(sign); return }
        func mark(_ c: Character) -> Bool { c.isPunctuation || c.isSymbol }
        let left = !after.isWhitespace && (!mark(after) || before.isWhitespace || mark(before))
        let right = !before.isWhitespace && (!mark(before) || after.isWhitespace || mark(after))
        flush()
        pieces.append(Piece(text: "", sign: sign, left: length, length: length,
                            opens: left && (sign != "_" || !right || mark(before)), closes: right && (sign != "_" || !left || mark(after))))
    }

    /// Pair the signs after piece `from`, as CommonMark does it.
    private mutating func emphasize(from: Int) {
        struct Kind: Hashable { let sign: Character, opens: Bool, rest: Int }
        var open: [Int] = [], bottom: [Kind: Int] = [:]
        for closer in from..<pieces.count {
            guard let sign = pieces[closer].sign else { continue }
            if pieces[closer].closes {
                let kind = Kind(sign: sign, opens: pieces[closer].opens, rest: pieces[closer].length % 3)
                var look = open.count - 1
                while pieces[closer].left > 0, look >= 0, open[look] >= bottom[kind, default: from] {
                    let opener = open[look], a = pieces[opener], b = pieces[closer]
                    let odd = (a.closes || b.opens) && (a.length + b.length) % 3 == 0 && !(a.length % 3 == 0 && b.length % 3 == 0)
                    guard a.sign == sign, sign == "~" ? a.left > 1 && b.left > 1 : !odd else { look -= 1; continue }
                    let used = a.left > 1 && b.left > 1 ? 2 : 1
                    spans.append(Span(from: opener + 1, to: closer, style: sign == "~" ? .struck : used == 2 ? .bold : .italic, link: nil))
                    pieces[opener].left -= used
                    pieces[closer].left -= used
                    open.removeSubrange((look + 1)...)
                    if pieces[opener].left == 0 || sign == "~" && pieces[opener].left == 1 { open.removeLast(); look -= 1 }
                }
                if pieces[closer].left > 0 { bottom[kind] = closer }
            }
            if pieces[closer].opens, pieces[closer].left > 0 { open.append(closer) }
        }
        for i in from..<pieces.count {
            guard let sign = pieces[i].sign else { continue }
            pieces[i].text = String(repeating: sign, count: pieces[i].left)
            pieces[i].sign = nil
        }
    }

    private mutating func closeBracket() {
        guard let bracket = brackets.popLast(), bracket.live, let (target, end) = target(after: at + 1),
              // The page leaves these as they are written.
              !["javascript:", "vbscript:", "file:", "data:"].contains(where: target.lowercased().hasPrefix) else {
            plain.append("]"); at += 1
            return
        }
        flush()
        emphasize(from: bracket.piece + 1)
        pieces[bracket.piece].text = ""
        // Other targets stay text: a path or an odd scheme opens nothing here.
        if let url = Self.web(target) {
            spans.append(Span(from: bracket.piece + 1, to: pieces.count, style: [], link: .web(url)))
        }
        for i in brackets.indices { brackets[i].live = false } // no link in a link
        at = end
    }

    /// "(address "title")". Returns the address and where it ends.
    private func target(after start: Int) -> (String, Int)? {
        guard start < text.count, text[start] == "(" else { return nil }
        var i = start + 1, out = ""
        func skip() { while i < text.count, text[i].isWhitespace { i += 1 } }
        skip()
        if i < text.count, text[i] == "<" {
            i += 1
            while i < text.count, text[i] != ">" {
                if text[i] == "\n" || text[i] == "<" { return nil }
                out.append(text[i]); i += 1
            }
            i += 1
        } else {
            var depth = 0
            while i < text.count, !text[i].isWhitespace {
                var c = text[i]
                if c == "\\", i + 1 < text.count, text[i + 1].isASCII, text[i + 1].isPunctuation || text[i + 1].isSymbol { i += 1; c = text[i] }
                else if c == "(" { depth += 1; if depth > 32 { return nil } }
                else if c == ")" { if depth == 0 { break }; depth -= 1 }
                out.append(c); i += 1
            }
            if depth != 0 { return nil }
        }
        let gap = i
        skip()
        if i < text.count, i > gap, let close = ["\"": "\"", "'": "'", "(": ")"][text[i]] as Character? {
            i += 1
            let most = min(text.count, i + 1000)
            while i < most, text[i] != close { i += text[i] == "\\" ? 2 : 1 }
            i += 1
            skip()
        }
        return i < text.count && text[i] == ")" ? (out, i + 1) : nil
    }

    /// "&amp;", "&#8212;" or "&#x2014;", and how long it is.
    private func entity() -> (Character, Int)? {
        guard let end = text[at...].prefix(12).firstIndex(of: ";") else { return nil }
        let name = String(text[(at + 1)..<end]), length = end - at + 1
        if let sign = Self.entities[name] { return (sign, length) }
        guard name.first == "#" else { return nil }
        let isHex = name.dropFirst().first?.lowercased() == "x", digits = name.dropFirst(isHex ? 2 : 1)
        guard !digits.isEmpty, digits.count <= (isHex ? 6 : 7), digits.allSatisfy(\.isASCII), let code = UInt32(digits, radix: isHex ? 16 : 10) else { return nil }
        let isControl = code < 32 && ![9, 10, 13].contains(code) || 0x7F...0x9F ~= code
        return (isControl ? "\u{FFFD}" : Unicode.Scalar(code).map(Character.init) ?? "\u{FFFD}", length)
    }
    /// The ones that people write. Others stay as they are written.
    private static let entities: [String: Character] = [
        "amp": "&", "lt": "<", "gt": ">", "quot": "\"", "apos": "'", "nbsp": "\u{a0}", "ndash": "–", "mdash": "—", "hellip": "…", "bull": "•", "middot": "·",
        "larr": "←", "rarr": "→", "uarr": "↑", "darr": "↓", "harr": "↔", "times": "×", "divide": "÷", "plusmn": "±", "deg": "°", "le": "≤", "ge": "≥", "ne": "≠",
        "asymp": "≈", "infin": "∞", "micro": "µ", "euro": "€", "pound": "£", "copy": "©", "reg": "®", "trade": "™", "laquo": "«", "raquo": "»",
        "lsquo": "‘", "rsquo": "’", "ldquo": "“", "rdquo": "”", "check": "✓", "sect": "§", "para": "¶", "half": "½", "alpha": "α", "beta": "β", "pi": "π",
    ]

    /// Where "<name@host>" ends.
    private func mail() -> Int? {
        guard let end = text[(at + 1)...].prefix(200).firstIndex(where: { "<> \n".contains($0) }), text[end] == ">" else { return nil }
        let parts = text[(at + 1)..<end].split(separator: "@", omittingEmptySubsequences: false)
        guard parts.count == 2, !parts[0].isEmpty, !parts[1].isEmpty,
              parts[0].allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || ".!#$%&'*+/=?^_{|}~-".contains($0)) }),
              parts[1].allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "." || $0 == "-") }) else { return nil }
        return end
    }

    /// Where a bare web address that begins here ends.
    private func address() -> Int? {
        // "git+https://…" is another scheme.
        if at > 0, text[at - 1].isLetter || text[at - 1].isNumber || "_+-.".contains(text[at - 1]) { return nil }
        let head = String(text[at...].prefix(8)).lowercased()
        guard head.hasPrefix("http://") || head == "https://" else { return nil }
        let start = at + (head == "https://" ? 8 : 7)
        guard start < text.count, text[start].isLetter || text[start].isNumber || text[start] == "[" else { return nil }
        var end = start, open: [Character] = []
        let pairs: [Character: Character] = [")": "(", "]": "[", "}": "{"]
        scan: while end < text.count {
            let c = text[end]
            if c.isWhitespace || "<>`\"|“”„«»".contains(c) { break }
            if "([{".contains(c) { open.append(c) }
            if let other = pairs[c] {
                guard open.last == other else { break scan }
                open.removeLast()
            }
            end += 1
        }
        while end > start, ".,;:!?'*_~([{…".contains(text[end - 1]) { end -= 1 }
        return end > start ? end : nil
    }

    /// Only these open from a message.
    private static func web(_ text: String) -> URL? {
        let head = text.prefix(8).lowercased()
        guard head.hasPrefix("http://") || head.hasPrefix("https://"), let url = URL(string: text), url.host?.isEmpty == false else { return nil }
        return url
    }

    private func runs() -> [Markdown.Run] {
        // How many spans of each look cover a piece.
        var change = Array(repeating: [0, 0, 0], count: pieces.count + 1), links: [Int: Markdown.Link] = [:]
        let looks: [Markdown.Style] = [.bold, .italic, .struck]
        for span in spans {
            if let link = span.link { for i in span.from..<span.to { links[i] = link } }
            for (k, look) in looks.enumerated() where span.style.contains(look) { change[span.from][k] += 1; change[span.to][k] -= 1 }
        }
        var runs: [Markdown.Run] = [], cover = [0, 0, 0]
        for (i, piece) in pieces.enumerated() {
            for k in 0..<3 { cover[k] += change[i][k] }
            guard !piece.text.isEmpty else { continue }
            var style = piece.style
            for (k, look) in looks.enumerated() where cover[k] > 0 { style.insert(look) }
            let run = Markdown.Run(text: piece.text, style: style, link: links[i] ?? piece.link, math: piece.math)
            if run.math == nil, let last = runs.last, last.math == nil, last.style == run.style, last.link == run.link, !style.contains(.code), run.link == nil || links[i] != nil {
                runs[runs.count - 1].text += run.text
            } else { runs.append(run) }
        }
        return runs
    }
}

// MARK: Tasks

/// Which "#12" means a task. The rules and their reasons are in
/// web/src/markdown.js ("Which "#N" in a message are task references").
private struct TaskReferences {
    private static let others: Set<String> = ["pr", "prs", "pull", "pulls", "request", "requests", "issue", "issues", "message", "messages", "msg", "msgs",
                                              "commit", "commits", "color", "colour", "background", "fill", "stroke", "border"]
    private static func isLook(_ word: String) -> Bool {
        ["fill", "stroke", "outline", "background", "border"].contains(word) || word.hasPrefix("background-") || word.hasPrefix("border-")
            || word.hasSuffix("color") || word.hasSuffix("colour") || word.hasSuffix("shadow")
    }
    private static func inWord(_ c: Character) -> Bool {
        if c.isLetter || c.isNumber || c == "_" { return true }
        switch c.unicodeScalars.first!.properties.generalCategory {
        case .nonspacingMark, .spacingMark, .enclosingMark: return true
        default: return false
        }
    }

    private var before: Character = " ", beforeQuote: Character = " "
    private var word: String?
    private var list: (blocked: Bool, look: Bool)?
    private var look = false

    static func mark(_ runs: [Markdown.Run]) -> [Markdown.Run] {
        guard runs.contains(where: { $0.text.contains("#") }) else { return runs }
        var scan = TaskReferences(), out: [Markdown.Run] = []
        for run in runs {
            if run.math != nil {
                scan.other(run.text)
                out.append(run)
                continue
            }
            if run.style.contains(.code) {
                let text = run.text.trimmingCharacters(in: .whitespaces)
                var run = run
                if text.hasPrefix("#"), let id = number(text.dropFirst()) {
                    if scan.reference(run.text), run.link == nil { run.link = .task(id); run.text = text }
                } else { scan.other(run.text) }
                out.append(run)
                continue
            }
            let text = Array(run.text)
            var last = 0
            for (from, to, id) in scan.read(text) where run.link == nil {
                if from > last { out.append(.init(text: String(text[last..<from]), style: run.style)) }
                out.append(.init(text: String(text[from..<to]), style: run.style, link: .task(id)))
                last = to
            }
            if last < text.count { out.append(.init(text: String(text[last...]), style: run.style, link: run.link)) }
        }
        return out
    }

    private static func number(_ text: some StringProtocol) -> Int? {
        text.first != "0" && text.allSatisfy { $0.isASCII && $0.isNumber } ? Int(text) : nil
    }

    private mutating func see(_ text: some BidirectionalCollection<Character>) {
        guard let last = text.last else { return }
        if last == "\"" || last == "'" { beforeQuote = text.dropLast().last ?? before }
        before = last
    }

    private mutating func other(_ text: String) { list = nil; word = nil; see(text.isEmpty ? "x" : text) }

    private mutating func reference(_ text: String) -> Bool {
        let glued = Self.inWord(before) || "&/\\:.@-=?%+~$#".contains(before) || ("\"'".contains(before) && "=:".contains(beforeQuote))
        let now = list ?? (look || word.map(Self.others.contains) == true, look)
        list = now
        word = nil
        see(text)
        return !glued && !now.blocked
    }

    private mutating func read(_ text: [Character]) -> [(Int, Int, Int)] {
        var found: [(Int, Int, Int)] = [], i = 0
        while i < text.count {
            let c = text[i]
            var end = i + 1
            if c == "#", end < text.count, text[end].isASCII, text[end].isNumber {
                while end < text.count, text[end].isASCII, text[end].isNumber { end += 1 }
                let next = end < text.count ? text[end] : " ", later = end + 1 < text.count ? text[end + 1] : " "
                let all = String(text[i..<end])
                if !Self.inWord(next), next != "#", !(next == "." && later.isASCII && later.isNumber), let id = Self.number(all.dropFirst()) {
                    if reference(all) { found.append((i, end, id)) }
                } else { list = nil; word = nil; see(all) }
            } else if c == "\n" {
                look = false
                if list?.look == true { list = nil }
                see("\n")
            } else if c.isWhitespace { see([c]) }
            else if Self.inWord(c) {
                while end < text.count, Self.inWord(text[end]) || text[end] == "-" { end += 1 }
                let all = String(text[i..<end]).lowercased()
                if list == nil || all != "and" && all != "or" { list = nil; word = all }
                see(all)
            } else {
                if c == ":" || c == "=", let word, Self.isLook(word) { look = true } else if c == ";" || c == "}" { look = false }
                if !(list != nil && ",&/".contains(c)), !":=([".contains(c) { list = nil; word = nil }
                see([c])
            }
            i = end
        }
        return found
    }
}
