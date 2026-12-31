// An agent's page: its status, controls, conversations, and tasks.
import { oldBuzz } from "./machines.js";
import { shortcut } from "./shortcuts.js";
import { contextChip } from "./context.js";
import { OwnerNote } from "./owner-note.js";
import { isWaiting } from "./chat-message.js";
import { OWNER_PAGE, useAgentHistory } from "./agent-history.js";
import { useConversationSearch, ConversationSearchBar } from "./conversation-search.js";
import { ModelLabel } from "./model-label.js";
import { useKeptLines } from "./kept-lines.js";
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { goBackTo, useKept } from "./place.js";
import { STATE, agentStatus, Bee, MachineBadge, rel, mergeLines, SUMMARY_SOURCE, pairKey, disp, harnessStyle, isServiceSender, retiredLabel } from "./shared.js";
import { BoardLink } from "./board.js";
import { historyHash } from "./history.js";
import { stepTeammate, teammates } from "./teammates.js";
import { Crown } from "./queen.js";
import { pinsOf } from "./pins.js";
import { agentHash, parseAgentRoute } from "./agent-route.js";
import { AgentControls } from "./agent-controls.js";
import { MessageComposer } from "./composer.js";
import { AgentTaskRow } from "./tasks.js";
import { TeamMate } from "./team-bees.js";
import { Scope } from "./terminal.js";
import { gapLabel, setSwitchCarry, switchCarry, Thread } from "./thread.js";
import { useVoiceStatus } from "./voice.js";
import { WalkiePanel, WalkieToggle, setWalkieMode, useWalkieMode, walkieAvailable } from "./walkie.js";

// What the agent is doing now, then what it did before, newest first. The
// poll carries the newest few lines and the count; opening "earlier updates"
// fetches the rest.
function Doing({ user, summaries, total = summaries.length, now }) {
  const [open, setOpen] = useState(false);
  const key = `${total}|${summaries.map(s => `${s.ts} ${s.source}`).join(",")}`;
  const kept = useKeptLines(user, key, open && total > summaries.length);
  if (summaries.length === 0) {
    return html`<div class="doing-box empty-doing" title="Claude Code and Codex pane titles show up here too.">No status yet.
      Agents post one with <code>buzz status "working on …"</code></div>`;
  }
  // Older lines fetched before the newest poll may miss lines between the
  // two: show them only once a fetch has caught up with the poll.
  const lines = kept.fresh ? mergeLines(summaries, kept.lines) : summaries;
  const cur = lines.find(s => s.source !== "owner");
  const past = lines.filter(s => s !== cur).slice(0, 19);
  const earlier = Math.min(19, Math.max(past.length, total - (cur ? 1 : 0)));
  const line = (s) => html`<span class="src" title=${SUMMARY_SOURCE[s.source] || s.source}>${s.source === "owner" ? "📌" : s.source === "agent" ? "✎" : "▭"}</span>`;
  const newest = cur && html`<span class="now">${line(cur)} ${cur.text}</span> <span class="age">· ${rel(cur.ts, now)}</span>`;
  if (!earlier) return html`<div class="doing-box">${newest}</div>`;
  return html`<details class="doing-box status-history" onToggle=${e => setOpen(e.currentTarget.open)}>
    <summary title=${open ? "Hide the earlier updates" : "Show the whole status and the earlier updates"}>${newest}<span class="earlier">${earlier}<span class="earlier-word"> earlier</span></span></summary>
    <ol class="past">
      ${past.map(s => html`<li>${line(s)} ${s.source === "owner" ? (s.text ? `you noted: ${s.text}` : "you cleared your note") : s.text} <span class="age">· ${rel(s.ts, now)}</span></li>`)}
      ${past.length < earlier && (kept.failed
        ? html`<li class="loading-older" role="status">Could not load older updates. <button type="button" class="h-more" onClick=${kept.retry}>try again</button></li>`
        : html`<li class="loading-older" role="status">Loading older updates…</li>`)}
    </ol>
  </details>`;
}

