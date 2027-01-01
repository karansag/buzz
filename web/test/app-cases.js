// What the page makes of every text that its own Markdown tests render, for
// the iPhone app: its parser (ios/BuzzKit Markdown.swift) must read the same.
// `npm run app-cases` writes the file after a new test or rule.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(import.meta.url);
export const CASES = new URL("../../ios/BuzzKit/Tests/BuzzKitTests/page-cases.json", import.meta.url);
const TESTS = ["markdown.test.js", "math.test.js", "newlines.test.js"];
// A test for speed needs no case.
const LONGEST = 1500;

const isWeb = href => /^https?:\/\//i.test(href);

// Neighbouring texts of one look are one: [text, looks, link, LaTeX].
function runs(tokens) {
  const out = [], on = { strong: 0, em: 0, s: 0 };
  let link = "";
  const put = (text, code = "", own = "", math = "") => {
    if (!text) return;
    const looks = [on.strong && "bold", on.em && "italic", on.s && "struck", code].filter(Boolean).join(" ");
    const last = out.at(-1), to = link || own;
    if (last && !math && !last[3] && last[1] === looks && last[2] === to) last[0] += text;
    else out.push([text, looks, to, math]);
  };
  for (const t of tokens) {
    const look = t.type.replace(/_(open|close)$/, "");
    if (look in on) on[look] += t.nesting;
    else if (t.type === "link_open") link = t.meta?.task ? `#${t.meta.task}` : isWeb(t.attrGet("href")) ? "web" : "";
    else if (t.type === "link_close") link = "";
    else if (t.type === "softbreak" || t.type === "hardbreak") put("\n");
    else if (t.type === "math") put(t.meta.source, "", "", (t.meta.display ? "display " : "") + t.content);
    else if (t.type === "code_inline") {
      const url = t.content.trim(), id = t.meta?.taskRef;
      put(id ? url : t.content, "code", id ? `#${id}` : /^https?:\/\/\S+$/i.test(url) ? "web" : "");
    } else put(t.content);
  }
  return out;
}

export function structure(tokens) {
  let i = 0;
  const until = end => {
    const out = [];
    while (i < tokens.length) {
      const t = tokens[i++];
      if (t.type === end) return out;
      if (t.type === "paragraph_open") { out.push(["text", runs(tokens[i].children)]); i += 2; }
      else if (t.type === "heading_open") { out.push([t.tag, runs(tokens[i].children)]); i += 2; }
      else if (t.type === "fence" || t.type === "code_block") out.push(["code", (t.info || "").trim().split(/\s/)[0], t.content.replace(/\n$/, "")]);
      else if (t.type === "math_block") out.push(["math", t.content, t.meta.source]);
      else if (t.type === "blockquote_open") out.push(["quote", until("blockquote_close")]);
      else if (t.type === "hr") out.push(["rule"]);
      else if (/^(bullet|ordered)_list_open$/.test(t.type)) {
        const items = [], close = t.type.replace("open", "close");
        while (tokens[i].type !== close) { i++; items.push(until("list_item_close")); }
        i++;
        out.push(["list", t.type[0] === "b" ? null : Number(t.attrGet("start") ?? 1), items]);
      } else if (t.type === "table_open") {
        const rows = [], columns = [];
        while (tokens[i].type !== "table_close") {
          const cell = tokens[i++];
          if (cell.type === "tr_open") rows.push([]);
          if (cell.type === "th_open") columns.push(/:(\w+)/.exec(cell.attrGet("style") || "")?.[1] ?? "plain");
          if (cell.type === "inline") rows.at(-1).push(runs(cell.children));
        }
        i++;
        out.push(["table", columns, rows[0], rows.slice(1)]);
      } else throw new Error(`The app has no case for ${t.type}`);
    }
    return out;
  };
  return until(null);
}

export async function pageCases() {
  const folder = mkdtempSync(join(tmpdir(), "buzz-cases-")), log = join(folder, "texts");
  try {
    writeFileSync(log, "");
    const env = { ...process.env, BUZZ_CASES: log };
    delete env.NODE_TEST_CONTEXT;
    const ran = spawnSync(process.execPath, ["--import", here, "--test", "--test-concurrency=1", ...TESTS.map(name => join(here, "..", name))], { env, encoding: "utf8" });
    if (ran.status) throw new Error(ran.stdout + ran.stderr);
    const texts = new Set(readFileSync(log, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)).filter(text => text.length <= LONGEST));
    const { parseMarkdown, setTaskIds } = await import("../src/markdown.js");
    const { shellNewlines } = await import("../src/newlines.js");
    setTaskIds(Array.from({ length: 100000 }, (_, i) => i + 1)); // the app looks for the task later
    try {
      return [...texts].map(text => ({ text, page: structure(parseMarkdown(shellNewlines(text))) }));
    } finally { setTaskIds([]); }
  } finally { rmSync(folder, { recursive: true }); }
}

export const asFile = cases => `[\n${cases.map(one => JSON.stringify(one)).join(",\n")}\n]\n`;

if (process.env.BUZZ_CASES) {
  // Inside a test run: write down each text that it gives to the page's code.
  registerHooks({
    load(url, context, next) {
      const loaded = next(url, context);
      const names = url.endsWith("/src/markdown.js") ? ["renderMarkdown", "parseMarkdown"] : url.endsWith("/src/newlines.js") ? ["shellNewlines"] : [];
      if (!names.length) return loaded;
      let source = String(loaded.source);
      for (const name of names) source = source.replace(new RegExp(`(export function ${name}\\(text\\) \\{)`), "$1 __case(text);");
      return { ...loaded, source: `import { appendFileSync as __append } from "node:fs";\nconst __case = text => __append(process.env.BUZZ_CASES, JSON.stringify(text ?? "") + "\\n");\n${source}` };
    },
  });
} else if (process.argv[1] === here) {
  const cases = await pageCases();
  writeFileSync(CASES, asFile(cases));
  console.log(`${cases.length} cases`);
}
