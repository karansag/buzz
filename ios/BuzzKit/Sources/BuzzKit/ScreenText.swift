import Foundation

/// An agent's terminal, as lines of styled text. The hub sends the terminal's
/// own colour codes; every other code (cursor moves, titles, links) is dropped.
public struct ScreenText: Hashable, Sendable {
    public var lines: [[Run]]

    public var plain: String { lines.map { $0.map(\.text).joined() }.joined(separator: "\n") }

    public struct Run: Hashable, Sendable {
        public var text: String
        public var style: Style
    }

    public struct Style: Hashable, Sendable {
        public var foreground: Color?
        public var background: Color?
        public var bold = false, dim = false, italic = false, underline = false, strikethrough = false
        /// Foreground and background change places.
        public var reverse = false

        public init() {}
    }

    public enum Color: Hashable, Sendable {
        /// One of the terminal's 16 named colours: black, red, green, yellow,
        /// blue, magenta, cyan, white, then the same eight bright.
        case named(Int)
        case rgb(UInt8, UInt8, UInt8)
    }

    public init(_ input: String) {
        var parser = Parser()
        parser.read(input)
        lines = parser.lines
        while lines.last?.isEmpty == true { lines.removeLast() }
    }
}

extension ScreenText {
    private struct Parser {
        var lines: [[Run]] = [[]]
        var style = Style()

        mutating func read(_ input: String) {
            let all = Array(input.unicodeScalars)
            var text = String.UnicodeScalarView()
            var i = 0
            while i < all.count {
                switch all[i] {
                case "\u{1b}":
                    flush(&text)
                    i = escape(all, i + 1)
                    continue
                case "\n":
                    flush(&text)
                    trimLine()
                    lines.append([])
                case "\r": break
                default: text.append(all[i])
                }
                i += 1
            }
            flush(&text)
            trimLine()
        }

        private mutating func flush(_ text: inout String.UnicodeScalarView) {
            guard !text.isEmpty else { return }
            let last = lines.count - 1
            if let run = lines[last].last, run.style == style {
                lines[last][lines[last].count - 1].text += String(text)
            } else {
                lines[last].append(Run(text: String(text), style: style))
            }
            text = .init()
        }

        /// Spaces at the end of a line say nothing, unless they have a colour.
        private mutating func trimLine() {
            let last = lines.count - 1
            while var run = lines[last].last, run.style.background == nil, !run.style.reverse, !run.style.underline {
                while run.text.last == " " { run.text.removeLast() }
                lines[last].removeLast()
                if !run.text.isEmpty {
                    lines[last].append(run)
                    break
                }
            }
        }

        /// Read the code after ESC at `start`; return where the text goes on.
        private mutating func escape(_ all: [Unicode.Scalar], _ start: Int) -> Int {
            guard start < all.count else { return start }
            var i = start + 1
            switch all[start] {
            case "[":
                while i < all.count, (0x20...0x3f).contains(all[i].value) { i += 1 }
                guard i < all.count, (0x40...0x7e).contains(all[i].value) else { return i }
                if all[i] == "m" {
                    var parameters = String.UnicodeScalarView()
                    parameters.append(contentsOf: all[(start + 1)..<i])
                    let text = String(parameters)
                    if text.allSatisfy({ $0.isASCII && $0.isNumber || $0 == ";" || $0 == ":" }) { apply(text) }
                }
                return i + 1
            case "]":
                // A title or a link: up to BEL or ESC \.
                while i < all.count, all[i] != "\u{07}", all[i] != "\u{1b}" { i += 1 }
                guard i < all.count else { return i }
                if all[i] == "\u{07}" { return i + 1 }
                return i + 1 < all.count && all[i + 1] == "\\" ? i + 2 : i
            case let c where (0x40...0x5f).contains(c.value): return i
            default: return start
            }
        }

        private mutating func apply(_ parameters: String) {
            // A style with colons is one group: 4:2 is a double underline.
            let groups = parameters.split(separator: ";", omittingEmptySubsequences: false)
                .map { $0.split(separator: ":", omittingEmptySubsequences: false).map { Int($0) ?? 0 } }
            var i = 0
            while i < groups.count {
                let code = groups[i][0]
                var values = Array(groups[i].dropFirst())
                i += 1
                if code == 38 || code == 48 || code == 58 {
                    if values.isEmpty {
                        let size = i < groups.count ? [5: 2, 2: 4][groups[i][0]] ?? 0 : 0
                        values = groups[i..<min(i + size, groups.count)].map { $0[0] }
                        i += values.count
                    } else if values[0] == 2, values.count >= 5 {
                        values.remove(at: 1) // the colour space's number
                    }
                }
                set(code, values)
            }
        }

        private mutating func set(_ code: Int, _ values: [Int]) {
            switch code {
            case 0: style = Style()
            case 1: style.bold = true
            case 2: style.dim = true
            case 3: style.italic = true
            case 4: style.underline = values.first != 0
            case 7: style.reverse = true
            case 9: style.strikethrough = true
            case 22: (style.bold, style.dim) = (false, false)
            case 23: style.italic = false
            case 24: style.underline = false
            case 27: style.reverse = false
            case 29: style.strikethrough = false
            case 30...37: style.foreground = .named(code - 30)
            case 90...97: style.foreground = .named(code - 82)
            case 40...47: style.background = .named(code - 40)
            case 100...107: style.background = .named(code - 92)
            case 39: style.foreground = nil
            case 49: style.background = nil
            case 38: style.foreground = color(values) ?? style.foreground
            case 48: style.background = color(values) ?? style.background
            default: break
            }
        }

        private func color(_ values: [Int]) -> Color? {
            let bytes = values.dropFirst().compactMap(UInt8.init(exactly:))
            if values.first == 2, bytes.count == 3 { return .rgb(bytes[0], bytes[1], bytes[2]) }
            guard values.first == 5, let n = bytes.first.map(Int.init) else { return nil }
            // xterm's 256 colours: 16 named, a cube of 6 x 6 x 6, 24 greys.
            if n < 16 { return .named(n) }
            if n < 232 {
                let steps: [UInt8] = [0, 95, 135, 175, 215, 255], c = n - 16
                return .rgb(steps[c / 36], steps[c / 6 % 6], steps[c % 6])
            }
            let grey = UInt8(8 + (n - 232) * 10)
            return .rgb(grey, grey, grey)
        }
    }
}
