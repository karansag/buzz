// What a tab's page may ask of Buzz. The page is shut in a sandbox
// (agent_swarm/tab_frames.py) and may be hostile: everything it sends is checked
// here, and there is no general request. static/tab-frame.js is its other end.
import { IS_MAC } from "./shared.js";
import { readStored, writeStored } from "./storage.js";
import { THEME_KEY } from "./theme.js";

// A key or a button pressed in the frame counts as pressed here too, for a few seconds.
const pressed = () => navigator.userActivation?.isActive !== false;

// Settings: only strings, only under the tab's own name. The limits are on what
// is written, for one tab and for all: Buzz's drafts share the browser's 5 million
// characters. The largest page (prs) keeps about 120,000.
const LIMIT = 400_000, ALL_TABS = 1_200_000, KEYS = 200, KEY_LENGTH = 200;
const PREFIX = "agent-swarm:tab:", storeKey = tab => PREFIX + tab;
// Pages kept these beside Buzz's own before they had a sandbox. They go over once.
const BEFORE = {
  prs: /^(hiddenRepos|dashboard(SplitLeftPct|ListHidden|SectionSorts|Theme|Sort:\w+))$/,
  iris: /^irisPageMine$/, services: /^servicesPageDismissedV1$/, brief: /^brief-theme$/,
};
function fits(tab, text) {
  if (text.length > LIMIT) return false;
  let others = 0;
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(PREFIX) && key !== storeKey(tab)) others += localStorage.getItem(key).length;
  } catch { /* storage is blocked: nothing is kept anyway */ }
  return others + text.length <= ALL_TABS;
}

export function settingsOf(tab) {
  const stored = readStored(storeKey(tab));
  if (stored !== null) try { return new Map(JSON.parse(stored)); } catch { return new Map(); }
  const own = new Map();
  if (Object.hasOwn(BEFORE, tab)) {
    let names = [];
    try { names = Object.keys(localStorage); } catch { /* storage is blocked */ }
    for (const name of names) if (BEFORE[tab].test(name)) own.set(name, readStored(name));
  }
  if (own.size) writeStored(storeKey(tab), JSON.stringify([...own]));
  return own;
}

/** Whether it was taken. A null value removes the key. */
export function keepSetting(tab, key, value) {
  if (typeof key !== "string" || key.length > KEY_LENGTH) return false;
  if (!(value === null || (typeof value === "string" && value.length <= LIMIT))) return false;
  const all = settingsOf(tab);
  if (value === null) all.delete(key);
  else all.set(key, value);
  const text = JSON.stringify([...all]);
  if (all.size > KEYS || !fits(tab, text)) return false;
  writeStored(storeKey(tab), text);
  return true;
}

/** The frame's name: all that the page must have before it runs. */
export const frameName = tab => JSON.stringify({ limit: LIMIT, theme: readStored(THEME_KEY), local: [...settingsOf(tab)] });

// The shortcuts that work from inside a tab. None sends, deletes, or opens a
// terminal: a script can ask for them without a key.
const mod = IS_MAC ? { metaKey: true } : { ctrlKey: true }, HOLD = IS_MAC ? "Meta" : "Control";
const SHORTCUTS = {
  home: { code: "KeyH", altKey: true }, task: { code: "KeyT", altKey: true },
  switch: { code: "KeyK", ...mod }, teams: { code: "KeyK", shiftKey: true, ...mod }, agents: { code: "KeyB", ...mod }, help: { key: "/", ...mod },
  next: { code: "BracketRight", shiftKey: true, ...mod }, previous: { code: "BracketLeft", shiftKey: true, ...mod },
  hold: { key: HOLD, ...mod },
};
for (let i = 1; i <= 9; i++) SHORTCUTS[`view${i}`] = { code: `Digit${i}`, key: String(i), ...mod };

export function pressShortcut(name) {
  if (name === "release") return dispatchEvent(new Event("blur"));
  if (typeof name !== "string" || !Object.hasOwn(SHORTCUTS, name) || !pressed()) return;
  dispatchEvent(new KeyboardEvent("keydown", { ...SHORTCUTS[name], cancelable: true }));
}

// Actions: a POST to an address on the hub's list (AGENT_SWARM_TAB_ACTIONS), with
// only the fields named there. Returns fetch's arguments, or null.
const plain = v => typeof v === "boolean" || Number.isFinite(v) || (typeof v === "string" && v.length <= 300);
export function checkedAction(actions, { url, headers, body }) {
  const action = actions.find(a => a.url === url);
  if (!action || typeof body !== "string" || body.length > 3000) return null;
  let values;
  try { values = JSON.parse(body); } catch { return null; }
  if (values?.constructor !== Object || !Object.entries(values).every(([k, v]) => action.fields.includes(k) && plain(v))) return null;
  const sent = { "content-type": "application/json" };
  for (const [name, value] of Object.entries(headers ?? {}))
    if (/^x-[a-z-]{1,30}$/.test(name) && /^[\w-]{1,40}$/.test(value)) sent[name] = value;
  return [url, { method: "POST", headers: sent, body: JSON.stringify(values), credentials: "omit", cache: "no-store",
    redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(60000) }];
}

// How many a minute, by address: after a press, and for one that needs none.
const RATE = 6, UNPRESSED_RATE = 60, sentAt = new Map();
function often({ url, unpressed }) {
  const minute = (sentAt.get(url) ?? []).filter(t => Date.now() - t < 60_000);
  sentAt.set(url, minute);
  return minute.length >= (unpressed ? UNPRESSED_RATE : RATE) || !minute.push(Date.now());
}

