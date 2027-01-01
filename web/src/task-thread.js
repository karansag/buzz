// A task's thread in the task window: the comments as a conversation, oldest
// first, and the owner's box under them with a choice of who gets a comment.
// The window has one unbroken part of the thread: the newest comments, or
// those around one that a link or a quote leads to.
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { AttachmentList } from "./attachments.js";
import { MessageMenu, ReplyButtons, ReplyQuote, ReplyingTo, endFlash, menuAt, showOriginal, useMessageMenu } from "./message-reply.js";
import { replySnippet } from "./replies.js";
import { Prose } from "./prose.js";
import { Avatar, Bee, focusHash, hue, isServiceSender, newClientId, plural, rel, stamp } from "./shared.js";
import { Crown } from "./queen.js";
import { readJSON, writeJSON } from "./storage.js";
import { taskCommentHref } from "./markdown.js";
import { useTextForm } from "./text-form.js";

// Comments by one author with less than this between them share one head.
const GROUP_SECONDS = 10 * 60;
// A comment longer than this many lines is cut, if that hides at least a few.
const CUT_LINES = 15, CUT_SLACK = 3;
// How many comments one request brings.
const PAGE = 30;
// A request without an answer in this time is given up, or it would hold up
// those after it; and how long until news that did not come is asked for again.
const ANSWER_MS = 10_000, AGAIN_MS = 3000;

// The newest comment the owner has had on screen, per task, on this device.
const SEEN_KEY = "agent-swarm:task-comments-seen", SEEN_LIMIT = 400;
const readSeen = id => (readJSON(SEEN_KEY) || {})[id];
function writeSeen(id, comment) {
  const { [id]: _, ...rest } = readJSON(SEEN_KEY) || {};
  // Number keys sort by number, so the oldest tasks are the ones dropped.
  const kept = Object.entries(rest).slice(-(SEEN_LIMIT - 1));
  writeJSON(SEEN_KEY, Object.fromEntries([...kept, [id, comment]]));
}

const dayOf = ts => new Date(ts * 1000).toDateString();
export function dayLabel(ts, now) {
  if (dayOf(ts) === dayOf(now)) return "Today";
  if (dayOf(ts) === dayOf(now - 86400)) return "Yesterday";
  const at = new Date(ts * 1000), sameYear = at.getFullYear() === new Date(now * 1000).getFullYear();
  return at.toLocaleDateString([], { month: "short", day: "numeric", ...(!sameYear && { year: "numeric" }) });
}

// The thread as rows: { day }, { fresh } (the "new" line), { ping } and
// { author, comments }, a group under one head. `firstNew` is the comment that
// the "new" line stands before.
export function threadRows(comments, firstNew, now) {
  const rows = [];
  let day = null, last = null;
  for (const c of comments) {
    if (dayOf(c.created_at) !== day) { day = dayOf(c.created_at); rows.push({ day: dayLabel(c.created_at, now) }); last = null; }
    if (c.id === firstNew) { rows.push({ fresh: true }); last = null; }
    if (c.kind === "ping") { rows.push({ ping: c }); last = null; continue; }
    if (last && last.author === c.author && c.created_at - last.comments.at(-1).created_at < GROUP_SECONDS) last.comments.push(c);
    else rows.push(last = { author: c.author, comments: [c] });
  }
  return rows;
}

export const isAgent = name => name !== "owner" && !isServiceSender(name);
const nameStyle = name => `--hue: hsl(${hue(name)} 60% 55%)`;

// An agent's picture: its bee, as in the chats, or its animal once it is gone.
export function AgentFace({ name, agents }) {
  const r = agents.find(a => a.user_id === name);
  return r ? html`<${Bee} node=${r.node} flavor=${r.flavor} size="small" />` : html`<${Avatar} name=${name} size="tiny" />`;
}

function Cut({ whole, children }) {
  const box = useRef(null);
  // What was shown whole stays whole, also when a newer comment arrives.
  const [kept, setOpen] = useState(whole), open = kept || whole;
  useEffect(() => { if (whole) setOpen(true); }, [whole]);
  const [long, setLong] = useState(false);
  // Measured until it is cut and not again: with many comments, a look at each
  // one after it is cut makes the browser lay out the whole thread every time.
  useLayoutEffect(() => {
    if (open || long) return;
    const line = parseFloat(getComputedStyle(box.current).lineHeight);
    setLong(box.current.scrollHeight > line * (CUT_LINES + CUT_SLACK));
  });
  return html`<div ref=${box} class=${`cut ${!open && long ? "is-cut" : ""}`} style=${`--cut-lines:${CUT_LINES}`}>${children}</div>
    ${!open && long && html`<button type="button" class="cut-more" onClick=${() => setOpen(true)}>show all</button>`}`;
}

