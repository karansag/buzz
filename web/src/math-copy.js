// Copied text has a formula's LaTeX source. The page holds each formula
// twice (laid out, and as MathML), so a plain copy would give both, jumbled.

// The selected content with each formula, also one selected in part, as its
// source; null when there is no formula in it.
function selectionWithTex(selection) {
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const formula = node => (node.nodeType === 1 ? node : node.parentElement)?.closest(".math");
  const start = formula(range.startContainer), end = formula(range.endContainer);
  if (start) range.setStartBefore(start);
  if (end) range.setEndAfter(end);
  const content = range.cloneContents();
  const formulas = content.querySelectorAll(".math");
  if (!formulas.length) return null;
  for (const math of formulas) {
    const source = document.createElement("span");
    source.style.whiteSpace = "pre-wrap";
    source.textContent = math.dataset.tex;
    math.replaceWith(source);
  }
  const box = document.createElement("div");
  box.append(content);
  return box;
}

// innerText puts the line breaks where the page shows them, but only for
// content on the page.
function shownText(box) {
  box.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  document.body.append(box);
  try { return box.innerText; } finally { box.remove(); }
}

export function selectionText(selection) {
  const box = selectionWithTex(selection);
  return box ? shownText(box) : String(selection ?? "");
}

export function copyTex(event) {
  if (event.defaultPrevented || event.target.closest?.("input, textarea")) return;
  const box = selectionWithTex(getSelection());
  if (!box) return;
  event.clipboardData.setData("text/html", box.innerHTML);
  event.clipboardData.setData("text/plain", shownText(box));
  event.preventDefault();
}
