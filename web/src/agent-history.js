import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { usePoll } from "./use-poll.js";
import { pollMs, useLowBandwidth } from "./low-bandwidth.js";
import { addSpan, gapsOf, spanOf } from "./history-spans.js";

// Limit the initial DOM and each prepend. Catch-up, explicit gap fills
// and jumps keep their larger windows to avoid extra round trips.
export const OWNER_PAGE = 60;
const PAGE = 300;

// One click on "load the missing messages" fills up to this many pages, so a
// hole left by a jump cannot turn into an unbounded burst of requests.
const FILL_PAGES = 10;

// A conversation's loaded history. It pages backwards from the newest message,
// and it can also load the page around one message id: the chats search and
// other search UIs jump to a match that may be far back. That page need not
// touch the newest page, so the hook tracks which stretches of ids are loaded
// and reports the holes as `gaps`, for the view to offer to fill, rather than
// showing a conversation that is quietly missing its middle.
export function useAgentHistory(user, scope, returnState, enabled = true) {
  const [history, setHistory] = useState(() => returnState?.history ?? {
    messages: [], loaded: false, more: false, busy: false, error: "", gaps: [],
  });
  // The last "open at message" lookup: idle, loading, found, missing (this
  // conversation has no such message) or failed (try again).
  const [caughtUp, setCaughtUp] = useState(false);
  const [lookup, setLookup] = useState({ id: null, status: "idle" });
  const commands = useRef({ poll: () => {}, older: () => {}, around: () => {}, gap: () => {} });
  useEffect(() => {
    let active = true, polling = false, busy = false;
    // Ids loaded so far, as ascending, disjoint, non-touching spans.
    let spans = returnState?.spans ?? [];
    // The highest id seen, so polling asks only for what arrived after it.
    let newest = returnState?.newest ?? null;
    const abort = new AbortController();

    const read = async query => {
      const { ok, body: page } = await api(`/api/agents/${encodeURIComponent(user)}/messages?${query}&scope=${scope}`, { signal: abort.signal });
      if (!ok) throw Error("History unavailable");
      if (!Array.isArray(page?.messages) || typeof page.has_more !== "boolean") throw Error("Invalid history");
      return page;
    };
    const oldest = () => (spans.length ? spans[0].lo : null);
    // `more` is "there are messages older than everything loaded"; only the
    // page that establishes the bottom edge changes it.
    const merge = (page, more) => {
      if (!active) return;
      const ids = page.messages.map(m => m.id);
      const span = spanOf(ids);
      if (span) {
        spans = addSpan(spans, span.lo, span.hi);
        newest = Math.max(newest ?? 0, ...ids);
      } else if (newest === null) newest = 0;
      // A quiet poll can clear an error or retry a failed gap count,
      // but it must not rebuild the conversation every two seconds.
      if (!ids.length && more === undefined) {
        setHistory(prev => prev.error ? { ...prev, error: "" } : prev);
        checkGaps();
        return;
      }
      setHistory(prev => ({
        ...prev, loaded: true, error: "",
        hasPeers: page.has_peers ?? prev.hasPeers,
        more: more === undefined ? prev.more : more,
        messages: [...new Map([...prev.messages, ...page.messages].map(m => [m.id, m])).values()],
      }));
      checkGaps();
    };
    const fail = message => { if (active) setHistory(prev => ({ ...prev, error: message })); };

    // A hole between two loaded stretches is only real if the conversation
    // actually has messages between them: ids are global, so a gap in the id
    // arithmetic is usually nothing at all. Ask the hub, then keep the hole
    // with its count so the view can say how much is missing.
    const counts = new Map();
    const showGap = (gap, count) => setHistory(prev => prev.gaps.some(g => g.after === gap.after && g.before === gap.before)
      ? prev : { ...prev, gaps: [...prev.gaps, { ...gap, count }].sort((a, b) => a.after - b.after) });
    const pruneGaps = candidates => setHistory(prev => {
      const gaps = prev.gaps.filter(gap => candidates.some(c => c.after === gap.after && c.before === gap.before));
      return gaps.length === prev.gaps.length ? prev : { ...prev, gaps };
    });
    const verify = async (gap) => {
      const key = `${gap.after}:${gap.before}`;
      if (counts.has(key)) {
        const known = counts.get(key);
        if (known) showGap(gap, known);
        return;
      }
      counts.set(key, 0);
      try {
        const { ok, body } = await api(`/api/agents/${encodeURIComponent(user)}/messages/count?after=${gap.after}&before=${gap.before}&scope=${scope}`, { signal: abort.signal });
        if (!ok || !body) throw Error("count unavailable");
        const { count } = body;
        if (!active) return;
        counts.set(key, count);
        if (count) showGap(gap, count);
      } catch { counts.delete(key); }
    };
    const checkGaps = () => {
      const candidates = gapsOf(spans);
      pruneGaps(candidates);
      for (const gap of candidates) verify(gap);
    };

    const size = scope === "owner" ? OWNER_PAGE : PAGE;
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        const initial = newest === null;
        let page = await read(initial ? `limit=${size}` : `after=${newest}&limit=${PAGE}`);
        merge(page, initial ? page.has_more : undefined);
        // Catch up completely even when more than one page arrived between polls.
        while (active && !initial && page.has_more) {
          page = await read(`after=${newest}&limit=${PAGE}`);
          merge(page);
        }
        if (active) setCaughtUp(true);
      } catch {
        fail("Could not load conversation history. Retrying…");
      } finally { polling = false; }
    };

    commands.current.older = async () => {
      const before = oldest();
      if (busy || before === null) return;
      busy = true;
      setHistory(prev => ({ ...prev, busy: true }));
      try {
        const page = await read(`before=${before}&limit=${size}`);
        merge(page, page.has_more);
      }
      catch { fail("Could not load older messages. Try again."); }
      finally {
        busy = false;
        if (active) setHistory(prev => ({ ...prev, busy: false }));
      }
    };

    commands.current.around = async mid => {
      if (busy) return;
      busy = true;
      setLookup({ id: mid, status: "loading" });
      setHistory(prev => ({ ...prev, busy: true }));
      try {
        const page = await read(`around=${mid}&limit=${PAGE}`);
        if (page.peer_target) {
          setLookup({ id: mid, status: "peer" });
          return;
        }
        const found = page.messages.some(m => m.id === mid);
        const below = oldest();
        // A window that lands under everything loaded becomes the bottom edge,
        // so its has_more says whether there is still older history below.
        const extendsBottom = page.messages.length > 0 && (below === null || Math.min(...page.messages.map(m => m.id)) < below);
        merge(page, extendsBottom ? page.has_more : undefined);
        setLookup({ id: mid, status: found ? "found" : "missing" });
      } catch {
        setLookup({ id: mid, status: "failed" });
      } finally {
        busy = false;
        if (active) setHistory(prev => ({ ...prev, busy: false }));
      }
    };

    commands.current.gap = async gap => {
      if (busy) return;
      busy = true;
      setHistory(prev => ({ ...prev, busy: true }));
      try {
        let from = gap.after;
        for (let page = 0; page < FILL_PAGES && active && from < gap.before; page += 1) {
          const body = await read(`after=${from}&limit=${PAGE}`);
          const ids = body.messages.map(m => m.id);
          merge(body);
          if (!ids.length) break;
          from = Math.max(...ids);
          if (!body.has_more) break;
        }
      } catch { fail("Could not load the missing messages. Try again."); }
      finally {
        busy = false;
        if (active) setHistory(prev => ({ ...prev, busy: false }));
      }
    };

    commands.current.poll = poll;
    return () => {
      active = false;
      abort.abort();
      commands.current.poll = () => {};
      if (returnState) Object.assign(returnState, { spans, newest });
    };
  }, [user, scope]);
  // The effect above installs this run's poll; it runs now and every 2 s (10 s in low-bandwidth mode).
  const low = useLowBandwidth();
  usePoll(() => commands.current.poll(), enabled ? pollMs(low) : null, [user, scope]);
  if (returnState) returnState.history = { ...history, busy: false };
  return {
    ...history,
    caughtUp,
    lookup,
    loadOlder: () => commands.current.older(),
    loadAround: mid => commands.current.around(mid),
    loadGap: gap => commands.current.gap(gap),
  };
}
