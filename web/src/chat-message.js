// The conversation and the expanded pin use the same message bubble.
import { html } from "htm/preact";
import { highlightBoardMentions } from "./board-mentions.js";
import { AttachmentLink } from "./attachments.js";
import { highlightSearch } from "./conversation-search.js";
import { renderMarkdown } from "./markdown.js";
import { shellNewlines } from "./newlines.js";
import { ReplyPreview } from "./reply-preview.js";
import { recordingLabel, recordingLength } from "./recording-controls.js";
import { contextLabel, disp, rel } from "./shared.js";

// Where an outbox message stands, in a few words.
export function outboxLabel(item) {
  if (item.recording) return recordingLabel(item);
  if (item.wish === "discard") return item.error ? `not discarded yet: ${item.error} (asking again by itself)` : "discarding…";
  if (item.wish === "edit") return item.error ? `not taken back yet: ${item.error}. It is not sent meanwhile` : "taking it back…";
  if (item.state === "sending") return "sending…";
  if (item.state === "queued") return item.isHead ? "queued" : "queued behind an earlier message";
  const when = item.kind === "transient" ? " (retrying by itself)"
    : item.kind === "offline" ? " (retrying when the agent is back)" : "";
  return `failed: ${item.error || "not delivered"}${when}`;
}

// A message the hub has and has not typed yet. While the hub tries a waiting
// one again it is "pending" for a moment: it still waits.
export const isWaiting = m => !m.outbox && (m.status === "held" || m.status === "pending");

function waitingLabel(m) {
  if (m.cancel_wanted) return "cancelling: the hub is typing it now";
  const reason = m.held_reason || m.delivery_error;
  if (m.status === "pending" && (!reason || reason === FIRST_IN_QUEUE)) return "delivering…";
  return reason || "held";
}
// The hub's reason before its first try (HELD_QUEUED in hub.py).
const FIRST_IN_QUEUE = "held: not typed yet";

export function ChatMessage({
  m, now, messages, right, pinned, fresh, words = [], mentions,
  historyId, onContextMenu, children,
}) {
  const markup = m.content && highlightSearch(renderMarkdown(shellNewlines(m.content)), words);
  return html`<div data-message-id=${historyId} tabindex=${historyId === undefined ? null : "-1"}
      onAnimationEnd=${e => e.currentTarget.classList.remove("reply-highlight")}
      onContextMenu=${onContextMenu} class=${[
        "msg", right ? "right" : "", fresh ? "fresh" : "",
        m.status === "failed" ? "failed" : m.status === "unknown" ? "unknown"
          : isWaiting(m) ? "held" : m.status === "cancelled" ? "cancelled" : "",
        m.sender === "owner" ? "from-owner" : "", m.pending ? "pending" : "",
      ].join(" ")}>
    <div class="bubble">
      <${ReplyPreview} message=${m} messages=${messages} />
      ${m.outbox?.recording && html`<div class="voice-note">🎤 voice message${m.outbox.recording.ms ? ` · ${recordingLength(m.outbox.recording)}` : ""}</div>`}
      ${m.content && html`<div class="md" dangerouslySetInnerHTML=${{
        __html: highlightBoardMentions(markup, mentions),
      }} />`}
      ${m.attachments?.length > 0 && html`<div class=${`msg-images ${m.content ? "" : "only"}`}>
        ${m.attachments.map(name => html`<${AttachmentLink} key=${name} name=${name} />`)}
      </div>`}
    </div>
    <div class="tag">${pinned && html`<span class="pin-mark" role="img" aria-label="pinned" title="Pinned">📌</span> `}
      ${!!m.notify && html`<span class="notification-mark" role="img" aria-label="notification" title="Agent notification">🔔</span> `}
      ${disp(m.sender)}${m.context && html` · <span class="ctx">${contextLabel(m.context)}</span>`} · ${m.outbox ? html`<span class=${`outbox-state ${m.outbox.state}`} role="status">${outboxLabel(m.outbox)}</span>` : m.pending ? "sending…" : rel(m.ts, now)}
      ${m.status === "failed" && !m.outbox && html` · <span class="ctx">undelivered${m.delivery_error ? `: ${m.delivery_error}` : ""}</span>`}
      ${m.status === "unknown" && html` · <span class="ctx">outcome unknown${m.delivery_error ? `: ${m.delivery_error}` : ""}</span>`}
      ${isWaiting(m) && html` · <span class="ctx" role="status">${waitingLabel(m)}</span>`}
      ${!!m.cancel_wanted && ["delivered", "unknown"].includes(m.status) && html` · <span class="ctx">too late to cancel</span>`}
      ${m.status === "cancelled" && html` · <span class="ctx">cancelled, not delivered</span>`}
      ${children}
    </div>
  </div>`;
}
