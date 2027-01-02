import { html } from "htm/preact";
import { useEffect, useMemo, useState } from "preact/hooks";

import { agentHash } from "./agent-route.js";
import { agentThreads } from "./chats.js";
import { hl, searchWords, wordsRe } from "./highlight.js";
import { renderMarkdown } from "./markdown.js";
import { shellNewlines } from "./newlines.js";
import { PinnedList } from "./pins.js";
import { Crown, queenRow } from "./queen.js";
import { ReplyPreview } from "./reply-preview.js";
import { Bee, ErrorMark, STATE, agentStatus, contextLabel, isServiceSender, plural, rel, retiredLabel } from "./shared.js";
import { api } from "./api.js";

// "with you": every conversation the owner has had, one row per
// agent, newest first, to find whom you asked about something that never
// became a task. "you and queens" narrows those to the current team leads.
// "between agents": the agents' talk with each other, as
// bursts per pair and broadcasts (see agentThreads), newest first under day
// headings. Each view's history loads once when it opens; new messages come
// from the poll.
export const CHATS_ROUTE = "#/chats";
const chatsParams = () => new URLSearchParams(location.hash.split("?")[1] || "");
const chatsQuery = () => chatsParams().get("q") || "";
// Agent talk beyond this many recent messages stays in each agent's own page.
const AGENT_TALK_LIMIT = 4000;

function snippet(text, words, width = 240) {
  const flat = (text || "").replace(/\s+/g, " ").trim();
  const at = words.length ? flat.toLowerCase().indexOf(words[0]) : -1;
  const start = at > 80 ? at - 60 : 0;
  const cut = flat.slice(start, start + width);
  return `${start ? "…" : ""}${cut}${start + width < flat.length ? "…" : ""}`;
}

export function ChatsView({ state, unreadFor, refresh }) {
  const [view, setView] = useState(() => {
    const selected = chatsParams().get("view");
    return ["agents", "queens"].includes(selected) ? selected : "you";
  });
  const pick = (v) => {
    setView(v);
    history.replaceState(history.state, "", v === "you" ? CHATS_ROUTE : `${CHATS_ROUTE}?view=${v}`);
  };
  return html`<div class="chats">
    <${PinnedList} pins=${state.pins} now=${state.now} refresh=${refresh} />
    <div class="agents-view-switch chats-switch" role="group" aria-label="Which chats">
      <button type="button" aria-pressed=${view === "you"} onClick=${() => pick("you")}>with you</button>
      <button type="button" aria-pressed=${view === "queens"} onClick=${() => pick("queens")}>you and queens</button>
      <button type="button" aria-pressed=${view === "agents"} onClick=${() => pick("agents")}>between agents</button>
    </div>
    ${view === "agents"
      ? html`<${AgentTalk} state=${state} />`
      : html`<${OwnerChats} key=${view} state=${state} unreadFor=${unreadFor} queensOnly=${view === "queens"} />`}
  </div>`;
}

const clock = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dayOf = (ts) => new Date(ts * 1000).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

function useChatRows(path, field, version = "", delay = 0) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { ok, status, body, error } = await api(path, { signal: controller.signal });
        if (!status) throw new Error("The hub did not answer.");
        if (!ok) throw new Error(error);
        if (!Array.isArray(body?.[field])) throw new Error("Unexpected response");
        if (!controller.signal.aborted) {
          setRows(body[field]);
          setError("");
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setRows(null);
          setError(error.message);
        }
      }
    }, delay);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [path, field, version, delay, attempt]);
  return { rows, error, retry: () => setAttempt(n => n + 1) };
}

function ChatLoadError({ name, error, retry }) {
  return html`<p class="chat-load-error" role="alert">
    Could not load ${name}. ${error}
    <button type="button" class="mini" onClick=${retry}>try again</button>
  </p>`;
}

