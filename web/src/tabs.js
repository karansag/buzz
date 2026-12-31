// The pages of AGENT_SWARM_TABS, each in a sandboxed frame. See tab-bridge.js
// for what such a page may ask of Buzz.
import { html } from "htm/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { api } from "./api.js";
import { frameName, bridge } from "./tab-bridge.js";
import { usePoll } from "./use-poll.js";
import { aloneHash } from "./views.js";

// The same as the hub's rule on the page (tab_frames.py). It is on the frame too,
// for the case that the page leads its frame to another address of the hub.
const SANDBOX = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox";
const START_MS = 5000;

function Frame({ name, opened, say }) {
  const frame = useRef(null);
  const [first] = useState(() => frameName(name));
  // Not after the paint: by then a fast page has started and said so.
  useLayoutEffect(() => bridge(frame.current, name, opened.actions, say), []);
  return html`<div class="tab-hold"><iframe ref=${frame} class="tab-frame" name=${first} sandbox=${SANDBOX} src=${opened.src} title=${name}
    allow=${opened.copy ? "clipboard-write *" : null} onLoad=${() => say("loaded")}></iframe></div>`;
}

/** The page of one tab, opened anew when the hub no longer knows this opening (after its restart). */
function TabPage({ name }) {
  const [opened, setOpened] = useState(null);
  const [note, setNote] = useState("");
  const [closed, setClosed] = useState(false);
  const state = useRef({ ready: false, timer: 0 });
  const open = async () => {
    const answer = await api(`/api/tabs/${encodeURIComponent(name)}/open`, { method: "POST" });
    clearTimeout(state.current.timer);
    state.current = { ready: false, timer: 0 };
    setNote(answer.ok ? "" : `The tab did not open${answer.error ? `: ${answer.error}` : ". The hub did not answer"}.`);
    if (answer.ok) { setClosed(false); setOpened(answer.body); }
  };
  useEffect(() => () => clearTimeout(state.current.timer), []);
  usePoll(async () => {
    if (document.hidden || closed) return;
    if (!opened) return open();
    if ((await api(`${opened.src}buzz-tab-frame.js`, { method: "HEAD" })).status === 404) open();
  }, 15000);
  const say = (what, text) => {
    const now = state.current;
    if (what === "ready") { now.ready = true; clearTimeout(now.timer); setNote(""); }
    else if (what === "refused") setNote(text);
    else if (what === "closed") {
      clearTimeout(now.timer);
      setClosed(true);
      setNote("Buzz closed this page: it took the cursor again and again while you typed. It may have caught a few letters.");
    }
    else if (!now.ready) {
      clearTimeout(now.timer); // the frame can load more than once
      now.timer = setTimeout(() => now.ready || setNote("This page did not start as a Buzz tab, so its settings, shortcuts and buttons may not work."), START_MS);
    }
  };
  return html`${note && html`<p class="tab-note" role="status">${note}${closed && html` <button class="mini" onClick=${open}>open it again</button>`}</p>`}
    ${opened && !closed && html`<${Frame} key=${opened.src} name=${name} opened=${opened} say=${say} />`}`;
}

export function TabView({ name, tabs }) {
  if (!tabs.includes(name)) {
    return html`<div class="empty">No tab named <b>${name}</b>. Tabs come from the hub's
      <code>AGENT_SWARM_TABS</code> setting, e.g. <code>usage=http://127.0.0.1:8531</code>.</div>`;
  }
  return html`<section class="tab-view">
    <div class="tab-bar"><h2>${name}</h2><a class="mini" href=${aloneHash(name)} target="_blank" rel="noopener">open alone ↗</a></div>
    <${TabPage} key=${name} name=${name} />
  </section>`;
}

/** "Open alone": Buzz's page with nothing but the frame. */
export function AloneTab({ name }) {
  useEffect(() => { document.title = name; }, []);
  return html`<main class="tab-alone"><${TabPage} name=${name} /></main>`;
}