// When a comment was posted. It is a link to that comment: a click copies it.
function CommentTime({ task, comment: c, now, age = false }) {
  const [said, setSaid] = useState("");
  const copy = async e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const url = new URL(taskCommentHref(task.id, c.id), location.href).href;
    try { await navigator.clipboard.writeText(url); setSaid("link copied"); }
    catch { setSaid("could not copy"); }
    setTimeout(() => setSaid(""), 1500);
  };
  const { full } = stamp(c.created_at, now);
  return html`<a class="task-comment-time" href=${taskCommentHref(task.id, c.id)} onClick=${copy} title=${`${full} · click to copy a link`}>
    ${stamp(c.created_at, c.created_at).short}${age && ` · ${rel(c.created_at, now)}`}</a><span class="link-said" role="status">${said}</span>`;
}

// What is written in a task's box and not posted yet, on this device.
const draftKey = id => `agent-swarm:comment-draft:${id}`;

// The comment the owner replies to, from the press on it until the post. Held
// by the window: the thread picks it and the box shows it. While the box is
// `locked`, a comment is on its way and its target stays.
export function useReply(taskId) {
  const [to, set] = useState(() => readJSON(draftKey(taskId))?.reply ?? null);
  const [locked, lock] = useState(false);
  return { to, set, locked, lock };
}

const nameOf = c => (c.author === "owner" ? "you" : c.author);
const asReply = (c, quote = "") => ({ id: c.id, author: c.author, sender: nameOf(c), content: c.body, quote });

// The start of the comment this one replies to. The hub sends it along when
// the original is in another part of the thread; without it, it is gone.
function Original({ id, thread, show }) {
  const original = thread.comments.find(c => c.id === id) || thread.quoted.find(c => c.id === id);
  return html`<div class="reply-reference">
    <${ReplyQuote} sender=${original ? nameOf(original) : `comment ${id}`} disabled=${!original} onClick=${() => show(id)}
      text=${original ? replySnippet({ content: original.body }) : "The original comment is no longer here."} aria-label=${original ? `Show original comment ${id}` : null} />
  </div>`;
}

const Latest = () => html`<span class="newest-mark">latest</span>`;

function Group({ row, task, thread, newest, target, shown, show, names, agents, teams, now, reply, openMenu }) {
  const { author, comments } = row, mine = author === "owner", [first] = comments;
  return html`<li class=${`comment-group ${mine ? "mine" : ""}`} style=${isAgent(author) ? nameStyle(author) : null}>
    ${!mine && html`<div class="comment-face" aria-hidden="true"><${AgentFace} name=${author} agents=${agents} /></div>`}
    <div class="comment-stack">
      <div class="task-comment-head">
        ${isAgent(author) ? html`<a class="task-comment-author" href=${focusHash(author)}>${author}</a><${Crown} teams=${teams} user=${author} />`
          : html`<span class="task-comment-author">${mine ? "you" : author}</span>`}
        <${CommentTime} task=${task} comment=${first} now=${now} age />
        ${first.id === newest && html`<${Latest} />`}
      </div>
      ${comments.map(c => html`<div key=${c.id} data-comment-id=${c.id} tabindex="-1"
          onAnimationEnd=${endFlash} onContextMenu=${e => openMenu(e, c)}
          class=${`task-comment msg ${mine ? "right from-owner" : ""} ${c.id === newest ? "newest" : ""} ${c.id === target ? "is-target" : ""}`}>
        <div class="bubble">
          ${c.reply_to && html`<${Original} id=${c.reply_to} thread=${thread} show=${show} />`}
          <${Cut} whole=${c.id === newest || c.id === target || c.id === shown}><${Prose} text=${c.body} names=${names} /></${Cut}></div>
        <${AttachmentList} files=${c.attachments} />
        <div class="comment-foot">
          ${c.readers?.length > 0 && html`<span class="comment-readers">to ${c.readers.join(", ")}</span>`}
          ${c !== first && html`<${CommentTime} task=${task} comment=${c} now=${now} />${c.id === newest && html`<${Latest} />`}`}
          <span class="comment-reply"><${ReplyButtons} id=${c.id} what="comment" more="Reply or copy" disabled=${reply.locked}
            onReply=${() => reply.set(asReply(c))} onMore=${e => openMenu(e, c)} /></span>
        </div>
      </div>`)}
    </div>
  </li>`;
}

