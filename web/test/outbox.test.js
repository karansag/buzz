import test from "node:test";
import assert from "node:assert/strict";
import { RECORDING_PREFIX, OUTBOX_PREFIX, compact, classify, due, dueRecording, heads, messagesIn, recordingNote, hiddenIds, liveness, outboxMessage, parseItems, neverSent, retryDelay, RETRY_DELAYS_MS, withdrawal } from "../src/outbox.js";
import { isWaiting, outboxLabel } from "../src/chat-message.js";

test("only a stored message leaves the outbox", () => {
  assert.equal(classify(200, { ok: true, status: "delivered", message_id: 7 }).done, true);
  // Recorded but unconfirmed: the agent may have it, so it is never pasted again.
  const unknown = classify(200, { ok: false, status: "unknown", delivery_error: "lost", message_id: 7 });
  assert.equal(unknown.done, true);
  assert.equal(unknown.status, "unknown");
});

test("a held message leaves the outbox: the hub delivers it when the agent is ready", () => {
  const held = classify(200, { ok: false, status: "held", delivery_error: "held: otter is restarting", message_id: 7 });
  assert.deepEqual(held, { done: true, status: "held", reason: "held: otter is restarting", messageId: 7 });
  // Cancelled by the owner: never sent again.
  assert.equal(classify(200, { ok: false, status: "cancelled", message_id: 7 }).done, true);
});

test("a message the hub is trying now has left the outbox: the hub holds it again if nothing is typed", () => {
  const busy = classify(200, { ok: false, status: "pending", delivery_error: "the hub is delivering this message now", message_id: 7 });
  assert.deepEqual(busy, { done: true, status: "held", reason: "the hub is delivering this message now", messageId: 7 });
  assert.equal(isWaiting({ status: "pending" }) && isWaiting({ status: "held" }), true);
  assert.equal(isWaiting({ status: "delivered" }), false);
});

test("only the hub's clear answer settles a discard", () => {
  for (const status of ["cancelled", "delivered", "unknown", "pending"]) assert.equal(withdrawal(200, { status }), status);
  assert.equal(withdrawal(0, null), null);
  assert.equal(withdrawal(502, null), null);
  assert.equal(withdrawal(500, { status: "cancelled" }), null);
  assert.equal(withdrawal(200, null), null);
  assert.equal(withdrawal(200, { status: "held" }), null);
});

test("a discard is asked again by itself, an edit is not, and neither is sent", () => {
  const wish = kind => ({ client_id: "a", recipient: "stoat", content: "a", state: "failed", kind: "transient", wish: kind, nextAt: 1000 });
  assert.equal(due([wish("discard")], 1000).length, 1);
  assert.equal(due([wish("discard")], 999).length, 0);
  assert.equal(due([wish("edit")], 1000).length, 0);
  assert.match(outboxLabel({ ...wish("discard"), error: "no answer from the hub" }), /not discarded yet: no answer from the hub/);
  assert.match(outboxLabel({ ...wish("edit"), error: "no answer from the hub" }), /not taken back yet: no answer from the hub/);
  assert.equal(neverSent({ state: "queued", attempts: 0 }), true);
  assert.equal(neverSent({ state: "queued", attempts: 1 }), false);
  assert.equal(neverSent({ state: "failed", attempts: 0 }), false);
});

test("a client id used for another message is refused", () => {
  const reused = classify(422, { detail: { error: "this client id was already used for a different message", message_id: 7 } });
  assert.equal(reused.kind, "refused");
});

