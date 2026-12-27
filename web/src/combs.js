// The small hive on the overview: one comb per team, one cell per agent that
// runs. A bee keeps its cell while its work changes: large when it works,
// small when it is idle. A link in each cell, so touch and keyboard work.
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { agentHash } from "./agent-route.js";
import { agentPreview } from "./agent-preview.js";
import { boardHash } from "./board.js";
import { machineName } from "./machines.js";
import { Crown, isQueen } from "./queen.js";
import { Bee, STATE, agentShown, agentStatus, harnessChoices, harnessStyle, hue, rel } from "./shared.js";

const CELL = 44, LARGE_CELL = 60; // px: the least and the most of one cell's width

// Rows of cells, every second one a cell shorter and moved by half a cell.
export function cells(count, width) {
  const columns = Math.min(6, Math.max(2, Math.floor(width / CELL)));
  const w = Math.min(LARGE_CELL, width / columns), h = w * 1.15, places = [];
  for (let row = 0; places.length < count; row++)
    for (let x = 0; x < columns - row % 2 && places.length < count; x++)
      places.push({ left: (x + row % 2 / 2) * w, top: row * w * .87, width: w, height: h });
  return { places, height: count ? places[count - 1].top + h : 0 };
}

function Tip({ r, state, mark, at, pinned, onCreateTask }) {
  const box = useRef(null), st = STATE[agentStatus(r)] || STATE.unknown;
  const team = (state.teams || []).find(t => t.id === r.team_id);
  // Under its cell, or over it near the end of the window; never past a side.
  useLayoutEffect(() => {
    const el = box.current, room = el.offsetParent.getBoundingClientRect(), cell = at.getBoundingClientRect();
    const below = cell.bottom + 6 + el.offsetHeight <= innerHeight || cell.top - 6 - el.offsetHeight < 0;
    el.style.left = `${Math.max(0, Math.min(room.width - el.offsetWidth, cell.left + cell.width / 2 - el.offsetWidth / 2 - room.left))}px`;
    el.style.top = `${(below ? cell.bottom + 6 : cell.top - 6 - el.offsetHeight) - room.top}px`;
  });
  const does = r.activity?.error || (st.cls === "attention" && r.activity?.detail) || agentPreview(r);
  return html`<div ref=${box} class=${`comb-tip ${pinned ? "pinned" : ""}`} role=${pinned ? "group" : "tooltip"} id="comb-tip" aria-label=${pinned ? r.user_id : null}>
    <p><b>${r.user_id}</b><${Crown} teams=${state.teams} user=${r.user_id} word /> <span class="dim">${team?.name || "no team"} · ${harnessStyle(r.flavor).label} · ${machineName(r.node)}</span></p>
    <p><span class=${`status ${st.cls}`}></span> ${mark ? html`<b class=${mark.cls}>${mark.word}</b> · ` : ""}${st.word}${r.activity?.since ? html` <span class="dim">· since ${rel(r.activity.since, state.now)}</span>` : ""}</p>
    ${does && html`<p class="comb-does">${does}</p>`}
    ${pinned && html`<p class="comb-actions"><a class="act" href=${agentHash(r.user_id)}>open chat</a>
      <button type="button" class="mini" onClick=${() => onCreateTask({ user: r.user_id })}>+ task</button></p>`}
  </div>`;
}

const MARKS = { question: { sign: "?", word: "asks you", cls: "asks" }, screen: { sign: "!", word: "its screen asks", cls: "trouble" },
  stuck: { sign: "!", word: "stuck", cls: "trouble" }, error: { sign: "!", word: "error", cls: "trouble" } };

