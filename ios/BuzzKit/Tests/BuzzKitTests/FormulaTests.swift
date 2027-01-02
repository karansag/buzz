import Testing
@testable import BuzzKit

@Suite struct FormulaTests {
    private func drawable(_ tex: String) -> String? { Markdown.Formula(tex: tex).drawable }

    @Test(arguments: [#"\left(\rule{1em}{999em}\right)"#, #"\rule{99999999em}{9999999em}"#, #"x\raise 3em y"#, #"\lower{2em}{x}"#, #"\raisebox{9999em}{x}"#,
                      #"\bbox[9999em]{x}"#, #"\enclose{circle}{x}"#, #"\\\rule{1em}{1em}"#, #"\rule*{1em}{1em}"#])
    func noFreeSizes(_ tex: String) { #expect(drawable(tex) == nil) }

    /// "\\rule" is a line break and a word; "\lowercase" is another command.
    @Test(arguments: [#"a \\rule"#, #"\lowercase{x}"#, #"\frac{1}{2}"#, ##"50\% \# \$ \\ x"##, "rule"])
    func othersPass(_ tex: String) { #expect(drawable(tex) == tex) }

    @Test(arguments: ["50%", "a # b", "a $ b", #"\\% x"#, "", " \n "])
    func nothingIsLost(_ tex: String) { #expect(drawable(tex) == nil) }

    @Test func length() {
        #expect(drawable(String(repeating: "x", count: 300)) != nil && drawable(String(repeating: "x", count: 301)) == nil)
        #expect(drawable(String(repeating: #"\hat"#, count: 76)) == nil)
        #expect(drawable("x" + String(repeating: "\u{301}", count: 300)) == nil) // one letter on the screen
    }

    /// The sample of the UI test uses these; each has to arrive as a formula.
    @Test(arguments: [#"\left(\rule{1em}{999em}\right)"#, #"\Huge\begin{matrix}a\\a\end{matrix}"#, String(repeating: "y", count: 301), #"z = \text{雨}"#,
                      "a=\u{338}b", String(repeating: #"\sqrt{"#, count: 25) + "q" + String(repeating: "}", count: 25), String(repeating: #"\hat"#, count: 74) + " h"])
    func itIsAFormula(_ tex: String) { #expect(Markdown("$$\(tex)$$").blocks == [.math(tex, source: "$$\(tex)$$")]) }

    @Test(arguments: ["x\u{304} + y", "q\u{307}", "p\u{302}=1"])
    func noLetterIsLost(_ tex: String) { #expect(drawable(tex) == nil) }

    @Test(arguments: ["é", "e\u{301}", "ü", "𝛼", "a\r\nb"])
    func lettersPass(_ tex: String) { #expect(drawable(tex) != nil) }

    @Test func counted() {
        #expect(Markdown("# $a$\n\n$b$ and $c$\n\n$$d$$\n\n> $e$\n\n- $f$\n  - $g$\n\n| $h$ | x |\n|---|---|\n| y | $i$ |\n\n`$j$`").formulas == 9)
    }

    @Test func aSignInTwoPartsBecomesOne() {
        #expect(drawable("a=\u{338}b").map { Array($0.unicodeScalars) } == ["a", "\u{2260}", "b"])
    }

    @Test func aRootWithANumberAndALowSignInsideAWord() {
        let text = Markdown("West: $w$, $\\sqrt[3]{x}$ of H\\(_2\\)O")
        guard case .paragraph(let runs)? = text.blocks.first else { Issue.record("no paragraph"); return }
        #expect(runs.compactMap { $0.math?.drawable } == ["w", "\\sqrt[3]{x}", "_2"])
    }
}
