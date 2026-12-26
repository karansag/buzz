// An agent's terminal: the live pane capture, typing into the pane, and
// control keys.
import { shortcut } from "./shortcuts.js";
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { PEEK_MS, platformModifier } from "./shared.js";
import { api, controlRequest } from "./api.js";
import { usePoll } from "./use-poll.js";
import { UpdateNote } from "./page-update.js";
import { useLowBandwidth } from "./low-bandwidth.js";
import { onFullTerminal, takeFullTerminal } from "./full-terminal.js";
import { fitFont, fitRows } from "./terminal-fit.js";
import { parseAnsi, runStyle, trimAnsiEnd } from "./ansi.js";

// The pane's text with its terminal colors, as text nodes: nothing from the
// pane is parsed as HTML.
export function terminalRuns(text) {
  const runs = parseAnsi(trimAnsiEnd(text));
  if (!runs.some(r => r.text.trim())) return "(pane is blank)";
  return runs.map(r => {
    const css = runStyle(r.style);
    return css ? html`<span style=${css}>${r.text}</span>` : r.text;
  });
}

const px = value => parseFloat(value) || 0;

// Sizes the <pre> to the pane's rows (terminal-fit.js): the font through
// --term-font and the height through --term-height, which the stylesheet caps.
// The font only gets smaller while the terminal stays open and as wide, so
// that text does not change size as rows come and go. While `pinned`, the last
// row stays in sight.
function useFit(preRef, pinned, { user, open, full, data }) {
  const fit = useRef({});
  const apply = () => {
    const pre = preRef.current;
    const text = pre?.firstElementChild;
    if (!text || !pre.clientWidth) return;
    const css = getComputedStyle(pre);
    const last = fit.current;
    const key = [user, full, pre.offsetWidth].join();
    if (last.key !== key) {
      pre.style.removeProperty("--term-font");
      fit.current = { key, font: px(css.fontSize), rows: null };
    }
    const now = fit.current;
    const box = text.getBoundingClientRect();
    const font = fitFont({
      width: box.width, font: px(css.fontSize), base: now.font,
      room: pre.clientWidth - px(css.paddingLeft) - px(css.paddingRight),
    });
    if (font !== px(css.fontSize)) pre.style.setProperty("--term-font", `${font}px`);
    now.font = font;
    const line = px(css.lineHeight);
    now.rows = fitRows(Math.round(text.getBoundingClientRect().height / line), now.rows);
    const around = px(css.paddingTop) + px(css.paddingBottom) + pre.offsetHeight - pre.clientHeight;
    pre.style.setProperty("--term-height", `${Math.ceil(now.rows * line + around)}px`);
    if (pinned.current) pre.scrollTop = pre.scrollHeight;
  };
  useLayoutEffect(() => { if (!open) fit.current = {}; }, [open]);
  useLayoutEffect(apply, [user, open, full, data]);
  useEffect(() => {
    const pre = preRef.current;
    if (!pre || !open) return;
    const watch = new ResizeObserver(apply);
    watch.observe(pre);
    return () => watch.disconnect();
  }, [user, open, full, !data?.error]);
}


