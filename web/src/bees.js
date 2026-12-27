// One choice per browser. The roster, combs and settings all see the same
// local node. A remote node's mark is stable even when another goes away.
import { createContext } from "preact";
import { useContext, useEffect, useMemo, useState } from "preact/hooks";
import { html } from "htm/preact";
import { classic, LOUD } from "./bee-classic.js";
import { badge, textile } from "./bee-pins.js";
import { figures } from "./bee-figures.js";
import { machineColor, machineName, machineVariant } from "./machines.js";
import { readStored, writeStored } from "./storage.js";

export const BEES = [
  [1, "Wings show the machine", "Body colour and pattern show the harness. Wing colour shows the machine."],
  [2, "Only the odd one out", "The sign shows the harness. Only remote bees have coloured wings."],
  [4, "The sign can fly", "The sign shows the harness. A coloured dot marks a remote machine."],
  [8, "New colours, open wings", "Brighter colours and patterns show the harness. Remote bees have coloured heads."],
  [11, "Jerseys", "The jersey shows the harness. The wing shape shows the machine."],
  [12, "Enamel pins", "The pin shows the harness. The wings show the machine."],
  [15, "Five insects", "Each harness has its own insect. A tail tag marks a remote machine."],
  [16, "Pixel bees", "Each harness has its own sprite. Remote bees have a bar or blocks below."],
  [17, "Hats", "The hat shows the harness. Remote bees have a stripe or spots."],
  [18, "Fluffy", "The fur shows the harness. Remote bees wear glasses or a patch."],
  [20, "Flying machines", "Each harness has its own aircraft. A flag marks a remote machine."],
];

const KEY = "agent-swarm:bee";
function saved() {
  const value = readStored(KEY);
  return BEES.find(([n]) => String(n) === value)?.[0] ?? 1;
}
const Choice = createContext({ design: 1, machines: [] });
export const useBees = () => useContext(Choice);

export function BeeProvider({ nodes, children }) {
  const [design, select] = useState(saved);
  useEffect(() => {
    const sync = e => { if (e.key === KEY || e.key === null) select(saved()); };
    addEventListener("storage", sync);
    return () => removeEventListener("storage", sync);
  }, []);
  const local = nodes?.find(n => n.local)?.name;
  const machines = (nodes || []).map(n => n.name).filter(Boolean).sort();
  const value = useMemo(() => ({
    design, local, machines,
    choose(n) { writeStored(KEY, String(n)); select(n); },
  }), [design, local, JSON.stringify(machines)]);
  return html`<${Choice.Provider} value=${value}>${children}</${Choice.Provider}>`;
}

// Harness glyphs identify the runtime; machine colors live in machines.js.
export const HARNESSES = Object.freeze({
  claude:  { key: "claude",  label: "Claude",  color: "#d8905f", mark: "✳" },
  codex:   { key: "codex",   label: "Codex",   color: "#56b4e9", mark: "◇" },
  pi:      { key: "pi",      label: "Pi",      color: "#3cb44b", mark: "π" },
  agy:     { key: "agy",     label: "Antigravity", color: "#a78bfa", mark: "▲" },
  hermes:  { key: "hermes",  label: "Hermes",  color: "#e5c14f", mark: "☿" },
  generic: { key: "generic", label: "Generic", color: "#9aa1a8", mark: "▪" },
});

export function harnessStyle(flavor) {
  const key = String(flavor || "generic").toLowerCase();
  return Object.hasOwn(HARNESSES, key) ? HARNESSES[key] : HARNESSES.generic;
}

// The harnesses a filter or legend offers: every spawnable one, plus
// generic only while a generic agent is live.
export function harnessChoices(recipients = []) {
  const generic = recipients.some(r => r.pane_alive && harnessStyle(r.flavor).key === "generic");
  return Object.values(HARNESSES).filter(h => h.key !== "generic" || generic);
}

const keys = Object.keys(HARNESSES);
const ink = (h, design) => (design === 8 && LOUD[h.key]) || h.color;

// Only local drawing constants, palette colours and booleans enter the SVG
// markup. Keep all names, labels and error text in escaped Preact nodes.
export function drawing(design, flavor, node, local, working, error) {
  const h = harnessStyle(flavor);
  const main = node === local;
  const machine = main ? 0 : machineVariant(node);
  const color = ink(h, design);
  if (design <= 8 || h.key === "generic") {
    return classic(design, { ...h, color }, machineColor(node), main, working);
  }
  if (design === 11 || design === 12) {
    return (design === 11 ? textile : badge)(keys.indexOf(h.key), color, machine);
  }
  return figures[design]({ harness: h.key, color, machine, working, error: !!error });
}

