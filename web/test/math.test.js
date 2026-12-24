import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import katex from "katex";
import { parseMarkdown, renderMarkdown, setMathLibrary, setTaskIds } from "../src/markdown.js";
import { whenMathWanted } from "../src/math.js";
import { shellNewlines } from "../src/newlines.js";
import { speechText } from "../src/speech-text.js";

// The formulas in a message, as [LaTeX, display].
function formulas(text) {
  const found = [];
  const walk = tokens => {
    for (const t of tokens || []) {
      if (t.type === "math" || t.type === "math_block") found.push([t.content, t.meta.display]);
      walk(t.children);
    }
  };
  walk(parseMarkdown(text));
  return found;
}
const sources = html => [...html.matchAll(/data-tex="([^"]*)"/g)].map(m => m[1]);

// First: later tests set the library for good.
test("without KaTeX a formula shows as its source, and asks for the library once it is wanted", () => {
  let asked = 0;
  assert.equal(renderMarkdown("no math, $5 and $10"), "<p>no math, $5 and $10</p>\n");
  whenMathWanted(() => asked++);
  assert.equal(asked, 0);
  assert.equal(renderMarkdown("is $a<b$"), '<p>is <span class="tex">$a&lt;b$</span></p>\n');
  assert.equal(asked, 1);
  let late = 0;
  whenMathWanted(() => late++);
  assert.equal(late, 1);
  setMathLibrary(katex); // drops what was rendered without it
  assert.match(renderMarkdown("is $a<b$"), /class="katex"/);
});

test("the four ways to write math", () => {
  assert.deepEqual(formulas("so $\\beta=0.5$ and \\(x^2\\)."), [["\\beta=0.5", false], ["x^2", false]]);
  assert.deepEqual(formulas("$$E = mc^2$$"), [["E = mc^2", true]]);
  assert.deepEqual(formulas("\\[ E = mc^2 \\]"), [["E = mc^2", true]]);
  assert.deepEqual(formulas("then $$x_1$$ in a line"), [["x_1", true]]);
  assert.deepEqual(formulas("Text\n$$\na\n- b\n= c\n$$\nmore"), [["a\n- b\n= c", true]]);
  assert.deepEqual(formulas("\\[\n\\begin{aligned}\na &= b \\\\\n# &= d \\\\[2pt]\n\\end{aligned}\n\\]."),
    [["\\begin{aligned}\na &= b \\\\\n# &= d \\\\[2pt]\n\\end{aligned}.", true]]);
});

test("math works in bold text, lists, tables, quotes and links", () => {
  const out = renderMarkdown("1. **The $G_{\\mathrm{spike}}$ term** is $\\beta=0.5$\n2. **$x$**: next");
  assert.match(out, /<ol>\n<li><strong>The <span class="math"/);
  assert.deepEqual(sources(out), ["$G_{\\mathrm{spike}}$", "$\\beta=0.5$", "$x$"]);
  assert.deepEqual(formulas("| a | b |\n|---|---|\n| $x_1$ | \\(y\\) |"), [["x_1", false], ["y", false]]);
  assert.deepEqual(formulas("| a | b |\n|---|---|\n| $P(a|b)$ | $|x|$ |\n| $\\{x|x>0\\}$ | $P(a\\|b)$ |"),
    [["P(a|b)", false], ["|x|", false], ["\\{x|x>0\\}", false], ["P(a|b)", false]]);
  assert.deepEqual(formulas("so $|x|$ and $|\\psi\\rangle$"), [["|x|", false], ["|\\psi\\rangle", false]]);
  const list = "1. First\n   $$\n   x\n   $$\n2. Second";
  assert.deepEqual(formulas(list), [["x", true]]);
  assert.match(renderMarkdown(list), /<\/span>\s*<\/li>\n<li>Second/);
  assert.deepEqual(formulas("> $$\n> x\n> $$"), [["x", true]]);
  assert.deepEqual(formulas("[the $n$ case](https://x.test/)"), [["n", false]]);
});

