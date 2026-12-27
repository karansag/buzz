// The lines under the header about agents that cannot take messages
// (agent_swarm/stuck.py). One stays until its agent takes messages again. It
// opens to the bottom of the agent's screen, with the terminal's own input.
import { html } from "htm/preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "./api.js";
import { requestFullTerminal } from "./full-terminal.js";
import { useLowBandwidth } from "./low-bandwidth.js";
import { PEEK_MS, focusHash } from "./shared.js";
import { TerminalInput, terminalRuns } from "./terminal.js";
import { trimAnsiEnd } from "./ansi.js";
import { usePoll } from "./use-poll.js";

const LINES = 12;
export const lasted = minutes => minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;

export function Screen({ user }) {
  const [data, setData] = useState(null);
  const [asked, setAsked] = useState(0);
  const low = useLowBandwidth();
  const look = async signal => {
    const { body } = await api(`/api/peek/${encodeURIComponent(user)}`, { signal });
    if (!signal.aborted && body) setData(body);
  };
  usePoll(look, low ? null : PEEK_MS, [user]);
  useEffect(() => {
    if (!low) return;
    const controller = new AbortController();
    look(controller.signal);
    return () => controller.abort();
  }, [low, asked]);
  const text = data?.text && trimAnsiEnd(data.text).split("\n").slice(-LINES).join("\n");
  return html`<div class="stuck-screen">
    ${data?.error ? html`<p class="err">could not capture pane: ${data.error}</p>`
      : html`<pre aria-label=${`The last lines of ${user}'s screen`}>${data ? terminalRuns(text || "") : "capturing pane…"}</pre>`}
    <${TerminalInput} user=${user} onSent=${() => setTimeout(() => setAsked(n => n + 1), 400)} />
  </div>`;
}

function Line({ agent, here }) {
  // On the agent's own page the screen is open from the start.
  const [open, setOpen] = useState(here);
  useEffect(() => { if (here) setOpen(true); }, [here]);
  const user = agent.user_id;
  return html`<li>
    <p><span role="status"><a href=${focusHash(user)}>${user}</a> has not taken messages for ${lasted(agent.minutes)}: ${agent.why}. <span class="stuck-count">${agent.waiting} waiting</span></span>
      ${agent.running && html`<span class="stuck-buttons"><button type="button" class="mini" aria-expanded=${open} aria-label=${`${open ? "Hide" : "Show"} ${user}'s screen`} onClick=${() => setOpen(!open)}>${open ? "hide screen" : "show screen"}</button>
      <button type="button" class="mini" aria-label=${`Open ${user}'s terminal`} onClick=${() => { location.hash = focusHash(user); requestFullTerminal(user); }}>terminal</button></span>`}</p>
    ${open && agent.running && html`<${Screen} user=${user} />`}
  </li>`;
}

export function StuckAgents({ stuck, focusUser }) {
  if (!stuck?.length) return null;
  const list = html`<ul class="stuck" aria-label="Agents that cannot take messages">
    ${stuck.map(agent => html`<${Line} key=${agent.user_id} agent=${agent} here=${agent.user_id === focusUser} />`)}
  </ul>`;
  // More than two would push the page away.
  return stuck.length < 3 ? list : html`<details class="stuck-many">
    <summary role="status">${stuck.length} agents cannot take messages</summary>${list}</details>`;
}
