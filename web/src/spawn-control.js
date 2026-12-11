import { html } from "htm/preact";
import { useEffect, useState } from "preact/hooks";

import { spawnOutcome, spawnTarget, unansweredOutcome } from "./outcome.js";
import { api } from "./api.js";

const DEFAULT_MODEL = "default";
const DEFAULT_EFFORT = "";

const machineLabel = (n) => (n.local ? `${n.name} (hub)`
  : n.gone ? `${n.name} (no longer enrolled)`
    : n.connected ? n.name : `${n.name} (not connected)`);

export function SpawnControl({ refresh, nodes }) {
  const [harnesses, setHarnesses] = useState([]);
  const [node, setNode] = useState("");
  const [flavor, setFlavor] = useState("claude");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [effort, setEffort] = useState(DEFAULT_EFFORT);
  const [dir, setDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // The model lists come from each harness's own settings (Pi's saved
  // models, for one), which change outside the dashboard. Load them again
  // whenever the tab comes back into view, so an open tab is not stale.
  useEffect(() => {
    let live = true;
    const load = () => api("/api/spawn-options")
      .then(({ body }) => { if (live && body?.harnesses) setHarnesses(body.harnesses); });
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    load();
    document.addEventListener("visibilitychange", onVisible);
    return () => { live = false; document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  // Where this spawn would go. A picked machine that has gone away or
  // disconnected stays picked and blocks the form; it is never swapped for
  // the hub behind the user's back.
  const target = spawnTarget(nodes, node, harnesses);
  const offered = target.harnesses || [];
  const harness = offered.find(h => h.flavor === flavor) || {};
  const models = harness.models || [];
  // The reasoning levels a spawn of this harness and model accepts. Some
  // models offer fewer; a pick the new model lacks falls back to the default.
  const named = model === DEFAULT_MODEL ? null : (harness.model_efforts || {})[model];
  const levels = named || harness.efforts || [];
  const level = levels.includes(effort) ? effort : DEFAULT_EFFORT;
  // A pick that the newly chosen machine does not list falls back to its first.
  const dirs = target.dirs || [];
  const cwd = dirs.includes(dir) ? dir : (dirs[0] || "");
  const pickFlavor = (f) => { setFlavor(f); setModel(DEFAULT_MODEL); setEffort(DEFAULT_EFFORT); };
  const pickNode = (n) => {
    setNode(n);
    const next = spawnTarget(nodes, n, harnesses);
    if (next.ok && next.harnesses.length && !next.harnesses.some(h => h.flavor === flavor)) pickFlavor(next.harnesses[0].flavor);
  };
  const enrolled = nodes || [];
  const choices = enrolled.some(n => n.name === node) || !node
    ? enrolled : enrolled.concat([{ name: node, connected: false, gone: true }]);

  const spawn = async (e) => {
    e.preventDefault();
    if (!target.ok) { setErr(target.reason); return; }
    setBusy(true);
    setErr("");
    const body = { flavor, model: model === DEFAULT_MODEL ? null : model };
    // No pick sends no level: the harness starts on its own default.
    if (level) body.effort = level;
    if (target.remote) body.node = target.node;
    if (cwd) body.cwd = cwd;
    const res = await api("/agents/spawn", { json: body });
    const outcome = res.status ? spawnOutcome(res.status >= 200 && res.status < 300, res.body) : null;
    if (!outcome) setErr(`not confirmed: ${unansweredOutcome().reason}`);
    else if (outcome.status === "failed") setErr(`spawn failed: ${outcome.reason}`);
    else if (outcome.status === "unknown") setErr(`spawn outcome unknown: ${outcome.reason}${outcome.user ? ` (registered as ${outcome.user})` : ""}`);
    else if (outcome.status === "uncertain") setErr(`spawn not confirmed: ${outcome.reason}; check the agents list`);
    setBusy(false);
    refresh();
  };

  const flavors = offered.length ? offered.map(h => h.flavor) : [];
  return html`<form class="spawn" onSubmit=${spawn}>
    <div class="spawn-heading">Spawn agent</div>
    ${(enrolled.length > 1 || node) && html`<select title="machine" value=${node} onChange=${e => pickNode(e.target.value)}>
      ${choices.map(n => html`<option key=${n.name} value=${n.local ? "" : n.name} disabled=${!n.local && !n.connected}>${machineLabel(n)}</option>`)}
    </select>`}
    ${!target.ok && html`<span class="spawn-note">${target.reason}. Pick a connected machine.</span>`}
    <select title="harness" value=${flavor} onChange=${e => pickFlavor(e.target.value)} disabled=${!target.ok}>
      ${flavors.map(f => html`<option key=${f} value=${f}>${f}</option>`)}
    </select>
    <select title="model" value=${model} onChange=${e => setModel(e.target.value)}
      disabled=${models.length === 0}>
      <option value=${DEFAULT_MODEL}>default model</option>
      ${models.map(m => html`<option key=${m} value=${m}>${m}</option>`)}
    </select>
    <select title="reasoning effort" aria-label="reasoning effort" value=${level}
      onChange=${e => setEffort(e.target.value)} disabled=${levels.length === 0}>
      <option value=${DEFAULT_EFFORT}>default effort</option>
      ${levels.map(l => html`<option key=${l} value=${l}>${l} effort</option>`)}
    </select>
    ${dirs.length > 0 && html`<select title="start folder" aria-label="start folder" value=${cwd} onChange=${e => setDir(e.target.value)}>
      ${dirs.map(d => html`<option key=${d} value=${d}>${d}</option>`)}
    </select>`}
    <button class="act" type="submit" disabled=${busy || !target.ok}>${busy ? "spawning…" : "spawn agent"}</button>
    ${err && html`<span style="color:var(--alert); font-size:11px">${err}</span>`}
  </form>`;
}
