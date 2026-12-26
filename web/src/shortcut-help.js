// The header's keyboard button and the window with all shortcuts. Cmd+/
// (Ctrl+/ elsewhere) opens it too, and so does "?" outside a field and a
// terminal; neither does while a dialog is open.
import { html } from "htm/preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { Dialog } from "./dialogs.js";
import { platformModifier } from "./shared.js";
import { SHORTCUTS, ariaKeys, keyText, shortcut } from "./shortcuts.js";

const TYPING = "input, select, textarea, [contenteditable], .scope";

function ShortcutsDialog({ onClose }) {
  const dialog = useRef(null);
  return html`<${Dialog} dialogRef=${dialog} className="shortcuts" labelledBy="shortcuts-title" closeOnBackdrop=${true} onClose=${onClose}>
    <div class="shortcuts-head"><h2 id="shortcuts-title">Keyboard shortcuts</h2>
      <button type="button" class="mini" autofocus onClick=${() => dialog.current.close()}>close</button></div>
    <div class="shortcuts-groups">
      ${SHORTCUTS.map(group => html`<section key=${group.title}>
        <h3>${group.title}</h3>
        <dl>${group.rows.map(row => html`<div key=${row.id}>
          <dt>${row.text}${row.note && html` <small>${row.note}</small>`}</dt>
          <dd>${row.keys.map((key, i) => html`${i > 0 && row.range && "–"}<kbd key=${key}>${keyText(key)}</kbd>`)}</dd>
        </div>`)}</dl>
      </section>`)}
    </div>
  </${Dialog}>`;
}

export function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const onKey = e => {
      // By character: on some keyboards the key in the US place of "/" is "-", which zooms.
      const anywhere = e.key === "/" && platformModifier(e);
      const outside = e.key === "?" && !e.ctrlKey && !e.metaKey && !document.activeElement?.closest(TYPING);
      if (!(anywhere || outside) || e.altKey || e.isComposing || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      if (!e.repeat) setOpen(true);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  return html`<button type="button" class="shortcuts-button" aria-haspopup="dialog" aria-label="Keyboard shortcuts"
      aria-keyshortcuts=${ariaKeys("help")} title=${`Keyboard shortcuts (${shortcut("help")})`} onClick=${() => setOpen(true)}>
      <svg viewBox="0 0 24 16" width="21" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
        <rect x="1" y="1" width="22" height="14" rx="2.5" /><path d="M5 5h.01M8.5 5h.01M12 5h.01M15.5 5h.01M19 5h.01M5 8h.01M8.5 8h.01M12 8h.01M15.5 8h.01M19 8h.01M8 11.5h8" /></svg></button>
    ${open && html`<${ShortcutsDialog} onClose=${() => setOpen(false)} />`}`;
}
