import Foundation
import Testing
@testable import BuzzKit

/// The rules of the web page (web/test/markdown.test.js, newlines.test.js).
@Suite struct MarkdownTests {
    private func run(_ text: String, _ style: Markdown.Style = [], _ link: Markdown.Link? = nil) -> Markdown.Run { .init(text: text, style: style, link: link) }
    private func web(_ address: String) -> Markdown.Link { .web(URL(string: address)!) }
    private func line(_ text: String) -> [Markdown.Run] {
        guard case .paragraph(let runs)? = Markdown(text).blocks.first else { return [] }
        return runs
    }
    private func tasks(_ text: String) -> [Int] {
        func all(_ blocks: [Markdown.Block]) -> [Markdown.Run] {
            blocks.flatMap { block -> [Markdown.Run] in
                switch block {
                case .paragraph(let runs), .heading(_, let runs): runs
                case .quote(let inside): all(inside)
                case .list(let items, _): items.flatMap(all)
                case .table(let head, let rows, _): head.flatMap { $0 } + rows.flatMap { $0.flatMap { $0 } }
                case .code, .math, .rule: []
                }
            }
        }
        return all(Markdown(text).blocks).compactMap { if case .task(let id)? = $0.link { id } else { nil } }
    }

    @Test func looks() {
        #expect(line("a **b *c* d** ~~e~~ `f*g*`") == [run("a "), run("b ", .bold), run("c", [.bold, .italic]), run(" d", .bold), run(" "),
                                                       run("e", .struck), run(" "), run("f*g*", .code)])
        #expect(line("snake_case_name 2*3*4 a * b") == [run("snake_case_name 2"), run("3", .italic), run("4 a * b")])
        #expect(line("***all*** **open \\*x\\*") == [run("all", [.bold, .italic]), run(" **open *x*")])
        #expect(line("one\ntwo  \nthree\\\nfour").plain == "one\ntwo\nthree\nfour")
        #expect(line("``a ` b`` and ` alone") == [run("a ` b", .code), run(" and ` alone")])
        #expect(line("<b>hi</b> &lt;i&gt; &amp;x").plain == "<b>hi</b> <i> &x")
    }

    @Test func links() {
        let url = "https://stoat.example/a_b_c?x=1"
        #expect(line("See \(url).") == [run("See "), run(url, [], web(url)), run(".")])
        #expect(line("(\(url)) **\(url)**") == [run("("), run(url, [], web(url)), run(") "), run(url, .bold, web(url))])
        #expect(line("https://a.example/x_(y)") == [run("https://a.example/x_(y)", [], web("https://a.example/x_(y)"))])
        #expect(line("[the **plan**](\(url) \"title\")") == [run("the ", [], web(url)), run("plan", .bold, web(url))])
        #expect(line("`\(url)`") == [run(url, .code, web(url))])
        #expect(line("<\(url)>") == [run(url, [], web(url))])
        #expect(line("by Otter <otter@stoat.example>, <x@y z>").plain == "by Otter otter@stoat.example, <x@y z>")
        #expect(line("“\(url)”")[1] == run(url, [], web(url)))
        #expect(line("[x](file:///etc/hosts)").plain == "[x](file:///etc/hosts)")
        #expect(line("![picture](\(url))") == [run("!"), run("picture", [], web(url))])
        for text in ["`curl \(url)`", "[x](javascript:alert(1))", "[x](mailto:otter@stoat.example)", "[x](buzz-task:4)", "[x](tel:12)", "git+https://a.example/b.git", "[x](file:///etc/hosts)", "[x](docs/plan.md)", "`ftp://a.example/b`",
                     "main.py", "otter@stoat.example", "https://", "xhttps://a.example", "http://<host>/", "[x] (y)", "[x](y"] {
            #expect(line(text).allSatisfy { $0.link == nil }, "\(text)")
        }
    }

    @Test func blocks() {
        #expect(Markdown("# One ##\ntext\n\nTwo\n---\n***\nend").blocks == [
            .heading(1, [run("One")]), .paragraph([run("text")]), .heading(2, [run("Two")]), .rule, .paragraph([run("end")])])
        #expect(Markdown("Run:\n```make x\nall:\n\tcc a.c\n\n```\n~~~\nopen").blocks == [
            .paragraph([run("Run:")]), .code("all:\n\tcc a.c\n", language: "make"), .code("open", language: nil)])
        #expect(Markdown("a\n\n    code\n\n      more\n\nb").blocks == [.paragraph([run("a")]), .code("code\n\n  more", language: nil), .paragraph([run("b")])])
        #expect(Markdown("> a\nb\n> - c\n\nd").blocks == [
            .quote([.paragraph([run("a\nb")]), .list([[.paragraph([run("c")])]], start: nil)]), .paragraph([run("d")])])
        #expect(Markdown("").blocks.isEmpty && Markdown(" \n\n").blocks.isEmpty)
    }

    @Test func lists() {
        #expect(Markdown("Do:\n- a\n  - b\n    more\n- c\n\n  d\n* e").blocks == [
            .paragraph([run("Do:")]),
            .list([[.paragraph([run("a")]), .list([[.paragraph([run("b\nmore")])]], start: nil)], [.paragraph([run("c")]), .paragraph([run("d")])]], start: nil),
            .list([[.paragraph([run("e")])]], start: nil)])
        #expect(Markdown("3. a\n4. b\nstill b\n\n5. ```\n   x\n   ```").blocks == [
            .list([[.paragraph([run("a")])], [.paragraph([run("b\nstill b")])], [.code("x", language: nil)]], start: 3)])
        // A year at the start of a line is no list.
        #expect(Markdown("It was\n2027. A new year").blocks == [.paragraph([run("It was\n2027. A new year")])])
    }

    @Test func tables() {
        #expect(Markdown("Sums:\n| Day | Sum |\n|---|--:|\n| a\\|b | **1** |\n| c |\nend | x | y\n\nafter").blocks == [
            .paragraph([run("Sums:")]),
            .table(head: [[run("Day")], [run("Sum")]], rows: [[[run("a|b")], [run("1", .bold)]], [[run("c")], []], [[run("end")], [run("x")]]], columns: [.plain, .right]),
            .paragraph([run("after")])])
        #expect(Markdown("a | b\n--- | ---").blocks == [.table(head: [[run("a")], [run("b")]], rows: [], columns: [.plain, .plain])])
        #expect(Markdown("a | b\n---").blocks == [.heading(2, [run("a | b")])])
    }

    @Test func formulas() {
        #expect(line("so $\\beta=0.5$ now") == [run("so "), .init(text: "$\\beta=0.5$", math: .init(tex: "\\beta=0.5", display: false)), run(" now")])
        #expect(Markdown("$$\nx\n$$").blocks == [.math("x", source: "$$\nx\n$$")])
        #expect(line("$5 and $10") == [run("$5 and $10")])
    }

    @Test func oneLineOfWords() {
        #expect(Markdown("## Done\n**All** `42` [files](https://a.example)\nmoved.\n- a\n\n|x|y|\n|-|-|\n|1|2|\n***").line == "Done All 42 files moved. a x y 1 2")
    }

    @Test func newLinesFromTheShell() {
        #expect(Markdown("first:\\n\\nsecond\\nthird").blocks == [.paragraph([run("first:")]), .paragraph([run("second\nthird")])])
        #expect(shellNewlines("Prompt:\n'a\\nb'") == "Prompt:\n'a\\nb'")
        #expect(shellNewlines("run `printf 'a\\nb'`\\nthen") == "run `printf 'a\\nb'`\nthen")
        #expect(shellNewlines("C:\\\\new") == "C:\\\\new")
        #expect(Markdown("a\r\nb").blocks == [.paragraph([run("a\nb")])])
    }

    @Test func tasksByTheirContext() {
        for (text, ids) in ["#14": [14], "tasks #14, #15 and #16": [14, 15, 16], "(#14). **#15**": [14, 15], "`#14`": [14], "**task** #12, _#13_": [12, 13],
                            "PR #12 and task #13": [13], "issue #3. Then #12": [12], "tasks #12,\n#13": [12, 13], "x = #12": [12], "😀 #12": [12],
                            "border: 1px solid #333; see #12": [12], "color: #333\n#12 is done": [12], "| a |\n|---|\n| #12 |": [12]] {
            #expect(tasks(text) == ids, "\(text)")
        }
        for text in ["marten#13", "owner/repo#12", "PR #12", "PRs #12, #13 and #14", "**PR** #12", "PR `#12`", "pull request #12", "issues [#3, #12]",
                     "message #8", "messages #12,\n#13", "```\n#14\n```", "`task #14`", "https://a.example/#14", "[see #14](https://a.example/b)",
                     "#fff #1a2b3c", "color: #333", "fill=\"#333\"", "a#1b", "#1st", "#14.5", "#014", "/path?q=#12", "é#12", "#12é", "版本#12", "PR = #12", "50%#12"] {
            #expect(tasks(text).isEmpty, "\(text)")
        }
        #expect(line("see #12.") == [run("see "), run("#12", [], .task(12)), run(".")])
    }

    /// Texts that a careless reader needs minutes for.
    @Test func hostileTextsAreCheap() {
        let many = 1500
        for text in ["<", "[", "[a](", "[a](b \"", "`a``", "*a ", "*a_ ", "~~a ", "http://(", "http://x:y", "> ", "- ", "- a\nb\n", "$5 ", "$x ", "$$ a\n", "\\( ", "\\[ a\n", "$$ $", "\\(x ", "| $a|b ", "|a|\n", "#1, ", "\\", "- \n"] {
            let start = ContinuousClock.now
            _ = Markdown(String(repeating: text, count: many))
            #expect(start.duration(to: .now) < .seconds(4), "\(text)")
        }
    }
}
