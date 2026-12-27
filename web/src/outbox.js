// The owner's outbox: every message the owner sends waits here, saved in
// localStorage, until the hub confirms it has it. A failed request, a hub
// restart or a reload of the page never loses one.
//
// Order is per recipient and strict: only the oldest message to an agent
// (its head) is ever on the wire. Later ones wait behind it, even when the
// head has failed, until it is delivered or the owner discards or edits it.
// Either of those first cancels the message at the hub, which may have it
// although its answer was lost (withdraw).
// Every attempt of a message carries the same client_id, so the hub records
// it once and pastes it at most once, however often it is retried.
//
// A recording waits here too, from the moment it ends (record): as a message,
// when the owner pressed Send, or for the text field it was made in (`into`).
// Its sound is in recordings.js under the same id. It is transcribed here,
// with retries, and only then is it a message that can be sent; later ones to
// the same agent go ahead of it meanwhile. Until then it has a key of its own
// kind, so a tab with an older page cannot send it without its words.
import { useEffect, useState } from "preact/hooks";
import { api } from "./api.js";
import { deliveryOutcome } from "./outcome.js";
import { dropSound, insertWords, joinPieces, keepPiece, keepSound, keepWords, readSound, sweep, transcribe, unstored } from "./recordings.js";
import { newClientId } from "./shared.js";

export const OUTBOX_PREFIX = "agent-swarm:outbox:";
export const RECORDING_PREFIX = "agent-swarm:recording:";
const LOCK_PREFIX = "agent-swarm-outbox:";
// Waits before retrying a message that failed for a reason that may pass
// (no answer, a 5xx, a busy agent). The last one repeats.
export const RETRY_DELAYS_MS = [2000, 5000, 15000, 30000, 60000];
const REQUEST_TIMEOUT_MS = 30000;
const TICK_MS = 1000;
// A transcription that failed this often waits for the owner, or for the
// network or the page to come back.
const TRANSCRIBE_TRIES = RETRY_DELAYS_MS.length + 1;
const HUB_BUSY_MS = 2000;
// An item whose tab closed before the sound was stored.
const LOST_MS = 120_000;
export const KEEP_RECORDING_MS = 7 * 24 * 3600 * 1000;

// ---- Pure decisions (unit tested) ----

// What one /owner/send answer means for the outbox.
//   done:    the hub has the message (delivered; held or pending, which the
//            hub delivers itself when the agent is ready; cancelled by the
//            owner; or recorded with an unknown outcome: the agent may have
//            it, so never paste again).
//   failed:  kept, with `kind` saying when to try again:
//            "transient": by itself, after a delay (no answer, 5xx, busy agent)
//            "offline":   when the agent comes back (409)
//            "refused":   only when the owner says so (other 4xx, including
//                         a client id the hub says was used for another message)
export function classify(httpStatus, body) {
  const messageId = body?.message_id ?? body?.detail?.message_id ?? null;
  if (httpStatus === 0) return { done: false, kind: "transient", reason: NO_ANSWER, messageId };
  const outcome = deliveryOutcome(httpStatus >= 200 && httpStatus < 300, body);
  if (["delivered", "unknown", "held", "cancelled"].includes(outcome.status)) {
    return { done: true, status: outcome.status, reason: outcome.reason, messageId };
  }
  const why = outcome.status === "failed" ? outcome.reason : detailText(body) || `HTTP ${httpStatus}`;
  if (httpStatus === 409) return { done: false, kind: "offline", reason: why, messageId };
  if (httpStatus >= 400 && httpStatus < 500 && ![408, 425, 429].includes(httpStatus)) {
    return { done: false, kind: "refused", reason: why, messageId };
  }
  // 2xx failed (the agent's pane was busy or gone), 5xx, unreadable answers.
  return { done: false, kind: "transient", reason: outcome.status === "uncertain" && httpStatus >= 500 ? `HTTP ${httpStatus}` : why, messageId };
}

function detailText(body) {
  const d = body?.detail;
  if (typeof d === "string") return d;
  if (d && typeof d === "object" && !Array.isArray(d)) return d.error || d.detail || "";
  if (Array.isArray(d)) return d.map(e => e?.msg).filter(Boolean).join("; ");
  return "";
}

export const retryDelay = attempts => RETRY_DELAYS_MS[Math.min(Math.max(attempts, 1), RETRY_DELAYS_MS.length) - 1];

