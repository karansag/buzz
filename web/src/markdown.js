import MarkdownIt from "markdown-it";
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import diff from "highlight.js/lib/languages/diff";
import ini from "highlight.js/lib/languages/ini";
import json from "highlight.js/lib/languages/json";
import python from "highlight.js/lib/languages/python";
import yaml from "highlight.js/lib/languages/yaml";

import { renderMath, setKatex } from "./math.js";
import { displayTex, findClose, hideBars, mathAt } from "./math-syntax.js";

// Only the languages agents' messages use. Each brings its own aliases
// (sh/shell/zsh, py, yml, toml, patch).
for (const [name, lang] of Object.entries({ bash, diff, ini, json, python, yaml })) {
  hljs.registerLanguage(name, lang);
}

// Most fences carry no language. A unified diff is easy to recognize and
// worth coloring; anything else untagged stays plain.
function looksLikeDiff(code) {
  return /^@@ .* @@/m.test(code) || (/^--- /m.test(code) && /^\+\+\+ /m.test(code));
}

// highlight.js escapes the code it is given, so its output is safe HTML.
function highlight(code, info) {
  const lang = (info || "").trim().split(/\s+/)[0].toLowerCase() || (looksLikeDiff(code) ? "diff" : "");
  if (!lang || !hljs.getLanguage(lang)) return "";
  try {
    return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
  } catch {
    return "";
  }
}

// Message bodies are Markdown. Raw HTML is off, so anything an agent writes
// as HTML shows as text, and markdown-it refuses javascript:/vbscript:/data:
// link targets, so the output is safe to insert. breaks keeps single
// newlines as line breaks, the way these messages are written. Fenced code
// is colored by highlight.js.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true, highlight });

// Link only URLs that carry a scheme (http://, https://, ...). Fuzzy matching
// would turn file names like "main.py" into http://main.py (.py is a TLD) and
// "git@github.com" into a mail link.
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });

// ![](url) would make the dashboard fetch whatever an agent points it at;
// pasted images arrive as attachments instead.
md.disable("image");

// LaTeX math. In a line it goes before the escape rule, which would turn
// "\\(" into "(". Code spans and links are taken whole by their own rules.
md.inline.ruler.before("escape", "math", (state, silent) => {
  const { src, pos, posMax } = state;
  if (src[pos] !== "$" && src[pos] !== "\\") return false;
  const found = mathAt(src, pos, posMax);
  let end = found?.end;
  if (!found) {
    // "$$" that opens nothing is text as a whole: its second sign opens nothing either.
    end = pos;
    while (end < posMax && src[end] === "$") end++;
    if (end - pos < 2) return false;
    if (!silent) state.pending += src.slice(pos, end);
  } else if (!silent) {
    const token = state.push("math", "", 0);
    token.content = found.tex;
    token.meta = { display: found.display, source: src.slice(pos, end) };
  }
  state.pos = end;
  return true;
});

// $$...$$ or \[...\] that starts a line and ends one. A block rule, so a
// line in it that starts with "-", "+", "=" or "#" stays part of the formula.
md.block.ruler.before("fence", "math_block", (state, startLine, endLine, silent) => {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const lineAt = n => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
  const first = lineAt(startLine);
  const open = first.slice(0, 2);
  if (open !== "$$" && open !== "\\[") return false;
  const close = open === "$$" ? "$$" : "\\]";
  const lines = [];
  for (let n = startLine; n < endLine; n++) {
    const line = n === startLine ? first.slice(2) : lineAt(n);
    if (n > startLine && (!line.trim() || state.sCount[n] < state.blkIndent || line.startsWith("\\["))) return false;
    if (line.includes("`")) return false;
    const at = findClose(line, 0, line.length, close);
    if (at < 0) { lines.push(line); continue; }
    const end = line.slice(at + 2).trim();
    if (!/^[.,;:]?$/.test(end)) return false;
    lines.push(line.slice(0, at));
    const text = lines.join("\n");
    const tex = displayTex(text, open);
    if (!tex) return false;
    if (silent) return true;
    const token = state.push("math_block", "", 0);
    token.content = tex + end;
    token.meta = { display: true, source: open + text + close + end };
    token.map = [startLine, n + 1];
    state.line = n + 1;
    return true;
  }
  return false;
}, { alt: ["paragraph", "reference", "blockquote", "list"] });

