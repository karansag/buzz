import Foundation

/// Where LaTeX math stands in a message. The same rules as the web page; their
/// reasons are in web/src/math-syntax.js. Most dollar signs are money or shell text.
enum MathSyntax {
    typealias Text = ArraySlice<Character>
    struct Found { let tex: String, end: Int, display: Bool }

    private static func inWord(_ c: Character) -> Bool { c.isLetter || c.isNumber || c == "_" }
    private static func isMathy(_ text: Text) -> Bool { text.contains { "\\^_={}<>+*".contains($0) } }
    private static func wordCount(_ text: Text) -> Int {
        text.split { !$0.isLetter && !$0.isNumber }.count { $0.count > 1 && $0.allSatisfy(\.isLetter) }
    }

    /// The next `close` that no backslash escapes. A code span or another
    /// opening sign in between ends the search.
    static func close(_ src: Text, from: Int, _ close: [Character]) -> Int? {
        var i = from
        while i < src.endIndex {
            if src[i...].starts(with: close) { return i }
            if src[i] == "`" { return nil }
            if src[i] == "\\" {
                if close[0] == "\\", i + 1 < src.endIndex, src[i + 1] == "(" || src[i + 1] == "[" { return nil }
                i += 1
            }
            i += 1
        }
        return nil
    }

    private static func isNotMath(_ tex: Text) -> Bool {
        if tex.contains("\"") || tex.first == "?" || tex.first == "*" || tex.allSatisfy({ $0.isWhitespace || ".…|".contains($0) }) { return true }
        // Bars that belong to no formula: "a$|b$".
        guard tex.count(where: { $0 == "|" }) % 2 == 1, !isMathy(tex) else { return false }
        guard let open = tex.firstIndex(of: "("), let last = tex.lastIndex(of: ")"), open < last else { return true }
        return !tex[open...last].contains("|")
    }

    /// The text between "$$" or "\[" and its close, or nil when it is no math.
    static func display(_ text: Text, dollars: Bool) -> String? {
        let loose = dollars && (text.first?.isWhitespace == true || text.last?.isWhitespace == true)
        if isNotMath(text) || !isMathy(text) && wordCount(text) >= (loose ? 1 : 2) { return nil }
        let tex = String(text).trimmingCharacters(in: .whitespacesAndNewlines)
        return tex.isEmpty ? nil : tex
    }

    private static func looksLikeMath(_ tex: Text, after: Character?) -> Bool {
        if isNotMath(tex) { return false }
        let mathy = isMathy(tex)
        if !mathy, tex.first!.isASCII, tex.first!.isNumber { // "$5 and 6$"
            var rest = tex.drop { $0.isASCII && $0.isNumber || $0 == "." || $0 == "," }
            if let unit = rest.first, "kKmMbB".contains(unit) { rest.removeFirst() }
            let next = rest.drop(while: \.isWhitespace)
            if next.startIndex > rest.startIndex, let first = next.first,
               "-–—".contains(first) || first.isLetter && next.dropFirst().first?.isLetter == true { return false }
        }
        if let after, after == "{" || after == "(" { // "${A}/${B}", "$(a)/$(b)"
            if tex.first == "(" { return false }
            if tex.first == "{" {
                let name = tex.dropFirst().prefix { $0.isASCII && inWord($0) }
                if !name.isEmpty, name.endIndex < tex.endIndex, tex[name.endIndex] == "}" { return false }
            }
        }
        let name = tex.prefix { $0.isASCII && ($0.isUppercase || $0.isNumber || $0 == "_") } // "$MY_VAR ..."
        if name.first?.isLetter == true, let bar = name.firstIndex(of: "_"), name.endIndex - bar > 2 { return false }
        if "=/:(".contains(tex.last!) { return false } // "$A=$?", "$HOME/$"
        return mathy || wordCount(tex) < 2
    }

    /// The formula that starts at `at`. Its line starts at `start` or later.
    static func at(_ src: Text, _ at: Int, start: Int? = nil) -> Found? {
        guard at + 1 < src.endIndex, src[at] == "$" || src[at] == "\\" else { return nil }
        let before = at > (start ?? src.startIndex) ? src[at - 1] : nil, next = src[at + 1]
        let pair: [Character]? = src[at] == "$" ? (next == "$" ? ["$", "$"] : nil) : next == "(" ? ["\\", ")"] : next == "[" ? ["\\", "]"] : nil
        if let pair {
            if pair[0] == "$", before == "$" || at + 2 < src.endIndex && src[at + 2] == "$" { return nil }
            guard let end = close(src, from: at + 2, pair), let tex = display(src[(at + 2)..<end], dollars: pair[0] == "$") else { return nil }
            return Found(tex: tex, end: end + 2, display: pair[1] != ")")
        }
        guard src[at] == "$", before != "$", before.map(inWord) != true, !next.isWhitespace, let end = close(src, from: at + 1, ["$"]) else { return nil }
        let after = end + 1 < src.endIndex ? src[end + 1] : nil
        if end == at + 1 || src[end - 1].isWhitespace || after == "$" || after.map(inWord) == true { return nil }
        let tex = src[(at + 1)..<end]
        return looksLikeMath(tex, after: after) ? Found(tex: String(tex), end: end + 1, display: false) : nil
    }

    /// The bars of a line that stand in a formula: a table is not split there.
    static func bars(in line: Text) -> Set<Int> {
        guard line.contains("|"), line.contains(where: { $0 == "$" || $0 == "\\" }) else { return [] }
        var bars: Set<Int> = [], i = line.startIndex
        while i < line.endIndex {
            if line[i] == "`" {
                let run = Array(line[i...].prefix { $0 == "`" })
                var end = i + run.count
                while end < line.endIndex, !line[end...].starts(with: run) { end += 1 }
                i = end < line.endIndex ? end + run.count : i + run.count
            } else if let found = at(line, i) {
                if found.end - i > 2 { for k in i..<found.end where line[k] == "|" && line[k - 1] != "\\" { bars.insert(k) } }
                i = found.end
            } else { i += line[i] == "\\" ? 2 : 1 }
        }
        return bars
    }

    /// LaTeX commands that begin with "\n". Their backslash stays.
    private static let commands: Set<String> = ["nabla", "natural", "ncong", "ne", "nearrow", "neg", "neq", "newline", "nexists", "ngeq", "ngtr", "ni", "nleq", "nless",
                                                "nmid", "nobreak", "nolimits", "nonumber", "not", "notin", "nparallel", "nprec", "nrightarrow", "nRightarrow",
                                                "nleftarrow", "nLeftarrow", "nsim", "nsubseteq", "nsucc", "nsupseteq", "nu", "nwarrow"]
    static func isCommand(_ src: Text, at: Int) -> Bool {
        commands.contains(String(src[(at + 1)...].prefix(16).prefix { $0.isASCII && $0.isLetter }))
    }
}
