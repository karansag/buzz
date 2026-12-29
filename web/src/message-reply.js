// Replying to one message, the same in a chat and in a task's thread: the
// buttons and the menu on the message, the line over the text box, and the
// quote that leads back to the original.
import { html } from "htm/preact";
import { useLayoutEffect, useState } from "preact/hooks";
import { showNotice } from "./dialogs.js";
import { selectionText } from "./math-copy.js";
import { replySnippet, selectedReplyQuote } from "./replies.js";

// Whether the text is on the clipboard now. A page without https has none.
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// `more` says what else the menu has: a mouse opens it with a right-click, a
// finger with this button.
export const ReplyButtons = ({ id, what = "message", more, disabled = false, onReply, onMore }) => html`<button type="button" class="msg-reply" disabled=${disabled}
    title=${`Reply to this ${what}`} aria-label=${`Reply to ${what} ${id}`} onClick=${onReply}>↩<span class="msg-reply-label"> reply</span></button>
  <button type="button" class="msg-reply msg-more" aria-haspopup="menu" title=${more}
    aria-label=${`More for ${what} ${id}`} onClick=${onMore}>⋯</button>`;

// The open menu, or null. It goes with a click elsewhere, a scroll or Esc.
export function useMessageMenu() {
  const [menu, setMenu] = useState(null);
  // A layout effect, so the listeners go as soon as the menu closes: a late
  // cleanup would swallow the Escape that cancels the reply.
  useLayoutEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    // Prevented too, or it would also close the window the message is in.
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
    addEventListener("click", close);
    addEventListener("scroll", close, true);
    addEventListener("keydown", onKey, true);
    return () => {
      removeEventListener("click", close);
      removeEventListener("scroll", close, true);
      removeEventListener("keydown", onKey, true);
    };
  }, [menu]);
  return [menu, setMenu];
}

// Where the menu opens for this click, and what is selected in the message.
export function menuAt(e, text) {
  e.preventDefault();
  e.stopPropagation(); // the click that opens it must not close it
  const quote = selectedReplyQuote(e.currentTarget.closest(".msg").querySelector(text), window.getSelection(), selectionText);
  return { quote, x: Math.min(e.clientX, innerWidth - 160), y: Math.min(e.clientY, innerHeight - 160) };
}

export function MessageMenu({ menu, close, text, disabled = false, onReply, children }) {
  return html`<div class="msg-menu" role="menu" style=${{ left: `${menu.x}px`, top: `${menu.y}px` }}
      onClick=${e => e.stopPropagation()}>
    <button type="button" role="menuitem" autofocus disabled=${disabled} onClick=${() => { onReply(menu.quote); close(); }}>↩ reply</button>
    <button type="button" role="menuitem" onClick=${async () => { close(); if (!await copyText(text)) showNotice("Could not copy the text."); }}>copy text</button>
    ${children}
  </div>`;
}

export const ReplyingTo = ({ reply, disabled = false, cancel }) => html`<div class="compose-reply">
  <span>Replying to <b>${reply.sender}</b>: ${reply.quote ? `“${reply.quote}”` : replySnippet(reply)}</span>
  <button type="button" class="mini" aria-label="Cancel reply" disabled=${disabled} onClick=${cancel}>×</button>
</div>`;

export const ReplyQuote = ({ sender, text, ...rest }) => html`<button type="button" class="reply-quote" ...${rest}>
  <strong>${sender}</strong>
  <span>${text}</span>
</button>`;

// Bring a quote's original into sight, from its start if it is taller than
// `room`, and flash it.
export function showOriginal(target, room) {
  target.scrollIntoView({ block: target.offsetHeight > room ? "start" : "center", behavior: "instant" });
  target.focus({ preventScroll: true });
  target.classList.remove("reply-highlight");
  void target.offsetWidth;
  target.classList.add("reply-highlight");
}
export const endFlash = e => e.currentTarget.classList.remove("reply-highlight");