// The table rule splits a row at every "|", also inside a formula. It gets
// the text with those bars hidden behind a character that is not in it.
const BAR = "\uE000";
const tableRule = md.block.ruler.__rules__.find(rule => rule.name === "table").fn;
md.block.ruler.at("table", (state, startLine, endLine, silent) => {
  const { src } = state;
  if (src.includes(BAR)) return tableRule(state, startLine, endLine, silent);
  state.env.hiddenBars ??= hideBars(src, BAR);
  const from = state.tokens.length;
  state.src = state.env.hiddenBars;
  try {
    return tableRule(state, startLine, endLine, silent);
  } finally {
    state.src = src;
    for (const token of state.tokens.slice(from)) token.content = token.content.replaceAll(BAR, "|");
  }
}, { alt: ["paragraph", "reference"] });

md.renderer.rules.math = md.renderer.rules.math_block = (tokens, i) =>
  renderMath(tokens[i].content, tokens[i].meta);

// The buttons of a code block hold no text of their own (styles.css writes the
// labels), so a search, a selection and a copy see only the code.
//
// Into the shell goes only one line, with nothing in it that one does not see: no control, format or
// other invisible character, and no space that is not a plain one.
const UNSEEN = /[\p{C}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u2800]|(?! )\p{Zs}/u;
// And no letter of a right-to-left script (their Unicode blocks): it changes the order in which
// the rest of the line shows.
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

function withCodeButtons(pre, code) {
  const text = code.replace(/\n$/, "");
  if (!text.trim()) return pre;
  const shell = UNSEEN.test(text) || RIGHT_TO_LEFT.test(text) ? ""
    : '<button type="button" class="code-shell" aria-label="Put this command into the shell" title="Opens the shell with this in the field. It does not run."></button>';
  return `<div class="code-box">${pre.trimEnd()}<div class="code-tools">${shell}<button type="button" class="code-copy" aria-label="Copy this code"></button></div></div>\n`;
}

for (const block of ["fence", "code_block"]) {
  const render = md.renderer.rules[block];
  md.renderer.rules[block] = (tokens, i, ...rest) => withCodeButtons(render(tokens, i, ...rest), tokens[i].content);
}

const renderLinkOpen = md.renderer.rules.link_open
  || ((tokens, i, options, env, self) => self.renderToken(tokens, i, options));
md.renderer.rules.link_open = (tokens, i, options, env, self) => {
  if (!tokens[i].meta?.task) {
    tokens[i].attrSet("target", "_blank");
    tokens[i].attrSet("rel", "noopener noreferrer");
  }
  return renderLinkOpen(tokens, i, options, env, self);
};

// Task references. "#1014", "task #1014" and "tasks #1014, #1015" link to
// the task when a task with that id exists; the page opens its details popup
// on a plain click (main.js), and the href is the history route for the
// task, so a new tab works too. Everything else stays text: GitHub refs
// (marin#13190, owner/repo#12, PR #12), message ids, hex colors, fenced code,
// URLs and text already inside a link.
let taskIds = new Set();
// Cached chat rows must refresh when their rendered markup can change.
export let markdownRevision = 0;

// The ids that exist. Rendered output depends on them, so a new set drops
// the cache.
export function setTaskIds(ids) {
  const next = new Set(ids);
  if (next.size === taskIds.size && [...next].every(id => taskIds.has(id))) return;
  taskIds = next;
  markdownRevision++;
  cache.clear();
}

export const taskHref = (id) => `#/tasks?q=%23${id}`;
// One comment of a task: the page opens the task's window there.
export const taskCommentHref = (id, comment) => `${taskHref(id)}&comment=${comment}`;
export const parseTaskComment = (hash) => {
  const m = /^#\/tasks\?q=%23(\d+)&comment=(\d+)$/.exec(hash);
  return m && { id: Number(m[1]), comment: Number(m[2]) };
};

