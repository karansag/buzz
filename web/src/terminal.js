// An agent's terminal: the live pane capture, typing into the pane, and
// control keys.
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { PEEK_MS, IS_MAC, platformModifier } from "./shared.js";
import { api, controlRequest } from "./api.js";
import { usePoll } from "./use-poll.js";
import { useLowBandwidth } from "./low-bandwidth.js";
import { onFullTerminal, takeFullTerminal } from "./full-terminal.js";
import { parseAnsi, runStyle, trimAnsiEnd } from "./ansi.js";

// The pane's text with its terminal colors, as text nodes: nothing from the
// pane is parsed as HTML.
function terminalRuns(text) {
  const runs = parseAnsi(trimAnsiEnd(text));
  if (!runs.some(r => r.text.trim())) return "(pane is blank)";
  return runs.map(r => {
    const css = runStyle(r.style);
    return css ? html`<span style=${css}>${r.text}</span>` : r.text;
  });
}

export function Scope({ user }) {
  const [open, setOpen] = useState(false);
  // Full: the terminal fills the window, for the supervisor shortcut
  // (full-terminal.js) or the bar's expand button. Escape returns it.
  const [full, setFull] = useState(false);
  const fullRef = useRef(false);
  fullRef.current = full;
  const scopeRef = useRef(null);
  const shortcut = IS_MAC ? "⌘⇧Y" : "Ctrl+Shift+Y";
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
      if (!next && scope.contains(document.activeElement)) scope.querySelector("summary")?.focus();
      scope.open = next;
      setOpen(next);
      if (!next) setFull(false);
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
  useEffect(() => {
    const pre = preRef.current;
    if (pre && pinned.current) pre.scrollTop = pre.scrollHeight;
  }, [data]);
  const onScroll = (e) => {
    const el = e.target;
    pinned.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
  };
  const fullLabel = full ? "Return the terminal to the page (Esc)" : "Fill the window with the terminal";
  return html`<details class=${`scope ${full ? "full" : ""}`} ref=${scopeRef}
    onToggle=${e => { setOpen(e.currentTarget.open); if (!e.currentTarget.open) setFull(false); }}>
    <summary class="bar" title=${`Toggle terminal (${shortcut})`}>
      <span class="t">terminal</span><kbd>${shortcut}</kbd>
      <span>${data ? data.pane_label : ""}</span>
      <span style="margin-left:auto">${!open ? "show terminal" : low ? "snapshot · low data" : "live capture · 2s"}</span>
      ${open && low && html`<button type="button" class="mini scope-refresh" aria-label="Refresh the terminal snapshot"
        title="Take a new snapshot of the terminal" onClick=${e => { e.preventDefault(); e.stopPropagation(); refresh(); }}>↻ refresh</button>`}
      <button type="button" class="mini scope-full" aria-pressed=${full} aria-label=${fullLabel} title=${fullLabel}
        onClick=${e => { e.preventDefault(); e.stopPropagation(); showFull(!full); }}>${full ? "⤡ exit" : "⤢ full"}</button>
    </summary>
    ${data && data.error
      ? html`<div class="err">could not capture pane: ${data.error}</div>`
      : html`<pre ref=${preRef} onScroll=${onScroll}>${data
          ? terminalRuns(data.text)
          : "capturing pane…"}</pre>`}
    <${TerminalInput} user=${user} onSent=${() => { if (low) setTimeout(refresh, 400); }} />
  </details>`;
}

// tmux key names the server accepts for every agent (tmux.TERMINAL_KEYS),
// for menus a command opens, such as Codex's /model picker.
const TERMINAL_KEYS = [["Escape", "esc"], ["Up", "↑"], ["Down", "↓"], ["Enter", "⏎"], ["Tab", "tab"]];

const terminalUrl = (user) => `/agents/${encodeURIComponent(user)}/terminal`;
export const typeInto = (user, body) => api(terminalUrl(user), { json: body });

// Send the harness's control keys (r.control_keys, from the hub's harness
// table) without a submit/Enter. Two quick Ctrl+C presses exit every
// harness, so hold that button for two seconds after each send.
export function InterruptAgent({ r }) {
  const [busy, setBusy] = useState(false);
  const [cooling, setCooling] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false);
  const cooldown = useRef({ until: 0, timer: null });
  useEffect(() => () => clearTimeout(cooldown.current.timer), []);
  const keys = r.control_keys || [];
  if (!keys.length) return null;
  const press = async (key, label) => {
    if (!r.pane_alive || flight.current || (key === "C-c" && Date.now() < cooldown.current.until)) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    if (key === "C-c") setCooling(true);
    const result = await controlRequest(terminalUrl(r.user_id), { json: { key } });
    setMessage(result.ok ? `${label} sent.`
      : result.error === null ? `${label} not confirmed. Check the terminal before trying again.`
        : `Could not send ${label}: ${result.error}`);
    if (key === "C-c") {
      cooldown.current.until = Date.now() + 2000;
      clearTimeout(cooldown.current.timer);
      cooldown.current.timer = setTimeout(() => setCooling(false), 2000);
    }
    flight.current = false;
    setBusy(false);
  };
  return html`<span class="agent-interrupt" role="group" aria-label=${`Keys for ${r.user_id}`}>
    <span class="agent-control-label" aria-hidden="true">Keys</span>
    ${keys.map(({ key, label, title }) => {
      const wait = key === "C-c" && cooling;
      return html`<button key=${key} type="button" class="mini" disabled=${busy || !r.pane_alive || wait}
        aria-label=${`Send ${label} to ${r.user_id}`} aria-description=${title}
        title=${wait ? "Wait two seconds between Ctrl+C presses" : `${label}: ${title}`}
        onClick=${() => press(key, label)}>${label}</button>`;
    })}
    ${message && html`<span role="status">${message}</span>`}
  </span>`;
}

// Types straight into the agent's pane, as if at its keyboard: `/fast`,
// `/model sonnet`. Unlike the conversation thread, nothing is wrapped as a
// message and no reply is expected.
function TerminalInput({ user, onSent }) {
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
        placeholder="type into the terminal, e.g. /fast or /model sonnet"
        onInput=${e => setText(e.target.value)} />
      <button type="submit" class="mini" disabled=${busy || !text.trim()}>enter</button>
    </div>
    <div class="compose-meta">
      <span>keys</span>
      ${TERMINAL_KEYS.map(([key, label]) => html`<button key=${key} type="button" class="mini"
        disabled=${busy} title=${`Press ${key} in ${user}'s pane`} onClick=${() => send({ key })}>${label}</button>`)}
      ${status && html`<span class="err">${status}</span>`}
    </div>
  </form>`;
}