function AgentTalk({ state }) {
  const [query, setQuery] = useState(chatsQuery);
  const [team, setTeam] = useState("");
  const { rows: full, error, retry } = useChatRows(`/messages?limit=${AGENT_TALK_LIMIT}`, "messages");
  const update = (q) => {
    setQuery(q);
    history.replaceState(history.state, "", `${CHATS_ROUTE}?view=agents${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  };
  const teams = state.teams || [];
  const members = useMemo(
    () => (team ? new Set(state.recipients.filter(r => String(r.team_id) === team).map(r => r.user_id)) : null),
    [team, state.recipients],
  );
  const { threads, selfNotes } = useMemo(
    () => agentThreads([...state.messages, ...(full || [])], { query, members }),
    [state.messages, full, query, members],
  );
  const words = searchWords(query);
  const oldest = full && full.length >= AGENT_TALK_LIMIT ? full[full.length - 1].ts : null;
  let day = null;
  return html`
    <h2>between agents <span class="count">· ${plural(threads.length, "conversation")}${full === null && !error ? " · loading…" : ""}</span></h2>
    <div class="agent-talk-filters">
      <input type="text" class="h-search chats-search" value=${query} autofocus
        placeholder="search agent talk: a name, a task, a word…"
        aria-label="Search agent talk" onInput=${e => update(e.target.value)}
        onKeyDown=${e => { if (e.key === "Escape" && query) { e.stopPropagation(); update(""); } }} />
      ${teams.length > 0 && html`<select aria-label="Team" value=${team} onChange=${e => setTeam(e.target.value)}>
        <option value="">all teams</option>
        ${teams.map(t => html`<option key=${t.id} value=${String(t.id)}>${t.name}</option>`)}
      </select>`}
    </div>
    <p class="agent-talk-note">Grouped by pair. A 15 min gap starts a new conversation. Text sent to several agents shows once.
      ${selfNotes > 0 && ` ${selfNotes} notes agents left themselves are hidden.`}
      ${oldest && ` Showing talk since ${dayOf(oldest)} ${clock(oldest)}.`}</p>
    ${error && html`<${ChatLoadError} name="agent chat history" error=${error} retry=${retry} />`}
    ${threads.length === 0
      ? !error && html`<div class="empty">${full === null ? "Loading…" : query || team ? "No agent talk matches." : "No agent talk yet."}</div>`
      : html`<div class="agent-talk">${threads.map(t => {
          const d = dayOf(t.end);
          const heading = d !== day ? (day = d, html`<h3 class="agent-talk-day">${d}</h3>`) : null;
          return html`${heading}<${TalkThread} key=${t.key} t=${t} words=${words} />`;
        })}</div>`}`;
}

// One burst of agent talk; its messages render only while it is open.
function TalkThread({ t, words }) {
  const [open, setOpen] = useState(false);
  const last = t.items[t.items.length - 1];
  const title = t.broadcast
    ? html`${t.people[0]} <span class="agent-talk-arrow">→</span> ${t.to.join(", ")}`
    : html`${t.people[0]} <span class="agent-talk-arrow">↔</span> ${t.people[1]}`;
  return html`<details class="agent-talk-thread" onToggle=${e => setOpen(e.currentTarget.open)}>
    <summary>
      <span class="chat-who">${title}<span class="chat-when">${clock(t.start)}${t.end - t.start >= 60 ? `–${clock(t.end)}` : ""} · ${plural(t.count, "msg")}</span></span>
      <span class="chat-line"><b>${last.m.sender}:</b> ${hl(snippet(last.m.content, words, 200), wordsRe(words))}</span>
    </summary>
    ${open && html`<div class="agent-talk-msgs">${t.items.map(i => html`<div key=${i.ids[0]} class="agent-talk-msg" data-message-id=${i.m.id} tabindex="-1" onAnimationEnd=${e => e.currentTarget.classList.remove("reply-highlight")}>
      <div class="agent-talk-hdr"><b>${i.m.sender}</b> → ${i.to.join(", ")} · ${clock(i.m.ts)}${i.m.context ? ` · ${contextLabel(i.m.context)}` : ""}</div>
      <${ReplyPreview} message=${i.m} messages=${t.items.map(item => item.m)} />
      <div class="md" dangerouslySetInnerHTML=${{ __html: renderMarkdown(shellNewlines(i.m.content)) }} />
    </div>`)}</div>`}
  </details>`;
}

function OwnerChats({ state, unreadFor, queensOnly = false }) {
  const [query, setQuery] = useState(chatsQuery);
  // The server builds the rows (one per conversation, search included). The
  // list is fetched again when the search or the newest message changes.
  const newest = state.messages.reduce((n, m) => Math.max(n, m.id), 0);
  const queens = (state.teams || []).map(t => t.queen || "").join(",");
  const archives = new Map((state.retired_agents || []).map(r => [r.archive_id, retiredLabel(r)]));
  const params = new URLSearchParams({ q: query });
  if (queensOnly) params.set("queens", "true");
  const version = JSON.stringify([newest, queens, ...archives.keys()]);
  const { rows: chats, error, retry } = useChatRows(`/api/chats?${params}`, "chats", version, query ? 150 : 0);
  const update = (q) => {
    setQuery(q);
    const params = new URLSearchParams();
    if (queensOnly) params.set("view", "queens");
    if (q) params.set("q", q);
    history.replaceState(history.state, "", params.size ? `${CHATS_ROUTE}?${params}` : CHATS_ROUTE);
  };
  const words = searchWords(query);
  const byId = new Map(state.recipients.map(r => [r.user_id, r]));
  return html`
    <h2>${queensOnly ? "you and queens" : "with you"} ${!error && html`<span class="count">· ${chats?.length ?? "loading…"}</span>`}</h2>
    <input type="text" class="h-search chats-search" value=${query} autofocus
      placeholder=${queensOnly ? "search your conversations with queens…" : "search your conversations: who did I ask about…"}
      aria-label=${queensOnly ? "Search your conversations with queens" : "Search your conversations"} onInput=${e => update(e.target.value)}
      onKeyDown=${e => { if (e.key === "Escape" && query) { e.stopPropagation(); update(""); } }} />
    ${error ? html`<${ChatLoadError} name="conversations" error=${error} retry=${retry} />`
      : chats === null ? null
      : chats.length === 0 ? html`<div class="empty">${query ? html`No conversation mentions "<b>${query}</b>".` : queensOnly ? "No conversations with current team queens yet." : "No conversations yet."}</div>`
      : html`<div class="chat-list">${chats.map(c => {
          const r = byId.get(c.agent);
          const service = isServiceSender(c.agent);
          const st = STATE[r ? agentStatus(r) : "unknown"] || STATE.unknown;
          const m = c.match || c.last;
          // A search match opens the conversation at that message; without a
          // search the row opens the end of the conversation, as before.
          const matchId = c.match?.id ?? null;
          return html`<a key=${c.agent} class=${`chat-row ${queenRow(state.teams, c.agent)}`} href=${agentHash(c.agent, matchId)}>
            ${r ? html`<${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} size="small" working=${st.cls === "working"} />`
              : html`<span class="chat-gone" aria-hidden="true">${service ? "⚙" : "◌"}</span>`}
            <span class="chat-main">
              <span class="chat-who">${archives.get(c.agent) || c.agent}<${ErrorMark} error=${r?.activity?.error} /><${Crown} teams=${state.teams} user=${c.agent} word=${!queensOnly} />${!service && html`<span class=${`status ${st.cls}`} title=${r ? st.word : "no longer registered"}></span>`}
                ${unreadFor(c.agent) && html`<span class="team-mate-unread" title="new reply">●</span>`}
                <span class="chat-when">${rel(m.ts, state.now)}${` · ${c.match ? plural(c.matches, "match", "matches") : plural(c.count, "msg")}`}</span></span>
              <span class="chat-line">${!!m.notify && html`<span class="notification-mark" role="img" aria-label="notification" title="Agent notification">🔔</span> `}<b>${m.sender === "owner" ? "you" : m.sender}:</b> ${hl(snippet(m.content, words), wordsRe(words))}</span>
            </span>
          </a>`;
        })}</div>`}`;
}