// Who a comment can go to. The first is the default and always means the
// assignee, who may be nobody: the queen, a thread or a team gets a comment only
// when the owner picks it. The hub works out the agents (`readers`, by kind; null until
// they are loaded). A kind that adds nobody to the assignee is left out.
// A reply goes to the `author` of its comment instead, if that is an agent
// that is still here: only those are in readers.thread. The pair is always the
// assignee and the queen.
export function choices(readers, { assignee, team, author = null }) {
  if (!readers) return [{ kind: "assignee", label: assignee || "the assignee", names: [assignee || "the assignee"] }];
  const first = readers.assignee;
  const writer = author && readers.thread.includes(author) ? author : null;
  // Nobody extra when the queen has the task, or gets it because nobody has it.
  const queen = readers.queen?.find(name => name !== first[0]);
  const more = names => names.length > first.length && !(names.length === 1 && names[0] === writer);
  return [
    writer && { kind: "author", label: writer, names: [writer] },
    !writer ? { kind: "assignee", label: first[0] || "nobody", names: first }
      : first.length && first[0] !== writer && { kind: "assignee", label: `${first[0]} · has the task`, names: first },
    queen && queen !== writer && { kind: "queen", label: `♛ ${queen} · queen`, names: [queen] },
    queen && first.length && { kind: "assignee_queen", label: `${first[0]} + ♛ ${queen}`, names: readers.assignee_queen },
    more(readers.thread) && { kind: "thread", label: `this thread · ${readers.thread.length}`, names: readers.thread },
    more(readers.team) && { kind: "team", label: `team ${team || ""} · ${readers.team.length}`, names: readers.team },
    (writer || first.length) && { kind: "nobody", label: "nobody", names: [] },
  ].filter(Boolean);
}

const list = names => names.join(", ");
// "Posted and sent to vole. stoat is offline and gets it when it is back."
const isOffline = d => /^held: recipient offline/.test(d.delivery_error); // hub.py
export function deliveryText(deliveries) {
  if (!deliveries.length) return "Posted. Sent to nobody.";
  const by = test => deliveries.filter(test).map(d => d.recipient);
  const sent = by(d => d.ok), waits = d => d.status === "held" || d.status === "pending";
  const later = by(d => waits(d) && !isOffline(d)), away = by(d => waits(d) && isOffline(d)), unclear = by(d => d.status === "unknown");
  const lost = deliveries.filter(d => !d.ok && !["held", "pending", "unknown"].includes(d.status));
  return [
    sent.length ? `Posted and sent to ${list(sent)}.` : "Posted.",
    later.length && `The hub delivers it to ${list(later)} when ${later.length > 1 ? "they are" : "it is"} ready.`,
    away.length && `${list(away)} ${away.length > 1 ? "are offline and get it when they are" : "is offline and gets it when it is"} back.`,
    unclear.length && `Unknown whether ${list(unclear)} got it; check the pane before posting again.`,
    ...lost.map(d => `Not delivered to ${d.recipient}: ${d.delivery_error?.error || d.delivery_error || d.status}.`),
  ].filter(Boolean).join(" ");
}

