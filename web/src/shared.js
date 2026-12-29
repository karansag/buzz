import { harnessStyle } from "./bees.js";
import { html } from "htm/preact";
import { machineColor, machineName } from "./machines.js";
import { agentHash } from "./agent-route.js";

export { Bee, HarnessFilter, harnessStyle, HARNESSES, harnessChoices } from "./bees.js";

export const POLL_MS = 2000;
export const PEEK_MS = 2000;
export const isServiceSender = handle => handle.startsWith("svc:");
// Shortcuts use Cmd on Apple devices and Ctrl elsewhere.
export const IS_MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || "");
export const platformModifier = (e) => (IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

export function stopAgentPrompt(agent) {
  return `Stop ${agent.user_id} on ${machineName(agent.node)}? This kills its tmux pane and ends its session. Messages and tasks are kept. "resume agent" on its page brings it back.`;
}

export function goBackPrompt({ user_id, flavor, switched_from, since_switch: count }) {
  return `Go back to ${switched_from} for ${user_id}? Its session from before the switch does not have what ${flavor} received and did since: ${count} message${count === 1 ? "" : "s"}. They stay in the history here.`;
}

// Does the harness filter show this agent? null means "all".
export const agentShown = (r, harness) => harness === null || harnessStyle(r.flavor).key === harness;

// Activity state -> dot class, display word, and color. One color per
// state, matching the --state-* CSS custom properties.
export const STATE = {
  working:         { cls: "working",   word: "working",         color: "var(--state-working)" },
  needs_attention: { cls: "attention", word: "needs attention", color: "var(--state-attention)" },
  idle:            { cls: "idle",      word: "idle",            color: "var(--state-idle)" },
  unknown:         { cls: "unknown",   word: "not known",       color: "var(--state-unknown)" },
  stopped:         { cls: "stopped",   word: "stopped",         color: "var(--state-stopped)" },
};
// Prefer the monitor's classification; fall back to raw liveness before it
// has data (a dead pane still reads "stopped", a live one "unknown").
export function agentStatus(r) {
  if (!r.pane_alive) return "stopped";
  const s = r.activity && r.activity.status;
  if (s && s !== "unknown") return s;
  return "unknown";
}
export const ANIMAL_EMOJI = {
  otter: "\u{1F9A6}", badger: "\u{1F9A1}", panda: "\u{1F43C}", raccoon: "\u{1F99D}",
  hedgehog: "\u{1F994}", viper: "\u{1F40D}", gecko: "\u{1F98E}", newt: "\u{1F98E}",
  salamander: "\u{1F98E}", capybara: "\u{1F9AB}", manatee: "\u{1F9AD}", lemur: "\u{1F412}",
  kestrel: "\u{1F985}", magpie: "\u{1F426}\u{200D}⬛", ibis: "\u{1F9A9}", heron: "\u{1FABF}",
  puffin: "\u{1F427}", narwhal: "\u{1F433}", axolotl: "\u{1F41F}", quokka: "\u{1F428}",
  wombat: "\u{1F428}", dormouse: "\u{1F401}", shrew: "\u{1F401}", fennec: "\u{1F98A}",
  mongoose: "\u{1F9A6}", stoat: "\u{1F9A6}", marten: "\u{1F9A6}", ferret: "\u{1F9A6}",
  ocelot: "\u{1F406}", pangolin: "\u{1F98E}", tapir: "\u{1F417}", civet: "\u{1F431}",
};

export function hue(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}
export function rel(ts, now) {
  const d = Math.max(0, now - ts);
  if (d < 50) return "just now";
  if (d < 3600) return `${Math.round(d / 60)}m ago`;
  if (d < 86400) return `${Math.round(d / 3600)}h ago`;
  return `${Math.round(d / 86400)}d ago`;
}
// Making a formatter takes most of a millisecond, using one almost nothing, so
// each is kept. toLocaleString makes a new one at every call.
const formats = new Map();
export function formatDate(ts, options, locale = undefined) {
  if (!Number.isFinite(ts)) return ""; // format() throws
  // A formatter keeps the time zone it was made in; the device may move.
  const key = `${locale} ${new Date().getTimezoneOffset()} ${JSON.stringify(options)}`;
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat(locale, options));
  return formats.get(key).format(ts * 1000);
}
// A short timestamp: the time alone for today, the day and time for earlier
// this year, and the year as well before that. `full` is for a tooltip.
export function stamp(ts, now = Date.now() / 1000, locale = undefined) {
  const at = new Date(ts * 1000), today = new Date(now * 1000);
  const time = { hour: "2-digit", minute: "2-digit" }, day = { month: "short", day: "numeric" };
  const full = formatDate(ts, { year: "numeric", ...day, ...time }, locale);
  const short = at.toDateString() === today.toDateString() ? formatDate(ts, time, locale)
    : at.getFullYear() === today.getFullYear() ? formatDate(ts, { ...day, ...time }, locale) : full;
  return { short, full };
}
// Where a status line came from: the agent said it, or its harness put it in
// the tmux pane title.
// Status lines from two sources (the poll's newest few, and a fetch of all
// that are kept), once each, newest first.
export function mergeLines(...lists) {
  const seen = new Set();
  return lists.flat().filter(s => {
    const key = `${s.ts} ${s.source} ${s.text}`;
    return !seen.has(key) && seen.add(key);
  }).sort((a, b) => b.ts - a.ts);
}
export const SUMMARY_SOURCE = { owner: "noted by you", agent: "said by the agent", title: "from its pane title" };

// "1 msg", "3 msgs"; pass `many` for an irregular plural.
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function pairKey(a, b) { return [a, b].sort().join(" "); }
export const disp = (u) => u === "owner" ? html`<span class="owner-name">owner</span>` : u;
export const focusHash = (u) => agentHash(u);

export function Avatar({ name, size }) {
  const base = name.replace(/-\d+$/, "");
  const emoji = ANIMAL_EMOJI[base];
  return html`<div class=${`hex ${size || ""}`} style=${`--hue: hsl(${hue(name)} 42% 58%)`}>
    ${emoji || html`<span class="mono2">${base.slice(0, 2)}</span>`}
  </div>`;
}

export function MachineBadge({ node }) {
  return html`<span class="machine-badge" style=${`--machine:${machineColor(node)}`} title=${`Machine: ${machineName(node)}`}><span class="machine-mark" aria-hidden="true"></span>${machineName(node)}</span>`;
}

// The same error as a mark beside a name, where the bee is too small to show one.
export function ErrorMark({ error }) {
  return error ? html`<span class="agent-error-mark" title=${error} aria-label=${`error: ${error}`}>!</span>` : null;
}

export function retiredLabel(agent) {
  const date = new Date(agent.retired_at * 1000).toLocaleDateString("en-US", {
    month: "short", day: "numeric", timeZone: "UTC",
  });
  return `${agent.original_id} (retired ${date})`;
}

// crypto.randomUUID needs a secure context; the dashboard is often opened
// over plain http on a LAN or tailnet address, where getRandomValues works.
// The context a walkie-talkie message carries. The agent reads all of it in
// its pane; a thread shows only the part before the colon.
export const VOICE_CONTEXT = "walkie-talkie: the owner is listening, so start with 1-3 short spoken sentences and put details after them";
export const contextLabel = context => (context === VOICE_CONTEXT ? context.split(":")[0] : context);

export function newClientId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
}
