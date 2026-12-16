// The swarm supervisor, pinned under the header on every view, so the owner
// reaches it in one click, or with Cmd+Shift+S (Ctrl+Shift+S elsewhere) from
// any view, which also fills the window with its terminal. It reads
// `state.supervisor` from the polled state and hides when nobody holds the role;
// the key then says so in a notice.
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { Bee, IS_MAC, STATE, agentStatus, focusHash, platformModifier } from "./shared.js";
import { agentPreview } from "./agent-preview.js";
import { showNotice } from "./dialogs.js";
import { agentHash, parseAgentRoute } from "./agent-route.js";
import { requestFullTerminal, SUPERVISOR_ROUTE, supervisorTarget } from "./full-terminal.js";

export const SUPERVISOR_SHORTCUT = IS_MAC ? "⌘⇧S" : "Ctrl+Shift+S";

// Cmd+Shift+S opens the supervisor's page with its terminal filling the
// window; pressed there, it toggles the full terminal. #/supervisor (the Mac
// app's system-wide hotkey) does the same and always leaves it full.
export function useSupervisorShortcut(state, route) {
  const stateRef = useRef(state);
  stateRef.current = state;
  useLayoutEffect(() => {
    const onKey = e => {
      if (!platformModifier(e) || !e.shiftKey || e.altKey || e.code !== "KeyS" || e.isComposing
          || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      const id = supervisorTarget(stateRef.current);
      if (!id) {
        showNotice(`No supervisor is set, so ${SUPERVISOR_SHORTCUT} has nothing to open. `
          + "Appoint one with: buzz supervisor <handle>");
        return;
      }
      const here = parseAgentRoute(location.hash)?.user === id;
      requestFullTerminal(id, { toggle: here });
      if (!here) location.hash = agentHash(id);
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, []);
  const loaded = !!state;
  useEffect(() => {
    if (route !== SUPERVISOR_ROUTE || !loaded) return;
    const id = supervisorTarget(stateRef.current);
    if (id) requestFullTerminal(id);
    history.replaceState(null, "", id ? agentHash(id) : "#/");
    dispatchEvent(new HashChangeEvent("hashchange"));
  }, [route, loaded]);
}

export function SupervisorPin({ state, focusUser }) {
  const id = state.supervisor?.user_id;
  if (!id) return null;
  const r = (state.recipients || []).find(a => a.user_id === id);
  const st = r ? STATE[agentStatus(r)] || STATE.unknown : STATE.stopped;
  const line = r ? agentPreview(r) : "not registered";
  const here = focusUser === id;
  return html`<a class=${`supervisor-pin ${here ? "on" : ""}`} href=${focusHash(id)}
    aria-current=${here ? "page" : null} aria-label=${`Open supervisor ${id}`}
    aria-keyshortcuts=${IS_MAC ? "Meta+Shift+S" : "Control+Shift+S"}
    title=${`${line ? `${id} (${st.word}): ${line}` : `${id} (${st.word})`}. ${SUPERVISOR_SHORTCUT} opens its terminal full-window.`}>
    ${r ? html`<${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} size="small" working=${st.cls === "working"} />`
        : html`<span class="crown supervisor" aria-hidden="true">✪</span>`}
    <span class="supervisor-pin-label"><span aria-hidden="true">✪</span> supervisor</span>
    <span class="supervisor-pin-name">${id}</span>
    <span class=${`status ${st.cls}`} title=${st.word}></span>
    ${line && html`<span class="supervisor-pin-line">${line}</span>`}
    <kbd class="supervisor-pin-key">${SUPERVISOR_SHORTCUT}</kbd>
    <span class="supervisor-pin-go" aria-hidden="true">→</span>
  </a>`;
}