// Loads the newest part of the thread, or the part around `target`, when the
// window opens. It asks for what came after that when the dashboard poll reports a
// newer comment, another assignee or team, or other agents (`people`), so
// that the box names the agents the hub would.
//
// `before` and `after` are how many comments there are on each side of the
// loaded ones. More of them come with more("before") and more("after");
// open(id) and open() go to another part of the thread.
export function useTaskThread(t, people, target = null) {
  const [seen] = useState(() => readSeen(t.id));
  const [thread, setThread] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const now = useRef(null); // the thread as the last answer left it
  const ended = useRef(null);
  ended.current ??= new AbortController();
  const { signal } = ended.current;

  const retry = useRef(0); // the one timer for the next load after a failed one
  // One request at a time, so that each starts from what the one before it left.
  const line = useRef(Promise.resolve());
  const ask = make => (line.current = line.current.then(async () => {
    if (signal.aborted) return;
    const { place, join, again } = make(now.current?.comments.length ? now.current : null);
    const query = new URLSearchParams({ limit: PAGE, ...(seen && { seen }), ...place });
    const wait = new AbortController(), stop = () => wait.abort(), timer = setTimeout(stop, ANSWER_MS);
    signal.addEventListener("abort", stop);
    const { ok, status, body, error: err } = await api(`/tasks/${t.id}/comments?${query}`, { signal: wait.signal, cache: "no-store" });
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    if (signal.aborted) return;
    if (again) clearTimeout(retry.current); // only a load knows whether there is news
    if (ok && Array.isArray(body?.comments)) {
      setThread(now.current = join ? join(now.current, body) : body);
      return setError("");
    }
    setError(err || "could not load the thread");
    if (again && (!status || status >= 500)) retry.current = setTimeout(load, AGAIN_MS);
  }));

  // Earlier comments say nothing of the end of the thread: all that is known
  // of it stays as it was, until a load brings the newest comment itself.
  const earlier = (had, got) => ({ ...had, comments: [...got.comments, ...had.comments], quoted: [...had.quoted, ...got.quoted], before: got.before });
  const later = (had, got) => ({ ...got, comments: [...had.comments, ...got.comments], quoted: [...had.quoted, ...got.quoted], before: had.before });
  const around = id => ({ place: id ? { around: id } : {} });

  const waiting = useRef(null); // a load that has not started yet serves every caller
  const load = () => (waiting.current ??= ask(had => {
    waiting.current = null;
    if (!had) return { ...around(target), again: true };
    // Away from the end of the thread, only the numbers can change.
    return { place: { after: had.comments.at(-1).id, ...(had.after && { limit: 0 }) }, join: later, again: true };
  }));
  const pressed = async make => { setBusy(true); await ask(make); setBusy(false); };
  const more = side => pressed(had => (side === "before" ? { place: { before: had.comments[0].id }, join: earlier }
    : { place: { after: had.comments.at(-1).id }, join: later }));
  const open = id => pressed(() => around(id));

  useEffect(() => { load(); }, [t.last_comment_at, t.assignee, t.team_id, people]);
  useEffect(() => () => ended.current.abort(), []);
  return { comments: null, readers: null, lastPing: thread?.last_ping_at ?? 0, ...thread, error, busy, load, more, open };
}

// The part of the window that scrolls: all of it when it is low (styles.css).
const scroller = el => {
  const body = el.closest(".task-details-body");
  return getComputedStyle(body).overflowY === "visible" ? body.closest("dialog") : body;
};

// Runs `move` before the page is painted, and after long comments are cut: the
// render that cuts them is waiting when a layout effect runs.
const onceCut = move => queueMicrotask(move);

// Keeps the comments where they are on the screen when earlier ones come in
// above them. `find` gives a comment's element.
function useReadingPlace(comments, find) {
  const last = useRef(null), first = comments?.[0].id;
  let held = null;
  if (last.current && first !== last.current && comments?.some(c => c.id === last.current)) {
    held = { id: last.current, top: find(last.current).getBoundingClientRect().top };
  }
  useLayoutEffect(() => {
    last.current = first;
    if (held) onceCut(() => {
      const el = find(held.id);
      if (el) scroller(el).scrollTop += el.getBoundingClientRect().top - held.top;
    });
  }, [first]);
}

// A group's key is its first comment when it was first drawn, so that it is
// not drawn again when an earlier comment joins it.
function useGroupKeys() {
  const keys = useRef(new Map()).current;
  return ({ comments }) => {
    const key = comments.map(c => keys.get(c.id)).find(Boolean) ?? comments[0].id;
    for (const c of comments) keys.set(c.id, key);
    return key;
  };
}

