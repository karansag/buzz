// Talking to agents: dictate into the composer through the hub's Whisper
// route, and hear agent messages read aloud through the hub's xAI route.
// The browser never sees the xAI key; when the hub has none, the browser's
// own voice reads instead. When the hub has no voice routes at all, none of
// these controls show.
import { ariaKeys, shortcut } from "./shortcuts.js";
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { errorText } from "./api.js";
import { find, outboxEvents, record, recordingNote, sendRecording, startRecording, underWay, withdraw } from "./outbox.js";
import { insertWords } from "./recordings.js";
import { platformModifier } from "./shared.js";
import { readStored, writeStored } from "./storage.js";
import { useLowBandwidth } from "./low-bandwidth.js";
import { hubAheadAtMost } from "./hub-clock.js";
import { speechParts, speechText } from "./speech-text.js";

const STATUS_TTL_MS = 60_000;
const CACHE_LIMIT = 16;
export const MAX_RECORD_SECONDS = 120;
// How long the last sound of a recording may take to come after its end.
const STOP_MS = 30_000;
const VOICE_KEY = "agent-swarm:voice";
const autoReadKey = recipient => `agent-swarm:auto-read:${recipient}`;

// ---- What the hub offers --------------------------------------------------

let statusPromise = null;
let statusAt = 0;
let lastStatus = null; // the last answer, so a new component starts with it
function loadStatus() {
  if (!statusPromise || Date.now() - statusAt > STATUS_TTL_MS) {
    statusAt = Date.now();
    statusPromise = fetch("/voice")
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
      .then(s => { lastStatus = s; return s; });
  }
  return statusPromise;
}

// {stt, tts, voices, default_voice, max_text}, or null while loading or when
// the hub has no voice routes. A component that mounts later starts with the
// last answer, so its voice controls (walkie mode taking over a session)
// are there in its first render.
export function useVoiceStatus() {
  const [status, setStatus] = useState(lastStatus);
  useEffect(() => {
    let live = true;
    loadStatus().then(s => { if (live) setStatus(s); });
    return () => { live = false; };
  }, []);
  return status;
}

const browserVoice = () => typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";
export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

export function chosenVoice(status) {
  const saved = readStored(VOICE_KEY);
  return status?.voices?.includes(saved) ? saved : status?.default_voice || "eve";
}

// ---- One player for the whole page ---------------------------------------
// One shared <audio> element: starting a message stops the last one, and
// once a tap has unlocked it on iOS, later messages can play without a tap.
// Every play or stop bumps `generation`; work started for an older
// generation (a fetch, a play() promise, an ended event) does nothing.

let audio = null;
const player = () => (audio ??= new Audio());
// id: the message playing or loading; phase: idle | loading | playing | blocked;
// owner: the conversation that asked for it; brief: a summary is being read.
let state = { id: null, phase: "idle", error: "", owner: null, brief: false };
const changes = new EventTarget();
let queue = []; // [{id, content, owner, brief}] waiting for auto-read
let generation = 0;
let inflight = null; // AbortController of the current message's fetches
const cache = new Map(); // `${voice}\n${text}` -> blob URL, oldest first

function setState(next) {
  state = { ...state, ...next };
  changes.dispatchEvent(new Event("change"));
}

// For code outside Preact (walkie-talkie mode): the player's state now, and
// a call on every change. Returns the unsubscribe function.
export const speechState = () => state;
export function onSpeech(listener) {
  changes.addEventListener("change", listener);
  return () => changes.removeEventListener("change", listener);
}

export function useSpeech() {
  const [s, setS] = useState(state);
  useEffect(() => {
    const on = () => setS(state);
    changes.addEventListener("change", on);
    return () => changes.removeEventListener("change", on);
  }, []);
  return s;
}

// Testing hook: how many blob URLs the cache holds.
export const cachedUrls = () => cache.size;

function remember(key, url) {
  const old = cache.get(key);
  cache.delete(key);
  if (old && old !== url) URL.revokeObjectURL(old);
  cache.set(key, url);
  while (cache.size > CACHE_LIMIT) {
    const [oldest, oldUrl] = cache.entries().next().value;
    cache.delete(oldest);
    URL.revokeObjectURL(oldUrl);
  }
}

class Superseded extends Error {}

// A little over the hub's own limit, for a hub that does not answer at all.
const SUMMARY_WAIT_MS = 4000;

