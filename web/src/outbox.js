// The owner's outbox: every message the owner sends waits here, saved in
// localStorage, until the hub confirms it has it. A failed request, a hub
// restart or a reload of the page never loses one.
//
// Order is per recipient and strict: only the oldest message to an agent
// (its head) is ever on the wire. Later ones wait behind it, even when the
// head has failed, until it is delivered or the owner discards or edits it.
// Every attempt of a message carries the same client_id, so the hub records
// it once and pastes it at most once, however often it is retried.
import { useEffect, useState } from "preact/hooks";
import { api } from "./api.js";
import { deliveryOutcome } from "./outcome.js";

export const OUTBOX_PREFIX = "agent-swarm:outbox:";
const LOCK_PREFIX = "agent-swarm-outbox:";
// Waits before retrying a message that failed for a reason that may pass
// (no answer, a 5xx, a busy agent). The last one repeats.
export const RETRY_DELAYS_MS = [2000, 5000, 15000, 30000, 60000];
const REQUEST_TIMEOUT_MS = 30000;
const TICK_MS = 1000;

// ---- Pure decisions (unit tested) ----

// What one /owner/send answer means for the outbox.
//   done:    the hub has the message (delivered; held, which the hub
//            delivers itself when the agent is ready; cancelled by the owner;
//            or recorded with an unknown outcome: the agent may have it, so
//            never paste again).
//            Not "pending": that attempt is still running and may fail.
//   failed:  kept, with `kind` saying when to try again:
//            "transient": by itself, after a delay (no answer, 5xx, busy agent)
//            "offline":   when the agent comes back (409)
//            "refused":   only when the owner says so (other 4xx, including
//                         a client id the hub says was used for another message)
export function classify(httpStatus, body) {
  const messageId = body?.message_id ?? body?.detail?.message_id ?? null;
  if (httpStatus === 0) return { done: false, kind: "transient", reason: "no answer from the hub", messageId };
  // An earlier attempt is still on its way: it may yet fail, so the
  // message stays at the head and is asked about again shortly.
  if (body?.status === "pending") {
    return { done: false, kind: "transient", reason: body.delivery_error || "an earlier attempt is still being delivered", messageId };
  }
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

// The first message to each recipient, in outbox order.
export function heads(items) {
  const seen = new Map();
  for (const item of items) if (!seen.has(item.recipient)) seen.set(item.recipient, item);
  return seen;
}

// Heads that should go out now. `busy` holds recipients this tab is sending to.
export function due(items, now, busy = new Set()) {
  return [...heads(items).values()].filter(item => {
    if (busy.has(item.recipient)) return false;
    if (item.state === "queued" || item.state === "sending") return true;
    return item.state === "failed" && item.kind === "transient" && (item.nextAt ?? 0) <= now;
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
      if (!key?.startsWith(OUTBOX_PREFIX)) continue;
      items.push(...parseItems(`[${localStorage.getItem(key)}]`));
    }
  } catch { /* blocked storage: only this tab's copies */ }
  return items;
}

// Every message, oldest first: the order they were sent in.
function read() {
  const byId = new Map(stored().map(i => [i.client_id, i]));
  for (const [id, item] of trimmed) {
    const kept = byId.get(id);
    // Only while storage still holds this tab's compact copy of it.
    if (kept && kept.state === item.state && kept.kind === item.kind) byId.set(id, item);
    else trimmed.delete(id);
  }
  for (const [id, item] of unsaved) byId.set(id, item);
  return [...byId.values()].sort((a, b) => (a.order ?? a.ts) - (b.order ?? b.ts) || (a.client_id < b.client_id ? -1 : 1));
}

// The smallest record that still says what a message is and what to do
// with it: the message itself, its state and kind. Error text, retry
// time, hub ids, the agent's offline sign and the reply quote are left out
// (parseItems fills the defaults back in), and so is a failed message's
// attempt count, which pays for its longer kind. So it is shorter than the
// message as first queued, even when that was itself stored compact:
// storage that took that has room for it, and no stale "sending" copy is
// left for a reload to post again.
export function compact(item) {
  const { error, nextAt, messageIds, offlineSign, reply_preview, text, attempts, ...kept } = item;
  const small = text === undefined || text === item.content ? kept : { ...kept, text };
  return item.state === "failed" || attempts === undefined ? small : { ...small, attempts };
}

function save(item) {
  const key = OUTBOX_PREFIX + item.client_id;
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
  events.dispatchEvent(new Event("change"));
}

function drop(clientId) {
  unsaved.delete(clientId);
  trimmed.delete(clientId);
  try { localStorage.removeItem(OUTBOX_PREFIX + clientId); } catch { /* blocked: nothing stored */ }
  events.dispatchEvent(new Event("change"));
}

// Change one message, from its latest stored copy. False if it is gone.
function patch(clientId, fields) {
  const item = read().find(i => i.client_id === clientId);
  if (!item) return false;
  save({ ...item, ...fields });
  return true;
}

export const outboxItems = () => read();
export const outboxError = () => (unsaved.size
  ? "This device could not save the outbox. Keep this tab open until it empties." : "");

// Add a message. It is saved before any request is made.
export function enqueue(message) {
  const now = Date.now();
  const item = { state: "queued", error: "", kind: null, attempts: 0, nextAt: 0, messageIds: [],
    ts: now / 1000, order: now + (seq++ % 1000) / 1000, ...message };
  save(item);
  pump();
  return item;
}

export function retry(clientId) {
  patch(clientId, { state: "queued", error: "", nextAt: 0 });
  pump();
}

// Take a message out of the outbox (discard, or edit back into a draft).
// Not while it is on the wire: the hub may be storing it right now.
export function remove(clientId) {
  const item = read().find(i => i.client_id === clientId);
  if (!item || item.state === "sending") return null;
  drop(clientId);
  pump();
  return item;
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
  for (const i of read()) if (i.state === "failed" && i.kind === "transient") patch(i.client_id, { nextAt: 0 });
  pump();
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
    if (head.state !== "failed" || head.kind !== "offline") continue;
    const now = liveness(byId.get(head.recipient));
    if (now.alive && now.sign !== head.offlineSign) { woke = true; patch(head.client_id, { state: "queued", nextAt: 0 }); }
  }
  if (woke) pump();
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
      if (!head || head.client_id !== clientId || !due([head], Date.now()).length) return;
      ran = true;
      patch(clientId, { state: "sending" });
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const res = await api("/owner/send", { signal: controller.signal, json: {
        recipient: head.recipient, content: head.content, attachments: head.attachments || [],
        ...(head.context && { context: head.context }), reply_to: head.reply_to ?? null, client_id: head.client_id } });
      clearTimeout(timeout);
      const result = classify(res.status, res.body);
      if (!read().some(i => i.client_id === clientId)) return; // discarded meanwhile in another tab
      if (result.done) {
        // Show the hub's copy before the outbox entry goes, so it does not blink.
        if (refresh) await Promise.race([refresh(), new Promise(resolve => setTimeout(resolve, 5000))]);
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

// Send every head that is due. Cheap: called after each change and on a timer.
export function pump() {
  for (const head of due(read(), Date.now(), busy)) attempt(head.client_id, head.recipient);
}

// Start the outbox in this tab: resume what a reload or another tab left.
export function startOutbox(refreshState) {
  refresh = refreshState;
  if (timer) return;
  window.addEventListener("storage", e => {
    if (e.key !== null && !e.key.startsWith(OUTBOX_PREFIX)) return;
    events.dispatchEvent(new Event("change"));
    pump();
  });
  window.addEventListener("online", recover);
  timer = setInterval(pump, TICK_MS);
  pump();
}

export function onSettled(listener) {
  events.addEventListener("settled", listener);
  return () => events.removeEventListener("settled", listener);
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

// How the thread shows an outbox entry, as a message.
export function outboxMessage(item, isHead) {
  return {
    id: `outbox-${item.client_id}`, outbox: { ...item, isHead }, pending: true, sender: "owner",
    recipient: item.recipient, content: item.content, context: item.context ?? null, reply_to: item.reply_to ?? null,
    reply_preview: item.reply_preview ?? null, attachments: item.attachments || [], ts: item.ts,
    status: item.state === "failed" ? "failed" : "delivered", delivery_error: item.error || null,
  };
}

export const outboxEvents = events;