// The terminal panel. Closed, it takes no room: `button` (a ref) is the button
// on the page that opens it, and gets the focus back when the panel closes.
export function Scope({ user, open, setOpen, button }) {
  // Full: the terminal fills the window, for the supervisor shortcut
  // (full-terminal.js) or the bar's expand button. Escape returns it.
  const [full, setFull] = useState(false);
  const fullRef = useRef(false);
  fullRef.current = full;
  const scopeRef = useRef(null);
  // Opened by the shortcut: to be scrolled into view again once the first
  // capture has given the panel its height.
  const reveal = useRef(false);
  const showFull = (next) => {
    const scope = scopeRef.current;
    if (!scope) return;
    if (next) {
      scope.open = true;
      setOpen(true);
      // Ready to type into the pane, as in a terminal window.
      requestAnimationFrame(() => scope.querySelector(".terminal-input input")?.focus({ preventScroll: true }));
    } else if (scope.contains(document.activeElement)) {
      scope.querySelector("summary")?.focus({ preventScroll: true });
    }
    setFull(next);
  };
  useLayoutEffect(() => {
    if (takeFullTerminal(user)) showFull(true);
    const stop = onFullTerminal(e => {
      if (e.detail.user !== user) return;
      takeFullTerminal(user);
      showFull(!(e.detail.toggle && fullRef.current));
    });
    const onKey = e => {
      if (e.key === "Escape" && fullRef.current && !e.isComposing && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        showFull(false);
        return;
      }
      if (!platformModifier(e) || !e.shiftKey || e.altKey || e.code !== "KeyY" || e.isComposing
          || e.defaultPrevented || document.querySelector("dialog[open], .thread.focused")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      const scope = scopeRef.current;
      const next = !scope.open;
      if (!next && scope.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
      scope.open = next;
      setOpen(next);
      if (!next) setFull(false);
      reveal.current = next;
      if (next) scope.scrollIntoView({ block: "nearest" });
    };
    addEventListener("keydown", onKey, true);
    return () => { stop(); removeEventListener("keydown", onKey, true); };
  }, []);
  // The page under a full terminal does not scroll.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("terminal-full", full);
    return () => document.documentElement.classList.remove("terminal-full");
  }, [full]);
  const [data, setData] = useState(null);
  const preRef = useRef(null);
  const pinned = useRef(true);
  useEffect(() => {
    setData(null);
    pinned.current = true;
  }, [user, open]);
  // Low-bandwidth mode takes one snapshot when it opens, then one per tap
  // on refresh or per line sent, instead of a capture every 2 s.
  const low = useLowBandwidth();
  const [snapshot, setSnapshot] = useState(0);
  const capture = async signal => {
    const { body } = await api(`/api/peek/${encodeURIComponent(user)}`, { signal });
    if (!signal.aborted && body) setData(body);
  };
  usePoll(capture, open && !low ? PEEK_MS : null, [user]);
  useEffect(() => {
    if (!open || !low) return;
    const controller = new AbortController();
    capture(controller.signal);
    return () => controller.abort();
  }, [user, open, low, snapshot]);
  const refresh = () => setSnapshot(n => n + 1);
  useFit(preRef, pinned, { user, open, full, data });
  useEffect(() => {
    if (!data || !reveal.current) return;
    reveal.current = false;
    scopeRef.current.scrollIntoView({ block: "nearest" });
  }, [data]);
  const onScroll = (e) => {
    const el = e.target;
    pinned.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
  };
  const fullLabel = full ? "Return the terminal to the page (Esc)" : "Fill the window with the terminal";
  return html`<details class=${`scope ${full ? "full" : ""}`} ref=${scopeRef} open=${open}
    onToggle=${e => {
      const now = e.currentTarget.open;
      setOpen(now);
      if (now) return;
      setFull(false);
      if ([document.body, null].includes(document.activeElement) || e.currentTarget.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
    }}>
    <summary class="bar" title=${`Hide the terminal (${shortcut("terminal")})`}>
      <span class="t">terminal</span>
      <span class="pane">${data ? data.pane_label : ""}</span>
      <span class="state">${low ? html`snapshot<span class="long"> · low data</span>` : html`live<span class="long"> capture</span> · 2s`}</span>
      ${open && low && html`<button type="button" class="mini scope-refresh" aria-label="Refresh the terminal snapshot"
        title="Take a new snapshot of the terminal" onClick=${e => { e.preventDefault(); e.stopPropagation(); refresh(); }}>↻<span class="long"> refresh</span></button>`}
      <button type="button" class="mini scope-full" aria-pressed=${full} aria-label=${fullLabel} title=${fullLabel}
        onClick=${e => { e.preventDefault(); e.stopPropagation(); showFull(!full); }}>${full ? "⤡ exit" : "⤢ full"}</button>
    </summary>
    ${full && html`<${UpdateNote} />`}
    ${data && data.error
      ? html`<div class="err">could not capture pane: ${data.error}</div>`
      : html`<pre ref=${preRef} onScroll=${onScroll}><span class="rows">${data
          ? terminalRuns(data.text)
          : "capturing pane…"}</span></pre>`}
    <${TerminalInput} user=${user} onSent=${() => { if (low) setTimeout(refresh, 400); }} />
  </details>`;
}

