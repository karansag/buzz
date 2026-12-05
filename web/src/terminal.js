// An agent's terminal: the live pane capture, typing into the pane, and
// control keys.
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { PEEK_MS, jsonInit, controlRequest, IS_MAC, platformModifier, failure } from "./shared.js";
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
  const scopeRef = useRef(null);
  const shortcut = IS_MAC ? "⌘⇧Y" : "Ctrl+Shift+Y";
  useLayoutEffect(() => {
    const onKey = e => {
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
      if (next) scope.scrollIntoView({ block: "nearest" });
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, []);
  const [data, setData] = useState(null);
  const preRef = useRef(null);
  const pinned = useRef(true);
  useEffect(() => {
    let live = true;
    setData(null);
    if (!open) return;
    pinned.current = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/peek/${encodeURIComponent(user)}`);
        const d = await r.json();
        if (live) setData(d);
      } catch { /* next tick */ }
    };
    load();
    const t = setInterval(load, PEEK_MS);
    return () => { live = false; clearInterval(t); };
  }, [user, open]);
  useEffect(() => {
    const pre = preRef.current;
    if (pre && pinned.current) pre.scrollTop = pre.scrollHeight;
  }, [data]);
  const onScroll = (e) => {
    const el = e.target;
    pinned.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
  };
  return html`<details class="scope" ref=${scopeRef} onToggle=${e => setOpen(e.currentTarget.open)}>
    <summary class="bar" title=${`Toggle terminal (${shortcut})`}>
      <span class="t">terminal</span><kbd>${shortcut}</kbd>
      <span>${data ? data.pane_label : ""}</span>
      <span style="margin-left:auto">${open ? "live capture · 2s" : "show terminal"}</span>
    </summary>
    ${data && data.error
      ? html`<div class="err">could not capture pane: ${data.error}</div>`
      : html`<pre ref=${preRef} onScroll=${onScroll}>${data
          ? terminalRuns(data.text)
          : "capturing pane…"}</pre>`}
    <${TerminalInput} user=${user} />
  </details>`;
}

// tmux key names the server accepts (tmux.TERMINAL_KEYS), for menus a
// command opens, such as Codex's /model picker.
const TERMINAL_KEYS = [["Escape", "esc"], ["Up", "↑"], ["Down", "↓"], ["Enter", "⏎"], ["Tab", "tab"]];

const terminalUrl = (user) => `/agents/${encodeURIComponent(user)}/terminal`;
// Resolves to null when the hub cannot be reached, so callers never stay busy.
export const typeInto = (user, body) => fetch(terminalUrl(user), jsonInit("POST", body)).catch(() => null);

// Send control keys without a submit/Enter. Two quick Ctrl+C presses can
// exit Claude Code, so hold that button for two seconds after each send.
export function InterruptAgent({ r }) {
  const [busy, setBusy] = useState(false);
  const [cooling, setCooling] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false);
  const cooldown = useRef({ until: 0, timer: null });
  useEffect(() => () => clearTimeout(cooldown.current.timer), []);
  const press = async (key, label) => {
    if (!r.pane_alive || flight.current || (key === "C-c" && Date.now() < cooldown.current.until)) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    if (key === "C-c") setCooling(true);
    const result = await controlRequest(terminalUrl(r.user_id), jsonInit("POST", { key }));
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
  return html`<span class="agent-interrupt" role="group" aria-label=${`Interrupt ${r.user_id}`}>
    <span class="agent-control-label" aria-hidden="true">Keys</span>
    <button type="button" class="mini" disabled=${busy || !r.pane_alive || cooling}
      aria-label=${`Send Ctrl+C to ${r.user_id}`} title=${cooling ? "Wait two seconds between Ctrl+C presses" : "Send Ctrl+C to interrupt current work"}
      onClick=${() => press("C-c", "Ctrl+C")}>Ctrl+C</button>
    <button type="button" class="mini" disabled=${busy || !r.pane_alive}
      aria-label=${`Send Ctrl+B to ${r.user_id}`} title="Send Ctrl+B to the agent"
      onClick=${() => press("C-b", "Ctrl+B")}>Ctrl+B</button>
    ${message && html`<span role="status">${message}</span>`}
  </span>`;
}

// Types straight into the agent's pane, as if at its keyboard: `/fast`,
// `/model sonnet`. Unlike the conversation thread, nothing is wrapped as a
// message and no reply is expected.
function TerminalInput({ user }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const send = async (body) => {
    setBusy(true);
    setStatus("");
    const res = await typeInto(user, body);
    setBusy(false);
    if (!res) { setStatus("The hub did not answer. Please try again."); return false; }
    if (!res.ok) { setStatus(await failure(res)); return false; }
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
