// Policy decisions contain only fixed labels. The screen stays in the owner's
// existing screen view. Read decision history only while the panel is open.
import { html } from "htm/preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { usePoll } from "./use-poll.js";

export function UnblockPanel() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const sequence = useRef(0);
  const show = res => {
    if (res.ok) { setView(res.body); setError(""); }
    else setError(res.error || "Could not read the current setting.");
  };
  usePoll(async signal => {
    const current = ++sequence.current;
    const res = await api("/unblock", { signal });
    if (!signal.aborted && current === sequence.current) show(res);
  }, open && !saving ? 15000 : null, [open, saving]);

  // Its closed line says whether the help is on.
  useEffect(() => {
    const controller = new AbortController(), current = ++sequence.current;
    api("/unblock", { signal: controller.signal }).then(res => { if (!controller.signal.aborted && current === sequence.current) show(res); });
    return () => controller.abort();
  }, []);

  const change = async enabled => {
    sequence.current++;
    setSaving(true);
    const res = await api("/unblock", { method: "PUT", json: { enabled } });
    setSaving(false);
    show(res);
  };
  return html`<details class="unblock" onToggle=${e => setOpen(e.currentTarget.open)}>
    <summary>stuck agents${view ? (view.enabled ? " · automatic help is on" : " · automatic help is off") : ""}</summary>
    <div class="idle-compact-body">
      <p>After 20 minutes, Buzz can send the question and your unblock policy to a model and try one choice.
         You get a notification if it needs you or the choice didn’t help. Questions that need you from the start still notify after 10 minutes.</p>
      ${error && html`<p role="alert">${error}</p>`}
      ${view && html`<label><input type="checkbox" disabled=${saving} checked=${view.enabled}
          onChange=${e => change(e.currentTarget.checked)} /> Automatic help for stuck agents</label>
        <p>Policy on the hub in <code>~/.agent-swarm/unblock-policy.org</code></p>
        ${view.looks.length ? html`<ol class="idle-compact-recent">
          ${view.looks.map(r => html`<li key=${r.id}>
            <time>${new Date(r.started * 1000).toLocaleString()}</time> · <b>${r.agent}</b>
            · ${r.question} · ${r.rule || "no rule"} · ${r.key || "no key"} · ${r.result}
          </li>`)}
        </ol>` : html`<p>No decisions yet.</p>`}`}
    </div>
  </details>`;
}
