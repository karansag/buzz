import { agentPreview } from "./agent-preview.js";
import { replySnippet, selectedReplyQuote } from "./replies.js";
import { contextChip } from "./context.js";
import { OwnerNote } from "./owner-note.js";
import { QuickSwitcher, noteOpened } from "./quick-switch.js";
import { useAgentHistory } from "./agent-history.js";
import { useConversationSearch, ConversationSearchBar } from "./conversation-search.js";
import { ChatMessage } from "./chat-message.js";
import { TaskTrash } from "./task-trash.js";
import { confirmDialog, showNotice } from "./dialogs.js";
import { TaskStatusActions } from "./task-status.js";
import { RestartAgentButton } from "./restart-agent.js";
import { SwitchHarnessButton } from "./switch-harness.js";
import { ModelLabel } from "./model-label.js";
import { SpawnControl } from "./spawn-control.js";
import { CHATS_ROUTE, ChatsView } from "./chats-view.js";
import { html, render } from "htm/preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";

import {
  POLL_MS, stopAgentPrompt,
  PEEK_MS, TASK_DRAG_TYPE,
  jsonInit, errorText, controlRequest, stopRequest, setAgentTeam, newClientId,
  IS_MAC, platformModifier, plural,
  STATE,
  agentStatus,
  Bee,
  ErrorMark,
  MachineBadge,
  rel,
  stamp,
  SUMMARY_SOURCE,
  pairKey,
  disp,
  focusHash,
  assignTask,
  agentShown,
  harnessStyle,
  HarnessFilter,
  retiredLabel,
} from "./shared.js";
import { deliveryOutcome, draftClientId, unansweredOutcome } from "./outcome.js";
import { machineColor, machineList, machineName } from "./machines.js";
import { COMPACT_LAYOUT, useMedia } from "./use-media.js";
import { CompactBees, HiveView } from "./hive.js";
import { TabView } from "./tabs.js";
import { UsageSummary } from "./usage-summary.js";
import { BOARD_ROUTE, BoardLink, BoardView, parseBoardRoute, TeamTaskButton } from "./board.js";
import { TAB_ROUTE, stepView, tabHash } from "./views.js";
import { HistoryView, HISTORY_ROUTE, historyHash } from "./history.js";
import { AttachmentList, AttachmentPicker, useAttachments } from "./attachments.js";
import { createBottomFollower } from "./scroll-follow.js";
import { attentionReporter } from "./native.js";
import { notificationReporter } from "./notifications.js";
import { parseAnsi, runStyle, trimAnsiEnd } from "./ansi.js";
import "../styles.css";
import { stepTeammate, teammates } from "./teammates.js";
import { Crown, queenSuffix, queenTeam, teamOption } from "./queen.js";
import { PinDialog, PinStrip, pinHref, pinsOf, setPinned } from "./pins.js";
import { agentHash, parseAgentRoute } from "./agent-route.js";
import { readJSON, readStored, writeJSON, writeStored } from "./storage.js";

/* ---------- agent controls ---------- */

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

function AgentControls({ r, hub, refresh }) {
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
    if (!res) await showNotice(`Could not compact ${r.user_id}: the hub did not answer.`);
    else if (!res.ok) await showNotice(`Could not compact ${r.user_id}: ${await failure(res)}`);
  };
  return html`<button type="button" class="mini" disabled=${busy}
    title=${`Type ${r.compact_command} into ${r.user_id}'s pane to compact its context`}
    onClick=${compact}>${busy ? "compacting…" : "compact"}</button>`;
}

// Stopping kills the agent's tmux pane. If its page is open, go to another
// running agent's page, or the overview if none are left.
async function stopAgent(r, state, focusUser, refresh) {
  if (!await confirmDialog(stopAgentPrompt(r))) return;
  const result = await stopRequest(r.user_id);
  if (!result.ok) await showNotice(result.error);
  else if (focusUser === r.user_id) {
    const next = state.recipients.find(x => x.pane_alive && x.user_id !== r.user_id);
    location.hash = next ? focusHash(next.user_id) : "#/";
  }
  refresh();
}

// Retiring forgets agents that are not running: their registration, team
// membership, and status lines. Messages and tasks stay. The hub refuses
// any that are running. Returns the hub's answer, or null if not confirmed.
async function retireOne(user, refresh) {
  if (!await confirmDialog(`Retire ${user}? This stops its pane if running, archives its history, reopens unfinished tasks, and frees the name for a new agent.`)) return;
  try {
    const response = await fetch(`/agents/${encodeURIComponent(user)}/retire`, { method: "POST" });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      await showNotice(`Could not retire ${user}: ${result.detail?.error || "request failed"}`);
      return;
    }
    location.hash = agentHash(result.archive_id);
    refresh();
    if (result.reopened_tasks.length) {
      await showNotice("Reopened and unassigned: " + result.reopened_tasks.map(t => `#${t.id} ${t.title}`).join(", "));
    }
  } catch {
    await showNotice("Retirement not confirmed. Check the agent's status before retrying.");
  }
}

async function retireAgents(ids, refresh) {
  const names = ids.length > 6 ? `${ids.slice(0, 6).join(", ")} and ${ids.length - 6} more` : ids.join(", ");
  if (!ids.length || !await confirmDialog(`Retire ${names}? ${ids.length > 1 ? "They leave" : "It leaves"} the dashboard and ${ids.length > 1 ? "their teams" : "its team"}. History is archived, unfinished tasks are reopened, and the names can be used again.`)) return null;
  try {
    const response = await fetch("/recipients/retire", jsonInit("POST", { user_ids: ids }));
    const body = await response.json().catch(() => null);
    if (!response.ok || !body?.ok) { await showNotice("Could not retire. Try again."); return null; }
    if (body.kept_live.length) await showNotice(`Still running, so not retired: ${body.kept_live.join(", ")}`);
    if (Object.keys(body.failures || {}).length) await showNotice(Object.entries(body.failures)
      .map(([user, error]) => `Could not retire ${user}: ${error}`).join("\n"));
    return body;
  } catch { await showNotice("Could not retire. Try again."); return null; }
  finally { refresh(); }
}

function RetireButton({ ids, refresh, label, onDone = () => {} }) {
  const [busy, setBusy] = useState(false);
  return html`<button type="button" class="mini retire" disabled=${busy || !ids.length} onClick=${async e => {
    e.preventDefault(); e.stopPropagation();
    setBusy(true);
    const body = await retireAgents(ids, refresh);
    setBusy(false);
    if (body?.retired.length) onDone(body);
  }}>${busy ? "retiring…" : label}</button>`;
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
      : html`<${ResumeAgentButton} r=${r} refresh=${refresh} />`}
    <button type="button" class="mini retire" disabled=${busy} onClick=${async () => {
      setBusy(true);
      try { await retireOne(r.user_id, refresh); } finally { setBusy(false); }
    }}>retire agent</button>
    ${message && html`<span role="status"> ${message}</span>`}
  </span>`;
}

// Resuming starts a stopped agent's own session again, in a new window in the
// folder it last ran in, so it keeps its handle and conversation.
function ResumeAgentButton({ r, refresh }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const resume = async () => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/agents/${encodeURIComponent(r.user_id)}/resume`, { method: "POST" });
      const body = await response.json().catch(() => null);
      if (response.ok && body?.ok === true) {
        setMessage(body.launch === "ok" ? `Resuming in ${body.pane_label} (${body.cwd}).` : `Window ${body.pane_label} opened; the launch was not confirmed.`);
      } else {
        setMessage(`Could not resume: ${errorText(body) || "the hub did not answer"}`);
      }
    } catch {
      setMessage("Resume not confirmed. Check the agent's status before retrying.");
    } finally {
      setBusy(false);
      refresh();
    }
  };
  return html`<button type="button" class="mini resume-agent" disabled=${busy} onClick=${resume}>
    ${busy ? "resuming…" : "resume agent"}</button>${message && html`<span role="status"> ${message}</span>`} `;
}

const AGENT_DRAG_TYPE = "application/x-agent-swarm-agent";

async function persistTeamOrder(teamIds, refresh) {
  try {
    const response = await fetch("/teams/reorder", jsonInit("POST", { order: teamIds }));
    if (!response.ok) await showNotice(`Could not save team order: ${await failure(response)}`);
    else await refresh();
  } catch {
    await showNotice("Could not save team order. Check the hub before moving more teams.");
  }
}

