import test from "node:test";
import assert from "node:assert/strict";

import { applyState, haveHeader, UNKNOWN_ACTIVITY } from "../src/state-delta.js";

const msg = (id, rev, extra = {}) => ({ id, rev, sender: "jax", recipient: "owner", content: `m${id}`, ...extra });

function full() {
  return {
    now: 1, boot: "b1",
    stamps: { recipients: "r1", activity: "a1", messages: "m1", tasks: "t1" },
    recipients: [{ user_id: "jax" }, { user_id: "fox" }],
    activity: { jax: { status: "working" } },
    messages: [msg(1, 1), msg(2, 2, { status: "pending" })],
    tasks: [],
  };
}

test("a full snapshot is taken as it is, with activity joined to each agent", () => {
  const s = applyState(full(), null);
  assert.deepEqual(s.recipients, [{ user_id: "jax", activity: { status: "working" } }, { user_id: "fox", activity: UNKNOWN_ACTIVITY }]);
  assert.equal(haveHeader(s), "boot:b1,rev:2,recipients:r1,activity:a1,messages:m1,tasks:t1");
});

test("nothing is claimed before the hub has sent a snapshot", () => {
  assert.equal(haveHeader(null), null);
  // A state without a boot id (an old hub, or a test double) claims nothing.
  assert.equal(haveHeader(applyState({ recipients: [], messages: [] }, null)), null);
});

test("sections left out keep their old objects", () => {
  const last = applyState(full(), null);
  const s = applyState({ now: 2, boot: "b1", stamps: { ...last.stamps, activity: "a2" }, activity: { jax: { status: "idle" } } }, last);
  assert.equal(s.raw.recipients, last.raw.recipients);
  assert.equal(s.messages, last.messages);
  assert.equal(s.tasks, last.tasks);
  assert.equal(s.recipients[0].activity.status, "idle");
  // Neither the roster nor activity moved: the joined list is the same object.
  const quiet = applyState({ now: 3, boot: "b1", stamps: s.stamps, tasks: [] }, s);
  assert.equal(quiet.recipients, s.recipients);
});

test("a messages delta updates rows in place and adds new ones", () => {
  const last = applyState(full(), null);
  const s = applyState({
    now: 2, boot: "b1", stamps: { ...last.stamps, messages: "m2" },
    messages_delta: { window: [[1, 1], [2, 3], [3, 4]], items: [msg(2, 3, { status: "delivered" }), msg(3, 4)] },
  }, last);
  assert.deepEqual(s.messages.map(m => [m.id, m.status]), [[1, undefined], [2, "delivered"], [3, undefined]]);
  assert.equal(s.messages[0], last.messages[0]);
  assert.equal("messages_delta" in s, false);
  assert.match(haveHeader(s), /rev:4/);
});

test("rows that left the window are dropped", () => {
  const last = applyState(full(), null);
  const s = applyState({ now: 2, boot: "b1", stamps: { ...last.stamps, messages: "m2" },
    messages_delta: { window: [[2, 2], [3, 3]], items: [msg(3, 3)] } }, last);
  assert.deepEqual(s.messages.map(m => m.id), [2, 3]);
});

test("a delta that names a row this page lacks, or holds at another rev, asks for everything", () => {
  const last = applyState(full(), null);
  const stamps = { ...last.stamps, messages: "m2" };
  assert.equal(applyState({ now: 2, boot: "b1", stamps, messages_delta: { window: [[0, 1], [1, 1]], items: [] } }, last), null);
  assert.equal(applyState({ now: 2, boot: "b1", stamps, messages_delta: { window: [[1, 1], [2, 5]], items: [] } }, last), null);
});

test("a section left out that this page does not hold asks for everything", () => {
  const last = applyState(full(), null);
  assert.equal(applyState({ now: 2, boot: "b1", stamps: { ...last.stamps, pins: "p1" } }, last), null);
  // A changed stamp with no body is a section this page never saw.
  assert.equal(applyState({ now: 2, boot: "b1", stamps: { ...last.stamps, tasks: "t2" } }, last), null);
});

test("a reply from another boot uses nothing held from before", () => {
  const last = applyState(full(), null);
  assert.equal(applyState({ now: 2, boot: "b2", stamps: last.stamps }, last), null);
  const fresh = applyState({ ...full(), boot: "b2" }, last);
  assert.notEqual(fresh.messages, last.messages);
  assert.deepEqual(fresh.messages, last.messages);
});

test("a messages delta of the wrong shape asks for everything instead of throwing", () => {
  const last = applyState(full(), null);
  const stamps = { ...last.stamps, messages: "m2" };
  for (const messages_delta of [null, 5, "x", {}, { window: [[1, 1]] }, { items: [] },
    { window: "nope", items: [] }, { window: [[1]], items: [] }, { window: [["1", 1]], items: [] },
    { window: [[1, 1]], items: {} }, { window: [[1, 1]], items: [null] }, { window: [[1, 1]], items: [{ id: "1" }] }])
    assert.equal(applyState({ now: 2, boot: "b1", stamps, messages_delta }, last), null, JSON.stringify(messages_delta));
});

test("a section in the body replaces the copy held, even under the same stamp", () => {
  const last = applyState(full(), null);
  const fixed = [msg(1, 1), msg(2, 2, { status: "delivered" })];
  const s = applyState({ now: 2, boot: "b1", stamps: last.stamps, messages: fixed }, last);
  assert.equal(s.messages, fixed);
  assert.equal(s.tasks, last.tasks);
});
