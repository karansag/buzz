// The task detail dialog, and the #id/title button that opens it. History
// tiles, board cards and agent-page rows all open the same dialog.
import { html } from "htm/preact";
import { Fragment } from "preact";
import { useRef, useState } from "preact/hooks";
import { AttachmentList } from "./attachments.js";
import { Dialog } from "./dialogs.js";
import { focusHash, rel } from "./shared.js";
import { hl } from "./highlight.js";

export const fmtDate = (ts) => new Date(ts * 1000).toLocaleString([], {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
});

// The text a task shows, with its team named. History searches these fields.
export function taskFields(t, teams) {
  return {
    title: t.title || "",
    description: t.description || "",
    note: t.note || "",
    assignee: t.assignee || "",
    worktree: t.worktree || "",
    team: (teams || []).find(x => x.id === t.team_id)?.name || "",
  };
}

const nowSeconds = () => Date.now() / 1000;
const plainLabel = (id) => id;

export function TaskMeta({ task: t, fields: f, re, now = nowSeconds() }) {
  return html`<div class="h-meta">
      <span title=${fmtDate(t.created_at)}>created ${fmtDate(t.created_at)}</span>
      ${t.status === "done"
        ? html`<span title=${`last updated ${fmtDate(t.updated_at)}`}>closed ${fmtDate(t.updated_at)} · ${rel(t.updated_at, now)}</span>`
        : html`<span>updated ${rel(t.updated_at, now)}</span>`}
      ${f.team && html`<span>team ${hl(f.team, re)}</span>`}
      ${f.worktree && html`<span class="h-wt" title=${f.worktree}>${hl(f.worktree, re)}</span>`}
    </div>`;
}

function TaskDetails({ task: t, fields: f, re, now, close, agentLabel }) {
  const ref = useRef(null);
  return html`<${Dialog} dialogRef=${ref} className="task-details" labelledBy=${`task-details-title-${t.id}`} onClose=${close}>
    <header class="task-details-header">
      <span>Task #${t.id}</span>
      <button type="button" class="mini" autofocus onClick=${() => ref.current.close()}>close</button>
    </header>
    <div class="task-details-body" tabindex="0">
      <h2 id=${`task-details-title-${t.id}`}>${hl(f.title, re)}</h2>
      <div class="task-details-status">
        ${t.assignee && html`<a class="agent-link" href=${focusHash(t.assignee)}>${hl(agentLabel(t.assignee), re)}</a>`}
        <span class=${`pill ${t.status}`}>${t.status.replace("_", " ")}</span>
      </div>
      ${f.description && html`<div class="task-details-text">${hl(f.description, re)}</div>`}
      <${AttachmentList} files=${t.attachments} />
      ${f.note && html`<section>
        <h3>How to verify</h3>
        <div class="task-details-text">${hl(f.note, re)}</div>
      </section>`}
      <${TaskMeta} task=${t} fields=${f} re=${re} now=${now} />
    </div>
  </${Dialog}>`;
}

// A button around the task's #id and title that opens its detail dialog.
// Closing the dialog puts focus back on the button.
export function TaskOpener({ task, teams, fields, re, now, agentLabel = plainLabel, className = "", children }) {
  const [open, setOpen] = useState(false);
  return html`<${Fragment}>
    <button type="button" class=${`task-open ${className}`} aria-haspopup="dialog" title=${`Open task #${task.id}`}
      onClick=${e => { e.currentTarget.focus(); setOpen(true); }}><span class="task-open-label">${children}</span></button>
    ${open && html`<${TaskDetails} task=${task} fields=${fields || taskFields(task, teams)} re=${re}
      now=${now ?? nowSeconds()} agentLabel=${agentLabel} close=${() => setOpen(false)} />`}
  </${Fragment}>`;
}