// Whether an agent looks reachable, and a fingerprint that changes when it
// comes back (a new pane, a new registration). A message refused as offline
// is tried again once per change, so an absent agent is not asked every second.
export function liveness(recipient) {
  if (!recipient) return { alive: false, sign: "gone" };
  return { alive: !!recipient.pane_alive,
    sign: [recipient.pane_alive, recipient.registered_at, recipient.tmux_pane, recipient.node].join("|") };
}

// The first message to each recipient, in outbox order. A recording is none
// until it has its words.
export function heads(items) {
  const seen = new Map();
  for (const item of items) if (!item.recording && !seen.has(item.recipient)) seen.set(item.recipient, item);
  return seen;
}

const NO_ANSWER = "no answer from the hub";
// Whether a failure is tried again by itself: a send, or a discard the hub
// has not confirmed. A message with a wish (withdraw) is never sent.
const retried = item => item.state === "failed" && (item.wish ? item.wish === "discard" : item.kind === "transient");

// Heads that should go out now (or, discarded, be cancelled at the hub). `busy` holds recipients this tab is sending to.
export function due(items, now, busy = new Set()) {
  return [...heads(items).values()].filter(item => {
    if (busy.has(item.recipient)) return false;
    if (item.state === "queued" || item.state === "sending") return true;
    return retried(item) && (item.nextAt ?? 0) <= now;
  });
}

// A stored list, keeping only well-formed entries. Fields a compact
// record (see compact) leaves out get their starting values back.
export function parseItems(raw) {
  let list;
  try { list = JSON.parse(raw || "[]"); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter(i => i && typeof i === "object" && typeof i.client_id === "string"
    && typeof i.recipient === "string" && typeof i.content === "string")
    .map(i => ({ error: "", kind: null, attempts: 0, nextAt: 0, messageIds: [], text: i.content, ...i }));
}

// ---- The live outbox ----
//
// Each message has its own key (OUTBOX_PREFIX + client_id), so tabs that
// add, change or remove different messages never overwrite each other. A
// message this tab could not save (full or blocked storage) is held in
// `unsaved` and shown with the stored ones; it never replaces anything
// another tab stored.

const isOurs = key => key.startsWith(OUTBOX_PREFIX) || key.startsWith(RECORDING_PREFIX);
const keyOf = item => (item.recording ? RECORDING_PREFIX : OUTBOX_PREFIX) + item.client_id;
const events = new EventTarget();
const unsaved = new Map();
const trimmed = new Map(); // full copies of messages stored compact (save)
const busy = new Set(); // recipients with a request from this tab on the wire
let refresh = null;
let timer = null;
let lastSigns = new Map();
let seq = 0;

function stored() {
  const items = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !isOurs(key)) continue;
      const found = parseItems(`[${localStorage.getItem(key)}]`);
      // With its words in, the message counts, not what is left of the recording.
      if (key.startsWith(OUTBOX_PREFIX)) items.push(...found);
      else items.unshift(...found);
    }
  } catch { /* blocked storage: only this tab's copies */ }
  return items;
}

// Every message, oldest first: the order they were sent in.
function read() {
  const byId = new Map(stored().map(i => [i.client_id, i]));
  for (const [id, item] of trimmed) {
    const kept = byId.get(id);
    // Only while storage still holds this tab's compact copy of it. With a
    // wish, that has no kind.
    const same = kept && kept.state === item.state && (kept.wish ?? null) === (item.wish ?? null);
    if (same && (item.wish || kept.kind === item.kind)) byId.set(id, item);
    else trimmed.delete(id);
  }
  for (const [id, item] of unsaved) byId.set(id, item);
  return [...byId.values()].sort((a, b) => (a.order ?? a.ts) - (b.order ?? b.ts) || (a.client_id < b.client_id ? -1 : 1));
}

// The smallest record that still says what a message is and what to do
// with it: the message itself, its state and kind. Error text, retry
// time, hub ids, the agent's offline sign and the reply quote are left out
// (as is the kind of failure when the owner is taking the message back)
// (parseItems fills the defaults back in), and so is a failed message's
// attempt count, which pays for its longer kind. So it is shorter than the
// message as first queued, even when that was itself stored compact:
// storage that took that has room for it, and no stale "sending" copy is
// left for a reload to post again.
export function compact(item) {
  const { error, nextAt, messageIds, offlineSign, reply_preview, text, attempts, ...kept } = item;
  if (kept.wish) delete kept.kind;
  else delete kept.wish;
  const small = text === undefined || text === item.content ? kept : { ...kept, text };
  return item.state === "failed" || attempts === undefined ? small : { ...small, attempts };
}