test("a compact failed record is no longer than the message as first queued", () => {
  const queued = { state: "queued", error: "", kind: null, attempts: 0, nextAt: 0, messageIds: [], ts: 1766140000.123,
    order: 1766140000123.001, client_id: "c-1234567890abcdef", recipient: "stoat", content: "hello there",
    attachments: [], text: "hello there", reply_to: 41, reply_preview: "the question quoted", reply: { id: 41, quote: "q" } };
  const failed = { ...queued, state: "failed", kind: "refused", attempts: 3, nextAt: 1766140099123,
    messageIds: [123456], offlineSign: "1|1766140000.5|%12|linux", error: "refused: " + "x".repeat(300) };
  const small = compact(failed);
  const size = item => JSON.stringify(item).length;
  assert.ok(size(small) <= size(queued));
  // Also when the queued record itself had to be stored compact.
  for (const wish of ["discard", "edit"]) {
    const record = compact({ ...failed, kind: "transient", wish });
    assert.ok(size(record) <= size(compact(queued)), wish);
    assert.equal(parseItems(`[${JSON.stringify(record)}]`)[0].wish, wish);
  }
  for (const kind of ["refused", "offline", "transient"]) {
    assert.ok(size(compact({ ...failed, kind })) <= size(compact(queued)), kind);
  }
  assert.ok(size(compact({ ...queued, state: "sending" })) <= size(compact(queued)) + 1);
  const [back] = parseItems(`[${JSON.stringify(small)}]`);
  const { reply_preview, ...rest } = queued;
  assert.deepEqual(back, { ...rest, state: "failed", kind: "refused", attempts: 0 });
  assert.equal(back.content, "hello there");
  assert.equal(back.reply_to, 41);
  assert.deepEqual(back.reply, { id: 41, quote: "q" });
});

test("failures say when to try again", () => {
  const offline = classify(409, { detail: { error: "recipient offline: bare shell", message_id: 9 } });
  assert.deepEqual(offline, { done: false, kind: "offline", reason: "recipient offline: bare shell", messageId: 9 });
  assert.equal(classify(0, null).kind, "transient");
  assert.equal(classify(502, null).kind, "transient");
  assert.equal(classify(503, { detail: "restarting" }).kind, "transient");
  assert.equal(classify(504, null).reason, "HTTP 504");
  assert.equal(classify(200, null).kind, "transient"); // an unreadable answer proves nothing
  assert.equal(classify(200, { ok: false, status: "failed", delivery_error: "model picker open" }).kind, "transient");
  assert.equal(classify(429, null).kind, "transient");
  const missing = classify(404, { detail: { error: "recipient not registered", message_id: 3 } });
  assert.deepEqual([missing.kind, missing.reason, missing.messageId], ["refused", "recipient not registered", 3]);
  const invalid = classify(422, { detail: [{ msg: "String should have at most 100 characters" }] });
  assert.deepEqual([invalid.kind, invalid.reason], ["refused", "String should have at most 100 characters"]);
  assert.equal(classify(413, { detail: { error: "file too large" } }).reason, "file too large");
});

test("retries slow down and settle at the last delay", () => {
  assert.equal(retryDelay(1), RETRY_DELAYS_MS[0]);
  assert.equal(retryDelay(2), RETRY_DELAYS_MS[1]);
  assert.equal(retryDelay(99), RETRY_DELAYS_MS.at(-1));
});

const item = (client_id, recipient, state = "queued", extra = {}) => ({ client_id, recipient, content: client_id, state, ...extra });

test("only each agent's oldest message is ever due", () => {
  const items = [item("a1", "a", "failed", { kind: "offline" }), item("b1", "b"), item("a2", "a"), item("b2", "b")];
  assert.deepEqual([...heads(items).values()].map(i => i.client_id), ["a1", "b1"]);
  // a2 waits behind the failed a1; b1 goes; b2 waits behind b1.
  assert.deepEqual(due(items, 0).map(i => i.client_id), ["b1"]);
  assert.deepEqual(due(items, 0, new Set(["b"])).map(i => i.client_id), []);
});

