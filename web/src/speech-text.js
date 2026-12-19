// What to say when a message is read aloud: its words, without the code,
// tables, URLs and formatting that only make sense on screen.
import { parseMarkdown } from "./markdown.js";

// A URL, without the punctuation that ends the sentence around it.
const URL_RE = /\b(?:https?|ftp):\/\/\S*[^\s.,;:!?)\]'"]/gi;
const EMOJI_RE = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/gu;
const BLOCK_ENDS = new Set(["paragraph_close", "heading_close", "list_item_close", "blockquote_close"]);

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
      if (link) link.text += t.content; else out += t.content;
    }
  }
  return out;
}

// End a block with a pause, unless it already ends a sentence.
function closeSentence(parts) {
  const last = parts.length ? parts[parts.length - 1].trimEnd() : "";
  if (last && !/[.!?:;]$/.test(last)) parts[parts.length - 1] = `${last}.`;
}

export function speechText(markdown, limit = 5000) {
  const parts = [];
  let inTable = 0;
  for (const t of parseMarkdown(markdown)) {
    if (t.type === "table_open") { inTable++; parts.push("(table omitted)."); continue; }
    if (t.type === "table_close") { inTable--; continue; }
    if (inTable) continue;
    if (t.type === "fence" || t.type === "code_block") parts.push("(code omitted).");
    else if (t.type === "inline") parts.push(inlineText(t.children));
    else if (BLOCK_ENDS.has(t.type)) closeSentence(parts);
  }
  let text = parts.join(" ")
    .replace(URL_RE, "link")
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
