// The agents panel: team boxes with drag to change team, team settings,
// new teams, retiring offline agents, and the tile view switch.
import { agentPreview } from "./agent-preview.js";
import { confirmDialog, Dialog, showNotice } from "./dialogs.js";
import { SpawnControl } from "./spawn-control.js";
import { html } from "htm/preact";
import { useRef, useState } from "preact/hooks";
import { stopAgentPrompt, STATE, agentStatus, Bee, ErrorMark, focusHash, agentShown, harnessStyle, HarnessFilter } from "./shared.js";
import { api, setAgentTeam, stopRequest } from "./api.js";
import { machineColor, machineName } from "./machines.js";
import { AgentTiles } from "./agent-tiles.js";
import { Crown, queenRow } from "./queen.js";
import { agentHash } from "./agent-route.js";
import { readJSON, readStored, writeJSON, writeStored } from "./storage.js";
import { longPressProps } from "./long-press.js";

// Stopping kills the agent's tmux pane. If its page is open, go to another
// running agent's page, or the overview if none are left.
async function stopAgent(r, state, focusUser, refresh) {
  if (!await confirmDialog(stopAgentPrompt(r))) return;
  const result = await stopRequest(r.user_id);
  if (!result.ok) await showNotice(result.error);
  else if (focusUser === r.user_id) {
    const next = state.recipients.find(x => x.pane_alive && x.user_id !== r.user_id);
    location.hash = next ? focusHash(next.user_id) : "#/";
  }
  refresh();
}

async function retireAgents(ids, refresh) {
  const names = ids.length > 6 ? `${ids.slice(0, 6).join(", ")} and ${ids.length - 6} more` : ids.join(", ");
  if (!ids.length || !await confirmDialog(`Retire ${names}? ${ids.length > 1 ? "They leave" : "It leaves"} the dashboard and ${ids.length > 1 ? "their teams" : "its team"}. History is archived, unfinished tasks are reopened, and the names can be used again.`)) return null;
  const { ok, status, body, error } = await api("/recipients/retire", { json: { user_ids: ids } });
  try {
    if (!ok || !body) {
      await showNotice(status ? `Could not retire: ${error}` : "Could not retire. Try again.");
      return null;
    }
    if (body.kept_live.length) await showNotice(`Still running, so not retired: ${body.kept_live.join(", ")}`);
    if (Object.keys(body.failures || {}).length) await showNotice(Object.entries(body.failures)
      .map(([user, error]) => `Could not retire ${user}: ${error}`).join("\n"));
    return body;
  } finally { refresh(); }
}

function RetireButton({ ids, refresh, label, onDone = () => {} }) {
  const [busy, setBusy] = useState(false);
  return html`<button type="button" class="mini retire" disabled=${busy || !ids.length} onClick=${async e => {
    e.preventDefault(); e.stopPropagation();
    setBusy(true);
    const body = await retireAgents(ids, refresh);
    setBusy(false);
    if (body?.retired.length) onDone(body);
  }}>${busy ? "retiring…" : label}</button>`;
}

const AGENT_DRAG_TYPE = "application/x-agent-swarm-agent";

async function moveAgent(user, teamId, refresh) {
  if (!await setAgentTeam(user, teamId)) await showNotice(`Could not move ${user}. Check the hub and try again.`);
  refresh();
}

// The menu a long press or right-click on an agent opens: a new task, a move
// to another team, its page, stop. A touch screen has no other way to move an
// agent between teams.
function AgentMenu({ user, state, refresh, focusUser, onCreateTask, onDone }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const r = state.recipients.find(x => x.user_id === user);
  const teams = state.teams || [];
  const current = teams.some(t => t.id === r?.team_id) ? r.team_id : null;
  const close = () => dialog.current?.close();
  const move = async teamId => {
    setBusy(true);
    await moveAgent(user, teamId, refresh);
    close();
  };
  const choice = (teamId, label) => html`<button key=${teamId ?? "none"} type="button" role="menuitemradio"
    aria-checked=${current === teamId} disabled=${busy || current === teamId} onClick=${() => move(teamId)}>${label}</button>`;
  return html`<${Dialog} dialogRef=${dialog} className="agent-menu" label=${`Actions for ${user}`} onClose=${onDone} locked=${busy} closeOnBackdrop>
    <h2>${user}</h2>
    <div class="agent-menu-actions">
      <button type="button" class="act" disabled=${busy} onClick=${() => { onDone(); onCreateTask({ user }); }}>+ new task</button>
      <a href=${agentHash(user)} onClick=${close}>open page</a>
    </div>
    <h3 id="agent-menu-teams">move to team</h3>
    <div class="agent-menu-teams" role="menu" aria-labelledby="agent-menu-teams">
      ${teams.map(t => choice(t.id, t.name))}
      ${choice(null, "no team")}
    </div>
    <div class="agent-menu-end">
      ${r?.pane_alive && html`<button type="button" class="mini danger" disabled=${busy}
        onClick=${() => { onDone(); stopAgent(r, state, focusUser, refresh); }}>stop agent</button>`}
      <button type="button" class="mini" disabled=${busy} onClick=${close}>close</button>
    </div>
  </${Dialog}>`;
}