function save(item) {
  const key = keyOf(item);
  trimmed.delete(item.client_id);
  try {
    localStorage.setItem(key, JSON.stringify(item));
    unsaved.delete(item.client_id);
  } catch {
    try {
      localStorage.setItem(key, JSON.stringify(compact(item)));
      unsaved.delete(item.client_id);
      trimmed.set(item.client_id, item);
    } catch {
      unsaved.set(item.client_id, item);
    }
  }
  // Its words are in and saved. If they could not be saved, the recording and
  // its sound stay until the message is gone (drop).
  if (!item.recording && !unsaved.has(item.client_id) && wasRecording(item.client_id)) forgetRecording(item.client_id);
  events.dispatchEvent(new Event("change"));
}

const voiced = new Set(); // recordings this tab gave their words
function wasRecording(clientId) {
  try { return voiced.has(clientId) || localStorage.getItem(RECORDING_PREFIX + clientId) !== null; } catch { return voiced.has(clientId); }
}
function forgetRecording(clientId) {
  voiced.delete(clientId);
  try { localStorage.removeItem(RECORDING_PREFIX + clientId); } catch { /* blocked: nothing stored */ }
  dropSound(clientId);
}

function drop(clientId) {
  const spoken = !!find(clientId)?.recording || wasRecording(clientId);
  unsaved.delete(clientId);
  trimmed.delete(clientId);
  if (listening?.id === clientId) listening.controller.abort();
  if (spoken) forgetRecording(clientId);
  try { localStorage.removeItem(OUTBOX_PREFIX + clientId); } catch { /* blocked: nothing stored */ }
  events.dispatchEvent(new Event("change"));
}

export const find = clientId => read().find(i => i.client_id === clientId);

// Change one message, from its latest stored copy. False if it is gone.
function patch(clientId, fields) {
  const item = find(clientId);
  if (!item) return false;
  save({ ...item, ...fields });
  return true;
}

export const outboxError = () => (unsaved.size
  ? "This device could not save the outbox. Keep this tab open until it empties."
  : unstored() ? "This device could not save a recording. Keep this tab open until it is sent or in the text." : "");

const newOrder = now => now + (seq++ % 1000) / 1000;
function newItem(message) {
  const now = Date.now();
  return { state: "queued", error: "", kind: null, attempts: 0, nextAt: 0, messageIds: [], ts: now / 1000, order: newOrder(now), ...message };
}

// Add a message. It is saved before any request is made.
export function enqueue(message) {
  const item = newItem(message);
  save(item);
  pump();
  return item;
}

// Queue a failed message again. It keeps an attempt on record: the hub may
// have it (neverSent).
const requeue = item => patch(item.client_id, { state: "queued", kind: null, wish: null, error: "", nextAt: 0, attempts: Math.max(1, item.attempts || 0) });

export function retry(clientId) {
  const item = find(clientId);
  if (item?.recording) patch(clientId, { state: "queued", kind: null, error: "", nextAt: 0, attempts: 0 });
  else if (item) requeue(item);
  pump();
}

// Only a message that never went out needs no cancel at the hub.
export const neverSent = item => !!item.recording || (item.state === "queued" && !item.attempts);

// Whether an /owner/cancel answer settles a message, and how: "cancelled"
// (the agent never gets it), or the hub's status when the agent has it or may
// get it. Null: no clear answer, so nothing is known.
export function withdrawal(httpStatus, body) {
  const known = ["cancelled", "delivered", "unknown", "pending"].includes(body?.status);
  return httpStatus >= 200 && httpStatus < 300 && known ? body.status : null;
}