// The answer for the page. `say` tells the owner why one was not sent.
async function act(actions, message, say) {
  const action = actions.find(a => a.url === message.url), request = checkedAction(actions, message);
  const why = !action ? "This button does not work in a tab yet: the hub's AGENT_SWARM_TAB_ACTIONS does not name its address."
    : !request ? "This button sent something that Buzz does not pass on from a tab."
      : !action.unpressed && !pressed() ? "This page wanted to send something without a press. Buzz did not send it."
        : often(action) ? "This page sends too often. Buzz did not send the last one. Wait a minute." : "";
  if (why) { say("refused", why); return { status: 0 }; }
  try {
    const answer = await fetch(...request);
    return { status: answer.status, text: (await answer.text()).slice(0, 100_000) };
  } catch { return { status: 0 }; }
}

// For some seconds after a press in it, a page can take the cursor whenever it
// likes, and then gets what the owner types for Buzz. So the cursor goes back: to an
// open dialog always (the frame is not drawn then, see styles.css), to a field beside
// the frame while the owner presses or types there. Each time can cost a letter, so a page that does it
// again and again is closed. A press in the frame looks the same from here, but does
// not come within BUSY_MS of a key.
// Left open: in Safari's engine a page can take it from a field beside the frame also after
// a longer pause. `navigator.userActivation` cannot tell that from the owner: it knows of no
// press when the arrows above the iPad's keyboard lead into the frame (3 of 3, #1367).
// An honest page that refreshes takes nothing: see focus() in tab-frame.js.
const BUSY_MS = 600, TAKES = 3, TAKES_MS = 10_000;
const FIELD = "input, textarea, select, [contenteditable]";
// Where a stray letter or space presses nothing, and Enter sends no form.
const TEXT_FIELD = ":is(input:not([type]), input[type=text], input[type=search], textarea):enabled:not(form *)";
// iOS keeps its keyboard open but unconnected when the cursor comes back by itself: keys
// come, and no text. That was so in 6 of 6 tries, and in none of 6 with the field focused
// once more a little later. Not for a number: that is saved when its field is left.
const AGAIN_MS = 100, WRITES = "input:not([type]), input[type=text], input[type=search], input[type=password], textarea";
const onIOS = () => CSS.supports("-webkit-touch-callout: none");
function connectKeyboard(field) {
  const { selectionStart: from, selectionEnd: to, selectionDirection: way } = field;
  field.blur();
  field.focus({ preventScroll: true });
  field.setSelectionRange(from, to, way);
}
function guardCursor(frame, close) {
  let last = document.activeElement, busy = 0, takes = [], composing = false, again; // a dialog can be open before the page has come
  const onFocus = e => { if (e.target !== frame) last = e.target; };
  const onUse = e => { if (e.isTrusted) busy = e.key === "Tab" ? 0 : Date.now(); };
  // Once the browser has moved the cursor: before that, it cannot be taken back.
  const onBlur = e => e.isTrusted && e.target === window && setTimeout(() => {
    if (document.activeElement !== frame || !document.hasFocus()) return;
    const there = last?.isConnected && last.checkVisibility();
    // Of two dialogs, one over the other, the upper one has the cursor.
    const dialog = (there && last.closest("dialog[open]")) || [...document.querySelectorAll("dialog[open]")].at(-1);
    if (!dialog && !(there && last.matches(FIELD) && Date.now() - busy < BUSY_MS)) return;
    window.focus();
    const field = there && (!dialog || dialog.contains(last)) ? last : dialog.querySelector(TEXT_FIELD) ?? dialog;
    field.focus({ preventScroll: true });
    clearTimeout(again);
    if (onIOS() && field.matches(WRITES)) again = setTimeout(() => {
      if (document.activeElement === field && !composing) connectKeyboard(field);
    }, AGAIN_MS);
    takes = [...takes.filter(t => Date.now() - t < TAKES_MS), Date.now()];
    if (takes.length >= TAKES) close();
  });
  const events = [["focusin", onFocus], ["keydown", onUse], ["pointerdown", onUse], ["blur", onBlur],
    ["compositionstart", () => { composing = true; }], ["compositionend", () => { composing = false; }]];
  for (const [type, f] of events) addEventListener(type, f, true);
  // Not at once: a page that is closed for its last take leaves the second focus still to come.
  return () => setTimeout(() => { for (const [type, f] of events) removeEventListener(type, f, true); }, AGAIN_MS);
}

/** Listens to one frame. `say(what, text)`: "ready", or "refused" and a line for the owner. Returns the end of it. */
export function bridge(frame, tab, actions, say) {
  // "*": a page in a sandbox has no address to name. So nothing secret goes this way.
  const tell = data => frame.contentWindow?.postMessage(data, "*");
  const onMessage = async e => {
    if (e.source !== frame.contentWindow || e.origin !== "null" || !e.data?.buzzTab) return;
    const { buzzTab: type, ...message } = e.data;
    if (type === "keep") {
      if (!keepSetting(tab, message.key, message.value)) say("refused", "This page wants to keep more than a tab may. Its last setting is not kept.");
    }
    else if (type === "key") pressShortcut(message.name);
    else if (type === "act" && typeof message.id === "string") tell({ buzzFrame: "answer", id: message.id, ...await act(actions, message, say) });
    else if (type === "ready") say("ready");
    else if (type === "refused" && typeof message.text === "string") say("refused",
      `This page wants something that a tab may not do, so a part of it may not work: ${message.text.slice(0, 200)}`);
  };
  addEventListener("message", onMessage);
  const unguard = guardCursor(frame, () => say("closed"));
  const themes = new MutationObserver(() => tell({ buzzFrame: "theme", theme: readStored(THEME_KEY) }));
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => { removeEventListener("message", onMessage); unguard(); themes.disconnect(); };
}
