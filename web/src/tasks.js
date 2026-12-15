// Tasks: the overview board, task cards, the create-task form, and the
// task rows on an agent's page.
import { TaskTrash } from "./task-trash.js";
import { TaskStatusActions } from "./task-status.js";
import { TaskPing, taskHolder } from "./task-ping.js";
import { html } from "htm/preact";
import { Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Dialog } from "./dialogs.js";
import { TASK_DRAG_TYPE, stamp, focusHash } from "./shared.js";
import { api, assignTask, taskTarget } from "./api.js";
import { machineName } from "./machines.js";
import { historyHash } from "./history.js";
import { AttachmentList, AttachmentPicker, useAttachments } from "./attachments.js";
import { Crown, queenSuffix, queenTeam, teamOption } from "./queen.js";
import { readJSON, writeJSON } from "./storage.js";
import { TaskOpener, commentSummary } from "./task-details.js";

function TaskCard({ t, agentIds, teams, blockers, refresh }) {
  const holder = taskHolder(t, teams, agentIds);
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
    // A drag that starts inside the open detail dialog is text selection.
    if (!draggable || e.target.closest?.("dialog")) { e.preventDefault(); return; }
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
    <div class="t"><${TaskOpener} task=${t} teams=${teams} holder=${holder}>${t.title}</${TaskOpener}></div>
    <div class="meta"><span class="tid">#${t.id}</span> · <span title=${`created ${when.full}`}>created ${when.short}</span>${deps.length > 0 ? ` · after ${deps.map(d => `#${d}`).join(" ")}` : ""}${t.description ? ` · ${t.description}` : ""}${t.worktree ? ` · worktree ${t.worktree}` : ""}</div>
    ${blocked && html`<div class="meta blocked-tag" title="dependencies not yet done">blocked by ${blockers.map(d => `#${d}`).join(" ")}</div>`}
    <${AttachmentList} files=${t.attachments} />
    ${t.assignee && html`<div class="meta">${t.status === "open" ? "assigned to" : t.status === "done" ? "done by" : "picked up by"} <a class="agent-link" href=${focusHash(t.assignee)}
        title=${`Open ${t.assignee}`}>${t.assignee}</a><${Crown} teams=${teams} user=${t.assignee} /></div>`}
    ${t.note && html`<div class="tnote">
      <button type="button" class="tnote-toggle" onClick=${() => setShowNote(!showNote)}>${showNote ? "▾" : "▸"} how to verify</button>
      ${showNote && html`<div class="tnote-body">${t.note}</div>`}
    </div>`}
    ${t.comment_count > 0 && html`<div class="meta tcomments" title=${`latest comment ${stamp(t.last_comment_at).full}`}>💬 ${commentSummary(t)}</div>`}
    ${err && html`<div class="meta tnote-err">${err}</div>`}
    <div class="foot">
      <${TaskTrash} task=${t} refresh=${refresh} />
      <select title="assignee" aria-label=${`Assign task #${t.id}`} disabled=${t.status === "done"}
        value=${taskTarget(t)}
        onChange=${onAssign}>
        <option value="">unassigned</option>
        ${teams.length > 0 && html`<optgroup label="teams">
          ${teams.map(x => html`<option key=${`t:${x.id}`} value=${`t:${x.id}`}>${teamOption(x)}</option>`)}
        </optgroup>`}
        ${ids.map(a => html`<option key=${a} value=${a}>${a}${queenSuffix(teams, a)}${agentIds.includes(a) ? "" : " (stopped)"}</option>`)}
      </select>
      <${TaskPing} task=${t} holder=${holder} onPinged=${refresh} />
      <${TaskStatusActions} task=${t} refresh=${refresh} />
    </div>
  </div>`;
}

const DONE_ON_BOARD = 10;

// Alt+T: focus the page's create-task box. A page without one (chats,
// history, a tab) goes to the overview, whose board mounts the box and
// takes the pending request on its first render.
let taskFocusPending = false;
function focusTaskBox() {
  const input = document.querySelector("dialog.task-dialog[open] .task-title") || document.querySelector(".task-title");
  if (!input) return false;
  const fold = input.closest("details.task-compose-fold");
  if (fold) fold.open = true;
  input.focus({ preventScroll: true });
  input.scrollIntoView({ block: "center" });
  return true;
}
export function requestTaskFocus() {
  if (focusTaskBox()) return;
  taskFocusPending = true;
  location.hash = "#/";
}

// The owner's choice to create an agent's tasks in a popup: the agent page
// then has no inline form, and Alt+T there opens the popup.
export const TASK_POPUP_KEY = "agent-swarm:task-popup";

// One form, three ways to show it. With `onClose` it is a modal dialog for
// `team` or for the agent `user`. Otherwise it sits in the page; `folded`
// shows a one-line "+ create a task" that opens the form, open from the
// start when an unsent draft is waiting.
export function TaskComposer({ state, refresh, user = "", folded = false, team = null, onClose = null, onCreated }) {
  const dialog = useRef(null);
  const modal = !!onClose;
  // The popup keeps its own draft, so it never shares one with the page's form.
  const draftKey = `agent-swarm:task-draft:${team ? `team:${team.id}` : modal ? `popup:${user}` : user || "board"}`;
  const [draft] = useState(() => readJSON(draftKey) || {});
  const [title, setTitle] = useState(draft.title || "");
  const [description, setDescription] = useState(draft.description || "");
  // A new task for a queen, from her page or her popup, goes to the team,
  // which the queen parcels out. For anyone else it starts on that agent.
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
    else {
      if (team) body.team_id = team.id;
      if (assignee) body.assignee = assignee;
    }
    try {
      const { ok, body: result } = await api("/tasks", { json: body });
      if (!ok || !result?.task?.id) {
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
    } finally { setBusy(false); }
  };
  const form = html`<form class=${`task-composer ${attachments.dragging ? "dragging" : ""}`} onSubmit=${create} ...${busy ? {} : attachments.dropProps}>
    ${!folded && !modal && html`<div class="task-compose-heading">${user ? `Create a task for ${forWhom}` : "New task"}</div>`}
    <input class="task-title" aria-label="Task title" placeholder="What needs doing?" value=${title} autofocus=${modal} disabled=${busy} onInput=${e => setTitle(e.target.value)} onPaste=${attachments.onPaste} required />
    <textarea aria-label="Task details" placeholder="Details (optional) · Enter to create · Shift + Enter for a new line" rows=${modal ? 3 : 2} value=${description} disabled=${busy} onInput=${e => setDescription(e.target.value)} onPaste=${attachments.onPaste}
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
  if (modal) return html`<${Dialog} dialogRef=${dialog} className="task-dialog" labelledBy="task-dialog-title"
      onClose=${onClose} locked=${busy || !!attachments.uploading}>
    <header class="task-dialog-heading">
      <h2 id="task-dialog-title">New task for ${team ? team.name : user}</h2>
      <button type="button" class="mini" disabled=${busy || !!attachments.uploading}
        onClick=${() => dialog.current.close()}>close</button>
    </header>
    ${form}
  </${Dialog}>`;
  if (!folded) return form;
  return html`<details class="task-compose-fold" open=${!!(draft.title || draft.description || draft.files?.length)}>
    <summary>+ create a task${user ? ` for ${forWhom}` : ""}</summary>
    ${form}
  </details>`;
}

export function Kanban({ state, refresh, tasks = state.tasks, teamId = null }) {
  const agentIds = state.recipients.filter(r => r.pane_alive).map(r => r.user_id);
  const teams = state.teams || [];
  const byId = new Map(state.tasks.map(t => [t.id, t]));
  // The state carries only recent done tasks; the counts cover all of them.
  const count = status => (teamId === null ? state.task_counts?.[status] : undefined)
    ?? tasks.filter(t => t.status === status).length;
  const total = ["open", "picked_up", "done"].reduce((n, status) => n + count(status), 0);
  const cols = [
    ["open", "open"],
    ["picked_up", "picked up"],
    ["done", "done"],
  ];
  return html`<div>
    ${teamId === null && html`<h2>tasks ${total > 0 && html`<span class="count">· ${total}</span>`}</h2>
      <${TaskComposer} key="board" state=${state} refresh=${refresh} />`}
    <div class="board">
      ${cols.map(([status, label]) => {
        const all = tasks.filter(t => t.status === status);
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
          ${status === "done" && all.length > 0 && html`<a class="col-more" href=${historyHash({ status: "done", teamId })}
            title=${teamId === null ? "Search every task in the history view" : "Search this team's done tasks"}>${count(status) > items.length ? `all ${count(status)} done tasks →` : "search done tasks →"}</a>`}
        </div>`;
      })}
    </div>
  </div>`;
}

export function TeamTasks({ teamId, state, refresh }) {
  const [tasks, setTasks] = useState(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api(`/teams/${teamId}/tasks`, { signal, cache: "no-store" }).then(({ ok, body }) => {
      if (signal.aborted) return;
      const valid = ok && Array.isArray(body?.tasks);
      if (valid) setTasks(body.tasks.filter(t => t.team_id === teamId));
      setError(!valid);
    });
    return () => controller.abort();
  }, [teamId, state.tasks, state.task_counts, retry]);

  return html`<${Fragment}>
    ${error && html`<div class="board-error" role="alert">Could not load team tasks.
      <button type="button" class="mini" onClick=${() => setRetry(n => n + 1)}>retry</button>
    </div>`}
    ${tasks ? html`<${Kanban} state=${state} refresh=${refresh} tasks=${tasks} teamId=${teamId} />`
      : !error && html`<p class="board-status" role="status">Loading team tasks…</p>`}
  </${Fragment}>`;
}

export function AgentTaskRow({ t, taskIds, agentIds, teams, refresh }) {
  const holder = taskHolder(t, teams, agentIds);
  const [error, setError] = useState("");
  const assign = async e => {
    const result = await assignTask(t.id, e.target.value);
    if (!result.ok) { setError(result.error); return; }
    setError("");
    refresh();
  };
  return html`<div class=${`trow ${t.status}`}>
    <span class="t"><${TaskOpener} task=${t} teams=${teams} holder=${holder}><span class="tid">#${t.id}</span> ${t.title}</${TaskOpener}><${AttachmentList} files=${t.attachments} />
      ${t.comment_count > 0 && html`<span class="trow-comments" title=${`latest comment ${stamp(t.last_comment_at).full}`}>💬 ${commentSummary(t)}</span>`}
      ${t.note && html`<details class="task-row-note"><summary>How to verify</summary><div>${t.note}</div></details>`}
    </span>
    <span class=${`pill ${t.status}`}>${t.status.replace("_", " ")}</span>
    <select title="assignee" aria-label=${`Assign task #${t.id}`} value=${taskTarget(t)}
      disabled=${t.status === "done"} onChange=${assign}>
      <option value="">unassigned</option>
      ${teams?.length > 0 && html`<optgroup label="teams">
        ${teams.map(team => html`<option key=${team.id} value=${`t:${team.id}`}>${teamOption(team)}</option>`)}
      </optgroup>`}
      ${taskIds.map(a => html`<option key=${a} value=${a}>${a}${queenSuffix(teams, a)}${agentIds.includes(a) ? "" : " (stopped)"}</option>`)}
    </select>
    ${t.assignee && html`<a class="trow-agent" href=${focusHash(t.assignee)}
      title=${`Open ${t.assignee}`}><span>open ${t.assignee} →</span></a>`}
    <${TaskPing} task=${t} holder=${holder} onPinged=${refresh} />
    <${TaskStatusActions} task=${t} refresh=${refresh} />
    ${error && html`<span class="task-action-error" role="alert">${error}</span>`}
  </div>`;
}
