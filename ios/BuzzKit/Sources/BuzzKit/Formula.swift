import Foundation

extension Markdown.Formula {
    public init(tex: String) { self.init(tex: tex, display: true) }

    /// What the app may give to its drawing library, or nil: then the app shows
    /// how the formula was written. Anyone who can write a message can write a
    /// formula, so it must not be able to end the app or keep it busy.
    public var drawable: String? {
        // Nesting and a row of accents take stack and time by their length.
        guard tex.unicodeScalars.count <= 300 else { return nil }
        // The library loses a sign that is written as two, such as "=" and a slash.
        let text = tex.precomposedStringWithCanonicalMapping.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        // It drops a letter with a loose accent, for which there is no single sign.
        guard !text.contains(where: { !$0.isWhitespace && $0.unicodeScalars.count > 1 }) else { return nil }
        var rest = text[...]
        while let next = rest.popFirst() {
            if next == "\\" {
                // The library reads a name in the same way.
                let name = rest.prefix { $0.isLowercase || $0.isUppercase || $0 == "*" }
                if Self.freeSizes.contains(name.replacing("*", with: "").description) { return nil }
                rest = name.isEmpty ? rest.dropFirst() : rest[name.endIndex...]
            } else if "%#$".contains(next) {
                return nil // The library drops it without a word.
            }
        }
        return text
    }

    /// Commands that take a size of any number.
    private static let freeSizes: Set<String> = ["rule", "raise", "lower", "raisebox", "bbox", "enclose"]
}

extension Markdown {
    /// How many formulas there are. An app does not draw hundreds for one message.
    public var formulas: Int { Self.formulas(in: blocks) }

    private static func formulas(in blocks: [Block]) -> Int {
        func count(_ runs: [Run]) -> Int { runs.count { $0.math != nil } }
        return blocks.reduce(0) { sum, block in
            switch block {
            case .paragraph(let runs), .heading(_, let runs): sum + count(runs)
            case .quote(let inside): sum + formulas(in: inside)
            case .list(let items, _): sum + items.reduce(0) { $0 + formulas(in: $1) }
            case .table(let head, let rows, _): sum + ([head] + rows).joined().reduce(0) { $0 + count($1) }
            case .math: sum + 1
            case .code, .rule: sum
            }
        }
    }
}