// The hub's short spoken version of a message, or "" to read it in full
// (the hub's LLM is busy, down or slow, or the message is short already).
async function summaryOf(content, signal) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener("abort", stop);
  const timer = setTimeout(stop, SUMMARY_WAIT_MS);
  try {
    const response = await fetch("/voice/summary", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: content }), signal: controller.signal,
    });
    const body = response.ok ? await response.json() : null;
    return typeof body?.summary === "string" ? body.summary.trim() : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

// The audio for one text, from the cache or the hub. `current` says whether
// the caller still wants it; a result nobody wants never becomes a blob URL.
async function audioUrl(text, voice, signal, current) {
  const key = `${voice}\n${text}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  let response;
  try {
    response = await fetch("/voice/speak", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, voice }), signal,
    });
  } catch {
    if (!current()) throw new Superseded();
    throw new Error("the hub did not answer");
  }
  if (!current()) throw new Superseded();
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(errorText(body) || `HTTP ${response.status}`);
  }
  let blob;
  try { blob = await response.blob(); } catch { blob = null; }
  if (!current()) throw new Superseded();
  if (!blob) throw new Error("the audio did not arrive");
  const already = cache.get(key);
  if (already) return already;
  const url = URL.createObjectURL(blob);
  remember(key, url);
  return url;
}

// Silence whatever is playing or loading, without touching the queue.
function halt() {
  generation++;
  inflight?.abort();
  inflight = null;
  detach();
  audio?.pause();
  // Only when the browser voice has something: on iOS any speechSynthesis
  // call can take over the audio session, and a press calls this just
  // before it opens the mic.
  if (browserVoice() && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
}

// The current item is over (played, failed or empty): go on to the next.
function advance(mine) {
  if (mine !== generation) return;
  setState({ id: null, phase: "idle", owner: null });
  const next = queue.shift();
  if (next) play(next);
}

// Start one item now. The loading state is claimed before anything awaits,
// so messages that arrive together queue behind it instead of replacing it.
function play(item) {
  halt();
  const mine = generation;
  setState({ id: item.id, phase: "loading", owner: item.owner, brief: false });
  run(item, mine);
}

// Read one message: its parts in order, as one item. halt() ends it.
async function run({ content, brief }, mine) {
  const controller = new AbortController();
  // Aborted: this item failed or was stopped, so a late answer is dropped.
  const current = () => mine === generation && !controller.signal.aborted;
  inflight = controller;
  const status = await loadStatus();
  if (!current()) return;
  const summary = brief ? await summaryOf(content, controller.signal) : "";
  if (!current()) return;
  if (summary) setState({ brief: true });
  const parts = status?.tts || browserVoice()
    ? speechParts(speechText(summary || content), status?.max_text || 5000) : [];
  const voice = chosenVoice(status);
  let at = 0;
  const loads = [];
  const load = n => {
    if (n >= parts.length || loads[n]) return loads[n];
    loads[n] = audioUrl(parts[n], voice, controller.signal, current);
    loads[n].catch(() => {}); // reported when its turn comes
    return loads[n];
  };
  try {
    for (; at < parts.length; at++) {
      if (!status?.tts) { await sayPart(parts[at], current); continue; }
      const url = await load(at);
      if (!current()) return;
      const following = at + 1;
      // The first part of a long text is short: get the next one at once.
      await playPart(url, current, () => load(following), at === 0);
      if (!current()) return;
    }
  } catch (error) {
    if (!current()) return;
    controller.abort(); // the part being fetched ahead, if any
    setState({ error: at ? `Reading stopped early, after part ${at} of ${parts.length}: ${error.message}`
      : `Could not read it aloud: ${error.message}` });
  }
  if (mine !== generation) return;
  inflight = null;
  advance(mine);
}

// Ask for the next part this long before the current one ends, so stopping
// early does not pay for audio nobody hears. A full part took 15 s to make.
const NEXT_PART_LEAD_S = 40;

// Start the part on the player, now or on a tap when it was held back.
let startPart = null;

// Take every handler off the player. Each way a part can be over goes
// through here: it ended, it failed, it was stopped, or a tap unlocks audio.
function detach() {
  startPart = null;
  if (audio) audio.onended = audio.onerror = audio.ontimeupdate = null;
}

// Play one part to its end. Once superseded it never settles. nearEnd runs
// shortly before the end, or with `atOnce` as soon as there is sound.
function playPart(url, current, nearEnd, atOnce) {
  return new Promise((resolve, reject) => {
    detach();
    const el = player();
    const over = settle => () => { if (current()) { detach(); settle(); } };
    const fail = over(() => reject(new Error("the audio did not play")));
    el.onended = over(resolve);
    el.onerror = fail;
    el.src = url;
    const start = () => el.play().then(() => {
      if (startPart !== start) return; // over already
      setState({ phase: "playing" });
      // Only now: nothing is fetched ahead for sound that never started.
      if (atOnce) nearEnd();
      else el.ontimeupdate = () => { if (el.duration - el.currentTime < NEXT_PART_LEAD_S) nearEnd(); };
    }, error => {
      if (startPart !== start) return;
      // iOS and Chrome refuse sound that no tap started: wait for one.
      if (error?.name === "NotAllowedError") setState({ phase: "blocked" }); else fail();
    });
    startPart = start;
    start();
  });
}

function sayPart(text, current) {
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onend = () => { if (current()) resolve(); };
    utterance.onerror = () => { if (current()) reject(new Error("the browser's voice stopped")); };
    speechSynthesis.speak(utterance);
    setState({ phase: "playing" });
  });
}

export function stopSpeaking() {
  queue = [];
  halt();
  setState({ id: null, phase: "idle", owner: null });
}

// A conversation is going away: drop its queued messages and stop its sound.
export function stopConversation(owner) {
  queue = queue.filter(item => item.owner !== owner);
  if (state.owner === owner && state.phase !== "idle") {
    halt();
    setState({ id: null, phase: "idle", owner: null });
    const next = queue.shift();
    if (next) play(next);
  }
}

// A tap on "tap to play": play the audio already loaded for the blocked
// item, keeping the auto-read queue behind it.
export function resumeBlocked() {
  if (state.phase === "blocked") startPart?.();
}

// A tap on a message's listen button: play it now, dropping any queue.
// brief: read the hub's summary of it, when there is one.
export function speakNow(id, content, owner, brief = false) {
  // What is loading or held back gives way, so this tap can unlock audio.
  if (state.phase === "playing") queue = []; else stopSpeaking();
  unlockAudio();
  setState({ error: "" });
  play({ id, content, owner, brief });
}

// Auto-read: play after whatever is playing or waiting.
export function enqueue(id, content, owner, brief = false) {
  if (state.phase === "idle" && !queue.length) play({ id, content, owner, brief });
  else queue.push({ id, content, owner, brief });
}

// A tap on "read in full": replace the summary with the whole message. What
// is queued behind it stays queued.
export function speakInFull(id, content, owner) {
  setState({ error: "" });
  play({ id, content, owner });
}

// A tiny silent WAV. Playing it from a tap unlocks the shared element on iOS,
// so auto-read can play later messages that arrive without a tap.
let silence = null;
function silentWav() {
  if (silence) return silence;
  const samples = 800;
  const buffer = new ArrayBuffer(44 + samples);
  const view = new DataView(buffer);
  const ascii = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF"); view.setUint32(4, 36 + samples, true); ascii(8, "WAVE");
  ascii(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  ascii(36, "data"); view.setUint32(40, samples, true);
  new Uint8Array(buffer, 44).fill(128);
  silence = URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
  return silence;
}

// Only when the player is idle: it takes over the shared element, and would
// lose a message still loading or waiting for "tap to play" (that tap
// unlocks audio by itself).
export function unlockAudio() {
  if (state.phase !== "idle") return;
  const el = player();
  detach();
  el.src = silentWav();
  el.play().catch(() => {});
  if (browserVoice()) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
}

// ---- Controls --------------------------------------------------------------

// The listen button on an agent message.
export function SpeakButton({ m, status, owner }) {
  const speech = useSpeech();
  if (!status || !m.content || (!status.tts && !browserVoice())) return null;
  const mine = speech.id === m.id;
  const phase = mine ? speech.phase : "idle";
  const label = { idle: "listen", loading: "loading…", playing: "stop", blocked: "tap to play" }[phase];
  const click = () => (phase === "loading" || phase === "playing" ? stopSpeaking()
    : phase === "blocked" ? resumeBlocked() : speakNow(m.id, m.content, owner));
  return html` <button type="button" class=${`msg-speak ${phase}`} aria-pressed=${phase === "playing"}
    aria-label=${phase === "playing" ? `Stop reading message ${m.id}` : `Read message ${m.id} aloud`}
    title=${phase === "playing" ? "Stop reading" : "Read aloud"} onClick=${click}>
    <span aria-hidden="true">${phase === "playing" ? "■" : "🔊"}</span><span class="msg-speak-label"> ${label}</span></button>`;
}

// A line under the thread when reading failed.
export function SpeechError() {
  const speech = useSpeech();
  return speech.error && html`<div class="speech-error" role="status">${speech.error}
    <button type="button" class="mini" onClick=${() => setState({ error: "" })}>dismiss</button></div>`;
}

// Auto-read for one conversation: read each new agent message as it arrives.
// Turning it on reads nothing old; it starts from the newest message.
// `suspended` (walkie-talkie mode, which reads replies itself) pauses it the
// same way low-bandwidth mode does, without changing the saved choice.
export function useAutoRead(recipient, msgs, status, owner, suspended = false) {
  const [on, setOn] = useState(() => !!recipient && readStored(autoReadKey(recipient)) === "1");
  const seen = useRef(null);
  useEffect(() => {
    setOn(!!recipient && readStored(autoReadKey(recipient)) === "1");
    seen.current = null;
  }, [recipient]);
  const available = !!status && (status.tts || browserVoice());
  // Low-bandwidth mode pauses it without changing the saved choice; what
  // arrives meanwhile is passed over, not read later in a burst.
  const low = useLowBandwidth();
  const active = on && !low && !suspended;
  // When the mode turns off, messages sent before that moment are not read,
  // however many polls later they first show up here. The moment is kept on
  // this page's clock and turned into the hub's when messages are checked,
  // with the tightest bound known by then.
  const resumedAt = useRef(null);
  const wasLow = useRef(low);
  useEffect(() => {
    if (low && !suspended) stopConversation(owner);
    else if (wasLow.current) resumedAt.current = Date.now() / 1000;
    wasLow.current = low;
  }, [low]);
  useEffect(() => {
    const ids = msgs.filter(m => typeof m.id === "number").map(m => m.id);
    const newest = ids.length ? Math.max(...ids) : 0;
    if (!active || !available || seen.current === null) { seen.current = Math.max(seen.current ?? 0, newest); return; }
    const cutoff = resumedAt.current === null ? null : resumedAt.current + hubAheadAtMost();
    const fresh = msgs.filter(m => typeof m.id === "number" && m.id > seen.current && m.sender !== "owner" && m.content
      && !(cutoff !== null && m.ts < cutoff));
    seen.current = Math.max(seen.current, newest);
    fresh.sort((x, y) => x.id - y.id).forEach(m => enqueue(m.id, m.content, owner));
  }, [msgs, active, available]);
  // Leaving the conversation stops its sound and its queue.
  useEffect(() => () => stopConversation(owner), [owner]);
  const toggle = () => {
    const next = !on;
    if (next) unlockAudio(); else stopConversation(owner);
    writeStored(autoReadKey(recipient), next ? "1" : null);
    setOn(next);
  };
  return { on, paused: on && low, toggle, available: available && !!recipient };
}

export function AutoReadToggle({ auto }) {
  if (!auto.available) return null;
  const title = auto.paused ? "Low-bandwidth mode pauses auto-read. Tap to turn auto-read off."
    : auto.on ? "Stop reading new messages aloud" : "Read new messages aloud";
  return html`<button type="button" class=${`thread-focus auto-read ${auto.on ? "on" : ""} ${auto.paused ? "paused" : ""}`} aria-pressed=${auto.on}
    aria-label="Read new messages aloud" title=${title}
    onClick=${auto.toggle}><span aria-hidden="true">${auto.paused ? "⏸" : auto.on ? "🔊" : "🔈"}</span><span class="focus-label"> auto-read${auto.paused ? " paused" : ""}</span></button>`;
}

export function VoicePicker({ status }) {
  const [, changed] = useState(0);
  if (!status?.tts || !status.voices?.length) return null;
  return html`<label class="voice-pick">voice
    <select value=${chosenVoice(status)} aria-label="Voice for reading messages aloud"
      onChange=${e => { writeStored(VOICE_KEY, e.target.value); changed(n => n + 1); }}>
      ${status.voices.map(v => html`<option key=${v} value=${v}>${v}</option>`)}
    </select></label>`;
}

// What the hub logs about each recording, so a cut-short recording can be
// told from a short press next time: how long it ran by the clock, in how
// many chunks, and how often the phone muted the mic meanwhile (iOS mutes
// it when something else takes the audio session).
function recordingStats(stream) {
  const stats = { began: 0, ms: 0, chunks: 0, muted: 0 };
  stream.getTracks().forEach(t => t.addEventListener?.("mute", () => { stats.muted++; }));
  return stats;
}

function labelled(blob, stats) {
  blob.recording = { ms: stats.ms, chunks: stats.chunks, muted: stats.muted };
  return blob;
}

export function pickMime() {
  for (const type of ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(type)) return type;
  }
  return "";
}

// The recordings this page has open, from asking for the mic to releasing it.
// A dictation does not start while another recording runs: on iOS the second
// one would silence the first.
const openMics = new Set();

// Dictated words for a text field: insert(words) puts them at its cursor, and a
// field that still has the cursor keeps it, after the words. The field's blur
// handler saves its cursor in cursor.current; null is the end.
export function useWordsAtCursor(field, setText) {
  const cursor = useRef(null);
  const caret = useRef(null);
  useLayoutEffect(() => {
    if (caret.current === null) return;
    field.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  const insert = words => {
    const focused = document.activeElement === field.current;
    if (focused) cursor.current = field.current.selectionEnd;
    setText(t => {
      const next = insertWords(t, cursor.current, words);
      cursor.current = next.cursor;
      if (focused) caret.current = next.cursor;
      return next.text;
    });
  };
  // Where the next words go: null is the end.
  const at = () => (document.activeElement === field.current ? field.current.selectionEnd : cursor.current);
  return { cursor, insert, at };
}

const HOLD_MIN_MS = 300; // a shorter press was a slip: nothing is transcribed

// With the other keys let go first, D's repeats would type into a draft, also
// one on the page the owner went to meanwhile. Drop them until D goes up or is
// pressed afresh (macOS may never send its keyup).
function dropRepeats() {
  const done = () => { removeEventListener("keydown", down, true); removeEventListener("keyup", up, true); };
  const down = e => { if (e.code !== "KeyD") return; if (e.repeat) e.preventDefault(); else done(); };
  const up = e => { if (e.code === "KeyD") done(); };
  addEventListener("keydown", down, true);
  addEventListener("keyup", up, true);
}

// Hold Cmd+Shift+D (Ctrl+Shift+D elsewhere) to record, let go to stop. mic is a
// ref to {start, stop, cancel, meant, ready}: meant() says whether the keys are
// for this mic (else they are left alone), ready() whether it can start, and
// start() returns the recording that stop and cancel then act on.
function useHoldToRecord(enabled, mic) {
  useLayoutEffect(() => {
    if (!enabled) return;
    let held = null; // {recording, at}
    const letGo = () => {
      if (!held) return;
      const { recording, at } = held;
      held = null;
      if (performance.now() - at < HOLD_MIN_MS) mic.current.cancel(recording);
      else mic.current.stop(recording);
    };
    const down = e => {
      if (e.code !== "KeyD" || !platformModifier(e) || !e.shiftKey || e.altKey || e.isComposing || !mic.current.meant()) return;
      e.preventDefault(); // the browser's "bookmark all tabs"
      if (e.repeat || held || !mic.current.ready()) return;
      dropRepeats();
      held = { at: performance.now(), recording: mic.current.start() };
    };
    // macOS sends no keyup for D while Cmd is down, so letting go of any of
    // the three keys ends it. A keyup can also go to another window.
    const up = e => { if (e.code === "KeyD" || ["Shift", "Meta", "Control"].includes(e.key)) letGo(); };
    const hide = () => { if (document.hidden) letGo(); };
    addEventListener("keydown", down, true);
    addEventListener("keyup", up, true);
    addEventListener("blur", letGo);
    document.addEventListener("visibilitychange", hide);
    return () => {
      removeEventListener("keydown", down, true);
      removeEventListener("keyup", up, true);
      removeEventListener("blur", letGo);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [enabled]);
}

// Tap to record, tap again to stop. The recording is in the outbox from the
// moment it ends (record in outbox.js), for the text field `into`; its words
// go to that field's receiver. Every way out (stop, an error, leaving the
// page) stops the mic tracks, clears the timer and puts the button back.
// onPhase reports the phase; it is "transcribing" while the first try for this
// field's recording runs. onError(message): the mic failed, or that first try
// did. handle.current: phase() is the phase at this moment, which onPhase
// reports only after a paint. send(message) ends the recording, or takes the
// one under way, as this outbox message; false when there is none. finish()
// marks its words for sending instead (a form), and takeSend(id) says so once,
// with the words.
// discard() drops the recording that runs or has its first try. Leaving the page
// while it records keeps what was said.
// what: what the button dictates, for its accessible name.
// hold: Cmd+Shift+D held down also records with this button. A function says at
// each press whether the keys are for this button, where a form has two.
export function MicButton({ status, into, onError, disabled, onPhase, handle, what = "a message", hold = false }) {
  const mine = useRef(null); // the recording this button waits for
  if (mine.current === null) mine.current = underWay(into)?.client_id ?? "";
  const [phase, showPhase] = useState(mine.current ? "transcribing" : "idle"); // idle | starting | recording | transcribing
  const now = useRef(phase); // the same, up to date before the next render
  const setPhase = next => { now.current = next; showPhase(next); };
  const [seconds, setSeconds] = useState(0);
  const rec = useRef(null); // {recorder, stream, timer, cancelled, ended}
  const claim = useRef(null); // this button's entry in openMics
  const attempt = useRef(0); // bumped by unmount: late results are dropped
  const mounted = useRef(true);
  const sendAfter = useRef(false);
  const button = useRef(null);
  const holdMic = useRef(null);
  const tell = useRef(onError);
  tell.current = onError;
  useHoldToRecord(hold && !!status, holdMic);
  useEffect(() => { onPhase?.(phase); }, [phase]);
  const closeMic = (r) => {
    clearInterval(r.timer);
    r.stream.getTracks().forEach(t => t.stop()); // clears the phone's mic indicator
    openMics.delete(r.claim);
    if (rec.current === r) rec.current = null;
  };
  // The recording is over: into the outbox, for this field or as `message`,
  // before its last sound is here. That can take long on a hidden page.
  const end = (r, message = null) => {
    r.ended = true;
    r.stats.ms = Math.round(performance.now() - r.stats.began);
    mine.current = record(message ?? { into }, new Promise(resolve => { r.resolve = resolve; }), r.stored.id).client_id;
    if (message) mine.current = "";
    let quick = false;
    try { if (r.recorder.state !== "inactive") r.recorder.stop(); else quick = true; } catch { quick = true; }
    setTimeout(() => deliver(r), quick ? 1000 : STOP_MS);
    closeMic(r);
    if (mounted.current) setPhase(message ? "idle" : "transcribing");
  };
  const deliver = r => {
    if (!r.resolve || r.delivered) return;
    r.delivered = true;
    const blob = labelled(new Blob(r.chunks, { type: (r.recorder.mimeType || r.type || "audio/webm").split(";")[0] }), r.stats);
    r.resolve(blob.size ? { blob } : { error: "Nothing was recorded." });
  };
  // Drop the recording, or the wait for the mic, and transcribe nothing.
  const discard = () => {
    attempt.current++;
    openMics.delete(claim.current); // also while the browser still asks for the mic
    const r = rec.current;
    if (!r) return;
    r.cancelled = true;
    r.stored?.drop();
    try { if (r.recorder.state !== "inactive") r.recorder.stop(); } catch { /* released below */ }
    closeMic(r);
  };
  useEffect(() => {
    // The recording under way has its words, was sent or discarded, or failed.
    const watch = () => {
      if (now.current !== "transcribing") return;
      const item = find(mine.current);
      if (item && item.into === into && item.words === undefined && item.state !== "failed") return;
      setPhase("idle");
      if (item?.state !== "failed" || item.into !== into) return;
      sendAfter.current = false;
      const why = recordingNote(item);
      if (item.kind === "lost") withdraw(item); // nothing to keep
      tell.current(`${why[0].toUpperCase()}${why.slice(1)}`, item.kind !== "lost");
    };
    outboxEvents.addEventListener("change", watch);
    watch();
    return () => outboxEvents.removeEventListener("change", watch);
  }, [into]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      onPhase?.("idle");
      if (handle) handle.current = null;
      if (rec.current && now.current === "recording") end(rec.current);
      discard();
    };
  }, []);
  if (!status) return null;
  const usable = status.stt && canRecord();
  const why = !status.stt ? "Speech to text is not running on the hub"
    : !canRecord() ? "This browser cannot record here (it needs HTTPS)" : "";
  const fail = (message) => { sendAfter.current = false; if (mounted.current) { setPhase("idle"); onError(message); } };
  const stop = () => { if (rec.current && !rec.current.ended) end(rec.current); };
  const start = async () => {
    if (openMics.size) { onError("Another recording is running on this page. Stop it first."); return; }
    const turn = ++attempt.current;
    const held = claim.current = {};
    openMics.add(held);
    sendAfter.current = false;
    setPhase("starting");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      openMics.delete(held);
      if (turn === attempt.current) fail(error?.name === "NotAllowedError" ? "Microphone permission was denied." : "Could not open the microphone.");
      return;
    }
    // The composer went away while the phone asked for permission.
    if (!mounted.current || turn !== attempt.current) { stream.getTracks().forEach(t => t.stop()); return; }
    const r = { recorder: null, stream, claim: held, timer: null, cancelled: false, ended: false, chunks: [], type: pickMime(), stats: recordingStats(stream) };
    try {
      r.recorder = new MediaRecorder(stream, r.type ? { mimeType: r.type } : undefined);
      r.recorder.ondataavailable = e => { if (e.data?.size) { r.chunks.push(e.data); r.stats.chunks++; if (!r.ended && !r.cancelled) r.stored?.piece(e.data); } };
      // What was said until then is kept, also when the phone ends it.
      r.recorder.onerror = () => {
        if (r.cancelled) return;
        if (!r.ended) { end(r); tell.current("The recording stopped early. What was recorded is kept."); }
        setTimeout(() => deliver(r), 1000);
      };
      r.recorder.onstop = () => {
        if (r.cancelled) return;
        if (!r.ended) end(r);
        deliver(r);
      };
      rec.current = r;
      r.recorder.start(1000);
      r.stored = startRecording(into);
      r.stats.began = performance.now();
    } catch {
      closeMic(r);
      fail("Could not start recording.");
      return;
    }
    const began = Date.now();
    setSeconds(0);
    setPhase("recording");
    r.timer = setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSeconds(s);
      if (s >= MAX_RECORD_SECONDS) stop();
    }, 250);
  };
  if (handle) {
    handle.current = {
      send(message) {
        if (now.current === "recording") { end(rec.current, message); return true; }
        return now.current === "transcribing" && sendRecording(mine.current, message);
      },
      finish() {
        if (now.current !== "recording" && now.current !== "transcribing") return false;
        sendAfter.current = true;
        if (now.current === "recording") stop();
        return true;
      },
      takeSend(id) {
        const send = sendAfter.current && id === mine.current;
        if (send) sendAfter.current = false;
        return send;
      },
      discard() {
        if (now.current === "transcribing") { const item = find(mine.current); if (item) withdraw(item); return; }
        discard();
        setPhase("idle");
      },
      phase: () => now.current,
    };
  }
  // A recording the button, Send or the time limit has already ended is not the key's to end.
  const holding = recording => recording === attempt.current
    && (now.current === "starting" || now.current === "recording");
  const cancelHold = recording => { if (holding(recording)) { discard(); setPhase("idle"); } };
  holdMic.current = {
    meant: () => typeof hold !== "function" || hold(),
    ready() {
      if (now.current !== "idle" || !button.current || button.current.disabled) return false;
      // An open dialog covers the page, so only a button inside it can start.
      const dialogs = [...document.querySelectorAll("dialog[open]")];
      if (dialogs.length) return dialogs.every(d => d.contains(button.current));
      const focused = document.querySelector(".thread.focused");
      return (!focused || focused.contains(button.current)) && !document.documentElement.classList.contains("terminal-full");
    },
    start() { start(); return attempt.current; },
    stop(recording) {
      if (!holding(recording)) return;
      if (now.current === "recording") { stop(); return; }
      cancelHold(recording);
      onError("The microphone was not open yet, so nothing was recorded.");
    },
    cancel: cancelHold,
  };
  const click = () => (now.current === "recording" ? stop() : now.current === "idle" ? start() : null);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return html`<button ref=${button} type="button" class=${`mic ${phase}`} disabled=${disabled || !usable || phase === "starting" || phase === "transcribing"}
    aria-pressed=${phase === "recording"}
    aria-label=${phase === "recording" ? "Stop dictation" : `Dictate ${what}`}
    title=${why || (phase === "recording" ? "Stop and transcribe" : `Dictate (tap again to stop${hold ? `, or hold ${shortcut("dictate")}` : ""})`)}
    aria-keyshortcuts=${hold ? ariaKeys("dictate") : null} onClick=${click}>
    ${phase === "recording" ? html`<span class="rec-dot" aria-hidden="true"></span>${clock}`
      : phase === "transcribing" ? "…" : html`<span aria-hidden="true">🎤</span>`}</button>`;
}

// Open the mic and start recording, for walkie-talkie mode. Resolves to
// {stop() -> Promise<Blob | null>, cancel()}. Rejects with a message to show.
// The tracks are released exactly once, however it ends. An end nobody
// asked for (a recorder error, or the recorder stopping by itself) releases the
// mic and calls onFail(message, blob) with what there is: such audio is never
// sent by itself. cancel() also works while a stop is under way, so leaving
// never waits on a stop event that is slow to come. Aborting `signal` gives
// up while the browser still asks for the mic: another recording can start
// at once, and a mic granted later is closed before anything records.
export async function openRecording(onFail = () => {}, signal = null, onPiece = () => {}) {
  const claim = {};
  openMics.add(claim);
  signal?.addEventListener("abort", () => { if (!stream) openMics.delete(claim); }, { once: true });
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    openMics.delete(claim);
    throw new Error(error?.name === "NotAllowedError" ? "Microphone permission was denied." : "Could not open the microphone.");
  }
  if (signal?.aborted) {
    stream.getTracks().forEach(t => t.stop());
    throw new Error("The recording was called off.");
  }
  let released = false;
  const release = () => { if (!released) { released = true; openMics.delete(claim); stream.getTracks().forEach(t => t.stop()); } };
  const chunks = [];
  const stats = recordingStats(stream);
  let phase = "recording"; // recording | stopping | done
  let settle = null;       // resolves the promise stop() returned
  let stopped = null;
  const end = blob => { phase = "done"; release(); settle?.(blob); };
  const type = pickMime();
  const sound = () => labelled(new Blob(chunks, { type: (recorder?.mimeType || type || "audio/webm").split(";")[0] }), stats);
  // Its last sound comes after an error event, with the stop event if there is one.
  let broke = "";
  const lost = () => {
    if (phase === "done") return;
    const blob = sound();
    const asked = !!settle;
    end(blob.size ? blob : null);
    if (!asked) onFail(broke, blob.size ? blob : null);
  };
  const breakOff = message => {
    if (broke || phase === "done") return;
    broke = message;
    if (phase === "recording") stats.ms = Math.round(performance.now() - stats.began);
    release();
    setTimeout(lost, 1000);
  };
  let recorder;
  try {
    recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    recorder.ondataavailable = e => { if (phase !== "done" && e.data?.size) { chunks.push(e.data); stats.chunks++; if (phase === "recording") onPiece(e.data); } };
    recorder.onerror = () => { breakOff("Recording failed. Nothing was sent."); };
    recorder.onstop = () => {
      if (phase === "done") return;
      if (phase === "recording") { breakOff("Recording stopped unexpectedly. Nothing was sent."); lost(); return; }
      const blob = sound();
      end(blob.size ? blob : null);
    };
    recorder.start(1000);
    stats.began = performance.now();
  } catch {
    release();
    throw new Error("Could not start recording.");
  }
  return {
    stop() {
      if (stopped) return stopped;
      if (phase === "done") return (stopped = Promise.resolve(null));
      phase = "stopping";
      stats.ms = Math.round(performance.now() - stats.began);
      stopped = new Promise(resolve => { settle = resolve; });
      try { if (recorder.state !== "inactive") recorder.stop(); else recorder.onstop(); } catch { lost(); }
      release(); // now: the stop event can come much later
      setTimeout(lost, STOP_MS); // or never
      return stopped;
    },
    cancel() {
      if (phase === "done") return;
      chunks.length = 0;
      end(null);
      try { if (recorder.state !== "inactive") recorder.stop(); } catch { /* already released */ }
    },
  };
}
