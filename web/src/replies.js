export function replySnippet(message, limit = 100) {
  const text = (message.content || "").replace(/\s+/g, " ").trim() || "(files)";
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

// textOf gives the text of a selection (selectionText in math-copy.js, on the page).
export function selectedReplyQuote(messageBody, selection, textOf = String) {
  if (!messageBody || selection?.rangeCount !== 1 || selection.isCollapsed) return "";
  if (!messageBody.contains(selection.getRangeAt(0).commonAncestorContainer)) return "";
  const chars = Array.from(textOf(selection).trim().replace(/\s+/gu, " "));
  return chars.length <= 300 ? chars.join("") : chars.slice(0, 299).join("").trimEnd() + "…";
}
