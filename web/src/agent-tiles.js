// The sidebar's tile view: one tile per running agent.
import { html } from "htm/preact";
import { agentPreview } from "./agent-preview.js";
import { longPressProps } from "./long-press.js";
import { machineColor, machineName } from "./machines.js";
import { Crown, queenRow } from "./queen.js";
import { Bee, STATE, agentShown, agentStatus, focusHash, harnessStyle } from "./shared.js";

// Native links keep every agent reachable by touch and keyboard without a map.
export function AgentTiles({ state, harness = null, onCreateTask }) {
  const agents = (state.recipients || []).filter(r => r.pane_alive && agentShown(r, harness));
  return html`<nav class="agent-tiles" aria-label="Live agents">
    <div class="agent-tiles-heading"><span>${agents.length} live agents</span><span>Tap a bee to open · hold for a task</span></div>
    <div class="bee-grid">${agents.map(r => {
      const status = agentStatus(r);
      const st = STATE[status] || STATE.unknown;
      const harness = harnessStyle(r.flavor);
      return html`<a key=${r.user_id} class=${`bee-tile ${queenRow(state.teams, r.user_id)}`} href=${focusHash(r.user_id)}
        ...${longPressProps(() => onCreateTask({ user: r.user_id }))}
        title=${[r.user_id, machineName(r.node), harness.label, st.word, agentPreview(r)].filter(Boolean).join(" · ")} style=${`--machine:${machineColor(r.node)}`}>
        <${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} working=${status === "working"} />
        <span class="bee-name">${r.user_id}<${Crown} teams=${state.teams} user=${r.user_id} /></span>
        <span class="bee-machine">${machineName(r.node)}</span>
        <span class="bee-state"><span class=${`status ${st.cls}`} aria-hidden="true"></span>${st.word} · ${harness.mark} ${harness.label}</span>
      </a>`;
    })}</div>
    ${!agents.length && html`<p class="agent-tiles-empty">No live ${harness ? `${harnessStyle(harness).label} ` : ""}agents. Offline agents are listed under their team.</p>`}
  </nav>`;
}
