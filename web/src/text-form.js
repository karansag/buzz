// The page's text forms: a new task, a comment, a board post, a note, an edit.
// One look (.text-field in styles.css) and one behaviour: a mic at each field,
// hold Cmd+Shift+D to dictate, Enter submits, Shift + Enter makes a new line,
// and a submit during a dictation waits for its words. The chat's composer
// keeps its own code; it leaves the keys to these forms (keysForm).
import { html } from "htm/preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { pump, receive } from "./outbox.js";
import { Recordings } from "./recording-controls.js";
import { MicButton, canRecord, useVoiceStatus, useWordsAtCursor } from "./voice.js";
import { heldEnter, useRetryPause } from "./one-press.js";

export const ENTER_HINT = "Shift + Enter for a new line";

// The form last focused or pressed, or null after anything outside a form. A
// mic button that is switched off drops the focus, and its form keeps the keys.
let lastForm = null;
const saw = e => { lastForm = e.target.closest?.("form.text-form") || null; };
globalThis.addEventListener?.("focusin", saw, true);
globalThis.addEventListener?.("pointerdown", saw, true);

// The form that Cmd+Shift+D is for: the one with the focus or, with the focus
// on nothing, the last one.
export function keysForm() {
  const focused = document.activeElement;
  if (focused && focused !== document.body) return focused.closest("form.text-form");
  return lastForm?.isConnected ? lastForm : null;
}

// Dictation into one field.
function useDictation(setText) {
  const field = useRef(null);
  const mic = useRef(null); // the MicButton's handle
  const [phase, setPhase] = useState("idle");
  const { cursor, insert } = useWordsAtCursor(field, setText);
  // The mic button is switched off at times, which drops the focus it had, and
  // not every browser focuses a clicked button. So a dictation that ends with
  // the focus on nothing puts it in the field. Not on a touch screen: the
  // keyboard would come up.
  const refocus = () => {
    const el = field.current;
    if (!el || (document.activeElement && document.activeElement !== document.body)
        || matchMedia("(pointer: coarse)").matches) return;
    const at = cursor.current ?? el.value.length;
    el.focus({ preventScroll: true });
    el.setSelectionRange(at, at);
  };
  return { field, mic, phase, setPhase, insert, refocus, onBlur: e => { cursor.current = e.target.selectionEnd; } };
}

/**
 * place: names this form, so a recording made here keeps its field and its words
 *   come to no other one, also after the form was closed or the page reloaded.
 * fields: [{ value, set, what, oneLine, optional }], always the same ones.
 *   `what` is what its mic dictates; the keys skip an `optional` field.
 * ready(i): whether the form can be submitted, with the words for field i still
 *   on the way (-1: none are).
 * submit(): sends it. It returns false when that failed; the form then ignores
 *   a second press for a moment.
 * waiting, failed: shown while a submit waits for words, and when it gets none.
 * popup: the form is a dialog of its own. It has the keys wherever the focus is,
 *   and after a dictation they go on to the next empty field.
 *
 * Returns { props, field(i), mic(i), recordings(), submit, canSubmit, active, busy, pending,
 * locked, note, edit(set) }. Spread `props` on the <form class="text-form …">.
 */