function agentDropProps(setOver, onDropUser) {
  return {
    onDragOver: (e) => {
      if (![...e.dataTransfer.types].includes(AGENT_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(true);
    },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => {
      e.preventDefault();
      setOver(false);
      const user = e.dataTransfer.getData(AGENT_DRAG_TYPE);
      if (user) onDropUser(user);
    },
  };
}

function NewTeam({ refresh }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    const res = await fetch("/teams", jsonInit("POST", { name: name.trim() })).catch(() => null);
    if (res?.ok) {
      setName("");
      refresh();
    } else {
      const body = res ? await res.json().catch(() => null) : null;
      setError(errorText(body) || (res ? `Could not create team (HTTP ${res.status}).` : "Team creation not confirmed. Check the team list before retrying."));
    }
    setBusy(false);
  };
  return html`<form class="newteam" onSubmit=${create}>
    <input type="text" placeholder="team name" value=${name} disabled=${busy}
      onInput=${e => { setName(e.target.value); setError(""); }} />
    <button class="act" type="submit" disabled=${busy}>${busy ? "creating…" : "new team"}</button>
    ${error && html`<p class="team-manage-error" role="alert">${error}</p>`}
  </form>`;
}

// Send one owner message and say what the hub's answer proves. Throws when
// the hub does not answer at all.
async function ownerSend(message) {
  const r = await fetch("/owner/send", jsonInit("POST", message));
  const body = await r.json().catch(() => null);
  return deliveryOutcome(r.ok, body);
}

// Retrying a failed owner send makes a new message. Unknown outcomes require
// confirmation because the agent may already have the first. Keep this new
// attempt's client id if its answer is lost, so another click cannot duplicate it.
function Resend({ m, refresh }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [note, setNote] = useState("");
  const clientId = useRef(null);
  const resend = async () => {
    if (busy || sent) return;
    if (m.status === "unknown" && !await confirmDialog(
      "The agent may already have it. Send it again as a new message?"
    )) return;
    if (!clientId.current) clientId.current = newClientId();
    setBusy(true);
    setNote("");
    try {
      const outcome = await ownerSend({ recipient: m.recipient, content: m.content, context: m.context, attachments: m.attachments || [], reply_to: m.reply_to ?? null, client_id: clientId.current });
      if (outcome.status === "delivered") setSent(true);
      else setNote(`${outcome.status}: ${outcome.reason}`);
    } catch (err) {
      setNote(`not confirmed: ${unansweredOutcome(err).reason}`);
    } finally {
      setBusy(false);
      refresh();
    }
  };
  return html`<button type="button" class="resend" disabled=${busy || sent} onClick=${resend}
    aria-label=${m.status === "failed" ? `Retry message ${m.id}` : null}
    title="Send again as a new message">${busy ? "sending…" : sent ? "sent" : m.status === "failed" ? "retry" : "send again"}</button>${note && html` <span class="ctx" role="status">${note}</span>`}`;
}

// The same machine key drives the hive and roster, including disconnected
// or removed machines whose agents still have history here.
function MachineBar({ state, machine, selectMachine }) {
  const machines = machineList(state.nodes, state.recipients);
  return html`<section class="machine-bar" aria-label="Machine selector">
    <div class="machine-heading"><span>Machines</span><small>Color identifies the machine</small></div>
    <div class="machine-choices">
      <button class=${`machine-choice all ${machine === null ? "active" : ""}`} aria-pressed=${machine === null}
        onClick=${() => selectMachine(null)}><strong>all machines</strong><span>${machines.length} machines · ${state.recipients.filter(r => r.pane_alive).length} live agents</span></button>
      ${machines.map(n => html`<button key=${n.name} class=${`machine-choice ${machine === n.name ? "active" : ""} ${n.connected ? "" : "disconnected"}`}
          style=${`--machine:${machineColor(n.name)}`} aria-pressed=${machine === n.name}
          onClick=${() => selectMachine(machine === n.name ? null : n.name)}>
        <strong><span class="machine-mark" aria-hidden="true"></span>${n.name}${n.local && html`<small>hub</small>`}</strong>
        <span>${n.connected ? "Connected" : n.missing ? "Not enrolled" : "Disconnected"} · ${n.live} live${n.total > n.live ? ` / ${n.total} registered` : " agents"}</span>
      </button>`)}
    </div>
    ${machine !== null && html`<div class="machine-filter-note">Highlighting bees and showing agents on <b>${machine}</b>. Task board shows all machines. <button onClick=${() => selectMachine(null)}>clear filter ×</button></div>`}
  </section>`;
}

/* ---------- overview mode ---------- */

function TaskCard({ t, agentIds, teams, blockers, refresh }) {
  const [dragging, setDragging] = useState(false);
  const [showNote, setShowNote] = useState(false);
  const [err, setErr] = useState("");
  const when = stamp(t.created_at);
  const ids = t.assignee && !agentIds.includes(t.assignee)
    ? agentIds.concat(t.assignee) : agentIds;
  const draggable = t.status !== "done";
  const blocked = blockers.length > 0 && t.status !== "done";
  const deps = t.depends_on || [];
  const dragStart = (e) => {
    if (!draggable) return;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(TASK_DRAG_TYPE, String(t.id));
    e.dataTransfer.setData("text/plain", String(t.id));
    setDragging(true);
  };
  const onAssign = async (e) => {
    const result = await assignTask(t.id, e.target.value);
    if (!result.ok) { setErr(result.error); return; }
    setErr("");
    refresh();
  };
  return html`<div class=${`tcard ${dragging ? "dragging" : ""} ${blocked ? "blocked" : ""}`} draggable=${draggable}
      onDragStart=${dragStart} onDragEnd=${() => setDragging(false)}
      title=${draggable ? "Drag onto a bee or team to assign" : "Reopen to assign by drag"}>
    <div class="t">${t.title}</div>
    <div class="meta">#${t.id} · <span title=${`created ${when.full}`}>created ${when.short}</span>${deps.length > 0 ? ` · after ${deps.map(d => `#${d}`).join(" ")}` : ""}${t.description ? ` · ${t.description}` : ""}${t.worktree ? ` · worktree ${t.worktree}` : ""}</div>
    ${blocked && html`<div class="meta blocked-tag" title="dependencies not yet done">blocked by ${blockers.map(d => `#${d}`).join(" ")}</div>`}
    <${AttachmentList} files=${t.attachments} />
    ${t.assignee && html`<div class="meta">${t.status === "open" ? "assigned to" : t.status === "done" ? "done by" : "picked up by"} <a class="agent-link" href=${focusHash(t.assignee)}
        title=${`Open ${t.assignee}`}>${t.assignee}</a><${Crown} teams=${teams} user=${t.assignee} /></div>`}
    ${t.note && html`<div class="tnote">
      <button type="button" class="tnote-toggle" onClick=${() => setShowNote(!showNote)}>${showNote ? "▾" : "▸"} how to verify</button>
      ${showNote && html`<div class="tnote-body">${t.note}</div>`}
    </div>`}
    ${err && html`<div class="meta tnote-err">${err}</div>`}
    <div class="foot">
      <${TaskTrash} task=${t} refresh=${refresh} />
      <select title="assignee" aria-label=${`Assign task #${t.id}`} disabled=${t.status === "done"}
        value=${t.team_id ? `t:${t.team_id}` : (t.assignee || "")}
        onChange=${onAssign}>
        <option value="">unassigned</option>
        ${teams.length > 0 && html`<optgroup label="teams">
          ${teams.map(x => html`<option key=${`t:${x.id}`} value=${`t:${x.id}`}>${teamOption(x)}</option>`)}
        </optgroup>`}
        ${ids.map(a => html`<option key=${a} value=${a}>${a}${queenSuffix(teams, a)}${agentIds.includes(a) ? "" : " (stopped)"}</option>`)}
      </select>
      <${TaskStatusActions} task=${t} refresh=${refresh} />
    </div>
  </div>`;
}

const DONE_ON_BOARD = 10;
// How often a quiet dashboard (every poll 304) still moves its clock on.
const CLOCK_REFRESH_MS = 30000;

// Alt+T: focus the page's create-task box. A page without one (chats,
// history, a tab) goes to the overview, whose board mounts the box and
// takes the pending request on its first render.
let taskFocusPending = false;
function focusTaskBox() {
  const input = document.querySelector("dialog.team-task-dialog[open] .task-title") || document.querySelector(".task-title");
  if (!input) return false;
  const fold = input.closest("details.task-compose-fold");
  if (fold) fold.open = true;
  input.focus({ preventScroll: true });
  input.scrollIntoView({ block: "center" });
  return true;
}
function requestTaskFocus() {
  if (focusTaskBox()) return;
  taskFocusPending = true;
  location.hash = "#/";
}

// `folded` shows a one-line "+ create a task" that opens the form; it starts
// open when an unsent draft is waiting.
function TaskComposer({ state, refresh, user = "", folded = false, team = null, onClose, onCreated }) {
  const dialog = useRef(null);
  const draftKey = `agent-swarm:task-draft:${team ? `team:${team.id}` : user || "board"}`;
  const [draft] = useState(() => readJSON(draftKey) || {});
  const [title, setTitle] = useState(draft.title || "");
  const [description, setDescription] = useState(draft.description || "");
  // On a queen's page a new task goes to the team, which the queen parcels out.
  const ownTeam = team || queenTeam(state.teams || [], user);
  const forWhom = ownTeam ? `team ${ownTeam.name}` : user;
  const [assignee, setAssignee] = useState(() => draft.assignee ?? (ownTeam ? `t:${ownTeam.id}` : user));
  const [files, setFiles] = useState(Array.isArray(draft.files) ? draft.files.filter(f => typeof f === "string") : []);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const attachments = useAttachments(files, setFiles, setStatus, draftKey);
  useEffect(() => {
    writeJSON(draftKey, title || description || files.length ? { title, description, assignee, files } : null);
  }, [draftKey, title, description, assignee, files]);
  useEffect(() => {
    if (taskFocusPending && focusTaskBox()) taskFocusPending = false;
  }, []);
  useLayoutEffect(() => { dialog.current?.showModal(); }, []);
  const agents = state.recipients.filter(r => r.pane_alive || r.user_id === user || r.user_id === assignee);
  const teams = state.teams || [];
  const targetExists = !assignee || (assignee.startsWith("t:")
    ? teams.some(t => `t:${t.id}` === assignee) : agents.some(r => r.user_id === assignee));
  const create = async e => {
    e.preventDefault();
    if (busy || attachments.uploading || !title.trim() || !targetExists) return;
    setBusy(true); setStatus("Creating task…");
    const body = { title: title.trim(), description: description.trim() || null, attachments: files };
    if (assignee.startsWith("t:")) body.team_id = Number(assignee.slice(2));
    else if (assignee) body.assignee = assignee;
    try {
      const response = await fetch("/tasks", jsonInit("POST", body));
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.task?.id) {
        setStatus(result?.detail?.error ? `Task not created: ${result.detail.error}. Draft kept.` : "Creation not confirmed. Check the board before retrying; draft kept.");
        return;
      }
      const confirmation = `Created task #${result.task.id}${result.task.assignee ? ` · assigned to ${result.task.assignee}` : result.task.team_id ? " · assigned to team" : " · unassigned"}.`;
      writeJSON(draftKey, null);
      setTitle(""); setDescription(""); setFiles([]);
      if (dialog.current) {
        onCreated(confirmation);
        dialog.current.close();
      } else {
        setStatus(confirmation);
      }
      await refresh();
    } catch {
      setStatus("Creation not confirmed. Check the board before retrying; draft kept.");
    } finally { setBusy(false); }
  };
  const form = html`<form class=${`task-composer ${attachments.dragging ? "dragging" : ""}`} onSubmit=${create} ...${busy ? {} : attachments.dropProps}>
    ${!folded && !team && html`<div class="task-compose-heading">${user ? `Create a task for ${forWhom}` : "New task"}</div>`}
    <input class="task-title" aria-label="Task title" placeholder="What needs doing?" value=${title} autofocus=${!!team} disabled=${busy} onInput=${e => setTitle(e.target.value)} onPaste=${attachments.onPaste} required />
    <textarea aria-label="Task details" placeholder="Details (optional) · Enter to create · Shift + Enter for a new line" rows=${team ? 3 : 2} value=${description} disabled=${busy} onInput=${e => setDescription(e.target.value)} onPaste=${attachments.onPaste}
      onKeyDown=${e => { if (e.key === "Enter" && !e.shiftKey && !(e.metaKey || e.ctrlKey) && !e.isComposing) create(e); }} />
    <${AttachmentPicker} files=${files} controls=${attachments} disabled=${busy} />
    <div class="task-compose-actions"><label>Assign to <select aria-label="Task assignee" value=${assignee} disabled=${busy} onChange=${e => setAssignee(e.target.value)}>
      <option value="">Unassigned</option>
      ${!targetExists && html`<option value=${assignee} disabled>${assignee} (unavailable)</option>`}
      ${teams.length > 0 && html`<optgroup label="Teams">${teams.map(t => html`<option value=${`t:${t.id}`}>${teamOption(t)}</option>`)}</optgroup>`}
      <optgroup label="Agents">${agents.map(r => html`<option value=${r.user_id}>${r.user_id}${queenSuffix(teams, r.user_id)} · ${machineName(r.node)}${r.pane_alive ? "" : " (offline)"}</option>`)}</optgroup>
    </select></label><button class="act" disabled=${busy || attachments.uploading > 0 || !title.trim() || !targetExists}>${busy ? "creating…" : "create task"}</button></div>
    ${!targetExists && html`<p class="task-compose-status">Assignee unavailable. Pick another.</p>`}
    ${status && html`<p class="task-compose-status" role="status">${status}</p>`}
  </form>`;
  if (team) return html`<dialog class="page-dialog team-task-dialog" ref=${dialog} aria-labelledby="team-task-title"
      onClose=${onClose} onCancel=${e => { if (busy || attachments.uploading) e.preventDefault(); }}
      onKeyDown=${e => { if (e.key === "Escape") e.stopPropagation(); }}>
    <header class="team-task-heading">
      <h2 id="team-task-title">New task for ${team.name}</h2>
      <button type="button" class="mini" disabled=${busy || !!attachments.uploading}
        onClick=${() => dialog.current.close()}>close</button>
    </header>
    ${form}
  </dialog>`;
  if (!folded) return form;
  return html`<details class="task-compose-fold" open=${!!(draft.title || draft.description || draft.files?.length)}>
    <summary>+ create a task${user ? ` for ${forWhom}` : ""}</summary>
    ${form}
  </details>`;
}

function Kanban({ state, refresh }) {
  const agentIds = state.recipients.filter(r => r.pane_alive).map(r => r.user_id);
  const teams = state.teams || [];
  const byId = new Map(state.tasks.map(t => [t.id, t]));
  // The state carries only recent done tasks; the counts cover all of them.
  const count = (status) => state.task_counts?.[status] ?? state.tasks.filter(t => t.status === status).length;
  const total = ["open", "picked_up", "done"].reduce((n, status) => n + count(status), 0);
  const cols = [
    ["open", "open"],
    ["picked_up", "picked up"],
    ["done", "done"],
  ];
  return html`<div>
    <h2>tasks ${total > 0 && html`<span class="count">· ${total}</span>`}</h2>
    <${TaskComposer} key="board" state=${state} refresh=${refresh} />
    <div class="board">
      ${cols.map(([status, label]) => {
        const all = state.tasks.filter(t => t.status === status);
        // Done keeps growing forever; the board shows only the latest few and
        // the history view holds the rest.
        const items = status === "done"
          ? [...all].sort((a, b) => b.updated_at - a.updated_at).slice(0, DONE_ON_BOARD)
          : all;
        return html`<div key=${status} class=${`col ${status}`}>
          <div class="colhead">${label}<span class="n">${count(status)}</span></div>
          <div class="cards">
            ${items.length === 0
              ? html`<div class="colempty">none</div>`
              : items.map(t => html`<${TaskCard} key=${t.id} t=${t}
                  agentIds=${agentIds} teams=${teams}
                  blockers=${(t.depends_on || []).filter(d => (byId.get(d) || {}).status !== "done")}
                  refresh=${refresh} />`)}
          </div>
          ${status === "done" && all.length > 0 && html`<a class="col-more" href=${historyHash({ status: "done" })}
            title="Search every task in the history view">${count(status) > items.length ? `all ${count(status)} done tasks →` : "search done tasks →"}</a>`}
        </div>`;
      })}
    </div>
  </div>`;
}

// Agents panel: a switcher between the team view, which holds every agent
// control, and the original tile grid. It sits at the
// top of the phone overview and is the desktop sidebar; each place keeps its
// own choice per browser, and both start on the team view.
const AGENTS_VIEW_KEY = "agent-swarm:mobile-agents-view";
const SIDEBAR_VIEW_KEY = "agent-swarm:sidebar-agents-view";
const AGENTS_VIEWS = [["teams", "teams"], ["tiles", "tiles"]];
const COLLAPSED_TEAMS_KEY = "agent-swarm:collapsed-teams";

