// The owner's recordings: their sound on this device, and their way to the
// hub's Whisper route. The outbox keeps what each one is for (outbox.js).
//
// The sound stays in this browser, in IndexedDB, until its words are in a
// message or a draft. Bytes and type, not a Blob: Safari has lost those.
// What cannot be stored stays in this tab's memory (unstored).
import { errorText } from "./api.js";

const DB = "agent-swarm-recordings";
const STORE = "sound";
const ANSWER_MS = 5000; // a storage that never answers must not hold a recording
export const MAX_STORED_BYTES = 100 * 1024 * 1024; // about an hour
const ORPHAN_MS = 24 * 3600 * 1000;
// The hub allows a minute for the upload and one for Whisper; most take seconds.
const TRANSCRIBE_MS = 75_000;

const memory = new Map(); // id -> {id, data, type, words}, not stored on the device
let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    const late = setTimeout(() => reject(new Error("the storage did not open")), ANSWER_MS);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onerror = () => { clearTimeout(late); reject(request.error); };
    request.onsuccess = () => {
      clearTimeout(late);
      const db = request.result;
      db.onversionchange = () => { opening = null; db.close(); };
      db.onclose = () => { opening = null; };
      resolve(db);
    };
  });
  return opening;
}

// One transaction, until it is complete. Again with a new connection when the
// old one is lost, as after a phone had the page in the background.
async function transact(mode, act) {
  for (let again = false; ; again = true) {
    let silent = false;
    try {
      const db = await open();
      return await new Promise((resolve, reject) => {
        const late = setTimeout(() => { silent = true; reject(new Error("the storage did not answer")); }, ANSWER_MS);
        const done = settle => () => { clearTimeout(late); settle(); };
        const tx = db.transaction(STORE, mode);
        const request = act(tx.objectStore(STORE));
        tx.oncomplete = done(() => resolve(request?.result));
        tx.onabort = tx.onerror = done(() => reject(tx.error || new Error("not stored")));
      });
    } catch (error) {
      opening = null;
      if (again || silent || error?.name === "QuotaExceededError") throw error;
    }
  }
}

// Whether a recording is in this tab's memory only.
export const unstored = () => memory.size > 0;

// Keep the sound under `id`. `used`: bytes the other recordings take. Returns
// whether it is stored, and not only in this tab's memory.
export async function keepSound(id, blob, used = 0) {
  const sound = { id, data: await blob.arrayBuffer(), type: blob.type || "audio/webm", made: blob.recording, ts: Date.now(), words: null };
  memory.set(id, sound);
  whole.add(id);
  if (used + blob.size > MAX_STORED_BYTES) return false;
  try {
    await transact("readwrite", store => { store.delete(pieces(id)); return store.put(sound); });
    memory.delete(id);
    return true;
  } catch { return false; }
}

// While it records, each piece is stored as it comes, under the recording's id
// and its number: a phone can end the page at any moment. keepSound and
// dropSound delete the pieces.
const whole = new Set(); // ids that take no more pieces
const pieces = id => IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);
export async function keepPiece(id, number, blob) {
  try {
    const piece = { id: `${id}/${String(number).padStart(6, "0")}`, data: await blob.arrayBuffer(), type: blob.type, ts: Date.now() };
    if (!whole.has(id)) await transact("readwrite", store => store.put(piece));
  } catch { /* the page still has it */ }
}

// The pieces of a recording whose page ended, as one Blob, or null.
export async function joinPieces(id) {
  const found = await transact("readonly", store => store.getAll(pieces(id)));
  if (!found.length) return null;
  const blob = new Blob(found.map(p => p.data), { type: found[0].type.split(";")[0] });
  return Object.assign(blob, { recording: { ms: found.length * 1000, chunks: found.length, muted: 0 } }); // a piece a second
}

// {data, type, words}, or null when it is not on this device. Throws when the
// storage does not answer: that says nothing about the sound.
export async function readSound(id) {
  return memory.get(id) ?? (await transact("readonly", store => store.get(id))) ?? null;
}

// The words of a recording, for good: a second transcription could differ, and
// the hub refuses other text under the same client id.
export async function keepWords(id, words) {
  const sound = await readSound(id);
  if (!sound) return;
  sound.words = words;
  if (!memory.has(id)) await transact("readwrite", store => store.put(sound));
}

export async function dropSound(id) {
  whole.add(id);
  memory.delete(id);
  try { await transact("readwrite", store => { store.delete(pieces(id)); return store.delete(id); }); } catch { /* sweep takes it later */ }
}

// Delete what no item in the outbox names. Only old sound: another tab may be
// about to write its item, or hold it in memory.
export async function sweep(named) {
  try {
    await transact("readwrite", store => {
      const request = store.openCursor();
      request.onsuccess = () => {
        const at = request.result;
        if (!at) return;
        if (!named.has(at.key.split("/")[0]) && at.value.ts < Date.now() - ORPHAN_MS) at.delete();
        at.continue();
      };
    });
  } catch { /* nothing stored, or no storage */ }
}

// Put dictated words into a draft at the cursor (null or past the end: at the
// end), with a space on each side where one is missing. Returns the new text
// and where the cursor goes, just after the words.
export function insertWords(text, cursor, words) {
  const at = cursor !== null && cursor <= text.length ? cursor : text.length;
  const before = text.slice(0, at), after = text.slice(at);
  const joined = `${before}${before && !/\s$/.test(before) ? " " : ""}${words}`;
  return { text: `${joined}${after && !/^\s/.test(after) ? " " : ""}${after}`, cursor: joined.length };
}

// What a /voice/transcribe answer says: {text}, or {error, kind}. Only a string
// is an answer; "" is real silence. kind: "busy" (the hub has another
// recording: wait), "transient" (try again), "refused".
export function readTranscription(status, body) {
  if (!status) return { error: "the hub did not answer", kind: "transient" };
  if (status === 200) {
    return typeof body?.text === "string" ? { text: body.text }
      : { error: "the hub's answer could not be read", kind: "transient" };
  }
  const kind = status === 429 ? "busy" : status >= 500 || [408, 425, 499].includes(status) ? "transient" : "refused";
  return { error: errorText(body) || `HTTP ${status}`, kind };
}

// Send one recording to the hub's Whisper route. meta: how it was made
// ({ms, chunks, muted}) and which try this is, for the hub's log.
export async function transcribe(sound, meta, signal) {
  const limit = new AbortController();
  const stop = () => limit.abort();
  signal?.addEventListener("abort", stop, { once: true });
  const late = setTimeout(stop, TRANSCRIBE_MS);
  let status = 0, body = null;
  try {
    const res = await fetch("/voice/transcribe", { method: "POST", signal: limit.signal, body: sound.data, headers: {
      "content-type": sound.type, "x-recording-ms": String(meta.ms), "x-recording-chunks": String(meta.chunks),
      "x-recording-muted": String(meta.muted), "x-recording-try": String(meta.tried + 1) } });
    body = await res.json().catch(() => null);
    status = limit.signal.aborted ? 0 : res.status;
  } catch { /* no answer */ } finally {
    clearTimeout(late);
    signal?.removeEventListener("abort", stop);
  }
  return readTranscription(status, body);
}
