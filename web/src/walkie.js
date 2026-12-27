// Walkie-talkie mode in a conversation with an agent: one big talk button
// in place of the message box. A recording goes through the outbox, which
// transcribes and sends it (outbox.js); the agent's replies are read aloud
// through the hub's voice route, as a short summary when the hub can make
// one in time. The state machine is in walkie-machine.js.
//
// Low-bandwidth mode: replies are still read aloud here, since walkie mode
// is an explicit request for speech. Polls stay at 10 s, so a reply can take
// up to 10 s longer to arrive.
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { VOICE_CONTEXT } from "./shared.js";
import { onSettled, onWords, record, startRecording } from "./outbox.js";
import { draftKeyFor } from "./composer.js";
import { seenIn } from "./seen.js";
import { createWalkie } from "./walkie-machine.js";
import {
  MAX_RECORD_SECONDS, canRecord, enqueue as queueSpeech, onSpeech, openRecording, resumeBlocked,
  speakInFull, speakNow, speechState, stopConversation, stopSpeaking, unlockAudio,
} from "./voice.js";

export const walkieAvailable = voice => !!voice?.stt && canRecord();

// The mode per agent lives outside the components. The first message to an
// agent turns its lone message box into a thread, which remounts the panel;
// the new panel takes over the same session. When no panel holds a session
// one tick after the last one goes (the owner left the page), it ends.
const modeOn = new Set();     // agents in walkie mode
const sessions = new Map();   // agent -> state machine
const holders = new Map();    // agent -> panels mounted
const modeChanges = new EventTarget();
const speechKey = recipient => `walkie:${recipient}`;

// Called from the toggle's click. Turning the mode on unlocks audio for the
// replies there, inside that tap and before any mic is open, not in the
// talk button's press (see press in walkie-machine.js).
export function setWalkieMode(recipient, on) {
  if (on) { modeOn.add(recipient); unlockAudio(); }
  else {
    modeOn.delete(recipient);
    sessions.get(recipient)?.exit();
    sessions.delete(recipient);
  }
  modeChanges.dispatchEvent(new Event("change"));
}

export function useWalkieMode(recipient) {
  const [, changed] = useState(0);
  useEffect(() => {
    const on = () => changed(n => n + 1);
    modeChanges.addEventListener("change", on);
    return () => modeChanges.removeEventListener("change", on);
  }, []);
  return !!recipient && modeOn.has(recipient);
}

function hold(recipient) { holders.set(recipient, (holders.get(recipient) || 0) + 1); }
function letGo(recipient) {
  holders.set(recipient, (holders.get(recipient) || 1) - 1);
  setTimeout(() => {
    if (holders.get(recipient)) return;
    holders.delete(recipient);
    if (modeOn.has(recipient)) setWalkieMode(recipient, false);
  }, 0);
}

function session(recipient) {
  let walkie = sessions.get(recipient);
  if (walkie) return walkie;
  const owner = speechKey(recipient);
  walkie = createWalkie({
    agent: recipient, owner,
    // Stored piece by piece for the message box: its words go there when the
    // page ends while it records, or when it ends by itself.
    async open(onFail, signal) {
      const into = draftKeyFor(recipient);
      let stored = null, over = false;
      const opened = await openRecording((message, blob) => {
        over = true;
        if (blob) record({ into }, Promise.resolve({ blob }), stored?.id); else stored?.drop();
        onFail(blob ? `${message} What was recorded goes into the message box.` : message);
      }, signal, piece => stored?.piece(piece));
      stored = startRecording(into);
      const keep = () => record({ into }, opened.stop().then(blob => (blob ? { blob } : { error: "Nothing was recorded." })), stored.id);
      return { id: stored.id, keep, stop: opened.stop, cancel: () => { opened.cancel(); if (!over) stored.drop(); } };
    },
    send: (blob, id) => record({ recipient, context: VOICE_CONTEXT, seen_message_id: seenIn(recipient) },
      blob.then(b => (b ? { blob: b } : { error: "Nothing was recorded." })), id).client_id,
    // Start now, unless a walkie reply is still loading, playing or waiting
    // for a tap: then queue behind it, so a reply is never cut off by the next.
    speak(list) {
      const now = speechState();
      const busy = now.owner === owner && now.phase !== "idle";
      list.forEach((m, i) => (i === 0 && !busy ? speakNow : queueSpeech)(m.id, m.content, owner, true));
    },
    readFull: m => speakInFull(m.id, m.content, owner),
    resume: resumeBlocked,
    stopAll: () => { if (speechState().phase !== "idle") stopSpeaking(); },
    stopOwn: () => stopConversation(owner),
    now: () => Date.now(),
  });
  sessions.set(recipient, walkie);
  return walkie;
}

