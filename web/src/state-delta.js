// /api/state sends only what changed since the snapshot this page holds.
// The page names that snapshot in X-State-Have: the hub's boot id, the
// newest message rev, and each section's stamp. The reply carries every
// stamp, but only the sections whose stamp moved; messages may come as a
// delta (changed rows plus the window's [id, rev] pairs). applyState puts a
// full state back together. When it cannot (a section it lacks, a message
// row it never saw), it answers null and the page asks for everything.

export const UNKNOWN_ACTIVITY = Object.freeze({ status: "unknown", detail: null, error: null, since: null, context: null, queued: false });

// What to send as X-State-Have for the state this page shows, or null when
// it holds no hub snapshot yet.
export function haveHeader(last) {
  if (!last?.boot || !last.raw) return null;
  const parts = [`boot:${last.boot}`];
  if (last.raw.messages) parts.push(`rev:${Math.max(0, ...last.raw.messages.map(m => m.rev || 0))}`);
  for (const [key, stamp] of Object.entries(last.stamps || {}))
    if (key in last.raw) parts.push(`${key}:${stamp}`);
  return parts.join(",");
}

// The message list the hub has: every [id, rev] in its window, filled from
// the delta's rows, else from the copy held, when that copy is at the same rev.
function rebuildMessages(held, delta) {
  const { window, items } = delta && typeof delta === "object" ? delta : {};
  const pair = p => Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1]);
  if (!Array.isArray(held) || !Array.isArray(window) || !window.every(pair)
      || !Array.isArray(items) || !items.every(m => m && Number.isInteger(m.id))) return null;
  const fresh = new Map(items.map(m => [m.id, m]));
  const old = new Map(held.map(m => [m.id, m]));
  const out = [];
  for (const [id, rev] of window) {
    const m = fresh.get(id) ?? old.get(id);
    if (!m || m.rev !== rev) return null;
    out.push(m);
  }
  return out;
}

// The full state from a reply and the state shown before it. A section
// the reply leaves out keeps its old object, so views memoized on it do not
// recompute. `raw` keeps the sections as the hub sent them; the
// recipients the page reads carry their activity.
export function applyState(reply, last) {
  const { messages_delta: delta, ...s } = reply;
  const same = !!last && last.boot === reply.boot;
  const prev = same ? last.raw || {} : {};
  const was = same ? last.stamps || {} : {};
  const raw = {};
  for (const [key, stamp] of Object.entries(s.stamps || {})) {
    // A section in the body always replaces the copy held.
    if (key in s) raw[key] = s[key];
    else if (was[key] === stamp && key in prev) raw[key] = prev[key];
    else if (key === "messages" && delta) {
      raw.messages = rebuildMessages(prev.messages, delta);
      if (!raw.messages) return null;
    } else return null;
  }
  Object.assign(s, raw);
  s.raw = raw;
  if (raw.activity && raw.recipients) {
    s.recipients = prev.recipients === raw.recipients && prev.activity === raw.activity
      ? last.recipients
      : raw.recipients.map(r => ({ ...r, activity: raw.activity[r.user_id] ?? UNKNOWN_ACTIVITY }));
  }
  return s;
}
