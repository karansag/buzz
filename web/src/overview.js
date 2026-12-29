// The start page: what waits for the owner, what finished since the last
// visit, and the small hive.
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { agentHash } from "./agent-route.js";
import { AttachmentList, isImage } from "./attachments.js";
import { Combs } from "./combs.js";
import { MessageComposer } from "./composer.js";
import { requestFullTerminal } from "./full-terminal.js";
import { answerDraftKey, inOldOrder, useHeldCards } from "./held-cards.js";
import { historyHash } from "./history.js";
import { IdleCompactPanel } from "./idle-compact.js";
import { machineList, oldBuzz } from "./machines.js";
import { taskHref } from "./markdown.js";
import { useKept } from "./place.js";
import { Prose } from "./prose.js";
import { Bee, focusHash, plural, rel } from "./shared.js";
import { readJSON, writeJSON } from "./storage.js";
import { Screen, lasted } from "./stuck.js";
import { TaskOpener } from "./task-details.js";
import { taskHolder } from "./task-ping.js";
import { UnblockPanel } from "./unblock.js";
import { finishedSince, folded, needs, visitAt } from "./waiting.js";

const ASIDE_KEY = "agent-swarm:overview-aside", ASIDE_LIMIT = 300;
const VISIT_KEY = "agent-swarm:overview-visit";
const SHOWN = 8, CARDS = 10;

// What the owner put aside, in this browser.
function useAside() {
  const [aside, setAside] = useState(() => readJSON(ASIDE_KEY, []));
  const change = make => {
    // From storage: another tab may have changed it.
    const next = make(readJSON(ASIDE_KEY, [])).slice(-ASIDE_LIMIT);
    writeJSON(ASIDE_KEY, next);
    setAside(next);
  };
  return { aside, put: key => change(list => [...list.filter(k => k !== key), key]), back: key => change(list => list.filter(k => k !== key)) };
}

// When the visit before this one ended. A hidden page is no visit.
function useVisit(now) {
  const [visit, setVisit] = useState(() => visitAt(readJSON(VISIT_KEY), now));
  const look = make => {
    if (document.hidden) return;
    const next = make(readJSON(VISIT_KEY));
    writeJSON(VISIT_KEY, next);
    setVisit(next);
  };
  useEffect(() => { look(last => visitAt(last, now)); }, [now]);
  return { since: visit.since, clear: () => look(() => ({ since: now, seen: now })) };
}

// A long message shows its end, where the question is; the rest is one tap away.
function MessageText({ text, names }) {
  const box = useRef(null);
  const [open, setOpen] = useState(false), [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (open) return;
    setLong(el.scrollHeight > el.clientHeight + 4);
    el.scrollTop = el.scrollHeight;
  }, [text, open]);
  return html`${(long || open) && html`<button type="button" class="need-link" aria-expanded=${open} onClick=${() => setOpen(!open)}>${open ? "show less" : "show all of it"}</button>`}
    <div ref=${box} class=${`need-text prose ${open ? "open" : ""} ${long && !open ? "cut" : ""}`}><${Prose} text=${text} names=${names} /></div>`;
}

const WHY = { screen: "its screen asks, it cannot go on", error: "stopped with an error" };
const why = card => (card.kind === "stuck" ? `cannot take messages, ${card.stuck.waiting} waiting`
  : card.kind === "question" ? `${card.why === "asked" ? "waits for your answer" : "ends with a question"}${card.maybeAnswered ? ", maybe answered" : ""}`
    : WHY[card.kind]);

// The owner's words on their way to this agent, from the outbox.
function OnItsWay({ item }) {
  return item.state === "failed"
    ? html`<p class="need-sent failed" role="status">Not sent yet: ${item.error || "no answer from the hub"}. <a href=${focusHash(item.recipient)}>open chat</a></p>`
    : html`<p class="need-sent" role="status">Your message is on its way.</p>`;
}

