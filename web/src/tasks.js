// Creating a task and listing tasks on an agent's page.
import { TaskStatusActions } from "./task-status.js";
import { TaskPing, taskHolder } from "./task-ping.js";
import { html } from "htm/preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Dialog } from "./dialogs.js";
import { TaskAssign } from "./task-assign.js";
import { stamp, focusHash } from "./shared.js";
import { api } from "./api.js";
import { machineName } from "./machines.js";
import { AttachmentList, AttachmentPicker, useAttachments } from "./attachments.js";
import { queenSuffix, queenTeam, teamOption } from "./queen.js";
import { readJSON, writeJSON } from "./storage.js";
import { TaskOpener, commentSummary } from "./task-details.js";
import { ENTER_HINT, useTextForm } from "./text-form.js";

// How long a create waits for the hub's whole answer. The form is locked
// meanwhile, so a hub that never answers must not hold it for good.
const CREATE_TIMEOUT_MS = 20_000;

// A window for a new task: for `team`, for the agent `user`, or for nobody yet.
// `onCreated` gets the task; it also takes this window away.
export function TaskComposer({ state, refresh, user = "", team = null, onClose, onCreated }) {
  const dialog = useRef(null);
  // Keep the existing keys for unsent drafts. "board" names the general new-task form.
  const draftKey = `agent-swarm:task-draft:${team ? `team:${team.id}` : user || "board"}`;
  const [draft] = useState(() => readJSON(draftKey) || {});
  const [title, setTitle] = useState(draft.title || "");
  const [description, setDescription] = useState(draft.description || "");
  // A new task for a queen goes to the team, which the queen parcels out.
  // For anyone else it starts on that agent.
  const ownTeam = team || queenTeam(state.teams || [], user);
  const [assignee, setAssignee] = useState(() => draft.assignee ?? (ownTeam ? `t:${ownTeam.id}` : user));
  const [files, setFiles] = useState(Array.isArray(draft.files) ? draft.files.filter(f => typeof f === "string") : []);
  const [status, setStatus] = useState("");
  const agents = state.recipients.filter(r => r.pane_alive || r.user_id === user || r.user_id === assignee);
  const teams = state.teams || [];
  const targetExists = !assignee || (assignee.startsWith("t:")
    ? teams.some(t => `t:${t.id}` === assignee) : agents.some(r => r.user_id === assignee));
  const attachments = useAttachments(files, next => text.edit(setFiles)(next), setStatus, draftKey);
  const text = useTextForm({ place: `${draftKey}`,
    fields: [{ value: title, set: setTitle, what: "the title", oneLine: true },
      { value: description, set: setDescription, what: "the details" }],
    // A title still being dictated counts: its words are on the way.
    ready: live => !attachments.uploading && targetExists && (!!title.trim() || live === 0),
    submit: () => submit(),
    waiting: "Transcribing, then creating the task…", failed: "Task not created; draft kept.", popup: true,
  });
  const { busy, pending, locked } = text;
  // Leaving the page (Back, for one) closes the popup, which frees the mic
  // and calls off a create still waiting for words; the draft is saved. Once
  // the request is on the wire the popup stays, locked, until the hub
  // answers or the wait times out, so the outcome shows and the draft
  // cannot be created twice.
  const posting = useRef(false);
  // The address it was opened at: the event for the change that led here can
  // still be on its way (Alt+] and then Alt+T), and must not close it.
  const [openedAt] = useState(() => location.hash);
  useEffect(() => {
    const left = () => { if (location.hash !== openedAt && !posting.current) onClose(); };
    addEventListener("hashchange", left);
    return () => removeEventListener("hashchange", left);
  }, []);
  useEffect(() => {
    writeJSON(draftKey, title || description || files.length ? { title, description, assignee, files } : null);
  }, [draftKey, title, description, assignee, files]);
  const submit = async () => {
    posting.current = true;
    setStatus("Creating task…");
    const body = { title: title.trim(), description: description.trim() || null, attachments: files };
    if (assignee.startsWith("t:")) body.team_id = Number(assignee.slice(2));
    else {
      if (team) body.team_id = team.id;
      if (assignee) body.assignee = assignee;
    }
    // Over the request and the reading of its body. An answer that comes
    // after this is never seen; the next poll shows the task.
    const wait = new AbortController();
    const timer = setTimeout(() => wait.abort(), CREATE_TIMEOUT_MS);
    try {
      const { ok, status: code, body: result, error } = await api("/tasks", { json: body, signal: wait.signal });
      if (!ok || !result?.task?.id) {
        // Only a 4xx says for sure that no task was made.
        setStatus(code >= 400 && code < 500 ? `Task not created: ${result?.detail?.error || error}. Draft kept.`
          : `Creation not confirmed${error ? ` (${error})` : ""}. Check the task history before retrying; draft kept.`);
        return false;
      }
      writeJSON(draftKey, null);
      setTitle(""); setDescription(""); setFiles([]);
      dialog.current?.close(); // first: the focus goes back to where the task was asked for
      onCreated(result.task);
      refresh(); // not awaited: a slow poll must not keep the form locked
    } finally { clearTimeout(timer); posting.current = false; }
  };
  const form = html`<form class=${`text-form task-composer ${attachments.dragging ? "dragging" : ""}`} ...${text.props} ...${locked ? {} : attachments.dropProps}>
    <div class="text-field">
      <input class="task-title" aria-label="Task title" placeholder="What needs doing?" autofocus required=${text.active !== 0}
        ...${text.field(0)} onPaste=${locked ? undefined : attachments.onPaste} />
      ${text.mic(0)}
    </div>
    <div class="text-field">
      <textarea aria-label="Task details" placeholder=${`Details (optional) · Enter to create · ${ENTER_HINT}`} rows="3"
        ...${text.field(1)} onPaste=${locked ? undefined : attachments.onPaste} />
      ${text.mic(1)}
    </div>
    ${text.recordings()}
    <${AttachmentPicker} files=${files} controls=${attachments} disabled=${locked} />
    <div class="task-compose-actions"><label>Assign to <select aria-label="Task assignee" value=${assignee} disabled=${locked} onChange=${e => text.edit(setAssignee)(e.target.value)}>
      <option value="">Unassigned</option>
      ${!targetExists && html`<option value=${assignee} disabled>${assignee} (unavailable)</option>`}
      ${teams.length > 0 && html`<optgroup label="Teams">${teams.map(t => html`<option value=${`t:${t.id}`}>${teamOption(t)}</option>`)}</optgroup>`}
      <optgroup label="Agents">${agents.map(r => html`<option value=${r.user_id}>${r.user_id}${queenSuffix(teams, r.user_id)} · ${machineName(r.node)}${r.pane_alive ? "" : " (offline)"}</option>`)}</optgroup>
    </select></label><button class="act" disabled=${!text.canSubmit}
      title=${text.recording && !pending ? "Stop dictation and create the task" : text.starting ? "Waiting for the microphone" : null}>${busy ? "creating…" : pending ? "transcribing…" : "create task"}</button></div>
    ${!targetExists && html`<p class="task-compose-status">Assignee unavailable. Pick another.</p>`}
    ${text.note && html`<p class="task-compose-status" role="status">${text.note}</p>`}
    ${status && html`<p class="task-compose-status" role="status">${status}</p>`}
  </form>`;
  return html`<${Dialog} dialogRef=${dialog} className="task-dialog" labelledBy="task-dialog-title"
      onClose=${onClose} locked=${busy || !!attachments.uploading}>
    <header class="task-dialog-heading">
      <h2 id="task-dialog-title">New task${team || user ? ` for ${team ? team.name : user}` : ""}</h2>
      <button type="button" class="mini" disabled=${busy || !!attachments.uploading}
        onClick=${() => dialog.current.close()}>close</button>
    </header>
    ${form}
  </${Dialog}>`;
}

