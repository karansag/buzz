// The owner's "ping for update" on a picked-up task, and the hint that a
// task has gone quiet. The ping is an owner comment the hub sends to the
// task's holder, asking for a status update on the task's thread.
import { html } from "htm/preact";
import { useState } from "preact/hooks";
import { api } from "./api.js";
import { rel } from "./shared.js";

// The hub takes one ping per task in this long (PING_INTERVAL in routes/tasks.py).
export const PING_INTERVAL = 10 * 60;
// A picked-up task with no word for this long gets a hint
// (STALE_HOURS in team_view.py).
export const QUIET_HOURS = 4;

const nowSeconds = () => Date.now() / 1000;

// Who a task's thread reaches (the assignee, else its team's queen) and
// whether that agent's pane is live, from the ids of the live agents. Without
// `liveIds` the liveness is unknown and the hub decides; with no holder at
// all, undefined.
export function taskHolder(t, teams, liveIds) {
  const name = t.assignee || (teams || []).find(x => x.id === t.team_id)?.queen;
  if (!name) return undefined;
  return { name, online: liveIds ? liveIds.includes(name) : undefined };
}

// "no update for 5h" when a picked-up task has not changed and its holder has
// not posted on its thread for QUIET_HOURS; "" otherwise.
export function quietHint(t, now = nowSeconds()) {
  if (t.status !== "picked_up") return "";
  const heard = Math.max(t.updated_at || 0, t.last_reply_at || 0);
  const hours = (now - heard) / 3600;
  return hours >= QUIET_HOURS ? `no update for ${Math.floor(hours)}h` : "";
}

// `holder` comes from taskHolder: an offline holder shows the button as
// offline without sending; unknown liveness lets the hub decide.
// `knownPingAt` is the latest ping a freshly read thread shows, which can be
// newer than the polled task. `onPinged` runs after a ping that may have
// been stored, to reload.
// Times are read at each render (the dashboard poll re-renders), not passed
// in: a dialog's `now` is fixed when it opens.
export function TaskPing({ task: t, holder, knownPingAt, onPinged }) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(null);  // { text, at } from the hub's answer
  const [status, setStatus] = useState("");
  const [sentAt, setSentAt] = useState(0);  // this button's own last ping, before a poll reports it
  if (t.status !== "picked_up") return null;
  const now = nowSeconds();
  const hint = quietHint(t, now);
  const lastPing = Math.max(t.last_ping_at || 0, knownPingAt || 0, sentAt);
  const pingedAgo = lastPing && now - lastPing < PING_INTERVAL ? rel(lastPing, now) : "";
  // A refusal stands until the next poll could have changed things.
  const refusal = refused && now - refused.at < 60 ? refused.text : "";
  const label = busy ? "pinging…"
    : pingedAgo ? `pinged ${pingedAgo}`
    : holder?.online === false ? `${holder.name} offline`
    : refusal || "ping for update";
  const ping = async () => {
    setBusy(true); setStatus(""); setRefused(null);
    try {
      const res = await api(`/tasks/${t.id}/ping`, { json: {} });
      if (res.ok && res.body?.ok === true) {
        setSentAt(res.body.comment.created_at);
        const d = res.body.delivery;
        if (!d.ok) setStatus(d.status === "unknown"
          ? `Unknown whether ${d.recipient} got the ping.`
          : d.status === "held" ? `Ping saved; the hub delivers it when ${d.recipient} is ready.`
          : `Ping saved, but not delivered to ${d.recipient}.`);
      } else if (res.status === 409 || res.status === 429) {
        // A clear refusal: nothing was stored or sent.
        const detail = res.body?.detail || {};
        if (res.status === 429) setSentAt(detail.last_ping_at || nowSeconds());
        else setRefused({ text: detail.error || "cannot ping", at: nowSeconds() });
        return;
      } else if (res.status && res.status < 500 && res.body?.detail?.error) {
        setStatus(`Not pinged: ${res.error}.`);
        return;
      } else {
        setStatus("Unknown whether the ping went out; check the thread.");
      }
      await onPinged?.();
    } finally { setBusy(false); }
  };
  const blocked = busy || Boolean(pingedAgo) || holder?.online === false || Boolean(refusal);
  return html`<span class="task-ping">
    ${hint && html`<span class="task-quiet" title="No task change and no post from its holder on the thread">${hint}</span>`}
    <button type="button" class="mini" disabled=${blocked} onClick=${ping}
      title=${blocked ? "" : `Ask ${holder?.name || "its holder"} to post a status update on this task's thread`}>${label}</button>
    ${status && html`<span class="task-action-error" role="status">${status}</span>`}
  </span>`;
}