// Take a message back: `wish` is "discard", or "edit" to put it into a draft
// with `take(item)`, which says whether the text is safe there. The hub is
// asked first, by client id, also when it may not have the message: one that
// is still on its way is then refused when it arrives.
//
// `item` is the message the owner chose. It may have gone out since, here or
// in another tab: then its entry is put back to carry the wish. The wish is
// its own field, so an attempt that ends meanwhile leaves it in place.
//
// The message leaves the outbox once the hub answers. If the agent has it or
// may get it, the hub's copy shows and a "kept" event says so. Without an
// answer it stays, and is not sent: a discard is asked again by itself, an
// edit when the owner presses edit again. Resolves to what the hub said, or
// null.
export async function withdraw(item, { wish = "discard", take = () => true } = {}) {
  const clientId = item.client_id;
  const present = find(clientId);
  if (present && neverSent(present)) {
    if (!take(present)) return null;
    drop(clientId);
    if (present.recording && present.recipient) calledOff(present);
    pump();
    return "cancelled";
  }
  // Marked before anything waits, so no tab sends it from now on. If this tab
  // closes before the answer, a discard goes on after nextAt, and an edit can
  // be pressed again (pump). Before the request there may be an attempt to
  // wait for, as long as a request of its own.
  save({ ...(present || item), state: "failed", wish, error: "", nextAt: Date.now() + 2 * REQUEST_TIMEOUT_MS });
  const status = await withRecipient(item.recipient, async () => {
    const now = find(clientId);
    if (now?.wish !== wish) return null; // settled or changed in another tab
    patch(clientId, { error: "", nextAt: Date.now() + REQUEST_TIMEOUT_MS });
    const res = await request("/owner/cancel", { client_id: clientId });
    const answer = withdrawal(res.status, res.body);
    if (!answer) {
      const attempts = (now.attempts || 0) + 1;
      patch(clientId, { error: res.status ? res.error || `HTTP ${res.status}` : NO_ANSWER,
        attempts, nextAt: Date.now() + retryDelay(attempts) });
      return null;
    }
    await showHubCopy();
    // Into the draft and out of the outbox in one step: never in both.
    if (answer === "cancelled" && !take(now)) {
      patch(clientId, { error: "it is cancelled, but the message box could not take it" });
      return null;
    }
    drop(clientId);
    if (answer !== "cancelled") events.dispatchEvent(new CustomEvent("kept", { detail: { wish, status: answer } }));
    return answer;
  });
  pump();
  return status;
}

// Hub messages the outbox stands for: failed attempts of messages it still
// holds. The thread shows the outbox entry instead of those.
export function hiddenIds(items) {
  return new Set(items.flatMap(i => i.messageIds || []));
}

// Whether a hub message is one of the outbox's: by a recorded failed
// attempt's id, or by client id when the answer naming it was lost.
export function standsFor(items) {
  const ids = hiddenIds(items);
  const clientIds = new Set(items.map(i => i.client_id));
  return m => ids.has(m.id) || (m.sender === "owner" && !!m.client_id && clientIds.has(m.client_id));
}

// After the hub comes back (or the browser goes online), try the waiting
// transient failures now instead of at the end of their delay.
export function recover() {
  recoverRecordings();
  for (const i of read()) if (!i.recording && retried(i)) patch(i.client_id, { nextAt: 0 });
  pump();
}
function recoverRecordings() {
  for (const i of read()) {
    if (i.recording) { if (["transient", "paused"].includes(i.kind)) patch(i.client_id, { kind: "transient", nextAt: 0, attempts: i.kind === "paused" ? 0 : i.attempts }); }
  }
}

// The latest agent list from the hub. A message refused because its agent
// was offline is tried again when that agent's fingerprint changes and it
// looks alive.
export function observe(recipients) {
  const byId = new Map((recipients || []).map(r => [r.user_id, r]));
  lastSigns = new Map([...byId].map(([id, r]) => [id, liveness(r)]));
  let woke = false;
  const items = read();
  for (const head of heads(items).values()) {
    if (head.state !== "failed" || head.kind !== "offline" || head.wish) continue;
    const now = liveness(byId.get(head.recipient));
    if (now.alive && now.sign !== head.offlineSign) { woke = true; requeue(head); }
  }
  if (woke) pump();
}

async function request(url, json) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try { return await api(url, { signal: controller.signal, json }); } finally { clearTimeout(timeout); }
}

// Show the hub's copy before the outbox entry goes, so it does not blink.
async function showHubCopy() {
  if (refresh) await Promise.race([refresh(), new Promise(resolve => setTimeout(resolve, 5000))]);
}

