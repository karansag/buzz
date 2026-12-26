import { html } from "htm/preact";
import { useState } from "preact/hooks";
import { patchTask } from "./api.js";
import { ENTER_HINT, useTextForm } from "./text-form.js";

function VerificationForm({ taskId, complete, cancel }) {
  const [note, setNote] = useState("");
  const text = useTextForm({ place: `verify:${taskId}`,
    fields: [{ value: note, set: setNote, what: "the verification note" }],
    ready: live => !!note.trim() || live === 0, submit: () => complete(note.trim()),
    waiting: "Transcribing, then completing the task…", failed: "Task not completed; note kept.",
  });
  return html`<form class="text-form task-verification" ...${text.props}>
    <div class="text-form-heading">Verification note</div>
    <div class="text-field">
      <textarea aria-label=${`Verification note for task #${taskId}`} rows="3" autofocus
        placeholder="How to use or verify the result, and where to look." ...${text.field(0)} />
      ${text.mic(0)}
    </div>
    ${text.recordings()}
    <div class="text-form-actions">
      <span class="text-form-hint">Enter to complete · ${ENTER_HINT}</span>
      <button type="button" class="mini" disabled=${text.locked} onClick=${() => { text.drop(); cancel(); }}>cancel</button>
      <button class="mini" disabled=${!text.canSubmit}>${text.busy ? "updating…" : text.pending ? "transcribing…" : "complete task"}</button>
    </div>
    ${text.note && html`<p class="text-form-status" role="status">${text.note}</p>`}
  </form>`;
}

// One completion action across the board, agent page, and honeycomb detail.
// The server requires a verification note; ask for it only when the task lacks one.
export function TaskStatusActions({ task, refresh }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const change = async patch => {
    setBusy(true);
    setError("");
    try {
      const result = await patchTask(task.id, patch);
      if (!result.ok) { setError(result.error); return false; }
      setEditing(false);
      await refresh();
    } catch {
      setError("Could not update the task. Try again.");
      return false;
    } finally { setBusy(false); }
  };
  const complete = note => (note ? change({ status: "done", note }) : setEditing(true));

  return html`<div class=${`task-status-actions ${editing ? "editing" : ""}`}>
    ${task.status === "done"
      ? html`<button type="button" class="mini" disabled=${busy}
          onClick=${() => change({ status: task.assignee || task.team_id ? "picked_up" : "open" })}>reopen</button>`
      : html`${task.status === "open" && html`<button type="button" class="mini"
          disabled=${busy || !(task.assignee || task.team_id)}
          title=${task.assignee || task.team_id ? "Start work on this task" : "Assign this task first"}
          onClick=${() => change({ status: "picked_up" })}>start work</button>`}
        ${!editing && html`<button type="button" class="mini" disabled=${busy}
          onClick=${() => complete((task.note || "").trim())}>${busy ? "updating…" : "complete task"}</button>`}`}
    ${editing && task.status !== "done" && html`<${VerificationForm} taskId=${task.id} complete=${complete}
      cancel=${() => { setEditing(false); setError(""); }} />`}
    ${error && html`<span class="task-action-error" role="alert">${error}</span>`}
  </div>`;
}
