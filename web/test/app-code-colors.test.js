import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { renderMarkdown } from "../src/markdown.js";
import { PACKED, packed } from "./app-code-colors.js";

const source = readFileSync(PACKED, "utf8");
const buzz = runInNewContext(`${source};buzz`);
const LOOKS = { comment: "--text-dim", keyword: "--code-keyword", string: "--ok", number: "--code-number", title: "--accent", attr: "--code-attr", meta: "--code-meta", addition: "--code-add", deletion: "--code-del" };

test("the iPhone app's code colours are packed from their source", async () => {
  assert.ok(source === await packed(), "Run `npm run app-code-colors`.");
});

test("the iPhone app colours code as the page does", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const colors = {};
  for (const [, names, color] of css.matchAll(/^ *((?:\.md \.hljs-[\w-]+,? ?)+)\{ color: var\((--[\w-]+)\)/gm)) {
    for (const [, name] of names.matchAll(/hljs-([\w-]+)/g)) colors[name] = color;
  }
  assert.ok(Object.keys(colors).length > 15);
  const page = (code, info) => {
    const html = renderMarkdown(`~~~${info}\n${code}\n~~~`);
    if (!html.includes("hljs-")) return null;
    const out = [], open = [""];
    for (const [part, name] of html.match(/<code[^>]*>([^]*)<\/code>/)[1].matchAll(/<span class="hljs-([\w-]+)[^>]*>|<\/span>|[^<]+/g)) {
      if (part === "</span>") open.pop();
      else if (name) open.push(colors[name] ?? open.at(-1));
      else out.push([part.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&"), open.at(-1)]);
    }
    return out;
  };
  for (const [info, code] of [
    ["python", "@cache\ndef f(x: int = 3) -> str:\n    \"\"\"Doc.\"\"\"\n    return f'{x}' if x < 2 & 1 else None  # note"],
    ["sh", "for f in *.txt; do echo \"$f\" | grep -v 'a' > /dev/null; done # all"], ["json", '{"a": [1, true, null, "b"]}'], ["yml", "a: 1\nb:\n  - \"c\" # d"],
    ["toml", "[part]\nname = \"x\"\nn = 3"], ["diff", "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new"], ["", "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new"],
    ["", "ls -la"], ["cobol", "MOVE A TO B"], ["js", "const a = 1"],
  ]) {
    const app = buzz.codeColors(code, info), pairs = [];
    for (let i = 0; app && i < app.length; i += 2) pairs.push([app[i], app[i + 1] && LOOKS[app[i + 1]]]);
    if (app) assert.equal(pairs.map(([text]) => text).join(""), code);
    const merge = all => all && all.reduce((out, [text, look]) => { if (out.at(-1)?.[1] === look) out.at(-1)[0] += text; else out.push([text, look]); return out; }, []);
    const web = merge(page(code, info));
    if (web) web.at(-1)[0] = web.at(-1)[0].replace(/\n$/, "");
    assert.deepEqual(app ? merge(pairs) : null, web && web.filter(([text]) => text), `${info}: ${code}`);
  }
});
