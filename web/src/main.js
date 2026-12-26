import "../styles.css";
import { QuickSwitcher, noteOpened } from "./quick-switch.js";
import { CHATS_ROUTE, ChatsView } from "./chats-view.js";
import { html, render } from "htm/preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { usePoll } from "./use-poll.js";
import { noteHubClock } from "./hub-clock.js";
import { Settings } from "./settings.js";
import { ShortcutHelp } from "./shortcut-help.js";
import { ariaKey, ariaKeys, keyText, shortcut } from "./shortcuts.js";
import { useViewKeys } from "./view-keys.js";
import { startTheme } from "./theme.js";
import { pollMs, useLowBandwidth } from "./low-bandwidth.js";
import { applyState, haveHeader } from "./state-delta.js";
import { openLinksInSafari } from "./safari-links.js";
import { platformModifier, stamp, focusHash, harnessStyle } from "./shared.js";
import { machineColor, machineList, oldBuzz } from "./machines.js";
import { COMPACT_LAYOUT, useMedia } from "./use-media.js";
import { HiveView } from "./hive.js";
import { TabView } from "./tabs.js";
import { MoreMenu, Place } from "./nav-more.js";
import { UsageSummary } from "./usage-summary.js";
import { BOARD_ROUTE, BoardView, parseBoardRoute } from "./board.js";
import { TAB_ROUTE, stepView, tabHash } from "./views.js";
import { HistoryView, HISTORY_ROUTE } from "./history.js";
import { attentionReporter } from "./native.js";
import { notificationReporter } from "./notifications.js";
import { teammates } from "./teammates.js";
import { parseAgentRoute } from "./agent-route.js";
import { readJSON, readStored, writeJSON, writeStored } from "./storage.js";
import { useTeammateKeys, FocusView } from "./agent-page.js";
import { setSwitchCarry } from "./thread.js";
import { showNotice } from "./dialogs.js";
import { heads, observe, messagesIn, onKept, outboxMessage, recover, standsFor, startOutbox, useOutbox } from "./outbox.js";
import { requestTaskFocus, TaskComposer, TeamTasks, Kanban } from "./tasks.js";
import { SIDEBAR_VIEW_KEY, AgentsPanel } from "./team-bees.js";
import { StuckAgents } from "./stuck.js";
import { SupervisorPin, useSupervisorShortcut } from "./supervisor-pin.js";
import { IdleCompactPanel } from "./idle-compact.js";
import { UnblockPanel } from "./unblock.js";
import { parseTaskComment, setTaskIds, taskHref } from "./markdown.js";
import { copyTex } from "./math-copy.js";
import { loadMathWhenWanted } from "./math-load.js";
import { UpdateNote, keepPlace, noteUpdate, reloadPage, returnTo, scrolled, takePlace } from "./page-update.js";
import { PageState, TaskRefDialog } from "./task-details.js";

// The same machine key drives the hive and roster, including disconnected
// or removed machines whose agents still have history here.
function MachineBar({ state, machine, selectMachine }) {
  const machines = machineList(state.nodes, state.recipients);
  return html`<section class="machine-bar" aria-label="Machine selector">
    <div class="machine-heading"><span>Machines</span><small>Color identifies the machine</small></div>
    <div class="machine-choices">
      <button class=${`machine-choice all ${machine === null ? "active" : ""}`} aria-pressed=${machine === null}
        onClick=${() => selectMachine(null)}><strong>all machines</strong><span>${machines.length} machines · ${state.recipients.filter(r => r.pane_alive).length} live agents</span></button>
      ${machines.map(n => html`<button key=${n.name} class=${`machine-choice ${machine === n.name ? "active" : ""} ${n.connected ? "" : "disconnected"}`}
          style=${`--machine:${machineColor(n.name)}`} aria-pressed=${machine === n.name}
          onClick=${() => selectMachine(machine === n.name ? null : n.name)}>
        <strong><span class="machine-mark" aria-hidden="true"></span>${n.name}${n.local && html`<small>hub</small>`}</strong>
        <span>${n.connected ? "Connected" : n.missing ? "Not enrolled" : "Disconnected"} · ${n.live} live${n.total > n.live ? ` / ${n.total} registered` : " agents"}</span>
        ${oldBuzz(n) && html`<span class="old-buzz" title=${oldBuzz(n).title}>Buzz ${oldBuzz(n).text}</span>`}
      </button>`)}
    </div>
    ${machine !== null && html`<div class="machine-filter-note">Highlighting bees and showing agents on <b>${machine}</b>. Task board shows all machines. <button onClick=${() => selectMachine(null)}>clear filter ×</button></div>`}
  </section>`;
}

