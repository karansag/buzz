// A shell on the hub machine (agent_swarm/routes/shell.py), for now. Passwords
// are typed here: the text lives in this field and in one request, nowhere else.
import "../shell.css";
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { useLowBandwidth } from "./low-bandwidth.js";
import { UpdateNote } from "./page-update.js";
import { ANSWER_KEYS, terminalRuns } from "./terminal.js";
import { usePoll } from "./use-poll.js";

export const SHELL_ROUTE = "#/shell";

// A command from a message on its way into the field: only here, in memory.
let waiting = null;
export function toShell(text) {
  waiting = text;
  if (location.hash === SHELL_ROUTE) dispatchEvent(new Event("to-shell"));
  else location.hash = SHELL_ROUTE;
}
// The second tap of a double tap falls on this page: it must not press enter.
const HOLD_MS = 800;

const KEYS = [["Enter", "⏎", "Enter"], ["C-c", "ctrl-c", "Ctrl+C"], ["Tab", "tab", "Tab"], ["Escape", "esc", "Escape"],
  ["Up", "↑", "Up"], ["Down", "↓", "Down"], ["Left", "←", "Left"], ["Right", "→", "Right"],
  ["PageUp", "pgup", "Page up"], ["PageDown", "pgdn", "Page down"], ["C-d", "ctrl-d", "Ctrl+D"]];

// The hub's reasons in the page's own words: what the server says is not shown.
const UNCLEAR = "Not clear if that was typed. Look at the screen.";
const WHY = {
  ended: "The shell has ended. Nothing was typed.",
  too_long: "That is too long. Nothing was typed.",
  control: "It has control characters. Nothing was typed.",
  refused: "The hub refused it. Nothing was typed.",
};

// What an iPhone makes of a typed quote or two dashes. Pasted text stays as it is.
const PLAIN = { "“": '"', "”": '"', "‘": "'", "’": "'", "—": "--", "–": "-" };
function keepPlain(event) {
  if (event.inputType !== "insertText" || !(event.data in PLAIN)) return;
  const field = event.target;
  event.preventDefault();
  field.setRangeText(PLAIN[event.data], field.selectionStart, field.selectionEnd, "end");
}

// The part of the window over the keyboard: an iPhone does not shrink the page for it.
function useWindowPart(ref) {
  useLayoutEffect(() => {
    const view = window.visualViewport;
    const place = () => {
      ref.current.style.setProperty("--shell-top", `${view?.offsetTop ?? 0}px`);
      ref.current.style.setProperty("--shell-height", `${view?.height ?? innerHeight}px`);
    };
    place();
    view?.addEventListener("resize", place);
    view?.addEventListener("scroll", place);
    return () => { view?.removeEventListener("resize", place); view?.removeEventListener("scroll", place); };
  }, []);
}