export function AgentTaskRow({ t, taskIds, agentIds, teams, refresh }) {
  const holder = taskHolder(t, teams, agentIds);
  return html`<div class=${`trow ${t.status}`}>
    <span class="t"><${TaskOpener} task=${t} teams=${teams} holder=${holder}><span class="tid">#${t.id}</span> ${t.title}</${TaskOpener}><${AttachmentList} files=${t.attachments} />
      ${t.comment_count > 0 && html`<span class="trow-comments" title=${`latest comment ${stamp(t.last_comment_at).full}`}>💬 ${commentSummary(t)}</span>`}
      ${t.note && html`<details class="task-row-note"><summary>How to verify</summary><div>${t.note}</div></details>`}
    </span>
    <span class=${`pill ${t.status}`}>${t.status.replace("_", " ")}</span>
    <${TaskAssign} task=${t} teams=${teams} agentIds=${taskIds} live=${agentIds} refresh=${refresh} />
    ${t.assignee && html`<a class="trow-agent" href=${focusHash(t.assignee)}
      title=${`Open ${t.assignee}`}><span>open ${t.assignee} →</span></a>`}
    <${TaskPing} task=${t} holder=${holder} onPinged=${refresh} />
    <${TaskStatusActions} task=${t} refresh=${refresh} />
  </div>`;
}