// How often a hidden tab that can notify still polls.
const HIDDEN_POLL_MS = 10000;
// How often a quiet dashboard (every poll 304) still moves its clock on.
const CLOCK_REFRESH_MS = 30000;

function Overview({ state, refresh, machine, harness, setHarness, unreadFor, onCreateTask }) {
  return html`<div>
    <h2>activity</h2>
    <${HiveView} state=${state} refresh=${refresh} machine=${machine} harness=${harness} setHarness=${setHarness}
      compactBody=${html`<${AgentsPanel} state=${state} refresh=${refresh} machine=${machine} harness=${harness} setHarness=${setHarness} unreadFor=${unreadFor} onCreateTask=${onCreateTask} />`} />
    <${Kanban} state=${state} refresh=${refresh} />
    <${IdleCompactPanel} />
    <${UnblockPanel} />
  </div>`;
}

// A page saved to the iOS home screen opens without Safari's address bar,
// so it has no reload button and no pull-to-refresh. It gets its own.
const STANDALONE = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

const ROSTER_OPEN_KEY = "swarm-roster-open";
const LAST_AGENT_KEY = "swarm-last-agent";

// After the reload button: what the page before it showed.
const before = takePlace();

const reportNotifications = notificationReporter({ invoke: globalThis.__TAURI__?.core?.invoke });
const reportAttention = attentionReporter(globalThis.__TAURI__?.core?.invoke);

// Its own component, so the tick redraws one span and not the whole page.
function Clock() {
  const [time, setTime] = useState(() => new Date().toLocaleTimeString());
  usePoll(() => setTime(new Date().toLocaleTimeString()), 1000);
  return html`<span class="clock">${time}</span>`;
}

// The hub's state with the outbox in it: each waiting message joins its
// thread, and failed attempts the hub recorded for it are left out.
function outboxView(state, items) {
  if (!items.length) return state;
  const hidden = standsFor(items);
  const first = heads(items);
  return { ...state, outboxHides: hidden,
    messages: [...state.messages.filter(m => !hidden(m)),
      ...messagesIn(items).map(i => outboxMessage(i, first.get(i.recipient) === i))] };
}