export function useTextForm({ place, fields, ready, submit: send, waiting, failed, popup = false }) {
  const formRef = useRef(null);
  const voice = useVoiceStatus();
  const mics = fields.map(f => useDictation(f.set));
  const pause = useRetryPause();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // Submitted during dictation: "words" while the recording stops and is
  // transcribed, "send" once the words are in, which submits on the next
  // render. The form is locked meanwhile.
  const [pending, setPending] = useState(null);
  // A submit is waiting for words or on the wire. Set at once: a second tap
  // or key press can arrive before the state above renders.
  const underway = useRef(false);
  // The last words went out with a submit: they wait for no field, also when
  // the form closed at once.
  const used = useRef(false);
  // On its way to the hub: it takes no words, as they would miss what is sent
  // and go with the form when it closes. They wait in the outbox.
  const sending = useRef(null);
  const locked = busy || !!pending;
  const active = mics.findIndex(m => m.phase !== "idle");
  // While the browser asks for the mic, a submit waits: a recording is coming.
  const can = (i, phase) => !locked && phase !== "starting" && !!ready(i);
  const canSubmit = can(active, mics[active]?.phase);

  // Runs send() with the words held back. Returns whether it was sent.
  const holding = async send => {
    const mine = sending.current = {};
    let sent = false;
    try { return sent = await send() !== false; }
    finally {
      // A form that closes is gone at the next timeout; a popup closes a little
      // later, so it takes no words any more once it was sent.
      if (!(sent && popup)) setTimeout(() => { if (sending.current === mine) { sending.current = null; pump(); } }, 0);
    }
  };
  const run = async () => {
    // Checked again: things can change while the words are on the way.
    if (!ready(-1)) { sending.current = null; underway.current = false; pause.start(); setNote(failed); return; }
    setBusy(true); setNote("");
    let sent = false;
    try { sent = used.current = await holding(send); }
    finally {
      if (!sent) pause.start();
      underway.current = false;
      setBusy(false);
    }
  };
  const submit = e => {
    e?.preventDefault();
    // Ask the mics themselves: a mic pressed a moment ago has not reached
    // this form's own state yet.
    const live = mics.findIndex(m => (m.mic.current?.phase() ?? "idle") !== "idle");
    if (!can(live, mics[live]?.mic.current.phase()) || underway.current || pause.on()) return;
    underway.current = true;
    if (live >= 0) {
      // Mark it first: finish() can fail at once, and its error clears this.
      setPending("words"); setNote(waiting);
      if (mics[live].mic.current.finish()) return;
      setPending(null); setNote(""); // the recording had already ended
    }
    run();
  };
  useEffect(() => {
    if (pending !== "send") return;
    setPending(null);
    run();
  }, [pending]);

  const micFailed = (m, message, listed = false) => {
    if (!popup && !underway.current) m.refocus();
    // One that is listed under the form says why itself.
    setNote(underway.current ? `${message.replace(/\.?$/, ".")} ${failed}` : listed ? "" : message);
    underway.current = false;
    pause.start();
    setPending(null);
  };
  const dictated = (i, words, thenSend) => {
    used.current = false;
    if (!popup && !thenSend) mics[i].refocus(); // before the words, so the cursor ends up after them
    mics[i].insert(fields[i].oneLine ? words.trim().replace(/\s+/g, " ") : words);
    setNote("");
    if (thenSend) { sending.current = {}; setPending("send"); }
  };
  const into = i => `form:${place}:${i}`;
  const latest = useRef(null);
  latest.current = (i, words, id) => dictated(i, words, !!mics[i].mic.current?.takeSend(id));
  useEffect(() => {
    const off = fields.map((_, i) => receive(into(i), {
      busy: () => !!sending.current,
      take: (words, id) => latest.current(i, words, id),
      has: words => !!mics[i].field.current?.value.includes(fields[i].oneLine ? words.trim().replace(/\s+/g, " ") : words),
      holds: () => used.current,
    }));
    return () => off.forEach(end => end());
  }, [place]);
  // Which mic Cmd+Shift+D records with: the focused field's. With the focus on
  // anything else, the first empty field's, or the last one's.
  const holdMic = () => {
    if (!popup && keysForm() !== formRef.current) return -1;
    const focused = mics.findIndex(m => m.field.current === document.activeElement);
    if (focused >= 0) return focused;
    const empty = mics.findIndex((m, i) => !fields[i].optional && !m.field.current?.value.trim());
    return empty >= 0 ? empty : mics.length - 1;
  };

  const mic = i => voice?.stt && canRecord() && html`<${MicButton} key=${into(i)} into=${into(i)} status=${voice} what=${fields[i].what} hold=${() => holdMic() === i}
    disabled=${locked || (active >= 0 && active !== i)} handle=${mics[i].mic}
    onPhase=${phase => { mics[i].setPhase(phase); if (phase === "starting") setNote(""); }}
    onError=${(message, listed) => micFailed(mics[i], message, listed)} />`;
  // For Cancel: the owner does not want what is being said here.
  const drop = () => mics.forEach(m => m.mic.current?.discard());
  // Recordings of this form that have no words yet.
  const recordings = () => html`<${Recordings} into=${fields.map((_, i) => into(i))} sending=${busy} />`;
  // Read-only and not switched off while it is sent, so that it keeps the focus.
  const field = i => ({
    ref: mics[i].field, value: fields[i].value, readOnly: locked, onBlur: mics[i].onBlur,
    onInput: e => pause.edit(fields[i].set)(e.target.value),
    // In a one-line field the browser submits by itself.
    ...(!fields[i].oneLine && { onKeyDown: e => { if (e.key === "Enter" && !e.repeat && !e.shiftKey && !e.isComposing) submit(e); } }),
  });
  return { props: { ref: formRef, onSubmit: submit, onKeyDown: heldEnter }, field, mic, recordings, submit, canSubmit, drop, holding,
    active, recording: ["recording", "transcribing"].includes(mics[active]?.phase), starting: mics[active]?.phase === "starting",
    busy, pending, locked, note, edit: pause.edit };
}