test("a failed head is due only when its kind and time allow", () => {
  const at = (extra) => due([item("x", "a", "failed", extra)], 1000).length;
  assert.equal(at({ kind: "transient", nextAt: 999 }), 1);
  assert.equal(at({ kind: "transient", nextAt: 1001 }), 0);
  assert.equal(at({ kind: "offline", nextAt: 0 }), 0);
  assert.equal(at({ kind: "refused", nextAt: 0 }), 0);
  // A head left "sending" by a reload or a closed tab is sent again (same id).
  assert.equal(due([item("x", "a", "sending")], 0).length, 1);
});

test("stored outboxes are read defensively", () => {
  assert.deepEqual(parseItems("not json"), []);
  assert.deepEqual(parseItems('{"a":1}'), []);
  assert.deepEqual(parseItems(JSON.stringify([item("x", "a"), { client_id: 1 }, null])).map(i => i.client_id), ["x"]);
  assert.deepEqual(parseItems(null), []);
});

test("an agent's fingerprint changes when it comes back", () => {
  const away = { pane_alive: false, registered_at: 1, tmux_pane: "%1", node: "n" };
  const back = { ...away, pane_alive: true };
  assert.equal(liveness(away).alive, false);
  assert.notEqual(liveness(away).sign, liveness(back).sign);
  assert.deepEqual(liveness(undefined), { alive: false, sign: "gone" });
});

test("the thread shows outbox messages in place of their failed attempts", () => {
  const items = [item("x", "a", "failed", { kind: "offline", error: "offline", messageIds: [4, 5], ts: 1 })];
  assert.deepEqual([...hiddenIds(items)], [4, 5]);
  const m = outboxMessage(items[0], true);
  assert.equal(m.id, "outbox-x");
  assert.equal(m.status, "failed");
  assert.equal(m.sender, "owner");
  assert.equal(outboxLabel(m.outbox), "failed: offline (retrying when the agent is back)");
  assert.equal(outboxLabel({ state: "queued", isHead: false }), "queued behind an earlier message");
  assert.equal(outboxLabel({ state: "sending" }), "sending…");
});

const spoken = (id, state, more = {}) => ({ ...item(id, "a", state), recording: { ready: true }, ...more });

test("a recording is no message until it has its words, and holds none back", () => {
  const items = [spoken("r", "queued"), item("m", "a", "queued"), spoken("d", "queued", { into: "form", recipient: "" })];
  assert.deepEqual([...heads(items).values()].map(i => i.client_id), ["m"]);
  assert.deepEqual(messagesIn(items).map(i => i.client_id), ["m", "r"]);
  assert.equal(neverSent(spoken("r", "failed", { attempts: 3 })), true);
  // A page from before recordings reads only its own keys.
  assert.equal(RECORDING_PREFIX.startsWith(OUTBOX_PREFIX), false);
});

test("the oldest recording without a try goes first, then those whose time has come", () => {
  const next = (...items) => dueRecording(items, 1000)?.client_id;
  assert.equal(next(spoken("a", "failed", { kind: "transient", nextAt: 900 }), spoken("b", "queued"), spoken("c", "queued")), "b");
  assert.equal(next(spoken("a", "failed", { kind: "transient", nextAt: 900 })), "a");
  assert.equal(next(spoken("a", "failed", { kind: "transient", nextAt: 1100 })), undefined);
  for (const kind of ["paused", "refused", "silent", "lost"]) assert.equal(next(spoken("a", "failed", { kind, nextAt: 0 })), undefined);
  assert.equal(next(spoken("a", "queued", { recording: { ready: false } })), undefined);
  assert.equal(next(spoken("a", "queued", { words: "said" })), undefined);
  // The hub had no time for "a": it keeps its turn.
  assert.equal(next(spoken("a", "queued", { nextAt: 1500 }), spoken("b", "queued")), undefined);
});

test("a recording says why it has no words", () => {
  assert.equal(recordingNote({ kind: "transient", error: "HTTP 503" }), "could not transcribe yet: HTTP 503");
  assert.equal(recordingNote({ kind: "refused", error: "too large" }), "could not transcribe: too large");
  assert.equal(recordingNote({ kind: "silent", error: "" }), "no speech heard");
});
