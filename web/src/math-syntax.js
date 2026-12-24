// Where LaTeX math stands in a message: $...$ and \(...\) in a line,
// $$...$$ and \[...\] on their own. No imports, so newlines.js can use it.
//
// Most dollar signs in messages are money or shell text ("$5 and $10",
// "$HOME/$USER"), so a single $ counts as math only when it is written like
// it: no space just inside either sign, no letter or digit just outside, and
// not one of the shapes in looksLikeMath.

const PAIRS = { "$$": "$$", "\\(": "\\)", "\\[": "\\]" };
const WORD = /[\p{L}\p{N}_]/u;
const MATHY = /[\\^_={}<>+*]/;
const WORDS = /(?<![\p{L}\p{N}])\p{L}{2,}(?![\p{L}\p{N}])/gu;

const wordCount = text => (text.match(WORDS) || []).length;

// The end of a formula that opens before `from`: the next `close` that no
// backslash escapes, or -1. A code span in between ends the search, and so
// does another opening sign, which keeps a line of many "\(" linear.
export function findClose(src, from, max, close) {
  for (let i = from; i < max; i++) {
    if (src.startsWith(close, i)) return i;
    const c = src[i];
    if (c === "`") return -1;
    if (c === "\\") {
      if (close !== "$" && close !== "$$" && (src[i + 1] === "(" || src[i + 1] === "[")) return -1;
      i++;
    }
  }
  return -1;
}

// Bars that belong to no formula: "a$|b$", "| $5|tax 5$ |". Fine are pairs
// (|x|), one inside brackets (P(a|b)), and any with other signs of math.
const strayBar = tex => (tex.match(/\|/g) || []).length % 2 === 1 && !MATHY.test(tex) && !/\(.*\|.*\)/s.test(tex);

// Quoted shell text ("$2" -- "$"), a regular expression, or just "...".
const notMath = tex => /"|^[?*]|^[\s.…|]*$/.test(tex) || strayBar(tex);

// The text between $$ or \[ and its close, trimmed, or null when it is not
// math: "$$ and $$" (shell process ids), "\[see note\]" (an escaped bracket).
export function displayTex(text, open) {
  const loose = open === "$$" && /^\s|\s$/.test(text);
  if (notMath(text) || (!MATHY.test(text) && wordCount(text) >= (loose ? 1 : 2))) return null;
  return text.trim();
}

// Whether the text between two single dollar signs is math, not prose
// ("$HOME is set, 5$") or shell text.
function looksLikeMath(tex, after) {
  if (notMath(tex)) return false;
  if (/^\d[\d.,]*[kKmMbB]?\s+(?:\p{L}{2,}|[-–—])/u.test(tex) && !MATHY.test(tex)) return false; // "$5 and 6$"
  if (/^\{\w+\}|^\(/.test(tex) && /[{(]/.test(after)) return false;       // "${A}/${B}", "$(a)/$(b)"
  if (/^[A-Z][A-Z0-9]*_[A-Z0-9_]{2,}/.test(tex)) return false;             // "$MY_VAR ..."
  if (/[=/:(]$/.test(tex)) return false;                                   // "$A=$?", "$HOME/$"
  return MATHY.test(tex) || wordCount(tex) < 2;
}

// The formula that starts at `pos`: { tex, end, display }, or null. The line
// it is in starts at `start` or later.
export function mathAt(src, pos, max = src.length, start = 0) {
  const before = pos > start ? src[pos - 1] : "";
  const two = src.slice(pos, pos + 2);
  const close = PAIRS[two];
  if (close) {
    if (two === "$$" && (src[pos + 2] === "$" || before === "$")) return null;
    const end = findClose(src, pos + 2, max, close);
    if (end < 0 || end + 2 > max) return null;
    const tex = displayTex(src.slice(pos + 2, end), two);
    return tex && { tex, end: end + 2, display: two !== "\\(" };
  }
  if (src[pos] !== "$" || before === "$" || WORD.test(before)) return null;
  if (!src[pos + 1] || /\s/.test(src[pos + 1])) return null;
  const end = findClose(src, pos + 1, max, "$");
  if (end < 0) return null;
  const after = end + 1 < max ? src[end + 1] : "";
  if (/\s/.test(src[end - 1]) || after === "$" || (after && WORD.test(after))) return null;
  const tex = src.slice(pos + 1, end);
  return looksLikeMath(tex, after) ? { tex, end: end + 1, display: false } : null;
}

// The same text with each "|" inside a formula as `stand`, one character, so
// a table row is not split there. "\\|" stays: tables read it as "|".
export function hideBars(src, stand) {
  if (!src.includes("|") || !/[$\\]/.test(src)) return src;
  return src.split("\n").map(line => {
    if (!line.includes("|")) return line;
    let out = "";
    for (let i = 0; i < line.length;) {
      if (line[i] === "`") { // a code span, or a lone backtick
        const run = /^`+/.exec(line.slice(i))[0];
        const end = line.indexOf(run, i + run.length);
        const next = end < 0 ? i + run.length : end + run.length;
        out += line.slice(i, next);
        i = next;
        continue;
      }
      const end = mathAt(line, i)?.end ?? i + (line[i] === "\\" ? 2 : 1);
      const part = line.slice(i, end);
      out += part.length > 2 ? part.replace(/(?<!\\)\|/g, stand) : part;
      i = end;
    }
    return out;
  }).join("\n");
}
