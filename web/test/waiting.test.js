import assert from "node:assert/strict";
import { test } from "node:test";
import { VISIT_GAP, finishedSince, folded, needs, visitAt } from "../src/waiting.js";

const HOUR = 3600, now = 1e6;
const agent = (user_id, activity = {}, pane_alive = true) => ({ user_id, pane_alive, activity: { status: "idle", since: now - 60, ...activity } });
const asked = (user_id, id, why = "question", extra = {}) => ({ user_id, why, message: { id, ts: now - id, content: `m${id}` }, ...extra });
const keys = list => list.map(c => c.key);

test("a stopped screen comes first, then questions in the hub's order, then stuck agents and errors", () => {
  const { cards, rest } = needs({ now,
    recipients: [agent("a", { error: "limit" }), agent("b", { status: "needs_attention", detail: "Run it?" }), agent("c"), agent("d")],
    stuck: [{ user_id: "c", minutes: 12, why: "held", waiting: 2, running: true }], waiting: [asked("d", 5), asked("a", 9), asked("c", 3, "last")] });
  assert.deepEqual(cards.map(c => [c.kind, c.user]), [["screen", "b"], ["question", "d"], ["question", "a"], ["stuck", "c"], ["error", "a"]]);
  assert.equal(cards[0].text, "Run it?");
  assert.equal(cards[3].at, now - 720);
  assert.deepEqual(rest.map(c => [c.user, c.aside]), [["c", false]]);
});

test("a stuck agent has one card for its screen, and an agent that stopped has none for its old state", () => {
  const { cards } = needs({ now, recipients: [agent("a", { status: "needs_attention" }), agent("b", { status: "needs_attention", error: "x" }, false)],
    stuck: [{ user_id: "a", minutes: 11, why: "a prompt", waiting: 1, running: true }] });
  assert.deepEqual(cards.map(c => c.kind), ["stuck"]);
});

test("what was put aside waits no longer; a new question or a new error does", () => {
  const state = { now, recipients: [agent("a", { error: "limit" })], waiting: [asked("a", 7)] };
  const aside = keys(needs(state).cards);
  const later = needs(state, aside);
  assert.deepEqual(later.cards, []);
  assert.deepEqual(later.rest.map(c => [c.key, c.aside]), [["w:7", true]]);
  assert.deepEqual(needs({ ...state, waiting: [asked("a", 8)] }, aside).cards.map(c => c.key), ["w:8"]);
  assert.deepEqual(needs({ ...state, recipients: [agent("a", { error: "limit", since: now })] }, aside).cards.map(c => c.kind), ["error"]);
});

test("the hub's own ids are the keys when it gives them, also without a message id", () => {
  const { cards } = needs({ now, recipients: [agent("a")], waiting: [asked("a", null, "asked", { id: 41, maybe_answered: true }), asked("a", 7)] });
  assert.deepEqual(keys(cards), ["w:41", "w:7"]);
  assert.equal(cards[0].maybeAnswered, true);
});

test("a visit goes on until the page was away for more than ten minutes", () => {
  const first = visitAt(null, now);
  assert.deepEqual(first, { since: now - 24 * HOUR, seen: now });
  const later = visitAt(first, now + VISIT_GAP);
  assert.deepEqual(later, { since: first.since, seen: now + VISIT_GAP });
  assert.deepEqual(visitAt(later, later.seen + VISIT_GAP + 1), { since: later.seen, seen: later.seen + VISIT_GAP + 1 });
  assert.deepEqual(visitAt({ since: "x" }, now), first);
});

test("finished tasks: newest first, and never more than the last day, which is all the page has", () => {
  const task = (id, ago, status = "done") => ({ id, status, updated_at: now - ago });
  const tasks = [task(1, 3 * HOUR), task(2, HOUR), task(3, 30 * HOUR), task(4, 60, "open")];
  assert.deepEqual(finishedSince(tasks, now - 2 * HOUR, now).tasks.map(t => t.id), [2]);
  const long = finishedSince(tasks, now - 50 * HOUR, now);
  assert.deepEqual([long.tasks.map(t => t.id), long.all], [[2, 1], false]);
});

test("the hub keeps what was closed of its list", () => {
  const listed = (id, extra) => asked("a", id + 100, "asked", { id, version: 3, question: "Run it?", ...extra });
  const { cards, rest } = needs({ now, recipients: [agent("a")], waiting: [listed(1), listed(2, { closed: true })] }, ["w:1"]);
  assert.deepEqual(cards.map(c => [c.key, c.id, c.version, c.question]), [["w:1", 1, 3, "Run it?"]]);
  assert.deepEqual(rest.map(c => [c.key, c.aside]), [["w:2", true]]);
});

test("a card in use keeps its message and its key, whatever the hub says meanwhile", () => {
  const at = waiting => ({ now, recipients: [agent("a")], waiting });
  const [held] = needs(at([asked("a", 7)])).cards;
  const see = waiting => needs(at(waiting), [], [held]).cards.map(c => [c.key, c.message.id, c.changed]);
  assert.deepEqual(see([asked("a", 7)]), [["w:7", 7, null]]);
  assert.deepEqual(see([asked("a", 8)]), [["w:7", 7, "newer"], ["w:8", 8, undefined]].map(([k, m, c]) => [k, m, c]));
  assert.deepEqual(see([asked("a", 8, "last")]), [["w:7", 7, "newer"]]);
  assert.deepEqual(see([]), [["w:7", 7, "gone"]]);
  // The queen puts the same message on the list.
  const { cards } = needs(at([asked("a", 7, "asked", { id: 3, version: 5 })]), [], [held]);
  assert.deepEqual(cards.map(c => [c.key, c.id, c.version, c.changed]), [["w:7", 3, 5, null]]);
});

test("an agent's questions that may have an answer fold under its newest card", () => {
  const q = (user, id, maybeAnswered, at = id) => ({ key: `w:${id}`, kind: "question", id, user, at, maybeAnswered });
  const see = (cards, ...rest) => folded(cards, ...rest).map(c => [c.key, ...c.earlier.map(e => e.key)].join(" "));
  assert.deepEqual(see([q("a", 3), q("b", 9), q("a", 1, true), q("a", 2, true)]), ["w:3 w:2 w:1", "w:9"]);
  // Those that wait for sure are decisions of their own.
  assert.deepEqual(see([q("a", 3), q("a", 1), q("a", 2, true)]), ["w:3 w:2", "w:1"]);
  assert.deepEqual(see([q("a", 1, true), q("a", 2, true), q("b", 4, true)]), ["w:2 w:1", "w:4"]);
  assert.deepEqual(see([{ key: "a:a", kind: "screen", user: "a", at: 9 }, q("a", 1, true)]), ["a:a", "w:1"]);
  // One in use stays where it is: out of a fold, or in it.
  const out = q("a", 1, true), within = { ...q("a", 1, true), under: "w:2" };
  assert.deepEqual(see([q("a", 3), out, q("a", 2, true)], [out]), ["w:3 w:2", "w:1"]);
  assert.deepEqual(see([q("a", 3), within], [within]), ["w:3 w:1"]);
  assert.deepEqual(see([within], [within]), ["w:1"]);
  // While the owner is at one, nothing folds and nothing changes its card.
  const was = new Map([["w:2", null], ["w:1", "w:2"]]);
  assert.deepEqual(see([q("a", 2, true), within, q("a", 3)], [within], was), ["w:2 w:1", "w:3"]);
});