// Alt+[ / Alt+] step through the agent's team, from anywhere on the page,
// including the reply box. Matched by physical key: on a Mac, Option+[ is a
// typed character. Vimium only binds keys outside text fields, and Chrome
// leaves Alt+brackets free (Alt+digits switch tabs on Linux).
export function useTeammateKeys(members) {
  // One listener for the app's lifetime, so it never detaches: the agent page
  // remounts on every switch, and a listener owned by it was gone for a few
  // frames while the next page mounted, long enough for a second quick Alt+]
  // to vanish (task #542, about one run in seven under load).
  // The agent to step from is read from the URL, not the rendered page: a
  // second Alt+] pressed before the last switch has rendered must step from
  // where the URL already is, or it lands on the wrong teammate.
  const current = useRef(null);
  current.current = members;
  useEffect(() => {
    const onKey = (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || document.querySelector("dialog[open]")) return;
      const members = current.current;
      const here = parseAgentRoute(location.hash)?.user ?? null;
      const by = e.code === "BracketRight" ? 1 : e.code === "BracketLeft" ? -1 : 0;
      const known = members && members.some(m => m.user_id === here);
      const next = by && known && stepTeammate(members, here, by);
      if (!next) return;
      e.preventDefault();
      setSwitchCarry({
        composer: !!document.activeElement?.closest?.(".thread .composer"),
        focus: !!document.querySelector(".thread.focused"),
      });
      location.hash = agentHash(next);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
}

function TeamStrip({ crew, user, unreadFor }) {
  const strip = useRef(null);
  // The strip is one row: bring this agent into it, and never move the page.
  useLayoutEffect(() => {
    const here = strip.current.querySelector(".here");
    if (here) strip.current.scrollLeft = here.offsetLeft - strip.current.offsetLeft - (strip.current.clientWidth - here.offsetWidth) / 2;
  }, [user]);
  return html`<nav ref=${strip} class="team-strip" aria-label=${`Team ${crew.team.name}`}>
    <span class="team-strip-name">${crew.team.name}</span>
    <${BoardLink} team=${crew.team} />
    ${crew.members.map(m => {
      const st = STATE[agentStatus(m)] || STATE.unknown;
      const here = m.user_id === user;
      return html`<a key=${m.user_id} href=${agentHash(m.user_id)}
        class=${`team-mate ${here ? "here" : ""}`} aria-current=${here ? "page" : null}
        title=${`${m.user_id} · ${st.word}\n${shortcut("teammates")} go through the team`}>
        <${TeamMate} r=${m} team=${crew.team} unread=${unreadFor(m.user_id)} />
      </a>`;
    })}
  </nav>`;
}

// The feed updates status and adds arrivals between history polls. Keep
// local sends even when the hub has not seen them. Before the first page
// arrives, show at most a page of owner chat plus outstanding sends.
function useRows(history, recent, hides, previewLimit) {
  return useMemo(() => {
    const rows = new Map(history.messages.filter(m => !hides?.(m)).map(m => [m.id, m]));
    const newest = history.messages.reduce((max, m) => Math.max(max, m.id), 0);
    let start = 0;
    if (!history.loaded && recent.length > previewLimit) {
      const end = recent.findIndex(m => m.outbox);
      start = (end < 0 ? recent.length : end) - previewLimit;
      const lastSend = recent.findLastIndex(m => m.sender === "owner" && !m.outbox);
      const held = recent.findIndex(isWaiting);
      if (lastSend >= 0) start = Math.min(start, lastSend);
      if (held >= 0) start = Math.min(start, held);
    }
    for (const m of recent.slice(Math.max(0, start))) {
      if (m.outbox || rows.has(m.id) || m.id > newest) rows.set(m.id, m);
    }
    return [...rows.values()].sort((a, b) => a.ts - b.ts || a.id - b.id);
  }, [history.messages, history.loaded, recent, hides, previewLimit]);
}

export function FocusView({ user, messageId = null, state, refresh, freshIds, unreadFor, returnState, onCreateTask }) {
  const [showAgentChats, setShowAgentChats] = useState(!!returnState?.showPeers);
  if (returnState) returnState.showPeers = showAgentChats;
  const [showTasks, setShowTasks] = useKept("tasks", false);
  const history = useAgentHistory(user, "owner", returnState && (returnState.owner ??= {}));
  const peers = useAgentHistory(user, "peers", returnState && (returnState.peers ??= {}), showAgentChats);
  const conversationSearch = useConversationSearch(user, returnState);
  const feed = useMemo(() => {
    const owner = [], others = [];
    for (const m of state.messages) {
      if (m.sender !== user && m.recipient !== user) continue;
      (m.sender === "owner" || m.recipient === "owner" ? owner : others).push(m);
    }
    return { owner, others };
  }, [user, state.messages]);
  // The first peer message can arrive after the first history page, then
  // leave the feed before anyone opens the section. Remember it across Back.
  const seenPeer = useRef(!!returnState?.seenPeer);
  if (feed.others.length) {
    seenPeer.current = true;
    if (returnState) returnState.seenPeer = true;
  }
  const ownerRows = useRows(history, feed.owner, state.outboxHides, OWNER_PAGE);
  const peerRows = useRows(peers, feed.others, state.outboxHides, Infinity);
  // A deep link need not say which history it belongs to. A peer target
  // outside the feed is identified by the hub on the first around lookup.
  const peerLink = messageId && (peerRows.some(m => m.id === messageId)
    || (history.lookup.id === messageId && history.lookup.status === "peer"));
  const target = peerLink ? peers : history;
  const jumpId = messageId && (peerLink ? peerRows : ownerRows).some(m => m.id === messageId) ? messageId : null;
  const look = target.lookup;
  useEffect(() => { if (peerLink) setShowAgentChats(true); }, [messageId, peerLink]);
  useEffect(() => {
    if (!messageId || jumpId || !target.loaded || target.busy || look.id === messageId) return;
    target.loadAround(messageId);
  }, [messageId, jumpId, target.loaded, target.busy, look.id, peerLink]);
  const crew = useMemo(() => teammates(state.recipients, state.teams, user), [state.recipients, state.teams, user]);
  const [terminal, setTerminal] = useState(false);
  const terminalButton = useRef(null);
  // Walkie-talkie mode before the first message, when there is no thread yet.
  const voice = useVoiceStatus();
  const walkieMode = useWalkieMode(user);
  // Arriving by a teammate switch: put the cursor back in the reply box.
  useEffect(() => {
    const carry = switchCarry;
    setSwitchCarry(null);
    if (carry?.composer) requestAnimationFrame(() => document.querySelector(".thread .composer textarea")?.focus());
  }, [user]);
  const registered = new Set(state.recipients.map(x => x.user_id));
  const r = state.recipients.find(x => x.user_id === user);
  const archived = state.retired_agents?.find(x => x.archive_id === user);
  const service = isServiceSender(user);
  const readOnly = !!archived || service;
  if (!r && !readOnly) return html`<div class="empty">No agent named "${user}".
    <br /><br /><button class="mini" onClick=${() => goBackTo("#/")}>back to overview</button></div>`;
  const flavor = (r?.flavor || "generic").toLowerCase();
  const status = r ? agentStatus(r) : "unknown";
  const st = STATE[status] || STATE.unknown;
  const detail = r?.activity?.detail;
  const old = r ? oldBuzz((state.nodes || []).find(n => n.name === r.node)) : null;
  const ctx = r?.pane_alive ? contextChip(r.activity?.context) : null;
  // A queen's page also lists her teams' tasks, whoever now holds them.
  const queened = (state.teams || []).filter(t => t.queen === user);
  const teamIds = new Set(queened.map(t => t.id));
  const myTasks = state.tasks.filter(t => t.assignee === user || teamIds.has(t.team_id));
  const agentIds = state.recipients.filter(x => x.pane_alive).map(x => x.user_id);
  const taskIds = archived || agentIds.includes(user) ? agentIds : agentIds.concat(user);
  const groups = new Map();
  for (const m of peerRows) {
    if (m.sender !== user && m.recipient !== user) continue;
    const k = pairKey(m.sender, m.recipient);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }
  const hasOwnerThread = ownerRows.length > 0;
  const peerThreads = [...groups.values()]
    .sort((a, b) => b.at(-1).ts - a.at(-1).ts || b.at(-1).id - a.at(-1).id);
  const hasPeers = history.hasPeers || seenPeer.current || peerThreads.length > 0 || peerLink;
  const looseGaps = peers.gaps.filter(gap => !peerThreads.some(msgs =>
    msgs.some(m => m.id === gap.after) && msgs.some(m => m.id === gap.before)));
  const peerChatsId = `agent-chats-${encodeURIComponent(user)}`;
  const tasksId = `agent-tasks-${encodeURIComponent(user)}`;
  const openTasks = myTasks.filter(t => t.status !== "done").length;
  const newTask = readOnly ? null : () => onCreateTask({ user });
  const renderThread = msgs => {
    const owner = msgs === ownerRows;
    const source = owner ? history : peers;
    const [a, b] = pairKey(msgs[0].sender, msgs[0].recipient).split(" ");
    const key = pairKey(a, b);
    const saved = owner ? returnState : returnState && (returnState.peers[key] ??= {});
    return html`<${Thread} key=${key} a=${a} b=${b} msgs=${msgs} page=${user} agents=${registered}
      freshIds=${freshIds} now=${state.now} refresh=${refresh}
      search=${owner ? conversationSearch : null}
      jumpTo=${jumpId && msgs.some(m => m.id === jumpId) ? jumpId : null}
      gaps=${source.gaps} loadGap=${source.loadGap}
      older=${{ more: source.more, busy: source.busy, error: source.error, load: source.loadOlder }}
      pins=${pinsOf(state.pins, a, b)} readOnly=${readOnly}
      returnState=${saved} caughtUp=${source.caughtUp}
      newTask=${owner ? newTask : null}
      working=${owner && status === "working"} queued=${!!r?.activity?.queued} />`;
  };
  return html`<div class="agent-page">
    <div class="focus-top">
      <button type="button" class="focus-back" aria-label="back to overview" onClick=${() => goBackTo("#/")}>←<span class="focus-back-word"> back to overview</span></button>
      ${newTask && html`<button type="button" class="team-board-link team-task-button" aria-haspopup="dialog"
        aria-label=${`Create task for ${user}`} title="New task (Alt+T)" onClick=${newTask}>+ task</button>`}
      ${crew && html`<${TeamStrip} crew=${crew} user=${user} unreadFor=${unreadFor} />`}
    </div>
    ${service ? html`<h1>${user}</h1>` : archived ? html`<h1>${retiredLabel(archived)}</h1>
      <${Doing} key=${archived.archive_id} user=${archived.archive_id} summaries=${archived.summaries || []} total=${archived.summary_total} now=${state.now} />` : html`<div class="fhead">
      <${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} working=${status === "working"} />
      <div class="who">
        <div class="nm">${user}<${Crown} teams=${state.teams} user=${user} word=${true} teamName=${true} /><span class=${`status ${st.cls}`} title=${st.word}></span></div>
        <div class="meta">
          <span class="meta-group">
            <span class="meta-item"><span class="chip">${harnessStyle(flavor).mark} ${flavor}</span> <${ModelLabel} r=${r} refresh=${refresh} /></span>
          </span>
          <span class="meta-group">
            <span class="meta-item"><${MachineBadge} node=${r.node} /></span>
            ${old && html`<span class="meta-item old-buzz" title=${old.title}>Buzz on ${r.node} ${old.text}</span>`}
            <span class="meta-item">pane <b>${r.pane_label}</b>${r.pane_alive ? "" : " (stopped)"}</span>
          </span>
          <span class="meta-group">
            <span class="meta-item joined">joined ${rel(r.registered_at, state.now)}</span>
            ${ctx && html`<span class="meta-item"><span class=${`ctx-use ${ctx.level}`} title=${ctx.title}>${ctx.text}</span></span>`}
            <span class="meta-item"><span style=${`color:${st.color}`}>${st.word}</span></span>
            ${status === "needs_attention" && detail ? html`<span class="attn">${detail}</span>` : ""}${r.activity?.error ? html`<span class="agent-error">! ${r.activity.error}</span>` : ""}
          </span>
        </div>
        <${AgentControls} key=${user} r=${r} refresh=${refresh}
          terminal=${terminal} toggleTerminal=${() => setTerminal(on => !on)} terminalButton=${terminalButton} />
        ${r.conversation_note && html`<div class="inst" role="status">${r.conversation_note}</div>`}
        ${r.instructions && html`<div class="inst">"${r.instructions}"</div>`}
      </div>
    </div>
    <h2 class="sr-only">status updates</h2>
    <${Doing} key=${user} user=${user} summaries=${r.summaries || []} total=${r.summary_total} now=${state.now} />
    ${r.owner_note && html`<${OwnerNote} key=${user} agent=${r} refresh=${refresh} />`}
    <${Scope} key=${user} user=${user} open=${terminal} setOpen=${setTerminal} button=${terminalButton} />`}
    <h2 class="sr-only">conversations</h2>
    ${history.error && html`<p role="status">${history.error}</p>`}
    ${!hasOwnerThread && !history.loaded && !history.error && html`<p role="status">Loading conversation history…</p>`}
    ${messageId && look.id === messageId && look.status === "loading" && html`<p role="status">Loading the linked message…</p>`}
    ${messageId && look.id === messageId && look.status === "missing" && html`<p class="jump-missing" role="status">
      Message #${messageId} is not part of this conversation.</p>`}
    ${messageId && look.id === messageId && look.status === "failed" && html`<p role="status">
      Could not load message #${messageId}.
      <button type="button" class="mini" onClick=${() => target.loadAround(messageId)}>try again</button></p>`}
    ${hasOwnerThread ? renderThread(ownerRows) : html`<div class="thread">
      <${ConversationSearchBar} search=${conversationSearch} />
      ${hasPeers
        ? html`<div class="bar">${disp("owner")} <span class="swap">⇄</span> ${user}</div>`
        : history.loaded && html`<div class="empty">No conversation history.</div>`}
      ${!readOnly && walkieAvailable(voice) && html`<div class="lone-walkie">
        <${WalkieToggle} on=${walkieMode} toggle=${() => setWalkieMode(user, !walkieMode)} /></div>`}
      ${!readOnly && walkieMode && walkieAvailable(voice) && html`<${WalkiePanel} key=${user} recipient=${user} />`}
      ${!readOnly && html`<${MessageComposer} recipient=${user} refresh=${refresh} autoFocus=${!walkieMode}
        hidden=${walkieMode && walkieAvailable(voice)} />`}</div>`}
    <div class="agent-folds">
      ${hasPeers && html`<button type="button" class="mini agent-chats-toggle"
        aria-label=${showAgentChats ? "Hide agent chats" : "Show agent chats"}
        aria-expanded=${showAgentChats} aria-controls=${peerChatsId}
        onClick=${() => setShowAgentChats(v => !v)}><span class="fold-word">${showAgentChats ? "hide " : "show "}</span>agent chats
        ${peerThreads.length > 0 && html`<span class="count"> · ${peerThreads.length}${!peers.loaded || peers.more ? "+" : ""}</span>`}</button>`}
      ${!service && html`<h2 class="sr-only">tasks</h2>
        ${myTasks.length === 0 ? html`<span class="no-tasks">no tasks</span>`
          : html`<button type="button" class="mini agent-tasks-toggle" aria-expanded=${showTasks} aria-controls=${tasksId}
            title=${`${showTasks ? "Hide" : "Show"} the tasks of ${user}${queened.length ? " and their team" : ""}`}
            onClick=${() => setShowTasks(v => !v)}>tasks<span class="count"> · ${openTasks} open · ${myTasks.length} in all</span></button>`}`}
    </div>
    ${hasPeers && html`<div id=${peerChatsId} hidden=${!showAgentChats}>${showAgentChats && html`
        ${peers.error && html`<p role="status">${peers.error}</p>`}
        ${!peers.loaded && !peers.error && html`<p role="status">Loading agent chats…</p>`}
        ${looseGaps.map(gap => html`<p class="history-gap" role="status">
          ${`${gapLabel(gap)}.`}
          <button type="button" class="mini" disabled=${peers.busy} onClick=${() => peers.loadGap(gap)}>
            ${peers.busy ? "loading…" : "load the missing messages"}</button></p>`)}
        ${peerThreads.map(renderThread)}
        ${peers.more && html`<button type="button" class="mini" disabled=${peers.busy} onClick=${peers.loadOlder}>
          Load older agent chats</button>`}
      `}</div>`}
    ${!service && myTasks.length > 0 && html`<div id=${tasksId} class="agent-tasks" hidden=${!showTasks}>${showTasks && html`
      <p class="agent-tasks-head">${queened.length > 0 && html`<span>the whole team's tasks</span>`}
        <a href=${historyHash({ agent: user })}>search ${user}'s history →</a></p>
      ${myTasks.map(t => html`<${AgentTaskRow} key=${t.id} t=${t} taskIds=${taskIds}
        agentIds=${agentIds} teams=${state.teams} refresh=${refresh} />`)}`}</div>`}
  </div>`;
}