/** `cards`: what waits for the owner (waiting.js), marked on the bees. */
export function Combs({ state, cards, harness = null, onCreateTask }) {
  const grid = useRef(null), root = useRef(null), touch = useRef(false);
  const [width, setWidth] = useState(0);
  const [tip, setTip] = useState(null); // { user, at: its cell, pinned }
  useLayoutEffect(() => {
    // One comb's width: they are all as wide.
    const measure = () => { const el = grid.current?.querySelector(".comb-cells"); if (el) setWidth(el.clientWidth); };
    const watch = new ResizeObserver(measure);
    watch.observe(grid.current);
    measure();
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!tip?.pinned) return;
    const away = e => { if (!root.current?.contains(e.target) || !e.target.closest(".comb-tip, .comb-cell")) setTip(null); };
    const key = e => { if (e.key === "Escape") { e.preventDefault(); setTip(null); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [tip?.pinned]);
  const marks = new Map();
  for (const card of [...cards].reverse()) marks.set(card.user, MARKS[card.kind]); // the most urgent one stays
  const live = state.recipients.filter(r => r.pane_alive), teams = state.teams || [];
  const combs = [...teams, null].map(team => ({ team, members: live
    .filter(r => (team ? r.team_id === team.id : !teams.some(t => t.id === r.team_id)))
    .sort((a, b) => (b.user_id === team?.queen) - (a.user_id === team?.queen) || a.user_id.localeCompare(b.user_id)) }))
    .filter(c => c.members.length);
  const works = r => agentStatus(r) === "working";
  const unclear = live.filter(r => agentStatus(r) === "unknown").length; // all of them just after a hub restart
  const shown = tip && live.find(r => r.user_id === tip.user);
  return html`<section class="combs-box" aria-label="Agents by team" ref=${root}>
    <h2>agents <span class="count">· ${unclear && unclear === live.length ? `${unclear}, not known yet if they work`
      : `${live.filter(works).length} of ${live.length} work${unclear ? `, ${unclear} not known yet` : ""}`}</span></h2>
    <div class="combs" ref=${grid}>
      ${combs.map(({ team, members }) => {
        const { places, height } = cells(members.length, width || 174), busy = members.filter(works).length;
        return html`<section class="comb" key=${team?.id ?? "none"} style=${`--hue:${hue(team?.name || "")}`}>
          <h3>${team ? html`<a href=${boardHash(team.id)} title=${`Open ${team.name}'s board`}>${team.name}</a>` : html`<span>no team</span>`}
            <span class="dim">${members.length}</span>${busy > 0 && html`<span class="comb-busy" title=${`${busy} work`}>● ${busy}</span>`}</h3>
          <div class="comb-cells" style=${`height:${height}px`}>${members.map((r, i) => {
            const mark = marks.get(r.user_id), on = works(r), place = places[i];
            const st = STATE[agentStatus(r)] || STATE.unknown;
            // A short name fits in the cell.
            const named = (on || mark) && r.user_id.length * 6 <= place.width * .8;
            return html`<a key=${r.user_id} href=${agentHash(r.user_id)}
              class=${`comb-cell ${on ? "works" : ""} ${mark?.cls || ""} ${named ? "named" : ""} ${agentShown(r, harness) ? "" : "faded"}`}
              style=${`left:${place.left}px;top:${place.top}px;width:${place.width}px;height:${place.height}px`}
              aria-label=${[r.user_id, isQueen(team, r.user_id) && "queen", mark?.word, st.word, machineName(r.node), harnessStyle(r.flavor).label].filter(Boolean).join(", ")}
              aria-describedby=${tip?.user === r.user_id ? "comb-tip" : null}
              onPointerDown=${e => { touch.current = e.pointerType === "touch"; }}
              onPointerEnter=${e => { const at = e.currentTarget; if (e.pointerType === "mouse") setTip(t => (t?.pinned ? t : { user: r.user_id, at })); }}
              onPointerLeave=${() => setTip(t => (t?.pinned ? t : null))}
              onFocus=${e => { const at = e.currentTarget; if (!touch.current && at.matches(":focus-visible")) setTip({ user: r.user_id, at }); }}
              onBlur=${() => setTip(t => (t?.pinned ? t : null))}
              onKeyDown=${() => { touch.current = false; }}
              onClick=${e => {
                // A finger cannot hover: its tap shows the bee, and "open chat" goes there.
                if (!touch.current) return;
                e.preventDefault();
                const at = e.currentTarget;
                setTip(t => (t?.pinned && t.user === r.user_id ? null : { user: r.user_id, at, pinned: true }));
              }}>
              <svg class="comb-wax" viewBox="0 0 50 58" aria-hidden="true"><path d="M25 2 48 15.5V42.5L25 56 2 42.5V15.5Z" /></svg>
              <${Bee} node=${r.node} flavor=${r.flavor} working=${on} error=${r.activity?.error} />
              ${isQueen(team, r.user_id) && html`<span class="crown comb-queen" aria-hidden="true">♛</span>`}
              ${mark && !r.activity?.error && html`<span class="comb-mark" aria-hidden="true">${mark.sign}</span>`}
              ${named && html`<span class="comb-name" aria-hidden="true">${r.user_id}</span>`}
            </a>`;
          })}</div>
        </section>`;
      })}
    </div>
    ${!live.length && html`<p class="empty">No agent runs now.</p>`}
    ${shown && html`<${Tip} key=${shown.user_id} r=${shown} state=${state} mark=${marks.get(shown.user_id)} at=${tip.at} pinned=${tip.pinned} onCreateTask=${onCreateTask} />`}
    <details class="comb-key"><summary>what the bees show</summary>
      <p>Large, with a green ring: works. Small: idle, or not known yet. <b class="asks">?</b> asks you something. <b class="trouble">!</b> stuck, an error, or its screen asks. <span class="crown" aria-hidden="true">♛</span> the queen of the team, always first.</p>
      <p>The body's colour is the machine, the stripes are the harness:
        ${harnessChoices(state.recipients).map(h => html` <span class="harness-key" key=${h.key}><span class="harness-swatch" style=${`--harness:${h.color}`}>${h.mark}</span> ${h.label}</span>`)}</p>
    </details>
  </section>`;
}
