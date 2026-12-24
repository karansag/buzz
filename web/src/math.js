// One formula as HTML. KaTeX is large, so the page loads it when the first
// message with math is rendered (math-load.js); until then, and for LaTeX it
// cannot read, the formula shows as its source.
const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeHtml = text => text.replace(/[&<>"]/g, c => ENTITIES[c]);

// Longer than this is not a formula to read, and would take long to lay out.
const MAX_TEX = 5000;

const OPTIONS = {
  output: "htmlAndMathml", // MathML is what a screen reader reads
  throwOnError: true,
  strict: "ignore",        // no console warnings for "é" or "\\" in a formula
  maxSize: 20,             // em; no rule or space larger than a message
  maxExpand: 500,
  // \href, \url, \includegraphics and \html... would let a formula link, load
  // or style things past the Markdown rules. None is rendered.
  trust: ({ command }) => { throw new Error(`${command} is not allowed`); },
};

// maxSize limits one size, and only a positive one. This limits the finished
// formula, where negative and nested sizes have added up: about 160 rows.
const MAX_EM = 200;

function tooLarge(formula) {
  for (const [style] of formula.matchAll(/style="[^"]*"/g)) {
    for (const [, em] of style.matchAll(/:-?([\d.]+(?:e[+-]?\d+)?)em/g)) if (em > MAX_EM) return true;
  }
  return false;
}

let katex = null;
let wanted = false;
let onWanted = () => {};

export function setKatex(library) { katex = library; }

// Calls `load` when a formula is rendered without KaTeX, also when one
// already was.
export function whenMathWanted(load) {
  onWanted = load;
  if (wanted) load();
}

export function renderMath(tex, { display, source }) {
  const plain = `<span class="tex${display ? " display" : ""}">${escapeHtml(source)}</span>`;
  if (tex.length > MAX_TEX) return plain;
  if (!katex) {
    wanted = true;
    onWanted();
    return plain;
  }
  try {
    const formula = katex.renderToString(tex, { ...OPTIONS, displayMode: display });
    if (tooLarge(formula)) return plain;
    return `<span class="math${display ? " display" : ""}" data-tex="${escapeHtml(source)}">${formula}</span>`;
  } catch {
    return plain;
  }
}

// A TreeWalker filter that passes over formulas, for code that marks words in
// a rendered message.
export const outsideMath = node =>
  (node.nodeType === 1 && node.classList.contains("math") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