// Edit one team's settings without expanding its member list.
function TeamManage({ team, members, focusQueen, refresh, onDone }) {
  const [name, setName] = useState(team.name);
  const [queen, setQueen] = useState(team.queen || "");
  const [objective, setObjective] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef(null);
  useLayoutEffect(() => { dialog.current.showModal(); }, []);
  const close = () => dialog.current?.close();
  const remove = async () => {
    if (busy || !await confirmDialog(`Remove team ${team.name}? Its agents keep running.`, { confirmLabel: "remove team" })) return;
    setBusy(true);
    const res = await fetch(`/teams/${team.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      setError(`Could not remove ${team.name}.`);
      setBusy(false);
      return;
    }
    close();
    refresh();
  };
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) { setError("Team name cannot be empty."); return; }
    const body = {};
    if (trimmed !== team.name) body.name = trimmed;
    if (queen !== (team.queen || "")) {
      body.queen = queen || null;
      if (queen) body.objective = objective.trim() || null;
    }
    if (!Object.keys(body).length) { close(); return; }
    setError("");
    setBusy(true);
    const res = await fetch(`/teams/${team.id}`, jsonInit("PATCH", body)).catch(() => null);
    if (!res?.ok) {
      setError(res ? await failure(res) : "Could not save team: the hub did not answer.");
      setBusy(false);
      return;
    }
    setBusy(false);
    close();
    refresh();
  };
  const offlineQueen = team.queen && !members.some(r => r.user_id === team.queen);
  return html`<dialog ref=${dialog} class="page-dialog team-edit-dialog" aria-label=${`Edit team ${team.name}`}
      onClose=${onDone} onCancel=${e => { if (busy) e.preventDefault(); }} onKeyDown=${e => { if (e.key === "Escape") e.stopPropagation(); }}>
    <h2>Edit team ${team.name}</h2>
    <form class="team-manage" onSubmit=${save}>
    <label>Team name <input autofocus=${!focusQueen} type="text" aria-label="Team name" value=${name} disabled=${busy}
      onInput=${e => { setName(e.target.value); setError(""); }} /></label>
    <label>Queen <select autofocus=${focusQueen} aria-label=${`Queen of ${team.name}`} value=${queen} disabled=${busy} onChange=${e => setQueen(e.target.value)}>
      <option value="">no queen</option>
      ${members.map(r => html`<option key=${r.user_id} value=${r.user_id}>${r.user_id}${r.pane_alive ? "" : " (offline)"}</option>`)}
      ${offlineQueen && html`<option value=${team.queen}>${team.queen} (offline)</option>`}
    </select></label>
    ${queen && queen !== team.queen && html`<input type="text" aria-label="Objective for the queen" placeholder="objective (optional)"
      value=${objective} disabled=${busy} onInput=${e => setObjective(e.target.value)} />`}
    ${error && html`<p class="team-manage-error" role="alert">${error}</p>`}
    <div class="page-dialog-actions">
      <button type="button" class="mini" disabled=${busy} onClick=${close}>cancel</button>
      <button class="act" disabled=${busy}>${busy ? "saving…" : "save"}</button>
    </div>
    </form>
    <div class="team-edit-remove"><button type="button" class="mini danger" disabled=${busy}
      aria-label=${`Remove team ${team.name}`} onClick=${remove}>remove team</button></div>
  </dialog>`;
}

// What a teammate chip shows, in the team boxes and the agent page's strip.
function TeamMate({ r, team, unread, supervisor = false }) {
  const st = STATE[agentStatus(r)] || STATE.unknown;
  return html`<${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} size="small" working=${st.cls === "working"} />
    <span class="team-mate-name">${r.user_id}</span>
    <${ErrorMark} error=${r.activity?.error} />
    <${Crown} teams=${team} user=${r.user_id} />
    ${supervisor && html`<span class="crown supervisor" title="swarm supervisor">✪</span>`}
    <span class=${`status ${st.cls}`}></span>
    ${unread && html`<span class="team-mate-unread" title="new reply">●</span>`}`;
}

// Every agent control lives here. Running agents sit in outlined,
// collapsible team boxes, queen first; agents with no team come last. Each
// agent is one small chip that opens its page (which has "stop agent", the
// way to stop one on a touch screen). Chips drag between groups to change
// team, or onto the stop zone that shows during a drag. The header names the
// team's queen, each team's edit button opens its settings. Offline agents can be retired.
// New teams and spawning sit at the bottom.
function TeamBees({ state, refresh, machine, harness = null, unreadFor, focusUser = null, onCreateTask }) {
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const [managing, setManaging] = useState(null);
  const [teamDrag, setTeamDragState] = useState(null);
  // The drag also lives in a ref: pointer events that arrive before the next
  // render must see the drag that started, or a quick drag is lost.
  const teamDragRef = useRef(null);
  const setTeamDrag = (drag) => { teamDragRef.current = drag; setTeamDragState(drag); };
  const [reorderBusy, setReorderBusy] = useState(false);
  const teamRowsRef = useRef(new Map());
  const [collapsed, setCollapsed] = useState(() => new Set(readJSON(COLLAPSED_TEAMS_KEY, [])));
  const toggle = (key, open) => setCollapsed(prev => {
    const next = new Set(prev);
    if (open) next.delete(key); else next.add(key);
    writeJSON(COLLAPSED_TEAMS_KEY, [...next]);
    return next;
  });
  const live = state.recipients.filter(r => r.pane_alive && agentShown(r, machine, harness));
  const offline = state.recipients.filter(r => !r.pane_alive && !r.reserved && agentShown(r, machine, harness));
  const teams = state.teams || [];
  const groups = teams.map(t => ({
    key: `t:${t.id}`, name: t.name, queen: t.queen,
    members: live.filter(r => r.team_id === t.id)
      .sort((a, b) => (b.user_id === t.queen) - (a.user_id === t.queen) || a.user_id.localeCompare(b.user_id)),
    gone: offline.filter(r => r.team_id === t.id).map(r => r.user_id).sort(),
    teamId: t.id,
  }));
  const loners = live.filter(r => !teams.some(t => t.id === r.team_id)).sort((a, b) => a.user_id.localeCompare(b.user_id));
  const lonersGone = offline.filter(r => !teams.some(t => t.id === r.team_id)).map(r => r.user_id).sort();
  let teamIndex = 0;
  groups.forEach(g => { g.teamIndex = g.teamId === null ? null : teamIndex++; });
  groups.push({ key: "none", name: "no team", queen: null, members: loners, gone: lonersGone, teamId: null, teamIndex: null });
  // While an agent is being dragged, move empty teams below no team so the
  // drop targets do not reflow out from under the pointer. Team order is
  // otherwise stable: the server-persisted order is the display order.
  const orderedGroups = dragging
    ? [...groups].sort((a, b) => Number(!a.members.length) - Number(!b.members.length))
    : teamDrag
      ? groups
      : groups.filter(g => g.teamId !== null || g.members.length || g.gone.length);
  const editingTeam = teams.find(t => t.id === managing?.id);
  const teamGroups = groups.filter(g => g.teamId !== null);
  // Where the dragged team lands among the others: how many of the other
  // teams sit above the pointer. The dragged team itself does not count.
  const insertionIndex = (clientY, draggedId) => {
    let at = 0;
    for (const group of teamGroups) {
      if (group.teamId === draggedId) continue;
      const el = teamRowsRef.current.get(group.teamId);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientY >= rect.top + rect.height / 2) at += 1;
    }
    return at;
  };
  const resetTeamDrag = () => setTeamDrag(null);
  const moveRelative = async (teamId, delta) => {
    if (reorderBusy) return;
    const current = teams.map(t => t.id);
    const from = current.indexOf(teamId);
    const to = Math.max(0, Math.min(current.length - 1, from + delta));
    if (from === to) return;
    const next = [...current];
    [next[from], next[to]] = [next[to], next[from]];
    setReorderBusy(true);
    await persistTeamOrder(next, refresh);
    setReorderBusy(false);
  };
  const moveTeamDrag = (e) => {
    const drag = teamDragRef.current;
    if (!drag) return;
    e.preventDefault();
    setTeamDrag({ ...drag, target: insertionIndex(e.clientY, drag.id) });
  };
  const startTeamDrag = (e, group) => {
    if (reorderBusy || (e.button !== undefined && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setTeamDrag({ id: group.teamId, target: group.teamIndex });
  };
  const finishTeamDrag = async () => {
    const drag = teamDragRef.current;
    if (!drag) return;
    const current = teams.map(t => t.id);
    const filtered = current.filter(id => id !== drag.id);
    const at = Math.max(0, Math.min(filtered.length, drag.target));
    const next = [...filtered.slice(0, at), drag.id, ...filtered.slice(at)];
    setTeamDrag(null);
    if (next.join(",") === current.join(",")) return;
    setReorderBusy(true);
    await persistTeamOrder(next, refresh);
    setReorderBusy(false);
  };
  const stopOver = over === "stop";
  const stopDrop = agentDropProps(
    on => setOver(cur => on ? "stop" : cur === "stop" ? null : cur),
    user => {
      setDragging(null);
      const r = live.find(x => x.user_id === user);
      if (r) stopAgent(r, state, focusUser, refresh);
    });
  return html`<div class="team-bees">
    ${!live.length && html`<p class="compact-hive-empty">No live ${harness ? `${harnessStyle(harness).label} ` : ""}agents${machine ? ` on ${machine}` : ""}.</p>`}
    ${orderedGroups.map(g => {
    const busy = g.members.filter(r => agentStatus(r) === "working").length;
    const attention = g.members.filter(r => agentStatus(r) === "needs_attention").length;
    const drop = agentDropProps(
      on => setOver(cur => on ? g.key : cur === g.key ? null : cur),
      user => {
        setDragging(null);
        const from = live.find(r => r.user_id === user);
        if (from && (teams.some(t => t.id === from.team_id) ? from.team_id : null) !== g.teamId)
          setAgentTeam(user, g.teamId).then(refresh);
      });
    const edit = (e, focusQueen) => {
      e.preventDefault();
      e.stopPropagation();
      setManaging({ id: g.teamId, focusQueen });
    };
    const team = g.teamId === null ? null : teams.find(t => t.id === g.teamId);
    const empty = !g.members.length && !g.gone.length;
    // The drop line: above the team the dragged one would go before, or
    // below the last team when it would go to the end.
    const others = teamDrag ? teamGroups.filter(t => t.teamId !== teamDrag.id) : [];
    const reorderClass = !teamDrag || g.teamId === null ? ""
      : others[teamDrag.target]?.teamId === g.teamId ? "reorder-before"
        : teamDrag.target >= others.length && others.at(-1)?.teamId === g.teamId ? "reorder-after" : "";
    const teamRowRef = g.teamId === null ? undefined : (el) => {
      if (el) teamRowsRef.current.set(g.teamId, el);
      else teamRowsRef.current.delete(g.teamId);
    };
    return html`<details key=${g.key} ref=${teamRowRef} data-team-id=${g.teamId} class=${`team-bees-group ${g.key === "none" ? "loose" : ""} ${empty && !dragging ? "empty" : ""} ${over === g.key ? "over" : ""} ${reorderClass} ${teamDrag?.id === g.teamId ? "dragging" : ""}`}
        open=${!collapsed.has(g.key)} onToggle=${e => toggle(g.key, e.currentTarget.open)} ...${drop}>
      <summary>${team && html`<button type="button" class="team-bees-drag" aria-label=${`Reorder team ${g.name}`} title="Drag or use arrow keys to reorder" disabled=${reorderBusy}
          onClick=${e => { e.preventDefault(); e.stopPropagation(); }}
          onPointerDown=${e => startTeamDrag(e, g)} onPointerMove=${moveTeamDrag} onPointerUp=${finishTeamDrag} onPointerCancel=${resetTeamDrag}
          onKeyDown=${e => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault(); e.stopPropagation(); moveRelative(g.teamId, e.key === "ArrowUp" ? -1 : 1);
            } else if (e.key === "Escape") { e.preventDefault(); resetTeamDrag(); }
          }}><span aria-hidden="true">⠿</span></button>`}<span class="team-bees-title"><span class="team-bees-name">${g.name}</span>
        ${team && html`<button type="button" class=${`team-bees-queen ${team.queen ? "" : "none"}`}
          aria-label=${`Choose queen for ${team.name}${team.queen ? `, currently ${team.queen}` : ""}`}
          title=${`Choose queen for ${team.name}`} aria-haspopup="dialog" onClick=${e => edit(e, true)}>
          ${team.queen ? `♛ ${team.queen}` : "no queen"}</button>`}</span>
        <span class="team-bees-counts" title=${`${g.members.length} agents${busy ? `, ${busy} working` : ""}${attention ? `, ${attention} need you` : ""}`}>${g.members.length}${attention ? html` · <span class="attn">${attention}!</span>` : ""}</span>
        ${team && html`<span class="team-bees-actions">
          <${BoardLink} team=${team} iconOnly />
          <${TeamTaskButton} team=${team} onCreateTask=${onCreateTask} />
          <button type="button" aria-haspopup="dialog" aria-label=${`Manage team ${g.name}`} title=${`Edit team ${g.name}`}
            onClick=${e => edit(e, false)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
              <path d="m4 16-.8 4.8L8 20 20 8l-4-4zM14 6l4 4" /></svg>
          </button></span>`}</summary>
      <div class="team-bees-chips">${empty && dragging && html`<span class="team-bees-empty">drop here</span>`}${g.members.map(r => {
        const st = STATE[agentStatus(r)] || STATE.unknown;
        return html`<a key=${r.user_id} class=${`team-mate ${focusUser === r.user_id ? "here" : ""}`}
          aria-current=${focusUser === r.user_id ? "page" : null} href=${agentHash(r.user_id)}
          style=${`--machine:${machineColor(r.node)}`} title=${[r.user_id, machineName(r.node), st.word, agentPreview(r)].filter(Boolean).join(" · ")}
          draggable="true" onDragStart=${e => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData(AGENT_DRAG_TYPE, r.user_id);
            e.dataTransfer.setData("text/plain", r.user_id);
            setDragging(r.user_id);
          }} onDragEnd=${() => { setDragging(null); setOver(null); }}>
          <${TeamMate} r=${r} team=${team} unread=${unreadFor(r.user_id)} supervisor=${state.supervisor?.user_id === r.user_id} />
        </a>`;
      })}</div>
      ${g.gone.length > 0 && html`<div class="team-bees-offline"><span title=${g.gone.join(", ")}>${g.gone.length} offline: ${g.gone.map((id, i) => html`${i ? ", " : ""}${id}<${Crown} teams=${team} user=${id} />`)}</span>
        <${RetireButton} ids=${g.gone} refresh=${refresh} label=${g.gone.length > 1 ? `retire all ${g.gone.length}` : "retire"} /></div>`}
    </details>`;
  })}
    ${editingTeam && html`<${TeamManage} team=${editingTeam}
      focusQueen=${managing.focusQueen} members=${state.recipients.filter(r => r.team_id === editingTeam.id)} refresh=${refresh} onDone=${() => setManaging(null)} />`}
    ${dragging && html`<div class=${`team-bees-stop ${stopOver ? "over" : ""}`} ...${stopDrop}>drop here to stop ${dragging}</div>`}
    <${NewTeam} refresh=${refresh} />
    <${SpawnControl} refresh=${refresh} nodes=${state.nodes || []} />
  </div>`;
}

// `onClose` (the desktop sidebar) adds a heading with "hide →" above every view.
function AgentsPanel({ state, refresh, machine, harness, setHarness, unreadFor, storageKey = AGENTS_VIEW_KEY, focusUser = null, onClose = null, onCreateTask }) {
  const [view, setView] = useState(() => (readStored(storageKey) === "tiles" ? "tiles" : "teams"));
  const pick = (v) => {
    setView(v);
    writeStored(storageKey, v);
  };
  const live = state.recipients.filter(r => r.pane_alive && agentShown(r, machine, harness)).length;
  // The desktop sidebar has room in its heading row; elsewhere the filter
  // ends the view row.
  const filter = html`<${HarnessFilter} recipients=${state.recipients} harness=${harness} setHarness=${setHarness} />`;
  return html`<div class="agents-panel">
    ${onClose && html`<div class="roster-heading"><h2>agents ${live > 0 && html`<span class="count">· ${live}</span>`}</h2>
      ${filter}
      <button type="button" class="mini" aria-label="Hide agents" onClick=${onClose}>hide →</button></div>`}
    <div class="agents-view-switch" role="group" aria-label="Agents view">
      <span>view</span>
      ${AGENTS_VIEWS.map(([v, label]) => html`<button key=${v} type="button" aria-pressed=${view === v} onClick=${() => pick(v)}>${label}</button>`)}
      ${!onClose && filter}
    </div>
    ${view === "tiles"
      ? html`<${CompactBees} state=${state} machine=${machine} harness=${harness} />`
      : html`<${TeamBees} state=${state} refresh=${refresh} machine=${machine} harness=${harness} unreadFor=${unreadFor} focusUser=${focusUser} onCreateTask=${onCreateTask} />`}
  </div>`;
}

function Overview({ state, refresh, machine, harness, setHarness, unreadFor, onCreateTask }) {
  return html`<div>
    <h2>activity</h2>
    <${HiveView} state=${state} refresh=${refresh} machine=${machine} harness=${harness} setHarness=${setHarness}
      compactBody=${html`<${AgentsPanel} state=${state} refresh=${refresh} machine=${machine} harness=${harness} setHarness=${setHarness} unreadFor=${unreadFor} onCreateTask=${onCreateTask} />`} />
    <${Kanban} state=${state} refresh=${refresh} />
  </div>`;
}

/* ---------- agent focus mode ---------- */

// The pane's text with its terminal colors, as text nodes: nothing from the
// pane is parsed as HTML.
function terminalRuns(text) {
  const runs = parseAnsi(trimAnsiEnd(text));
  if (!runs.some(r => r.text.trim())) return "(pane is blank)";
  return runs.map(r => {
    const css = runStyle(r.style);
    return css ? html`<span style=${css}>${r.text}</span>` : r.text;
  });
}

function Scope({ user }) {
  const [open, setOpen] = useState(false);
  const scopeRef = useRef(null);
  const shortcut = IS_MAC ? "⌘⇧Y" : "Ctrl+Shift+Y";
  useLayoutEffect(() => {
    const onKey = e => {
      if (!platformModifier(e) || !e.shiftKey || e.altKey || e.code !== "KeyY" || e.isComposing
          || e.defaultPrevented || document.querySelector("dialog[open], .thread.focused")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      const scope = scopeRef.current;
      const next = !scope.open;
      if (!next && scope.contains(document.activeElement)) scope.querySelector("summary")?.focus();
      scope.open = next;
      setOpen(next);
      if (next) scope.scrollIntoView({ block: "nearest" });
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, []);
  const [data, setData] = useState(null);
  const preRef = useRef(null);
  const pinned = useRef(true);
  useEffect(() => {
    let live = true;
    setData(null);
    if (!open) return;
    pinned.current = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/peek/${encodeURIComponent(user)}`);
        const d = await r.json();
        if (live) setData(d);
      } catch { /* next tick */ }
    };
    load();
    const t = setInterval(load, PEEK_MS);
    return () => { live = false; clearInterval(t); };
  }, [user, open]);
  useEffect(() => {
    const pre = preRef.current;
    if (pre && pinned.current) pre.scrollTop = pre.scrollHeight;
  }, [data]);
  const onScroll = (e) => {
    const el = e.target;
    pinned.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
  };
  return html`<details class="scope" ref=${scopeRef} onToggle=${e => setOpen(e.currentTarget.open)}>
    <summary class="bar" title=${`Toggle terminal (${shortcut})`}>
      <span class="t">terminal</span><kbd>${shortcut}</kbd>
      <span>${data ? data.pane_label : ""}</span>
      <span style="margin-left:auto">${open ? "live capture · 2s" : "show terminal"}</span>
    </summary>
    ${data && data.error
      ? html`<div class="err">could not capture pane: ${data.error}</div>`
      : html`<pre ref=${preRef} onScroll=${onScroll}>${data
          ? terminalRuns(data.text)
          : "capturing pane…"}</pre>`}
    <${TerminalInput} user=${user} />
  </details>`;
}

