// The controls on an agent's page: copy pane, compact, stop, resume, retire.
import { ariaKeys, shortcut } from "./shortcuts.js";
import { confirmDialog, showNotice } from "./dialogs.js";
import { RestartAgentButton } from "./restart-agent.js";
import { SwitchHarnessButton } from "./switch-harness.js";
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { goBackPrompt, stopAgentPrompt } from "./shared.js";
import { api, stopRequest } from "./api.js";
import { agentHash } from "./agent-route.js";
import { typeInto, InterruptAgent } from "./terminal.js";
import { OwnerNote } from "./owner-note.js";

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

const NOTE_MS = 5000;

// One row that always shows, and a panel behind "more" that starts closed on
// every visit and opens over the page: its button, Escape or a press outside
// closes it. What a control did is said in one place, in the panel's last
// row, or beside the first row while the panel is closed: report(text, ok).
// A success goes away by itself; anything else stays until the next action.
export function AgentControls({ r, refresh, terminal, toggleTerminal, terminalButton }) {
  const [more, setMore] = useState(false);
  const [note, setNote] = useState(null); // {text, ok}
  const report = (text, ok = false) => setNote(text ? { text, ok } : null);
  useEffect(() => {
    if (!note?.ok) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);
  const panel = useRef(null), moreButton = useRef(null);
  useLayoutEffect(() => {
    if (!more) return;
    const onKey = e => {
      // A dialog, the focused chat and the full terminal lie over the panel:
      // Escape is theirs first.
      if (e.key !== "Escape" || e.isComposing || document.querySelector("dialog[open], .thread.focused, .scope.full")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (panel.current.contains(document.activeElement)) moreButton.current.focus({ preventScroll: true });
      setMore(false);
    };
    const onPress = e => {
      if (!panel.current.contains(e.target) && !moreButton.current.contains(e.target) && !e.target.closest?.("dialog")) setMore(false);
    };
    addEventListener("keydown", onKey, true);
    addEventListener("pointerdown", onPress, true);
    return () => { removeEventListener("keydown", onKey, true); removeEventListener("pointerdown", onPress, true); };
  }, [more]);
  const paneExists = r.pane_alive || (r.offline_reason || "").includes("bare shell");
  const command = paneExists && String(r.tmux_pane).startsWith("%") ? `switch-client -t ${r.tmux_pane}` : null;
  const result = html`<span class=${`agent-note ${note && !note.ok ? "problem" : ""}`} role="status">${note?.text}</span>`;
  return html`<div class="agent-controls">
    <div class="agent-primary-controls">
      ${!r.pane_alive && html`<${ResumeAgentButton} r=${r} refresh=${refresh} report=${report} />`}
      ${!r.pane_alive && r.switched_from && html`<${ResumeAgentButton} r=${r} refresh=${refresh} report=${report} source=${r.switched_from} />`}
      ${command && html`<${CopyPaneCommand} command=${command} paneLabel=${r.pane_label} />`}
      <${CompactButton} r=${r} />
      <button type="button" ref=${terminalButton} class="mini agent-toggle" aria-expanded=${terminal}
        title=${`${terminal ? "Hide" : "Show"} the terminal (${shortcut("terminal")})`} aria-keyshortcuts=${ariaKeys("terminal")} onClick=${toggleTerminal}>terminal<span class="agent-caret" aria-hidden="true">▾</span></button>
      <button type="button" ref=${moreButton} class="mini agent-toggle agent-more" aria-expanded=${more} aria-controls="agent-more-controls"
        onClick=${() => setMore(!more)}>more<span class="agent-caret" aria-hidden="true">▾</span></button>
      ${!more && result}
      <div ref=${panel} id="agent-more-controls" class="agent-more-controls" hidden=${!more}>
        <div class="agent-control-group" role="group" aria-label="Agent lifecycle">
          <span class="agent-control-label" aria-hidden="true">Agent</span>
          <div class="agent-control-buttons">
            <${RestartAgentButton} r=${r} refresh=${refresh} report=${report} />
            <${SwitchHarnessButton} r=${r} refresh=${refresh} report=${report} />
          </div>
        </div>
        <${InterruptAgent} r=${r} report=${report} />
        ${!r.owner_note && html`<div class="agent-control-group">
          <span class="agent-control-label" aria-hidden="true">Note</span>
          <${OwnerNote} agent=${r} refresh=${refresh} />
        </div>`}
        <div class="agent-control-group agent-end" role="group" aria-label="End this agent">
          <span class="agent-control-label" aria-hidden="true">End</span>
          <div class="agent-control-buttons">
            <${EndAgentButtons} r=${r} refresh=${refresh} report=${report} />
            ${more && result}
          </div>
        </div>
      </div>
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

function EndAgentButtons({ r, refresh, report }) {
  const [busy, setBusy] = useState("");
  const stop = async () => {
    if (busy || !await confirmDialog(stopAgentPrompt(r))) return;
    setBusy("stopping…");
    report("");
    const result = await stopRequest(r.user_id);
    report(!result.ok ? result.error
      : result.body.already_stopped ? "Already stopped." : "Agent stopped. Messages and tasks are kept.", result.ok);
    setBusy("");
    refresh();
  };
  const stopping = busy === "stopping…";
  return html`${r.pane_alive && html`<button type="button" class="mini stop-agent" disabled=${!!busy}
      aria-label=${stopping ? null : "stop agent"} onClick=${stop}>${stopping ? busy : "stop"}</button>`}
    <button type="button" class="mini retire" disabled=${!!busy} aria-label="retire agent" onClick=${async () => {
      setBusy("retiring");
      try { await retireOne(r.user_id, refresh); } finally { setBusy(""); }
    }}>retire</button>`;
}

// Resuming starts a stopped agent's own session again, in a new window in the
// folder it last ran in, so it keeps its handle and conversation. `source` is
// the harness from before a switch that never came up: its session starts instead.
function ResumeAgentButton({ r, refresh, report, source }) {
  const [busy, setBusy] = useState(false);
  const resume = async () => {
    if (busy || source && !await confirmDialog(goBackPrompt(r))) return;
    setBusy(true);
    report("");
    const { ok, status, body, error } = await api(`/agents/${encodeURIComponent(r.user_id)}/resume`,
      source ? { json: { source: true, apply: true } } : { method: "POST" });
    if (!status) report("Resume not confirmed. Check the agent's status before retrying.");
    else if (ok && body) {
      const launched = body.launch === "ok";
      report(launched ? `Resuming in ${body.pane_label} (${body.cwd}).` : `Window ${body.pane_label} opened; the launch was not confirmed.`, launched);
    } else report(`Could not resume: ${error}`);
    setBusy(false);
    refresh();
  };
  return html`<button type="button" class="mini resume-agent" disabled=${busy} onClick=${resume}>
    ${busy ? "resuming…" : source ? `go back to ${source}` : "resume agent"}</button>`;
}
