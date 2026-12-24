// What to say when a message is read aloud: its words, without the code,
// tables, URLs, hashes and formatting that only make sense on screen.
import { parseMarkdown } from "./markdown.js";
import { speakMath } from "./math-speech.js";

// A URL, without the punctuation that ends the sentence around it.
const URL_RE = /\b(?:https?|ftp):\/\/\S*[^\s.,;:!?)\]'"]/gi;
const EMOJI_RE = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/gu;
const BLOCK_ENDS = new Set(["paragraph_close", "heading_close", "list_item_close", "blockquote_close"]);

// ---- Words for what only reads well on screen ----

// A commit hash: 7 to 40 hex characters with both a digit and a letter, so
// "defaced" and "20261203" stay. After a word that names it, it just goes.
const NAMED_HASH_RE = /\b(commits?|head|sha|hash|revision|build|blob)(:?) +(?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}\b/gi;
const BRACKET_HASH_RE = /\s*\((?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}\)/g;
const LEADING_HASH_RE = /\((?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}, */g; // "(4c1d9ab, pushed)"
const HASH_RE = /(?<![\w./-])(?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}(?![\w/-]|\.\w)/g;
const UUID_RE = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi;
// A long number is an ID only after a word that says so, and never with what
// it counts after it: a long number read out is better than a lost quantity.
const LONG_ID_RE = /\b(ids?|messages?|requests?|sessions?|jobs?)(:?) +#?\d{9,}(?![\w-]|[.,]\d| ?(?:[a-z]+s|[kmgt]i?b|h|min|%)\b)/gi;
// A path from /, ~/, ./ or ../ with at least two parts (so "/compact" stays),
// or a relative one that ends in a file extension (so "and/or" stays).
const PATH_RE = /(?<![\w/:.~])(?:(?:~|\.{1,2})\/[^\s"'`,;:()[\]]+|\/[^\s"'`,;:()[\]/]+\/[^\s"'`,;:()[\]]*|[\w@.-]+(?:\/[\w@.-]+)*\/[\w@-][\w@.-]*\.[a-z]\w{0,4}\b)/g;
const LINE_RE = /(\.(?:py|js|ts|tsx|jsx|go|rs|c|h|cpp|sh|md|org|json|toml|ya?ml|css|html|sql|el|clj)):(\d+)(?:-\d+)?\b/g;

function pathName(path) {
  const end = /[.!?]+$/.exec(path)?.[0] || "";
  const parts = path.slice(0, path.length - end.length).split("/").filter(p => p && !/^[~.]+$/.test(p));
  const name = (parts.at(-1) || "").replace(/^\./, "");
  return (/[a-z]{2}/i.test(name) && name.length <= 40 ? name : "a file") + end;
}

// Only straight after a number: [as written, one, many].
const UNITS = [
  ["Mbit/s|Mbps", "megabit per second", "megabits per second"], ["Gbit/s|Gbps", "gigabit per second", "gigabits per second"],
  ["MB/s", "megabyte per second", "megabytes per second"], ["GB/s", "gigabyte per second", "gigabytes per second"],
  ["ms", "millisecond", "milliseconds"], ["s", "second", "seconds"], ["min", "minute", "minutes"], ["h", "hour", "hours"],
  ["[kK]i?B", "kilobyte", "kilobytes"], ["Mi?B", "megabyte", "megabytes"], ["Gi?B", "gigabyte", "gigabytes"], ["Ti?B", "terabyte", "terabytes"],
  ["°F", "degree Fahrenheit", "degrees Fahrenheit"], ["°C", "degree Celsius", "degrees Celsius"], ["%", "percent", "percent"],
].map(([form, one, many]) => [new RegExp(`(?<![\\w.])(\\d[\\d,]*(?:\\.\\d+)?)([ -]?)(?:${form})(?![\\w/])`, "g"), one, many]);

function speakUnits(text) {
  for (const [re, one, many] of UNITS) {
    text = text.replace(re, (all, n, gap, at) => (
      // "the 1990s", "the 90s" and "two 3090s" are not seconds.
      one === "second" && !gap && (/^\d{4}$/.test(n) || /\b(?:the|early|late|mid|his|her|their|my|your)[ -]['\u2019]?$/i.test(text.slice(0, at))) ? all
        : gap === "-" ? `${n} ${one}` : `${n} ${n === "1" ? one : many}`));
  }
  return text;
}

function speakable(text) {
  return speakUnits(text
    .replace(UUID_RE, "an ID")
    .replace(NAMED_HASH_RE, "$1$2")
    .replace(BRACKET_HASH_RE, "")
    .replace(LEADING_HASH_RE, "(")
    .replace(HASH_RE, "a commit")
    .replace(LONG_ID_RE, "$1")
    .replace(/\bID:? an ID\b/gi, "ID")
    .replace(PATH_RE, pathName)
    .replace(LINE_RE, "$1 line $2")
    .replace(/~(?=\d)/g, "about "));
}

// "#1058" is a task here, unless a word before it says what it is. "#1" is
// a rank as often as a task.
const speakRefs = text => text
  .replace(/\b(PRs?|pull requests?|issues?|tasks?|messages?|comments?)\s+#(\d+)\b/gi, "$1 $2")
  .replace(/(?<![\w/&#])#(\d{2,})\b(?!-)/g, "task $1")
  .replace(/(?<![\w/&#])#(\d)\b(?!-)/g, "number $1");

// Inline code: "#12" on its own is a reference; otherwise its "#" is code.
function codeWords(code) {
  if (/^#\d+$/.test(code)) return code;
  return code.replace(/#/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
}

function inlineText(children) {
  let out = "";
  let link = null; // {href, text} while inside a link
  for (const t of children || []) {
    if (t.type === "link_open") link = { href: t.attrGet("href") || "", text: "" };
    else if (t.type === "link_close") {
      const label = link.text.trim();
      out += !label || label === link.href || /^\w+:\/\//.test(label) ? " link " : label;
      link = null;
    } else if (t.type === "softbreak" || t.type === "hardbreak") {
      if (link) link.text += " "; else out += " ";
    } else if (t.type === "text" || t.type === "code_inline") {
      const words = t.type === "text" ? t.content : codeWords(t.content);
      if (link) link.text += words; else out += words;
    } else if (t.type === "math") {
      const words = speakMath(t.content) ?? "a formula on screen";
      if (link) link.text += words; else out += words;
    }
  }
  return out;
}

// End a block with a pause, unless it already ends a sentence.
function closeSentence(parts) {
  const last = parts.length ? parts[parts.length - 1].trimEnd() : "";
  if (last && !/[.!?:;]$/.test(last)) parts[parts.length - 1] = `${last}.`;
}

// The most of one message that is read aloud: about 20 minutes.
export const SPEECH_LIMIT = 20_000;

// Making the audio takes longer the longer the text is, and the second part
// is made while the first one plays. So the first is short, but never so
// short ("Yes.") that it is over before the second is there.
const LONG_TEXT = 1500;
const OPENING = { least: 400, most: 600, limit: 1200 };

// Where a small first part ends: the last sentence end between `least` and
// `most`, else the next one up to `limit`, else a word's end at `most`.
function openingEnd(text) {
  const ends = [...text.slice(0, OPENING.limit + 1).matchAll(/[.?!](?= )/g)].map(m => m.index + 1).filter(at => at >= OPENING.least);
  return ends.filter(at => at <= OPENING.most).at(-1) ?? ends[0] ?? Math.max(0, text.lastIndexOf(" ", OPENING.most));
}

// The text cut into parts the voice route takes, at sentence ends where it
// can, else between words. The first part is a small one when the text is
// long, so the reading starts soon.
export function speechParts(text, size) {
  const parts = [];
  let rest = text.trim();
  const opening = rest.length > LONG_TEXT ? openingEnd(rest) : 0;
  if (opening && opening <= size) {
    parts.push(rest.slice(0, opening));
    rest = rest.slice(opening).trim();
  }
  while (rest.length > size) {
    const cut = rest.slice(0, size + 1);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! ")) + 1;
    let at = end > 0 ? end : cut.lastIndexOf(" ");
    // One endless word: anywhere, but not inside a surrogate pair.
    if (at <= 0) at = size > 1 && /[\uD800-\uDBFF]/.test(rest[size - 1]) ? size - 1 : size;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export function speechText(markdown, limit = SPEECH_LIMIT) {
  const parts = [];
  let rows = -1; // body rows of the table being passed over
  let codeBlocks = 0; // in a row, named together
  const nameCode = () => {
    if (codeBlocks) parts.push(codeBlocks === 1 ? "There's a code block on screen." : `There are ${codeBlocks} code blocks on screen.`);
    codeBlocks = 0;
  };
  for (const t of parseMarkdown(markdown)) {
    if (t.type === "fence" || t.type === "code_block") { codeBlocks++; continue; }
    if (t.type === "math_block") {
      nameCode();
      parts.push(speakMath(t.content) ?? "There's a formula on screen");
      closeSentence(parts);
      continue;
    }
    if (t.type === "table_open") { nameCode(); rows = 0; continue; }
    if (t.type === "table_close") {
      parts.push(`There's a table on screen with ${rows} ${rows === 1 ? "row" : "rows"}.`);
      rows = -1;
      continue;
    }
    if (rows >= 0) { if (t.type === "tr_open") rows++; else if (t.type === "thead_close") rows = 0; continue; }
    if (t.type === "inline") { nameCode(); parts.push(inlineText(t.children)); }
    else if (BLOCK_ENDS.has(t.type)) closeSentence(parts);
  }
  nameCode();
  let text = speakable(speakRefs(parts.join(" ").replace(URL_RE, "link")))
    .replace(EMOJI_RE, "")
    .replace(/[*_~`#>|]+/g, " ")
    .replace(/\s+([.,!?;:])/g, "$1")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length > limit) {
    const cut = text.slice(0, limit - 40);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
    text = `${end > limit / 2 ? cut.slice(0, end + 1) : cut} The rest is cut short.`;
  }
  return text;
}
