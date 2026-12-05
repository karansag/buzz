import { html } from "htm/preact";
import { useState } from "preact/hooks";
import { confirmDialog } from "./dialogs.js";
import { api } from "./api.js";

export async function trashTask(task) {
  if (!await confirmDialog(`Permanently trash task #${task.id}: ${task.title}? This cannot be undone. Agent conversations and working files are kept.`)) return false;
  const res = await api(`/tasks/${task.id}`, { method: "DELETE" });
  if (!res.ok) throw new Error(res.status ? `Could not trash task: ${res.error}.` : "Trash not confirmed.");
  return true;
}

export function TaskTrash({ task, refresh, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const remove = async () => {
    setBusy(true); setError("");
    try {
      if (!await trashTask(task)) return;
      onDeleted?.(); refresh();
    } catch (err) {
      setError(`${err.message} Refresh to check the task before retrying.`);
    } finally { setBusy(false); }
  };
  return html`<span class="task-trash"><button type="button" class="mini danger" disabled=${busy}
    title=${`Permanently trash task #${task.id}`} onClick=${remove}>${busy ? "trashing…" : "⌫ trash"}</button>
    ${error && html`<span role="alert" class="tnote-err">${error}</span>`}</span>`;
}
