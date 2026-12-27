// What the owner can do with a recording that has no words yet: in the chat,
// where it is a message, and under the text field it was made in.
import { html } from "htm/preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { KEEP_RECORDING_MS, find, recordingNote, retry, useOutbox, withdraw } from "./outbox.js";
import { readSound } from "./recordings.js";
import { confirmDialog } from "./dialogs.js";
import { stopSpeaking } from "./voice.js";

export const recordingLength = ({ ms }) => {
  const s = Math.max(1, Math.round((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// Where a recording stands, in a few words.
export function recordingLabel(item) {
  if (!item.recording.ready && item.state !== "failed") return "saving the recording…";
  if (item.state !== "failed") return item.into ? "transcribing…" : "transcribing, then sending…";
  const note = `${recordingNote(item)}${item.into ? "" : item.kind === "transient" ? "" : ". Not sent"}`;
  if (item.kind === "transient") return `${note} (retrying by itself)`;
  if (item.kind === "lost") return note;
  const until = new Date(item.ts * 1000 + KEEP_RECORDING_MS).toLocaleDateString([], { month: "short", day: "numeric" });
  return `${note}. Kept on this device until ${until}`;
}

// Play and try again, for either place.
export function RecordingButtons({ item }) {
  const audio = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [note, setNote] = useState("");
  const stop = () => {
    const playedNow = audio.current;
    audio.current = null;
    if (playedNow) { playedNow.pause(); URL.revokeObjectURL(playedNow.src); }
    setPlaying(false);
  };
  useEffect(() => stop, []);
  const play = async () => {
    if (audio.current) return stop();
    setNote("");
    try {
      const sound = await readSound(item.client_id);
      if (!sound) throw new Error();
      stopSpeaking();
      const next = audio.current = new Audio();
      next.src = URL.createObjectURL(new Blob([sound.data], { type: sound.type }));
      next.onended = stop;
      setPlaying(true);
      await next.play();
    } catch { stop(); setNote("could not play it"); }
  };
  return html`${item.recording.ready && item.kind !== "lost" && html`<button type="button" class="mini" onClick=${play}>${playing ? "stop" : "play"}</button>`}
    ${item.state === "failed" && item.kind !== "lost" && html`<button type="button" class="mini" onClick=${() => retry(item.client_id)}>try again</button>`}
    ${note && html`<span class="ctx" role="status">${note}</span>`}`;
}

// The recordings of a text field that still have no words after the first try,
// and those whose words wait while the form is sent.
export function Recordings({ into, sending = false }) {
  const items = useOutbox().filter(i => i.recording && into.includes(i.into) && (i.words === undefined ? i.state === "failed" || i.attempts : sending && !i.placed));
  const remove = async item => {
    if (await confirmDialog("Delete this recording? Its words are not in the text.", { confirmLabel: "delete" }) && find(item.client_id)?.into) withdraw(item);
  };
  return items.map(item => html`<div key=${item.client_id} class="kept-recording" role="status">
    <span>🎤 ${recordingLength(item.recording)} · ${item.words === undefined ? recordingLabel(item) : "transcribed, waits until this is sent"}</span>
    ${item.words === undefined && html`<span class="kept-recording-actions"><${RecordingButtons} item=${item} />
      <button type="button" class="mini" onClick=${() => remove(item)}>delete</button></span>`}
  </div>`);
}
