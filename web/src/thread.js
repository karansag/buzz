// One conversation thread between two parties, with focus mode, replies,
// pins, and history loading.
import { ariaKeys, shortcut } from "./shortcuts.js";
import { UpdateNote } from "./page-update.js";
import { selectionText } from "./math-copy.js";
import { selectedReplyQuote } from "./replies.js";
import { ConversationSearchBar } from "./conversation-search.js";
import { markdownRevision } from "./markdown.js";
import { ChatMessage, isWaiting } from "./chat-message.js";
import { html } from "htm/preact";
import { useCallback, useMemo, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { platformModifier, plural, rel, stamp, pairKey, disp, isServiceSender } from "./shared.js";
import { createBottomFollower } from "./scroll-follow.js";
import { PinDialog, PinStrip, pinHref, setPinned } from "./pins.js";
import { agentHash } from "./agent-route.js";
import { readJSON, readStored, writeJSON, writeStored } from "./storage.js";
import { CancelHeld, MarkSeen, SendNow, Resend, MessageComposer, editIntoDraft } from "./composer.js";
import { neverSent, retry as retryOutbox, withdraw } from "./outbox.js";
import { confirmDialog, showNotice } from "./dialogs.js";
import { RecordingButtons } from "./recording-controls.js";
import { AutoReadToggle, SpeakButton, SpeechError, useAutoRead, useVoiceStatus } from "./voice.js";
import { showing } from "./seen.js";
import { WalkiePanel, WalkieToggle, setWalkieMode, useWalkieMode, walkieAvailable } from "./walkie.js";

// What a teammate switch carries to the next agent's page: whether the reply
// box had the cursor and whether the conversation was in focus mode.
export let switchCarry = null;
export const setSwitchCarry = (carry) => { switchCarry = carry; };

// Text size in focus mode, in px; A− / A+ step it and the choice is kept.
const FOCUS_FONT = { min: 12, max: 26, start: 16, step: 2 };
const FOCUS_FONT_KEY = "agent-swarm:focus-font";
// Focus mode per agent page, {agent: true|false}: the owner's chat with an
// agent opens the way it was left.
const THREAD_FOCUS_KEY = "agent-swarm:thread-focus";
const savedFocus = (agent) => readJSON(THREAD_FOCUS_KEY, {})[agent];
const saveFocus = (agent, on) => writeJSON(THREAD_FOCUS_KEY, { ...readJSON(THREAD_FOCUS_KEY, {}), [agent]: on });
// How long a scroll anchor is held across the reflows that follow a layout
// change in focus mode (a phone's viewport sizing, a font swapping in).
const FIT_MIN = 240, FIT_EDGE = 10; // the fitted history: its least height, and the room under the chat
const FOCUS_HOLD_MS = 500;

// Chat convention: the sender whose side you are on sits on the right. In a
// thread with the owner that is the owner. Between two agents it is the
// agent whose page this is; off any agent's page, the second of the pair.
function sentByViewer(sender, a, b, page) {
  if (a === "owner" || b === "owner") return sender === "owner";
  if (page === a || page === b) return sender === page;
  return sender !== a;
}

// How far above the newest message the reader must be before the jump
// button shows: a little drift is not "scrolled up".
const JUMP_SHOW_PX = 160;
// Scrolled this close to the top of a chat, older history loads by itself.
const OLDER_PX = 300;

// How a hole in the loaded history is described, both inside a thread and
// above the conversations.
export const gapLabel = ({ count, after, before }) =>
  `${plural(count, "message")} between #${after} and #${before} ${count === 1 ? "is" : "are"} not loaded`;

// The agent is working on the owner's latest message: the owner's last
// message was delivered and the agent has not answered since it was typed.
// A held, failed or unsent message does not count. A held message keeps
// its place in the thread, so an agent post below it may have come before
// it was typed: typed_at, not thread order, says what came after.
export function awaitingReply(msgs, agent) {
  const i = msgs.findLastIndex(m => m.sender === "owner" && m.recipient === agent);
  if (i < 0) return false;
  const m = msgs[i];
  if (m.status !== "delivered" || m.outbox || m.pending) return false;
  const since = typeof m.typed_at === "number" ? m.typed_at : null;
  return !msgs.slice(i + 1).some(x => x.sender === agent && (since == null || typeof x.ts !== "number" || x.ts >= since));
}

// A row depends on its quote and its displayed age, not the entire
// history or every tick of the hub clock.
function ThreadRow({ m, now, original, right, pinned, fresh, words, openMenu, canReply,
    setReplyTo, voice, voiceOwner, refresh, canSend, sendNote, setSendNote }) {
  return useMemo(() => html`<${ChatMessage} historyId=${m.id} m=${m} now=${now} messages=${original ? [original] : []}
    right=${right} pinned=${pinned} fresh=${fresh}
    words=${words} onContextMenu=${e => openMenu(e, m)}>
    ${m.outbox && html` <${OutboxControls} item=${m.outbox} />`}
    ${m.sender === "owner" && !m.outbox && ["failed", "unknown"].includes(m.status) && html` <${Resend} m=${m} refresh=${refresh} />`}
    ${isWaiting(m) && typeof m.id === "number" && html` <${CancelHeld} m=${m} refresh=${refresh} />`}
    ${typeof m.id === "number" && !!m.history_wait && !m.in_history && ["delivered", "unknown"].includes(m.status)
      && html` <${MarkSeen} m=${m} refresh=${refresh} />`}
    ${canSend && html` <${SendNow} m=${m} say=${(text, until) => setSendNote({ id: m.id, text, until })} />`}
    ${canReply && html` <button type="button" class="msg-reply"
      title="Reply to this message" aria-label=${`Reply to message ${m.id}`} onClick=${() => setReplyTo(m)}>↩<span class="msg-reply-label"> reply</span></button>
      <button type="button" class="msg-reply msg-more" aria-haspopup="menu" title="Copy or pin"
        aria-label=${`More for message ${m.id}`} onClick=${e => openMenu(e, m)}>⋯</button>`}
    ${m.sender !== "owner" && typeof m.id === "number" && html`<${SpeakButton} m=${m} status=${voice} owner=${voiceOwner} />`}
    ${sendNote?.text && (canSend || sendNote.until !== "gone") && html`<div class="ctx send-note" role="status">${sendNote.text}</div>`}
  </${ChatMessage}>`, [
    m, original, rel(m.ts, now), right, pinned, fresh, words, markdownRevision,
    openMenu, canReply, setReplyTo, voice, voiceOwner, refresh, canSend, sendNote, setSendNote,
  ]);
}

export function Thread({ a, b, msgs, freshIds, now, refresh, page = null, agents = null, search = null, jumpTo = null, gaps = [], loadGap = null, older = null, pins = [], readOnly = false, returnState = null, caughtUp = true, newTask = null, working = false, queued = false }) {
  useLayoutEffect(() => { if (search?.open) setExpanded(true); }, [search?.open]);
  const boxRef = useRef(null);
  const follower = useRef(null);
  if (!follower.current) follower.current = createBottomFollower();
  const resizeRef = useRef(null);
  const previousHistory = useRef(null);
  const [historyHeight, setHistoryHeight] = useState(null);
  const recipient = readOnly ? null : a === "owner" ? b : b === "owner" ? a : null;
  // Scrolled up from the newest message: the id that was newest then, so the
  // jump button can count what arrived since. Null while at the bottom.
  const [awayFrom, setAwayFrom] = useState(null);
  // Replying to one message, the agent's or the owner's own: a ↩ button on
  // each message, or right-click
  // (Shift + right-click keeps the browser's own menu).
  const [replyTo, setReplyTo] = useState(null);
  const [menu, setMenu] = useState(null);
  const [openPin, setOpenPin] = useState(null);
  const [sendNote, setSendNote] = useState(null); // {id, text, until}: why "send now" pressed nothing
  const canReply = (m) => !!recipient && !m.pending && typeof m.id === "number";
  const voice = useVoiceStatus();
  const voiceOwner = `${a}|${b}`;
  // Walkie-talkie mode: a talk button in place of the message box. It reads
  // replies itself, so auto-read waits meanwhile.
  const canWalkie = !!recipient && walkieAvailable(voice);
  const walkieOn = useWalkieMode(recipient) && canWalkie;
  const autoRead = useAutoRead(recipient, msgs, voice, voiceOwner, walkieOn);
  // "…" from the agent while it works on the owner's message, with the same
  // working signal as the green status. Walkie mode shows its own waiting.
  const awaited = !!recipient && working && awaitingReply(msgs, recipient);
  const typing = awaited && !walkieOn;
  const awaitedId = awaited ? msgs.findLast(m => m.sender === "owner" && m.recipient === recipient).id : null;
  const canSend = queued && awaited;
  useEffect(() => setSendNote(note => note?.until === (canSend ? "back" : "gone") ? null : note), [canSend]);
  const currentRefresh = useRef(refresh);
  currentRefresh.current = refresh;
  const refreshRow = useCallback((...args) => currentRefresh.current(...args), []);
  const openMenu = useCallback((e, m) => {
    if (e.shiftKey || !canReply(m)) return;
    e.preventDefault();
    e.stopPropagation(); // the click that opens it must not close it
    const quote = selectedReplyQuote(e.currentTarget.closest(".msg").querySelector(".bubble > .md"), window.getSelection(), selectionText);
    setMenu({ m, quote, x: Math.min(e.clientX, innerWidth - 160), y: Math.min(e.clientY, innerHeight - 160) });
  }, [recipient]);
  // A layout effect, so the listeners go as soon as the menu closes: a late
  // cleanup would swallow the Escape that cancels the reply.
  useLayoutEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("click", close);
    addEventListener("scroll", close, true);
    addEventListener("keydown", onKey, true);
    return () => {
      removeEventListener("click", close);
      removeEventListener("scroll", close, true);
      removeEventListener("keydown", onKey, true);
    };
  }, [menu]);
  // In a thread between two agents, the one whose page this is not: a link
  // in the header goes to that agent's page to message them.
  const other = recipient || a === b ? null : page === a ? b : page === b ? a : null;
  const lastPeerMessage = a !== "owner" && b !== "owner" ? msgs.at(-1) : null;
  const lastActive = lastPeerMessage && stamp(lastPeerMessage.ts, now);
  const held = msgs.filter(isWaiting).length;
  // Only a registered agent has a page; the hub (supervisor nudges) has none.
  const peer = other && agents?.has(other) ? other : null;
  const [expanded, setExpanded] = useState(() => returnState?.expanded ?? (!!recipient || isServiceSender(page || "")));
  // Focus mode: the thread fills the window for reading. The owner's thread
  // also answers to Cmd/Ctrl+Shift+L, including from the reply box; Esc leaves.
  // It opens the way the owner last left this agent's chat; an agent with
  // nothing saved follows the page switched from, so a teammate switch made
  // in focus mode lands in focus mode.
  const [focused, setFocused] = useState(() => !!recipient && (savedFocus(recipient) ?? !!switchCarry?.focus));
  const threadRef = useRef(null);
  const [focusFont, setFocusFont] = useState(() => Number(readStored(FOCUS_FONT_KEY)) || FOCUS_FONT.start);
  // Focus mode reflows every bubble: it sets its own type size and padding,
  // and A-/A+ change that size. The scroll is therefore anchored on how much
  // conversation is left below the reader rather than on an absolute scrollTop,
  // which would land somewhere else once the text gets taller. Measured before
  // the layout changes and restored in the effect below.
  const scrollAnchor = useRef(null);
  // Some reflows land after the toggle: a phone's viewport sizing, a font
  // swapping in. Hold the anchor through them for a moment, then let normal
  // following take over again, so a later resize or a new message does not
  // pull a reader who has since moved.
  const holdUntil = useRef(0);
  const rememberScroll = () => {
    const el = boxRef.current;
    if (!el || !expanded) return;
    scrollAnchor.current = {
      distance: Math.max(0, el.scrollHeight - el.scrollTop - el.clientHeight),
      pinned: follower.current.pinned(),
    };
    holdUntil.current = performance.now() + FOCUS_HOLD_MS;
  };
  // The message that a link opened stays in the middle, one higher than the
  // box with its start at the top, while the pictures
  // above it load, until the reader moves or follows the newest message.
  const linked = useRef(null); // { id, top, height }: the place it was given
  const showLinked = () => {
    const el = boxRef.current;
    if (follower.current.pinned()) linked.current = null;
    const target = linked.current && el?.querySelector(`[data-message-id="${linked.current.id}"]`);
    if (!target) return;
    const at = target.getBoundingClientRect(), box = el.getBoundingClientRect();
    el.scrollTop += at.height > el.clientHeight ? at.top - box.top - el.clientTop : at.top + at.height / 2 - box.top - box.height / 2;
    Object.assign(linked.current, { top: el.scrollTop, height: el.scrollHeight });
  };
  // Not every reader's scroll has a wheel or a touch. One while nothing changed
  // size is theirs; the browser's own, for a picture, comes with a new height.
  const scrolledAway = el => {
    const at = linked.current;
    if (at && el.scrollHeight === at.height && Math.abs(el.scrollTop - at.top) > 1) linked.current = null;
  };
  const releaseScroll = () => { holdUntil.current = 0; linked.current = null; };
  const stepFont = (by) => {
    rememberScroll();
    setFocusFont(size => {
      const next = Math.max(FOCUS_FONT.min, Math.min(FOCUS_FONT.max, size + by));
      writeStored(FOCUS_FONT_KEY, String(next));
      return next;
    });
  };
  // On the agent's page the history is as tall as the window allows with the
  // reply box still on screen. Measured when the chat opens and when the window
  // changes, never when something above it opens, so it does not jump. Only the
  // header and the bar under it, which grow when the usage or an update arrives, are made up for: the reply box
  // stays where it is. Where the window leaves too little (a phone), the
  // stylesheet's height stays.
  // Before the effects that scroll: they need the final height.
  useLayoutEffect(() => {
    if (!recipient || !page || focused || !expanded) return;
    const el = threadRef.current, tops = document.querySelectorAll("header.top, .update-bar");
    const topHeight = () => [...tops].reduce((sum, top) => sum + top.offsetHeight, 0);
    let width = 0, room = 0, above = 0;
    const set = () => {
      if (room >= FIT_MIN) el.style.setProperty("--history-fit", `${room}px`);
      else el.style.removeProperty("--history-fit");
    };
    const fit = () => {
      // A phone's keyboard changes only the height: leave the history alone.
      if (width === innerWidth && matchMedia("(pointer: coarse)").matches) return;
      width = innerWidth;
      // offsetTop, not the drawn box: the page is still sliding in.
      let top = 0;
      for (let e = el; e; e = e.offsetParent) top += e.offsetTop;
      above = topHeight();
      room = innerHeight - top - (el.offsetHeight - boxRef.current.offsetHeight) - FIT_EDGE;
      set();
    };
    fit();
    addEventListener("resize", fit);
    const topSize = new ResizeObserver(() => {
      const grown = topHeight() - above;
      above += grown;
      if (!grown || room < FIT_MIN) return;
      room = Math.max(FIT_MIN, room - grown);
      set();
    });
    for (const top of tops) topSize.observe(top);
    return () => { removeEventListener("resize", fit); topSize.disconnect(); };
  }, [recipient, page, focused, expanded]);
  const savedScroll = useRef(0);
  const returning = useRef(returnState?.scroll);
  const checkNewOnReturn = useRef(returnState?.scroll ?? null);
  const bodyId = `thread-${encodeURIComponent(pairKey(a, b))}`;
  useLayoutEffect(() => {
    if (expanded && boxRef.current) boxRef.current.scrollTop = savedScroll.current;
  }, [expanded]);
  // Follow synchronously after rendering, before a queued browser scroll
  // event can mistake the new bottom distance for the reader scrolling up.
  // Stay pinned to the newest message whenever the history box or any bubble
  // changes size (drag-resize, window resize, late font/layout), not only
  // when a message arrives.
  const lastId = msgs.length ? msgs[msgs.length - 1].id : null;
  // A hole in the loaded history, marked where both of its edges are in this
  // thread: otherwise the list would jump a few hundred messages in silence.
  // When an edge belongs to another thread the page-level notice covers it.
  const gapAt = new Map();
  if (expanded) {
    for (const gap of gaps) {
      if (msgs.some(m => m.id === gap.after) && msgs.some(m => m.id === gap.before)) gapAt.set(gap.before, gap);
    }
  }
  const byId = new Map(msgs.map(m => [m.id, m]));
  const pinned = new Set(expanded ? pins.map(m => m.id) : []);
  // Put the reader back at the anchored place: the newest message when they
  // were following it, otherwise the same distance from the bottom.
  const applyAnchor = () => {
    const el = boxRef.current;
    const anchor = scrollAnchor.current;
    if (!el || !anchor) return;
    if (anchor.pinned) {
      follower.current.pin();
      el.scrollTop = el.scrollHeight;
    } else {
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTop = Math.max(0, Math.min(max, max - anchor.distance));
    }
    previousHistory.current = { first: msgs[0]?.id, height: el.scrollHeight, top: el.scrollTop };
    noteAway(el);
  };
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || !expanded) return;
    const saved = returning.current;
    returning.current = null;
    if (saved && !jumpTo && saved.lastId === lastId && !saved.pinned) {
      follower.current.unpin();
      el.scrollTop = el.scrollHeight - el.clientHeight - saved.distance;
    }
    if (caughtUp && checkNewOnReturn.current) {
      if (!jumpTo && lastId !== checkNewOnReturn.current.lastId) follower.current.pin();
      checkNewOnReturn.current = null;
    }
    const previous = previousHistory.current;
    if (previous && previous.first !== msgs[0]?.id && msgs.some(m => m.id === previous.first)) {
      el.scrollTop = previous.top + el.scrollHeight - previous.height;
    }
    const stick = () => {
      if (performance.now() < holdUntil.current) applyAnchor();
      showLinked();
      follower.current.follow(el);
      previousHistory.current = { first: msgs[0]?.id, height: el.scrollHeight, top: el.scrollTop };
      noteAway(el);
      saveReturnScroll(el);
    };
    const ro = new ResizeObserver(stick);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    stick();
    for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) el.addEventListener(type, releaseScroll, { passive: true });
    return () => {
      ro.disconnect();
      for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) el.removeEventListener(type, releaseScroll);
    };
  }, [msgs.length, lastId, historyHeight, expanded, caughtUp, typing]);
  // Open at one message: a link like #/agent/<handle>?m=<id>, from the chats
  // search or another search UI. Scroll it into sight and flash it with the
  // same highlight a reply quote uses, once per request, after the follow
  // effect above has had its turn so it cannot drag the view back to the end.
  // The message takes the focus so a keyboard reader lands on it, unless the
  // reader is typing: an in-page search stepping through matches keeps its
  // cursor in the search box.
  const jumpedTo = useRef(null);
  useLayoutEffect(() => {
    if (!jumpTo || jumpedTo.current === jumpTo) return;
    if (!expanded) { setExpanded(true); return; }
    const el = boxRef.current;
    const target = el?.querySelector(`[data-message-id="${jumpTo}"]`);
    if (!target) return;
    const typing = document.activeElement?.isContentEditable
      || ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);
    follower.current.unpin();
    previousHistory.current = null;
    target.scrollIntoView({ block: target.offsetHeight > el.clientHeight ? "start" : "center", behavior: "instant" });
    if (!typing) target.focus({ preventScroll: true });
    target.classList.remove("reply-highlight");
    void target.offsetWidth;
    target.classList.add("reply-highlight");
    jumpedTo.current = jumpTo;
    linked.current = { id: jumpTo, top: el.scrollTop, height: el.scrollHeight };
  }, [jumpTo, expanded, msgs.length]);
  // Focus mode in or out, keeping the reader's place. Esc calls this too.
  const setFocus = (next) => {
    rememberScroll();
    setExpanded(true);
    setFocused(next);
    if (recipient) saveFocus(recipient, next);
  };
  const toggleFocus = () => setFocus(!focused);
  useEffect(() => {
    document.documentElement.classList.toggle("thread-focus-open", focused);
    return () => document.documentElement.classList.remove("thread-focus-open");
  }, [focused]);
  // Mobile keyboards shrink/pan the visual viewport without necessarily
  // resizing the layout viewport. Keep the bottom composer above the keyboard.
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!focused || !viewport) return;
    const el = threadRef.current;
    const fitViewport = () => {
      el.style.setProperty("--chat-top", `${viewport.offsetTop}px`);
      el.style.setProperty("--chat-height", `${viewport.height}px`);
    };
    fitViewport();
    viewport.addEventListener("resize", fitViewport);
    viewport.addEventListener("scroll", fitViewport);
    return () => {
      viewport.removeEventListener("resize", fitViewport);
      viewport.removeEventListener("scroll", fitViewport);
    };
  }, [focused]);
  // Put the reader back where they were, after every layout effect that moves
  // the box (the phone's visual-viewport sizing above included) has run.
  useLayoutEffect(() => {
    if (!scrollAnchor.current || !expanded) return;
    applyAnchor();
  }, [focused, focusFont]);
  useLayoutEffect(() => {
    const onKey = (e) => {
      if (e.isComposing || document.querySelector(".quick-switch[open], dialog.page-dialog[open]")) return;
      if (e.key === "Escape" && search?.open) return;
      if (e.key === "Escape" && focused) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setFocus(false);
        return;
      }
      if (page && (recipient || focused) && (!document.querySelector(".thread.focused") || focused)
          && e.code === "KeyL" && e.shiftKey && platformModifier(e) && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) toggleFocus();
      }
    };
    // Consume Escape before page-level shortcuts, regardless of listener order.
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [focused, recipient, search?.open]);
  const noteAway = (el) => {
    const away = el.scrollHeight - el.scrollTop - el.clientHeight > JUMP_SHOW_PX;
    const newest = msgs.findLast(m => typeof m.id === "number")?.id ?? 0;
    setAwayFrom(prev => (away ? prev ?? newest : null));
  };
  // What an answer from here has seen. Not when scrolled up: a newer message
  // can be out of sight.
  const seenId = recipient && expanded && awayFrom === null && caughtUp && !jumpTo ? msgs.findLast(m => m.sender === recipient && typeof m.id === "number")?.id : null;
  useLayoutEffect(() => {
    if (!recipient) return;
    showing(recipient, seenId);
    return () => showing(recipient, null);
  }, [recipient, seenId]);
  const jumpToBottom = () => {
    const el = boxRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const newSinceAway = awayFrom === null ? 0
    : msgs.filter(m => typeof m.id === "number" && m.id > awayFrom && m.sender !== "owner").length;
  // Scrolling up to near the top loads older history, page after page while
  // the reader stays there: a page may hold no messages of this thread.
  const nearTop = useRef(false);
  const wantOlder = (el) => {
    // Give the next page a screen and a half to arrive. A short
    // thread resting at the bottom must not fetch the entire archive.
    nearTop.current = el.scrollHeight - el.clientHeight - el.scrollTop > 1
      && el.scrollTop < Math.max(OLDER_PX, el.clientHeight * 1.5);
    if (nearTop.current && older?.more && !older.busy && !older.error) older.load();
  };
  useEffect(() => {
    if (nearTop.current && boxRef.current && expanded) wantOlder(boxRef.current);
  }, [older?.busy, older?.more]);
  const saveReturnScroll = el => {
    if (returnState) returnState.scroll = {
      lastId, pinned: follower.current.pinned(),
      distance: el.scrollHeight - el.clientHeight - el.scrollTop,
    };
  };
  useLayoutEffect(() => {
    if (returnState) returnState.expanded = expanded;
  }, [expanded, returnState]);
  const onScroll = (e) => {
    if (!expanded) return;
    wantOlder(e.currentTarget);
    noteAway(e.currentTarget);
    scrolledAway(e.currentTarget);
    savedScroll.current = e.currentTarget.scrollTop;
    if (previousHistory.current) previousHistory.current.top = e.currentTarget.scrollTop;
    follower.current.onScroll(e.currentTarget);
    saveReturnScroll(e.currentTarget);
  };
  const resizeBounds = () => ({ min: 120, max: Math.max(120, Math.floor(innerHeight * .85)) });
  const resizeTo = (height) => {
    const { min, max } = resizeBounds();
    setHistoryHeight(Math.max(min, Math.min(max, Math.round(height))));
  };
  const resizeStart = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { y: e.clientY, height: boxRef.current.getBoundingClientRect().height };
  };
  const resizeMove = (e) => {
    if (!resizeRef.current) return;
    resizeTo(resizeRef.current.height + e.clientY - resizeRef.current.y);
  };
  const resizeEnd = (e) => {
    if (!resizeRef.current) return;
    resizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const resizeKey = (e) => {
    const current = historyHeight ?? boxRef.current.getBoundingClientRect().height;
    const { min, max } = resizeBounds();
    const next = e.key === "ArrowUp" ? current - 40
      : e.key === "ArrowDown" ? current + 40
        : e.key === "Home" ? min
          : e.key === "End" ? max : null;
    if (next === null) return;
    e.preventDefault();
    resizeTo(next);
  };
  return html`<div ref=${threadRef} class=${`thread ${focused ? "focused" : ""}`} role=${focused ? "dialog" : null}
      style=${focused ? { "--focus-font": `${focusFont}px` } : null}
      aria-label=${focused ? `Conversation ${a} and ${b}` : null}>
    ${focused && html`<${UpdateNote} />`}
    <div class="thread-head">
      <button type="button" class="bar thread-toggle" aria-expanded=${expanded} aria-controls=${bodyId}
          disabled=${focused} onClick=${() => setExpanded(v => !v)}>
        <span class="thread-chevron" aria-hidden="true">${expanded ? "▾" : "▸"}</span>
        <span class="thread-participants">${disp(a)} <span class="swap">⇄</span> ${disp(b)}</span>
        <span class="n">${plural(msgs.length, "msg")}${held > 0 && html` · <span class="held-count" title="Messages waiting until the agent is ready">${held} held</span>`}${lastActive && html`${" · "}<time datetime=${new Date(lastPeerMessage.ts * 1000).toISOString()}
            title=${`Last active ${lastActive.full}`}>${lastActive.short}</time>`}</span>
      </button>
      ${search && html`<button type="button" class="thread-focus" aria-label="Search conversation" title=${`Search conversation (${shortcut("search")})`} aria-keyshortcuts=${ariaKeys("search")} onClick=${search.show}>⌕</button>`}
      ${focused && html`
        <button type="button" class="thread-focus" title="Smaller text" aria-label="Smaller text"
          disabled=${focusFont <= FOCUS_FONT.min} onClick=${() => stepFont(-FOCUS_FONT.step)}>A−</button>
        <button type="button" class="thread-focus" title="Larger text" aria-label="Larger text"
          disabled=${focusFont >= FOCUS_FONT.max} onClick=${() => stepFont(FOCUS_FONT.step)}>A+</button>`}
      ${recipient && html`<${AutoReadToggle} auto=${autoRead} />`}
      ${canWalkie && html`<${WalkieToggle} on=${walkieOn} toggle=${() => setWalkieMode(recipient, !walkieOn)} />`}
      ${focused && newTask && html`<button type="button" class="thread-focus thread-task" aria-haspopup="dialog"
        aria-label=${`Create task for ${recipient}`} title="New task" onClick=${newTask}>+<span class="focus-label"> task</span></button>`}
      ${peer && !focused && html`<a class="thread-focus thread-goto" href=${agentHash(peer)}
        title=${`Open ${peer}'s page`}>open ${peer} →</a>`}
      <button type="button" class="thread-focus thread-focus-toggle" aria-pressed=${focused} onClick=${toggleFocus}
        aria-label=${focused ? "Close focused conversation" : "Focus conversation"}
        title=${focused ? `Back to the page (${shortcut("leave")} or ${shortcut("focus")})` : `Fill the window${recipient ? ` (${shortcut("focus")})` : ""}`} aria-keyshortcuts=${recipient ? ariaKeys("focus") : null}>
        <span aria-hidden="true">${focused ? "✕" : "⤢"}</span><span class="focus-label">${focused ? " close" : " focus"}</span></button>
    </div>
    <div id=${bodyId} class="thread-body" hidden=${!expanded}>
    ${search && html`<${ConversationSearchBar} search=${search} />`}
    <${PinStrip} pins=${pins} open=${setOpenPin} />
    ${expanded && html`<div class="msgs" ref=${boxRef} onScroll=${onScroll}
      style=${historyHeight === null ? null : { height: `${historyHeight}px` }}>
      ${older?.more && html`<button type="button" key="older" class="mini older-history" disabled=${older.busy} onClick=${older.load}>
        ${older.busy ? "loading older messages…" : "scroll up or click for older messages"}</button>`}
      ${msgs.flatMap(m => html`${gapAt.has(m.id) && html`<div key=${`gap-${m.id}`} class="msg-gap" role="note">
        <span>${gapLabel(gapAt.get(m.id))}</span>
        ${loadGap && html`<button type="button" class="mini" onClick=${() => loadGap(gapAt.get(m.id))}>load them</button>`}</div>`}
        <${ThreadRow} key=${m.id} m=${m} now=${now} original=${byId.get(m.reply_to)}
          right=${sentByViewer(m.sender, a, b, page)} pinned=${pinned.has(m.id)} fresh=${freshIds.has(m.id)}
          words=${search?.words} openMenu=${openMenu} canReply=${canReply(m)} setReplyTo=${setReplyTo}
          voice=${voice} voiceOwner=${voiceOwner} refresh=${refreshRow} canSend=${canSend && m.id === awaitedId}
          sendNote=${m.id === awaitedId && sendNote?.id === m.id ? sendNote : null} setSendNote=${setSendNote} />`)}
      ${typing && html`<div key="typing" class="msg typing" role="status" aria-label=${`${recipient} is working on a reply`}>
        <div class="bubble"><span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span></div>
        <div class="tag">${disp(recipient)} · working</div>
      </div>`}
      ${recipient && html`<div class="jump-dock">${awayFrom !== null && html`<button type="button" class="jump-bottom" onClick=${jumpToBottom}
        title="Scroll to the newest message">↓ jump to bottom${newSinceAway > 0 ? html` <span class="jump-new">· ${newSinceAway} new</span>` : ""}</button>`}</div>`}
    </div>`}
    ${menu && html`<div class="msg-menu" role="menu" style=${{ left: `${menu.x}px`, top: `${menu.y}px` }}
        onClick=${e => e.stopPropagation()}>
      <button type="button" role="menuitem" autofocus onClick=${() => { setReplyTo({ ...menu.m, quote: menu.quote }); setMenu(null); }}>↩ reply</button>
      <button type="button" role="menuitem" onClick=${async () => { setMenu(null); if (!await copyText(menu.m.content || "")) showNotice("Could not copy the text."); }}>copy text</button>
      <button type="button" role="menuitem" onClick=${() => { setPinned(menu.m.id, !pinned.has(menu.m.id), refresh); setMenu(null); }}>
        ${pinned.has(menu.m.id) ? "unpin" : "📌 pin"}</button>
    </div>`}
    ${openPin && html`<${PinDialog} m=${pins.find(p => p.id === openPin.id) || openPin} now=${now} refresh=${refresh}
      messages=${msgs} right=${sentByViewer(openPin.sender, a, b, page)}
      close=${() => setOpenPin(null)} inChat=${m => { location.hash = pinHref(m); }} />`}
    <button type="button" class="history-resizer" role="separator" aria-orientation="horizontal"
      aria-label="Resize conversation history"
      aria-valuemin="120" aria-valuemax=${resizeBounds().max}
      aria-valuenow=${historyHeight ?? Math.round(boxRef.current?.getBoundingClientRect().height || 0)} title="Drag to resize conversation history"
      onPointerDown=${resizeStart} onPointerMove=${resizeMove}
      onPointerUp=${resizeEnd} onPointerCancel=${resizeEnd} onKeyDown=${resizeKey}>
      <span>drag to resize history</span>
    </button>
    <${SpeechError} />
    ${walkieOn && html`<${WalkiePanel} key=${recipient} recipient=${recipient} msgs=${msgs} />`}
    ${recipient && html`<${MessageComposer} recipient=${recipient} refresh=${refresh} autoFocus=${!!page && !walkieOn} focused=${focused}
      replyTo=${replyTo} clearReply=${() => setReplyTo(null)} hidden=${walkieOn} />`}
    </div>
  </div>`;
}

