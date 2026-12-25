// The task detail dialog, and the #id/title button that opens it. History
// tiles, board cards and agent-page rows all open the same dialog.
import { html } from "htm/preact";
import { Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { AttachmentList } from "./attachments.js";
import { renderMarkdown, taskHref } from "./markdown.js";
import { Dialog } from "./dialogs.js";
import { disp, focusHash, plural, rel } from "./shared.js";
import { hl } from "./highlight.js";
import { useTextForm } from "./text-form.js";
import { TaskPing, taskHolder } from "./task-ping.js";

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

// The task's thread, oldest first, and a box for the owner to add to it.
// It loads when the dialog opens and again when the task's newest comment
// changes, which the board's poll reports.
export function TaskThread({ task: t, now, holder }) {
  const [comments, setComments] = useState(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("");
  // Loads the thread; resolves once it is on screen. `signal` cancels it.
  const load = async (signal) => {
    const { ok, body, error: err } = await api(`/tasks/${t.id}/comments`, { signal, cache: "no-store" });
    if (signal?.aborted) return;
    if (ok && Array.isArray(body?.comments)) { setComments(body.comments); setError(""); }
    else setError(err || "could not load the thread");
  };
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [t.id, t.last_comment_at]);
  const post = async () => {
    setStatus("Posting…");
    const res = await api(`/tasks/${t.id}/comments`, { json: { body: draft.trim() } });
    // A 201 whose body broke after the headers is as unclear as no answer.
    if (!res.ok || res.body?.ok !== true) {
      // A clear refusal was not stored. Anything else (no answer, a server
      // error) may have been stored and sent, so the thread is read again
      // before the post button works.
      if (!res.ok && res.body?.detail?.error) setStatus(`Not posted: ${res.error}. Draft kept.`);
      else {
        setStatus("Unknown whether it was posted. Check the thread before posting again; draft kept.");
        await load();
      }
      return false;
    }
    setDraft("");
    const d = res.body.delivery;
    if (!d) setStatus("Posted.");
    else if (d.ok) setStatus(`Posted and sent to ${d.recipient}.`);
    else if (d.status === "held") setStatus(`Posted. The hub delivers it to ${d.recipient} when it is ready.`);
    else if (d.status === "unknown") setStatus(`Posted. Unknown whether ${d.recipient} got it; check its pane before posting again.`);
    else setStatus(`Posted, but not delivered to ${d.recipient}: ${d.delivery_error?.error || d.delivery_error || d.status}.`);
    await load();
  };
  const text = useTextForm({
    fields: [{ value: draft, set: setDraft, what: "the comment" }],
    ready: live => !!draft.trim() || live === 0, submit: post,
    waiting: "Transcribing, then posting…", failed: "Not posted; draft kept.",
  });
  return html`<section class="task-thread">
    <h3>Thread${comments?.length ? html` <span class="count">· ${comments.length}</span>` : ""}</h3>
    ${error && html`<p class="task-thread-error" role="alert">${error}</p>`}
    ${comments === null && !error && html`<p class="task-thread-empty">Loading…</p>`}
    ${comments?.length === 0 && html`<p class="task-thread-empty">No comments yet.</p>`}
    ${comments?.length > 0 && html`<ol class="task-thread-list">
      ${comments.map(c => html`<li key=${c.id} class=${`task-comment ${c.kind}`}>
        <div class="task-comment-head">
          <span class="task-comment-author">${disp(c.author)}</span>${c.kind !== "comment" && html` <span class="task-comment-kind">${c.kind}</span>`}
          <span class="task-comment-time" title=${fmtDate(c.created_at)}>${rel(c.created_at, now)}</span>
        </div>
        <div class="md" dangerouslySetInnerHTML=${{ __html: renderMarkdown(c.body) }} />
        <${AttachmentList} files=${c.attachments} />
      </li>`)}
    </ol>`}
    <form class="text-form task-thread-form" ...${text.props}>
      <div class="text-field">
        <textarea aria-label=${`Comment on task #${t.id}`} rows="3" title="Shift + Enter for a new line"
          placeholder=${t.assignee ? `Comment · ${t.assignee} gets it and answers here · Enter to post` : "Comment · Enter to post"} ...${text.field(0)} />
        ${text.mic(0)}
      </div>
      <div class="task-thread-actions">
        <${TaskPing} task=${t} holder=${holder} onPinged=${() => load()}
          knownPingAt=${Math.max(0, ...(comments || []).filter(c => c.kind === "ping").map(c => c.created_at))} />
        <button class="act" disabled=${!text.canSubmit}>${text.busy ? "posting…" : text.pending ? "transcribing…" : "post"}</button>
      </div>
      <p class="text-form-status" role="status">${text.note || status}</p>
    </form>
  </section>`;
}

// "3 comments · latest 5m ago", for a card or row; empty with none.
export function commentSummary(t, now = nowSeconds()) {
  return t.comment_count > 0 ? `${plural(t.comment_count, "comment")} · latest ${rel(t.last_comment_at, now)}` : "";
}

function TaskDetails({ task: t, fields: f, re, now, close, agentLabel, holder }) {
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
      <${TaskThread} task=${t} now=${now} holder=${holder} />
      <${TaskMeta} task=${t} fields=${f} re=${re} now=${now} />
    </div>
  </${Dialog}>`;
}

// A button around the task's #id and title that opens its detail dialog.
// Closing the dialog puts focus back on the button.
// `holder` (taskHolder) lets the dialog's ping button know what the card knows.
export function TaskOpener({ task, teams, fields, re, now, agentLabel = plainLabel, holder, className = "", children }) {
  const [open, setOpen] = useState(false);
  return html`<${Fragment}>
    <button type="button" class=${`task-open ${className}`} aria-haspopup="dialog" title=${`Open task #${task.id}`}
      onClick=${e => { e.currentTarget.focus(); setOpen(true); }}><span class="task-open-label">${children}</span></button>
    ${open && html`<${TaskDetails} task=${task} fields=${fields || taskFields(task, teams)} re=${re}
      now=${now ?? nowSeconds()} agentLabel=${agentLabel} holder=${holder} close=${() => setOpen(false)} />`}
  </${Fragment}>`;
}

// The dialog a "#N" task link in a message opens (main.js catches the click).
// The polled copy of the task is used when the state has it; an older task
// is fetched. If that fails, the link's own route shows the task instead.
export function TaskRefDialog({ id, state, close }) {
  const live = (state.tasks || []).find(t => t.id === id);
  const [fetched, setFetched] = useState(null);
  useEffect(() => {
    if (live) return;
    let on = true;
    api(`/tasks/${id}`).then(({ ok, body }) => {
      if (!on) return;
      if (ok && body?.task) setFetched(body.task);
      else { close(); location.hash = taskHref(id); }
    });
    return () => { on = false; };
  }, [id, !!live]);
  const t = live || fetched;
  if (!t) return null;
  const liveIds = (state.recipients || []).filter(r => r.pane_alive).map(r => r.user_id);
  return html`<${TaskDetails} task=${t} fields=${taskFields(t, state.teams)} now=${state.now ?? nowSeconds()}
    agentLabel=${plainLabel} holder=${taskHolder(t, state.teams, liveIds)} close=${close} />`;
}