// Which "#N" in a message are task references, in one forward pass over
// each paragraph's inline tokens. Emphasis, link text, code spans and line
// breaks do not break the context, so "**PR** #12" and "PRs #12, **#13**"
// stay text like "PR #12, #13".
//
// - A "#N" right after a word character (any script), or after one of
//   & / \ : . @ - = ? % + ~ $ # or a quote that follows = or :, belongs to
//   something else: marin#13190, owner/repo#12, /path?q=#12, fill="#333".
// - A word in NOT_TASK_WORDS before a "#N" makes it, and the list that
//   follows ("PR #12, #13 and #14"), not a task. A list goes on through
//   commas, "&", "/", "and" and "or"; any other word or mark ends it,
//   except ":", "=", "(" and "[" ("PR = #12", "PRs (#12, #13)").
// - After a CSS property and ":" or "=" ("border: 1px solid #333"), nothing
//   up to the next ";", "}" or line break is a task, nor a list it starts.
// - Characters are code points, and combining marks count as letters:
//   "e\u0301#12" is glued like "é#12".
// - Inside a link nothing is linked, but the context still counts.
const NOT_TASK_WORDS = new Set(["pr", "prs", "pull", "pulls", "request", "requests", "issue", "issues",
  "message", "messages", "msg", "msgs", "commit", "commits", "color", "colour", "background", "fill", "stroke", "border"]);
