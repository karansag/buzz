// Every kept status line, from GET /api/summaries. The poll carries only
// each agent's newest few; this fills in the rest while `enabled`, and
// fetches again whenever `key` (a signature of the poll's lines) changes, so
// lines that arrived since the last fetch never leave a gap. `gapMs` spaces
// fetches out; `retry` fetches at once. A failed fetch is reported, not
// retried, until `retry` or a new key.
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "./api.js";

export function useKeptLines(user, key, enabled, gapMs = 0) {
  const [got, setGot] = useState({ lines: null, key: null, attempt: 0, failed: false });
  const [attempt, setAttempt] = useState(0);
  const lastFetch = useRef(0);
  useEffect(() => {
    if (!enabled || (got.key === key && got.attempt === attempt)) return;
    let live = true;
    const timer = setTimeout(() => {
      lastFetch.current = Date.now();
      const url = user == null ? "/api/summaries" : `/api/summaries?user=${encodeURIComponent(user)}`;
      api(url).then(({ ok, body }) => {
        if (!live) return;
        const all = ok && body?.summaries && typeof body.summaries === "object" ? body.summaries : null;
        const lines = all && (user == null ? all : Array.isArray(all[user]) ? all[user] : []);
        setGot(prev => lines ? { lines, key, attempt, failed: false } : { ...prev, key, attempt, failed: true });
      });
    }, attempt !== got.attempt ? 0 : Math.max(0, lastFetch.current + gapMs - Date.now()));
    return () => { live = false; clearTimeout(timer); };
  }, [enabled, key, attempt, user]);
  const current = got.key === key && got.attempt === attempt;
  return {
    lines: got.lines,
    fresh: current && !got.failed,
    failed: current && got.failed,
    retry: () => setAttempt(a => a + 1),
  };
}