// Whether the text is on the clipboard now. A page without https has none.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// What the owner can do with a message still in the outbox. Nothing but
// copy while it is on the wire: the hub may be storing it right now. One the
// owner is taking back is not sent again: the hub may have cancelled it.
function OutboxControls({ item }) {
  const takingBack = !!item.wish;
  const busy = item.state === "sending" || (takingBack && !item.error);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState("");
  const copy = async () => {
    if (!await copyText(item.content)) return setNote("could not copy it");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const discard = async () => {
    if (await (item.recording ? confirmDialog("Delete this recording and its message? The agent will not get it.", { confirmLabel: "delete" })
      : confirmDialog("Discard this message? The agent will not get it."))) withdraw(item);
  };
  const edit = async () => {
    setNote("");
    // For one that went out, the entry itself says what the hub answered.
    if (await editIntoDraft(item) === null && neverSent(item)) setNote("could not move it to the message box; it stays here");
  };
  return html`<span class="outbox-actions">
    ${item.recording ? html`<${RecordingButtons} item=${item} />`
      : html`${item.state === "failed" && !takingBack && html`<button type="button" class="mini" onClick=${() => retryOutbox(item.client_id)}>retry</button>`}
        <button type="button" class="mini" onClick=${copy}>${copied ? "copied" : "copy"}</button>`}
    <button type="button" class="mini" disabled=${busy} title="Put it back in the message box" onClick=${edit}>edit</button>
    <button type="button" class="mini" disabled=${busy} onClick=${discard}>${item.recording ? "delete" : "discard"}</button>
    ${note && html`<span class="ctx" role="status">${note}</span>`}
  </span>`;
}