const CSS_PROP = /^(?:[\w-]*colou?r|background(?:-[\w-]+)?|border(?:-[\w-]+)?|fill|stroke|outline|[\w-]*shadow)$/;
const LIST_SEPS = new Set([",", "&", "/"]);
const KEEPS_CONTEXT = new Set([":", "=", "(", "["]);
const ITEM = /#(\d+)|[\p{L}\p{N}\p{M}_][\p{L}\p{N}\p{M}_-]*|\s+|./gsu;
const WORDISH = /^[\p{L}\p{N}\p{M}_]/u;
const GLUED = /^[\p{L}\p{N}\p{M}_&/\\:.@\-=?%+~$#]/u;

// The last code point of a non-empty string, and the one before it.
function lastTwo(text) {
  const chars = Array.from(text.length > 8 ? text.slice(-8) : text);
  return [chars[chars.length - 1], chars[chars.length - 2]];
}

function taskRefScanner() {
  let prev = " ";        // the last character seen
  let beforeQuote = " "; // the character before the last quote
  let lastWord = null;   // the word before the next "#N", when nothing else came between
  let list = null;       // { blocked, css } while a list of "#N" goes on
  let css = false;
  // A CSS value, and a list it blocked, end with the line.
  const endLine = () => { css = false; if (list?.css) list = null; };
  const glued = () => GLUED.test(prev) || (/["']/.test(prev) && /[=:]/.test(beforeQuote));
  const see = (text) => {
    const [c, b] = lastTwo(text);
    if (c === '"' || c === "'") beforeQuote = b ?? prev;
    prev = c;
  };
  // A "#N" (as text or a code span). Returns whether it may be a task.
  const ref = (text) => {
    const free = !glued();
    if (!list) list = { blocked: css || NOT_TASK_WORDS.has(lastWord), css };
    const { blocked } = list;
    lastWord = null;
    see(text);
    return free && !blocked;
  };
  return {
    ref,
    other(text) { list = null; lastWord = null; see(text || "x"); },
    lineBreak() { endLine(); see("\n"); },
    // Text: returns [start, end, id] for each "#N" that may be a task.
    text(t) {
      const found = [];
      for (const m of t.matchAll(ITEM)) {
        const s = m[0];
        if (m[1] !== undefined) {
          const after = t.slice(m.index + s.length, m.index + s.length + 2);
          const ends = !WORDISH.test(after) && after[0] !== "#" && !/^\.\d/.test(after);
          if (ends && m[1][0] !== "0") {
            if (ref(s)) found.push([m.index, m.index + s.length, Number(m[1])]);
          } else { list = null; lastWord = null; see(s); }
        } else if (/^\s+$/.test(s)) {
          if (s.includes("\n")) endLine();
          see(s);
        } else if (WORDISH.test(s[0])) {
          const w = s.toLowerCase();
          if (list && (w === "and" || w === "or")) { see(s); continue; }
          list = null;
          lastWord = w;
          see(s);
        } else {
          if ((s === ":" || s === "=") && lastWord && CSS_PROP.test(lastWord)) css = true;
          else if (s === ";" || s === "}") css = false;
          if (!(list && LIST_SEPS.has(s)) && !KEEPS_CONTEXT.has(s)) { list = null; lastWord = null; }
          see(s);
        }
      }
      return found;
    },
  };
}

function textToken(state, content) {
  const t = new state.Token("text", "", 0);
  t.content = content;
  return t;
}

function taskLink(state, id, label) {
  const open = new state.Token("link_open", "a", 1);
  open.attrs = [["href", taskHref(id)], ["class", "task-ref"], ["data-task-id", String(id)]];
  open.meta = { task: id };
  return [open, textToken(state, label), new state.Token("link_close", "a", -1)];
}

md.core.ruler.push("task_refs", (state) => {
  if (!taskIds.size) return;
  for (const block of state.tokens) {
    if (block.type !== "inline" || !block.children) continue;
    const scan = taskRefScanner();
    const out = [];
    let depth = 0;
    for (const tok of block.children) {
      if (tok.type === "link_open") depth++;
      else if (tok.type === "link_close") depth--;
      if (tok.type === "softbreak" || tok.type === "hardbreak") scan.lineBreak();
      else if (tok.type === "code_inline") {
        const ref = /^#([1-9]\d*)$/.exec(tok.content.trim());
        if (ref) {
          if (scan.ref(tok.content) && depth === 0 && taskIds.has(Number(ref[1]))) tok.meta = { taskRef: Number(ref[1]) };
        } else scan.other(tok.content);
      } else if (tok.type === "text") {
        const found = scan.text(tok.content).filter(([, , id]) => depth === 0 && taskIds.has(id));
        if (found.length) {
          let last = 0;
          for (const [a, b, id] of found) {
            if (a > last) out.push(textToken(state, tok.content.slice(last, a)));
            out.push(...taskLink(state, id, tok.content.slice(a, b)));
            last = b;
          }
          if (last < tok.content.length) out.push(textToken(state, tok.content.slice(last)));
          continue;
        }
      } else if (!/_(open|close)$/.test(tok.type)) scan.other(tok.content);
      out.push(tok);
    }
    block.children = out;
  }
});

// Agents often put a URL in backticks, and linkify skips code spans. A code
// span that is one http(s) URL and nothing else becomes a link that keeps the
// code look. A code span already inside a link stays plain code: links do not nest.
const renderCodeInline = md.renderer.rules.code_inline;
const insideLink = (tokens, i) => {
  let depth = 0;
  for (let j = 0; j < i; j++) {
    if (tokens[j].type === "link_open") depth++;
    else if (tokens[j].type === "link_close") depth--;
  }
  return depth > 0;
};
md.renderer.rules.code_inline = (tokens, i, options, env, self) => {
  const url = tokens[i].content.trim();
  // A code span the task_refs rule found to be a task reference links like
  // one, in code style.
  const id = tokens[i].meta?.taskRef;
  if (id) return `<a href="${taskHref(id)}" class="task-ref" data-task-id="${id}"><code>#${id}</code></a>`;
  if (/^https?:\/\/\S+$/i.test(url) && !insideLink(tokens, i)) {
    const href = md.normalizeLink(url);
    if (md.validateLink(href)) {
      const { escapeHtml } = md.utils;
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"><code>${escapeHtml(tokens[i].content)}</code></a>`;
    }
  }
  return renderCodeInline(tokens, i, options, env, self);
};

// The dashboard re-renders every poll; each message body only needs rendering once.
const cache = new Map();
// Larger than any conversation the page loads: a cache smaller than the set of
// messages on screen misses on every one of them, every render.
const CACHE_LIMIT = 5000;

export function renderMarkdown(text) {
  const source = text || "";
  let out = cache.get(source);
  if (out === undefined) {
    out = md.render(source);
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(source, out);
  }
  return out;
}

// KaTeX has arrived: messages rendered before it show their math as source.
export function setMathLibrary(katex) {
  setKatex(katex);
  markdownRevision++;
  cache.clear();
}

// The token stream for a message body, for readers that need its structure
// rather than HTML (reading a message aloud).
export function parseMarkdown(text) {
  return md.parse(text || "", {});
}
