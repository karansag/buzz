export function replySnippet(message, limit = 100) {
  const text = (message.content || "").replace(/\s+/g, " ").trim() || "(files)";
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

export function selectedReplyQuote(messageBody, selection) {
  if (!messageBody || selection?.rangeCount !== 1 || selection.isCollapsed) return "";
  if (!messageBody.contains(selection.getRangeAt(0).commonAncestorContainer)) return "";
  const chars = Array.from(selection.toString().trim().replace(/\s+/gu, " "));
  return chars.length <= 300 ? chars.join("") : chars.slice(0, 299).join("").trimEnd() + "…";
}