// Run `run` once nothing else from this tab or another is on the wire to
// this recipient.
async function withRecipient(recipient, run) {
  while (busy.has(recipient)) await new Promise(resolve => setTimeout(resolve, 50));
  busy.add(recipient);
  try {
    return navigator.locks?.request ? await navigator.locks.request(LOCK_PREFIX + recipient, run) : await run();
  } finally {
    busy.delete(recipient);
  }
}

// One attempt for one head, under a lock named for its recipient, so two
// tabs never send the same agent's messages at once.
async function attempt(clientId, recipient) {
  busy.add(recipient);
  let ran = false;
  try {
    const run = async () => {
      // Checked again under the lock: another tab may have sent, failed,
      // refused or removed this message since it looked due.
      const head = heads(read()).get(recipient);
      if (!head || head.client_id !== clientId || head.wish || !due([head], Date.now()).length) return;
      ran = true;
      patch(clientId, { state: "sending" });
      const res = await request("/owner/send", {
        recipient: head.recipient, content: head.content, attachments: head.attachments || [],
        ...(head.context && { context: head.context }), reply_to: head.reply_to ?? null, client_id: head.client_id,
        ...(head.seen_message_id && { seen_message_id: head.seen_message_id }) });
      const result = classify(res.status, res.body);
      // Gone, or the owner takes it back: then withdraw asks the hub next.
      const takenBack = () => { const i = find(clientId); return !i || !!i.wish; };
      if (takenBack()) return;
      if (result.done) {
        await showHubCopy();
        if (takenBack()) return;
        drop(clientId);
        events.dispatchEvent(new CustomEvent("settled", { detail: { clientId, recipient, ok: true, status: result.status, reason: result.reason, messageId: result.messageId } }));
        return;
      }
      const ids = result.messageId ? [...new Set([...(head.messageIds || []), result.messageId])] : head.messageIds || [];
      const attempts = (head.attempts || 0) + 1;
      patch(clientId, { state: "failed", kind: result.kind, error: result.reason, attempts, messageIds: ids,
        nextAt: result.kind === "transient" ? Date.now() + retryDelay(attempts) : 0,
        offlineSign: lastSigns.get(recipient)?.sign ?? null });
      events.dispatchEvent(new CustomEvent("settled", { detail: { clientId, recipient, ok: false, kind: result.kind, reason: result.reason } }));
    };
    if (navigator.locks?.request) {
      await navigator.locks.request(LOCK_PREFIX + recipient, { ifAvailable: true }, lock => (lock ? run() : null));
    } else {
      await run();
    }
  } finally {
    busy.delete(recipient);
  }
  // Only after a real attempt: a lock held by another tab must not spin.
  if (ran) pump();
}

// ---- Recordings ----

const live = new Set();      // recordings this tab still gets the sound of
const receivers = new Map(); // text field -> {take(words, id), busy?(), has?(words), holds?(words)}
let listening = null;        // {id, controller}: the one this tab has transcribed now

// This tab, for the others: it holds a lock with its name while it lives.
const TAB = newClientId();
const TAB_LOCK = LOCK_PREFIX + "tab:";
globalThis.navigator?.locks?.request(TAB_LOCK + TAB, {}, () => new Promise(() => {}));
const gone = new Set(); // tabs that have closed
// Whether something is for another tab that is still open. The answer about a
// tab that has closed comes a moment later, with a pump.
function elsewhere(tab) {
  if (!tab || tab === TAB || gone.has(tab) || !navigator.locks?.request) return false;
  navigator.locks.request(TAB_LOCK + tab, { ifAvailable: true }, lock => !!lock)
    .then(free => { if (free && !gone.has(tab)) { gone.add(tab); pump(); } });
  return true;
}

// A recording starts, for the text field `into`. Its sound is stored piece by
// piece, so that another page can finish it when this one ends (pickUp).
// Returns {id, piece(blob), drop()}.
export function startRecording(into) {
  const item = newItem({ client_id: newClientId(), recipient: "", content: "", text: "", attachments: [], into, tab: TAB, state: "recording", recording: { ready: false } });
  const id = item.client_id;
  let count = 0;
  live.add(id);
  save(item);
  return { id, piece: blob => keepPiece(id, count++, blob), drop: () => { live.delete(id); drop(id); } };
}