export function Bee({ node, flavor, size = "", working = false, error = null, sample }) {
  const { design, local } = useBees();
  const n = sample ?? design;
  return useMemo(() => beeIcon(n, node, local, flavor, working, error, size),
    [n, node, local, flavor, working, error, size]);
}

function beeIcon(n, node, local, flavor, working, error, size) {
  const h = harnessStyle(flavor);
  const large = (n === 11 || n === 12) && h.key !== "generic";
  const cy = large ? 24 : n <= 8 || h.key === "generic" ? 23 : 21;
  const cx = large ? 32 : 28;
  const name = h.key === "generic" && flavor ? flavor : h.label;
  const label = `${machineName(node)} machine, ${name} harness${working ? ", working" : ""}${error ? `, error: ${error}` : ""}`;
  const art = { __html: drawing(n, flavor, node, local, working, error) };
  return html`<svg class=${`agent-bee ${size}`} data-bee=${n} style=${`--machine:${machineColor(node)}`}
    viewBox=${`0 ${cy - 24} ${cx * 2} 48`} role="img" aria-label=${label}>
    <title>${label}</title>
    ${working && n !== 8 && html`<g class="bee-working-halo">
      <circle cx=${cx} cy=${cy} r=${cx - 2} fill="rgba(155,232,121,.14)" stroke="#9be879" stroke-width=${large ? 4 : 2.5} />
    </g>`}
    <g stroke-linejoin="round" stroke-linecap="round" dangerouslySetInnerHTML=${art} />
    ${error && html`<g class="bee-error" transform=${`translate(${cx * 2 - 9} ${cy - 13})`}>
      <title>${error}</title>
      <circle r="9" fill="#e5484d" stroke="#16120c" stroke-width="2" />
      <path d="M0 -5v6M0 5v.01" stroke="white" stroke-width="3.2" stroke-linecap="round"/>
    </g>`}
  </svg>`;
}

export function HarnessFilter({ recipients, harness, setHarness }) {
  const { design, local } = useBees();
  return html`<span class="harness-filter" role="group" aria-label="Filter agents by harness">
    ${harnessChoices(recipients).map(h => html`<button key=${h.key} type="button" class="harness-swatch"
      style=${`--harness:${ink(h, design)}`} aria-pressed=${harness === h.key} aria-label=${`Only ${h.label} agents`}
      title=${harness === h.key ? `Showing only ${h.label} agents. Click to show all.` : `Show only ${h.label} agents`}
      onClick=${() => setHarness(harness === h.key ? null : h.key)}>
      <${Bee} node=${local} flavor=${h.key} />
    </button>`)}
  </span>`;
}

export function BeeKey({ recipients }) {
  const { design, machines, local } = useBees();
  return html`<div class="bee-key">
    <p>${BEES.find(([n]) => n === design)[2]}</p>
    <div>${harnessChoices(recipients).map(h => html`<span key=${h.key}>
      <${Bee} node=${local} flavor=${h.key} /> ${h.label}</span>`)}</div>
    <div>${machines.map(name => html`<span key=${name}>
      <${Bee} node=${name} flavor="claude" /> ${name}</span>`)}</div>
  </div>`;
}

export function BeeSettings() {
  const { design, local, machines, choose } = useBees();
  const remote = machines.find(name => name !== local);
  const home = local ?? machines[0];
  return html`<fieldset class="settings-themes settings-bees">
    <legend>Bees</legend>
    ${BEES.map(([n, name]) => html`<label key=${n} class=${design === n ? "on" : ""}>
      <input type="radio" name="bee" value=${n} checked=${design === n} onChange=${() => choose(n)} />
      <span class="bee-sample" aria-hidden="true">
        <${Bee} sample=${n} node=${home} flavor="claude" />
        <${Bee} sample=${n} node=${home} flavor="codex" working />
        <${Bee} sample=${n} node=${remote ?? home} flavor="agy" />
      </span>
      <span>${n} · ${name}</span>
    </label>`)}
    <${BeeKey} />
  </fieldset>`;
}
