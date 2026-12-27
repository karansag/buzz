// The owner's message composer, and resend of a failed message from the history.
import { replySnippet } from "./replies.js";
import { confirmDialog } from "./dialogs.js";
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { newClientId, plural } from "./shared.js";
import { api, controlRequest } from "./api.js";
import { deliveryOutcome, unansweredOutcome } from "./outcome.js";
import { enqueue, find, onSettled, outboxError, receive, recordingInto, withdraw } from "./outbox.js";
import { Recordings } from "./recording-controls.js";
import { COMPACT_LAYOUT, useMedia } from "./use-media.js";
import { AttachmentPicker, useAttachments } from "./attachments.js";
import { seenIn } from "./seen.js";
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
// key. Shown while the hub's last look at its screen has a queued message. The
// agent's machine looks again before it presses; if it did not press, say(why, until):
// the line goes when the button is "gone" or "back".
// Ids of messages pressed for. Not in the button: that can go away and come
// back with the agent's status, also before the press is answered.
const sentNow = new Set();
export function SendNow({ m, say }) {
  const [state, setState] = useState(""); // "", "busy", "sent", "none"
  const press = async () => {
    if (sentNow.has(m.id)) return;
    sentNow.add(m.id);
    setState("busy");
    say("");
    const result = await controlRequest(`/agents/${encodeURIComponent(m.recipient)}/terminal`, { json: { send_queued: true } });
    if (result.ok && result.body.queued === false) {
      // Read, or taken back into the input box. The next look tells whether it is queued again.
      sentNow.delete(m.id);
      say("nothing is queued any more", "back");
      setState("none");
      return;
    }
    if (result.ok) { setState("sent"); return; }
    sentNow.delete(m.id);
    if (result.error) say(`not pressed: ${result.error}`, "gone");
    else say("not confirmed: check the terminal before you try again");
    setState("");
  };
  useEffect(() => {
    if (state !== "sent" && state !== "none") return;
    const timer = setTimeout(() => setState(""), 3000);
    return () => clearTimeout(timer);
  }, [state]);
  if (state === "sent") return html`<span class="ctx" role="status">sent</span>`;
  if (state === "none" || (state === "" && sentNow.has(m.id))) return null;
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
  if (!after) return before || "";
  const head = (before || "").replace(/\s+$/, "");
  return head ? `${head}\n\n${after}` : after;
};
const joinImages = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(b || [])])];
export const draftKeyFor = recipient => `agent-swarm:draft:${recipient}:thread`;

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
// One without its words yet: its text and files go there at once, and its
// recording waits there for them.
export const editIntoDraft = async item => {
  const now = find(item.client_id);
  if (!now?.recording) return withdraw(item, { wish: "edit", take: intoDraft });
  if (!intoDraft(now)) return null;
  if (now.kind === "lost") withdraw(now); else recordingInto(now.client_id, draftKeyFor(now.recipient));
  return "cancelled";
};


