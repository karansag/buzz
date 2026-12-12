// The swarm supervisor, pinned under the header on every view, so the owner
// reaches it in one click. It reads `state.supervisor` from the polled state
// and hides when nobody holds the role.
import { html } from "htm/preact";
import { Bee, STATE, agentStatus, focusHash } from "./shared.js";
import { agentPreview } from "./agent-preview.js";

export function SupervisorPin({ state, focusUser }) {
  const id = state.supervisor?.user_id;
  if (!id) return null;
  const r = (state.recipients || []).find(a => a.user_id === id);
  const st = r ? STATE[agentStatus(r)] || STATE.unknown : STATE.stopped;
  const line = r ? agentPreview(r) : "not registered";
  const here = focusUser === id;
  return html`<a class=${`supervisor-pin ${here ? "on" : ""}`} href=${focusHash(id)}
    aria-current=${here ? "page" : null} aria-label=${`Open supervisor ${id}`}
    title=${line ? `${id} (${st.word}): ${line}` : `${id} (${st.word})`}>
    ${r ? html`<${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} size="small" working=${st.cls === "working"} />`
        : html`<span class="crown supervisor" aria-hidden="true">✪</span>`}
    <span class="supervisor-pin-label"><span aria-hidden="true">✪</span> supervisor</span>
    <span class="supervisor-pin-name">${id}</span>
    <span class=${`status ${st.cls}`} title=${st.word}></span>
    ${line && html`<span class="supervisor-pin-line">${line}</span>`}
    <span class="supervisor-pin-go" aria-hidden="true">→</span>
  </a>`;
}
