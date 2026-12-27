// The page's colour theme. The colours are in styles.css, one block per theme;
// this keeps the viewer's choice (per browser), sets it on <html>, and gives
// the hive's canvas the colours it cannot read from CSS by itself.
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

// Colours for the canvas, as #rrggbb, and the lightness of a team's. Always the current theme's.
export const COLORS = {};
const CANVAS = { accent: "accent", accentDim: "accent-dim", ok: "ok", okDim: "ok-dim", alert: "alert", attention: "state-attention",
  text: "text", textDim: "text-dim", panel: "panel", line: "line", wing: "bee-wing",
  error: "error", teamLight: "team-light" };
let tint = 0;

const channels = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
export const fade = (color, alpha) => `rgb(${channels(color).join(" ")} / ${alpha})`;
// An agent's own colour as text: nearer to the text colour on a light page (--tint).
export function asText(color) {
  const text = channels(COLORS.text);
  return `rgb(${channels(color).map((c, i) => Math.round(c + (text[i] - c) * tint)).join(" ")})`;
}

function apply() {
  const { key, bar } = current();
  document.documentElement.dataset.theme = key;
  document.querySelector('meta[name="theme-color"]').content = bar;
  const css = getComputedStyle(document.documentElement);
  for (const [name, variable] of Object.entries(CANVAS)) COLORS[name] = css.getPropertyValue(`--${variable}`).trim();
  tint = parseFloat(css.getPropertyValue("--tint")) / 100;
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

export function onTheme(listener) {
  events.addEventListener("change", listener);
  return () => events.removeEventListener("change", listener);
}

export function useTheme() {
  const [key, setKey] = useState(() => current().key);
  useEffect(() => onTheme(() => setKey(current().key)), []);
  return key;
}