// tmux key names the server accepts for every agent (tmux.TERMINAL_KEYS),
// for menus a command opens, such as Codex's /model picker.
const TERMINAL_KEYS = [["Escape", "esc"], ["Up", "↑"], ["Down", "↓"], ["Enter", "⏎"], ["Tab", "tab"]];
// For a question that takes one key. Typed text gets an Enter after it.
const ANSWER_KEYS = [..."1234567890yn"];

const terminalUrl = (user) => `/agents/${encodeURIComponent(user)}/terminal`;
export const typeInto = (user, body) => api(terminalUrl(user), { json: body });

// Send the harness's control keys (r.control_keys, from the hub's harness
// table) without a submit/Enter. Two quick Ctrl+C presses exit every
// harness, so hold that button for two seconds after each send.
export function InterruptAgent({ r, report }) {
  const [busy, setBusy] = useState(false);
  const [cooling, setCooling] = useState(false);
  const flight = useRef(false);
  const cooldown = useRef({ until: 0, timer: null });
  useEffect(() => () => clearTimeout(cooldown.current.timer), []);
  const keys = r.control_keys || [];
  if (!keys.length || !r.pane_alive) return null;
  const press = async (key, label) => {
    if (!r.pane_alive || flight.current || (key === "C-c" && Date.now() < cooldown.current.until)) return;
    flight.current = true;
    setBusy(true);
    report("");
    if (key === "C-c") setCooling(true);
    const result = await controlRequest(terminalUrl(r.user_id), { json: { key } });
    report(result.ok ? `${label} sent.`
      : result.error === null ? `${label} not confirmed. Check the terminal before trying again.`
        : `Could not send ${label}: ${result.error}`, result.ok);
    if (key === "C-c") {
      cooldown.current.until = Date.now() + 2000;
      clearTimeout(cooldown.current.timer);
      cooldown.current.timer = setTimeout(() => setCooling(false), 2000);
    }
    flight.current = false;
    setBusy(false);
  };
  return html`<div class="agent-control-group agent-interrupt" role="group" aria-label=${`Keys for ${r.user_id}`}>
    <span class="agent-control-label" aria-hidden="true">Keys</span>
    <div class="agent-control-buttons">${keys.map(({ key, label, title }) => {
      const wait = key === "C-c" && cooling;
      return html`<button key=${key} type="button" class="mini" disabled=${busy || wait}
        aria-label=${`Send ${label} to ${r.user_id}`} aria-description=${title}
        title=${wait ? "Wait two seconds between Ctrl+C presses" : `${label}: ${title}`}
        onClick=${() => press(key, label)}>${label}</button>`;
    })}</div>
  </div>`;
}

// Types straight into the agent's pane, as if at its keyboard: `/fast`,
// `/model sonnet`. Unlike the conversation thread, nothing is wrapped as a
// message and no reply is expected.
export function TerminalInput({ user, onSent }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const send = async (body) => {
    setBusy(true);
    setStatus("");
    const res = await typeInto(user, body);
    setBusy(false);
    if (!res.status) { setStatus("The hub did not answer. Please try again."); return false; }
    if (!res.ok) { setStatus(res.error); return false; }
    onSent?.();
    return true;
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    if (await send({ text })) setText("");
  };
  return html`<form class="composer terminal-input" onSubmit=${submit}>
    <div class="compose-row">
      <span class="mark">$</span>
      <input type="text" value=${text} disabled=${busy} aria-label=${`Type into ${user}'s terminal`}
        placeholder="e.g. /model sonnet"
        onInput=${e => setText(e.target.value)} />
      <button type="submit" class="mini" disabled=${busy || !text.trim()}>enter</button>
    </div>
    <div class="compose-meta">
      <span>keys</span>
      ${TERMINAL_KEYS.map(([key, label]) => html`<button key=${key} type="button" class="mini"
        disabled=${busy} title=${`Press ${key} in ${user}'s pane`} onClick=${() => send({ key })}>${label}</button>`)}
      <span class="answer-keys" role="group" aria-label="Answer with one key, without Enter">${ANSWER_KEYS.map(key => html`<button key=${key} type="button" class="mini"
        disabled=${busy} title=${`Press ${key} in ${user}'s pane, without Enter`} onClick=${() => send({ key })}>${key}</button>`)}</span>
      ${status && html`<span class="err">${status}</span>`}
    </div>
  </form>`;
}