export function TaskThread({ task: t, thread, now, names, agents, teams, target = null, reply }) {
  const { error, busy, before, after, newest, first_new: firstNew } = thread;
  const comments = thread.comments?.length ? thread.comments : null;
  const list = useRef(null);
  const find = id => list.current?.querySelector(`[data-comment-id="${id}"]`);
  // The owner has the end of the thread, so the next look has nothing new.
  useEffect(() => { if (newest && !after) writeSeen(t.id, newest.id); }, [newest?.id, after]);
  useReadingPlace(comments, find);
  const keyOf = useGroupKeys();

  // Where to go: a link opens the window at its comment, a press on a quote
  // leads to the original, and the bar to the newest. It happens once the
  // comment is there; a new object each time, so that a second press works too.
  const [going, setGoing] = useState(target && { id: target, how: "link" });
  const gone = useRef(null);
  useLayoutEffect(() => {
    if (!going || gone.current === going || !find(going.id)) return;
    gone.current = going;
    onceCut(() => {
      const el = find(going.id);
      if (el) go(el, going.how);
    });
  }, [going, comments]);
  const go = (el, how) => {
    const room = scroller(el).clientHeight * .7;
    if (how === "quote") return showOriginal(el, room);
    el.scrollIntoView({ block: how === "link" ? "center" : el.offsetHeight > room ? "start" : "end" });
    el.focus({ preventScroll: true });
  };
  const show = id => { setGoing({ id, how: "quote" }); if (!find(id)) thread.open(id); };
  const jump = () => { setGoing({ id: newest.id, how: "newest" }); if (after) thread.open(); };

  const [menu, setMenu] = useMessageMenu();
  // Shift + right-click keeps the browser's own menu.
  const openMenu = (e, c) => { if (!e.shiftKey) setMenu({ c, ...menuAt(e, ".cut > .md") }); };
  // The original is shown whole, so that all of it is there.
  const shown = going?.how === "quote" ? going.id : null;
  const group = { task: t, thread, newest: newest?.id, target, shown, show, names, agents, teams, now, reply, openMenu };
  const total = comments && before + comments.length + after;
  return html`<section class="task-thread">
    <div class="thread-bar">
      <h3>Thread</h3>
      ${comments && html`<span>${plural(total, "comment")} · <span class="wide-only">latest </span>${rel(newest.created_at, now)}</span>
        ${total > 1 && html`<button type="button" class="mini" aria-label="Jump to the latest comment" onClick=${jump}><span class="wide-only">jump to </span>latest ↓</button>`}`}
      ${error && html`<p class="task-thread-error" role="alert">${error}</p>`}
    </div>
    ${!thread.comments && !error && html`<p class="task-thread-empty">Loading…</p>`}
    ${thread.comments && !comments && html`<p class="task-thread-empty">No comments yet.</p>`}
    ${comments && html`
      ${before > 0 && html`<div class="thread-more">
        <button type="button" class="mini" disabled=${busy} onClick=${() => thread.more("before")}>show earlier comments (${before})</button>
        ${firstNew && firstNew < comments[0].id && html`<button type="button" class="mini" disabled=${busy} onClick=${() => show(firstNew)}>go to the first new one</button>`}
      </div>`}
      <ol class="task-thread-list" ref=${list}>
        ${threadRows(comments, firstNew, now).map(row => (row.day ? html`<li key=${`day ${row.day}`} class="thread-day"><span>${row.day}</span></li>`
          : row.fresh ? html`<li key="new" class="thread-day thread-new"><span>new</span></li>`
          : row.ping ? html`<li key=${row.ping.id} data-comment-id=${row.ping.id} tabindex="-1" class="task-comment ping" onAnimationEnd=${endFlash}><span class="task-comment-kind">ping</span> you asked for an update · ${rel(row.ping.created_at, now)}</li>`
          : html`<${Group} key=${keyOf(row)} row=${row} ...${group} />`))}
      </ol>
      ${after > 0 && html`<div class="thread-more"><button type="button" class="mini" disabled=${busy} onClick=${() => thread.more("after")}>show later comments (${after})</button></div>`}`}
    ${menu && html`<${MessageMenu} menu=${menu} close=${() => setMenu(null)} text=${menu.c.body} disabled=${reply.locked}
      onReply=${quote => reply.set(asReply(menu.c, quote))} />`}
  </section>`;
}