async function persistTeamOrder(teamIds, refresh) {
  const res = await api("/teams/reorder", { json: { order: teamIds } });
  if (res.ok) await refresh();
  else await showNotice(res.status ? `Could not save team order: ${res.error}`
    : "Could not save team order. Check the hub before moving more teams.");
}

function agentDropProps(setOver, onDropUser) {
  return {
    onDragOver: (e) => {
      if (![...e.dataTransfer.types].includes(AGENT_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(true);
    },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => {
      e.preventDefault();
      setOver(false);
      const user = e.dataTransfer.getData(AGENT_DRAG_TYPE);
      if (user) onDropUser(user);
    },
  };
}

function NewTeam({ refresh }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    const res = await api("/teams", { json: { name: name.trim() } });
    if (res.ok) {
      setName("");
      refresh();
    } else {
      setError(res.status ? res.error : "Team creation not confirmed. Check the team list before retrying.");
    }
    setBusy(false);
  };
  return html`<form class="newteam" onSubmit=${create}>
    <input type="text" placeholder="team name" value=${name} disabled=${busy}
      onInput=${e => { setName(e.target.value); setError(""); }} />
    <button class="act" type="submit" disabled=${busy}>${busy ? "creating…" : "new team"}</button>
    ${error && html`<p class="team-manage-error" role="alert">${error}</p>`}
  </form>`;
}

// Agents panel (the sidebar): a switcher between the team view, which holds
// every agent control, and a tile grid. The choice is kept per browser.
const VIEW_KEY = "agent-swarm:sidebar-agents-view";
const AGENTS_VIEWS = [["teams", "teams"], ["tiles", "tiles"]];
const COLLAPSED_TEAMS_KEY = "agent-swarm:collapsed-teams";

// Edit one team's settings without expanding its member list.
function TeamManage({ team, members, focusQueen, refresh, onDone }) {
  const [name, setName] = useState(team.name);
  const [queen, setQueen] = useState(team.queen || "");
  const [objective, setObjective] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef(null);
  const close = () => dialog.current?.close();
  const remove = async () => {
    if (busy || !await confirmDialog(`Remove team ${team.name}? Its agents keep running.`, { confirmLabel: "remove team" })) return;
    setBusy(true);
    const res = await api(`/teams/${team.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(res.status ? `Could not remove ${team.name}: ${res.error}` : `Could not remove ${team.name}: the hub did not answer.`);
      setBusy(false);
      return;
    }
    close();
    refresh();
  };
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) { setError("Team name cannot be empty."); return; }
    const body = {};
    if (trimmed !== team.name) body.name = trimmed;
    if (queen !== (team.queen || "")) {
      body.queen = queen || null;
      if (queen) body.objective = objective.trim() || null;
    }
    if (!Object.keys(body).length) { close(); return; }
    setError("");
    setBusy(true);
    const res = await api(`/teams/${team.id}`, { method: "PATCH", json: body });
    if (!res.ok) {
      setError(res.status ? res.error : "Could not save team: the hub did not answer.");
      setBusy(false);
      return;
    }
    setBusy(false);
    close();
    refresh();
  };
  const offlineQueen = team.queen && !members.some(r => r.user_id === team.queen);
  return html`<${Dialog} dialogRef=${dialog} className="team-edit-dialog" label=${`Edit team ${team.name}`}
      onClose=${onDone} locked=${busy}>
    <h2>Edit team ${team.name}</h2>
    <form class="team-manage" onSubmit=${save}>
    <label>Team name <input autofocus=${!focusQueen} type="text" aria-label="Team name" value=${name} disabled=${busy}
      onInput=${e => { setName(e.target.value); setError(""); }} /></label>
    <label>Queen <select autofocus=${focusQueen} aria-label=${`Queen of ${team.name}`} value=${queen} disabled=${busy} onChange=${e => setQueen(e.target.value)}>
      <option value="">no queen</option>
      ${members.map(r => html`<option key=${r.user_id} value=${r.user_id}>${r.user_id}${r.pane_alive ? "" : " (offline)"}</option>`)}
      ${offlineQueen && html`<option value=${team.queen}>${team.queen} (offline)</option>`}
    </select></label>
    ${queen && queen !== team.queen && html`<input type="text" aria-label="Objective for the queen" placeholder="objective (optional)"
      value=${objective} disabled=${busy} onInput=${e => setObjective(e.target.value)} />`}
    ${error && html`<p class="team-manage-error" role="alert">${error}</p>`}
    <div class="page-dialog-actions">
      <button type="button" class="mini" disabled=${busy} onClick=${close}>cancel</button>
      <button class="act" disabled=${busy}>${busy ? "saving…" : "save"}</button>
    </div>
    </form>
    <div class="team-edit-remove"><button type="button" class="mini danger" disabled=${busy}
      aria-label=${`Remove team ${team.name}`} onClick=${remove}>remove team</button></div>
  </${Dialog}>`;
}

// What a teammate chip shows, in the team boxes and the agent page's strip.
export function TeamMate({ r, team, unread, supervisor = false }) {
  const st = STATE[agentStatus(r)] || STATE.unknown;
  return html`<${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} size="small" working=${st.cls === "working"} />
    <span class="team-mate-name">${r.user_id}</span>
    <${ErrorMark} error=${r.activity?.error} />
    <${Crown} teams=${team} user=${r.user_id} />
    ${supervisor && html`<span class="crown supervisor" title="swarm supervisor">✪</span>`}
    <span class=${`status ${st.cls}`}></span>
    ${unread && html`<span class="team-mate-unread" title="new reply">●</span>`}`;
}

// Every agent control lives here. Running agents sit in outlined,
// collapsible team boxes, queen first; agents with no team come last. Each
// agent is one small chip that opens its page (which has "stop agent", the
// way to stop one on a touch screen); right-click or a long press on a chip
// opens a new task for that agent. Chips drag between groups to change
// team, or onto the stop zone that shows during a drag. The header names the
// team's queen, each team's edit button opens its settings. Offline agents can be retired.
// New teams and spawning sit at the bottom.
function TeamBees({ state, refresh, harness = null, unreadFor, focusUser = null, onCreateTask, onHold, inPage }) {
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const [managing, setManaging] = useState(null);
  const [teamDrag, setTeamDragState] = useState(null);
  // The drag also lives in a ref: pointer events that arrive before the next
  // render must see the drag that started, or a quick drag is lost.
  const teamDragRef = useRef(null);
  const setTeamDrag = (drag) => { teamDragRef.current = drag; setTeamDragState(drag); };
  const [reorderBusy, setReorderBusy] = useState(false);
  const teamRowsRef = useRef(new Map());
  const [collapsed, setCollapsed] = useState(() => new Set(readJSON(COLLAPSED_TEAMS_KEY, [])));
  // An open <details> also reports itself when it is first drawn: no change.
  const toggle = (key, open) => setCollapsed(prev => {
    if (open !== prev.has(key)) return prev;
    const next = new Set(prev);
    if (open) next.delete(key); else next.add(key);
    writeJSON(COLLAPSED_TEAMS_KEY, [...next]);
    return next;
  });
  const live = state.recipients.filter(r => r.pane_alive && agentShown(r, harness));
  const offline = state.recipients.filter(r => !r.pane_alive && !r.reserved && agentShown(r, harness));
  const teams = state.teams || [];
  const groups = teams.map(t => ({
    key: `t:${t.id}`, name: t.name, queen: t.queen,
    members: live.filter(r => r.team_id === t.id)
      .sort((a, b) => (b.user_id === t.queen) - (a.user_id === t.queen) || a.user_id.localeCompare(b.user_id)),
    gone: offline.filter(r => r.team_id === t.id).map(r => r.user_id).sort(),
    teamId: t.id,
  }));
  const loners = live.filter(r => !teams.some(t => t.id === r.team_id)).sort((a, b) => a.user_id.localeCompare(b.user_id));
  const lonersGone = offline.filter(r => !teams.some(t => t.id === r.team_id)).map(r => r.user_id).sort();
  let teamIndex = 0;
  groups.forEach(g => { g.teamIndex = g.teamId === null ? null : teamIndex++; });
  groups.push({ key: "none", name: "no team", queen: null, members: loners, gone: lonersGone, teamId: null, teamIndex: null });
  // While an agent is being dragged, move empty teams below no team so the
  // drop targets do not reflow out from under the pointer. Team order is
  // otherwise stable: the server-persisted order is the display order.
  const orderedGroups = dragging
    ? [...groups].sort((a, b) => Number(!a.members.length) - Number(!b.members.length))
    : teamDrag
      ? groups
      : groups.filter(g => g.teamId !== null || g.members.length || g.gone.length);
  const editingTeam = teams.find(t => t.id === managing?.id);
  const teamGroups = groups.filter(g => g.teamId !== null);
  // Where the dragged team lands among the others: how many of the other
  // teams sit above the pointer. The dragged team itself does not count.
  const insertionIndex = (clientY, draggedId) => {
    let at = 0;
    for (const group of teamGroups) {
      if (group.teamId === draggedId) continue;
      const el = teamRowsRef.current.get(group.teamId);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientY >= rect.top + rect.height / 2) at += 1;
    }
    return at;
  };
  const resetTeamDrag = () => setTeamDrag(null);
  const moveRelative = async (teamId, delta) => {
    if (reorderBusy) return;
    const current = teams.map(t => t.id);
    const from = current.indexOf(teamId);
    const to = Math.max(0, Math.min(current.length - 1, from + delta));
    if (from === to) return;
    const next = [...current];
    [next[from], next[to]] = [next[to], next[from]];
    setReorderBusy(true);
    await persistTeamOrder(next, refresh);
    setReorderBusy(false);
  };
  const moveTeamDrag = (e) => {
    const drag = teamDragRef.current;
    if (!drag) return;
    e.preventDefault();
    setTeamDrag({ ...drag, target: insertionIndex(e.clientY, drag.id) });
  };
  const startTeamDrag = (e, group) => {
    if (reorderBusy || (e.button !== undefined && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setTeamDrag({ id: group.teamId, target: group.teamIndex });
  };
  const finishTeamDrag = async () => {
    const drag = teamDragRef.current;
    if (!drag) return;
    const current = teams.map(t => t.id);
    const filtered = current.filter(id => id !== drag.id);
    const at = Math.max(0, Math.min(filtered.length, drag.target));
    const next = [...filtered.slice(0, at), drag.id, ...filtered.slice(at)];
    setTeamDrag(null);
    if (next.join(",") === current.join(",")) return;
    setReorderBusy(true);
    await persistTeamOrder(next, refresh);
    setReorderBusy(false);
  };
  const stopOver = over === "stop";
  // Drop an agent on a group ("t:<id>" or "none") or on the stop zone ("stop").
  const dropAgent = (user, target) => {
    const from = live.find(r => r.user_id === user);
    if (!from) return;
    if (target === "stop") return stopAgent(from, state, focusUser, refresh);
    const teamId = target === "none" ? null : Number(target.slice(2));
    if ((teams.some(t => t.id === from.team_id) ? from.team_id : null) !== teamId) moveAgent(user, teamId, refresh);
  };
  const stopDrop = agentDropProps(
    on => setOver(cur => on ? "stop" : cur === "stop" ? null : cur),
    user => { setDragging(null); dropAgent(user, "stop"); });
  const forms = html`<${NewTeam} refresh=${refresh} /><${SpawnControl} refresh=${refresh} nodes=${state.nodes || []} />`;
  return html`<div class="team-bees">
    ${!live.length && html`<p class="agent-tiles-empty">No live ${harness ? `${harnessStyle(harness).label} ` : ""}agents.</p>`}
    ${orderedGroups.map(g => {
    const busy = g.members.filter(r => agentStatus(r) === "working").length;
    const attention = g.members.filter(r => agentStatus(r) === "needs_attention").length;
    const drop = agentDropProps(
      on => setOver(cur => on ? g.key : cur === g.key ? null : cur),
      user => { setDragging(null); dropAgent(user, g.key); });
    const edit = (e, focusQueen) => {
      e.preventDefault();
      e.stopPropagation();
      setManaging({ id: g.teamId, focusQueen });
    };
    const team = g.teamId === null ? null : teams.find(t => t.id === g.teamId);
    const empty = !g.members.length && !g.gone.length;
    // The drop line: above the team the dragged one would go before, or
    // below the last team when it would go to the end.
    const others = teamDrag ? teamGroups.filter(t => t.teamId !== teamDrag.id) : [];
    const reorderClass = !teamDrag || g.teamId === null ? ""
      : others[teamDrag.target]?.teamId === g.teamId ? "reorder-before"
        : teamDrag.target >= others.length && others.at(-1)?.teamId === g.teamId ? "reorder-after" : "";
    const teamRowRef = g.teamId === null ? undefined : (el) => {
      if (el) teamRowsRef.current.set(g.teamId, el);
      else teamRowsRef.current.delete(g.teamId);
    };
    return html`<details key=${g.key} ref=${teamRowRef} data-team-id=${g.teamId} class=${`team-bees-group ${g.key === "none" ? "loose" : ""} ${empty && !dragging ? "empty" : ""} ${over === g.key ? "over" : ""} ${reorderClass} ${teamDrag?.id === g.teamId ? "dragging" : ""}`}
        open=${!collapsed.has(g.key)} onToggle=${e => toggle(g.key, e.currentTarget.open)} ...${drop}>
      <summary>${team && html`<button type="button" class="team-bees-drag" aria-label=${`Reorder team ${g.name}`} title="Drag or use arrow keys to reorder" disabled=${reorderBusy}
          onClick=${e => { e.preventDefault(); e.stopPropagation(); }}
          onPointerDown=${e => startTeamDrag(e, g)} onPointerMove=${moveTeamDrag} onPointerUp=${finishTeamDrag} onPointerCancel=${resetTeamDrag}
          onKeyDown=${e => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault(); e.stopPropagation(); moveRelative(g.teamId, e.key === "ArrowUp" ? -1 : 1);
            } else if (e.key === "Escape") { e.preventDefault(); resetTeamDrag(); }
          }}><span aria-hidden="true">⠿</span></button>`}<span class="team-bees-title"><span class="team-bees-name">${g.name}</span>
        ${team && html`<button type="button" class=${`team-bees-queen ${team.queen ? "" : "none"}`}
          aria-label=${`Choose queen for ${team.name}${team.queen ? `, currently ${team.queen}` : ""}`}
          title=${`Choose queen for ${team.name}`} aria-haspopup="dialog" onClick=${e => edit(e, true)}>
          ${team.queen ? `♛ ${team.queen}` : "no queen"}</button>`}</span>
        <span class="team-bees-counts" title=${`${g.members.length} agents${busy ? `, ${busy} working` : ""}${attention ? `, ${attention} need you` : ""}`}>${g.members.length}${attention ? html` · <span class="attn">${attention}!</span>` : ""}</span>
        ${team && html`<span class="team-bees-actions">
          <${TeamTaskButton} team=${team} onCreateTask=${onCreateTask} />
          <button type="button" aria-haspopup="dialog" aria-label=${`Manage team ${g.name}`} title=${`Edit team ${g.name}`}
            onClick=${e => edit(e, false)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
              <path d="m4 16-.8 4.8L8 20 20 8l-4-4zM14 6l4 4" /></svg>
          </button></span>`}</summary>
      <div class="team-bees-chips">${empty && dragging && html`<span class="team-bees-empty">drop here</span>`}${g.members.map(r => {
        const st = STATE[agentStatus(r)] || STATE.unknown;
        return html`<a key=${r.user_id} class=${`team-mate ${focusUser === r.user_id ? "here" : ""} ${queenRow(team, r.user_id)}`}
          aria-current=${focusUser === r.user_id ? "page" : null} href=${agentHash(r.user_id)}
          style=${`--machine:${machineColor(r.node)}`} title=${[r.user_id, machineName(r.node), harnessStyle(r.flavor).label, st.word, agentPreview(r)].filter(Boolean).join(" · ")}
          ...${longPressProps(() => onHold(r.user_id))}
          draggable="true" onDragStart=${e => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData(AGENT_DRAG_TYPE, r.user_id);
            e.dataTransfer.setData("text/plain", r.user_id);
            setDragging(r.user_id);
          }} onDragEnd=${() => { setDragging(null); setOver(null); }}>
          <${TeamMate} r=${r} team=${team} unread=${unreadFor(r.user_id)} supervisor=${state.supervisor?.user_id === r.user_id} />
        </a>`;
      })}</div>
      ${g.gone.length > 0 && html`<div class="team-bees-offline"><span title=${g.gone.join(", ")}>${g.gone.length} offline: ${g.gone.map((id, i) => html`${i ? ", " : ""}${id}<${Crown} teams=${team} user=${id} />`)}</span>
        <${RetireButton} ids=${g.gone} refresh=${refresh} label=${g.gone.length > 1 ? `retire all ${g.gone.length}` : "retire"} /></div>`}
    </details>`;
  })}
    ${editingTeam && html`<${TeamManage} team=${editingTeam}
      focusQueen=${managing.focusQueen} members=${state.recipients.filter(r => r.team_id === editingTeam.id)} refresh=${refresh} onDone=${() => setManaging(null)} />`}
    ${dragging && html`<div class=${`team-bees-stop ${stopOver ? "over" : ""}`} ...${stopDrop}>drop here to stop ${dragging}</div>`}
    ${inPage ? html`<details class="team-bees-more"><summary>new team, new agent</summary>${forms}</details>` : forms}
  </div>`;
}

/** `inPage`: on the overview of a small window, where it has to be short: the
 * forms are folded, and styles.css leaves out what a team's edit button has too. */
export function AgentsPanel({ state, refresh, harness, setHarness, unreadFor, focusUser = null, onClose, onCreateTask, inPage = false }) {
  const [view, setView] = useState(() => (readStored(VIEW_KEY) === "tiles" ? "tiles" : "teams"));
  const pick = (v) => {
    setView(v);
    writeStored(VIEW_KEY, v);
  };
  const [menuFor, setMenuFor] = useState(null);
  const live = state.recipients.filter(r => r.pane_alive && agentShown(r, harness)).length;
  return html`<div class="agents-panel">
    <div class="roster-heading"><h2>agents ${live > 0 && html`<span class="count">· ${live}</span>`}</h2>
      <${HarnessFilter} recipients=${state.recipients} harness=${harness} setHarness=${setHarness} />
      <button type="button" class="mini" aria-label="Hide agents" onClick=${onClose}>hide${inPage ? "" : " →"}</button></div>
    <div class="agents-view-switch" role="group" aria-label="Agents view">
      <span>view</span>
      ${AGENTS_VIEWS.map(([v, label]) => html`<button key=${v} type="button" aria-pressed=${view === v} onClick=${() => pick(v)}>${label}</button>`)}
    </div>
    ${view === "tiles"
      ? html`<${AgentTiles} state=${state} harness=${harness} onCreateTask=${({ user }) => setMenuFor(user)} />`
      : html`<${TeamBees} state=${state} refresh=${refresh} harness=${harness} unreadFor=${unreadFor} focusUser=${focusUser}
          onCreateTask=${onCreateTask} onHold=${setMenuFor} inPage=${inPage} />`}
    ${menuFor && state.recipients.some(r => r.user_id === menuFor) && html`<${AgentMenu} key=${menuFor} user=${menuFor} state=${state} refresh=${refresh}
      focusUser=${focusUser} onCreateTask=${onCreateTask} onDone=${() => setMenuFor(null)} />`}
  </div>`;
}

function TeamTaskButton({ team, onCreateTask }) {
  return html`<button type="button" class="team-task-button"
      aria-label=${`Create task for ${team.name}`} aria-haspopup="dialog"
      onClick=${e => { e.preventDefault(); e.stopPropagation(); onCreateTask({ team }); }}>+ task</button>`;
}