export function WalkieToggle({ on, toggle }) {
  return html`<button type="button" class=${`thread-focus walkie-toggle ${on ? "on" : ""}`} aria-pressed=${on}
    aria-label="Walkie-talkie mode" title=${on ? "Back to the message box" : "Walkie-talkie: talk, and hear the replies"}
    onClick=${toggle}><span aria-hidden="true">📻</span><span class="focus-label"> walkie</span></button>`;
}

const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function statusLine(s, agent) {
  switch (s.phase) {
    case "starting": return "Opening the microphone…";
    case "listening": return s.mode === "tap" ? "Listening… tap to send" : "Listening… release to send";
    case "transcribing": return "Sending… (transcribing)";
    case "sending": return "Sending…";
    case "waiting": return `Waiting for ${agent}…`;
    case "speaking": return s.summary ? "Speaking a summary…" : "Speaking…";
    case "blocked": return `Tap to hear ${agent}'s reply`;
    default: return "Hold or tap to talk";
  }
}

const NO_MESSAGES = [];

// msgs: the conversation's messages (none yet before the first one).
export function WalkiePanel({ recipient, msgs = NO_MESSAGES }) {
  const machine = useRef(null);
  if (!machine.current) machine.current = session(recipient);
  const walkie = machine.current;
  const [s, setS] = useState(walkie.state());
  const [seconds, setSeconds] = useState(0);
  // A layout effect, before the browser can deliver a press; and a press
  // that still came first is picked up by reading the state once subscribed.
  useLayoutEffect(() => {
    hold(recipient);
    const offState = walkie.subscribe(setS);
    setS(walkie.state());
    const offSettled = onSettled(e => walkie.settled(e.detail));
    const offWords = onWords(e => walkie.words(e));
    const offSpeech = onSpeech(() => walkie.speech(speechState()));
    return () => { offState(); offSettled(); offWords(); offSpeech(); letGo(recipient); };
  }, []);
  useEffect(() => { walkie.messages(msgs); }, [msgs]);
  useEffect(() => {
    if (s.phase !== "listening") return;
    const tick = () => {
      const n = Math.floor((Date.now() - s.since) / 1000);
      setSeconds(n);
      if (n >= MAX_RECORD_SECONDS) walkie.limit();
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [s.phase, s.since]);
  const listening = s.phase === "listening" || s.phase === "starting";
  const exitHintId = `walkie-exit-hint-${encodeURIComponent(recipient)}`;
  const busy = s.phase === "transcribing";
  const label = s.phase === "listening" ? "Stop and send" : s.phase === "blocked" ? `Play ${recipient}'s reply` : `Talk to ${recipient}`;
  // Pointer events drive hold and tap. Default actions are blocked so a long
  // press selects no text and opens no menu (iOS), and the press is not
  // also a click. Keyboard presses arrive as clicks with detail 0.
  const down = e => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    walkie.press();
  };
  return html`<section class=${`walkie ${s.phase}`} aria-label=${`Walkie-talkie with ${recipient}`}>
    <div class="walkie-status" role="status" aria-live="polite">${statusLine(s, recipient)}${s.phase === "listening" && html` <span class="walkie-clock">${clock(seconds)}</span>`}</div>
    <button type="button" class=${`walkie-talk ${s.phase} ${s.mode || ""}`} aria-label=${label} aria-pressed=${listening}
      disabled=${busy}
      onPointerDown=${down} onPointerUp=${() => walkie.release()} onPointerCancel=${() => walkie.cancelHold()}
      onTouchStart=${e => e.preventDefault()} onContextMenu=${e => e.preventDefault()}
      onClick=${e => { if (e.detail === 0) walkie.tap(); }}>
      <span aria-hidden="true">${s.phase === "listening" ? "■" : s.phase === "blocked" ? "▶" : "🎙"}</span>
    </button>
    <div class="walkie-hint">${listening ? html`<button type="button" class="mini walkie-discard" onClick=${() => walkie.discard()}>discard</button>`
      : "Hold to talk, or tap to start and tap again to send."}</div>
    ${s.note && html`<p class="walkie-note" role="alert">${s.note}</p>`}
    ${s.transcript && html`<p class="walkie-said"><b>You:</b> ${s.transcript}</p>`}
    ${s.summary && !listening && !busy && s.phase !== "blocked" && html`<button type="button" class="mini walkie-full" onClick=${() => walkie.readFull()}>read in full</button>`}
    ${s.reply && html`<p class="walkie-reply"><b>${recipient}:</b> ${s.reply.content}${s.more > 0 && html` <span class="walkie-more">${s.more} more</span>`}</p>`}
    <div class="walkie-leave">
      <button type="button" class="mini walkie-exit" aria-describedby=${exitHintId}
        onClick=${() => setWalkieMode(recipient, false)}>✕ back to chat</button>
      <span id=${exitHintId} class="walkie-exit-hint">Leaving puts an unfinished recording into the message box as text, not sent. Messages already sent still go.</span>
    </div>
  </section>`;
}
