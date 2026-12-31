// The task detail dialog, and the #id/title button that opens it. History
// tiles, board cards and agent-page rows all open the same dialog.
import { html } from "htm/preact";
import { Fragment, createContext } from "preact";
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { AttachmentList } from "./attachments.js";
import { parseTaskComment, taskHref } from "./markdown.js";
import { boardHash } from "./board.js";
import { Crown } from "./queen.js";
import { Prose } from "./prose.js";
import { Dialog, goTo, useBackCloses } from "./dialogs.js";
import { focusHash, formatDate, plural, rel } from "./shared.js";
import { hl } from "./highlight.js";
import { AgentFace, TaskCommentForm, TaskThread, isAgent, useReply, useTaskThread } from "./task-thread.js";
import { TaskPing, taskHolder } from "./task-ping.js";

export const fmtDate = (ts) => formatDate(ts, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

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

// "3 comments · latest 5m ago", for a card or row; empty with none.
export function commentSummary(t, now = nowSeconds()) {
  return t.comment_count > 0 ? `${plural(t.comment_count, "comment")} · latest ${rel(t.last_comment_at, now)}` : "";
}

// The page's state, for the parts of the window that name agents and teams.
export const PageState = createContext(null);

const plainClick = e => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

// Who a new task went to.
function createdText(t, teams) {
  const team = !t.assignee && teams.find(x => x.id === t.team_id);
  return `Created task #${t.id} · ${t.assignee ? `assigned to ${t.assignee}`
    : team ? `assigned to team ${team.name}${team.queen ? ` (queen ${team.queen})` : ""}` : "unassigned"}.`;
}

// `created`: the task as the hub answered, when it was created a moment ago.
export function TaskDetails({ task: t, fields: f, re, now, close, agentLabel, holder, comment = null, created = null }) {
  const ref = useRef(null);
  useBackCloses(ref, !!parseTaskComment(location.hash));
  // A new task is ready for its first comment. Not on a touch screen: the
  // keyboard would come up.
  const [write] = useState(() => !!created && !matchMedia("(pointer: coarse)").matches);
  const state = useContext(PageState);
  const agents = state?.recipients || [], teams = state?.teams || [];
  const names = agents.map(a => a.user_id).filter(isAgent);
  const members = teams.find(x => x.id === t.team_id)?.members || [];
  const thread = useTaskThread(t, `${names} / ${members}`, comment);
  const reply = useReply(t.id);
  // A link to another page of the dashboard leaves the window; a task link
  // opens its own (main.js).
  const leave = e => {
    const link = e.target.closest?.('a[href^="#/"]');
    if (link && !e.defaultPrevented && !link.classList.contains("task-ref") && plainClick(e)) {
      e.preventDefault();
      ref.current.close();
      goTo(link.getAttribute("href"));
    }
  };
  return html`<${Dialog} dialogRef=${ref} className="task-details" labelledBy=${`task-details-title-${t.id}`} onClose=${close}>
    <header class="task-details-header">
      <span class="tid">#${t.id}</span>
      <span class=${`pill ${t.status}`}>${t.status.replace("_", " ")}</span>
      <button type="button" class="mini" autofocus=${!write} onClick=${() => ref.current.close()}>close</button>
    </header>
    <div class="task-details-body" tabindex="0" onClick=${leave}>
      ${created && html`<p class="task-created" role="status">${createdText(created, teams)}</p>`}
      <div class="task-details-top">
        <h2 id=${`task-details-title-${t.id}`}>${hl(f.title, re)}</h2>
        <div class="task-facts">
          ${t.assignee ? html`<span class="task-holder"><${AgentFace} name=${t.assignee} agents=${agents} />
              <a class="agent-link" href=${focusHash(t.assignee)}>${hl(agentLabel(t.assignee), re)}</a><${Crown} teams=${teams} user=${t.assignee} /></span>`
            : html`<span class="task-unassigned">unassigned</span>`}
          ${f.team && html`<span>team <a class="agent-link" href=${boardHash(t.team_id)}>${hl(f.team, re)}</a></span>`}
          <span>created ${fmtDate(t.created_at)}</span>
          ${t.status === "done"
            ? html`<span title=${`last updated ${fmtDate(t.updated_at)}`}>closed ${fmtDate(t.updated_at)} · ${rel(t.updated_at, now)}</span>`
            : html`<span title=${fmtDate(t.updated_at)}>updated ${rel(t.updated_at, now)}</span>`}
          <${TaskPing} task=${t} holder=${holder} onPinged=${() => thread.load()}
            knownPingAt=${thread.lastPing} />
        </div>
        ${f.worktree && html`<div class="h-wt" title="Worktree">${hl(f.worktree, re)}</div>`}
      </div>
      ${f.description && html`<div class="task-details-text prose"><${Prose} text=${f.description} names=${names} re=${re} /></div>`}
      <${AttachmentList} files=${t.attachments} />
      ${f.note && html`<section class="task-verify">
        <h3>How to verify</h3>
        <div class="task-details-text prose"><${Prose} text=${f.note} names=${names} re=${re} /></div>
      </section>`}
      <${TaskThread} task=${t} thread=${thread} now=${now} names=${names} agents=${agents} teams=${teams} target=${comment} reply=${reply} />
    </div>
    <${TaskCommentForm} task=${t} thread=${thread} teamName=${f.team} reply=${reply} autofocus=${write} />
  </${Dialog}>`;
}

// A button around the task's #id and title that opens its detail dialog.
// Closing the dialog puts focus back on the button.
// `holder` (taskHolder) lets the dialog's ping button know what the card knows.
export function TaskOpener({ task, teams, fields, re, now, agentLabel = plainLabel, holder, openDetails, className = "", children }) {
  const [open, setOpen] = useState(false);
  return html`<${Fragment}>
    <button type="button" class=${`task-open ${className}`} disabled=${task.needs_text} aria-haspopup="dialog" title=${`Open task #${task.id}`}
      onClick=${e => { e.currentTarget.focus(); if (openDetails) openDetails(); else setOpen(true); }}><span class="task-open-label">${children}</span></button>
    ${open && html`<${TaskDetails} task=${task} fields=${fields || taskFields(task, teams)} re=${re}
      now=${now ?? nowSeconds()} agentLabel=${agentLabel} holder=${holder} close=${() => setOpen(false)} />`}
  </${Fragment}>`;
}

// The dialog a "#N" task link in a message opens (main.js catches the click).
// The polled copy of the task is used when the state has it; an older task
// is fetched. If that fails, the link's own route shows the task instead.
// A task that was just `created` shows as the hub answered until it is polled.
export function TaskRefDialog({ id, comment = null, created = null, state, close }) {
  const live = (state.tasks || []).find(t => t.id === id);
  const [fetched, setFetched] = useState(null);
  // Once shown it stays, also when the state drops the task (an old done one).
  const last = useRef(created);
  if (live) last.current = live;
  useEffect(() => {
    if (live || (created && last.current === created)) return;
    let on = true;
    api(`/tasks/${id}`).then(({ ok, body }) => {
      if (!on) return;
      if (ok && body?.task) setFetched(body.task);
      else if (!last.current) { close(); location.hash = taskHref(id); }
    });
    return () => { on = false; };
  }, [id, !!live]);
  const t = live || fetched || last.current;
  if (!t) return null;
  const liveIds = (state.recipients || []).filter(r => r.pane_alive).map(r => r.user_id);
  return html`<${TaskDetails} task=${t} fields=${taskFields(t, state.teams)} now=${state.now ?? nowSeconds()}
    agentLabel=${plainLabel} holder=${taskHolder(t, state.teams, liveIds)} comment=${comment} created=${created} close=${close} />`;
}
