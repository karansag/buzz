import { ENTER_HINT, useTextForm } from "./text-form.js";
import { AttachmentList } from "./attachments.js";
import { html } from "htm/preact";
import { Fragment } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";

import { Avatar, SUMMARY_SOURCE, focusHash, mergeLines, rel, retiredLabel } from "./shared.js";
import { useTaskHistory, useTaskTexts } from "./task-history.js";
import { patchTask } from "./api.js";
import { useKeptLines } from "./kept-lines.js";
import { TaskDetails, TaskMeta, TaskOpener, fmtDate, taskFields } from "./task-details.js";
import { agentCounts } from "./agent-counts.js";
import { AgentFilter } from "./agent-filter.js";
import { TaskStatusActions } from "./task-status.js";
import { useKept } from "./place.js";
import { taskHolder } from "./task-ping.js";
import { TaskAssignButton } from "./task-assign.js";
import { TaskTrash } from "./task-trash.js";
import { Crown } from "./queen.js";
import { readJSON, readStored, writeJSON, writeStored } from "./storage.js";
import { hl } from "./highlight.js";
import { markPattern, parseQuery, pickedTask, rankRecord } from "./task-search.js";

/* The history view: every task, with a live text search. Its main jobs are
   to show what each team is doing and to answer "who was working on X".

   By default the tasks are grouped by team (see teamGroups): each team is a
   closed summary card, and an open one lists its tasks. A search or filter
   opens every team with a match. "group by team" off gives one flat list of
   tiles, newest first.

   Search runs over a flat list of *records*: tasks, and each agent's status
   lines ("working on X"). Status lines are off by default; the "status lines"
   chip turns them on, and they then show only while searching or filtering by
   agent, never under a status chip, so the plain view stays a list of tasks. Another source is one more `xxxRecords()` builder returning the same
   shape, plus a tile renderer for its `kind`. A record is:

     { key, kind, id?, status?, ts, agents: [user_id], fields: { name: text }, src }

   - `fields` is what the search matches, and what tiles highlight;
     task-search.js says which fields each kind of term looks at.
   - `agents` feeds the agent filter and its counts.
   - `id` is matched exactly by a query token like "#42" or "42".
   - `status` is matched by the status chips (records without one always pass).
*/

export const HISTORY_ROUTE = "#/tasks";

// The "status lines" chip is a per-viewer choice, so it lives in localStorage
// (the hash holds the shareable search). Storage can be blocked: off then.
const LINES_KEY = "agent-swarm.history.statusLines";
const readLines = () => readStored(LINES_KEY) === "1";
const saveLines = (on) => writeStored(LINES_KEY, on ? "1" : "0");
// Same for the "descriptions" chip: words also search task descriptions.
const DESC_KEY = "agent-swarm.history.descriptions";
const readDesc = () => readStored(DESC_KEY) === "1";
const saveDesc = (on) => writeStored(DESC_KEY, on ? "1" : "0");
// "Group by team" is on unless the viewer turned it off.
const GROUP_KEY = "agent-swarm.history.groupByTeam";
const readGroup = () => readStored(GROUP_KEY) !== "0";
const saveGroup = (on) => writeStored(GROUP_KEY, on ? "1" : "0");
// The keys of the teams the viewer opened ("team:8", "other"). Teams start
// closed, as summary cards.
const OPEN_KEY = "agent-swarm.history.openTeams";
const readOpened = () => {
  const keys = readJSON(OPEN_KEY, []);
  return new Set(Array.isArray(keys) ? keys.filter(k => typeof k === "string") : []);
};

const STATUSES = [
  ["", "all"],
  ["open", "open"],
  ["picked_up", "picked up"],
  ["done", "done"],
];

// Search state lives in the hash so a view can be bookmarked or shared:
//   #/tasks?q=hive+canvas&status=done&agent=fennec&sort=oldest
export function historyHash({ q = "", status = "", agent = "", sort = "newest", teamId = null } = {}) {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (status) p.set("status", status);
  if (agent) p.set("agent", agent);
  if (teamId !== null) p.set("team", teamId);
  if (sort === "oldest") p.set("sort", "oldest");
  const s = p.toString();
  return s ? `${HISTORY_ROUTE}?${s}` : HISTORY_ROUTE;
}