function App() {
  const compact = useMedia(COMPACT_LAYOUT);
  const [state, setState] = useState(null);
  // The task popup: {team} or {user}, or null while closed.
  const [taskTarget, setTaskTarget] = useState(null);
  const [taskNotice, setTaskNotice] = useState("");
  const openTask = target => { setTaskNotice(""); setTaskTarget(target); };
  // A "#N" task link in a message: a plain click opens the task's details;
  // a modified or middle click follows the href as usual.
  const [refTask, setRefTask] = useState(() => parseTaskComment(location.hash)); // { id, comment }
  useEffect(() => {
    const onClick = (e) => {
      const a = e.target.closest?.("a.task-ref[data-task-id]");
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      setRefTask({ id: Number(a.dataset.taskId) });
    };
    const onHash = () => { const link = parseTaskComment(location.hash); if (link) setRefTask(link); };
    document.addEventListener("click", onClick);
    addEventListener("hashchange", onHash);
    return () => { document.removeEventListener("click", onClick); removeEventListener("hashchange", onHash); };
  }, []);
  const closeRefTask = () => {
    // A reload must not open the comment again.
    if (parseTaskComment(location.hash)) history.replaceState(null, "", taskHref(refTask.id));
    setRefTask(null);
  };
  // Drop the removed task-popup preference once so old browsers stay clean.
  useEffect(() => { writeStored("agent-swarm:task-popup", null); }, []);
  // The Alt+T listener is attached once; it reads these as they are now.
  const taskKeys = useRef(null);
  useEffect(() => {
    if (!taskNotice) return;
    const timer = setTimeout(() => setTaskNotice(""), 8000);
    return () => clearTimeout(timer);
  }, [taskNotice]);
  const [machine, setMachine] = useState(before?.machine ?? null);
  const [harness, setHarness] = useState(before?.harness ?? null);
  // On a desktop the sidebar sits beside the page and its state is kept. On
  // a phone it slides over the page, so it starts closed on every load.
  const [rosterPinned, setRosterPinned] = useState(() => (readStored(ROSTER_OPEN_KEY) ?? "true") === "true");
  const [rosterOver, setRosterOver] = useState(false);
  const rosterOpen = compact ? rosterOver : rosterPinned;
  const rosterOpenRef = useRef(rosterOpen);
  rosterOpenRef.current = rosterOpen;
  const compactRef = useRef(compact);
  compactRef.current = compact;
  const toggleRef = useRef(null);
  const drawerRef = useRef(null);
  const updateRoster = open => {
    rosterOpenRef.current = open;
    if (compactRef.current) return setRosterOver(open);
    setRosterPinned(open);
    writeStored(ROSTER_OPEN_KEY, String(open));
  };
  const toggleRoster = () => updateRoster(!rosterOpen);
  // The phone drawer covers the page: put the cursor in it when it opens,
  // and close it when a link in it changes the page.
  useEffect(() => {
    if (compact && rosterOver) drawerRef.current?.querySelector("[aria-label=\"Hide agents\"]")?.focus();
  }, [compact, rosterOver]);
  useEffect(() => { setRosterOver(false); }, [location.hash, compact]);
  // A link to the page already open changes no hash, so close on the tap too.
  const drawerClick = e => { if (compact && e.target.closest?.("a[href]")) setRosterOver(false); };
  // Keep the phone drawer's contents until it has slid out of view.
  const [rosterLingers, setRosterLingers] = useState(false);
  useEffect(() => {
    if (!compact) return setRosterLingers(false);
    if (rosterOver) return setRosterLingers(true);
    const timer = setTimeout(() => setRosterLingers(false), 260);
    return () => clearTimeout(timer);
  }, [compact, rosterOver]);
  // A swipe to the right on the phone drawer closes it. A swipe that starts
  // on something that scrolls sideways belongs to that element.
  const swipeRef = useRef(null);
  const swipeStart = e => {
    const t = e.touches[0];
    let el = e.target, sideways = false;
    for (; el && el !== e.currentTarget; el = el.parentElement)
      if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) sideways = true;
    swipeRef.current = !compact || sideways || e.touches.length !== 1 ? null : { id: t.identifier, x: t.clientX, y: t.clientY };
  };
  const swipeCancel = () => { swipeRef.current = null; };
  const swipeEnd = e => {
    const from = swipeRef.current, t = [...e.changedTouches].find(t => t.identifier === from?.id);
    if (!t) return;
    swipeRef.current = null;
    if (t.clientX - from.x > 60 && Math.abs(t.clientY - from.y) < (t.clientX - from.x) / 2) closeRoster();
  };
  const closeRoster = () => { updateRoster(false); requestAnimationFrame(() => toggleRef.current?.focus()); };
  useLayoutEffect(() => {
    const onKey = e => {
      if (!platformModifier(e) || e.code !== "KeyB" || e.shiftKey || e.altKey
          || e.isComposing || e.defaultPrevented || document.activeElement?.isContentEditable
          || document.querySelector("dialog[open], .thread.focused")) return;
      e.preventDefault();
      if (e.repeat) return;
      // Move focus out of a drawer that is about to become inert; otherwise
      // keep the cursor in the composer so a toggle does not interrupt typing.
      if (rosterOpenRef.current && document.activeElement?.closest?.("#agent-sidebar")) closeRoster();
      else updateRoster(!rosterOpenRef.current);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  const [connected, setConnected] = useState(true);
  const [route, setRoute] = useState(location.hash);
  // Alt+[ / Alt+] belong to the app, not to the agent page (see the hook).
  const routeUser = parseAgentRoute(route)?.user ?? null;
  const routeCrew = useMemo(
    () => teammates(state?.recipients || [], state?.teams || [], routeUser),
    [state?.recipients, state?.teams, routeUser],
  );
  useTeammateKeys(routeCrew && routeCrew.members);
  useSupervisorShortcut(state, route);
  const [freshIds, setFreshIds] = useState(new Set());
  const seen = useRef({ maxId: before?.seen?.maxId ?? 0, first: true, byAgent: before?.seen?.byAgent ?? {}, archives: new Set(before?.seen?.archives) });
  // Snapshot ownership is independent of message read cursors.
  const polling = useRef({ generation: 0, inFlight: null, queued: false, active: true, shown: null });
  // Messages the owner sent that the hub has not confirmed yet. They show
  // in their threads in place of any failed attempt the hub recorded.
  const outbox = useOutbox();

  // #/agent/<handle>?m=<message id> opens the page at one message.
  const agentRoute = parseAgentRoute(route);
  const focusUser = agentRoute?.user ?? null;
  const onHistory = route.startsWith(HISTORY_ROUTE);
  const onChats = route.startsWith(CHATS_ROUTE);
  const onTab = route.startsWith(TAB_ROUTE) ? decodeURIComponent(route.slice(TAB_ROUTE.length)) : null;
  const boardRoute = parseBoardRoute(route);
  const onOverview = !focusUser && !onHistory && !onChats && !onTab && !boardRoute;
  const [lastAgent, setLastAgent] = useState(() => readJSON(LAST_AGENT_KEY));
  // A reused handle is a different conversation. Include the most recent
  // retirement of that handle in the remembered address.
  const retirement = user => (state?.retired_agents || [])
    .filter(r => r.original_id === user).map(r => r.archive_id).sort().join(",");
  const currentAgent = state?.recipients.find(r => r.user_id === focusUser);
  const currentRetirement = retirement(focusUser);
  const savedAgent = lastAgent?.user && lastAgent.retirement === retirement(lastAgent.user)
    ? state?.recipients.find(r => r.user_id === lastAgent.user) : null;
  // Before any agent page has been opened in this browser, the tab offers the
  // agent the owner last talked with, so it is there from the first visit.
  const recentChat = !currentAgent && !savedAgent && state ? (() => {
    const known = new Map(state.recipients.map(r => [r.user_id, r]));
    // A reclaimed handle's messages from before its retirement belong to the old agent.
    const retiredAt = new Map();
    for (const r of state.retired_agents || []) {
      retiredAt.set(r.original_id, Math.max(retiredAt.get(r.original_id) ?? 0, r.retired_at ?? 0));
    }
    let best = null;
    for (const m of state.messages) {
      const other = m.sender === "owner" ? m.recipient : m.recipient === "owner" ? m.sender : null;
      if (!other || !known.has(other) || m.ts <= (retiredAt.get(other) ?? -Infinity)) continue;
      if (!best || m.id > best.id) best = { id: m.id, agent: known.get(other) };
    }
    return best?.agent ?? null;
  })() : null;
  const agentTab = currentAgent || savedAgent || recentChat;
  const agentTabHash = agentTab ? focusHash(agentTab.user_id) : null;
  // The header in order. Its links, Cmd/Ctrl+number and Cmd/Ctrl+Shift+[ ] all
  // read this list. The agent keeps its place while there is none, so that no
  // number ever moves.
  const views = [
    { href: "#/", label: "overview", on: onOverview },
    agentTab ? { href: agentTabHash, label: `Return to ${agentTab.user_id}`, on: !!focusUser } : null,
    { href: CHATS_ROUTE, label: "chats", on: onChats },
    { href: HISTORY_ROUTE, label: "task history", on: onHistory },
    { href: BOARD_ROUTE, label: "boards", on: !!boardRoute },
    ...(state?.tabs || []).map(t => ({ href: tabHash(t), label: t, on: onTab === t })),
  ];
  const viewsRef = useRef(null);
  viewsRef.current = views;
  const numbered = useViewKeys(views);
  views.forEach((view, i) => {
    if (!view || i > 8) return;
    const key = `Mod+${i + 1}`;
    if (numbered) view.n = i + 1;
    const also = i === 0 && "overview"; // its own key works too
    const name = view.label[0].toUpperCase() + view.label.slice(1);
    view.keys = {
      title: `${name} (${keyText(key)}${also ? ` or ${shortcut(also)}` : ""})`,
      "aria-keyshortcuts": `${ariaKey(key)}${also ? ` ${ariaKeys(also)}` : ""}`,
    };
  });
  useLayoutEffect(() => {
    if (!currentAgent) return;
    const next = { user: focusUser, retirement: currentRetirement };
    setLastAgent(next);
    writeJSON(LAST_AGENT_KEY, next);
  }, [currentAgent?.user_id, currentRetirement]);

  // Keep one conversation's loaded pages and reading position while visiting
  // another view. Discard them when changing agent or when its handle retires.
  const conversation = useRef(before?.conversation ?? null);
  if (currentAgent && (conversation.current?.user !== focusUser
      || conversation.current.retirement !== currentRetirement)) {
    conversation.current = { user: focusUser, retirement: currentRetirement };
  }
  if (state && !agentTab) conversation.current = null;
  // What the reload button gives to the next page.
  keepPlace(() => ({ machine, harness, conversation: conversation.current, window: scrolled(),
    roster: drawerRef.current?.querySelector(".roster")?.scrollTop ?? 0,
    seen: { ...seen.current, archives: [...seen.current.archives] } }));
  const loaded = !!state;
  useLayoutEffect(() => {
    if (!loaded || !before) return;
    returnTo(before.window);
    const roster = drawerRef.current?.querySelector(".roster");
    if (roster) roster.scrollTop = before.roster;
  }, [loaded]);

  // Remember when each agent was opened; the agent switcher lists recent ones first.
  useEffect(() => { if (focusUser) noteOpened(focusUser); }, [focusUser]);
  // A roster link may be several screens down on a phone. Bring the new
  // view into sight; polling and task-history filters must not move it.
  const boardKey = boardRoute ? `${boardRoute.team}:${boardRoute.post}:${boardRoute.view}` : null;
  const previousView = useRef({ focusUser, onHistory, boardKey });
  useEffect(() => {
    const before = previousView.current;
    previousView.current = { focusUser, onHistory, boardKey };
    if ((before.focusUser !== focusUser || before.onHistory !== onHistory || before.boardKey !== boardKey) && compact)
      document.querySelector(".stage")?.scrollIntoView({ block: "start" });
  }, [focusUser, onHistory, boardKey, compact]);

  const poll = (refresh = true) => {
    const job = polling.current;
    if (!job.active) return Promise.resolve();
    if (job.inFlight) {
      if (refresh) {
        // A mutation needs a snapshot taken after it, not the old in-flight
        // snapshot. Coalesce refreshes, but make every prior completion stale.
        job.generation++;
        job.queued = true;
      }
      return job.inFlight;
    }
    job.generation++;
    job.inFlight = (async () => {
      // One immediate full refetch per poll when a reply cannot be used;
      // past that, the next timer tick tries again.
      let retried = false;
      do {
        job.queued = false;
        const generation = job.generation;
        try {
          // The hub answers 304 when nothing changed since the state shown,
          // and otherwise sends only the sections that changed.
          const have = haveHeader(job.shown?.state);
          const sentAt = Date.now();
          const r = await api("/api/state", {
            cache: "no-store", headers: {
              ...(job.shown?.etag ? { "If-None-Match": job.shown.etag } : {}),
              ...(have ? { "X-State-Have": have } : {}),
            },
          });
          if (r.status === 304) {
            if (!job.active || generation !== job.generation) continue;
            setConnected(true);
            // Keep relative times moving through a quiet spell, now and then.
            if (Date.now() - job.shown.at > CLOCK_REFRESH_MS) {
              job.shown.at = Date.now();
              const now = Date.now() / 1000 + job.shown.skew;
              setState(prev => prev && { ...prev, now });
            }
            continue;
          }
          if (!r.ok || !r.body) throw new Error("Snapshot unavailable");
          noteHubClock(r.body.now, sentAt);
          if (!job.active || generation !== job.generation) continue;
          const s = applyState(r.body, job.shown?.state);
          if (!s) {
            // The reply leaned on a copy this page does not hold: start over.
            job.shown = null;
            if (!retried) { retried = true; job.queued = true; }
            continue;
          }
          job.shown = { state: s, etag: r.headers.get("ETag"), at: Date.now(), skew: s.now - Date.now() / 1000 };
          const st = seen.current;
          const maxId = Math.max(st.maxId, ...s.messages.map(m => m.id), 0);
          const fresh = s.messages.filter(m => m.id > st.maxId);
          if (!st.first && fresh.length) {
            setFreshIds(new Set(fresh.map(m => m.id)));
          }
          for (const { archive_id, original_id } of s.retired_agents || []) {
            if (st.archives.has(archive_id)) continue;
            st.archives.add(archive_id);
            st.byAgent[archive_id] = st.byAgent[original_id] ?? maxId;
            delete st.byAgent[original_id];
          }
          for (const rec of s.recipients) {
            if (!(rec.user_id in st.byAgent)) st.byAgent[rec.user_id] = maxId;
          }
          st.maxId = maxId;
          // A page opened straight onto an agent that has since gone (a
          // bookmark, or the Mac app reopening where it was) shows the overview.
          const opened = parseAgentRoute(location.hash);
          if (st.first && opened && !s.recipients.some(r => r.user_id === opened.user)
              && !s.retired_agents?.some(r => r.archive_id === opened.user))
            location.replace("#/");
          st.first = false;
          setState(s);
          noteUpdate(s);
          setConnected(true);
          reportAttention(s.recipients);
          reportNotifications(s.messages);
        } catch {
          if (job.active && generation === job.generation) setConnected(false);
        }
      } while (job.active && job.queued);
    })().finally(() => {
      job.inFlight = null;
      // Another promise can request a refresh after the loop exits but
      // before this finalizer runs. Drain it and keep awaiting callers tied
      // to that fresh read, rather than losing it until the next timer tick.
      if (job.active && job.queued) return poll(false);
    });
    return job.inFlight;
  };
  // A hidden tab stops polling, and polls at once when shown again. While
  // it can raise a desktop notification (the Mac app, or a browser that
  // allowed them) it keeps a slow poll, so new messages still alert.
  const hiddenPoll = useRef(0);
  const low = useLowBandwidth();
  usePoll(() => {
    if (document.hidden) {
      const notifies = !!globalThis.__TAURI__?.core?.invoke || globalThis.Notification?.permission === "granted";
      if (!notifies || Date.now() - hiddenPoll.current < HIDDEN_POLL_MS) return;
      hiddenPoll.current = Date.now();
    }
    poll(false);
  }, pollMs(low));
  useEffect(() => {
    const shown = () => { if (!document.hidden) poll(false); };
    document.addEventListener("visibilitychange", shown);
    return () => document.removeEventListener("visibilitychange", shown);
  }, []);
  // The outbox sends from this tab; a reconnect retries what failed while
  // the hub was away, and a returning agent gets what it missed.
  useEffect(() => { startOutbox(() => poll()); }, []);
  useEffect(() => onKept(({ wish, status }) => showNotice(`${wish === "edit" ? "Not taken back" : "Not discarded"}: ${{
    delivered: "the agent already has this message.",
    unknown: "it was typed, and the agent may have it.",
    pending: "the hub is typing it now. It is cancelled only if nothing reaches the agent. The chat shows how it ends.",
  }[status]}`)), []);
  const wasConnected = useRef(true);
  useEffect(() => {
    if (connected && !wasConnected.current) recover();
    wasConnected.current = connected;
  }, [connected]);
  useEffect(() => { if (state?.recipients) observe(state.recipients); }, [state?.recipients]);
  useEffect(() => {
    const onHash = () => setRoute(location.hash);
    const onKey = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented && !e.repeat
          && !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)
          && !document.activeElement.isContentEditable && !document.querySelector("dialog[open]")) {
        if (rosterOpenRef.current) closeRoster();
      }
      // Alt+H goes home to the overview from any page, even while typing:
      // drafts are saved as they are typed. Matched by physical key, since
      // Option+H types a character on a Mac.
      if (e.code === "KeyH" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
          && !e.isComposing && !document.querySelector("dialog[open]")
          && location.hash !== "#/" && location.hash !== "") {
        e.preventDefault();
        location.hash = "#/";
      }
      // Alt+T opens the task popup on an agent's page, or focuses the
      // create-task box on the board, even while typing. Matched by physical
      // key (Option+T types a character on a Mac); preventDefault keeps
      // Firefox from opening its Tools menu.
      if (e.code === "KeyT" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
          && !e.isComposing && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        const user = parseAgentRoute(location.hash)?.user;
        const recipients = taskKeys.current;
        if (recipients.some(r => r.user_id === user))
          openTask({ user });
        else requestTaskFocus();
      }
      // Cmd+Shift+[ / ] (Ctrl+Shift elsewhere) step through the header's
      // views. Browsers keep these keys for their own tabs; the Mac app and
      // an installed app window pass them to the page.
      const by = e.code === "BracketRight" ? 1 : e.code === "BracketLeft" ? -1 : 0;
      if (by && platformModifier(e) && e.shiftKey && !e.altKey && !e.isComposing
          && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        location.hash = stepView(location.hash, viewsRef.current.filter(Boolean).map(v => v.href), by);
      }
    };
    addEventListener("hashchange", onHash);
    addEventListener("keydown", onKey);
    return () => {
      polling.current.active = false;
      polling.current.generation++;
      removeEventListener("hashchange", onHash);
      removeEventListener("keydown", onKey);
    };
  }, []);

  taskKeys.current = state?.recipients || [];

  // Messages link "#N" only for tasks that exist. The polled state has the
  // current tasks; the ids of the rest load again whenever a task is added,
  // closed or deleted.
  const [allTaskIds, setAllTaskIds] = useState([]);
  useEffect(() => {
    if (!state) return;
    let live = true;
    api("/tasks/ids").then(({ ok, body }) => { if (live && ok && Array.isArray(body?.ids)) setAllTaskIds(body.ids); });
    return () => { live = false; };
  }, [state ? JSON.stringify(state.task_counts ?? {}) : null]);
  const knownTaskIds = useMemo(() => [...allTaskIds, ...(state?.tasks || []).map(t => t.id)],
    [allTaskIds, state?.tasks]);
  setTaskIds(knownTaskIds);

  const [, redraw] = useState(0);
  useEffect(() => {
    loadMathWhenWanted(() => redraw(n => n + 1));
    document.addEventListener("copy", copyTex);
    return () => document.removeEventListener("copy", copyTex);
  }, []);

  // messages involving the focused agent count as read
  if (focusUser && seen.current.byAgent[focusUser] !== undefined) {
    seen.current.byAgent[focusUser] = seen.current.maxId;
  }
  const unreadFor = (u) => {
    if (!state || u === focusUser) return false;
    const since = seen.current.byAgent[u] ?? seen.current.maxId;
    return state.messages.some(m =>
      m.id > since && m.sender === u && m.recipient === "owner");
  };

  // Task history and boards stay in the bar on a wide screen; on a phone
  // they join the hub's extra tabs (AGENT_SWARM_TABS) under "More", so the
  // bar keeps to one row.
  const [overview, agentView, ...others] = views;
  const inBar = others.splice(0, compact ? 1 : 3);
  const viewLink = v => html`<a key=${v.href} href=${v.href} class=${v.on ? "on" : ""} ...${v.keys}>${v.label}<${Place} n=${v.n} /></a>`;
  const header = html`<header class="top">
    <h1 style="cursor:pointer" onClick=${() => { location.hash = "#/"; }}>Buzz</h1>
    <nav class="views" aria-label="views" title=${`Switch views: ${shortcut("views")}`}>
      ${viewLink(overview)}
      ${agentView && html`<a class=${`agent-view-tab ${focusUser ? "on" : ""}`} href=${agentTabHash}
        aria-current=${focusUser ? "page" : null} ...${agentView.keys}>
        <span aria-hidden="true">${harnessStyle(agentTab.flavor).mark}</span>
        <span class="agent-view-label">${agentTab.user_id}</span><${Place} n=${agentView.n} />
      </a>`}
      ${inBar.map(viewLink)}
      ${others.length > 0 && html`<${MoreMenu} key=${route} items=${others} />`}
    </nav>
    <${QuickSwitcher} state=${state} navigate=${(user, previous) => {
      if (location.hash === focusHash(user)) return;
      setSwitchCarry({ composer: !!previous?.closest?.(".thread .composer"), focus: !!document.querySelector(".thread.focused") });
      setMachine(null);
      location.hash = focusHash(user);
    }} />
    ${!(compact && onOverview) && html`<button type="button" ref=${toggleRef} class=${`mini roster-toggle ${rosterOpen ? "is-open" : ""}`}
      aria-pressed=${rosterOpen} aria-expanded=${rosterOpen} aria-controls="agent-sidebar" onClick=${toggleRoster}
      title=${`Toggle agent sidebar (${shortcut("sidebar")})`} aria-keyshortcuts=${ariaKeys("sidebar")}>
      sidebar ${state?.recipients?.filter(r => r.pane_alive).length ?? 0}
    </button>`}
    <div class="right">
      ${state && html`<${UsageSummary} tabs=${state.tabs || []} />`}
      <span class="live"><span class=${`beacon ${connected ? "" : "down"}`}></span>${connected ? "watching" : "server unreachable"}</span>
      <${ShortcutHelp} />
      <${Settings} />
      <${Clock} />
      ${STANDALONE && html`<button type="button" class="reload" title="Reload the dashboard" aria-label="Reload the dashboard"
        onClick=${reloadPage}><span aria-hidden="true">↻</span><span class="reload-word" aria-hidden="true"> reload</span></button>`}
    </div>
  </header>
  <div class="update-bar"><${UpdateNote} /></div>
  <${StuckAgents} stuck=${state?.stuck} focusUser=${focusUser} />`;

  // The same columns while connecting, so the page does not slide into place.
  const layout = `dashboard-layout ${rosterOpen ? "roster-open" : ""}`;
  if (!state) return html`${header}<main class=${layout}><div class="stage"><div class="empty">connecting…</div></div></main>`;
  const view = outboxView(state, outbox);

  // The header and machine bar sit in the left column, so the roster can run
  // the full height of the window beside them.
  return html`<${PageState.Provider} value=${state}><main class=${layout}>
    <div class="main-col" inert=${compact && rosterOpen}>
    ${header}
    <${SupervisorPin} state=${state} focusUser=${focusUser} />
    ${onOverview && html`<${MachineBar} state=${state} machine=${machine} selectMachine=${setMachine} />`}
    <div class="stage">
      ${focusUser
        ? html`<${FocusView} key=${`${focusUser}:${currentRetirement}`} user=${focusUser} messageId=${agentRoute?.messageId ?? null}
            state=${view} refresh=${poll} freshIds=${freshIds} unreadFor=${unreadFor}
            returnState=${currentAgent ? conversation.current : null}
            onCreateTask=${openTask} />`
        : onHistory
          ? html`<${HistoryView} state=${state} refresh=${poll} />`
          : onChats
            ? html`<${ChatsView} state=${state} unreadFor=${unreadFor} refresh=${poll} />`
            : boardRoute
              ? html`<${BoardView} key=${boardRoute.team ?? "index"} teamId=${boardRoute.team} postId=${boardRoute.post}
                  view=${boardRoute.view} teams=${state.teams || []} now=${state.now}
                  tasksView=${html`<${TeamTasks} teamId=${boardRoute.team} state=${state} refresh=${poll} />`}
                  onCreateTask=${openTask} />`
              : onTab !== null
                ? html`<${TabView} name=${onTab} tabs=${state.tabs || []} />`
                : html`<${Overview} state=${state} refresh=${poll} machine=${machine} harness=${harness} setHarness=${setHarness} unreadFor=${unreadFor} onCreateTask=${openTask} />`}
    </div>
    </div>
    ${compact && rosterOpen && html`<div class="roster-backdrop" onClick=${closeRoster}
      onTouchStart=${swipeStart} onTouchEnd=${swipeEnd} onTouchCancel=${swipeCancel}></div>`}
    <div id="agent-sidebar" ref=${drawerRef} class=${`roster-drawer ${rosterOpen ? "is-open" : ""}`} inert=${!rosterOpen} aria-hidden=${!rosterOpen}
      onClick=${drawerClick} onTouchStart=${swipeStart} onTouchEnd=${swipeEnd} onTouchCancel=${swipeCancel}>
      <aside class="roster">
        ${(!compact || rosterOpen || rosterLingers) && html`<${AgentsPanel} state=${state} refresh=${poll} machine=${onOverview ? machine : null} harness=${harness} setHarness=${setHarness} unreadFor=${unreadFor}
          storageKey=${SIDEBAR_VIEW_KEY} focusUser=${focusUser} onClose=${closeRoster} onCreateTask=${openTask} />`}
      </aside>
    </div>
    ${taskTarget && html`<${TaskComposer} key=${taskTarget.team ? `team:${taskTarget.team.id}` : taskTarget.user}
      state=${state} refresh=${poll} team=${taskTarget.team ?? null} user=${taskTarget.user ?? ""}
      onClose=${() => setTaskTarget(null)} onCreated=${setTaskNotice} />`}
    ${refTask !== null && html`<${TaskRefDialog} key=${`${refTask.id} ${refTask.comment}`} id=${refTask.id} comment=${refTask.comment} state=${state} close=${closeRefTask} />`}
    <div role="status" class=${taskNotice ? "task-notice" : null}>${taskNotice}</div>
  </main></${PageState.Provider}>`;
}

startTheme();
openLinksInSafari();
render(html`<${App} />`, document.getElementById("app"));