// tmux key names the server accepts (tmux.TERMINAL_KEYS), for menus a
// command opens, such as Codex's /model picker.
const TERMINAL_KEYS = [["Escape", "esc"], ["Up", "↑"], ["Down", "↓"], ["Enter", "⏎"], ["Tab", "tab"]];

const terminalUrl = (user) => `/agents/${encodeURIComponent(user)}/terminal`;
// Resolves to null when the hub cannot be reached, so callers never stay busy.
const typeInto = (user, body) => fetch(terminalUrl(user), jsonInit("POST", body)).catch(() => null);

// Send control keys without a submit/Enter. Two quick Ctrl+C presses can
// exit Claude Code, so hold that button for two seconds after each send.
function InterruptAgent({ r }) {
  const [busy, setBusy] = useState(false);
  const [cooling, setCooling] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false);
  const cooldown = useRef({ until: 0, timer: null });
  useEffect(() => () => clearTimeout(cooldown.current.timer), []);
  const press = async (key, label) => {
    if (!r.pane_alive || flight.current || (key === "C-c" && Date.now() < cooldown.current.until)) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    if (key === "C-c") setCooling(true);
    const result = await controlRequest(terminalUrl(r.user_id), jsonInit("POST", { key }));
    setMessage(result.ok ? `${label} sent.`
      : result.error === null ? `${label} not confirmed. Check the terminal before trying again.`
        : `Could not send ${label}: ${result.error}`);
    if (key === "C-c") {
      cooldown.current.until = Date.now() + 2000;
      clearTimeout(cooldown.current.timer);
      cooldown.current.timer = setTimeout(() => setCooling(false), 2000);
    }
    flight.current = false;
    setBusy(false);
  };
  return html`<span class="agent-interrupt" role="group" aria-label=${`Interrupt ${r.user_id}`}>
    <span class="agent-control-label" aria-hidden="true">Keys</span>
    <button type="button" class="mini" disabled=${busy || !r.pane_alive || cooling}
      aria-label=${`Send Ctrl+C to ${r.user_id}`} title=${cooling ? "Wait two seconds between Ctrl+C presses" : "Send Ctrl+C to interrupt current work"}
      onClick=${() => press("C-c", "Ctrl+C")}>Ctrl+C</button>
    <button type="button" class="mini" disabled=${busy || !r.pane_alive}
      aria-label=${`Send Ctrl+B to ${r.user_id}`} title="Send Ctrl+B to the agent"
      onClick=${() => press("C-b", "Ctrl+B")}>Ctrl+B</button>
    ${message && html`<span role="status">${message}</span>`}
  </span>`;
}

async function failure(res) {
  const body = await res.json().catch(() => ({}));
  return body.detail?.error || `error ${res.status}`;
}

