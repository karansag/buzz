// Runs first in the page of a Buzz tab, which the hub shuts in a sandbox
// (agent_swarm/tab_frames.py). The page has no storage and no way to Buzz there.
// This gives it back what it may have: its own kept settings, Buzz's shortcuts,
// and the few actions that Buzz does for it. web/src/tab-bridge.js decides.
(() => {
  "use strict";
  const { parent, fetch: load } = window;
  if (parent === window) return;
  const tell = (type, data) => parent.postMessage({ buzzTab: type, ...data }, "*");

  // The settings came in the frame's name, which stays when the page moves on to
  // another of its own pages. They must be here before the page's first line runs.
  let given = {};
  try { given = JSON.parse(window.name) ?? {}; } catch { /* opened without settings */ }
  let theme = given.theme ?? null;
  const LIMIT = given.limit ?? 0;
  const areas = { local: new Map(given.local), session: new Map(given.session) };
  function keep(area, key, value) {
    window.name = JSON.stringify({ theme, limit: LIMIT, local: [...areas.local], session: [...areas.session] });
    if (area === "local") tell("keep", { key, value });
  }
  const storage = area => {
    const map = areas[area];
    return {
      get length() { return map.size; },
      key: i => [...map.keys()][i] ?? null,
      getItem: key => area === "local" && key === "agent-swarm:theme" ? theme : map.get(String(key)) ?? null,
      setItem(key, value) {
        [key, value] = [String(key), String(value)];
        if (JSON.stringify([...new Map(map).set(key, value)]).length > LIMIT) {
          tell("refused", { text: "It keeps too much." });
          throw new DOMException("Too much for a Buzz tab", "QuotaExceededError");
        }
        map.set(key, value);
        keep(area, key, value);
      },
      removeItem(key) { if (map.delete(String(key))) keep(area, String(key), null); },
      clear() { for (const key of [...map.keys()]) this.removeItem(key); },
    };
  };
  for (const area of ["local", "session"])
    Object.defineProperty(window, `${area}Storage`, { configurable: true, value: storage(area) });

  // A page that puts its cursor back as it refreshes would take it from the owner, who
  // types in Buzz. So it sets its cursor only while it has the keyboard, as after a
  // press in it. A page can get around this; then Buzz takes the cursor back.
  for (const on of [HTMLElement.prototype, SVGElement.prototype, window]) {
    const { focus } = on;
    on.focus = function (...how) { if (document.hasFocus()) focus.apply(this, how); };
  }

  // Buzz's shortcuts, by name. Only these: other keys stay in the page.
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform), HOLD = MAC ? "Meta" : "Control";
  function shortcut(e) {
    if (e.isComposing) return null;
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) return { KeyH: "home", KeyT: "task" }[e.code];
    if (e.altKey || !(MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return null;
    if (e.shiftKey) return { BracketRight: "next", BracketLeft: "previous", KeyK: "teams" }[e.code];
    if (e.key === "/") return "help";
    const [, pad, digit] = /^(Digit|Numpad)([1-9])$/.exec(e.code) || [];
    if (digit && (pad === "Digit" || e.key === digit)) return `view${digit}`;
    return { KeyK: "switch", KeyB: "agents" }[e.code];
  }
  addEventListener("keydown", e => {
    const name = shortcut(e);
    if (name) e.preventDefault();
    if (name && !e.repeat) tell("key", { name });
    else if (e.key === HOLD && !e.repeat) tell("key", { name: "hold" });
  });
  addEventListener("keyup", e => { if (e.key === HOLD) tell("key", { name: "release" }); });
  addEventListener("blur", () => tell("key", { name: "release" }));

  // A POST to another address: Buzz sends it, if it is on the hub's list for this tab.
  const waiting = new Map();
  window.fetch = (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (String(init.method).toUpperCase() !== "POST" || url.origin === location.origin) return load(input, init);
    return new Promise((resolve, reject) => {
      const id = crypto.getRandomValues(new Uint32Array(2)).join("-");
      waiting.set(id, { resolve, reject });
      init.signal?.addEventListener("abort", () => { waiting.delete(id); reject(init.signal.reason); });
      tell("act", { id, url: url.href, headers: Object.fromEntries(new Headers(init.headers)), body: init.body });
    });
  };
  addEventListener("message", e => {
    if (e.source !== parent || !e.data?.buzzFrame) return;
    e.stopImmediatePropagation();
    const { buzzFrame: type, id, status, text } = e.data;
    if (type === "theme") {
      theme = e.data.theme;
      dispatchEvent(new StorageEvent("storage", { key: "agent-swarm:theme", newValue: theme }));
    } else if (type === "answer" && waiting.has(id)) {
      const { resolve, reject } = waiting.get(id);
      waiting.delete(id);
      if (status) resolve(new Response(text, { status, headers: { "content-type": "application/json" } }));
      else reject(new TypeError("Buzz could not send this for the tab"));
    }
  });

  // What the sandbox refuses, Buzz says above the page.
  const refused = error => { if (error?.name === "SecurityError") tell("refused", { text: String(error.message) }); };
  addEventListener("error", e => refused(e.error));
  addEventListener("unhandledrejection", e => refused(e.reason));
  tell("ready");
})();
