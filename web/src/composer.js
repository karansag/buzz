// The owner's message composer, and resend of a failed message from the history.
import { replySnippet } from "./replies.js";
import { confirmDialog } from "./dialogs.js";
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { newClientId, plural } from "./shared.js";
import { api, controlRequest } from "./api.js";
import { deliveryOutcome, unansweredOutcome } from "./outcome.js";
import { enqueue, onSettled, outboxError, withdraw } from "./outbox.js";
import { COMPACT_LAYOUT, useMedia } from "./use-media.js";
import { AttachmentPicker, useAttachments } from "./attachments.js";
import { readJSON, readStored, writeJSON, writeStored } from "./storage.js";
import { MicButton, VoicePicker, useVoiceStatus, useWordsAtCursor } from "./voice.js";
import { heldEnter, useRetryPause } from "./one-press.js";
import { keysForm } from "./text-form.js";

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
    else if (["delivered", "held"].includes(outcome.status)) setSent(true); // held: the hub delivers it
    else setNote(`${outcome.status}: ${outcome.reason}`);
    setBusy(false);
    refresh();
  };
  return html`<button type="button" class="resend" disabled=${busy || sent} onClick=${resend}
    aria-label=${m.status === "failed" ? `Retry message ${m.id}` : null}
    title="Send again as a new message">${busy ? "sending…" : sent ? "sent" : m.status === "failed" ? "retry" : "send again"}</button>${note && html` <span class="ctx" role="status">${note}</span>`}`;
}

// Withdraw a message the hub has not typed yet. If the hub is typing it now,
// the answer comes once that has ended: cancelled, or too late.
export function CancelHeld({ m, refresh }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const cancel = async () => {
    if (busy) return;
    setBusy(true);
    setNote("");
    const result = await controlRequest(`/api/messages/${m.id}/cancel`);
    if (!result.ok) setNote(result.error ? `not cancelled: ${result.error}` : "cancel not confirmed");
    setBusy(false);
    refresh();
  };
  return html`<button type="button" class="resend" disabled=${busy || !!m.cancel_wanted} onClick=${cancel}
    aria-label=${`Cancel message ${m.id}`} title="Cancel this message: it is never typed">${busy || m.cancel_wanted ? "cancelling…" : "cancel"}</button>${note && html` <span class="ctx" role="status">${note}</span>`}`;
}

// Make a busy agent take its queued messages at once, with its harness's own
// key. The agent's machine presses it only while the screen shows a queued
// message; if it did not, say(why).
// Ids of messages pressed for. Not in the button: that can go away and come
// back with the agent's status, also before the press is answered.
const sentNow = new Set();
export function SendNow({ m, say }) {
  const [state, setState] = useState(""); // "", "busy", "sent"
  const press = async () => {
    if (sentNow.has(m.id)) return;
    sentNow.add(m.id);
    setState("busy");
    say("");
    const result = await controlRequest(`/agents/${encodeURIComponent(m.recipient)}/terminal`, { json: { send_queued: true } });
    if (result.ok) { setState("sent"); return; }
    sentNow.delete(m.id);
    say(result.error ? `not pressed: ${result.error}` : "not confirmed: check the terminal before you try again");
    setState("");
  };
  useEffect(() => {
    if (state !== "sent") return;
    const timer = setTimeout(() => setState(""), 3000);
    return () => clearTimeout(timer);
  }, [state]);
  if (state === "sent") return html`<span class="ctx" role="status">sent</span>`;
  if (state === "" && sentNow.has(m.id)) return null;
  return html`<button type="button" class="resend send-now" disabled=${state === "busy"} onClick=${press}
    aria-label=${`Send message ${m.id} now`}
    title="Do not wait for the end of the turn: the agent takes all its queued messages now">${state === "busy" ? "sending…" : "send now"}</button>`;
}