test("money, shell text and escaped signs stay as they are", () => {
  for (const text of [
    "$5 and $10", "between $5 and 6$", "US$5, 10$", "from $1.2M (up from $900K)", "$5/$10", "$5-$10", "$20 — 30$",
    "costs 5$ or 6$", "| in $/1M | out $/1M |\n|---|---|\n| $2 | $10 |", "$5 rent and 6$",
    "| a | b |\n|---|---|\n| $5|tax 5$ |", "|$|$|\n|---|---|\n|$5|$6|", "| a | b |\n|---|---|\n| `$x|y$ |", "a$|b$",
    "$HOME", "$HOME and $PATH", "$HOME/$USER", "$PWD:$PWD/lib", "${A}/${B}", "$(a) and $(b)", "$(a)/$(b)", "$A=$B", "$A=$?",
    "set $MY_VAR to 5$", "\"$2\" -- \"$x\"", "echo $$ and $$", "kill $$; echo $$", "$$$ pricing $$$", "$ npm test $",
    "a\\$b$", "\\$x\\$", "$x", "$", "$$", "$$$$", "\\(", "\\[", "$...$", "\\(see the note\\)", "\\(?a\\)",
    "`$x$`", "``\\(x\\)``", "```\n$$\nx\n$$\n```", "    $x$ in indented code", "$a `b$` c", "https://x.test/$a$/b",
  ]) {
    assert.deepEqual(formulas(text), [], text);
    assert.doesNotMatch(renderMarkdown(text), /class="(?:math|tex)/, text);
  }
  assert.equal(renderMarkdown("$5 and $10, $HOME, $$"), "<p>$5 and $10, $HOME, $$</p>\n");
  assert.deepEqual(formulas("it costs $5, so $n$ = 3"), [["n", false]]);
});

test("LaTeX that cannot be read shows its source", () => {
  for (const text of ["$\\frac{a$", "$\\nosuch{x}$", "\\(x^\\)", "$$\\begin{aligned} x$$",
    `$${"x+".repeat(3000)}x$`, `$${"{".repeat(2000)}x$`, "$\\def\\a{\\a\\a}\\a$"]) {
    const out = renderMarkdown(`before ${text} after`);
    assert.match(out, /^<p>before <span class="tex( display)?">/, text.slice(0, 40));
    assert.doesNotMatch(out, /katex/, text.slice(0, 40));
  }
  assert.equal(renderMarkdown("$\\frac{<b>$"), '<p><span class="tex">$\\frac{&lt;b&gt;$</span></p>\n');
});

test("a formula cannot bring in markup, links, images or styles", () => {
  for (const tex of ["\\href{javascript:alert(1)}{x}", "\\url{https://x.test/}", "\\includegraphics{https://x.test/a.png}",
    "\\htmlClass{thread}{x}", "\\htmlId{app}{x}", "\\htmlStyle{position:fixed}{x}", "\\htmlData{a=b}{x}"]) {
    const out = renderMarkdown(`$${tex}$`);
    assert.match(out, /^<p><span class="tex">/, tex);
    assert.doesNotMatch(out, /<a |<img|style=|katex/, tex);
  }
  const text = renderMarkdown("$\\text{<img src=x onerror=alert(1)>}$ and $x_{</span><script>alert(1)</script>}$");
  assert.doesNotMatch(text, /<img|<script/);
  assert.doesNotMatch(renderMarkdown("$\\rule{9999em}{9999em}$"), /[:-]9999em/); // sizes are capped
  // A macro does not outlive its formula.
  renderMarkdown("$\\gdef\\leak{1}\\leak$");
  assert.match(renderMarkdown("$\\leak + 1$"), /class="tex"/);
});

test("task references next to math still link, and none are made inside it", () => {
  setTaskIds([12]);
  try {
    const out = renderMarkdown("task #12 has $x_{#12}$ and $n$");
    assert.equal(out.match(/task-ref/g).length, 1);
  } finally { setTaskIds([]); }
});

test("a message sent with \\n as two characters keeps its LaTeX commands", () => {
  assert.equal(shellNewlines("a\\n\\n$\\nabla f \\neq \\nu$\\nb"), "a\n\n$\\nabla f \\neq \\nu$\nb");
  assert.equal(shellNewlines("so\\n$$\\nx = 1\\n$$\\nend"), "so\n$$\nx = 1\n$$\nend");
  assert.equal(shellNewlines("paid $5\\nnot $6\\nnew"), "paid $5\nnot $6\nnew");
  assert.equal(shellNewlines("a\\\\nb `x\\ny` c\\nd"), "a\\\\nb `x\\ny` c\nd");
});

test("a formula is read aloud in words, or named when it is not for the ear", () => {
  for (const [said, heard] of [
    ["Set $\\beta=0.5$ now.", "Set beta equals 0.5 now."],
    ["**The $G_{\\mathrm{spike}}$ term** grows.", "The G spike term grows."],
    ["It is $O(n^2)$.", "It is O(n squared)."],
    ["Then $\\frac{a}{b} \\leq 10^{-5}$.", "Then a over b is at most 10 to the minus 5."],
    ["With $\\pi_{\\theta}(a \\mid x)$.", "With pi theta (a given x)."],
    ["So $\\begin{pmatrix} a & b \\end{pmatrix}$ holds.", "So a formula on screen holds."],
    ["$$x = 1$$\n\nDone.", "x equals 1. Done."],
    ["Here:\n\n$$\\sum_{i=1}^{n} \\frac{\\|x_i - y_i\\|^2}{\\sigma_i}$$\n\nDone.", "Here: There's a formula on screen. Done."],
    ["It costs $5 and $10.", "It costs $5 and $10."],
  ]) assert.equal(speechText(said), heard, said);
});

test("many signs that open nothing render in linear time", () => {
  for (const unit of ["$5 ", "$x ", "$$ a\n", "\\( ", "\\[ a\n", "$$ $", "\\(x "]) {
    let best = Infinity;
    for (let run = 1; run <= 5 && best >= 400; run++) {
      const text = `${run} ` + unit.repeat(10000);
      const start = performance.now();
      renderMarkdown(text);
      best = Math.min(best, performance.now() - start);
    }
    assert.ok(best < 400, `${JSON.stringify(unit)} took ${best} ms at best`);
  }
});

test("KaTeX is a bundle that imports nothing from the page's own", () => {
  const read = name => readFileSync(new URL(`../../agent_swarm/static/${name}`, import.meta.url), "utf8");
  assert.doesNotMatch(read("katex.js"), /^import\b|\bimport\s*\(|from "\.\//m);
  assert.doesNotMatch(read("portal.js"), /KaTeX parse error/);
  assert.match(read("portal.js"), /import\("\.\/katex\.js"\)/);
  assert.doesNotMatch(read("katex.css"), /https?:|\.ttf|\.woff\)/);
});
