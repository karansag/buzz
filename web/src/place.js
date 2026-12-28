// Where each visited page was scrolled to. Back (the browser's button, a
// swipe, "back to overview") returns there; a link opens a page anew. The
// browser's own help is off: it scrolls before the page is drawn.
import { useState } from "preact/hooks";

const KEY = "agent-swarm:places", MOST = 60;
// By entry of the browser's history: { hash, y, past, link, kept }. `link`, the
// one that the owner left through: { href, n: which of those, top: in the
// window }. `kept`: see useKept.
let places = new Map();
let at = null; // the entry on screen
let asked = null; // the place for the next new entry
let halt = null; // ends a return that goes on

// How far the window is scrolled, and how far past the top of the view: what
// stands above that (the update's line, the usage) can differ later.
const viewTop = () => scrollY + (document.querySelector(".stage")?.getBoundingClientRect().top ?? 0);
const alike = href => [...document.querySelectorAll(".stage a[href]")].filter(a => a.getAttribute("href") === href && a.getClientRects().length);

// Between two pages the entry is the new one and the page still the old.
const settled = () => at !== null && history.state?.place === at;
function record(what) {
  const last = places.get(at);
  places.delete(at); // the newest one last
  places.set(at, { y: 0, past: 0, ...last, hash: location.hash || "#/", ...what });
  if (places.size > MOST) places.delete(places.keys().next().value);
}

function note(a = null) {
  if (halt || !settled()) return;
  const href = a?.getAttribute("href");
  record({ y: scrollY, past: scrollY - viewTop(),
    link: a && { href, n: alike(href).indexOf(a), top: a.getBoundingClientRect().top } });
}

export function startPlaces() {
  history.scrollRestoration = "manual";
  try { places = new Map(JSON.parse(sessionStorage.getItem(KEY))); } catch { /* none, or blocked */ }
  const store = () => { try { sessionStorage.setItem(KEY, JSON.stringify([...places])); } catch { /* not kept */ } };
  addEventListener("scroll", () => note(), { passive: true });
  document.addEventListener("click", e => { const a = e.target.closest?.(".stage a[href^='#']"); if (a) note(a.closest(".msgs") ? null : a); }, true); // a chat keeps its own place
  addEventListener("pagehide", store);
  document.addEventListener("visibilitychange", () => { if (document.hidden) store(); });
}

/** Call when the page of a new address is drawn. True: its place is known, or
 * it is the same entry under another address; false: it is a new visit. */
export function arrive() {
  const id = history.state?.place;
  if (id !== undefined && id === at) return true;
  halt?.();
  const place = id === undefined ? asked : places.get(id);
  asked = null;
  at = id ?? `${Date.now()}-${Math.random()}`;
  if (id === undefined) history.replaceState({ ...history.state, place: at }, "");
  if (place) {
    places.set(at, place);
    returnTo(place);
  } else note(); // one that is never scrolled has a place too
  return !!place;
}

/** useState for what makes a page longer ("show all"): Back finds it as it was. */
export function useKept(name, first) {
  const [value, set] = useState(() => {
    const id = history.state?.place;
    return (id === undefined ? asked : places.get(id))?.kept?.[name] ?? first;
  });
  return [value, next => set(was => {
    const now = typeof next === "function" ? next(was) : next;
    if (settled()) record({ kept: { ...places.get(at)?.kept, [name]: now } });
    return now;
  })];
}

/** The app's own way back to a page: to its latest place. */
export const backLink = hash => e => {
  if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // a new tab
  e.preventDefault();
  goBackTo(hash);
};
export function goBackTo(hash) {
  asked = [...places.values()].filter(p => p.hash === hash).pop() ?? null;
  location.hash = hash;
}

// The page grows as its parts load, so this goes on for a moment, until it
// fits or the owner acts. With a link it holds that one for the whole time.
const HANDS = ["pointerdown", "keydown", "wheel", "touchstart"];
function returnTo({ y, past, link }) {
  const go = () => {
    const same = link ? alike(link.href) : [], a = same[link?.n] ?? same.at(-1);
    const top = a ? scrollY + a.getBoundingClientRect().top - link.top : past > 0 ? viewTop() + past : y;
    scrollTo({ top, behavior: "instant" });
    if (!link && Math.abs(scrollY - top) < 2) halt?.();
  };
  const size = new ResizeObserver(go), timer = setTimeout(() => halt?.(), 5000);
  halt = () => {
    halt = null;
    size.disconnect();
    clearTimeout(timer);
    for (const type of HANDS) removeEventListener(type, stop, true);
  };
  const stop = () => halt?.();
  for (const type of HANDS) addEventListener(type, stop, { capture: true, passive: true });
  size.observe(document.body);
}