// A typed message a restart or switch waits for until it shows in the
// agent's transcript: the owner may say it reached the agent, or does not matter.
export function MarkSeen({ m, refresh }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const seen = async () => {
    if (busy) return;
    setBusy(true);
    setNote("");
    const result = await controlRequest(`/api/messages/${m.id}/seen`);
    if (!result.ok) setNote(result.error ? `not marked: ${result.error}` : "not confirmed");
    setBusy(false);
    refresh();
  };
  return html`<button type="button" class="resend" disabled=${busy} onClick=${seen}
    aria-label=${`Mark message ${m.id} seen`}
    title="The agent has this message (or it does not matter): a restart or switch no longer waits for it in the transcript">${busy ? "marking…" : "seen"}</button>${note && html` <span class="ctx" role="status">${note}</span>`}`;
}

// A draft changed outside its composer (an outbox message edited back).
const draftEvents = new EventTarget();
const mountedDrafts = new Set(); // draft keys with a composer open
const joinText = (before, after) => {
  const head = (before || "").replace(/\s+$/, "");
  return head ? `${head}\n\n${after}` : after;
};
const joinImages = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(b || [])])];
const draftKeyFor = recipient => `agent-swarm:draft:${recipient}:thread`;

// Put an outbox message's text into its agent's draft. Text already in the
// draft stays: the message's text goes after it, and its files join the
// draft's. False when the text is not safe there: neither saved, nor in an
// open composer (which merges it into what it holds, saved or not).
function intoDraft(item) {
  const key = draftKeyFor(item.recipient);
  const mounted = mountedDrafts.has(key);
  const draft = readJSON(key) || {};
  const merged = { text: joinText(draft.text, item.text ?? item.content),
    images: joinImages(draft.images, item.attachments), reply: draft.reply || item.reply || null };
  writeJSON(key, merged);
  if (readStored(key) !== JSON.stringify(merged) && !mounted) return false;
  if (mounted) draftEvents.dispatchEvent(new CustomEvent("reload", { detail: { key, item } }));
  return true;
}

// Take a message out of the outbox and back into its agent's draft, once the
// hub says that the agent does not get it. The entry says how that goes.
export const editIntoDraft = item => withdraw(item, { wish: "edit", take: intoDraft });

// Which reply a message answers, quote included.
const replyKey = r => (r ? `${r.id}\u0000${r.quote || ""}` : "");


