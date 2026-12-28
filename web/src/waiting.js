// What needs the owner, from facts that the hub has. The one place that knows
// where they come from: a stopped screen, a question without an answer, held
// messages, an error. No imports, so `node --test` can run it.

// state.waiting (agent_swarm/db/waiting.py): the list of questions, whose
// entries have an `id`, and other messages without an answer. `why` is "asked"
// (the agent marked it), "question" (found, or it has a question mark at its
// end) or "last" (only the last message of the chat).
export const waitingKey = w => `w:${w.id ?? w.message.id}`;

// A turn can end twice on the same error: the time makes it another one.
const errorKey = r => `e:${r.user_id}:${r.activity.since}`;

// Did this agent write to the owner again after the card came into use?
const newestOf = (user, waiting) => Math.max(0, ...waiting.filter(w => w.user_id === user).map(w => w.message.id || 0));
const newer = (card, waiting) => (newestOf(card.user, waiting) > card.newest ? "newer" : null);

/** { cards, rest }: what waits, most urgent kind first (questions in the
 * hub's order, the others oldest first); and the chats that end with an agent's
 * message but wait for nothing.
 * `aside`: the keys that the owner has put aside. `held`: cards that stay as
 * they are (held-cards.js); `changed` says what happened to such a question. */
export function needs(state, aside = [], held = []) {
  const agents = new Map((state.recipients || []).map(r => [r.user_id, r]));
  const off = new Set(aside), kinds = { screen: [], question: [], stuck: [], error: [] }, rest = [];
  const stuck = new Set((state.stuck || []).map(s => s.user_id));
  for (const s of state.stuck || []) {
    kinds.stuck.push({ key: `s:${s.user_id}`, kind: "stuck", user: s.user_id, agent: agents.get(s.user_id),
      at: state.now - s.minutes * 60, stuck: s });
  }
  for (const r of agents.values()) {
    if (!r.pane_alive) continue;
    const activity = r.activity || {};
    if (activity.status === "needs_attention" && !stuck.has(r.user_id))
      kinds.screen.push({ key: `a:${r.user_id}`, kind: "screen", user: r.user_id, agent: r, at: activity.since, text: activity.detail || "" });
    if (activity.error && !off.has(errorKey(r)))
      kinds.error.push({ key: errorKey(r), kind: "error", user: r.user_id, agent: r, at: activity.since, text: activity.error });
  }
  const waiting = state.waiting || [], heldBy = new Map(held.map(h => [h.key, h]));
  // The hub can put a message on its list while its card is in use.
  const keyOf = w => (held.find(h => !h.id && h.message.id && h.message.id === w.message.id) || { key: waitingKey(w) }).key;
  const open = new Set();
  for (const w of waiting) {
    const card = { key: keyOf(w), kind: "question", why: w.why, id: w.id, version: w.version, question: w.question, maybeAnswered: !!w.maybe_answered, tasks: w.tasks, reason: w.reason,
      user: w.user_id, agent: agents.get(w.user_id), at: w.message.ts, message: w.message, newest: newestOf(w.user_id, waiting), under: heldBy.get(keyOf(w))?.under };
    // The hub keeps what the owner closed of the list; this browser the others.
    const aside = w.id ? !!w.closed : off.has(card.key) && w.why !== "last";
    if (heldBy.has(card.key) && (w.why === "last" || aside)) continue;
    if (w.why === "last" || aside) rest.push({ ...card, aside, resolution: w.resolution });
    else { kinds.question.push(heldBy.has(card.key) ? { ...card, message: heldBy.get(card.key).message, question: heldBy.get(card.key).question, newest: heldBy.get(card.key).newest } : card); open.add(card.key); }
  }
  for (const h of kinds.question) if (heldBy.has(h.key)) h.changed = newer(h, waiting);
  kinds.question.unshift(...held.filter(h => !open.has(h.key)).map(h => ({ ...h, agent: agents.get(h.user), changed: newer(h, waiting) || "gone" })));
  const oldest = (a, b) => (a.at ?? 0) - (b.at ?? 0);
  return { cards: [...kinds.screen.sort(oldest), ...kinds.question, ...kinds.stuck.sort(oldest), ...kinds.error.sort(oldest)], rest };
}

/** The cards that show, each with `earlier`: its agent's other questions that
 * may have an answer, newest first. They fold under the newest one that waits
 * for sure, or the newest of all. `held`: a card in use stays where it was,
 * in a fold (`under`) or out of it. `was`: while the owner is at a card, the
 * place that every card had, by key. */
export function folded(cards, held = [], was = new Map()) {
  const inUse = new Set(held.map(h => h.key)), users = new Map(), top = new Set(cards);
  for (const c of cards) if (c.kind === "question") users.set(c.user, [...(users.get(c.user) || []), c]);
  const under = new Map();
  for (const all of users.values()) {
    const newest = [...all].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    const folds = c => (was.has(c.key) ? was.get(c.key) : inUse.has(c.key) ? c.under : c.id && c.maybeAnswered);
    const host = newest.find(c => !folds(c)) || newest[0];
    for (const c of newest) {
      if (c === host || !folds(c)) continue;
      top.delete(c);
      const over = newest.find(h => h.key === was.get(c.key) && !folds(h)) || host;
      under.set(over, [...(under.get(over) || []), { ...c, under: over.key }]);
    }
  }
  return cards.filter(c => top.has(c)).map(c => ({ ...c, under: null, earlier: under.get(c) || [] }));
}

// Away this long, and the next look at the overview is another visit.
export const VISIT_GAP = 10 * 60;
const DAY = 24 * 3600;

/** The visit that a look at `now` belongs to: `since` is the end of the one
 * before it, `seen` the last look. The first visit ever goes back a day. */
export function visitAt(last, now) {
  if (!Number.isFinite(last?.since) || !Number.isFinite(last?.seen)) return { since: now - DAY, seen: now };
  if (now - last.seen > VISIT_GAP) return { since: last.seen, seen: now };
  return { since: last.since, seen: Math.max(last.seen, now) };
}

/** The tasks closed since then, newest first. The page holds every task closed
 * in the last day, so it never claims more than that. */
export function finishedSince(tasks, since, now) {
  const from = Math.max(since, now - DAY);
  return { from, all: since > now - DAY, tasks: (tasks || []).filter(t => t.status === "done" && t.updated_at > from)
    .sort((a, b) => b.updated_at - a.updated_at) };
}
