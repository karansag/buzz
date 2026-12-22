// The idle compaction panel: the hub types /compact into a queen's or the
// supervisor's pane after a long idle with a large context (#1063). It shows
// the settings, what each harness gets, why each covered agent was skipped at
// the last check, and the last attempts. It asks the hub only while open.
import { html } from "htm/preact";
import { useState } from "preact/hooks";
import { api } from "./api.js";
import { usePoll } from "./use-poll.js";

const when = t => new Date(t * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function IdleCompactPanel() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  usePoll(async signal => {
    const res = await api("/idle-compact", { signal });
    if (signal.aborted) return;
    if (res.ok) { setView(res.body); setError(""); } else setError(res.error || "The hub did not answer.");
  }, open ? 60000 : null, [open]);

  const change = async changes => {
    setSaving(true);
    const res = await api("/idle-compact", { method: "PUT", json: changes });
    setSaving(false);
    if (res.ok) { setView(res.body); setError(""); }
    else setError(res.status ? `Not changed: ${res.error}` : "Change not confirmed. Reopen the panel to see the settings.");
  };
  const number = (key, label, min) => html`<label>${label}
    <input type="number" min=${min} value=${view.settings[key]} disabled=${saving}
      onChange=${e => { const v = Number(e.currentTarget.value); if (Number.isInteger(v) && v >= min) change({ [key]: v }); }} /></label>`;

  const s = view?.settings;
  return html`<details class="idle-compact" onToggle=${e => setOpen(e.currentTarget.open)}>
    <summary>idle compaction${s ? (s.enabled ? " · on" : " · off") : ""}</summary>
    ${error && html`<p class="idle-compact-error" role="status">${error}</p>`}
    ${view && html`<div class="idle-compact-body">
      <p>Types /compact into a queen's or the supervisor's agy pane (agy 1.6.1 or newer, on this machine) after it has been idle a while with a large context. One agent a minute at most, once per idle period.</p>
      <div class="idle-compact-settings">
        <label><input type="checkbox" checked=${s.enabled} disabled=${saving} onChange=${e => change({ enabled: e.currentTarget.checked })} /> on</label>
        ${number("min_tokens", "from tokens", 1000)}
        ${number("idle_minutes", "after idle minutes", 1)}
      </div>
      <table class="idle-compact-harnesses"><tbody>
        ${view.harnesses.map(h => html`<tr key=${h.flavor}><th>${h.flavor}</th><td>${h.mode}</td><td>${h.note}</td></tr>`)}
      </tbody></table>
      <h4>at the last check</h4>
      ${view.agents.length ? html`<ul class="idle-compact-agents">
        ${view.agents.map(a => html`<li key=${a.user_id}><b>${a.user_id}</b> ${a.state}${a.reason ? `: ${a.reason}` : ""}</li>`)}
      </ul>` : html`<p>No queen or supervisor is registered, or no check has run yet.</p>`}
      ${view.recent.length > 0 && html`<h4>last attempts</h4><ul class="idle-compact-recent">
        ${view.recent.map(c => html`<li key=${c.id}>${when(c.claimed_at)} <b>${c.user_id}</b> ${c.result}${c.detail ? `: ${c.detail}` : ""}${c.tokens ? ` · ${c.tokens.toLocaleString()} tokens` : ""}</li>`)}
      </ul>`}
    </div>`}
  </details>`;
}
