// The owner's message composer, its send and retry logic, and resend.
import { replySnippet } from "./replies.js";
import { confirmDialog } from "./dialogs.js";
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { newClientId, plural } from "./shared.js";
import { api } from "./api.js";
import { deliveryOutcome, draftClientId, unansweredOutcome } from "./outcome.js";
import { COMPACT_LAYOUT, useMedia } from "./use-media.js";
import { AttachmentPicker, useAttachments } from "./attachments.js";
import { readJSON, writeJSON, writeStored } from "./storage.js";
import { MicButton, VoicePicker, useVoiceStatus } from "./voice.js";

// Send one owner message and say what the hub's answer proves. Null when
// the hub does not answer at all.
async function ownerSend(message) {
  const res = await api("/owner/send", { json: message });
  return res.status ? deliveryOutcome(res.status >= 200 && res.status < 300, res.body) : null;
}

// Retrying a failed owner send makes a new message. Unknown outcomes require
// confirmation because the agent may already have the first. Keep this new
// attempt's client id if its answer is lost, so another click cannot duplicate it.
export function Resend({ m, refresh }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [note, setNote] = useState("");
  const clientId = useRef(null);
  const resend = async () => {
    if (busy || sent) return;
    if (m.status === "unknown" && !await confirmDialog(
      "The agent may already have it. Send it again as a new message?"
    )) return;
    if (!clientId.current) clientId.current = newClientId();
    setBusy(true);
    setNote("");
    const outcome = await ownerSend({ recipient: m.recipient, content: m.content, context: m.context, attachments: m.attachments || [], reply_to: m.reply_to ?? null, client_id: clientId.current });
    if (!outcome) setNote(`not confirmed: ${unansweredOutcome().reason}`);
    else if (outcome.status === "delivered") setSent(true);
    else setNote(`${outcome.status}: ${outcome.reason}`);
    setBusy(false);
    refresh();
  };
  return html`<button type="button" class="resend" disabled=${busy || sent} onClick=${resend}
    aria-label=${m.status === "failed" ? `Retry message ${m.id}` : null}
    title="Send again as a new message">${busy ? "sending…" : sent ? "sent" : m.status === "failed" ? "retry" : "send again"}</button>${note && html` <span class="ctx" role="status">${note}</span>`}`;
}

// Messages the owner has sent that the server has not confirmed yet. Composers
// announce them here so the thread can show them the moment send is pressed.
export const pendingSends = new EventTarget();
let pendingSeq = 0;

// Which reply a message answers, quote included.
const replyKey = r => (r ? `${r.id}\u0000${r.quote || ""}` : "");

// Waits before re-sending a message whose answer was lost. The server knows
// the message by its client id, so a re-send never delivers it twice.
const RESEND_DELAYS_MS = [1000, 3000, 6000];

