import JavaScriptCore
import SwiftUI

/// The colours of a code block: CodeColors.js is the page's highlight.js
/// (../../code-colors.js). It gets the code as text and gives back text.
actor CodeColors {
    static let shared = CodeColors()

    struct Part: Sendable {
        let text: String
        let look: String
    }

    /// Longer code stays plain: it would take long on a phone. Some rules need
    /// seconds for one very long line.
    private static let longest = 30_000, longestLine = 1000
    private var known: [String: [Part]?] = [:]
    private lazy var colors: JSValue? = {
        guard let file = Bundle.main.url(forResource: "CodeColors", withExtension: "js"),
              let source = try? String(contentsOf: file, encoding: .utf8), let context = JSContext() else {
            assertionFailure("CodeColors.js is missing")
            return nil
        }
        context.evaluateScript(source)
        return context.evaluateScript("buzz.codeColors")
    }()

    /// Nil: the page shows this code without colours.
    func parts(of code: String, language: String?) -> [Part]? {
        guard code.utf8.count <= Self.longest, code.utf8.split(separator: 10).allSatisfy({ $0.count <= Self.longestLine }) else { return nil }
        let key = (language ?? "") + "\n" + code
        if let parts = known[key] { return parts }
        var parts: [Part]?
        if let all = colors?.call(withArguments: [code, language ?? ""])?.toArray() as? [String], all.count % 2 == 0 {
            let found = stride(from: 0, to: all.count, by: 2).map { Part(text: all[$0], look: all[$0 + 1]) }
            // Never other text than the message has.
            if found.map(\.text).joined() == code { parts = found }
        }
        if known.count > 500 { known = [:] }
        known[key] = .some(parts)
        return parts
    }
}

extension BuzzTheme {
    func colored(_ parts: [CodeColors.Part]) -> AttributedString {
        var all = AttributedString()
        for part in parts {
            var text = AttributedString(part.text)
            switch part.look {
            case "comment": text.foregroundColor = textDim; text.inlinePresentationIntent = .emphasized
            case "keyword": text.foregroundColor = codeKeyword
            case "string": text.foregroundColor = ok
            case "number": text.foregroundColor = codeNumber
            case "title": text.foregroundColor = accent
            case "attr": text.foregroundColor = codeAttr
            case "meta": text.foregroundColor = codeMeta
            case "addition": text.foregroundColor = codeAdd; text.backgroundColor = ok.opacity(0.12)
            case "deletion": text.foregroundColor = codeDel; text.backgroundColor = alert.opacity(0.12)
            default: break
            }
            all.append(text)
        }
        return all
    }
}