// A question of the list stands alone: its message can be about other things,
// and other questions can be from it. What does the message have besides it?
const plain = text => text.replace(/[\s*_`~#>]+/g, "").toLowerCase();
const behind = ({ question, message }) => {
  if (!question) return null;
  const words = plain(message.content) !== plain(question), files = message.attachments || [];
  const what = [words && "message", files.length > 0 && plural(files.length, files.every(isImage) ? "picture" : "file")].filter(Boolean).join(" and ");
  return what && { what, words, files };
};

// The agent's questions that may have an answer, folded under this card.
function Earlier({ card, open, toggle }) {
  const n = card.earlier.length, before = card.earlier.every(c => c.at <= card.at);
  return html`<button type="button" class="need-link need-fold" aria-expanded=${open} onClick=${toggle}><span aria-hidden="true">${open ? "▾" : "▸"}</span> ${n} ${before ? "earlier" : "other"} ${n === 1 ? "question" : "questions"}, maybe answered</button>`;
}

function Need({ card, state, refresh, names, outbox, put, use, note, fold }) {
  const { agent: r, user, kind } = card;
  const [screen, setScreen] = useState(false), [words, setWords] = useState(false), [message, setMessage] = useState(false);
  const more = behind(card);
  const task = kind === "question" ? null : (state.tasks || []).find(t => t.assignee === user && t.status === "picked_up");
  const team = (state.teams || []).find(t => t.id === r?.team_id);
  const runs = kind === "stuck" ? card.stuck.running : true;
  const sent = kind === "question" && outbox.find(i => !i.into && i.recipient === user && (!i.reply_to || i.reply_to === card.message.id));
  return html`<li class=${`need need-${kind} ${card.under ? "need-under" : ""}`}>
    <header>
      ${r && html`<${Bee} node=${r.node} flavor=${r.flavor} working=${r.activity?.status === "working"} error=${r.activity?.error} />`}
      <div><p><a class="need-name" href=${agentHash(user, card.message?.id)}>${user}</a> <span class="dim">${team?.name || "no team"}${r && !r.pane_alive ? " · stopped" : ""}${task ? ` · #${task.id} ${task.title}` : ""}</span></p>
        <p><span class="need-why">${why(card)}</span>${card.at ? html` <span class="dim">· ${kind === "stuck" ? lasted(card.stuck.minutes) : rel(card.at, state.now)}</span>` : ""}</p></div>
    </header>
    ${card.question ? html`<p class="need-text need-asked">${card.question}</p>` : kind === "question" ? html`<${MessageText} text=${card.message.content} names=${names} />`
      : html`<p class="need-text">${kind === "stuck" ? `${card.stuck.why[0].toUpperCase()}${card.stuck.why.slice(1)}.` : card.text}</p>`}
    ${!card.question && kind === "question" && html`<${AttachmentList} files=${card.message.attachments} />`}
    ${kind === "question" && !card.message.id && card.reason && html`<p class="need-text">${card.reason}</p>`}
    ${card.tasks?.map(t => html`<p key=${t.id} class="need-task"><a class="task-ref" data-task-id=${t.id} href=${taskHref(t.id)}>#${t.id} ${t.title}</a></p>`)}
    ${card.changed && !sent && html`<p class="need-changed" role="status">${card.changed === "newer" ? html`${user} wrote again: <a href=${focusHash(user)}>show</a>. This box still answers the ${card.question ? "question" : "message"} above.`
      : "This waits no longer: it has an answer, or was closed. This box still answers it."}</p>`}
    ${sent && html`<${OnItsWay} item=${sent} />`}
    ${kind === "question" && html`<${MessageComposer} recipient=${user} refresh=${refresh} answers=${{ ...card.message, sender: user, key: card.key, draftKey: answerDraftKey(card), onUse: how => { setWords(how.words); use(card, how); } }} />`}
    ${screen && runs && html`<${Screen} user=${user} />`}
    <p class="need-actions">
      ${more && html`<button type="button" class="need-link" aria-expanded=${message} aria-label=${`${message ? "Hide" : "Show"} ${more.what} from ${user}`}
        onClick=${() => setMessage(!message)}>${message ? "hide" : "show"} ${more.what}</button>`}
      ${["stuck", "screen"].includes(kind) && runs && html`<button type="button" class="act" aria-expanded=${screen} aria-label=${`${screen ? "Hide" : "Show"} ${user}'s screen`}
          onClick=${() => setScreen(!screen)}>${screen ? "hide screen" : "show screen"}</button>
        <button type="button" class="mini" aria-label=${`Open ${user}'s terminal`} onClick=${() => { location.hash = focusHash(user); requestFullTerminal(user); }}>terminal</button>`}
      ${(kind !== "question" || card.message.id) && html`<a class="need-link" href=${agentHash(user, card.message?.id)}>open chat</a>`}
      ${["question", "error"].includes(kind) && html`<button type="button" class="need-link" disabled=${words} title=${words ? "Send or clear your words first" : null} onClick=${() => { use(card, { here: false, words: false, done: true }); put(card); }}>${kind === "error" ? "I know" : "no answer needed"}</button>`}
    </p>
    ${message && more && html`${more.words && html`<${MessageText} text=${card.message.content} names=${names} />`}<${AttachmentList} files=${more.files} />`}
    ${note && html`<p class="need-sent failed" role="alert">${note}</p>`}
    ${card.earlier?.length > 0 && html`<${Earlier} card=${card} ...${fold} />`}
  </li>`;
}

function Resolved({ rows, now, back }) {
  const [open, setOpen] = useKept("closed", false);
  if (!rows.length) return null;
  return html`<details class="need-rest brief-closed" open=${open} onToggle=${e => setOpen(e.currentTarget.open)}>
    <summary>Closed by the brief · ${rows.length} in the last 7 days</summary>
    <ul>${rows.map(c => html`<li key=${c.key}>
      <div>
        <a href=${agentHash(c.user, c.message.id)}><b>${c.user}</b> ${c.message.content}</a>
        ${c.resolution.sender
          ? html`<a class="need-link" href=${agentHash(c.resolution.sender, c.resolution.id)}>Settled by ${c.resolution.sender} · message #${c.resolution.id}</a>`
          : html`<span class="dim">Evidence message #${c.resolution.id} unavailable</span>`}
      </div>
      <div><button type="button" class="need-link" onClick=${() => back(c)}>put back</button>
        <span class="dim">${rel(c.resolution.ts, now)}</span></div>
    </li>`)}</ul>
  </details>`;
}

function Rest({ rest, now, back }) {
  const [all, setAll] = useKept("allChats", false), [open, setOpen] = useKept("chats", false);
  if (!rest.length) return null;
  return html`<details class="need-rest" open=${open} onToggle=${e => setOpen(e.currentTarget.open)}><summary>${rest.length} more ${rest.length === 1 ? "chat ends" : "chats end"} with a message to you, without a question</summary>
    <ul>${(all ? rest : rest.slice(0, SHOWN * 2)).map(c => html`<li key=${c.key}>
      ${c.agent && html`<${Bee} node=${c.agent.node} flavor=${c.agent.flavor} working=${c.agent.activity?.status === "working"} error=${c.agent.activity?.error} />`}
      <a href=${agentHash(c.user, c.message.id)}><b>${c.user}</b> <span>${c.message.content.replace(/[\s*_\`#>|]+/g, " ").trim().slice(0, 200)}</span></a>
      ${c.aside && html`<button type="button" class="need-link" title="It waits for you again" onClick=${() => back(c)}>put back</button>`}
      <span class="dim">${rel(c.at, now)}</span></li>`)}</ul>
    ${!all && rest.length > SHOWN * 2 && html`<button type="button" class="need-link" onClick=${() => setAll(true)}>show all ${rest.length}</button>`}
  </details>`;
}

function Finished({ state, names }) {
  const { since, clear } = useVisit(state.now);
  const [all, setAll] = useKept("finished", false);
  const done = finishedSince(state.tasks, since, state.now);
  const live = state.recipients.filter(r => r.pane_alive).map(r => r.user_id);
  return html`<section class="finished" aria-label="Finished tasks">
    <h2>finished <span class="count">${done.all ? `since your last visit, ${rel(done.from, state.now)}` : "in the last 24 hours"} · ${done.tasks.length}</span>
      ${done.tasks.length > 0 && html`<button type="button" class="need-link" title="Start the list again from now" onClick=${clear}>seen</button>`}</h2>
    ${done.tasks.slice(0, all ? undefined : SHOWN).map(t => html`<details key=${t.id}>
      <summary><span class="finished-mark" aria-hidden="true">✓</span><span class="finished-title">${t.title}</span><span class="finished-by dim" title=${t.assignee}>${t.assignee && html`<span class="finished-who">${t.assignee}</span> · `}${rel(t.updated_at, state.now)}</span></summary>
      <div class="prose">${t.note && html`<${Prose} text=${t.note} names=${names} />`}</div>
      <${TaskOpener} task=${t} teams=${state.teams} holder=${taskHolder(t, state.teams, live)}>open #${t.id}</${TaskOpener}>
    </details>`)}
    <p>${!all && done.tasks.length > SHOWN && html`<button type="button" class="need-link" onClick=${() => setAll(true)}>show all ${done.tasks.length}</button> `}
      <a class="need-link" href=${historyHash({ status: "done" })}>${done.tasks.length ? "older ones" : "nothing new; older ones"}</a></p>
  </section>`;
}

// One line for each machine that is away or runs old Buzz code; none otherwise.
function Machines({ state }) {
  const lines = machineList(state.nodes, state.recipients).filter(n => !n.missing).flatMap(n => [
    ...(n.connected ? [] : [{ key: `${n.name} away`, cls: "away", text: `${n.name} is away${n.last_seen ? `, last here ${rel(n.last_seen, state.now)}` : ""} · ${plural(n.total, "agent")}` }]),
    ...(oldBuzz(n) ? [{ key: `${n.name} old`, cls: "old-buzz", text: `Buzz on ${n.name} ${oldBuzz(n).text}`, title: oldBuzz(n).title }] : []),
  ]);
  return lines.length > 0 && html`<ul class="machine-lines" aria-label="Machines">${lines.map(l => html`<li key=${l.key} class=${l.cls} title=${l.title}>${l.text}</li>`)}</ul>`;
}

// The sidebar's list, in the page on a phone. Its height can change while the
// owner reads a card below it; Safari would move the card, so this scrolls along.
function AgentList({ children }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    if (CSS.supports("overflow-anchor", "auto")) return;
    let height = box.current.offsetHeight;
    const watch = new ResizeObserver(() => {
      const before = height, top = box.current.getBoundingClientRect().top;
      height = box.current.offsetHeight;
      if (top + before <= 0) scrollBy(0, height - before);
    });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  return html`<section id="overview-agents" ref=${box} aria-label="Agents by team">${children}</section>`;
}

/** `listInPage`: a small window, with the sidebar's list (`agentsPanel`, or
 * nothing while it is closed) at the top in place of the hive. */
export function Overview({ state, refresh, outbox, harness, onCreateTask, listInPage = false, agentsPanel = null }) {
  const needsList = useRef(null);
  const toCards = () => { needsList.current.scrollIntoView({ block: "start" }); needsList.current.focus({ preventScroll: true }); };
  const { aside, put, back } = useAside();
  const { held, busy, use } = useHeldCards(outbox);
  const { cards: all, rest } = needs(state, aside, held);
  // [key, the card it is folded under]: how they stood. Nothing moves or folds while one is in use.
  const stood = useRef([]);
  const cards = folded(busy ? inOldOrder(all, stood.current.map(([key]) => key)) : all, held, new Map(busy ? stood.current : []));
  useLayoutEffect(() => { stood.current = cards.flatMap(c => [c, ...c.earlier]).map(c => [c.key, c.under]); });
  // The cards whose fold is open. One in use in it shows also when it is closed.
  const [unfolded, setUnfolded] = useKept("earlier", []);
  const inUse = c => held.some(h => h.key === c.key);
  // One in use shows wherever it stands.
  const [showAll, setShowAll] = useKept("cards", false);
  const shown = showAll ? cards : cards.filter((c, i) => i < CARDS || inUse(c) || c.earlier.some(inUse));
  const listed = shown.flatMap(c => [c, ...c.earlier.filter(e => unfolded.includes(c.user) || inUse(e))]);
  const [note, setNote] = useState(null); // {key, text}: why the hub did not close or reopen it
  // A question of the list is closed on the hub, for every device.
  const move = (step, local) => async card => {
    if (!card.id) return local(card.key);
    setNote(null);
    const res = await api(`/waiting/${card.id}/${step}`, { json: { version: card.version } });
    if (!res.ok) setNote({ key: card.key, text: res.status === 409 ? "It changed meanwhile. Look at it again." : `Not saved: ${res.error || "no answer from the hub"}.` });
    refresh();
  };
  const names = state.recipients.map(r => r.user_id);
  const count = html`<b>${cards.length}</b> ${cards.length === 1 ? "thing waits" : "things wait"} for you`;
  return html`<div class="overview">
    <div class="overview-top"><h2>${cards.length === 0 ? "Nothing waits for you"
      : agentsPanel ? html`<button type="button" class="to-cards" onClick=${toCards}>${count} <span aria-hidden="true">↓</span></button>` : html`<span>${count}</span>`}</h2>
      <button type="button" class="act" onClick=${() => onCreateTask({})}>+ task</button></div>
    <${Machines} state=${state} />
    ${listInPage && html`<${AgentList}>${agentsPanel}</${AgentList}>`}
    <div class="overview-columns">
      <div>
        <ul class="needs" ref=${needsList} tabindex="-1" aria-label="What waits for you">${listed.map(card => html`<${Need} key=${card.key} card=${card} state=${state} refresh=${refresh} names=${names} outbox=${outbox}
          put=${move("close", put)} use=${use} note=${note?.key === card.key && note.text}
          fold=${{ open: unfolded.includes(card.user), toggle: () => setUnfolded(list => (list.includes(card.user) ? list.filter(u => u !== card.user) : [...list, card.user])) }} />`)}</ul>
        ${shown.length < cards.length && html`<button type="button" class="act need-all" onClick=${() => setShowAll(true)}>show all ${cards.length}</button>`}
        <${Resolved} rows=${rest.filter(c => c.resolution)} now=${state.now} back=${move("reopen", back)} />
        <${Rest} rest=${rest.filter(c => !c.resolution)} now=${state.now} back=${move("reopen", back)} />
        ${note && !listed.some(c => c.key === note.key) && html`<p class="need-sent failed" role="alert">${note.text}</p>`}
        <${Finished} state=${state} names=${names} />
      </div>
      ${!listInPage && html`<${Combs} state=${state} cards=${cards} harness=${harness} onCreateTask=${onCreateTask} />`}
    </div>
    <${IdleCompactPanel} />
    <${UnblockPanel} />
  </div>`;
}
