import test from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown, setTaskIds } from "../src/markdown.js";

test("tagged fences are syntax-highlighted", () => {
  const out = renderMarkdown("```python\ndef f():\n    return 'x'  # note\n```");
  assert.match(out, /<span class="hljs-keyword">def<\/span>/);
  assert.match(out, /<span class="hljs-string">&#x27;x&#x27;<\/span>|<span class="hljs-string">'x'<\/span>/);
  assert.match(out, /hljs-comment/);
});

test("an untagged unified diff is colored as a diff", () => {
  const out = renderMarkdown("```\n--- a/x.py\n+++ b/x.py\n@@ -1 +1 @@\n-old\n+new\n```");
  assert.match(out, /<span class="hljs-deletion">-old/);
  assert.match(out, /<span class="hljs-addition">\+new/);
});

test("other untagged or unknown fences stay plain and escaped", () => {
  assert.match(renderMarkdown("```\n<b>hi</b> - x\n```"), /<pre><code>&lt;b&gt;hi&lt;\/b&gt; - x\n<\/code><\/pre>/);
  assert.doesNotMatch(renderMarkdown("```cobol\nMOVE A TO B\n```"), /hljs-/);
});

test("highlighted code cannot inject markup", () => {
  const out = renderMarkdown("```python\ns = \"<img src=x onerror=alert(1)>\"\n```");
  assert.doesNotMatch(out, /<img/);
  assert.match(out, /&lt;img/);
});

test("a code span holding one http(s) URL renders as a link in code style", () => {
  const url = "https://applets.garden.example.com/a/01234567-89ab-4cde-8f01-23456789abcd/";
  assert.equal(renderMarkdown(`Viewer: \`${url}\``),
    `<p>Viewer: <a href="${url}" target="_blank" rel="noopener noreferrer"><code>${url}</code></a></p>\n`);
  assert.match(renderMarkdown("`http://x.test/a?b=1&c=<2>`"),
    /<a href="http:\/\/x\.test\/a\?b=1&amp;c=%3C2%3E"[^>]*><code>http:\/\/x\.test\/a\?b=1&amp;c=&lt;2&gt;<\/code><\/a>/);
});

test("code spans with more than a URL, or a non-web scheme, stay plain code", () => {
  assert.equal(renderMarkdown("`curl https://x.test/a`"), "<p><code>curl https://x.test/a</code></p>\n");
  assert.equal(renderMarkdown("`javascript:alert(1)`"), "<p><code>javascript:alert(1)</code></p>\n");
  assert.equal(renderMarkdown("`ftp://x.test/a`"), "<p><code>ftp://x.test/a</code></p>\n");
});

test("URLs in fenced code and code inside a link do not become extra links", () => {
  assert.match(renderMarkdown("```\nhttps://x.test/a\n```"), /<pre><code>https:\/\/x\.test\/a\n<\/code><\/pre>/);
  const out = renderMarkdown("[`https://x.test/a`](https://y.test/b)");
  assert.equal(out.match(/<a /g).length, 1);
  assert.match(out, /href="https:\/\/y\.test\/b"/);
});

// Task references link only to tasks that exist.
const ref = (id) => `<a href="#/tasks?q=%23${id}" class="task-ref" data-task-id="${id}">#${id}</a>`;
const withTasks = (fn) => () => {
  setTaskIds([1, 3, 12, 13, 67, 333, 1014, 1015, 13190, 80664]);
  try { fn(); } finally { setTaskIds([]); }
};

test("task references to known tasks become task links", withTasks(() => {
  assert.equal(renderMarkdown("#1014"), `<p>${ref(1014)}</p>\n`);
  assert.equal(renderMarkdown("task #1014"), `<p>task ${ref(1014)}</p>\n`);
  assert.equal(renderMarkdown("tasks #1014, #1015"), `<p>tasks ${ref(1014)}, ${ref(1015)}</p>\n`);
  assert.equal(renderMarkdown("(#1014). **#1015**"), `<p>(${ref(1014)}). <strong>${ref(1015)}</strong></p>\n`);
  assert.equal(renderMarkdown("`#1014`"),
    `<p><a href="#/tasks?q=%231014" class="task-ref" data-task-id="1014"><code>#1014</code></a></p>\n`);
  // A task link opens in the page, not a new tab.
  assert.doesNotMatch(renderMarkdown("#1014"), /target=/);
}));

test("unknown task ids stay text", withTasks(() => {
  assert.equal(renderMarkdown("#9999 and `#9999`"), "<p>#9999 and <code>#9999</code></p>\n");
  setTaskIds([]);
  assert.equal(renderMarkdown("#1014"), "<p>#1014</p>\n");
}));

test("a new set of task ids re-renders cached messages", () => {
  setTaskIds([]);
  assert.equal(renderMarkdown("see #77"), "<p>see #77</p>\n");
  setTaskIds([77]);
  assert.equal(renderMarkdown("see #77"), `<p>see ${ref(77)}</p>\n`);
  setTaskIds([]);
  assert.equal(renderMarkdown("see #77"), "<p>see #77</p>\n");
});

test("GitHub refs, message ids, code, URLs, links, colors and words never become task links", withTasks(() => {
  for (const text of [
    "marin#13190", "marin-logbooks#67", "owner/repo#12",
    "PR #12", "PRs #12, #13 and #1014", "pull #12", "pull request #12", "issue #3", "issues #3 or #1014",
    "commit #12", "message #80664", "msg 82848", "messages #80664, #1014",
    "```\n#1014 and task #1015\n```", "    #1014 indented code",
    "`task #1014`", "`#1014 #1015`",
    "https://github.com/o/r/blob/main/x.py#L42", "https://x.test/#1014", "https://x.test/a#1014",
    "[see #1014](https://x.test/b)", "[`#1014`](https://x.test/b)",
    "#fff #1a2b3c", "color: #333", "background:#333", "fill=#333",
    "a#1b", "x#1", "#1st", "#1014a", "#1014.5", "v1.#12", "&#1014;", "#01014",
  ]) {
    assert.doesNotMatch(renderMarkdown(text), /task-ref/, text);
  }
}));

test("the context before a task reference carries across emphasis, links, code and line breaks", withTasks(() => {
  for (const text of [
    "**PR** #12", "message **#12**", "PR `#12`", "PRs #12, **#13** and #1014",
    "messages #12,\n#13", "PRs [#12](https://github.com/a/b/pull/12), #13", "_issue_ #3",
    "color: `#333`", "PR #12 /\n#13",
  ]) {
    assert.doesNotMatch(renderMarkdown(text), /task-ref/, text);
  }
  assert.equal(renderMarkdown("PR #12 and task #13"), `<p>PR #12 and task ${ref(13)}</p>\n`);
  assert.equal(renderMarkdown("**task** #12, _#13_"), `<p><strong>task</strong> ${ref(12)}, <em>${ref(13)}</em></p>\n`);
  assert.equal(renderMarkdown("tasks #12,\n#13"), `<p>tasks ${ref(12)},<br>\n${ref(13)}</p>\n`);
  assert.equal(renderMarkdown("Tasks: #12"), `<p>Tasks: ${ref(12)}</p>\n`);
  assert.equal(renderMarkdown("issue #3. Then #12"), `<p>issue #3. Then ${ref(12)}</p>\n`);
}));

test("CSS values, URL and path context, and other scripts are not task references", withTasks(() => {
  for (const text of [
    "border: 1px solid #333", 'fill="#333"', "stroke='#333'", "background-color: #333",
    "/path?q=#12", "?id=#12", "50%#12", "版本#12", "#12é", "#12版本", "é#12",
  ]) {
    assert.doesNotMatch(renderMarkdown(text), /task-ref/, text);
  }
  // A CSS declaration ends at ";" or the line break.
  assert.equal(renderMarkdown("border: 1px solid #333; see #12"), `<p>border: 1px solid #333; see ${ref(12)}</p>\n`);
  assert.equal(renderMarkdown("color: #333\nsee #12"), `<p>color: #333<br>\nsee ${ref(12)}</p>\n`);
}));

test("a long list of references renders in linear time", () => {
  setTaskIds(Array.from({ length: 4000 }, (_, i) => i + 1));
  try {
    const list = (n, run) => `Run ${run}: PRs ` + Array.from({ length: n }, (_, i) => `#${i + 1}`).join(", ") + ` and task #${n + 1}`;
    for (const n of [800, 3200]) {
      // A busy machine can stall any one run, so the best of five counts. Each
      // run has its own text: a repeated one would come from the cache.
      let best = Infinity;
      for (let run = 1; run <= 5 && best >= 250; run++) {
        const text = list(n, run);
        const start = performance.now();
        const out = renderMarkdown(text);
        best = Math.min(best, performance.now() - start);
        assert.equal(out.match(/task-ref/g).length, 1);
      }
      assert.ok(best < 250, `${n} entries took ${best} ms at best`);
    }
  } finally { setTaskIds([]); }
});

test("PR and message context goes on through '=', ':' and opening brackets", withTasks(() => {
  for (const text of ["PR = #12", "PR: #12", "PRs (#12, #13)", "message (#12)", "issues [#3, #12]"]) {
    assert.doesNotMatch(renderMarkdown(text), /task-ref/, text);
  }
  assert.equal(renderMarkdown("tasks (#12, #13)"), `<p>tasks (${ref(12)}, ${ref(13)})</p>\n`);
  assert.equal(renderMarkdown("x = #12"), `<p>x = ${ref(12)}</p>\n`);
}));

test("a CSS value's list ends at the line break; a word's list goes on", withTasks(() => {
  assert.equal(renderMarkdown("color: #333\n#12 is done"), `<p>color: #333<br>\n${ref(12)} is done</p>\n`);
  assert.equal(renderMarkdown("fill: #333,\n#12"), `<p>fill: #333,<br>\n${ref(12)}</p>\n`);
  assert.doesNotMatch(renderMarkdown("PRs #12,\n#13"), /task-ref/);
}));

test("characters outside the BMP and combining marks are word characters", withTasks(() => {
  for (const text of ["𐐀#12", "#12𐐀", "é#12", "#12́", "😀x#12"]) {
    assert.doesNotMatch(renderMarkdown(text), /task-ref/, JSON.stringify(text));
  }
  assert.equal(renderMarkdown("😀 #12"), `<p>😀 ${ref(12)}</p>\n`);
  assert.equal(renderMarkdown("é #12"), `<p>é ${ref(12)}</p>\n`);
}));

test("a code block has a copy button; one plain line can also go into the shell", () => {
  const buttons = text => ["code-copy", "code-shell"].filter(name => renderMarkdown(text).includes(`class="${name}"`));
  const fence = code => "```\n" + code + "\n```";
  assert.deepEqual(buttons(fence("ls -la | grep 'é' # ünï 日本")), ["code-copy", "code-shell"]);
  assert.deepEqual(buttons("text\n\n    make test\n"), ["code-copy", "code-shell"]);
  assert.deepEqual(buttons(fence("one\ntwo")), ["code-copy"]);
  assert.deepEqual(buttons(fence("one\n")), ["code-copy"]);
  assert.deepEqual(buttons(fence("")), []);
  assert.deepEqual(buttons("a `code span`"), []);
  // Letters that show the line in another order are the last four.
  // Tab, escape, delete, zero width, right-to-left override, soft hyphen, byte order mark, no-break and wide
  // space, line separator, Hangul filler, variation selector, empty braille, tag, private use.
  for (const c of ["\t", "\x1b", "\x7f", "\u200b", "\u202e", "\u00ad", "\ufeff", "\u00a0", "\u3000", "\u2028", "\u3164", "\ufe0f", "\u2800",
    "\u{e0041}", "\ue000", "א", "ع", "ﷺ", "\u{1e900}"]) assert.deepEqual(buttons(fence(`ls ${c}x`)), ["code-copy"], c.codePointAt(0).toString(16));
});