// hidden: walkie-talkie mode covers it. It stays mounted, so its draft
// survives, but its mic button goes: that ends a dictation, whose words still
// come into the draft, so the two never record at once.
// answers: the message this box is for, on a card that shows it (overview.js).
// The box is small there, and what it sends is a reply to that message. It has
// its own draft (draftKey) and says when it is in use: onUse({here, words}).
export function MessageComposer({ recipient, refresh, autoFocus = false, focused = false, answers = null, replyTo = null, clearReply = () => {}, hidden = false }) {
  const narrow = useMedia(COMPACT_LAYOUT);
  const compact = !!answers || (focused && narrow);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [text, setText] = useState("");
  const [images, setImages] = useState([]);
  const [status, setStatus] = useState(null);
  // A reply that came back into the draft with an edited outbox message.
  const [draftReply, setDraftReply] = useState(null);
  const picked = replyTo || draftReply;
  // A question without a message of its own goes along as a quote.
  const reply = picked || (answers && (answers.id ? answers : { ...answers, quote: answers.content.replace(/\n/g, "\n> ") }));
  const cancelReply = () => { clearReply(); setDraftReply(null); };
  const composerRef = useRef(null);
  const { cursor, insert, at } = useWordsAtCursor(composerRef, setText);
  const voice = useVoiceStatus();
  // Send pressed during a dictation: the message goes to the outbox at once,
  // as it stands, and its words are added there.
  const mic = useRef(null);
  const [micPhase, setMicPhase] = useState("idle");
  const pause = useRetryPause(); // after the mic failed
  const draftKey = answers?.draftKey || draftKeyFor(recipient);
  const attachments = useAttachments(images, pause.edit(setImages), message => setStatus({ tone: "error", message }), draftKey);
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
    // An outbox message edited back into this draft (editIntoDraft).
    const reload = e => {
      if (e.detail.key !== draftKey) return;
      // Into what the composer holds now, which may be newer than storage.
      const { item } = e.detail;
      setText(t => joinText(t, item.text ?? item.content));
      setImages(i => joinImages(i, item.attachments));
      setDraftReply(r => r || item.reply || null);
    };
    mountedDrafts.add(draftKey);
    draftEvents.addEventListener("reload", reload);
    const holds = words => !!readJSON(draftKey)?.text?.includes(words);
    const off = receive(draftKey, { take: insert, has: holds, holds });
    return () => { off(); mountedDrafts.delete(draftKey); draftEvents.removeEventListener("reload", reload); };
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
      const { ok, status: hub, kind, reason, recording } = e.detail;
      const next = ok
        ? (hub === "delivered" ? { tone: "sent", message: "delivered" }
          : hub === "held" ? { tone: "sent", message: "waiting: the hub delivers it when the agent is ready" }
          : hub === "cancelled" ? { tone: "warning", message: "cancelled: the agent does not get it" }
          : { tone: "warning", message: `outcome unknown: ${reason}. The agent may have it; see the marked message.` })
        : { tone: kind === "transient" ? "warning" : "error",
          message: `not sent: ${reason.replace(/\.$/, "")}. ${kind === "transient" ? "It waits in the outbox and will be tried again."
            : !recording ? "It waits in the outbox." : kind === "lost" ? "The message is kept above." : "The recording is kept above."}${outboxError() ? ` ${outboxError()}` : ""}` };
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
  const [here, setHere] = useState(false);
  const words = hasContent || !!draftReply || !ready;
  useLayoutEffect(() => { answers?.onUse({ here: here || micPhase !== "idle" || !ready, words }); }, [here, micPhase, ready, words]);
  // While the browser asks for the mic, Send waits: a recording is coming.
  const sendable = phase => ready && phase !== "starting" && (hasContent || phase !== "idle");
  const canSend = sendable(micPhase);
  // Two presses can come before the first one shows: the second sends nothing.
  const sentText = useRef(null);
  useLayoutEffect(() => { sentText.current = null; }, [text, images]);
  const send = e => {
    e?.preventDefault();
    // Ask the mic itself: micPhase lags a paint behind it, and a Send just
    // after the mic would go with the typed text alone.
    const phase = mic.current?.phase() ?? "idle";
    if (!sendable(phase) || pause.on()) return;
    const message = {
      recipient, attachments: images, text, seen_message_id: answers ? answers.id : seenIn(recipient), ...(answers && { answers: answers.key }),
      reply_to: reply?.id || null,
      reply_preview: reply ? { sender: reply.sender, content: replySnippet(reply) } : null,
      reply: reply ? { id: reply.id, sender: reply.sender, quote: reply.quote || "", content: replySnippet(reply) } : null,
    };
    // Into the outbox, saved before any request: from here a failed send, a
    // hub restart or a reload cannot lose it. The outbox sends it, once it
    // has the words of a recording (send returns false when they are in).
    if (sentText.current === text && phase === "idle" && hasContent) return;
    if (phase === "idle" || !mic.current.send({ ...message, at: at() })) {
      if (!hasContent) return;
      const content = [reply?.quote && `> ${reply.quote}`, text.trim()].filter(Boolean).join("\n\n");
      enqueue({ client_id: newClientId(), content, ...message });
    }
    sentText.current = text;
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
    setHere(false); // what is sent needs the box no more, until the next key
    answers?.onUse({ here: false, words: false, done: true });
  };
  const clearDraft = () => {
    setText("");
    setImages([]);
    setStatus(null);
    composerRef.current?.focus();
  };
  // Answering another message, or none, is an edit too.
  useLayoutEffect(() => { pause.clear(); }, [reply?.id, reply?.quote]);
  // Walkie mode took over: the mic button unmounts below, which ends the
  // dictation.
  const wasHidden = useRef(hidden);
  useEffect(() => {
    if (hidden && !wasHidden.current && (micBusy || micPhase === "starting")) {
      setStatus({ tone: "warning", message: "Dictation stopped for walkie-talkie mode. Nothing was sent; its words come into the draft.", mic: true });
    }
    wasHidden.current = hidden;
  }, [hidden]);
  // Keyed by recipient: switching threads unmounts it, which ends a dictation;
  // its words wait for this agent's draft to open again.
  const micButton = html`<${MicButton} key=${recipient} into=${draftKey} hold=${() => (answers ? composerRef.current?.form.contains(document.activeElement) : focused || !keysForm())} status=${voice}
    onPhase=${phase => { setMicPhase(phase); if (phase === "recording") setStatus(s => (s?.mic ? null : s)); }} handle=${mic}
    onError=${(message, listed) => { pause.start(); if (!listed) setStatus({ tone: "error", message, mic: true }); }} />`;
  const submit = html`<button class="act" type="submit" disabled=${!canSend}
    title=${micPhase === "recording" ? "Stop dictation and send" : micPhase === "starting" ? "Waiting for the microphone" : null}>
    ${uploading ? "uploading…" : "send"}
  </button>`;
  const feedback = status && html`<span class=${`compose-status ${status.tone}`} role="status">${status.message}</span>`;
  const optionsId = `compose-options-${encodeURIComponent(recipient)}`;
  return html`<form class=${`composer ${compact ? "compact-composer" : ""} ${optionsOpen ? "options-open" : ""} ${dragging ? "dragging" : ""}`} hidden=${hidden} onSubmit=${send} onKeyDown=${heldEnter}
    onFocusIn=${() => setHere(true)} onInput=${() => setHere(true)} onFocusOut=${e => { if (!e.currentTarget.contains(e.relatedTarget)) setHere(false); }} ...${attachments.dropProps}>
    ${picked && html`<div class="compose-reply">
      <span>Replying to <b>${reply.sender}</b>: ${reply.quote ? `“${reply.quote}”` : replySnippet(reply)}</span>
      <button type="button" class="mini" aria-label="Cancel reply" onClick=${cancelReply}>×</button>
    </div>`}
    <div class="compose-row">
      ${compact ? html`<button type="button" class="compose-options-toggle" aria-label="Message options"
        aria-expanded=${optionsOpen} aria-controls=${optionsId}
        onClick=${() => setOptionsOpen(v => !v)}>${optionsOpen ? "×" : "+"}</button>`
        : html`<span class="mark">❯</span>`}
      <textarea ref=${composerRef} value=${text} rows=${compact ? 1 : 2}
        onInput=${e => pause.edit(setText)(e.target.value)}
        onBlur=${e => { cursor.current = e.target.selectionEnd; }}
        onPaste=${attachments.onPaste}
        onKeyDown=${e => {
          // A held Enter repeats: only the first press sends.
          if (e.key === "Enter" && !e.shiftKey && !(e.metaKey || e.ctrlKey) && !e.isComposing) {
            if (e.repeat) e.preventDefault(); else send(e);
          }
          else if (e.key === "Escape" && picked) { e.stopPropagation(); cancelReply(); }
        }}
        placeholder=${answers ? `Answer ${recipient}…` : compact ? "Message…" : `Message ${recipient}…`} aria-label=${`Message ${recipient} as owner`} />
      ${!hidden && micButton}
      ${compact && submit}
    </div>
    <${AttachmentPicker} files=${images} controls=${attachments} />
    <${Recordings} into=${[draftKey]} />
    <div id=${optionsId} class="compose-meta" hidden=${compact && !optionsOpen}>
      <span class="count">${plural(text.length, "character")}${images.length > 0 ? ` · ${plural(images.length, "file")}` : ""}</span>
      ${!compact && html`<span class="hint">Enter to send · Shift + Enter for a new line</span>`}
      <${VoicePicker} status=${voice} />
      <div class="actions">
        ${!compact && feedback}
        ${(text || images.length > 0) && html`<button type="button" class="mini" onClick=${clearDraft}>clear</button>`}
        ${!compact && submit}
      </div>
    </div>
    ${compact && feedback}
  </form>`;
}
