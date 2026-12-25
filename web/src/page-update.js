// Tells the owner what is out of date: this page, or the hub itself. The page
// carries the digest of its own files (the meta tag that the hub fills in), and
// each state poll carries the hub's. While the two differ, a line with a reload
// button shows. The page never reloads by itself. The state also says since when
// newer files on the hub's disk wait for its restart.
import { html } from "htm/preact";
import { useEffect, useState } from "preact/hooks";
import { confirmDialog } from "./dialogs.js";
import { outboxError } from "./outbox.js";
import { usePoll } from "./use-poll.js";

const PLACE_KEY = "agent-swarm:update-place"; // sessionStorage: what the next page puts back

// A landing restarts the hub within a minute. Only a longer wait is worth a line.
const RESTART_LATE_S = 120;

const mine = globalThis.document?.querySelector('meta[name="buzz-page"]')?.content || "";
const changes = new EventTarget();
let told = { outdated: false, waiting: null }; // waiting: since when, on this page's clock
let place = () => ({});

// From a state answer. No `page`: its files are newer than the running hub.
export function noteUpdate({ page, restart_since: since, now }) {
  told = { outdated: !!mine && !!page && page !== mine, waiting: since ? Date.now() / 1000 - (now - since) : null };
  changes.dispatchEvent(new Event("change"));
}

export function UpdateNote() {
  const [{ outdated, waiting }, setShown] = useState(told);
  const [, tick] = useState(0);
  usePoll(() => tick(n => n + 1), waiting ? 10_000 : null);
  useEffect(() => {
    const update = () => setShown(told);
    changes.addEventListener("change", update);
    update();
    return () => changes.removeEventListener("change", update);
  }, []);
  const waited = waiting ? Date.now() / 1000 - waiting : 0;
  const late = waited >= RESTART_LATE_S;
  return (outdated || late) && html`<p class="update-note">
    ${late && html`<span role="status">An update waits for a hub restart</span><span>${waited < 5400 ? `${Math.round(waited / 60)}m` : `${Math.round(waited / 3600)}h`}</span>`}
    ${outdated && html`<span role="status">Buzz was updated</span><button type="button" class="mini" onClick=${reloadPage}>reload</button>`}
  </p>`;
}

// `read` returns what the next page needs to look the same.
export function keepPlace(read) { place = read; }

// What a reload would lose. Text in a chat's message box and in a new task is
// saved as it is typed, a number is saved when its field is left, and a search
// is no loss; any other text is.
const KEPT = ".composer, .task-composer, .h-search, [type=search]";
const NO_TEXT = ["checkbox", "radio", "file", "number"].map(type => `[type=${type}]`).join();
const RECORDING = ["recording", "transcribing"].map(phase => `.mic.${phase}`)
  .concat(["starting", "listening", "transcribing"].map(phase => `.walkie-talk.${phase}`));
const UPLOADING = ".compose-images [role=status]";
const loses = () => !!outboxError() || !!document.querySelector([...RECORDING, UPLOADING].join())
  || [...document.querySelectorAll(`textarea, input:not(${NO_TEXT})`)].some(field => field.value.trim() && !field.closest(KEPT));

export async function reloadPage() {
  if (loses() && !await confirmDialog("Something on this page is not saved or sent yet. Reload anyway?", { confirmLabel: "reload" })) return;
  const now = { hash: location.hash, ...place() };
  // A long conversation may not fit in the storage. It then loads again.
  for (const kept of [now, { ...now, conversation: null }]) {
    try { sessionStorage.setItem(PLACE_KEY, JSON.stringify(kept)); break; } catch { /* too large, or blocked */ }
  }
  location.reload();
}

// What the last page left for this one, once. Null after any other kind of load.
export function takePlace() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(PLACE_KEY));
    sessionStorage.removeItem(PLACE_KEY);
    return kept?.hash === location.hash ? kept : null;
  } catch { return null; }
}

// How far the window is scrolled, and how far past the top of the view: what
// stands above that (the update's line, the usage) can differ after the reload.
const viewTop = () => scrollY + document.querySelector(".stage").getBoundingClientRect().top;
export const scrolled = () => ({ y: scrollY, past: scrollY - viewTop() });

// Put the window back there. The page grows as its parts load, so this goes
// on for a moment, until it fits or the owner scrolls.
const HANDS = ["pointerdown", "keydown", "wheel", "touchstart"];
export function returnTo({ y, past }) {
  if (!y) return;
  const stop = () => { size.disconnect(); clearTimeout(timer); for (const type of HANDS) removeEventListener(type, stop, true); };
  const go = () => {
    const top = past > 0 ? viewTop() + past : y;
    scrollTo({ top, behavior: "instant" });
    if (Math.abs(scrollY - top) < 2) stop();
  };
  const size = new ResizeObserver(go);
  const timer = setTimeout(stop, 5000);
  for (const type of HANDS) addEventListener(type, stop, { capture: true, passive: true });
  size.observe(document.body);
}
