import { html } from "htm/preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

import { hue } from "./shared.js";
import { Crown, queenRow } from "./queen.js";
import { searchWords } from "./highlight.js";

const GAP = 6;    // between the button and the list
const EDGE = 8;   // kept free at the window's edges
const ROOM = 300; // less than this under and over the button: the list covers it

/* The task history's agent filter: a button that names the agent, and the
   list it opens. `agents` is [[user_id, count]], busiest first; `counts` has
   every agent's count, offline ones too; `total` is the count without an
   agent filter; `pick(user_id)` sets the filter, and pick("") clears it.

   The list is a modal dialog, so it is never clipped, and focus stays in it
   and then goes back to the button. While it is open, no row moves or goes
   away and new agents come last, so a page update cannot put another agent
   under the pointer or the highlight. */
export function AgentFilter({ agents, counts, total, selected, heading, teams, agentLabel, pick }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // The highlighted row's agent ("" is "all agents"); null: the first row.
  const [active, setActive] = useState(null);
  const button = useRef(null), dialog = useRef(null), field = useRef(null), list = useRef(null);
  const kept = useRef([]); // the open list's agents, in order
  const pressedOutside = useRef(false);

  const words = searchWords(query);
  if (open) for (const [a] of agents) if (!kept.current.includes(a)) kept.current.push(a);
  const rows = !open ? [] : [
    ...(words.length ? [] : [["", total]]),
    ...kept.current.filter(a => words.every(w => agentLabel(a).toLowerCase().includes(w)))
      .map(a => [a, counts.get(a) || 0]),
  ];
  const at = Math.max(0, rows.findIndex(([a]) => a === active));
  const activeId = rows.length ? `h-agent-row-${at}` : undefined;

  const show = () => {
    kept.current = agents.map(([a]) => a);
    setQuery(""); setActive(selected); setOpen(true);
  };
  const close = () => dialog.current.close();
  const choose = (a) => { close(); if (a !== selected) pick(a); };

  useLayoutEffect(() => {
    if (!open) return;
    // Under the button, or over it when there is more room; on a window with
    // little room for either (a phone's keyboard is up), over everything.
    const fit = () => {
      const box = button.current.getBoundingClientRect();
      const view = window.visualViewport;
      const [top, left] = [view.offsetTop + EDGE, view.offsetLeft + EDGE];
      const [bottom, right] = [view.offsetTop + view.height - EDGE, view.offsetLeft + view.width - EDGE];
      // The button itself may be scrolled off the window.
      const below = Math.max(top, box.bottom + GAP), above = Math.min(bottom, box.top - GAP);
      const under = bottom - below, over = above - top;
      const style = dialog.current.style;
      const width = Math.min(340, right - left);
      style.width = `${width}px`;
      style.left = `${Math.max(left, Math.min(box.left, right - width))}px`;
      style.top = style.bottom = "auto";
      if (under >= ROOM || (under >= over && under >= bottom - top - 2 * GAP)) {
        style.top = `${below}px`; style.maxHeight = `${Math.min(under, 480)}px`;
      } else if (over >= ROOM) {
        style.bottom = `${document.documentElement.clientHeight - above}px`; style.maxHeight = `${Math.min(over, 480)}px`;
      } else { style.top = `${top}px`; style.maxHeight = `${bottom - top}px`; }
    };
    // Closing gives the focus back to what had it now. Not every browser
    // focuses a button on a click.
    button.current.focus();
    dialog.current.showModal();
    fit();
    // On a touch screen the keyboard would cover half the list: it comes up
    // when the search field is touched.
    (matchMedia("(pointer: coarse)").matches ? list : field).current.focus();
    const view = window.visualViewport;
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    document.addEventListener("scroll", fit, true);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
      document.removeEventListener("scroll", fit, true);
    };
  }, [open]);
  // Only the viewer's own moves scroll the list, never a page update.
  useLayoutEffect(() => {
    if (open) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [open, active, query]);

  const onKey = (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (step && rows.length) { e.preventDefault(); setActive(rows[(at + step + rows.length) % rows.length][0]); }
    else if (e.key === "Enter" && rows.length) { e.preventDefault(); choose(rows[at][0]); }
  };
  const name = selected ? agentLabel(selected) : "all";
  return html`<div class="h-agentfilter">
    <button type="button" ref=${button} class=${`h-chip h-agentbutton ${selected ? "on" : ""}`}
      aria-haspopup="dialog" aria-expanded=${open} title=${selected ? `Only ${name}'s tasks` : "Show only one agent's tasks"}
      onClick=${show}><span class="h-agentbutton-name">agent: ${name}</span><span aria-hidden="true">▾</span></button>
    ${selected && html`<button type="button" class="h-chip h-agentclear" aria-label=${`Clear the agent filter (${name})`} title="Show all agents"
      onClick=${() => { pick(""); button.current.focus(); }}>×</button>`}
    <dialog ref=${dialog} class="h-agentlist" aria-label="Filter by agent" onKeyDown=${onKey}
      onClose=${() => setOpen(false)}
      onPointerDown=${e => { pressedOutside.current = e.target === dialog.current; }}
      onClick=${e => { if (pressedOutside.current && e.target === dialog.current) close(); }}>
      <div class="h-agentlist-body">
        <input ref=${field} type="search" placeholder="find an agent…" aria-label="Find an agent" autocomplete="off" spellcheck=${false}
          role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="h-agent-rows" aria-activedescendant=${activeId}
          value=${query} onInput=${e => { setQuery(e.target.value); setActive(null); }} />
        <div class="h-label" id="h-agent-heading">${heading}</div>
        <div ref=${list} id="h-agent-rows" class="h-agentrows" role="listbox" tabindex="-1"
          aria-labelledby="h-agent-heading" aria-activedescendant=${activeId}>
          ${rows.map(([a, n], i) => html`<div key=${a || "all agents"} id=${`h-agent-row-${i}`} role="option"
            class=${`h-agentrow ${i === at ? "active" : ""} ${a === selected ? "on" : ""} ${queenRow(teams, a)}`} aria-selected=${a === selected}
            style=${a ? `--hue: hsl(${hue(a)} 42% 58%)` : ""} onClick=${() => choose(a)}>
            <span class="h-agentrow-name">${a ? agentLabel(a) : "all agents"}</span>${a && html`<${Crown} teams=${teams} user=${a} />`}
            <span class="n">${n}<span class="sr-only"> tasks</span></span></div>`)}
        </div>
        ${rows.length === 0 && html`<p class="h-noagent" role="status">No agent matches.</p>`}
      </div>
    </dialog>
  </div>`;
}