export function MessageComposer({ recipient, refresh, autoFocus = false, focused = false, replyTo = null, clearReply = () => {} }) {
  const narrow = useMedia(COMPACT_LAYOUT);
  const compact = focused && narrow;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [text, setText] = useState("");
  const [images, setImages] = useState([]);
  const [status, setStatus] = useState(null);
  const [sending, setSending] = useState(false);
  // The unconfirmed send this draft came back from: {clientId, text, images}.
  const [retryOf, setRetryOf] = useState(null);
  const reply = replyTo || retryOf?.replyTo;
  const cancelReply = () => { clearReply(); setRetryOf(null); };
  const composerRef = useRef(null);
  // Where the cursor was when the textarea lost focus (to the mic button):
  // dictated words go there. Null means the end.
  const cursor = useRef(null);
  const voice = useVoiceStatus();
  // Send pressed during dictation: the mic stops, and the message goes once
  // its words are in the draft. awaitingMic blocks a second Send and locks
  // the draft (no typing, clearing or attachment changes) meanwhile;
  // autoSend is set with the transcript and fires on the next render.
  const mic = useRef(null);
  const [micPhase, setMicPhase] = useState("idle");
  const [awaitingMic, setAwaitingMic] = useState(false);
  const [autoSend, setAutoSend] = useState(false);
  // The same intent, set synchronously: two key events can arrive before
  // the state above renders.
  const sendIntent = useRef(false);
  // The reply the owner saw when pressing Send. If it changes before the
  // words arrive, the send is called off rather than going to another message.
  const sentReply = useRef("");
  const dropIntent = () => { sendIntent.current = false; setAwaitingMic(false); setAutoSend(false); };
  // Call off a pending send: the words still land in the draft, unsent.
  const cancelPending = () => { mic.current?.cancelSend(); dropIntent(); };
  const replyChanged = () => setStatus({ tone: "warning",
    message: "The reply changed, so nothing was sent. The words stay in the draft." });
  const draftKey = `agent-swarm:draft:${recipient}:thread`;
  // A failed upload calls off a pending send, so the message never goes
  // without its file and the upload's error stays on screen.
  const attachments = useAttachments(images, setImages, message => {
    if (sendIntent.current) cancelPending();
    setStatus({ tone: "error", message });
  }, draftKey);
  const { uploading, dragging } = attachments;
  useEffect(() => {
    const draft = readJSON(draftKey);
    setText(draft?.text || "");
    setImages(Array.isArray(draft?.images) ? draft.images : []);
    setRetryOf(draft?.retryOf || null);
    setStatus(null);
    cursor.current = null;
    dropIntent();
  }, [draftKey]);
  // On an agent's page the reply box takes focus, so typing starts the reply
  // without clicking it first. Not on touch screens, where focus opens the
  // keyboard, and not away from a field the owner is already typing in.
  useEffect(() => {
    const el = composerRef.current;
    const busy = document.activeElement?.closest?.("input, textarea, select, [contenteditable]");
    if (autoFocus && el && (!busy || busy === el) && !matchMedia("(pointer: coarse)").matches) {
      el.focus({ preventScroll: true });
    }
  }, [autoFocus, recipient]);
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text, compact]);
  useEffect(() => {
    if (replyTo) composerRef.current?.focus({ preventScroll: true });
  }, [replyTo]);
  useEffect(() => {
    let timer;
    const onOutcome = (e) => {
      if (e.detail.draftKey !== draftKey) return;
      const { status: next, draft } = e.detail;
      if (draft) {
        setText(t => t || draft.text);
        setImages(imgs => (imgs.length ? imgs : draft.images));
        setRetryOf(draft.retryOf || null);
      }
      setStatus(next);
      clearTimeout(timer);
      if (next.tone === "sent") timer = setTimeout(() => setStatus(s => (s === next ? null : s)), 2500);
    };
    pendingSends.addEventListener("outcome", onOutcome);
    return () => { clearTimeout(timer); pendingSends.removeEventListener("outcome", onOutcome); };
  }, [draftKey]);
  // Keep the draft (text and uploaded images) across reloads. Saved in
  // a layout effect, which runs with the render, so a key press that leaves
  // the page right after typing (Alt+] to a teammate) cannot outrun it.
  const loadedKey = useRef(null);
  useLayoutEffect(() => {
    if (loadedKey.current !== draftKey) { loadedKey.current = draftKey; return; }
    writeJSON(draftKey, text || images.length ? { text, images, retryOf } : null);
  }, [draftKey, text, images, retryOf]);
  const hasContent = !!text.trim() || images.length > 0;
  const micBusy = micPhase === "recording" || micPhase === "transcribing";
  const ready = !sending && uploading === 0;
  // While the browser asks for the mic, Send waits: a recording is coming.
  const waiting = awaitingMic || autoSend;
  const canSend = ready && !waiting && micPhase !== "starting" && (hasContent || micBusy);
  const send = async (e, auto = false) => {
    e?.preventDefault();
    if (!auto) {
      if (!canSend || sendIntent.current) return;
      if (micBusy) {
        // Mark the send first: finish() can fail at once, and its error
        // must be what clears it.
        sendIntent.current = true;
        sentReply.current = replyKey(reply);
        setAwaitingMic(true);
        setStatus({ tone: "pending", message: "transcribing, then sending…", mic: true });
        if (mic.current?.finish()) return;
        // The recording had already ended: send what is in the draft.
        dropIntent();
        setStatus(null);
      }
    }
    if (!ready || !hasContent) return;
    const content = [reply?.quote && `> ${reply.quote}`, text.trim()].filter(Boolean).join("\n\n");
    const replyId = reply?.id || null;
    clearReply();
    // Clear the composer and show the message in the thread right away; the
    // server confirms delivery afterwards, and a failure restores the draft.
    const payload = { text, images, reply_to: replyId, replyTo: reply };
    const clientId = draftClientId(payload, retryOf, newClientId);
    const draft = { text, images, retryOf: { ...payload, clientId } };
    const pending = {
      id: `pending-${++pendingSeq}`, pending: true, status: "delivered",
      sender: "owner", recipient, content, reply_to: replyId, reply_preview: reply ? {sender:reply.sender,content:replySnippet(reply)} : null,
      attachments: images, ts: Date.now() / 1000,
    };
    setSending(true);
    setOptionsOpen(false);
    setStatus({ tone: "pending", message: "sending…" });
    setText("");
    setImages([]);
    setRetryOf(null);
    // Forget the saved draft now, not in the save effect: the first message
    // to an agent turns this lone composer into a thread with a new one,
    // which mounts before this one's effect runs and would load the old
    // draft back. A failed or unconfirmed send writes it back (keepDraft).
    writeStored(draftKey, null);
    pendingSends.dispatchEvent(new CustomEvent("add", { detail: pending }));
    // The outcome is addressed by draft key, not to this component: sending
    // the first message turns the empty panel into a thread with its own
    // composer, and that one has to show the result and get the draft back.
    const report = (tone, message, restoredDraft) => pendingSends.dispatchEvent(
      new CustomEvent("outcome", { detail: { draftKey, status: { tone, message }, draft: restoredDraft } }));
    const keepDraft = () => writeJSON(draftKey, draft);
    const attempt = async () => await ownerSend({ recipient, content, attachments: images, client_id: clientId, reply_to: replyId })
      ?? unansweredOutcome();
    // On a flaky connection the answer, not the message, is often what got
    // lost. Asking again with the same client id finds out which.
    let outcome = await attempt();
    for (const delay of RESEND_DELAYS_MS) {
      if (outcome.status !== "uncertain") break;
      report("warning", `not confirmed (${outcome.reason}); checking again…`);
      await new Promise(resolve => setTimeout(resolve, delay));
      outcome = await attempt();
    }
    if (outcome.status === "delivered") {
      report("sent", "delivered");
    } else if (outcome.status === "unknown") {
      // The paste may have landed. No draft comes back: resending is a
      // deliberate act on the marked message, not a reflex.
      report("warning", `outcome unknown: ${outcome.reason}. The agent may have it; see the marked message.`);
    } else if (outcome.status === "uncertain") {
      keepDraft();
      report("warning", `not confirmed: ${outcome.reason}. Draft kept. Sending it again unchanged will not duplicate it`, draft);
    } else {
      keepDraft();
      report("error", `delivery failed: ${outcome.reason}. Draft kept`, draft);
    }
    // Swap the placeholder for the server's copy in one step, no flicker.
    await refresh();
    pendingSends.dispatchEvent(new CustomEvent("settle", { detail: pending.id }));
    setSending(false);
  };
  const clearDraft = () => {
    setText("");
    setImages([]);
    setStatus(null);
    composerRef.current?.focus();
  };
  useEffect(() => {
    if (!autoSend || !ready) return; // an upload still running holds the send
    dropIntent();
    if (replyKey(reply) !== sentReply.current) { replyChanged(); return; }
    if (hasContent) send(null, true);
    else setStatus({ tone: "error", message: "No speech heard. Nothing sent." });
  }, [autoSend, ready]);
  useEffect(() => {
    if (!sendIntent.current || replyKey(reply) === sentReply.current) return;
    cancelPending();
    replyChanged();
  }, [replyKey(reply)]);
  const dictated = (words, thenSend = false) => {
    if (thenSend) setAutoSend(true);
    if (!words) return;
    setText(t => {
      const at = cursor.current !== null && cursor.current <= t.length ? cursor.current : t.length;
      const before = t.slice(0, at), after = t.slice(at);
      const joined = `${before}${before && !/\s$/.test(before) ? " " : ""}${words}`;
      cursor.current = joined.length;
      return `${joined}${after && !/^\s/.test(after) ? " " : ""}${after}`;
    });
    // Words replace the mic's own notices; an upload error or a called-off
    // send stays on screen.
    setStatus(s => (s?.mic ? null : s));
  };
  // Keyed by recipient: switching threads unmounts it, which stops the mic and
  // drops a transcription still on its way, so nothing reaches the new thread.
  const micButton = html`<${MicButton} key=${recipient} status=${voice} disabled=${sending || waiting} onText=${dictated}
    onPhase=${setMicPhase} handle=${mic}
    onError=${message => { dropIntent(); setStatus({ tone: "error", message, mic: true }); }} />`;
  const submit = html`<button class="act" type="submit" disabled=${!canSend}
    title=${micBusy && !waiting ? "Stop dictation and send" : micPhase === "starting" ? "Waiting for the microphone" : null}>
    ${sending ? "sending…" : waiting ? "transcribing…" : uploading ? "uploading…" : "send"}
  </button>`;
  const feedback = status && html`<span class=${`compose-status ${status.tone}`} role="status">${status.message}</span>`;
  const optionsId = `compose-options-${encodeURIComponent(recipient)}`;
  return html`<form class=${`composer ${compact ? "compact-composer" : ""} ${optionsOpen ? "options-open" : ""} ${dragging ? "dragging" : ""}`} onSubmit=${send} ...${sending || waiting ? {} : attachments.dropProps}>
    ${reply && html`<div class="compose-reply">
      <span>Replying to <b>${reply.sender}</b>: ${reply.quote ? `“${reply.quote}”` : replySnippet(reply)}</span>
      <button type="button" class="mini" aria-label="Cancel reply" onClick=${cancelReply}>×</button>
    </div>`}
    <div class="compose-row">
      ${compact ? html`<button type="button" class="compose-options-toggle" aria-label="Message options"
        aria-expanded=${optionsOpen} aria-controls=${optionsId}
        onClick=${() => setOptionsOpen(v => !v)}>${optionsOpen ? "×" : "+"}</button>`
        : html`<span class="mark">❯</span>`}
      <textarea ref=${composerRef} value=${text} rows=${compact ? 1 : 2} readOnly=${waiting}
        onInput=${e => setText(e.target.value)}
        onBlur=${e => { cursor.current = e.target.selectionEnd; }}
        onPaste=${sending || waiting ? undefined : attachments.onPaste}
        onKeyDown=${e => {
          // A held Enter repeats: only the first press sends.
          if (e.key === "Enter" && !e.shiftKey && !(e.metaKey || e.ctrlKey) && !e.isComposing) {
            if (e.repeat) e.preventDefault(); else send(e);
          }
          else if (e.key === "Escape" && (replyTo || retryOf?.replyTo)) { e.stopPropagation(); cancelReply(); }
        }}
        placeholder=${compact ? "Message…" : `Message ${recipient}…`} aria-label=${`Message ${recipient} as owner`} />
      ${micButton}
      ${compact && submit}
    </div>
    <${AttachmentPicker} files=${images} controls=${attachments} disabled=${sending || waiting} />
    <div id=${optionsId} class="compose-meta" hidden=${compact && !optionsOpen}>
      <span class="count">${plural(text.length, "character")}${images.length > 0 ? ` · ${plural(images.length, "file")}` : ""}</span>
      ${!compact && html`<span class="hint">Enter to send · Shift + Enter for a new line</span>`}
      <${VoicePicker} status=${voice} />
      <div class="actions">
        ${!compact && feedback}
        ${(text || images.length > 0) && html`<button type="button" class="mini" disabled=${waiting} onClick=${clearDraft}>clear</button>`}
        ${!compact && submit}
      </div>
    </div>
    ${compact && feedback}
  </form>`;
}