export function ShellView() {
  const page = useRef(null);
  const screen = useRef(null);
  const field = useRef(null);
  const pinned = useRef(true); // the last line stays in sight
  const top = useRef(0);
  const alive = useRef(true);
  const flight = useRef(false);
  const unclear = useRef(null); // the text and id of a line whose answer was lost
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("");
  const [note, setNote] = useState(""); // about a command from a message
  const notBefore = useRef(0);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  const low = useLowBandwidth();
  useWindowPart(page);

  // As an attribute: the property is a boolean, which the word "off" turns on.
  useLayoutEffect(() => { field.current.setAttribute("autocorrect", "off"); }, []);

  const newest = useRef(0);
  const look = async signal => {
    const n = ++newest.current;
    const res = await api("/api/shell", { signal });
    if (!alive.current || signal?.aborted || n !== newest.current) return;
    setData(before => res.ok ? { ...res.body, lost: false }
      : { ...before, off: res.status === 404, refused: res.status === 403, lost: true });
  };
  usePoll(look, low ? null : 1500, [], { visible: true });
  useEffect(() => { if (low) look(); }, [low]);
  const timers = useRef([]);
  const lookSoon = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [100, 500].map(ms => setTimeout(look, ms));
  };
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; timers.current.forEach(clearTimeout); };
  }, []);
  const toEnd = () => { if (pinned.current) screen.current.scrollTop = screen.current.scrollHeight; };
  useLayoutEffect(toEnd, [data]);
  // The keyboard of the phone opens, the field grows: the last line stays in sight.
  useEffect(() => {
    const watch = new ResizeObserver(toEnd);
    watch.observe(screen.current);
    return () => watch.disconnect();
  }, []);

  const start = async () => {
    if (flight.current) return;
    flight.current = true;
    setStatus("");
    const res = await api("/api/shell/start", { json: {} });
    flight.current = false;
    if (!alive.current) return;
    if (!res.ok) setStatus("Not clear if a shell was started.");
    look();
  };
  // The first use makes the shell. One that ended while the page was open does not come back by itself.
  const first = useRef(true);
  useEffect(() => {
    if (!data || data.lost || !first.current) return;
    first.current = false;
    if (!data.running) start();
  }, [data]);

  const send = async (body, id) => {
    if (flight.current || performance.now() < notBefore.current) return "busy";
    flight.current = true;
    setBusy(true);
    setStatus("");
    const res = await api("/api/shell/type", { json: { ...body, id } });
    flight.current = false;
    if (!alive.current) return "gone";
    setBusy(false);
    pinned.current = true;
    lookSoon();
    if (res.ok) {
      if (res.body?.repeated) setStatus("The hub already had that line. It was not typed again.");
      return "ok";
    }
    const why = WHY[res.body?.detail?.why];
    setStatus(why ?? UNCLEAR);
    return why ? "no" : "unclear";
  };
  const submit = async event => {
    event.preventDefault();
    const text = field.current.value;
    // The same line again after a lost answer has the same id, so the hub types it once.
    const id = unclear.current?.text === text ? unclear.current.id : crypto.randomUUID();
    const end = await send({ text }, id);
    if (end === "busy" || end === "gone") return;
    unclear.current = end === "unclear" ? { text, id } : null;
    if (end === "ok" && field.current.value === text) { field.current.value = ""; setNote(""); grow(); }
  };
  const grow = () => {
    const box = field.current;
    box.style.height = "auto";
    // A long command from a message must be read before enter: more of it shows.
    const most = Math.max(120, (window.visualViewport?.height ?? innerHeight) * .35);
    box.style.height = `${Math.min(box.scrollHeight + 2, most)}px`;
  };
  // It only fills the field. Enter is the owner's.
  useLayoutEffect(() => {
    const take = () => {
      const text = waiting;
      waiting = null;
      if (text === null) return;
      if (field.current.value) { setNote("The field has text already, so the command was not put in."); return; }
      notBefore.current = performance.now() + HOLD_MS;
      field.current.value = text;
      grow();
      setNote(field.current.scrollHeight > field.current.clientHeight + 2
        ? "From a message. There is more below: scroll to its end, then press enter."
        : "From a message. Read all of it, then press enter.");
      // Not on a phone: the keyboard would cover half of the page.
      if (matchMedia("(pointer: fine)").matches) field.current.focus();
      field.current.scrollTop = 0;
    };
    take();
    addEventListener("to-shell", take);
    return () => removeEventListener("to-shell", take);
  }, []);
  const press = key => send({ key }, crypto.randomUUID());
  // A press on a button leaves the keyboard of the phone open.
  const stay = event => event.preventDefault();

  const ended = data && !data.running && !data.lost;
  return html`<section class="shell" ref=${page} aria-label="Shell">
    <div class="shell-bar">
      <a class="mini" href="#/">‹ Buzz</a><h2>shell</h2>
      <span class="shell-state" role="status">${data?.lost ? "no answer" : ended ? "ended" : low ? "low data" : ""}</span>
      ${low && html`<button type="button" class="mini" onClick=${() => look()}>refresh</button>`}
    </div>
    <${UpdateNote} />
    <pre ref=${screen} tabindex="0" aria-label="Shell screen" onScroll=${e => {
      const el = e.currentTarget;
      // Only a scroll upwards leaves the end: a smaller window is not one.
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 8) pinned.current = true;
      else if (el.scrollTop < top.current) pinned.current = false;
      top.current = el.scrollTop;
    }}>${data?.off ? "The shell is turned off on this hub."
      : data?.refused ? "The hub refuses this page. Open Buzz at its usual address."
        : !data || data.running === undefined ? "connecting…"
          : data.running ? terminalRuns(data.text) : "No shell is running."}</pre>
    ${ended && html`<div class="shell-ended"><button type="button" class="act" onClick=${start}>start a new shell</button></div>`}
    <form autocomplete="off" onSubmit=${submit}>
      <div class="shell-line">
        <textarea ref=${field} rows="1" class=${hidden ? "shell-hidden" : ""} aria-label="Type into the shell"
          autocomplete="off" autocapitalize="off" spellcheck=${false} enterkeyhint="send"
          data-1p-ignore data-lpignore="true" data-gramm="false" placeholder="type here"
          onBeforeInput=${keepPlain} onInput=${grow}
          onKeyDown=${e => { if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
            // A key still held down from the button in the message is not an enter.
            if (e.repeat) e.preventDefault(); else submit(e); }}></textarea>
        <button type="submit" class="act" disabled=${busy} onPointerDown=${stay} onMouseDown=${stay}>enter</button>
      </div>
      <div class="shell-status" role="status">${status || note}</div>
      <div class="shell-keys" role="group" aria-label="Keys">
        <button type="button" class="mini" aria-pressed=${hidden} onMouseDown=${stay}
          title="Hides only this field. What the shell shows or stores does not change."
          onClick=${() => setHidden(!hidden)}>${hidden ? "show field" : "hide field"}</button>
        ${KEYS.map(([key, label, name]) => html`<button key=${key} type="button" class="mini" aria-label=${name}
          disabled=${busy} onMouseDown=${stay} onClick=${() => press(key)}>${label}</button>`)}
        ${ANSWER_KEYS.map(key => html`<button key=${key} type="button" class="mini" title=${`Press ${key}, without Enter`}
          disabled=${busy} onMouseDown=${stay} onClick=${() => press(key)}>${key}</button>`)}
      </div>
    </form>
  </section>`;
}
