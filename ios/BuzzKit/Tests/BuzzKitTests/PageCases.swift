import Foundation
import Testing
@testable import BuzzKit

/// Every text that the web page's own Markdown tests render, and what the page
/// makes of it. `npm run app-cases` writes page-cases.json; npm test fails when
/// it is out of date.
@Suite struct PageCases {
    @Test func theAppReadsATextAsThePageDoes() throws {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appending(path: "page-cases.json")
        let cases = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [[String: Any]])
        #expect(cases.count > 200)
        for one in cases {
            let text = try #require(one["text"] as? String)
            let page = try sorted(#require(one["page"])), app = try sorted(structure(Markdown(text).blocks))
            #expect(page == app, "\(text)")
        }
    }

    private func sorted(_ value: Any) throws -> String { String(decoding: try JSONSerialization.data(withJSONObject: value, options: .withoutEscapingSlashes), as: UTF8.self) }
}

/// The same form as `structure` in web/test/app-cases.js.
func structure(_ blocks: [Markdown.Block]) -> [Any] {
    func runs(_ all: [Markdown.Run]) -> [[String]] {
        var out: [[String]] = []
        for run in all {
            let looks = [(Markdown.Style.bold, "bold"), (.italic, "italic"), (.struck, "struck"), (.code, "code")].filter { run.style.contains($0.0) }.map(\.1)
            let link = switch run.link { case .web?: "web"; case .task(let id)?: "#\(id)"; case nil: "" }
            let one = [run.text, looks.joined(separator: " "), link, run.math.map { ($0.display ? "display " : "") + $0.tex } ?? ""]
            if let last = out.last, one[3].isEmpty, last[3].isEmpty, last[1] == one[1], last[2] == one[2] { out[out.count - 1][0] += one[0] } else { out.append(one) }
        }
        return out
    }
    return blocks.map { block -> [Any] in
        switch block {
        case .paragraph(let all): ["text", runs(all)]
        case .heading(let level, let all): ["h\(level)", runs(all)]
        case .code(let text, let language): ["code", language ?? "", text]
        case .math(let tex, let source): ["math", tex, source]
        case .quote(let inside): ["quote", structure(inside)]
        case .rule: ["rule"]
        case .list(let items, let start): ["list", start as Any? ?? NSNull(), items.map(structure)]
        case .table(let head, let rows, let columns): ["table", columns.map { "\($0)" }, head.map(runs), rows.map { $0.map(runs) }]
        }
    }
}