function parseHash(hash) {
  const i = hash.indexOf("?");
  const p = new URLSearchParams(i < 0 ? "" : hash.slice(i + 1));
  const team = p.get("team") || "";
  return {
    q: p.get("q") || "",
    status: p.get("status") || "",
    agent: p.get("agent") || "",
    teamId: /^[1-9]\d*$/.test(team) && Number.isSafeInteger(Number(team)) ? Number(team) : null,
    sort: p.get("sort") === "oldest" ? "oldest" : "newest",
  };
}

function taskRecords(tasks, teams) {
  return tasks.map(t => ({
    key: `task:${t.id}`,
    kind: "task",
    id: t.id,
    status: t.status,
    ts: t.created_at,
    agents: t.assignee ? [t.assignee] : [],
    fields: taskFields(t, teams),
    src: t,
  }));
}

function statusRecords(recipients) {
  return (recipients || []).flatMap(r => (r.summaries || []).map((s, i) => ({
    key: `status:${r.user_id}:${s.ts}:${i}`,
    kind: "status",
    ts: s.ts,
    agents: [r.user_id],
    fields: { status: s.text, agent: r.user_id },
    src: { ...s, user_id: r.user_id, current: !r.archive_id && i === 0 },
  })));
}

// Long text shows a window around the first match, so a hit deep inside a
// long note is still visible without expanding it.
const CLIP = 220;
function excerpt(text, re) {
  if (text.length <= CLIP) return text;
  let start = 0;
  if (re) {
    re.lastIndex = 0;
    const m = re.exec(text);
    re.lastIndex = 0;
    if (m && m.index > CLIP - 60) start = Math.max(0, m.index - 70);
  }
  const end = Math.min(text.length, start + CLIP);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trimEnd()}${end < text.length ? "…" : ""}`;
}

function Clipped({ label, text, re }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  const long = text.length > CLIP;
  return html`<div class="h-field">
    ${label && html`<span class="h-label">${label}</span>`}
    <span class="h-text">${hl(open || !long ? text : excerpt(text, re), re)}</span>
    ${long && html` <button type="button" class="h-more" onClick=${() => setOpen(!open)}>${open ? "less" : "more"}</button>`}
  </div>`;
}

function TaskEdit({ task, refresh, done }) {
  const original = useRef(task).current;
  const changed = original.title !== task.title || (original.description || "") !== (task.description || "");
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description || "");
  const saved = task.title === title && (task.description || "") === description;
  const blocked = task.needs_text || (changed && !saved);
  const [error, setError] = useState("");
  const save = async () => {
    setError("");
    const result = await patchTask(task.id, { title, description });
    if (!result.ok) { setError(result.error); return false; }
    done();
    await refresh();
  };
  const text = useTextForm({ place: `task-edit:${task.id}`,
    fields: [{ value: title, set: setTitle, what: "the title", oneLine: true },
      { value: description, set: setDescription, what: "the description" }],
    ready: live => !blocked && (!!title.trim() || live === 0), submit: save,
    waiting: "Transcribing, then saving…", failed: "Not saved; your changes are kept here.",
  });
  return html`<form class="text-form h-edit" ...${text.props}>
    <div class="text-field">
      <input aria-label="Title" placeholder="Title" required=${text.active !== 0} autofocus ...${text.field(0)} />
      ${text.mic(0)}
    </div>
    <div class="text-field">
      <textarea aria-label="Description" rows="5" placeholder="Description (optional)" ...${text.field(1)} />
      ${text.mic(1)}
    </div>
    ${text.recordings()}
    <div class="text-form-actions">
      ${blocked
        ? html`<span role="alert">${task.needs_text
          ? "Waiting for the latest task text. You can still copy your draft."
          : "The title or description changed. Copy your draft, then cancel and reopen to review the latest text."}</span>`
        : html`<span class="text-form-hint">Enter to save · ${ENTER_HINT}</span>`}
      <button type="button" class="mini" disabled=${text.locked} onClick=${() => { text.drop(); done(); }}>cancel</button>
      <button type="submit" class="mini" disabled=${!text.canSubmit}>${text.busy ? "saving…" : text.pending ? "transcribing…" : "save"}</button>
    </div>
    ${text.note && html`<p class="text-form-status" role="status">${text.note}</p>`}
    ${error && html`<span class="task-action-error" role="alert">${error}</span>`}
  </form>`;
}

function TaskTile({ rec, re, now, teams, liveIds, filterAgent, refresh, agentLabel, inGroup, retain, openDetails }) {
  const t = rec.src;
  // In a team, a done task is a short tile: its text is one click away in
  // the task popup. A search shows it whole, so a match in it stays visible.
  const compact = inGroup && t.status === "done" && !re;
  const f = rec.fields;
  const [editing, setEditing] = useState(false);
  useLayoutEffect(() => editing ? retain() : undefined, [editing]);
  // Keep open editors and dialogs mounted while refreshing the text.
  // Disable opening a new one until the matching description is available.
  if (editing) {
    return html`<article class=${`htile ${t.status}`}>
      <div class="h-title"><span class="h-id">#${t.id}</span> editing</div>
      <${TaskEdit} task=${t} refresh=${refresh} done=${() => setEditing(false)} />
    </article>`;
  }
  return html`<article class=${`htile ${t.status}${compact ? " compact" : ""}`}>
    <div class="h-who">
      ${t.assignee
        ? html`<${Avatar} name=${t.assignee} size="tiny" />
          <a class="agent-link h-agent" href=${focusHash(t.assignee)}
            title=${`Open ${agentLabel(t.assignee)}`}>${hl(agentLabel(t.assignee), re)}</a><${Crown} teams=${teams} user=${t.assignee} />
          <button type="button" class="h-only" onClick=${() => filterAgent(t.assignee)}
            title=${`Show only ${t.assignee}'s tasks`} aria-label=${`Show only ${t.assignee}'s tasks`}>⌕</button>`
        : html`<span class="h-noagent">unassigned</span>`}
      <span class=${`pill ${t.status}`}>${t.status.replace("_", " ")}</span>
    </div>
    <div class="h-title"><${TaskOpener} task=${t} openDetails=${openDetails} fields=${f} re=${re} now=${now} agentLabel=${agentLabel}
      holder=${taskHolder(t, teams, liveIds)}>
      <span class="h-id">#${t.id}</span> ${hl(f.title, re)}</${TaskOpener}></div>
    ${!compact && html`<${Clipped} text=${f.description} re=${re} />
    <${AttachmentList} files=${t.attachments} />
    <${Clipped} label="how to verify" text=${f.note} re=${re} />`}
    <${TaskMeta} task=${t} fields=${inGroup ? { ...f, team: "" } : f} re=${re} now=${now} />
    <div class="h-actions">
      <button type="button" class="mini" disabled=${t.needs_text} onClick=${() => setEditing(true)}
        aria-label=${`Edit task #${t.id}`}>edit</button>
      ${t.status !== "done" && html`<${TaskAssignButton} task=${t} teams=${teams} agentIds=${liveIds} refresh=${refresh} />`}
      <${TaskStatusActions} task=${t} refresh=${refresh} />
      <${TaskTrash} task=${t} refresh=${refresh} />
    </div>
  </article>`;
}

function StatusTile({ rec, re, now, teams, filterAgent, agentLabel }) {
  const s = rec.src;
  return html`<article class="htile status-line">
    <div class="h-who">
      <${Avatar} name=${s.user_id} size="tiny" />
      <a class="agent-link h-agent" href=${focusHash(s.user_id)}
        title=${`Open ${agentLabel(s.user_id)}`}>${hl(agentLabel(s.user_id), re)}</a><${Crown} teams=${teams} user=${s.user_id} />
      <button type="button" class="h-only" onClick=${() => filterAgent(s.user_id)}
        title=${`Show only ${s.user_id}`} aria-label=${`Show only ${s.user_id}`}>⌕</button>
      <span class="pill statusline">${s.current ? "status now" : "status"}</span>
    </div>
    <div class="h-title">${hl(s.text, re)}</div>
    <div class="h-meta">
      <span title=${fmtDate(s.ts)}>${fmtDate(s.ts)} · ${rel(s.ts, now)}</span>
      <span>${SUMMARY_SOURCE[s.source] || s.source}</span>
    </div>
  </article>`;
}

const TILE = { task: TaskTile, status: StatusTile };

const HISTORY_PAGE_SIZE = 50;
// An open team lists all its open and picked-up tasks, then this many done
// ones (and status lines) at first; "show more" adds PART_MORE at a time.
const PART_FIRST = 5;
const PART_MORE = 20;
// A team's card names at most this many of its picked-up tasks.
const CARD_ACTIVE = 4;
const OTHER = "other";

/* Groups for the grouped view: one per team in the teams' own order, then
   "Other". A task belongs to the team stored on it (set from its assignee's
   team when it was made, or by assigning it to a team); a status line to its
   agent's team now. A team id no team has any more counts as Other.
   `counts` and `working` cover all the team's tasks, whatever the filters;
   `active` (open or picked-up tasks), `done` (done tasks) and `lines`
   (status lines) are its shown records, each in the page's order. */
export function teamGroups(records, shown, teams, recipients, retained = new Map()) {
  const known = new Set((teams || []).map(t => t.id));
  const agentTeam = new Map((recipients || []).map(r => [r.user_id, r.team_id]));
  const keyOf = (r) => {
    const id = r.kind === "task" ? r.src.team_id : agentTeam.get(r.agents[0]);
    return known.has(id) ? `team:${id}` : OTHER;
  };
  const groups = [
    ...(teams || []).map(t => ({ key: `team:${t.id}`, name: t.name, queen: t.queen || "" })),
    { key: OTHER, name: "Other", queen: "" },
  ].map(g => ({ ...g, counts: { open: 0, picked_up: 0, done: 0 }, working: [], active: [], done: [], lines: [] }));
  const byKey = new Map(groups.map(g => [g.key, g]));
  for (const r of records) {
    const g = byKey.get(keyOf(r));
    if (r.status in g.counts) g.counts[r.status] += 1;
    if (r.status === "picked_up") g.working.push(r);
  }
  for (const r of shown) {
    const place = retained.get(r.key) || r;
    const g = byKey.get(keyOf(place));
    if (retained.has(r.key)) g.retained = true;
    (r.kind !== "task" ? g.lines : place.status === "done" ? g.done : g.active).push(r);
  }
  // Work in progress first, then what waits; the sort is stable, so each
  // part keeps the page's order.
  const working = r => (retained.get(r.key) || r).status === "picked_up";
  for (const g of groups) g.active.sort((a, b) => working(b) - working(a));
  return groups;
}

const COUNT_WORDS = [["picked_up", "in progress"], ["open", "open"], ["done", "done"]];

// The team's summary: always shown, and the button that opens its list.
function TeamCard({ group: g, open, toggle, filtered, bodyId, re, now, teams, liveIds, agentLabel }) {
  const matches = g.active.length + g.done.length + g.lines.length;
  return html`<header class="h-team-head">
    <button type="button" class="h-team-toggle" aria-expanded=${open} aria-controls=${bodyId} onClick=${toggle}>
      <span class="h-caret" aria-hidden="true">${open ? "▾" : "▸"}</span>
      <span class="h-team-name">${g.name}</span>
      ${filtered && html`<span class="h-team-matches">${matches} ${matches === 1 ? "match" : "matches"}</span>`}
    </button>
    ${g.queen && html`<span class="h-team-queen"><span class="crown" aria-hidden="true">♛</span>
      <a class="agent-link" href=${focusHash(g.queen)} title=${`Open ${agentLabel(g.queen)}, queen of ${g.name}`}>${agentLabel(g.queen)}</a></span>`}
    <div class="h-team-counts">
      ${COUNT_WORDS.map(([k, w]) => html`<span key=${k} class=${`h-count ${k}${g.counts[k] ? "" : " zero"}`}><b>${g.counts[k]}</b> ${w}</span>`)}
    </div>
    ${!open && html`<ul class="h-team-working" aria-label=${`${g.name}: in progress`}>
      ${g.working.length === 0
        ? html`<li class="h-noagent">nothing in progress</li>`
        : g.working.slice(0, CARD_ACTIVE).map(r => html`<li key=${r.key}>
            <${TaskOpener} task=${r.src} fields=${r.fields} re=${re} now=${now} agentLabel=${agentLabel}
              holder=${taskHolder(r.src, teams, liveIds)}><span class="h-id">#${r.id}</span> ${r.fields.title}</${TaskOpener}>
            ${r.src.assignee && html`<span class="h-working-who"><${Avatar} name=${r.src.assignee} size="tiny" />${agentLabel(r.src.assignee)}</span>`}
          </li>`)}
      ${g.working.length > CARD_ACTIVE && html`<li class="h-noagent">+${g.working.length - CARD_ACTIVE} more in progress</li>`}
    </ul>`}
  </header>`;
}

export function HistoryView({ state, refresh }) {
  const [s, setS] = useState(() => parseHash(location.hash));
  const [showLines, setShowLines] = useState(readLines);
  const [showDesc, setShowDesc] = useState(readDesc);
  const [limit, setLimit] = useKept("tasks", HISTORY_PAGE_SIZE);
  const [grouped, setGrouped] = useState(readGroup);
  const [opened, setOpened] = useState(readOpened);
  // While searching or filtering, every team with a match is open; these are
  // the ones the viewer closed during this search.
  const [shut, setShut] = useState(() => new Set());
  const [groupLimit, setGroupLimit] = useKept("teamTasks", {});
  const inputRef = useRef(null);
  const [details, setDetails] = useState(null);

  // Follow real navigation (links, back button, a pasted URL).
  useEffect(() => {
    const onHash = () => {
      if (!location.hash.startsWith(HISTORY_ROUTE)) return;
      setDetails(null);
      setS(parseHash(location.hash));
      setLimit(HISTORY_PAGE_SIZE);
      setGroupLimit({}); setShut(new Set());
    };
    const onKey = (e) => {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector("dialog[open]")
          && !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    addEventListener("hashchange", onHash);
    addEventListener("keydown", onKey);
    return () => { removeEventListener("hashchange", onHash); removeEventListener("keydown", onKey); };
  }, []);

  // Typing rewrites the hash in place: no history entry per keystroke, and
  // no hashchange event, so the input keeps focus.
  const update = (patch) => {
    const next = { ...s, ...patch };
    setS(next);
    setLimit(HISTORY_PAGE_SIZE);
    setGroupLimit({}); setShut(new Set());
    history.replaceState(history.state, "", historyHash(next));
  };
  const filterAgent = (a) => update({ agent: s.agent === a ? "" : a });

  const archive = useTaskHistory(state);
  const tasks = useMemo(() => taskRecords(archive.rows.filter(t => s.teamId === null || t.team_id === s.teamId), state.teams),
    [archive.rows, state.teams, s.teamId]);
  const archives = new Map((state.retired_agents || []).map(r => [r.archive_id, retiredLabel(r)]));
  const agentLabel = (id) => archives.get(id) || id;
  // The poll carries each agent's newest few status lines; search them all.
  // Fetch every kept line again when the poll's lines change, at most every
  // 15 s; until then the older fetch fills in what the poll lacks.
  const speakers = useMemo(() => [
    ...state.recipients,
    ...(state.retired_agents || []).map(r => ({ ...r, user_id: r.archive_id })),
  ], [state.recipients, state.retired_agents]);
  const linesKey = speakers.map(r => `${r.user_id}:${r.summary_total}:${r.summaries?.[0]?.ts}`).join(",");
  const terms = parseQuery(s.q);
  const re = markPattern(terms);
  const picked = pickedTask(terms, tasks);
  // Lines can appear only while searching or filtering by agent, and never under a status chip.
  const linesPossible = s.teamId === null && !picked && !!(terms.length || s.agent) && !s.status;
  const kept = useKeptLines(null, linesKey, linesPossible, 15000);
  const lines = useMemo(() => statusRecords(speakers.map(r => kept.lines?.[r.user_id]
    ? { ...r, summaries: mergeLines(r.summaries || [], kept.lines[r.user_id]) } : r)),
  [speakers, kept.lines]);
  const withLines = linesPossible && showLines;
  const records = picked ? [picked] : withLines ? tasks.concat(lines) : tasks;
  // Each hit carries its rank: 0 matched by title, 1 needed the note or description.
  const rank = new Map();
  const textHits = !terms.length || picked ? records : records.filter(r => {
    const n = rankRecord(r, terms, { descriptions: showDesc });
    if (n !== null) rank.set(r, n);
    return n !== null;
  });
  // The descriptions chip matters only for words and phrases; numbers and
  // links search descriptions anyway. Its count is the tasks only it matches.
  const hasWords = !picked && terms.some(t => t.kind === "text");
  const descOnly = hasWords
    ? tasks.filter(r => rankRecord(r, terms, { descriptions: true }) !== null
        && rankRecord(r, terms) === null).length
    : 0;
  const inStatus = (r) => !s.status || r.status === s.status;
  const hasAgent = (r) => !s.agent || r.agents.includes(s.agent);
  // What the chip would add: the lines matching the search and agent filter.
  const lineCount = linesPossible
    ? lines.filter(r => (!terms.length || rankRecord(r, terms) !== null) && hasAgent(r)).length : 0;

  // Each count ignores its own filter, so every chip and agent shows what picking it gives.
  const statusCount = {};
  for (const r of textHits) {
    if (!hasAgent(r)) continue;
    statusCount[""] = (statusCount[""] || 0) + 1;
    if (r.status) statusCount[r.status] = (statusCount[r.status] || 0) + 1;
  }
  const agentCount = new Map();
  for (const r of textHits) {
    if (!inStatus(r)) continue;
    for (const a of r.agents) agentCount.set(a, (agentCount.get(a) || 0) + 1);
  }
  // Without a search, status lines show only under an agent filter.
  const allAgents = textHits.filter(r => inStatus(r) && (terms.length || r.kind === "task")).length;
  const agents = agentCounts(agentCount, state.recipients, s.agent);
  const liveIds = useMemo(() => (state.recipients || []).filter(r => r.pane_alive).map(r => r.user_id),
    [state.recipients]);

  // A poll can remove a search hit even while its replacement note is
  // loading. Keep the tile in its original section until closed. Only
  // placement uses the old record, so the editor still sees conflicts.
  const [editors, setEditors] = useState(new Map());
  const retained = new Map(editors);
  if (details) retained.set(details.key, details);
  const retain = r => {
    setEditors(prev => new Map(prev).set(r.key, r));
    return () => setEditors(prev => {
      const next = new Map(prev);
      next.delete(r.key);
      return next;
    });
  };
  const shown = textHits.filter(r => inStatus(r) && hasAgent(r));
  // Moving an open tile to the front can take focus from a textarea
  // or make the browser drop a dialog from the modal layer.
  for (const [key, place] of retained) {
    const row = tasks.find(r => r.key === key)
      || taskRecords(archive.rows.filter(t => t.id === place.id), state.teams)[0];
    if (!row) continue;
    rank.set(row, place.rank);
    if (!shown.includes(row)) shown.push(row);
  }
  shown.sort((a, b) => (rank.get(a) || 0) - (rank.get(b) || 0)
    || (s.sort === "oldest" ? a.ts - b.ts : b.ts - a.ts));
  // Where the title matches end and the note matches begin.
  const deeper = showDesc || terms.some(t => t.kind === "ref") ? "notes or descriptions" : "notes";

  // A page scoped to one team is one group already: no grouping there.
  const canGroup = s.teamId === null;
  const byTeam = canGroup && grouped;
  const filtered = !!(s.q || s.status || s.agent);
  const groups = byTeam
    ? teamGroups(tasks, shown, state.teams, state.recipients, retained).filter(g => !filtered || g.active.length + g.done.length + g.lines.length > 0)
    : [];
  const isOpen = (key) => filtered ? !shut.has(key) : opened.has(key);
  const visible = byTeam
    ? groups.filter(g => isOpen(g.key) || g.retained).flatMap(g => g.done.slice(0, groupLimit[g.key + ":done"] || PART_FIRST))
    : shown.slice(0, limit);
  const texts = useTaskTexts(terms.length && !picked ? tasks : visible, archive);
  const loading = archive.loading || texts.loading || (withLines && !kept.lines && !kept.failed);
  const failed = archive.failed || texts.failed;
  const toggleTeam = (key) => {
    const flip = (set) => { const next = new Set(set); if (next.has(key)) next.delete(key); else next.add(key); return next; };
    if (filtered) { setShut(flip(shut)); return; }
    const next = flip(opened);
    writeJSON(OPEN_KEY, [...next]);
    setOpened(next);
  };
  const resetPaging = () => { setLimit(HISTORY_PAGE_SIZE); setGroupLimit({}); };
  const tiles = (list, max) => {
    // Where the title matches end and the note matches begin. A team splits
    // its records by kind and status, so the two tiers interleave: no
    // divider there.
    const firstNoteHit = byTeam ? -1 : list.findIndex(r => rank.get(r) === 1);
    return html`<div class="h-grid">
      ${list.filter((r, i) => i < max || retained.has(r.key)).map((r, i) => {
        const Tile = TILE[r.kind];
        return html`<${Fragment} key=${r.key}>${i === firstNoteHit && html`<div class="h-tier" key="tier">${i === 0 ? "" : "also "}matched in ${deeper}</div>`}
          <${Tile} retain=${() => retain({ ...r, rank: rank.get(r) })}
          openDetails=${() => setDetails({ ...r, rank: rank.get(r) })} rec=${r} re=${re} now=${state.now} teams=${state.teams} liveIds=${liveIds}
          filterAgent=${filterAgent} refresh=${refresh} agentLabel=${agentLabel} inGroup=${byTeam} /></${Fragment}>`;
      })}
    </div>`;
  };

  const detail = details && shown.find(r => r.key === details.key);
  const teamName = state.teams?.find(t => t.id === s.teamId)?.name || `Team #${s.teamId}`;
  return html`<div class="history">
    ${detail && html`<${TaskDetails} task=${detail.src} fields=${detail.fields} re=${re} now=${state.now}
      agentLabel=${agentLabel} holder=${taskHolder(detail.src, state.teams, liveIds)} close=${() => setDetails(null)} />`}
    <h2>${s.teamId === null ? "task history" : `${teamName} task history`} <span class="count">· ${shown.length} of ${tasks.length} tasks${withLines ? ` + ${lines.length} status lines` : ""}</span></h2>
    <div class="h-controls">
      <input ref=${inputRef} type="text" class="h-search" value=${s.q} autofocus
        placeholder='search titles, agent, #id, PR number or link, "exact phrase"…  ( / to focus )'
        title='Words match task titles, whole words or word starts; all must match. "a phrase" matches exactly. Titles rank first, then "how to verify" notes. A number or link also searches notes and descriptions.'
        aria-label=${s.teamId === null ? "Search all tasks" : "Search team tasks"}
        onInput=${e => update({ q: e.target.value })}
        onKeyDown=${e => { if (e.key === "Escape" && s.q) { e.stopPropagation(); update({ q: "" }); } }} />
      <div class="h-chips" role="group" aria-label="Filter by status">
        ${STATUSES.map(([v, label]) => html`<button type="button" key=${v}
          class=${`h-chip ${s.status === v ? "on" : ""}`} aria-pressed=${s.status === v}
          onClick=${() => update({ status: v })}>${label} <span class="n">${statusCount[v] || 0}</span></button>`)}
      </div>
      <${AgentFilter} agents=${agents} counts=${agentCount} total=${allAgents} selected=${s.agent}
        heading=${terms.length ? "who worked on this" : "tasks by agent"}
        teams=${state.teams} agentLabel=${agentLabel} pick=${a => update({ agent: a })} />
      ${linesPossible && html`<button type="button" class=${`h-chip h-lines ${showLines ? "on" : ""}`} aria-pressed=${showLines}
        title=${showLines ? "Hide agents' status lines" : "Also search agents' status lines"}
        onClick=${() => { saveLines(!showLines); setShowLines(!showLines); resetPaging(); }}>status lines <span class="n">${lineCount}</span></button>`}
      ${hasWords && html`<button type="button" class=${`h-chip h-desc ${showDesc ? "on" : ""}`} aria-pressed=${showDesc}
        title=${showDesc ? "Stop matching words in task descriptions" : "Also match words in task descriptions"}
        onClick=${() => { saveDesc(!showDesc); setShowDesc(!showDesc); resetPaging(); }}>descriptions <span class="n">${showDesc ? `−${descOnly}` : `+${descOnly}`}</span></button>`}
      ${canGroup && html`<button type="button" class=${`h-chip h-group ${grouped ? "on" : ""}`} aria-pressed=${grouped}
        title=${grouped ? "Show one list of all tasks" : "Group the tasks under their teams"}
        onClick=${() => { saveGroup(!grouped); setGrouped(!grouped); resetPaging(); }}>group by team</button>`}
      <button type="button" class="mini h-sort" onClick=${() => update({ sort: s.sort === "oldest" ? "newest" : "oldest" })}
        title="Flip the order (by creation time)">${s.sort === "oldest" ? "oldest first ↑" : "newest first ↓"}</button>
      ${filtered && html`<button type="button" class="mini" onClick=${() => update({ q: "", status: "", agent: "" })}>clear filters</button>`}
    </div>
    ${withLines && kept.failed && html`<p class="h-lines-failed" role="status">Could not load older status lines; only each agent's newest ones are searched.
      <button type="button" class="h-more" onClick=${kept.retry}>try again</button></p>`}
    ${failed && html`<p role="status">Task history is incomplete.
      <button type="button" class="h-more" onClick=${archive.retry}>try again</button></p>`}
    ${loading && html`<p role="status">${terms.length ? "Searching…" : "Loading task history…"}</p>`}
    ${shown.length === 0
      ? !loading && !failed && html`<div class="empty">No tasks match${s.q ? html` "<b>${s.q}</b>"` : ""}.</div>`
      : byTeam
        ? html`<div class="h-teams">${groups.map(g => {
            const open = isOpen(g.key);
            const bodyId = `h-team-${g.key.replace(":", "-")}`;
            // Done tasks and status lines each get a labelled part that pages on its own.
            const part = (kind, label, more, list) => {
              if (list.length === 0) return null;
              const pageKey = `${g.key}:${kind}`;
              const max = groupLimit[pageKey] || PART_FIRST;
              const left = list.length - max;
              return html`<div class=${`h-team-part ${kind}`} key=${kind}>
                <div class="h-tier">${label} · ${list.length}</div>
                ${tiles(list, max)}
                ${left > 0 && html`<button type="button" class="mini h-more"
                  onClick=${() => setGroupLimit(m => ({ ...m, [pageKey]: max + PART_MORE }))}>show ${Math.min(PART_MORE, left)} more ${more}${left > PART_MORE ? ` · ${left} not shown` : ""}</button>`}
              </div>`;
            };
            return html`<section class=${`h-team${open ? " open" : ""}`} key=${g.key} data-team=${g.key} aria-label=${`${g.name} tasks`}>
              <${TeamCard} group=${g} open=${open} toggle=${() => toggleTeam(g.key)} filtered=${filtered}
                bodyId=${bodyId} re=${re} now=${state.now} teams=${state.teams} liveIds=${liveIds} agentLabel=${agentLabel} />
              <div id=${bodyId} class="h-team-body" hidden=${!open}>
                ${(open || g.retained) && (g.active.length + g.done.length + g.lines.length === 0
                  ? html`<div class="empty h-team-empty">No tasks.</div>`
                  : html`${g.active.length > 0 && tiles(g.active, g.active.length)}
                    ${part("done", "done", "done", g.done)}
                    ${part("lines", "status lines", "status lines", g.lines)}`)}
              </div>
            </section>`;
          })}</div>`
        : tiles(shown, limit)}
    ${!byTeam && shown.length > limit && html`<button type="button" class="mini h-more"
      onClick=${() => setLimit(value => value + HISTORY_PAGE_SIZE)}>show more · ${shown.length - limit} remaining</button>`}
  </div>`;
}
