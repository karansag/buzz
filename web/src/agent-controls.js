// The controls on an agent's page: copy pane, compact, stop, resume, retire.
import { confirmDialog, showNotice } from "./dialogs.js";
import { RestartAgentButton } from "./restart-agent.js";
import { SwitchHarnessButton } from "./switch-harness.js";
import { html } from "htm/preact";
import { useState } from "preact/hooks";
import { goBackPrompt, stopAgentPrompt } from "./shared.js";
import { api, stopRequest } from "./api.js";
import { agentHash } from "./agent-route.js";
import { readJSON, writeJSON } from "./storage.js";
import { typeInto, InterruptAgent } from "./terminal.js";

// The tmux command that takes you to an agent's pane, typed at tmux's command
// prompt (prefix, then ":"). It uses the pane id, which stays valid however
// windows and panes are renumbered.
function CopyPaneCommand({ command, paneLabel }) {
  const [copied, setCopied] = useState(false);
  const copy = async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt("Copy this, then paste it at tmux's command prompt (prefix, then :)", command);
    }
  };
  const title = `Copy "${command}". Paste it at tmux's command prompt (prefix, then :) to go to ${paneLabel}.`;
  return html`<button type="button" class="mini" title=${title} onClick=${copy}>${copied ? "copied" : "copy pane"}</button>`;
}

const AGENT_MORE_KEY = "agent-swarm:agent-controls-open";

export function AgentControls({ r, hub, refresh }) {
  const [more, setMore] = useState(() => readJSON(AGENT_MORE_KEY, false) === true);
  const paneExists = r.pane_alive || (r.offline_reason || "").includes("bare shell");
  const command = paneExists && String(r.tmux_pane).startsWith("%") ? `switch-client -t ${r.tmux_pane}` : null;
  const toggle = () => {
    setMore(!more);
    writeJSON(AGENT_MORE_KEY, !more);
  };
  return html`<div class="agent-controls">
    <div class="agent-primary-controls">
      ${command && html`<${CopyPaneCommand} command=${command} paneLabel=${r.pane_label} />`}
      <${CompactButton} r=${r} />
      <button type="button" class="mini" aria-expanded=${more} aria-controls="agent-more-controls"
        onClick=${toggle}>${more ? "less" : "more"}</button>
    </div>
    <div id="agent-more-controls" class="agent-more-controls" hidden=${!more}>
      <div class="agent-control-group" role="group" aria-label="Agent lifecycle">
        <span class="agent-control-label" aria-hidden="true">Agent</span>
        <${RestartAgentButton} r=${r} refresh=${refresh} />
        <${SwitchHarnessButton} r=${r} hub=${hub} refresh=${refresh} />
        <${StopAgentButton} r=${r} refresh=${refresh} />
      </div>
      <${InterruptAgent} r=${r} />
      ${command && html`<div class="agent-control-group">
        <span class="agent-control-label">Pane</span>
        <code class="agent-pane-command">${command}</code>
      </div>`}
    </div>
  </div>`;
}

// Types the harness's own compact command (e.g. /compact) into the agent's
// pane. The server picks the command by flavor; null means none is known.
function CompactButton({ r }) {
  const [busy, setBusy] = useState(false);
  if (!r.pane_alive || !r.compact_command) return null;
  const compact = async () => {
    if (!await confirmDialog(`Compact ${r.user_id}'s context? This types ${r.compact_command} into its pane.`)) return;
    setBusy(true);
    const res = await typeInto(r.user_id, { text: r.compact_command });
    setBusy(false);
    if (!res.status) await showNotice(`Could not compact ${r.user_id}: the hub did not answer.`);
    else if (!res.ok) await showNotice(`Could not compact ${r.user_id}: ${res.error}`);
  };
  return html`<button type="button" class="mini" disabled=${busy}
    title=${`Type ${r.compact_command} into ${r.user_id}'s pane to compact its context`}
    onClick=${compact}>${busy ? "compacting…" : "compact"}</button>`;
}

// Retiring forgets agents that are not running: their registration, team
// membership, and status lines. Messages and tasks stay. The hub refuses
// any that are running. Returns the hub's answer, or null if not confirmed.
async function retireOne(user, refresh) {
  if (!await confirmDialog(`Retire ${user}? This stops its pane if running, archives its history, reopens unfinished tasks, and frees the name for a new agent.`)) return;
  const res = await api(`/agents/${encodeURIComponent(user)}/retire`, { method: "POST" });
  if (!res.body) {
    await showNotice("Retirement not confirmed. Check the agent's status before retrying.");
    return;
  }
  if (!res.ok) {
    await showNotice(`Could not retire ${user}: ${res.error}`);
    return;
  }
  location.hash = agentHash(res.body.archive_id);
  refresh();
  if (res.body.reopened_tasks.length) {
    await showNotice("Reopened and unassigned: " + res.body.reopened_tasks.map(t => `#${t.id} ${t.title}`).join(", "));
  }
}

function StopAgentButton({ r, refresh }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const stop = async () => {
    if (busy || !await confirmDialog(stopAgentPrompt(r))) return;
    setBusy(true);
    setMessage("");
    const result = await stopRequest(r.user_id);
    setMessage(!result.ok ? result.error
      : result.body.already_stopped ? "Already stopped." : "Agent stopped. Messages and tasks are kept.");
    setBusy(false);
    refresh();
  };
  return html`<span class="agent-stop-control">
    ${r.pane_alive
      ? html`<button type="button" class="mini stop-agent" disabled=${busy} onClick=${stop}>
          ${busy ? "stopping…" : "stop agent"}</button>`
      : html`<${ResumeAgentButton} r=${r} refresh=${refresh} />
          ${r.switched_from && html`<${ResumeAgentButton} r=${r} refresh=${refresh} source=${r.switched_from} />`}`}
    <button type="button" class="mini retire" disabled=${busy} onClick=${async () => {
      setBusy(true);
      try { await retireOne(r.user_id, refresh); } finally { setBusy(false); }
    }}>retire agent</button>
    ${message && html`<span role="status"> ${message}</span>`}
  </span>`;
}

// Resuming starts a stopped agent's own session again, in a new window in the
// folder it last ran in, so it keeps its handle and conversation. `source` is
// the harness from before a switch that never came up: its session starts instead.
function ResumeAgentButton({ r, refresh, source }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const resume = async () => {
    if (busy || source && !await confirmDialog(goBackPrompt(r))) return;
    setBusy(true);
    setMessage("");
    const { ok, status, body, error } = await api(`/agents/${encodeURIComponent(r.user_id)}/resume`,
      source ? { json: { source: true, apply: true } } : { method: "POST" });
    if (!status) setMessage("Resume not confirmed. Check the agent's status before retrying.");
    else if (ok && body) {
      setMessage(body.launch === "ok" ? `Resuming in ${body.pane_label} (${body.cwd}).` : `Window ${body.pane_label} opened; the launch was not confirmed.`);
    } else setMessage(`Could not resume: ${error}`);
    setBusy(false);
    refresh();
  };
  return html`<button type="button" class="mini resume-agent" disabled=${busy} onClick=${resume}>
    ${busy ? "resuming…" : source ? `go back to ${source}` : "resume agent"}</button>${message && html`<span role="status"> ${message}</span>`} `;
}
