import { html } from "htm/preact";
import { useState } from "preact/hooks";
import { api } from "./api.js";
import { ENTER_HINT, useTextForm } from "./text-form.js";

const NOTE_LIMIT = 1000;

function NoteForm({ agent, save, cancel }) {
  const [note, setNote] = useState(agent.owner_note || "");
  const [clearing, setClearing] = useState(false);
  const tooLong = note.length > NOTE_LIMIT; // dictated words are not held to maxLength
  const text = useTextForm({ place: `note:${agent.user_id}`,
    fields: [{ value: note, set: setNote, what: "your note" }],
    ready: () => !clearing && !tooLong, submit: () => save(note),
    waiting: "Transcribing, then saving the note…", failed: "Note not saved; draft kept.",
  });
  const locked = text.locked || clearing;
  return html`<form class="text-form" ...${text.props}>
    <div class="text-form-heading">Your note</div>
    <div class="text-field">
      <textarea aria-label=${`Your note for ${agent.user_id}`} maxLength=${NOTE_LIMIT} rows="2"
        placeholder=${`Enter to save · ${ENTER_HINT}`} ...${text.field(0)} />
      ${text.mic(0)}
    </div>
    ${text.recordings()}
    <div class="owner-note-actions"><button class="mini" disabled=${!text.canSubmit}>${text.busy ? "saving…" : text.pending ? "transcribing…" : "save note"}</button>
      <button type="button" class="mini" disabled=${locked} onClick=${() => { text.drop(); cancel(); }}>cancel</button>
      ${agent.owner_note && html`<button type="button" class="mini" disabled=${locked}
        onClick=${async () => { text.drop(); setClearing(true); if (!await text.holding(() => save(""))) setClearing(false); }}>clear note</button>`}</div>
    ${tooLong && html`<p class="text-form-status" role="alert">The note is too long: ${note.length} characters, the limit is ${NOTE_LIMIT}.</p>`}
    ${text.note && html`<p class="text-form-status" role="status">${text.note}</p>`}
  </form>`;
}

export function OwnerNote({ agent, refresh }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const save = async value => {
    setError("");
    const res = await api(`/agents/${encodeURIComponent(agent.user_id)}/owner-note`, { method: "PUT", json: { text: value } });
    if (res.ok) { setEditing(false); refresh?.(); }
    else setError(res.status ? `Could not save note: ${res.error}` : "Could not save note: the hub did not answer.");
    return !!res.ok;
  };
  const edit = on => { setError(""); setEditing(on); };
  return html`<div class="owner-note" aria-label=${`Owner note for ${agent.user_id}`}>
    ${editing ? html`<${NoteForm} agent=${agent} save=${save} cancel=${() => edit(false)} />`
      : html`<button type="button" class=${agent.owner_note ? "owner-note-edit" : "mini"} aria-label=${`${agent.owner_note ? "Edit" : "Add"} owner note for ${agent.user_id}`}
      onClick=${() => edit(true)}>
      ${agent.owner_note ? `📌 you: ${agent.owner_note}` : "add a note"}</button>`}
    ${error && html`<span role="alert">${error}</span>`}
  </div>`;
}