// Add a recording that has just ended. message: as for enqueue, its text
// without the words and `at`, the place for them in it (null: the end), or
// {into}: the text field they are for. sound: a promise of {blob}, or {error}
// when there is none. id: as startRecording gave it.
export function record(message, sound, id = newClientId()) {
  const item = newItem({ client_id: id, recipient: "", content: "", text: "", attachments: [], ...message, tab: TAB, recording: { ready: false } });
  live.add(item.client_id);
  save(item);
  settle(item.client_id, sound);
  return item;
}

// Whether the sound of a recording is still on its way to the storage.
export const savingRecording = () => live.size > 0;

async function settle(id, sound) {
  const { blob, error } = await sound;
  const kept = blob && await keepSound(id, blob, read().reduce((sum, i) => sum + (i.recording?.size || 0), 0));
  live.delete(id);
  if (blob) {
    const recording = { ready: true, ms: 0, chunks: 0, muted: 0, ...blob.recording, size: blob.size, ...(!kept && { heldBy: TAB }) };
    if (!patch(id, { recording })) dropSound(id); // discarded meanwhile
  } else notTranscribed(id, "lost", error);
  pump();
}

// A recording whose page ended before the outbox had its sound: the storage can
// have it, or the pieces of one that still ran.
async function pickUp(id) {
  const item = find(id);
  if (!item || item.recording.ready || item.kind === "lost") return;
  let sound, heldBy = null;
  try {
    sound = await readSound(id);
    const pieces = !sound && await joinPieces(id);
    if (pieces) {
      const kept = await keepSound(id, pieces);
      if (!kept) heldBy = TAB;
      sound = await readSound(id);
    }
  } catch { return; } // no answer says nothing: later
  if (sound) patch(id, { recording: { ready: true, ms: 0, chunks: 0, muted: 0, ...sound.made, size: sound.data.byteLength, ...(heldBy && { heldBy }) }, state: "queued", ...(item.state === "recording" && { tab: null }) });
  else if (item.state === "recording") drop(id); // it ended before there was any
  else if (item.ts * 1000 < Date.now() - LOST_MS) notTranscribed(id, "lost", "the page closed before the recording was saved");
}

// A recording that has no words now: `kind` "transient" (tried again by
// itself), "paused" (tried often enough), "refused", "silent", or "lost" (its
// sound is gone). It keeps its text and files, and is never sent without words.
function notTranscribed(id, kind, error) {
  const item = find(id);
  if (!item) return;
  const attempts = (item.attempts || 0) + 1;
  if (kind === "transient" && attempts >= TRANSCRIBE_TRIES) kind = "paused";
  patch(id, { state: "failed", kind, error, attempts, nextAt: kind === "transient" ? Date.now() + retryDelay(attempts) : 0 });
  if (item.recipient) {
    events.dispatchEvent(new CustomEvent("settled", { detail: { clientId: id, recipient: item.recipient, ok: false, kind, reason: recordingNote({ kind, error }), recording: true } }));
  }
}

// Why a recording has no words, for the owner.
export function recordingNote({ kind, error }) {
  if (kind === "silent") return "no speech heard";
  if (kind === "lost") return error;
  return `could not transcribe${kind === "refused" ? "" : " yet"}: ${error}`;
}

// The recording for a text field whose first transcription is still under
// way: what a Send there means as well.
export const underWay = into => read().findLast(i => i.recording && i.into === into && !i.attempts && i.words === undefined && !["failed", "recording"].includes(i.state));

// Send that recording as this message. False when its words are in, or it is gone.
export function sendRecording(id, message) {
  const item = find(id);
  if (!item?.recording || item.words !== undefined) return false;
  save({ ...item, ...message, into: null });
  return true;
}

// The agent does not get this recording: for whoever waits for it.
const calledOff = item => events.dispatchEvent(new CustomEvent("settled", { detail: {
  clientId: item.client_id, recipient: item.recipient, ok: true, status: "cancelled" } }));

// Make a message without its words yet a recording for a text field again.
export function recordingInto(id, into) {
  const item = find(id);
  if (!item) return;
  patch(id, { into, tab: TAB, recipient: "", text: "", at: null, attachments: [], reply: null, reply_to: null, reply_preview: null });
  calledOff(item);
}

