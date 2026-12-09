import test from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown } from "../src/markdown.js";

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
  assert.equal(renderMarkdown("```\n<b>hi</b> - x\n```"), "<pre><code>&lt;b&gt;hi&lt;/b&gt; - x\n</code></pre>\n");
  assert.doesNotMatch(renderMarkdown("```cobol\nMOVE A TO B\n```"), /hljs-/);
});

test("highlighted code cannot inject markup", () => {
  const out = renderMarkdown("```python\ns = \"<img src=x onerror=alert(1)>\"\n```");
  assert.doesNotMatch(out, /<img/);
  assert.match(out, /&lt;img/);
});

test("a code span holding one http(s) URL renders as a link in code style", () => {
  const url = "https://applets.marina.oa.dev/a/a44709fe-6c3c-4b29-4bbf-b9602d5c2cf8/";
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
  assert.equal(renderMarkdown("```\nhttps://x.test/a\n```"), "<pre><code>https://x.test/a\n</code></pre>\n");
  const out = renderMarkdown("[`https://x.test/a`](https://y.test/b)");
  assert.equal(out.match(/<a /g).length, 1);
  assert.match(out, /href="https:\/\/y\.test\/b"/);
});
