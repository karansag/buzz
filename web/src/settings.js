import { html } from "htm/preact";
import { useRef, useState } from "preact/hooks";

import { BeeSettings } from "./bees.js";
import { PushDevices } from "./push-devices.js";
import { Dialog } from "./dialogs.js";
import { LowBandwidthToggle, useLowBandwidth } from "./low-bandwidth.js";
import { THEMES, setTheme, useTheme } from "./theme.js";

function Notifications() {
  const [permission, setPermission] = useState(globalThis.Notification?.permission);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  if (globalThis.__TAURI__) return html`<span>The app shows them.</span>`;
  if (!globalThis.Notification) return html`<span>This browser cannot show them here.</span>`;
  if (permission === "granted") return html`<span>On, while Buzz is in the background.</span>`;
  if (permission === "denied") return html`<span>Blocked. Allow them in your browser's site settings.</span>`;
  return html`<span><button type="button" class="mini" disabled=${asking}
    title="Notify you when Buzz is in the background"
    onClick=${async () => {
      setAsking(true);
      try { setPermission(await Notification.requestPermission()); setError(""); }
      catch { setError("Could not enable notifications"); }
      finally { setAsking(false); }
    }}>enable notifications</button>${error && html` <span role="status">${error}</span>`}</span>`;
}

function SettingsDialog({ onClose, shell, changes }) {
  const dialog = useRef(null);
  const theme = useTheme();
  return html`<${Dialog} dialogRef=${dialog} className="settings" labelledBy="settings-title" closeOnBackdrop=${true} onClose=${onClose}>
    <h2 id="settings-title">Settings</h2>
    <fieldset class="settings-themes">
      <legend>Theme</legend>
      ${THEMES.map(t => html`<label key=${t.key} class=${theme === t.key ? "on" : ""}>
        <input type="radio" name="theme" value=${t.key} checked=${theme === t.key} autofocus=${theme === t.key}
          onChange=${() => setTheme(t.key)} />
        <span class="settings-sample" data-theme=${t.key} aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <span>${t.label}</span></label>`)}
    </fieldset>
    <${BeeSettings} />
    <div class="settings-row"><h3>Low data</h3><${LowBandwidthToggle} />
      <p>Checks for news every 10 s, loads images and the terminal when you tap them, and does not read aloud by itself.</p></div>
    <div class="settings-row"><h3>Notifications</h3><${Notifications} /></div>
    ${changes != null && html`<${PushDevices} changes=${changes} />`}
    ${shell && html`<div class="settings-row"><h3>Shell</h3><a class="mini" href="#/shell" onClick=${() => dialog.current.close()}>open the shell</a></div>`}
    <p class="settings-note">Theme, bees and low data are kept in this browser.</p>
    <div class="page-dialog-actions"><button type="button" class="act" onClick=${() => dialog.current.close()}>done</button></div>
  </${Dialog}>`;
}

// The header's one button for this browser's choices. It says so while low
// data is on.
export function Settings({ shell, changes }) {
  const [open, setOpen] = useState(false);
  const low = useLowBandwidth();
  return html`<button type="button" class=${`settings-button ${low ? "on" : ""}`} aria-haspopup="dialog"
      title="Theme, bees, low data, notifications" onClick=${() => setOpen(true)}>settings${changes > 0 && ` · phone changes (${changes})`}${low && html`<span> · low data</span>`}</button>
    ${open && html`<${SettingsDialog} changes=${changes} shell=${shell} onClose=${() => setOpen(false)} />`}`;
}