// The words for a text field go to `receiver` while it is open. busy(): not now,
// call pump() when it can. has(words): the field has them already.
// take(words, id) puts them in; holds(words) says whether they are saved
// there. Returns the function that ends it.
export function receive(into, receiver) {
  receivers.set(into, receiver);
  // After the field has loaded its own draft.
  setTimeout(pump, 0);
  return () => { if (receivers.get(into) === receiver) receivers.delete(into); };
}

// Put the words in their field, and forget the recording once they are there.
// Two tabs can have that field open: they go to the one they were spoken in,
// unless the field, or the tab, is closed.
async function place(id) {
  const item = find(id);
  if (item?.words === undefined || elsewhere(item.tab)) return;
  const receiver = receivers.get(item.into);
  if (!receiver) { if (item.tab) patch(id, { tab: null }); return; }
  if (receiver.busy?.()) return;
  // A page that ended just after they went in: they are there already.
  if (item.placed && receiver.has?.(item.words)) { drop(id); return; }
  patch(id, { placed: true });
  receiver.take(item.words, id);
  await new Promise(resolve => setTimeout(resolve, 60)); // the field renders, and saves its draft
  if (receivers.get(item.into) === receiver || receiver.holds?.(item.words)) drop(id);
}

// Run `run` unless this recording is being worked on, here or in another tab.
// Returns whether it ran.
const working = new Set();
async function withRecording(id, run) {
  if (working.has(id)) return false;
  working.add(id);
  try {
    if (!navigator.locks?.request) { await run(); return true; }
    return await navigator.locks.request(LOCK_PREFIX + "recording:" + id, { ifAvailable: true }, async lock => { if (lock) await run(); return !!lock; });
  } finally { working.delete(id); }
}

// The recording to transcribe now: the oldest without a try, else the oldest
// whose next try is due. The hub takes one at a time, so one that the hub was
// too busy for keeps its turn.
export function dueRecording(items, now) {
  const open = items.filter(i => i.recording?.ready && i.words === undefined);
  const fresh = open.find(i => i.state !== "failed");
  if (fresh) return (fresh.nextAt ?? 0) <= now ? fresh : null;
  return open.find(i => i.kind === "transient" && (i.nextAt ?? 0) <= now) ?? null;
}

// Recordings that another tab is working on: passed over for a while, so that
// one that hangs there does not hold back the others.
const TAKEN_MS = 2000;
const taken = new Map(); // id -> until when

async function listen(id) {
  const controller = new AbortController();
  listening = { id, controller };
  let ran = false;
  try { ran = await withRecording(id, () => transcribeOne(id, controller.signal)); } finally { listening = null; }
  if (!ran) taken.set(id, Date.now() + TAKEN_MS);
  pump();
}

async function transcribeOne(id, signal) {
  const item = find(id);
  if (!item || dueRecording([item], Date.now()) !== item) return; // another tab was faster
  patch(id, { state: "transcribing" });
  let sound;
  try { sound = await readSound(id); } catch { return notTranscribed(id, "transient", "this device's storage did not answer"); }
  if (!sound) return notTranscribed(id, "lost", "the recording is no longer on this device");
  const result = sound.words === null ? await transcribe(sound, { ...item.recording, tried: item.attempts || 0 }, signal) : { text: sound.words };
  if (!find(id)) return; // discarded
  if (result.kind === "busy") { patch(id, { state: "queued", nextAt: Date.now() + HUB_BUSY_MS }); return; }
  if (result.error) return notTranscribed(id, result.kind, result.error);
  const words = result.text.trim();
  if (!words) return notTranscribed(id, "silent", "");
  // Saved before anything is sent: a second transcription could differ.
  try { await keepWords(id, words); } catch { /* the outbox has them next */ }
  const now = find(id); // the owner may have pressed Send, or taken it back, meanwhile
  if (!now) return;
  if (now.into) { patch(id, { words, state: "queued" }); return place(id); }
  const text = insertWords(now.text || "", now.at ?? null, words).text;
  const { recording, words: _, at, into, tab, ...message } = now;
  voiced.add(id);
  save({ ...message, text, content: [now.reply?.quote && `> ${now.reply.quote}`, text.trim()].filter(Boolean).join("\n\n"),
    state: "queued", kind: null, error: "", attempts: 0, nextAt: 0, order: newOrder(Date.now()) });
  events.dispatchEvent(new CustomEvent("words", { detail: { clientId: id, text: words } }));
}