// Types straight into the agent's pane, as if at its keyboard: `/fast`,
// `/model sonnet`. Unlike the conversation thread, nothing is wrapped as a
// message and no reply is expected.
function TerminalInput({ user }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const send = async (body) => {
    setBusy(true);
    setStatus("");
    const res = await typeInto(user, body);
    setBusy(false);
    if (!res) { setStatus("The hub did not answer. Please try again."); return false; }
    if (!res.ok) { setStatus(await failure(res)); return false; }
    return true;
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    if (await send({ text })) setText("");
  };
  return html`<form class="composer terminal-input" onSubmit=${submit}>
    <div class="compose-row">
      <span class="mark">$</span>
      <input type="text" value=${text} disabled=${busy} aria-label=${`Type into ${user}'s terminal`}
        placeholder="type into the terminal, e.g. /fast or /model sonnet"
        onInput=${e => setText(e.target.value)} />
      <button type="submit" class="mini" disabled=${busy || !text.trim()}>enter</button>
    </div>
    <div class="compose-meta">
      <span>keys</span>
      ${TERMINAL_KEYS.map(([key, label]) => html`<button key=${key} type="button" class="mini"
        disabled=${busy} title=${`Press ${key} in ${user}'s pane`} onClick=${() => send({ key })}>${label}</button>`)}
      ${status && html`<span class="err">${status}</span>`}
    </div>
  </form>`;
}

// Messages the owner has sent that the server has not confirmed yet. Composers
// announce them here so the thread can show them the moment send is pressed.
const pendingSends = new EventTarget();
let pendingSeq = 0;

// Waits before re-sending a message whose answer was lost. The server knows
// the message by its client id, so a re-send never delivers it twice.
const RESEND_DELAYS_MS = [1000, 3000, 6000];

function MessageComposer({ recipient, refresh, autoFocus = false, focused = false, replyTo = null, clearReply = () => {} }) {
  const narrow = useMedia(COMPACT_LAYOUT);
  const compact = focused && narrow;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [text, setText] = useState("");
  const [context, setContext] = useState("");
  const [images, setImages] = useState([]);
  const [status, setStatus] = useState(null);
  const [sending, setSending] = useState(false);
  // The unconfirmed send this draft came back from: {clientId, text, context, images}.
  const [retryOf, setRetryOf] = useState(null);
  const reply = replyTo || retryOf?.replyTo;
  const cancelReply = () => { clearReply(); setRetryOf(null); };
  const composerRef = useRef(null);
  const draftKey = `agent-swarm:draft:${recipient}:thread`;
  const attachments = useAttachments(images, setImages,
    message => setStatus({ tone: "error", message }), draftKey);
  const { uploading, dragging } = attachments;
  useEffect(() => {
    const draft = readJSON(draftKey);
    setText(draft?.text || "");
    setContext(draft?.context || "");
    setImages(Array.isArray(draft?.images) ? draft.images : []);
    setRetryOf(draft?.retryOf || null);
    setStatus(null);
  }, [draftKey]);
  // On an agent's page the reply box takes focus, so typing starts the reply
  // without clicking it first. Not on touch screens, where focus opens the
  // keyboard, and not away from a field the owner is already typing in.
  useEffect(() => {
    const el = composerRef.current;
    const busy = document.activeElement?.closest?.("input, textarea, select, [contenteditable]");
    if (autoFocus && el && (!busy || busy === el) && !matchMedia("(pointer: coarse)").matches) {
      el.focus({ preventScroll: true });
    }
  }, [autoFocus, recipient]);
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text, compact]);
  useEffect(() => {
    if (replyTo) composerRef.current?.focus({ preventScroll: true });
  }, [replyTo]);
  useEffect(() => {
    let timer;
    const onOutcome = (e) => {
      if (e.detail.draftKey !== draftKey) return;
      const { status: next, draft } = e.detail;
      if (draft) {
        setText(t => t || draft.text);
        setContext(c => c || draft.context);
        setImages(imgs => (imgs.length ? imgs : draft.images));
        setRetryOf(draft.retryOf || null);
      }
      setStatus(next);
      clearTimeout(timer);
      if (next.tone === "sent") timer = setTimeout(() => setStatus(s => (s === next ? null : s)), 2500);
    };
    pendingSends.addEventListener("outcome", onOutcome);
    return () => { clearTimeout(timer); pendingSends.removeEventListener("outcome", onOutcome); };
  }, [draftKey]);
  // Keep the draft (text, tag, and uploaded images) across reloads. Saved in
  // a layout effect, which runs with the render, so a key press that leaves
  // the page right after typing (Alt+] to a teammate) cannot outrun it.
  const loadedKey = useRef(null);
  useLayoutEffect(() => {
    if (loadedKey.current !== draftKey) { loadedKey.current = draftKey; return; }
    writeJSON(draftKey, text || context || images.length ? { text, context, images, retryOf } : null);
  }, [draftKey, text, context, images, retryOf]);
  const canSend = !sending && uploading === 0 && (text.trim() || images.length > 0);
  const send = async (e) => {
    e.preventDefault();
    if (!canSend) return;
    const content = [reply?.quote && `> ${reply.quote}`, text.trim()].filter(Boolean).join("\n\n");
    const replyId = reply?.id || null;
    clearReply();
    // Clear the composer and show the message in the thread right away; the
    // server confirms delivery afterwards, and a failure restores the draft.
    const payload = { text, context, images, reply_to: replyId, replyTo: reply };
    const clientId = draftClientId(payload, retryOf, newClientId);
    const draft = { text, context, images, retryOf: { ...payload, clientId } };
    const pending = {
      id: `pending-${++pendingSeq}`, pending: true, delivered: true, status: "delivered",
      sender: "owner", recipient, content, reply_to: replyId, reply_preview: reply ? {sender:reply.sender,content:replySnippet(reply)} : null, context: context.trim() || null,
      attachments: images, ts: Date.now() / 1000,
    };
    setSending(true);
    setOptionsOpen(false);
    setStatus({ tone: "pending", message: "sending…" });
    setText("");
    setContext("");
    setImages([]);
    setRetryOf(null);
    // Forget the saved draft now, not in the save effect: the first message
    // to an agent turns this lone composer into a thread with a new one,
    // which mounts before this one's effect runs and would load the old
    // draft back. A failed or unconfirmed send writes it back (keepDraft).
    writeStored(draftKey, null);
    pendingSends.dispatchEvent(new CustomEvent("add", { detail: pending }));
    // The outcome is addressed by draft key, not to this component: sending
    // the first message turns the empty panel into a thread with its own
    // composer, and that one has to show the result and get the draft back.
    const report = (tone, message, restoredDraft) => pendingSends.dispatchEvent(
      new CustomEvent("outcome", { detail: { draftKey, status: { tone, message }, draft: restoredDraft } }));
    const keepDraft = () => writeJSON(draftKey, draft);
    const attempt = () => ownerSend({ recipient, content, context: pending.context, attachments: images, client_id: clientId, reply_to: replyId })
      .catch(unansweredOutcome);
    // On a flaky connection the answer, not the message, is often what got
    // lost. Asking again with the same client id finds out which.
    let outcome = await attempt();
    for (const delay of RESEND_DELAYS_MS) {
      if (outcome.status !== "uncertain") break;
      report("warning", `not confirmed (${outcome.reason}); checking again…`);
      await new Promise(resolve => setTimeout(resolve, delay));
      outcome = await attempt();
    }
    if (outcome.status === "delivered") {
      report("sent", "delivered");
    } else if (outcome.status === "unknown") {
      // The paste may have landed. No draft comes back: resending is a
      // deliberate act on the marked message, not a reflex.
      report("warning", `outcome unknown: ${outcome.reason}. The agent may have it; see the marked message.`);
    } else if (outcome.status === "uncertain") {
      keepDraft();
      report("warning", `not confirmed: ${outcome.reason}. Draft kept. Sending it again unchanged will not duplicate it`, draft);
    } else {
      keepDraft();
      report("error", `delivery failed: ${outcome.reason}. Draft kept`, draft);
    }
    // Swap the placeholder for the server's copy in one step, no flicker.
    await refresh();
    pendingSends.dispatchEvent(new CustomEvent("settle", { detail: pending.id }));
    setSending(false);
  };
  const clearDraft = () => {
    setText("");
    setContext("");
    setImages([]);
    setStatus(null);
    composerRef.current?.focus();
  };
  const submit = html`<button class="act" type="submit" disabled=${!canSend}>
    ${sending ? "sending…" : uploading ? "uploading…" : "send"}
  </button>`;
  const feedback = status && html`<span class=${`compose-status ${status.tone}`} role="status">${status.message}</span>`;
  const optionsId = `compose-options-${encodeURIComponent(recipient)}`;
  return html`<form class=${`composer ${compact ? "compact-composer" : ""} ${optionsOpen ? "options-open" : ""} ${dragging ? "dragging" : ""}`} onSubmit=${send} ...${sending ? {} : attachments.dropProps}>
    ${reply && html`<div class="compose-reply">
      <span>Replying to <b>${reply.sender}</b>: ${reply.quote ? `“${reply.quote}”` : replySnippet(reply)}</span>
      <button type="button" class="mini" aria-label="Cancel reply" onClick=${cancelReply}>×</button>
    </div>`}
    <div class="compose-row">
      ${compact ? html`<button type="button" class="compose-options-toggle" aria-label="Message options"
        aria-expanded=${optionsOpen} aria-controls=${optionsId}
        onClick=${() => setOptionsOpen(v => !v)}>${optionsOpen ? "×" : "+"}</button>`
        : html`<span class="mark">❯</span>`}
      <textarea ref=${composerRef} value=${text} rows=${compact ? 1 : 2}
        onInput=${e => setText(e.target.value)}
        onPaste=${sending ? undefined : attachments.onPaste}
        onKeyDown=${e => {
          if (e.key === "Enter" && !e.shiftKey && !(e.metaKey || e.ctrlKey) && !e.isComposing) send(e);
          else if (e.key === "Escape" && (replyTo || retryOf?.replyTo)) { e.stopPropagation(); cancelReply(); }
        }}
        placeholder=${compact ? "Message…" : `Message ${recipient}…`} aria-label=${`Message ${recipient} as owner`} />
      ${compact && submit}
    </div>
    <${AttachmentPicker} files=${images} controls=${attachments} disabled=${sending} />
    <div id=${optionsId} class="compose-meta" hidden=${compact && !optionsOpen}>
      <input class="context" type="text" value=${context} onInput=${e => setContext(e.target.value)}
        placeholder="context tag (optional)" aria-label="Optional context tag" />
      <span class="count">${plural(text.length, "character")}${images.length > 0 ? ` · ${plural(images.length, "file")}` : ""}</span>
      ${!compact && html`<span class="hint">Enter to send · Shift + Enter for a new line</span>`}
      <div class="actions">
        ${!compact && feedback}
        ${(text || context || images.length > 0) && html`<button type="button" class="mini" onClick=${clearDraft}>clear</button>`}
        ${!compact && submit}
      </div>
    </div>
    ${compact && feedback}
  </form>`;
}

// Text size in focus mode, in px; A− / A+ step it and the choice is kept.
const FOCUS_FONT = { min: 12, max: 26, start: 16, step: 2 };
const FOCUS_FONT_KEY = "agent-swarm:focus-font";
// Focus mode per agent page, {agent: true|false}: the owner's chat with an
// agent opens the way it was left.
const THREAD_FOCUS_KEY = "agent-swarm:thread-focus";
const savedFocus = (agent) => readJSON(THREAD_FOCUS_KEY, {})[agent];
const saveFocus = (agent, on) => writeJSON(THREAD_FOCUS_KEY, { ...readJSON(THREAD_FOCUS_KEY, {}), [agent]: on });
// How long a scroll anchor is held across the reflows that follow a layout
// change in focus mode (a phone's viewport sizing, a font swapping in).
const FOCUS_HOLD_MS = 500;

// Chat convention: the sender whose side you are on sits on the right. In a
// thread with the owner that is the owner. Between two agents it is the
// agent whose page this is; off any agent's page, the second of the pair.
function sentByViewer(sender, a, b, page) {
  if (a === "owner" || b === "owner") return sender === "owner";
  if (page === a || page === b) return sender === page;
  return sender !== a;
}

// How far above the newest message the reader must be before the jump
// button shows: a little drift is not "scrolled up".
const JUMP_SHOW_PX = 160;
// Scrolled this close to the top of a chat, older history loads by itself.
const OLDER_PX = 300;

// How a hole in the loaded history is described, both inside a thread and
// above the conversations.
const gapLabel = ({ count, after, before }) =>
  `${plural(count, "message")} between #${after} and #${before} ${count === 1 ? "is" : "are"} not loaded`;

function Thread({ a, b, msgs, freshIds, now, refresh, page = null, agents = null, search = null, jumpTo = null, gaps = [], loadGap = null, older = null, pins = [], readOnly = false, returnState = null, caughtUp = true }) {
  useLayoutEffect(() => { if (search?.open) setExpanded(true); }, [search?.open]);
  const boxRef = useRef(null);
  const follower = useRef(null);
  if (!follower.current) follower.current = createBottomFollower();
  const resizeRef = useRef(null);
  const previousHistory = useRef(null);
  const [historyHeight, setHistoryHeight] = useState(null);
  const recipient = readOnly ? null : a === "owner" ? b : b === "owner" ? a : null;
  // Scrolled up from the newest message: the id that was newest then, so the
  // jump button can count what arrived since. Null while at the bottom.
  const [awayFrom, setAwayFrom] = useState(null);
  // Replying to one message, the agent's or the owner's own: a ↩ button on
  // each message, or right-click
  // (Shift + right-click keeps the browser's own menu).
  const [replyTo, setReplyTo] = useState(null);
  const [menu, setMenu] = useState(null);
  const [openPin, setOpenPin] = useState(null);
  const canReply = (m) => !!recipient && !m.pending && typeof m.id === "number";
  const openMenu = (e, m) => {
    if (e.shiftKey || !canReply(m)) return;
    e.preventDefault();
    const quote = selectedReplyQuote(e.currentTarget.querySelector(".bubble > .md"), window.getSelection());
    setMenu({ m, quote, x: Math.min(e.clientX, innerWidth - 160), y: Math.min(e.clientY, innerHeight - 124) });
  };
  // A layout effect, so the listeners go as soon as the menu closes: a late
  // cleanup would swallow the Escape that cancels the reply.
  useLayoutEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("click", close);
    addEventListener("scroll", close, true);
    addEventListener("keydown", onKey, true);
    return () => {
      removeEventListener("click", close);
      removeEventListener("scroll", close, true);
      removeEventListener("keydown", onKey, true);
    };
  }, [menu]);
  // In a thread between two agents, the one whose page this is not: a link
  // in the header goes to that agent's page to message them.
  const other = recipient || a === b ? null : page === a ? b : page === b ? a : null;
  const lastPeerMessage = a !== "owner" && b !== "owner" ? msgs.at(-1) : null;
  const lastActive = lastPeerMessage && stamp(lastPeerMessage.ts, now);
  // Only a registered agent has a page; the hub (supervisor nudges) has none.
  const peer = other && agents?.has(other) ? other : null;
  const [expanded, setExpanded] = useState(() => returnState?.expanded ?? !!recipient);
  // Focus mode: the thread fills the window for reading. The owner's thread
  // also answers to Cmd/Ctrl+Shift+L, including from the reply box; Esc leaves.
  // It opens the way the owner last left this agent's chat; an agent with
  // nothing saved follows the page switched from, so a teammate switch made
  // in focus mode lands in focus mode.
  const [focused, setFocused] = useState(() => !!recipient && (savedFocus(recipient) ?? !!switchCarry?.focus));
  const threadRef = useRef(null);
  const focusShortcut = IS_MAC ? "⌘⇧L" : "Ctrl+Shift+L";
  const [focusFont, setFocusFont] = useState(() => Number(readStored(FOCUS_FONT_KEY)) || FOCUS_FONT.start);
  // Focus mode reflows every bubble: it sets its own type size and padding,
  // and A-/A+ change that size. The scroll is therefore anchored on how much
  // conversation is left below the reader rather than on an absolute scrollTop,
  // which would land somewhere else once the text gets taller. Measured before
  // the layout changes and restored in the effect below.
  const scrollAnchor = useRef(null);
  // Some reflows land after the toggle: a phone's viewport sizing, a font
  // swapping in. Hold the anchor through them for a moment, then let normal
  // following take over again, so a later resize or a new message does not
  // pull a reader who has since moved.
  const holdUntil = useRef(0);
  const rememberScroll = () => {
    const el = boxRef.current;
    if (!el || !expanded) return;
    scrollAnchor.current = {
      distance: Math.max(0, el.scrollHeight - el.scrollTop - el.clientHeight),
      pinned: follower.current.pinned(),
    };
    holdUntil.current = performance.now() + FOCUS_HOLD_MS;
  };
  const releaseScroll = () => { holdUntil.current = 0; };
  const stepFont = (by) => {
    rememberScroll();
    setFocusFont(size => {
      const next = Math.max(FOCUS_FONT.min, Math.min(FOCUS_FONT.max, size + by));
      writeStored(FOCUS_FONT_KEY, String(next));
      return next;
    });
  };
  const savedScroll = useRef(0);
  const returning = useRef(returnState?.scroll);
  const checkNewOnReturn = useRef(returnState?.scroll ?? null);
  const bodyId = `thread-${encodeURIComponent(pairKey(a, b))}`;
  useLayoutEffect(() => {
    if (expanded && boxRef.current) boxRef.current.scrollTop = savedScroll.current;
  }, [expanded]);
  // Follow synchronously after rendering, before a queued browser scroll
  // event can mistake the new bottom distance for the reader scrolling up.
  // Stay pinned to the newest message whenever the history box or any bubble
  // changes size (drag-resize, window resize, late font/layout), not only
  // when a message arrives.
  const lastId = msgs.length ? msgs[msgs.length - 1].id : null;
  // A hole in the loaded history, marked where both of its edges are in this
  // thread: otherwise the list would jump a few hundred messages in silence.
  // When an edge belongs to another thread the page-level notice covers it.
  const gapAt = new Map();
  if (expanded) {
    for (const gap of gaps) {
      if (msgs.some(m => m.id === gap.after) && msgs.some(m => m.id === gap.before)) gapAt.set(gap.before, gap);
    }
  }
  const pinned = new Set(expanded ? pins.map(m => m.id) : []);
  // Put the reader back at the anchored place: the newest message when they
  // were following it, otherwise the same distance from the bottom.
  const applyAnchor = () => {
    const el = boxRef.current;
    const anchor = scrollAnchor.current;
    if (!el || !anchor) return;
    if (anchor.pinned) {
      follower.current.pin();
      el.scrollTop = el.scrollHeight;
    } else {
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTop = Math.max(0, Math.min(max, max - anchor.distance));
    }
    previousHistory.current = { first: msgs[0]?.id, height: el.scrollHeight, top: el.scrollTop };
    noteAway(el);
  };
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || !expanded) return;
    const saved = returning.current;
    returning.current = null;
    if (saved && !jumpTo && saved.lastId === lastId && !saved.pinned) {
      follower.current.unpin();
      el.scrollTop = el.scrollHeight - el.clientHeight - saved.distance;
    }
    if (caughtUp && checkNewOnReturn.current) {
      if (!jumpTo && lastId !== checkNewOnReturn.current.lastId) follower.current.pin();
      checkNewOnReturn.current = null;
    }
    const previous = previousHistory.current;
    if (previous && previous.first !== msgs[0]?.id && msgs.some(m => m.id === previous.first)) {
      el.scrollTop = previous.top + el.scrollHeight - previous.height;
    }
    const stick = () => {
      if (performance.now() < holdUntil.current) applyAnchor();
      follower.current.follow(el);
      previousHistory.current = { first: msgs[0]?.id, height: el.scrollHeight, top: el.scrollTop };
      noteAway(el);
      saveReturnScroll(el);
    };
    const ro = new ResizeObserver(stick);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    stick();
    for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) el.addEventListener(type, releaseScroll, { passive: true });
    return () => {
      ro.disconnect();
      for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) el.removeEventListener(type, releaseScroll);
    };
  }, [msgs.length, lastId, historyHeight, expanded, caughtUp]);
  // Open at one message: a link like #/agent/<handle>?m=<id>, from the chats
  // search or another search UI. Scroll it to the middle and flash it with the
  // same highlight a reply quote uses, once per request, after the follow
  // effect above has had its turn so it cannot drag the view back to the end.
  // The message takes the focus so a keyboard reader lands on it, unless the
  // reader is typing: an in-page search stepping through matches keeps its
  // cursor in the search box.
  const jumpedTo = useRef(null);
  useLayoutEffect(() => {
    if (!jumpTo || jumpedTo.current === jumpTo) return;
    if (!expanded) { setExpanded(true); return; }
    const el = boxRef.current;
    const target = el?.querySelector(`[data-message-id="${jumpTo}"]`);
    if (!target) return;
    const typing = document.activeElement?.isContentEditable
      || ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);
    follower.current.unpin();
    previousHistory.current = null;
    target.scrollIntoView({ block: "center", behavior: "instant" });
    if (!typing) target.focus({ preventScroll: true });
    target.classList.remove("reply-highlight");
    void target.offsetWidth;
    target.classList.add("reply-highlight");
    jumpedTo.current = jumpTo;
  }, [jumpTo, expanded, msgs.length]);
  // Focus mode in or out, keeping the reader's place. Esc calls this too.
  const setFocus = (next) => {
    rememberScroll();
    setExpanded(true);
    setFocused(next);
    if (recipient) saveFocus(recipient, next);
  };
  const toggleFocus = () => setFocus(!focused);
  useEffect(() => {
    document.documentElement.classList.toggle("thread-focus-open", focused);
    return () => document.documentElement.classList.remove("thread-focus-open");
  }, [focused]);
  // Mobile keyboards shrink/pan the visual viewport without necessarily
  // resizing the layout viewport. Keep the bottom composer above the keyboard.
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!focused || !viewport) return;
    const el = threadRef.current;
    const fitViewport = () => {
      el.style.setProperty("--chat-top", `${viewport.offsetTop}px`);
      el.style.setProperty("--chat-height", `${viewport.height}px`);
    };
    fitViewport();
    viewport.addEventListener("resize", fitViewport);
    viewport.addEventListener("scroll", fitViewport);
    return () => {
      viewport.removeEventListener("resize", fitViewport);
      viewport.removeEventListener("scroll", fitViewport);
    };
  }, [focused]);
  // Put the reader back where they were, after every layout effect that moves
  // the box (the phone's visual-viewport sizing above included) has run.
  useLayoutEffect(() => {
    if (!scrollAnchor.current || !expanded) return;
    applyAnchor();
  }, [focused, focusFont]);
  useLayoutEffect(() => {
    const onKey = (e) => {
      if (e.isComposing || document.querySelector(".quick-switch[open], dialog.page-dialog[open]")) return;
      if (e.key === "Escape" && search?.open) return;
      if (e.key === "Escape" && focused) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setFocus(false);
        return;
      }
      if (page && (recipient || focused) && (!document.querySelector(".thread.focused") || focused)
          && e.code === "KeyL" && e.shiftKey && platformModifier(e) && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) toggleFocus();
      }
    };
    // Consume Escape before page-level shortcuts, regardless of listener order.
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [focused, recipient, search?.open]);
  const noteAway = (el) => {
    const away = el.scrollHeight - el.scrollTop - el.clientHeight > JUMP_SHOW_PX;
    const newest = msgs.findLast(m => typeof m.id === "number")?.id ?? 0;
    setAwayFrom(prev => (away ? prev ?? newest : null));
  };
  const jumpToBottom = () => {
    const el = boxRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const newSinceAway = awayFrom === null ? 0
    : msgs.filter(m => typeof m.id === "number" && m.id > awayFrom && m.sender !== "owner").length;
  // Scrolling up to near the top loads older history, page after page while
  // the reader stays there: a page may hold no messages of this thread.
  const nearTop = useRef(false);
  const wantOlder = (el) => {
    nearTop.current = el.scrollTop < OLDER_PX;
    if (nearTop.current && older?.more && !older.busy) older.load();
  };
  useEffect(() => {
    if (nearTop.current && boxRef.current && expanded) wantOlder(boxRef.current);
  }, [older?.busy, older?.more]);
  const saveReturnScroll = el => {
    if (returnState) returnState.scroll = {
      lastId, pinned: follower.current.pinned(),
      distance: el.scrollHeight - el.clientHeight - el.scrollTop,
    };
  };
  useLayoutEffect(() => {
    if (returnState) returnState.expanded = expanded;
  }, [expanded, returnState]);
  const onScroll = (e) => {
    if (!expanded) return;
    wantOlder(e.currentTarget);
    noteAway(e.currentTarget);
    savedScroll.current = e.currentTarget.scrollTop;
    if (previousHistory.current) previousHistory.current.top = e.currentTarget.scrollTop;
    follower.current.onScroll(e.currentTarget);
    saveReturnScroll(e.currentTarget);
  };
  const resizeBounds = () => ({ min: 120, max: Math.max(120, Math.floor(innerHeight * .85)) });
  const resizeTo = (height) => {
    const { min, max } = resizeBounds();
    setHistoryHeight(Math.max(min, Math.min(max, Math.round(height))));
  };
  const resizeStart = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { y: e.clientY, height: boxRef.current.getBoundingClientRect().height };
  };
  const resizeMove = (e) => {
    if (!resizeRef.current) return;
    resizeTo(resizeRef.current.height + e.clientY - resizeRef.current.y);
  };
  const resizeEnd = (e) => {
    if (!resizeRef.current) return;
    resizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const resizeKey = (e) => {
    const current = historyHeight ?? boxRef.current.getBoundingClientRect().height;
    const { min, max } = resizeBounds();
    const next = e.key === "ArrowUp" ? current - 40
      : e.key === "ArrowDown" ? current + 40
        : e.key === "Home" ? min
          : e.key === "End" ? max : null;
    if (next === null) return;
    e.preventDefault();
    resizeTo(next);
  };
  return html`<div ref=${threadRef} class=${`thread ${focused ? "focused" : ""}`} role=${focused ? "dialog" : null}
      style=${focused ? { "--focus-font": `${focusFont}px` } : null}
      aria-label=${focused ? `Conversation ${a} and ${b}` : null}>
    <div class="thread-head">
      <button type="button" class="bar thread-toggle" aria-expanded=${expanded} aria-controls=${bodyId}
          disabled=${focused} onClick=${() => setExpanded(v => !v)}>
        <span class="thread-chevron" aria-hidden="true">${expanded ? "▾" : "▸"}</span>
        <span class="thread-participants">${disp(a)} <span class="swap">⇄</span> ${disp(b)}</span>
        <span class="n">${plural(msgs.length, "msg")}${lastActive && html`${" · "}<time datetime=${new Date(lastPeerMessage.ts * 1000).toISOString()}
            title=${`Last active ${lastActive.full}`}>${lastActive.short}</time>`}</span>
      </button>
      ${search && html`<button type="button" class="thread-focus" aria-label="Search conversation" title="Search conversation (Cmd/Ctrl+F)" onClick=${search.show}>⌕</button>`}
      ${focused && html`
        <button type="button" class="thread-focus" title="Smaller text" aria-label="Smaller text"
          disabled=${focusFont <= FOCUS_FONT.min} onClick=${() => stepFont(-FOCUS_FONT.step)}>A−</button>
        <button type="button" class="thread-focus" title="Larger text" aria-label="Larger text"
          disabled=${focusFont >= FOCUS_FONT.max} onClick=${() => stepFont(FOCUS_FONT.step)}>A+</button>`}
      ${peer && !focused && html`<a class="thread-focus thread-goto" href=${agentHash(peer)}
        title=${`Open ${peer}'s page`}>open ${peer} →</a>`}
      <button type="button" class="thread-focus thread-focus-toggle" aria-pressed=${focused} onClick=${toggleFocus}
        aria-label=${focused ? "Close focused conversation" : "Focus conversation"}
        title=${focused ? `Back to the page (Esc or ${focusShortcut})` : `Fill the window${recipient ? ` (${focusShortcut})` : ""}`}>
        <span aria-hidden="true">${focused ? "✕" : "⤢"}</span><span class="focus-label">${focused ? " close" : " focus"}</span>${recipient && html` <span class="focus-key-hint">${focusShortcut}</span>`}</button>
    </div>
    <div id=${bodyId} class="thread-body" hidden=${!expanded}>
    ${search && html`<${ConversationSearchBar} search=${search} />`}
    <${PinStrip} pins=${pins} open=${setOpenPin} />
    ${expanded && html`<div class="msgs" ref=${boxRef} onScroll=${onScroll}
      style=${historyHeight === null ? null : { height: `${historyHeight}px` }}>
      ${older?.more && html`<button type="button" key="older" class="mini older-history" disabled=${older.busy} onClick=${older.load}>
        ${older.busy ? "loading older messages…" : "scroll up or click for older messages"}</button>`}
      ${msgs.map(m => html`${gapAt.has(m.id) && html`<div key=${`gap-${m.id}`} class="msg-gap" role="note">
        <span>${gapLabel(gapAt.get(m.id))}</span>
        ${loadGap && html`<button type="button" class="mini" onClick=${() => loadGap(gapAt.get(m.id))}>load them</button>`}</div>`}
        <${ChatMessage} key=${m.id} historyId=${m.id} m=${m} now=${now} messages=${msgs}
            right=${sentByViewer(m.sender, a, b, page)} pinned=${pinned.has(m.id)} fresh=${freshIds.has(m.id)}
            words=${search?.words} onContextMenu=${e => openMenu(e, m)}>
          ${m.sender === "owner" && ["failed", "unknown"].includes(m.status) && html` <${Resend} m=${m} refresh=${refresh} />`}
          ${canReply(m) && html` <button type="button" class="msg-reply"
            title="Reply to this message" aria-label=${`Reply to message ${m.id}`} onClick=${() => setReplyTo(m)}>↩<span class="msg-reply-label"> reply</span></button>`}
        </${ChatMessage}>`)}
      ${recipient && html`<div class="jump-dock">${awayFrom !== null && html`<button type="button" class="jump-bottom" onClick=${jumpToBottom}
        title="Scroll to the newest message">↓ jump to bottom${newSinceAway > 0 ? html` <span class="jump-new">· ${newSinceAway} new</span>` : ""}</button>`}</div>`}
    </div>`}
    ${menu && html`<div class="msg-menu" role="menu" style=${{ left: `${menu.x}px`, top: `${menu.y}px` }}
        onClick=${e => e.stopPropagation()}>
      <button type="button" role="menuitem" autofocus onClick=${() => { setReplyTo({ ...menu.m, quote: menu.quote }); setMenu(null); }}>↩ reply</button>
      <button type="button" role="menuitem" onClick=${() => { navigator.clipboard?.writeText(menu.m.content || ""); setMenu(null); }}>copy text</button>
      <button type="button" role="menuitem" onClick=${() => { setPinned(menu.m.id, !pinned.has(menu.m.id), refresh); setMenu(null); }}>
        ${pinned.has(menu.m.id) ? "unpin" : "📌 pin"}</button>
    </div>`}
    ${openPin && html`<${PinDialog} m=${pins.find(p => p.id === openPin.id) || openPin} now=${now} refresh=${refresh}
      messages=${msgs} right=${sentByViewer(openPin.sender, a, b, page)}
      close=${() => setOpenPin(null)} inChat=${m => { location.hash = pinHref(m); }} />`}
    <button type="button" class="history-resizer" role="separator" aria-orientation="horizontal"
      aria-label="Resize conversation history"
      aria-valuemin="120" aria-valuemax=${resizeBounds().max}
      aria-valuenow=${historyHeight ?? Math.round(boxRef.current?.getBoundingClientRect().height || 0)} title="Drag to resize conversation history"
      onPointerDown=${resizeStart} onPointerMove=${resizeMove}
      onPointerUp=${resizeEnd} onPointerCancel=${resizeEnd} onKeyDown=${resizeKey}>
      <span>drag to resize history</span>
    </button>
    ${recipient && html`<${MessageComposer} recipient=${recipient} refresh=${refresh} autoFocus=${!!page} focused=${focused}
      replyTo=${replyTo} clearReply=${() => setReplyTo(null)} />`}
    </div>
  </div>`;
}

