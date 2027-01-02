import { html } from "htm/preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "./api.js";
import { confirmDialog } from "./dialogs.js";

const label = d => d.name + " · " + (d.app === "light" ? "Buzz" : "Buzz Full");
const when = time => new Date(time * 1000).toLocaleString();

export function PushDevices({ changes }) {
  const [list, setList] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    api("/push/devices").then(r => {
      if (!current) return;
      if (r.ok) setList(r.body);
      else setNotice("Could not load devices.");
    });
    return () => { current = false; };
  }, [changes, revision]);

  async function act(path, success, method = "POST") {
    setBusy(true);
    const r = await api("/push/" + path, { method });
    setNotice(r.ok ? success : r.error || "No reply from the hub.");
    setRevision(n => n + 1);
    setBusy(false);
  }

  return html`<div class="settings-row">
    <h3>Phone alerts</h3>
    ${list?.changes.map(c => html`<p key=${c.id}>${label(c)} · ${c.event} · ${when(c.at)}</p>`)}
    ${!!list?.changes.length && html`<button class="mini" disabled=${busy}
      onClick=${() => act("changes/" + list.changes.at(-1).id + "/seen", "Changes seen.")}>mark changes seen</button>`}
    ${list && !list.devices.length && html`<p>Turn on alerts in Buzz on your iPhone or iPad.</p>`}
    ${list?.devices.map(d => html`<p key=${d.id}>
      <strong>${label(d)}</strong> · ${d.on ? "on" : "off"} · ${d.environment}<br />
      ${d.last_alert ? "Last alert " + when(d.last_alert.at) + " · " + d.last_alert.result : "No alerts yet"}<br />
      ${d.on && list.ready && html`<button class="mini" disabled=${busy}
        onClick=${() => act("devices/" + d.id + "/test", "Apple accepted the test.")}>send a test</button>`}
      <button class="mini" disabled=${busy} onClick=${async () => {
        if (await confirmDialog("Remove " + label(d) + " from phone alerts?", { confirmLabel: "remove" }))
          await act("devices/" + d.id, "Device removed.", "DELETE");
      }}>remove</button>
    </p>`)}
    ${notice && html`<p role="status">${notice}</p>`}
  </div>`;
}