// Recordings that cannot go on: their tab closed too early, or they are old.
function giveUp(now) {
  for (const i of read()) {
    if (!i.recording || i.state === "transcribing") continue;
    if (!i.recording.ready && !live.has(i.client_id) && i.kind !== "lost") {
      // Without locks a page that still records looks like a closed one: wait longer than it can record.
      if (!elsewhere(i.tab) && (navigator.locks?.request || i.ts * 1000 < now - 2 * LOST_MS)) withRecording(i.client_id, () => pickUp(i.client_id));
    } else if (i.words !== undefined) {
      // Its words wait for their field, however long: only the sound expires.
      if (i.recording.size && i.ts * 1000 < now - KEEP_RECORDING_MS) { patch(i.client_id, { recording: { ...i.recording, size: 0 } }); dropSound(i.client_id); }
    } else if (i.kind !== "lost" && i.ts * 1000 < now - KEEP_RECORDING_MS) {
      if (i.into || !(i.text?.trim() || i.attachments?.length)) drop(i.client_id);
      else { notTranscribed(i.client_id, "lost", "the recording was deleted after 7 days"); dropSound(i.client_id); }
    }
  }
}

// Send every head that is due. Cheap: called after each change and on a timer.
export function pump() {
  // An edit whose page went away before the answer: the owner can go on.
  for (const i of read()) if (i.wish === "edit" && !i.error && (i.nextAt ?? 0) <= Date.now()) patch(i.client_id, { error: NO_ANSWER });
  giveUp(Date.now());
  const recordings = read().filter(i => i.recording);
  for (const i of recordings) if (i.words !== undefined && i.into && (receivers.has(i.into) || i.tab === TAB)) withRecording(i.client_id, () => place(i.client_id));
  const next = listening ? null : dueRecording(recordings.filter(i => !elsewhere(i.recording.heldBy) && !(taken.get(i.client_id) > Date.now())), Date.now());
  if (next && !working.has(next.client_id)) listen(next.client_id);
  for (const head of due(read(), Date.now(), busy)) {
    if (head.wish) withdraw(head);
    else attempt(head.client_id, head.recipient);
  }
}

// Start the outbox in this tab: resume what a reload or another tab left.
export function startOutbox(refreshState) {
  refresh = refreshState;
  if (timer) return;
  window.addEventListener("storage", e => {
    if (e.key !== null && !isOurs(e.key)) return;
    events.dispatchEvent(new Event("change"));
    pump();
  });
  window.addEventListener("online", recover);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) recover(); });
  timer = setInterval(pump, TICK_MS);
  sweep(new Set(read().map(i => i.client_id)));
  recoverRecordings();
  pump();
}

export function onSettled(listener) {
  events.addEventListener("settled", listener);
  return () => events.removeEventListener("settled", listener);
}

// A recording that is a message now, with its words: {clientId, text}.
export function onWords(listener) {
  const heard = e => listener(e.detail);
  events.addEventListener("words", heard);
  return () => events.removeEventListener("words", heard);
}

// A message the owner took back that the agent has, or may get: {wish, status}.
export function onKept(listener) {
  const heard = e => listener(e.detail);
  events.addEventListener("kept", heard);
  return () => events.removeEventListener("kept", heard);
}

// The outbox as component state.
export function useOutbox() {
  const [items, setItems] = useState(read);
  useEffect(() => {
    const update = () => setItems(read());
    events.addEventListener("change", update);
    update();
    return () => events.removeEventListener("change", update);
  }, []);
  return items;
}

// What waits in the outbox as a message, in the order it goes: recordings
// without their words last.
export const messagesIn = items => {
  const messages = items.filter(i => !i.into);
  return [...messages.filter(i => !i.recording), ...messages.filter(i => i.recording)];
};

// How the thread shows an outbox entry, as a message.
export function outboxMessage(item, isHead) {
  return {
    id: `outbox-${item.client_id}`, outbox: { ...item, isHead }, pending: true, sender: "owner",
    recipient: item.recipient, content: item.recording ? item.text || "" : item.content, context: item.context ?? null, reply_to: item.reply_to ?? null,
    reply_preview: item.reply_preview ?? null, attachments: item.attachments || [], ts: item.ts,
    status: item.state === "failed" ? "failed" : "delivered", delivery_error: item.error || null,
  };
}

export const outboxEvents = events;
