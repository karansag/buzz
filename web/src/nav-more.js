import { html } from "htm/preact";
import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";

// The number of a view, on its link while the numbers show.
export const Place = ({ n }) => n ? html`<span class="view-place" aria-hidden="true">${n}</span>` : null;

// The header's "More" button: views that do not fit in the bar. `items` are
// {href, label, on, n, keys}: `n` is the place in the header while the numbers
// show, `keys` the tooltip. The entries stay real links, so middle-click and "open
// in new tab" still work. When the open view is one of them, the button
// names it and is highlighted like an active link.
//
// It opens on a press and closes on a press outside it, on Escape (focus goes
// back to the button), on picking an entry, when focus tabs out of it, and
// when focus moves into a tab's frame (presses there never reach this
// page). An entry opened in a new tab leaves it open. The header mounts one
// per page and only while it has entries, so a page change or an empty list
// always closes it.
export function MoreMenu({ items }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const button = useRef(null);
  const id = useId();
  const active = items.find(i => i.on);
  const places = items.map(i => i.n).filter(Boolean);

  // Attached as soon as it opens, so a press right after still closes it.
  useLayoutEffect(() => {
    if (!open) return;
    const outside = e => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const key = e => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      setOpen(false);
      button.current?.focus();
    };
    // A press in a frame only shows here as this window losing focus to it.
    let later;
    const left = () => {
      clearTimeout(later);
      later = setTimeout(() => { if (document.activeElement?.tagName === "IFRAME") setOpen(false); });
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key);
    addEventListener("blur", left);
    return () => {
      clearTimeout(later);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key);
      removeEventListener("blur", left);
    };
  }, [open]);
  return html`<div class="nav-more" ref=${wrap}
    onFocusOut=${e => { if (e.relatedTarget && !wrap.current?.contains(e.relatedTarget)) setOpen(false); }}>
    <button type="button" ref=${button} class=${`nav-more-button ${active ? "on" : ""}`}
      aria-expanded=${open} aria-controls=${id}
      aria-label=${active ? `More views, showing ${active.label}` : "More views"}
      onClick=${() => setOpen(!open)}>
      ${active
        ? html`<span class="nav-more-word">more ·</span><span class="nav-more-current">${active.label}</span>`
        : "more"}<span class="nav-more-caret" aria-hidden="true">▾</span>
      ${places.length > 0 && html`<${Place} n=${[...new Set([places[0], places.at(-1)])].join("–")} />`}
    </button>
    <div class="nav-more-list" id=${id} hidden=${!open}>
      ${items.map(i => html`<a key=${i.href} href=${i.href} class=${i.on ? "on" : ""}
        aria-current=${i.on ? "page" : null} ...${i.keys}
        onClick=${e => { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) setOpen(false); }}>${i.label}<${Place} n=${i.n} /></a>`)}
    </div>
  </div>`;
}
