// Low-bandwidth mode: slower polls, images on tap, a terminal snapshot on
// tap, and no automatic reading aloud. The owner's choice is kept per
// browser; until there is one, it follows the browser's Save-Data setting.
import { html } from "htm/preact";
import { useEffect, useState } from "preact/hooks";
import { readStored } from "./storage.js";
import { POLL_MS } from "./shared.js";

export const LOW_BANDWIDTH_KEY = "agent-swarm:low-bandwidth";
// How often the dashboard and an open thread poll in low-bandwidth mode.
export const LOW_POLL_MS = 10000;

const events = new EventTarget();
// The choice for this tab when storage would not keep it (full or blocked).
let unsaved = null;

// "1" / "0" is the owner's choice; anything else means none yet.
export function lowBandwidthFrom(stored, saveData) {
  if (stored === "1") return true;
  if (stored === "0") return false;
  return saveData === true;
}

export const isLowBandwidth = () => unsaved ?? lowBandwidthFrom(readStored(LOW_BANDWIDTH_KEY), globalThis.navigator?.connection?.saveData);

export function setLowBandwidth(on) {
  try {
    localStorage.setItem(LOW_BANDWIDTH_KEY, on ? "1" : "0");
    unsaved = null;
  } catch {
    unsaved = on; // still switches this tab
  }
  events.dispatchEvent(new Event("change"));
}

export const pollMs = low => (low ? LOW_POLL_MS : POLL_MS);

// The mode, kept current across this tab, other tabs, and a Save-Data change.
export function useLowBandwidth() {
  const [low, setLow] = useState(isLowBandwidth);
  useEffect(() => {
    const update = () => setLow(isLowBandwidth());
    // Another tab's saved choice replaces one this tab could not save.
    const stored = e => { if (e.key === LOW_BANDWIDTH_KEY || e.key === null) { unsaved = null; update(); } };
    const connection = globalThis.navigator?.connection;
    events.addEventListener("change", update);
    addEventListener("storage", stored);
    connection?.addEventListener?.("change", update);
    update();
    return () => {
      events.removeEventListener("change", update);
      removeEventListener("storage", stored);
      connection?.removeEventListener?.("change", update);
    };
  }, []);
  return low;
}

export function LowBandwidthToggle() {
  const low = useLowBandwidth();
  return html`<label class="low-bandwidth"><input type="checkbox" checked=${low}
    onChange=${e => setLowBandwidth(e.target.checked)} /> Use less data</label>`;
}
