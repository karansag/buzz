// No imports, so `node --test web/test` can exercise it without a browser.

// The owner reaches the swarm supervisor's terminal from anywhere: Cmd+Shift+S
// (Ctrl+Shift+S elsewhere) on any dashboard view, or the #/supervisor route,
// which the Mac app's system-wide hotkey opens. Either way the supervisor's
// page opens with its terminal filling the window.
export const SUPERVISOR_ROUTE = "#/supervisor";

const EVENT = "agent-swarm:full-terminal";
let pending = null;

// Ask `user`'s terminal to fill the window. Its page may not be mounted yet,
// so the request waits until that terminal takes it on mount; a terminal
// already showing hears the event instead. With `toggle`, a terminal that is
// already full returns to its place in the page.
export function requestFullTerminal(user, { toggle = false } = {}) {
  pending = user;
  dispatchEvent(new CustomEvent(EVENT, { detail: { user, toggle } }));
}

// True once for a waiting request for `user`, which it clears.
export function takeFullTerminal(user) {
  if (pending !== user) return false;
  pending = null;
  return true;
}

export function onFullTerminal(listener) {
  addEventListener(EVENT, listener);
  return () => removeEventListener(EVENT, listener);
}

// Where #/supervisor resolves to: the supervisor's page, or the overview when
// nobody holds the role.
export function supervisorTarget(state) {
  return state?.supervisor?.user_id || null;
}