// The owner's box, at the bottom of the window. What is in it is kept for each
// task until it is posted, with who it is for and what it answers (useReply).
export function TaskCommentForm({ task: t, thread, teamName, reply, autofocus = false }) {
  const [kept] = useState(() => readJSON(draftKey(t.id)) || {});
  const [draft, setDraft] = useState(kept.text || "");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState(kept.kind ?? null); // null: the default, the assignee or the author replied to
  const options = choices(thread.readers, { assignee: t.assignee, team: teamName, author: reply.to?.author });
  const to = options.find(o => o.kind === kind) || options[0];
  // The same post has the same id, so a repeat after a lost answer adds and sends nothing twice.
  const attempt = useRef(kept.attempt ?? null);
  const keep = () => writeJSON(draftKey(t.id), draft ? { text: draft, kind, reply: reply.to, attempt: attempt.current } : null);
  useLayoutEffect(keep, [draft, kind, reply.to]);
  const post = async () => {
    setStatus("Posting…");
    const quoted = reply.to?.quote ? `> ${reply.to.quote}\n\n` : "";
    const body = { body: quoted + draft.trim(), to: to.kind, ...(reply.to && { reply_to: reply.to.id }) };
    const key = JSON.stringify(body);
    if (attempt.current?.key !== key) attempt.current = { key, id: newClientId() };
    keep();
    const { id } = attempt.current;
    const res = await api(`/tasks/${t.id}/comments`, { json: { ...body, client_id: id } });
    // A 201 whose body broke after the headers is as unclear as no answer.
    if (!res.ok || res.body?.ok !== true) {
      if (!res.ok && res.body?.detail?.error) setStatus(`Not posted: ${res.error}. Draft kept.`);
      else {
        setStatus("Unknown whether it was posted; draft kept. Posting the same text again adds and sends nothing twice.");
        thread.load();
      }
      return false;
    }
    attempt.current = null;
    // The window can be closed by now, and open again with another text.
    const now = readJSON(draftKey(t.id));
    if (now?.attempt?.id === id && now.text === draft) writeJSON(draftKey(t.id), null);
    setDraft(""); setKind(null); reply.set(null); // back to the assignee, so nobody is woken by mistake
    setStatus(deliveryText(res.body.deliveries));
    thread.load(); // not awaited: a slow answer must not keep the box locked
  };
  const text = useTextForm({ place: `comment:${t.id}`,
    fields: [{ value: draft, set: setDraft, what: "the comment" }],
    ready: live => !!draft.trim() || live === 0, submit: post,
    waiting: "Transcribing, then posting…", failed: "Not posted; draft kept.",
  });
  useEffect(() => reply.lock(text.locked), [text.locked]);
  const field = text.field(0);
  // Another comment to reply to, or none: the choice starts again.
  const picked = useRef(reply.to);
  useLayoutEffect(() => {
    if (picked.current === reply.to) return;
    picked.current = reply.to;
    setKind(null);
    if (reply.to) field.ref.current?.focus({ preventScroll: true });
  }, [reply.to]);
  const onKeyDown = e => {
    if (e.key !== "Escape" || !reply.to || text.locked) return field.onKeyDown(e);
    // Esc cancels the reply first; the next one closes the window.
    e.preventDefault(); e.stopPropagation();
    reply.set(null);
  };
  const who = to.names.length > 1 ? ` to ${to.names.length} agents` : to.names.length ? ` to ${to.names[0]}` : "";
  return html`<form class="text-form task-thread-form" ...${text.props}>
    ${reply.to && html`<${ReplyingTo} reply=${reply.to} disabled=${text.locked} cancel=${() => { reply.set(null); field.ref.current?.focus({ preventScroll: true }); }} />`}
    <div class="text-field">
      <textarea aria-label=${`Comment on task #${t.id}`} rows="2" title="Shift + Enter for a new line"
        placeholder=${`${reply.to ? "Reply" : "Comment"}${who} · Enter to post`} autofocus=${autofocus} ...${field} onKeyDown=${onKeyDown} />
      ${text.mic(0)}
    </div>
    ${text.recordings()}
    <div class="task-thread-actions">
      <label class="comment-to">to <select aria-label="Who gets this comment" value=${to.kind} disabled=${text.locked}
        title=${to.names.join(", ")} onChange=${e => text.edit(setKind)(e.target.value)}>
        ${options.map(o => html`<option value=${o.kind}>${o.label}</option>`)}
      </select></label>
      <button class="act" disabled=${!text.canSubmit}>${text.busy ? "posting…" : text.pending ? "transcribing…" : to.names.length > 1 ? `post to ${to.names.length}` : "post"}</button>
    </div>
    <p class="text-form-status" role="status">${text.note || status}</p>
  </form>`;
}