// hidden: walkie-talkie mode covers it. It stays mounted, so its draft
// survives, but its mic button goes: that stops a dictation (its tracks, its
// transcription and a Send waiting on it), so the two never record at once.
export function MessageComposer({ recipient, refresh, autoFocus = false, focused = false, replyTo = null, clearReply = () => {}, hidden = false }) {
  const narrow = useMedia(COMPACT_LAYOUT);
  const compact = focused && narrow;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [text, setText] = useState("");
  const [images, setImages] = useState([]);
  const [status, setStatus] = useState(null);
  // A reply that came back into the draft with an edited outbox message.
  const [draftReply, setDraftReply] = useState(null);
  const reply = replyTo || draftReply;
  const cancelReply = () => { clearReply(); setDraftReply(null); };
  const composerRef = useRef(null);
  const { cursor, insert } = useWordsAtCursor(composerRef, setText);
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
  const pause = useRetryPause(); // after a failed dictation
  const dropIntent = () => { sendIntent.current = false; setAwaitingMic(false); setAutoSend(false); };
  // Call off a pending send: the words still land in the draft, unsent.
  const cancelPending = () => { mic.current?.cancelSend(); dropIntent(); };
  const replyChanged = () => setStatus({ tone: "warning",
    message: "The reply changed, so nothing was sent. The words stay in the draft." });
  const draftKey = draftKeyFor(recipient);
  // A failed upload calls off a pending send, so the message never goes
  // without its file and the upload's error stays on screen.
  const attachments = useAttachments(images, pause.edit(setImages), message => {
    if (sendIntent.current) cancelPending();
    setStatus({ tone: "error", message });
  }, draftKey);
  const { uploading, dragging } = attachments;
  const loadDraft = () => {
    const draft = readJSON(draftKey);
    setText(draft?.text || "");
    setImages(Array.isArray(draft?.images) ? draft.images : []);
    setDraftReply(draft?.reply || null);
  };
  useEffect(() => {
    loadDraft();
    setStatus(null);
    cursor.current = null;
    pause.clear(); // the failure was another thread's
    dropIntent();
    // An outbox message edited back into this draft (editIntoDraft). A send
    // waiting on the mic is called off: the owner is editing, not sending.
    const reload = e => {
      if (e.detail.key !== draftKey) return;
      if (sendIntent.current) {
        cancelPending();
        setStatus({ tone: "warning", message: "An edited message came back into the draft, so nothing was sent." });
      }
      // Into what the composer holds now, which may be newer than storage.
      const { item } = e.detail;
      pause.clear();
      setText(t => joinText(t, item.text ?? item.content));
      setImages(i => joinImages(i, item.attachments));
      setDraftReply(r => r || item.reply || null);
    };
    mountedDrafts.add(draftKey);
    draftEvents.addEventListener("reload", reload);
    return () => { mountedDrafts.delete(draftKey); draftEvents.removeEventListener("reload", reload); };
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
  // What happened to this agent's outbox messages. By recipient, not by
  // component: the first message to an agent turns the lone composer into
  // a thread with a composer of its own, which reports the outcome.
  useEffect(() => {
    let timer;
    const off = onSettled(e => {
      if (e.detail.recipient !== recipient) return;
      const { ok, status: hub, kind, reason } = e.detail;
      const next = ok
        ? (hub === "delivered" ? { tone: "sent", message: "delivered" }
          : hub === "held" ? { tone: "sent", message: "waiting: the hub delivers it when the agent is ready" }
          : hub === "cancelled" ? { tone: "warning", message: "cancelled: the agent does not get it" }
          : { tone: "warning", message: `outcome unknown: ${reason}. The agent may have it; see the marked message.` })
        : { tone: kind === "transient" ? "warning" : "error",
          message: `not sent: ${reason}. It waits in the outbox${kind === "transient" ? " and will be tried again" : ""}.${outboxError() ? ` ${outboxError()}` : ""}` };
      setStatus(next);
      clearTimeout(timer);
      if (next.tone === "sent") timer = setTimeout(() => setStatus(st => (st === next ? null : st)), 2500);
    });
    return () => { clearTimeout(timer); off(); };
  }, [recipient]);
  // Keep the draft (text and uploaded images) across reloads. Saved in
  // a layout effect, which runs with the render, so a key press that leaves
  // the page right after typing (Alt+] to a teammate) cannot outrun it.
  const loadedKey = useRef(null);
  useLayoutEffect(() => {
    if (loadedKey.current !== draftKey) { loadedKey.current = draftKey; return; }
    writeJSON(draftKey, text || images.length || draftReply ? { text, images, reply: draftReply } : null);
  }, [draftKey, text, images, draftReply]);
  const hasContent = !!text.trim() || images.length > 0;
  const micBusy = micPhase === "recording" || micPhase === "transcribing";
  const ready = uploading === 0;
  // While the browser asks for the mic, Send waits: a recording is coming.
  const waiting = awaitingMic || autoSend;
  const sendable = phase => ready && !waiting && phase !== "starting" && (hasContent || phase !== "idle");
  const canSend = sendable(micPhase);
  const send = async (e, auto = false) => {
    e?.preventDefault();
    if (!auto) {
      // Ask the mic itself: micPhase lags a paint behind it, and a Send just
      // after the mic would go with the typed text alone.
      const phase = mic.current?.phase() ?? "idle";
      if (!sendable(phase) || sendIntent.current || pause.on()) return;
      if (phase !== "idle") {
        // Mark the send first: finish() can fail at once, and its error
        // must be what clears it.
        sendIntent.current = true;
        sentReply.current = replyKey(reply);
        setAwaitingMic(true);
        setStatus({ tone: "pending", message: "transcribing, then sending…", mic: true });
        if (mic.current.finish()) return;
        // The recording had already ended: send what is in the draft.
        dropIntent();
        setStatus(null);
      }
    }
    if (!ready || !hasContent) return;
    const content = [reply?.quote && `> ${reply.quote}`, text.trim()].filter(Boolean).join("\n\n");
    // Into the outbox, saved before any request: from here a failed send,
    // a hub restart or a reload cannot lose it. The outbox sends it.
    enqueue({
      client_id: newClientId(), recipient, content, attachments: images, text,
      reply_to: reply?.id || null,
      reply_preview: reply ? { sender: reply.sender, content: replySnippet(reply) } : null,
      reply: reply ? { id: reply.id, sender: reply.sender, quote: reply.quote || "", content: replySnippet(reply) } : null,
    });
    clearReply();
    setDraftReply(null);
    setOptionsOpen(false);
    setStatus(outboxError() ? { tone: "warning", message: outboxError() } : null);
    setText("");
    setImages([]);
    // Forget the saved draft now, not in the save effect: the first message
    // to an agent turns this lone composer into a thread with a new one,
    // which mounts before this one's effect runs and would load the old
    // draft back.
    writeStored(draftKey, null);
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
    else { pause.start(); setStatus({ tone: "error", message: "No speech heard. Nothing sent." }); }
  }, [autoSend, ready]);
  // Answering another message, or none, is an edit too.
  useLayoutEffect(() => { pause.clear(); }, [replyKey(reply)]);
  // Walkie mode took over: the mic button unmounts below, which stops the
  // dictation and drops its words. A Send waiting on them is called off.
  const wasHidden = useRef(hidden);
  useEffect(() => {
    if (hidden && !wasHidden.current && (micBusy || micPhase === "starting" || sendIntent.current)) {
      dropIntent();
      setStatus({ tone: "warning", message: "Dictation stopped for walkie-talkie mode. Nothing was sent; the typed draft is kept.", mic: true });
    }
    wasHidden.current = hidden;
  }, [hidden]);
  useEffect(() => {
    if (!sendIntent.current || replyKey(reply) === sentReply.current) return;
    cancelPending();
    replyChanged();
  }, [replyKey(reply)]);
  const dictated = (words, thenSend = false) => {
    if (thenSend) setAutoSend(true);
    if (!words) return;
    insert(words);
    // Words replace the mic's own notices; an upload error or a called-off
    // send stays on screen.
    setStatus(s => (s?.mic ? null : s));
  };
  // Keyed by recipient: switching threads unmounts it, which stops the mic and
  // drops a transcription still on its way, so nothing reaches the new thread.
  const micButton = html`<${MicButton} key=${recipient} hold=${() => focused || !keysForm()} status=${voice} disabled=${waiting} onText=${dictated}
    onPhase=${setMicPhase} handle=${mic}
    onError=${message => { pause.start(); dropIntent(); setStatus({ tone: "error", message, mic: true }); }} />`;
  const submit = html`<button class="act" type="submit" disabled=${!canSend}
    title=${micBusy && !waiting ? "Stop dictation and send" : micPhase === "starting" ? "Waiting for the microphone" : null}>
    ${waiting ? "transcribing…" : uploading ? "uploading…" : "send"}
  </button>`;
  const feedback = status && html`<span class=${`compose-status ${status.tone}`} role="status">${status.message}</span>`;
  const optionsId = `compose-options-${encodeURIComponent(recipient)}`;
  return html`<form class=${`composer ${compact ? "compact-composer" : ""} ${optionsOpen ? "options-open" : ""} ${dragging ? "dragging" : ""}`} hidden=${hidden} onSubmit=${send} onKeyDown=${heldEnter} ...${waiting ? {} : attachments.dropProps}>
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
        onInput=${e => pause.edit(setText)(e.target.value)}
        onBlur=${e => { cursor.current = e.target.selectionEnd; }}
        onPaste=${waiting ? undefined : attachments.onPaste}
        onKeyDown=${e => {
          // A held Enter repeats: only the first press sends.
          if (e.key === "Enter" && !e.shiftKey && !(e.metaKey || e.ctrlKey) && !e.isComposing) {
            if (e.repeat) e.preventDefault(); else send(e);
          }
          else if (e.key === "Escape" && reply) { e.stopPropagation(); cancelReply(); }
        }}
        placeholder=${compact ? "Message…" : `Message ${recipient}…`} aria-label=${`Message ${recipient} as owner`} />
      ${!hidden && micButton}
      ${compact && submit}
    </div>
    <${AttachmentPicker} files=${images} controls=${attachments} disabled=${waiting} />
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