// What the agent is doing now, then what it did before, newest first.
function Doing({ summaries, now }) {
  if (summaries.length === 0) {
    return html`<div class="doing-box empty-doing">No status yet. Agents post one with
      <code>buzz status "working on …"</code>; Claude Code and Codex pane titles
      show up here too.</div>`;
  }
  const cur = summaries.find(s => s.source !== "owner");
  const past = summaries.filter(s => s !== cur).slice(0, 19);
  const line = (s) => html`<span class="src" title=${SUMMARY_SOURCE[s.source] || s.source}>${s.source === "owner" ? "📌" : s.source === "agent" ? "✎" : "▭"}</span>`;
  return html`<div class="doing-box">
    ${cur && html`<div class="now">${line(cur)} ${cur.text} <span class="age">· ${rel(cur.ts, now)}</span></div>`}
    ${past.length > 0 && html`<details class="status-history"><summary>${past.length} earlier ${past.length === 1 ? "update" : "updates"}</summary><ol class="past">
      ${past.map(s => html`<li>${line(s)} ${s.source === "owner" ? (s.text ? `you noted: ${s.text}` : "you cleared your note") : s.text} <span class="age">· ${rel(s.ts, now)}</span></li>`)}
    </ol></details>`}
  </div>`;
}

function AgentTaskRow({ t, taskIds, agentIds, teams, refresh }) {
  const [error, setError] = useState("");
  const assign = async e => {
    const result = await assignTask(t.id, e.target.value);
    if (!result.ok) { setError(result.error); return; }
    setError("");
    refresh();
  };
  return html`<div class=${`trow ${t.status}`}>
    <span class="tid">#${t.id}</span>
    <span class="t">${t.title}<${AttachmentList} files=${t.attachments} />
      ${t.note && html`<details class="task-row-note"><summary>How to verify</summary><div>${t.note}</div></details>`}
    </span>
    <span class=${`pill ${t.status}`}>${t.status.replace("_", " ")}</span>
    <select title="assignee" aria-label=${`Assign task #${t.id}`} value=${t.team_id ? `t:${t.team_id}` : t.assignee || ""}
      disabled=${t.status === "done"} onChange=${assign}>
      <option value="">unassigned</option>
      ${teams?.length > 0 && html`<optgroup label="teams">
        ${teams.map(team => html`<option key=${team.id} value=${`t:${team.id}`}>${teamOption(team)}</option>`)}
      </optgroup>`}
      ${taskIds.map(a => html`<option key=${a} value=${a}>${a}${queenSuffix(teams, a)}${agentIds.includes(a) ? "" : " (stopped)"}</option>`)}
    </select>
    <${TaskStatusActions} task=${t} refresh=${refresh} />
    ${error && html`<span class="task-action-error" role="alert">${error}</span>`}
  </div>`;
}

// What a teammate switch carries to the next agent's page: whether the reply
// box had the cursor and whether the conversation was in focus mode.
let switchCarry = null;

// Alt+[ / Alt+] step through the agent's team, from anywhere on the page,
// including the reply box. Matched by physical key: on a Mac, Option+[ is a
// typed character. Vimium only binds keys outside text fields, and Chrome
// leaves Alt+brackets free (Alt+digits switch tabs on Linux).
function useTeammateKeys(members) {
  // One listener for the app's lifetime, so it never detaches: the agent page
  // remounts on every switch, and a listener owned by it was gone for a few
  // frames while the next page mounted, long enough for a second quick Alt+]
  // to vanish (task #542, about one run in seven under load).
  // The agent to step from is read from the URL, not the rendered page: a
  // second Alt+] pressed before the last switch has rendered must step from
  // where the URL already is, or it lands on the wrong teammate.
  const current = useRef(null);
  current.current = members;
  useEffect(() => {
    const onKey = (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || document.querySelector(".quick-switch[open]")) return;
      const members = current.current;
      const here = parseAgentRoute(location.hash)?.user ?? null;
      const by = e.code === "BracketRight" ? 1 : e.code === "BracketLeft" ? -1 : 0;
      const known = members && members.some(m => m.user_id === here);
      const next = by && known && stepTeammate(members, here, by);
      if (!next) return;
      e.preventDefault();
      switchCarry = {
        composer: !!document.activeElement?.closest?.(".thread .composer"),
        focus: !!document.querySelector(".thread.focused"),
      };
      location.hash = agentHash(next);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
}

function TeamStrip({ crew, user, unreadFor }) {
  return html`<nav class="team-strip" aria-label=${`Team ${crew.team.name}`}>
    <span class="team-strip-name">${crew.team.name}</span>
    <${BoardLink} team=${crew.team} />
    ${crew.members.map(m => {
      const st = STATE[agentStatus(m)] || STATE.unknown;
      const here = m.user_id === user;
      return html`<a key=${m.user_id} href=${agentHash(m.user_id)}
        class=${`team-mate ${here ? "here" : ""}`} aria-current=${here ? "page" : null}
        title=${`${m.user_id} · ${st.word}`}>
        <${TeamMate} r=${m} team=${crew.team} unread=${unreadFor(m.user_id)} />
      </a>`;
    })}
    ${crew.members.length > 1 && html`<span class="team-strip-hint">Alt+[ / Alt+]</span>`}
  </nav>`;
}

function FocusView({ user, messageId = null, state, refresh, freshIds, unreadFor, returnState }) {
  const history = useAgentHistory(user, returnState);
  const conversationSearch = useConversationSearch(user, returnState);
  const [showAgentChats, setShowAgentChats] = useState(false);
  const messages = [...new Map([...history.messages, ...state.messages]
    .filter(m => m.sender === user || m.recipient === user).map(m => [m.id, m])).values()]
    .sort((a, b) => a.ts - b.ts || a.id - b.id);
  // A link can ask for one message (#/agent/<handle>?m=<id>): the chats search
  // and other search UIs use it. If it is not in the loaded history yet, load
  // the page around it; `history.lookup` says whether it was found, absent
  // from this conversation, or failed, so this never retries in a loop.
  const jumpId = messageId && messages.some(m => m.id === messageId) ? messageId : null;
  const look = history.lookup;
  useEffect(() => {
    if (!messageId || jumpId || !history.loaded) return;
    if (look.id === messageId && look.status !== "failed") return;
    history.loadAround(messageId);
    // history.loadAround is a fresh closure each render; the lookup guard above
    // is what stops a second request, so it is not a dependency.
  }, [messageId, jumpId, history.loaded, look.id, look.status]);
  const crew = useMemo(() => teammates(state.recipients, state.teams, user), [state.recipients, state.teams, user]);
  // Arriving by a teammate switch: put the cursor back in the reply box.
  useEffect(() => {
    const carry = switchCarry;
    switchCarry = null;
    if (carry?.composer) requestAnimationFrame(() => document.querySelector(".thread .composer textarea")?.focus());
  }, [user]);
  const registered = new Set(state.recipients.map(x => x.user_id));
  const r = state.recipients.find(x => x.user_id === user);
  const archived = state.retired_agents?.find(x => x.archive_id === user);
  if (!r && !archived) return html`<div class="empty">No agent named "${user}".
    <br /><br /><button class="mini" onClick=${() => { location.hash = "#/"; }}>back to overview</button></div>`;
  const flavor = (r?.flavor || "generic").toLowerCase();
  const status = r ? agentStatus(r) : "unknown";
  const st = STATE[status] || STATE.unknown;
  const detail = r?.activity?.detail;
  const ctx = r?.pane_alive ? contextChip(r.activity?.context) : null;
  // A queen's page lists the whole team's work: tasks held by any member,
  // and tasks assigned to the team itself.
  const queened = (state.teams || []).filter(t => t.queen === user);
  const crewIds = new Set([user, ...queened.flatMap(t => t.members || [])]);
  const teamIds = new Set(queened.map(t => t.id));
  const myTasks = state.tasks.filter(t => crewIds.has(t.assignee) || teamIds.has(t.team_id));
  const agentIds = state.recipients.filter(x => x.pane_alive).map(x => x.user_id);
  const taskIds = archived || agentIds.includes(user) ? agentIds : agentIds.concat(user);
  const groups = new Map();
  for (const m of messages) {
    if (m.sender !== user && m.recipient !== user) continue;
    const k = pairKey(m.sender, m.recipient);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }
  const ownerThread = pairKey("owner", user);
  const hasOwnerThread = groups.has(ownerThread);
  const peerThreads = [...groups.entries()]
    .filter(([key]) => key !== ownerThread)
    .map(([, msgs]) => msgs)
    .sort((a, b) => b.at(-1).ts - a.at(-1).ts || b.at(-1).id - a.at(-1).id);
  const threads = hasOwnerThread ? [groups.get(ownerThread), ...peerThreads] : peerThreads;
  // The thread that holds the message the link asked for, if it is loaded: only
  // that thread scrolls there, and a peer thread is revealed to show it.
  const jumpThread = jumpId && threads.find(msgs => msgs.some(m => m.id === jumpId));
  // A hole whose two edges are in one thread is marked inside that thread; the
  // notice above the conversations covers the holes that are not.
  const looseGaps = history.gaps.filter(gap => !threads.some(msgs =>
    msgs.some(m => m.id === gap.after) && msgs.some(m => m.id === gap.before)));
  const jumpIsPeer = !!jumpThread && pairKey(jumpThread[0].sender, jumpThread[0].recipient) !== ownerThread;
  useEffect(() => { if (jumpIsPeer) setShowAgentChats(true); }, [jumpIsPeer]);
  const peerChatsId = `agent-chats-${encodeURIComponent(user)}`;
  const renderThread = msgs => {
    const [a, b] = pairKey(msgs[0].sender, msgs[0].recipient).split(" ");
    return html`<${Thread} key=${pairKey(a, b)} a=${a} b=${b} msgs=${msgs} page=${user} agents=${registered}
      freshIds=${freshIds} now=${state.now} refresh=${refresh}
      search=${a === "owner" || b === "owner" ? conversationSearch : null}
      jumpTo=${msgs === jumpThread ? jumpId : null}
      gaps=${history.gaps} loadGap=${history.loadGap}
      older=${{ more: history.more, busy: history.busy, load: history.loadOlder }}
      pins=${pinsOf(state.pins, a, b)} readOnly=${!!archived}
      returnState=${pairKey(a, b) === ownerThread ? returnState : null} caughtUp=${history.caughtUp} />`;
  };
  return html`<div>
    <div class="focus-top">
      <button type="button" class="focus-back" onClick=${() => { location.hash = "#/"; }}>← back to overview</button>
      ${crew && html`<${TeamStrip} crew=${crew} user=${user} unreadFor=${unreadFor} />`}
    </div>
    ${archived ? html`<h1>${retiredLabel(archived)}</h1>
      <${Doing} summaries=${archived.summaries || []} now=${state.now} />` : html`<div class="fhead">
      <${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} working=${status === "working"} />
      <div class="who">
        <div class="nm">${user}<${Crown} teams=${state.teams} user=${user} word=${true} teamName=${true} /><span class=${`status ${st.cls}`} title=${st.word}></span></div>
        <div class="meta">
          <span class="chip">${harnessStyle(flavor).mark} ${flavor}</span>
          <${ModelLabel} r=${r} refresh=${refresh} /> · <${MachineBadge} node=${r.node} /> · pane <b>${r.pane_label}</b>${r.pane_alive ? "" : " (stopped)"}
          · joined ${rel(r.registered_at, state.now)}
          ${ctx && html`· <span class=${`ctx-use ${ctx.level}`} title=${ctx.title}>${ctx.text}</span>`}
          · <span style=${`color:${st.color}`}>${st.word}</span>${status === "needs_attention" && detail ? html` <span class="attn">${detail}</span>` : ""}${r.activity?.error ? html` <span class="agent-error">! ${r.activity.error}</span>` : ""}
        </div>
        <${AgentControls} key=${user} r=${r} hub=${state.nodes?.find(node => node.local)?.name} refresh=${refresh} />
        ${r.instructions && html`<div class="inst">"${r.instructions}"</div>`}
      </div>
    </div>
    <h2>status updates</h2>
    <${Doing} summaries=${r.summaries || []} now=${state.now} />
    <${OwnerNote} key=${user} agent=${r} refresh=${refresh} />
    <${Scope} key=${user} user=${user} />`}
    <h2>conversations ${hasOwnerThread && html`<span class="count">· 1</span>`}</h2>
    ${history.error && html`<p role="status">${history.error}</p>`}
    ${!history.loaded && !history.error && html`<p role="status">Loading conversation history…</p>`}
    ${messageId && look.id === messageId && look.status === "loading" && html`<p role="status">Loading the linked message…</p>`}
    ${messageId && look.id === messageId && look.status === "missing" && html`<p class="jump-missing" role="status">
      Message #${messageId} is not part of this conversation.</p>`}
    ${messageId && look.id === messageId && look.status === "failed" && html`<p role="status">
      Could not load message #${messageId}.
      <button type="button" class="mini" onClick=${() => history.loadAround(messageId)}>try again</button></p>`}
    ${looseGaps.map(gap => html`<p class="history-gap" role="status">
      ${`${gapLabel(gap)}.`}
      <button type="button" class="mini" disabled=${history.busy} onClick=${() => history.loadGap(gap)}>
        ${history.busy ? "loading…" : "load the missing messages"}</button></p>`)}
    ${!hasOwnerThread && history.more && html`<button type="button" class="mini" disabled=${history.busy} onClick=${history.loadOlder}>
      ${history.busy ? "loading older messages…" : "load older messages"}</button>`}
    ${hasOwnerThread ? renderThread(groups.get(ownerThread)) : html`<div class="thread">
      <${ConversationSearchBar} search=${conversationSearch} />
      ${threads.length > 0
        ? html`<div class="bar">${disp("owner")} <span class="swap">⇄</span> ${user}</div>`
        : history.loaded && html`<div class="empty">No conversation history.</div>`}
      ${!archived && html`<${MessageComposer} recipient=${user} refresh=${refresh} autoFocus />`}</div>`}
    ${peerThreads.length > 0 && html`<button type="button" class="mini agent-chats-toggle"
      aria-label=${showAgentChats ? "Hide agent chats" : "Show agent chats"}
      aria-expanded=${showAgentChats} aria-controls=${peerChatsId}
      onClick=${() => setShowAgentChats(v => !v)}>${showAgentChats ? "hide agent chats" : "show agent chats"}
      <span class="count"> · ${peerThreads.length}</span></button>
      <div id=${peerChatsId} hidden=${!showAgentChats}>${showAgentChats && peerThreads.map(renderThread)}</div>`}
    <h2 style="margin-top:26px">tasks ${myTasks.length > 0 && html`<span class="count">· ${myTasks.length}</span>`}
      ${queened.length > 0 && html`<span class="count team-scope">· whole team</span>`}
      ${myTasks.length > 0 && html`<a class="h2-link" href=${historyHash({ agent: user })}>search ${user}'s history →</a>`}</h2>
    ${!archived && html`<${TaskComposer} key=${user} user=${user} state=${state} refresh=${refresh} folded />`}
    ${myTasks.length === 0
      ? html`<div class="empty">No tasks assigned to ${user}${queened.length ? " or their team" : ""} yet.</div>`
      : myTasks.map(t => html`<${AgentTaskRow} key=${t.id} t=${t} taskIds=${taskIds}
          agentIds=${agentIds} teams=${state.teams} refresh=${refresh} />`)}
  </div>`;
}

/* ---------- app ---------- */

// A page saved to the iOS home screen opens without Safari's address bar,
// so it has no reload button and no pull-to-refresh. It gets its own.
const STANDALONE = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function EnableNotifications() {
  const [permission, setPermission] = useState(globalThis.Notification?.permission);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  if (globalThis.__TAURI__ || !globalThis.Notification || permission === "granted") return null;
  return html`<span><button type="button" class="enable-notifications" disabled=${asking || permission === "denied"}
    title=${permission === "denied" ? "Allow notifications in your browser's site settings" : "Notify you when Buzz is in the background"}
    onClick=${async () => {
      setAsking(true);
      try { setPermission(await Notification.requestPermission()); setError(""); }
      catch { setError("Could not enable notifications"); }
      finally { setAsking(false); }
    }}>${permission === "denied" ? "notifications blocked" : "enable notifications"}</button>
    ${error && html`<span role="status">${error}</span>`}</span>`;
}

const ROSTER_OPEN_KEY = "swarm-roster-open";
const LAST_AGENT_KEY = "swarm-last-agent";

const reportNotifications = notificationReporter({ invoke: globalThis.__TAURI__?.core?.invoke });
const reportAttention = attentionReporter(globalThis.__TAURI__?.core?.invoke);

// Its own component, so the tick redraws one span and not the whole page.
function Clock() {
  const [time, setTime] = useState(() => new Date().toLocaleTimeString());
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date().toLocaleTimeString()), 1000);
    return () => clearInterval(timer);
  }, []);
  return html`<span>${time}</span>`;
}

function App() {
  const compact = useMedia(COMPACT_LAYOUT);
  const [state, setState] = useState(null);
  const [taskTeam, setTaskTeam] = useState(null);
  const [taskNotice, setTaskNotice] = useState("");
  const openTeamTask = team => { setTaskNotice(""); setTaskTeam(team); };
  useEffect(() => {
    if (!taskNotice) return;
    const timer = setTimeout(() => setTaskNotice(""), 8000);
    return () => clearTimeout(timer);
  }, [taskNotice]);
  const [machine, setMachine] = useState(null);
  const [harness, setHarness] = useState(null);
  const viewsRef = useRef([]);
  const [rosterOpen, setRosterOpen] = useState(() => (readStored(ROSTER_OPEN_KEY) ?? "true") === "true");
  const rosterOpenRef = useRef(rosterOpen);
  rosterOpenRef.current = rosterOpen;
  const toggleRef = useRef(null);
  const updateRoster = open => {
    rosterOpenRef.current = open;
    setRosterOpen(open);
    writeStored(ROSTER_OPEN_KEY, String(open));
  };
  // Desktop only: the compact layout has no drawer (the overview's agents
  // panel holds the roster).
  const toggleRoster = () => updateRoster(!rosterOpen);
  const closeRoster = () => { updateRoster(false); requestAnimationFrame(() => toggleRef.current?.focus()); };
  const rosterShortcut = IS_MAC ? "⌘B" : "Ctrl+B";
  useLayoutEffect(() => {
    const onKey = e => {
      if (compact || !platformModifier(e) || e.code !== "KeyB" || e.shiftKey || e.altKey
          || e.isComposing || e.defaultPrevented || document.activeElement?.isContentEditable
          || document.querySelector("dialog[open], .thread.focused")) return;
      e.preventDefault();
      if (e.repeat) return;
      // Move focus out of a drawer that is about to become inert; otherwise
      // keep the cursor in the composer so a toggle does not interrupt typing.
      if (rosterOpenRef.current && document.activeElement?.closest?.("#agent-sidebar")) closeRoster();
      else updateRoster(!rosterOpenRef.current);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [compact]);
  const [connected, setConnected] = useState(true);
  const [route, setRoute] = useState(location.hash);
  // Alt+[ / Alt+] belong to the app, not to the agent page (see the hook).
  const routeUser = parseAgentRoute(route)?.user ?? null;
  const routeCrew = useMemo(
    () => teammates(state?.recipients || [], state?.teams || [], routeUser),
    [state?.recipients, state?.teams, routeUser],
  );
  useTeammateKeys(routeCrew && routeCrew.members);
  const [freshIds, setFreshIds] = useState(new Set());
  const seen = useRef({ maxId: 0, first: true, byAgent: {}, archives: new Set() });
  // Snapshot ownership is independent of message read cursors.
  const polling = useRef({ generation: 0, inFlight: null, queued: false, active: true, shown: null });
  const [pending, setPending] = useState([]);
  useEffect(() => {
    const add = (e) => setPending(p => [...p, e.detail]);
    const settle = (e) => setPending(p => p.filter(m => m.id !== e.detail));
    pendingSends.addEventListener("add", add);
    pendingSends.addEventListener("settle", settle);
    return () => {
      pendingSends.removeEventListener("add", add);
      pendingSends.removeEventListener("settle", settle);
    };
  }, []);

  // #/agent/<handle>?m=<message id> opens the page at one message.
  const agentRoute = parseAgentRoute(route);
  const focusUser = agentRoute?.user ?? null;
  const onHistory = route.startsWith(HISTORY_ROUTE);
  const onChats = route.startsWith(CHATS_ROUTE);
  const onTab = route.startsWith(TAB_ROUTE) ? decodeURIComponent(route.slice(TAB_ROUTE.length)) : null;
  const boardRoute = parseBoardRoute(route);
  const onOverview = !focusUser && !onHistory && !onChats && !onTab && !boardRoute;
  const [lastAgent, setLastAgent] = useState(() => readJSON(LAST_AGENT_KEY));
  // A reused handle is a different conversation. Include the most recent
  // retirement of that handle in the remembered address.
  const retirement = user => (state?.retired_agents || [])
    .filter(r => r.original_id === user).map(r => r.archive_id).sort().join(",");
  const currentAgent = state?.recipients.find(r => r.user_id === focusUser);
  const currentRetirement = retirement(focusUser);
  const savedAgent = lastAgent?.user && lastAgent.retirement === retirement(lastAgent.user)
    ? state?.recipients.find(r => r.user_id === lastAgent.user) : null;
  // Before any agent page has been opened in this browser, the tab offers the
  // agent the owner last talked with, so it is there from the first visit.
  const recentChat = !currentAgent && !savedAgent && state ? (() => {
    const known = new Map(state.recipients.map(r => [r.user_id, r]));
    // A reclaimed handle's messages from before its retirement belong to the old agent.
    const retiredAt = new Map();
    for (const r of state.retired_agents || []) {
      retiredAt.set(r.original_id, Math.max(retiredAt.get(r.original_id) ?? 0, r.retired_at ?? 0));
    }
    let best = null;
    for (const m of state.messages) {
      const other = m.sender === "owner" ? m.recipient : m.recipient === "owner" ? m.sender : null;
      if (!other || !known.has(other) || m.ts <= (retiredAt.get(other) ?? -Infinity)) continue;
      if (!best || m.id > best.id) best = { id: m.id, agent: known.get(other) };
    }
    return best?.agent ?? null;
  })() : null;
  const agentTab = currentAgent || savedAgent || recentChat;
  const agentTabHash = agentTab ? focusHash(agentTab.user_id) : null;
  viewsRef.current = ["#/", ...(agentTabHash ? [agentTabHash] : []), CHATS_ROUTE, HISTORY_ROUTE, BOARD_ROUTE,
    ...(state?.tabs || []).map(tabHash)];
  useLayoutEffect(() => {
    if (!currentAgent) return;
    const next = { user: focusUser, retirement: currentRetirement };
    setLastAgent(next);
    writeJSON(LAST_AGENT_KEY, next);
  }, [currentAgent?.user_id, currentRetirement]);

  // Keep one conversation's loaded pages and reading position while visiting
  // another view. Discard them when changing agent or when its handle retires.
  const conversation = useRef(null);
  if (currentAgent && (conversation.current?.user !== focusUser
      || conversation.current.retirement !== currentRetirement)) {
    conversation.current = { user: focusUser, retirement: currentRetirement };
  }
  if (!agentTab) conversation.current = null;

  // Remember when each agent was opened; the agent switcher lists recent ones first.
  useEffect(() => { if (focusUser) noteOpened(focusUser); }, [focusUser]);
  // A roster link may be several screens down on a phone. Bring the new
  // view into sight; polling and task-history filters must not move it.
  const boardKey = boardRoute ? `${boardRoute.team}:${boardRoute.post}` : null;
  const previousView = useRef({ focusUser, onHistory, boardKey });
  useEffect(() => {
    const before = previousView.current;
    previousView.current = { focusUser, onHistory, boardKey };
    if ((before.focusUser !== focusUser || before.onHistory !== onHistory || before.boardKey !== boardKey) && compact)
      document.querySelector(".stage")?.scrollIntoView({ block: "start" });
  }, [focusUser, onHistory, boardKey, compact]);

  const poll = (refresh = true) => {
    const job = polling.current;
    if (!job.active) return Promise.resolve();
    if (job.inFlight) {
      if (refresh) {
        // A mutation needs a snapshot taken after it, not the old in-flight
        // snapshot. Coalesce refreshes, but make every prior completion stale.
        job.generation++;
        job.queued = true;
      }
      return job.inFlight;
    }
    job.generation++;
    job.inFlight = (async () => {
      do {
        job.queued = false;
        const generation = job.generation;
        try {
          // The hub answers 304 when nothing changed since the state shown.
          const r = await fetch("/api/state", {
            cache: "no-store", headers: job.shown?.etag ? { "If-None-Match": job.shown.etag } : {},
          });
          if (r.status === 304) {
            if (!job.active || generation !== job.generation) continue;
            setConnected(true);
            // Keep relative times moving through a quiet spell, now and then.
            if (Date.now() - job.shown.at > CLOCK_REFRESH_MS) {
              job.shown.at = Date.now();
              const now = Date.now() / 1000 + job.shown.skew;
              setState(prev => prev && { ...prev, now });
            }
            continue;
          }
          if (!r.ok) throw new Error("Snapshot unavailable");
          const s = await r.json();
          if (!job.active || generation !== job.generation) continue;
          // A section whose stamp did not change keeps its old object, so
          // views memoized on it do not recompute.
          const last = job.shown?.state;
          for (const [key, stamp] of Object.entries(s.stamps || {}))
            if (last?.stamps?.[key] === stamp) s[key] = last[key];
          job.shown = { state: s, etag: r.headers.get("ETag"), at: Date.now(), skew: s.now - Date.now() / 1000 };
          const st = seen.current;
          const maxId = Math.max(st.maxId, ...s.messages.map(m => m.id), 0);
          const fresh = s.messages.filter(m => m.id > st.maxId);
          if (!st.first && fresh.length) {
            setFreshIds(new Set(fresh.map(m => m.id)));
          }
          for (const { archive_id, original_id } of s.retired_agents || []) {
            if (st.archives.has(archive_id)) continue;
            st.archives.add(archive_id);
            st.byAgent[archive_id] = st.byAgent[original_id] ?? maxId;
            delete st.byAgent[original_id];
          }
          for (const rec of s.recipients) {
            if (st.first || !(rec.user_id in st.byAgent)) st.byAgent[rec.user_id] = maxId;
          }
          st.maxId = maxId;
          // A page opened straight onto an agent that has since gone (a
          // bookmark, or the Mac app reopening where it was) shows the overview.
          const opened = parseAgentRoute(location.hash);
          if (st.first && opened && !s.recipients.some(r => r.user_id === opened.user)
              && !s.retired_agents?.some(r => r.archive_id === opened.user))
            location.replace("#/");
          st.first = false;
          setState(s);
          setConnected(true);
          reportAttention(s.recipients);
          reportNotifications(s.messages);
        } catch {
          if (job.active && generation === job.generation) setConnected(false);
        }
      } while (job.active && job.queued);
    })().finally(() => {
      job.inFlight = null;
      // Another promise can request a refresh after the loop exits but
      // before this finalizer runs. Drain it and keep awaiting callers tied
      // to that fresh read, rather than losing it until the next timer tick.
      if (job.active && job.queued) return poll(false);
    });
    return job.inFlight;
  };
  useEffect(() => {
    poll(false);
    const t = setInterval(() => poll(false), POLL_MS);
    const onHash = () => setRoute(location.hash);
    const onKey = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented && !e.repeat
          && !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)
          && !document.activeElement.isContentEditable) {
        if (rosterOpenRef.current) closeRoster();
      }
      // Alt+H goes home to the overview from any page, even while typing:
      // drafts are saved as they are typed. Matched by physical key, since
      // Option+H types a character on a Mac.
      if (e.code === "KeyH" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
          && !e.isComposing && !document.querySelector(".quick-switch[open]")
          && location.hash !== "#/" && location.hash !== "") {
        e.preventDefault();
        location.hash = "#/";
      }
      // Alt+T jumps to the create-task box, even while typing. Matched by
      // physical key (Option+T types a character on a Mac); preventDefault
      // keeps Firefox from opening its Tools menu.
      if (e.code === "KeyT" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
          && !e.isComposing && !document.querySelector(".quick-switch[open]")) {
        e.preventDefault();
        requestTaskFocus();
      }
      // Cmd+Shift+[ / ] (Ctrl+Shift elsewhere) step through the header's
      // views. Browsers keep these keys for their own tabs; the Mac app and
      // an installed app window pass them to the page.
      const by = e.code === "BracketRight" ? 1 : e.code === "BracketLeft" ? -1 : 0;
      if (by && platformModifier(e) && e.shiftKey && !e.altKey && !e.isComposing
          && !document.querySelector(".quick-switch[open]")) {
        e.preventDefault();
        location.hash = stepView(location.hash, viewsRef.current, by);
      }
    };
    addEventListener("hashchange", onHash);
    addEventListener("keydown", onKey);
    return () => {
      polling.current.active = false;
      polling.current.generation++;
      clearInterval(t);
      removeEventListener("hashchange", onHash);
      removeEventListener("keydown", onKey);
    };
  }, []);

  // messages involving the focused agent count as read
  if (focusUser && seen.current.byAgent[focusUser] !== undefined) {
    seen.current.byAgent[focusUser] = seen.current.maxId;
  }
  const unreadFor = (u) => {
    if (!state || u === focusUser) return false;
    const since = seen.current.byAgent[u] ?? seen.current.maxId;
    return state.messages.some(m =>
      m.id > since && m.sender === u && m.recipient === "owner");
  };

  const header = html`<header class="top">
    <h1 style="cursor:pointer" onClick=${() => { location.hash = "#/"; }}>Buzz</h1>
    <nav class="views" aria-label="views" title=${`Switch views: ${IS_MAC ? "⌘⇧[ / ⌘⇧]" : "Ctrl+Shift+[ / ]"}`}>
      <a href="#/" class=${onOverview ? "on" : ""} title=${`Overview (${IS_MAC ? "⌥H" : "Alt+H"})`} aria-keyshortcuts="Alt+h">overview</a>
      ${agentTab && html`<a class=${`agent-view-tab ${focusUser ? "on" : ""}`} href=${agentTabHash}
        aria-current=${focusUser ? "page" : null} title=${`Return to ${agentTab.user_id}`}>
        <span aria-hidden="true">${harnessStyle(agentTab.flavor).mark}</span>
        <span class="agent-view-label">${agentTab.user_id}</span>
      </a>`}
      <a href=${CHATS_ROUTE} class=${onChats ? "on" : ""}>chats</a>
      <a href=${HISTORY_ROUTE} class=${onHistory ? "on" : ""}>task history</a>
      <a href=${BOARD_ROUTE} class=${boardRoute ? "on" : ""}>boards</a>
      ${(state?.tabs || []).map(t => html`<a key=${t} href=${tabHash(t)} class=${onTab === t ? "on" : ""}>${t}</a>`)}
    </nav>
    <${QuickSwitcher} state=${state} navigate=${(user, previous) => {
      if (location.hash === focusHash(user)) return;
      switchCarry = { composer: !!previous?.closest?.(".thread .composer"), focus: !!document.querySelector(".thread.focused") };
      setMachine(null);
      location.hash = focusHash(user);
    }} />
    ${!compact && html`<button type="button" ref=${toggleRef} class=${`mini roster-toggle ${rosterOpen ? "is-open" : ""}`}
      aria-pressed=${rosterOpen} aria-expanded=${rosterOpen} aria-controls="agent-sidebar" onClick=${toggleRoster}
      title=${`Toggle agent sidebar (${rosterShortcut})`} aria-keyshortcuts=${IS_MAC ? "Meta+b" : "Control+b"}>
      sidebar ${state?.recipients?.filter(r => r.pane_alive).length ?? 0} <kbd>${rosterShortcut}</kbd>
    </button>`}
    <div class="right">
      ${state && html`<${UsageSummary} tabs=${state.tabs || []} />`}
      <${EnableNotifications} />
      <span><span class=${`beacon ${connected ? "" : "down"}`}></span>${connected ? "watching" : "server unreachable"}</span>
      <${Clock} />
      ${STANDALONE && html`<button type="button" class="reload" title="Reload the dashboard"
        onClick=${() => location.reload()}>↻ reload</button>`}
    </div>
  </header>`;

  if (!state) return html`${header}<main><div class="stage"><div class="empty">connecting…</div></div></main>`;
  const view = pending.length ? { ...state, messages: [...state.messages, ...pending] } : state;

  // The header and machine bar sit in the left column, so the roster can run
  // the full height of the window beside them.
  return html`<main class=${`dashboard-layout ${rosterOpen ? "roster-open" : ""}`}>
    <div class="main-col">
    ${header}
    ${onOverview && html`<${MachineBar} state=${state} machine=${machine} selectMachine=${setMachine} />`}
    <div class="stage">
      ${focusUser
        ? html`<${FocusView} key=${`${focusUser}:${currentRetirement}`} user=${focusUser} messageId=${agentRoute?.messageId ?? null}
            state=${view} refresh=${poll} freshIds=${freshIds} unreadFor=${unreadFor}
            returnState=${currentAgent ? conversation.current : null} />`
        : onHistory
          ? html`<${HistoryView} state=${state} refresh=${poll} />`
          : onChats
            ? html`<${ChatsView} state=${state} unreadFor=${unreadFor} refresh=${poll} />`
            : boardRoute
              ? html`<${BoardView} key=${boardKey} teamId=${boardRoute.team} postId=${boardRoute.post}
                  teams=${state.teams || []} now=${state.now} onCreateTask=${openTeamTask} />`
              : onTab !== null
                ? html`<${TabView} name=${onTab} tabs=${state.tabs || []} />`
                : html`<${Overview} state=${state} refresh=${poll} machine=${machine} harness=${harness} setHarness=${setHarness} unreadFor=${unreadFor} onCreateTask=${openTeamTask} />`}
    </div>
    </div>
    ${!compact && html`<div id="agent-sidebar" class=${`roster-drawer ${rosterOpen ? "is-open" : ""}`} inert=${!rosterOpen} aria-hidden=${!rosterOpen}>
      <aside class="roster">
        <${AgentsPanel} state=${state} refresh=${poll} machine=${onOverview ? machine : null} harness=${harness} setHarness=${setHarness} unreadFor=${unreadFor}
          storageKey=${SIDEBAR_VIEW_KEY} focusUser=${focusUser} onClose=${closeRoster} onCreateTask=${openTeamTask} />
      </aside>
    </div>`}
    ${taskTeam && html`<${TaskComposer} key=${taskTeam.id} state=${state} refresh=${poll} team=${taskTeam}
      onClose=${() => setTaskTeam(null)} onCreated=${setTaskNotice} />`}
    <div role="status" class=${taskNotice ? "team-task-notice" : null}>${taskNotice}</div>
  </main>`;
}

render(html`<${App} />`, document.getElementById("app"));
