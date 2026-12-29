import { shortcut } from "./shortcuts.js";
import { html } from 'htm/preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { showAgentMessage } from './agent-route.js';
import { escapeRe } from './highlight.js';
import { outsideMath } from './math.js';
import { api } from './api.js';

const PAGE_SIZE = 100;
export function useConversationSearch(user, returnState = null) {
  const [open, setOpen] = useState(() => returnState?.searchOpen ?? false);
  const [query, setQuery] = useState(() => returnState?.searchQuery ?? '');
  const restoredQuery = useRef(returnState?.searchOpen ? returnState.searchQuery?.trim() : null);
  if (returnState) Object.assign(returnState, { searchOpen: open, searchQuery: query });
  const [result, setResult] = useState({total: 0, index: 0, busy: false, error: '', current: null});
  const [terms, setTerms] = useState(null);
  const input = useRef(null), previousFocus = useRef(null), session = useRef(null);
  const show = () => {
    if (!open) previousFocus.current = document.activeElement;
    setOpen(true);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
  };
  const close = () => {
    session.current?.abort.abort();
    setOpen(false);
    if (previousFocus.current?.isConnected) previousFocus.current.focus({preventScroll: true});
  };
  useLayoutEffect(() => {
    const key = event => {
      if (event.isComposing || document.querySelector('.quick-switch[open], dialog.page-dialog[open]')) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault(); event.stopImmediatePropagation(); show();
      } else if (open && event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation(); close();
      }
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [open, user]);

  const read = async (s, index) => {
    const offset = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
    if (!s.pages.has(offset)) {
      const { ok, body: page } = await api(`/api/agents/${encodeURIComponent(user)}/messages/search?${new URLSearchParams({q: s.query, limit: PAGE_SIZE, offset})}`,
        {signal: s.abort.signal});
      if (!ok) throw Error('Could not search this conversation. Try again.');
      if (!Array.isArray(page?.matches) || !Number.isInteger(page.total)) throw Error('Invalid search response.');
      s.total = page.total;
      if (Array.isArray(page.terms) && session.current === s) setTerms(page.terms);
      s.pages.set(offset, page.matches);
    }
    return s.pages.get(offset)[index - offset] || null;
  };
  useEffect(() => {
    const s = {query: query.trim(), pages: new Map(), abort: new AbortController(), index: 0, total: 0, sequence: 0};
    session.current = s;
    if (!open || restoredQuery.current !== s.query) restoredQuery.current = null;
    setTerms(null);
    setResult({total: 0, index: 0, busy: open && !!s.query, error: '', current: null});
    if (!open || !s.query) return () => { s.abort.abort(); };
    const timer = setTimeout(async () => {
      try {
        const current = await read(s, 0);
        if (session.current !== s || s.abort.signal.aborted) return;
        setResult({total: s.total, index: 0, busy: false, error: '', current});
        if (current && restoredQuery.current !== s.query) showAgentMessage(user, current.id);
        restoredQuery.current = null;
      } catch (error) {
        if (!s.abort.signal.aborted) setResult({total: 0, index: 0, busy: false, error: error.message, current: null});
      }
    }, 200);
    return () => { clearTimeout(timer); s.abort.abort(); };
  }, [user, query, open]);
  const move = async delta => {
    const s = session.current;
    if (!s?.total || s.abort.signal.aborted) return;
    // Search pages arrive newest first, so increasing the offset moves up the chat.
    const index = (s.index + delta + s.total) % s.total;
    s.index = index;
    const sequence = ++s.sequence;
    setResult(prev => ({...prev, index, busy: true, error: ''}));
    try {
      const current = await read(s, index);
      if (session.current !== s || sequence !== s.sequence || s.abort.signal.aborted) return;
      setResult({total: s.total, index, busy: false, error: '', current});
      if (current) showAgentMessage(user, current.id);
    } catch (error) {
      if (!s.abort.signal.aborted && sequence === s.sequence)
        setResult(prev => ({...prev, busy: false, error: error.message}));
    }
  };
  // Keep the same list between searches so unchanged bubbles can be reused.
  // The hub's parsed terms exclude operators such as from: or -word.
  const words = useMemo(() => open ? (terms ?? query.trim().split(/\s+/).filter(Boolean)) : [],
    [open, terms, query]);
  return {open, query, setQuery, input, show, close, ...result, move, words};
}

export function ConversationSearchBar({search}) {
  if (!search.open) return null;
  const matchNumber = search.total - search.index;
  return html`<div class="conversation-search" role="search" aria-label="Search this conversation">
    <div class="conversation-search-controls">
      <input ref=${search.input} type="search" value=${search.query} aria-label="Search conversation history"
        placeholder='Search… "phrase" -word a OR b from:me'
        title='Words: all must match. "exact phrase". -word or -"phrase" leaves out. a OR b: either. from:me / from:agent. after:2026-11-01, before:2026-11-10.' onInput=${e => search.setQuery(e.target.value)}
        onKeyDown=${e => {
          if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); search.move(e.shiftKey ? -1 : 1); }
        }} />
      <span class="conversation-search-count" role="status">${search.busy ? 'Searching…' : search.error ? 'Search unavailable' : search.total ? `${matchNumber} of ${search.total}` : search.query.trim() ? 'No matches' : 'Full history'}</span>
      <button type="button" aria-label="Older match" title=${`Older match (${shortcut("older")})`} disabled=${!search.total || search.busy} onClick=${() => search.move(1)}>↑</button>
      <button type="button" aria-label="Newer match" title=${`Newer match (${shortcut("newer")})`} disabled=${!search.total || search.busy} onClick=${() => search.move(-1)}>↓</button>
      <button type="button" aria-label="Close conversation search" title=${`Close search (${shortcut("leave")})`} onClick=${search.close}>✕</button>
    </div>
    ${search.error && html`<div role="alert">${search.error}</div>`}
  </div>`;
}

// Highlight text nodes only: never alter link destinations or inject query HTML.
const highlights = new Map();
export function highlightSearch(html, words) {
  if (!words.length) return html;
  const key = JSON.stringify([html, words]);
  if (highlights.has(key)) return highlights.get(key);
  const expression = new RegExp(words.slice().sort((a, b) => b.length - a.length)
    .map(escapeRe).join('|'), 'giu');
  const root = document.createElement('div');
  root.innerHTML = html;
  // A formula is marked as a whole, by its source: a mark inside it would
  // break its layout.
  for (const math of root.querySelectorAll('.math')) {
    math.classList.toggle('conversation-match', math.dataset.tex.search(expression) >= 0);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, outsideMath);
  const nodes = [];
  while (walker.nextNode()) if (walker.currentNode.nodeType === 3) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.textContent;
    expression.lastIndex = 0;
    const matches = [...text.matchAll(expression)];
    if (!matches.length) continue;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of matches) {
      fragment.append(document.createTextNode(text.slice(offset, match.index)));
      const mark = document.createElement('mark');
      mark.className = 'conversation-match'; mark.textContent = match[0]; fragment.append(mark);
      offset = match.index + match[0].length;
    }
    fragment.append(document.createTextNode(text.slice(offset)));
    node.replaceWith(fragment);
  }
  const out = root.innerHTML;
  if (highlights.size >= 500) highlights.delete(highlights.keys().next().value);
  highlights.set(key, out);
  return out;
}
