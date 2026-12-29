// Current rows from the poll override the compact history. Keep the long
// fields separately so a count change doesn't download them all again.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "./api.js";

export function useTaskHistory(state) {
  const [archive, setArchive] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [texts, setTexts] = useState(new Map());
  const recent = useRef(new Map());
  const counts = JSON.stringify(state.task_counts ?? {});
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api("/tasks?compact=true", { signal }).then(({ ok, body }) => {
      if (signal.aborted) return;
      const valid = ok && Array.isArray(body?.tasks);
      if (valid) {
        setArchive(body.tasks);
        // After a retry or a changed list, retry only the missing rows.
        setTexts(prev => new Map([...prev].filter(([, t]) => !t.failed)));
      }
      setFailed(!valid);
    });
    return () => controller.abort();
  }, [state.boot, counts, attempt]);

  const rows = useMemo(() => {
    // Leaving the feed (e.g. 24 h after completion) is not a deletion.
    // Keep a full row even after it ages out, but never restore an id
    // that is absent from both the compact list and the feed.
    const byId = new Map((archive || []).map(t => [t.id, t]));
    for (const t of state.tasks) byId.set(t.id, t);
    for (const [id, last] of recent.current) {
      const t = byId.get(id);
      if (!t || last.updated_at < t.updated_at) recent.current.delete(id);
      else if (last.updated_at > t.updated_at) byId.set(id, last);
      else if (t.needs_text) byId.set(id, { ...t, description: last.description, note: last.note, needs_text: false });
    }
    for (const t of state.tasks) recent.current.set(t.id, byId.get(t.id));
    return [...byId.values()].sort((a, b) => b.id - a.id).map(t => {
      const text = texts.get(t.id);
      if (!t.needs_text || !text || text.updated_at !== t.updated_at) return t;
      return text.failed ? { ...t, textFailed: true } : { ...t, ...text, needs_text: false };
    });
  }, [archive, state.tasks, texts]);
  return { rows, setTexts, loading: !archive && !failed, failed, retry: () => setAttempt(n => n + 1) };
}

// Search needs every candidate. Browsing needs only the visible tiles.
// Depend on the missing versions, so typing and unrelated polls don't
// restart an in-flight search. Never attach old text to an edited task.
export function useTaskTexts(records, history) {
  const failed = records.some(r => r.src.textFailed);
  const missing = records.filter(r => r.src.needs_text && !r.src.textFailed).map(r => [r.id, r.src.updated_at]);
  const key = JSON.stringify(missing);
  useEffect(() => {
    if (!missing.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const jobs = [];
    for (let i = 0; i < missing.length; i += 300) {
      const ids = missing.slice(i, i + 300).map(([id]) => id);
      jobs.push(api(`/tasks/text?ids=${ids.join(",")}`, { signal }));
    }
    Promise.all(jobs).then(results => {
      if (signal.aborted) return;
      const found = new Map();
      for (const { ok, body } of results) {
        if (ok && Array.isArray(body?.tasks)) for (const row of body.tasks) found.set(row.id, row);
      }
      for (const [id, version] of missing) {
        if (found.get(id)?.updated_at !== version) found.set(id, { updated_at: version, failed: true });
      }
      history.setTexts(prev => new Map([...prev, ...found]));
    });
    return () => controller.abort();
  }, [key]);
  return { loading: missing.length > 0, failed };
}
