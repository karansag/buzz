// The page's colour theme. The colours are in styles.css, one block per theme;
// this keeps the viewer's choice (per browser) and sets it on <html>.
import { useEffect, useState } from "preact/hooks";
import { readStored } from "./storage.js";

export const THEME_KEY = "agent-swarm:theme";
// `bar` is the theme's --bg, for the browser's own bar. portal.html has the
// same list, to set both before the first paint.
export const THEMES = [
  { key: "honey", label: "Honey", bar: "#16120c" },
  { key: "blue", label: "Blue", bar: "#0d1520" },
  { key: "graphite", label: "Graphite", bar: "#141415" },
  { key: "green", label: "Green", bar: "#0e1711" },
  { key: "red", label: "Red", bar: "#1a0f10" },
  { key: "solarized-dark", label: "Solarized dark", bar: "#002b36" },
  { key: "solarized-light", label: "Solarized light", bar: "#fdf6e3" },
];

export const themeFrom = stored => THEMES.find(t => t.key === stored) || THEMES[0];

const events = new EventTarget();
// The choice for this tab when storage would not keep it (full or blocked).
let unsaved = null;
const current = () => themeFrom(unsaved ?? readStored(THEME_KEY));

function apply() {
  const { key, bar } = current();
  document.documentElement.dataset.theme = key;
  document.querySelector('meta[name="theme-color"]').content = bar;
  events.dispatchEvent(new Event("change"));
}

export function startTheme() {
  apply();
  // Another tab's choice; it replaces one this tab could not save.
  addEventListener("storage", e => { if (e.key === THEME_KEY || e.key === null) { unsaved = null; apply(); } });
}

export function setTheme(key) {
  try {
    localStorage.setItem(THEME_KEY, key);
    unsaved = null;
  } catch {
    unsaved = key; // still colours this tab
  }
  apply();
}

function onTheme(listener) {
  events.addEventListener("change", listener);
  return () => events.removeEventListener("change", listener);
}

export function useTheme() {
  const [key, setKey] = useState(() => current().key);
  useEffect(() => onTheme(() => setKey(current().key)), []);
  return key;
}
