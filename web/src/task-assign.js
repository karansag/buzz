// Who has a task: an agent, a team, or nobody.
import { html } from "htm/preact";
import { Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { assignTask, taskTarget } from "./api.js";
import { queenSuffix, teamOption } from "./queen.js";

// `agentIds`: the agents to choose from; `live`: the ones of them that run.
export function TaskAssign({ task: t, teams, agentIds, live = agentIds, refresh }) {
  const [error, setError] = useState("");
  const assign = async e => {
    const result = await assignTask(t.id, e.target.value);
    setError(result.ok ? "" : result.error);
    if (result.ok) refresh();
  };
  const ids = t.assignee && !agentIds.includes(t.assignee) ? agentIds.concat(t.assignee) : agentIds;
  return html`<${Fragment}><select title="assignee" aria-label=${`Assign task #${t.id}`} value=${taskTarget(t)} disabled=${t.status === "done"} onChange=${assign}>
      <option value="">unassigned</option>
      ${teams?.length > 0 && html`<optgroup label="teams">${teams.map(x => html`<option key=${x.id} value=${`t:${x.id}`}>${teamOption(x)}</option>`)}</optgroup>`}
      ${ids.map(a => html`<option key=${a} value=${a}>${a}${queenSuffix(teams, a)}${live.includes(a) ? "" : " (stopped)"}</option>`)}
    </select>
    ${error && html`<span class="task-action-error" role="alert">${error}</span>`}</${Fragment}>`;
}

// The same behind a button. A long list of tasks uses this: a menu of every
// agent in each of 800 tiles makes the page slow.
export function TaskAssignButton(props) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const menu = box.current.querySelector("select");
    menu.focus();
    try { menu.showPicker?.(); } catch { /* not allowed here: the menu has the focus */ }
  }, [open]);
  if (!open) return html`<button type="button" class="mini" aria-label=${`Assign task #${props.task.id}`} onClick=${() => setOpen(true)}>assign</button>`;
  return html`<span class="task-assign" ref=${box}><${TaskAssign} ...${props} /></span>`;
}
