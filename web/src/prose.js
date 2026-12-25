// Long text a person or an agent wrote (a task's description, its note, its
// thread), as Markdown, with agent names as links and search words marked.
import { html } from "htm/preact";
import { useMemo } from "preact/hooks";
import { agentHash } from "./agent-route.js";
import { escapeRe } from "./highlight.js";
import { outsideMath } from "./math.js";
import { renderMarkdown } from "./markdown.js";
import { shellNewlines } from "./newlines.js";

// "vole", "@vole" and "vole's", as a word of its own: not part of a path, a
// file name, a branch or a longer name (task/vole, vole.js, vole-2).
export function agentNameRe(names) {
  if (!names.length) return null;
  const any = [...names].sort((a, b) => b.length - a.length).map(escapeRe).join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}_@./#:=~-])(@?(?:${any}))(?![\\p{L}\\p{N}_/=@-]|[.:]\\w)`, "giu");
}

// Replaces what `re` (one capture group) matches in the text nodes of `root`,
// leaving out nodes for which `skip` holds.
function replaceText(root, re, skip, make) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, outsideMath);
  const found = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType !== 3 || skip(node.parentElement)) continue;
    const parts = node.data.split(re);
    if (parts.length > 1) found.push([node, parts]);
  }
  for (const [node, parts] of found) node.replaceWith(...parts.map((part, i) => (i % 2 ? make(part) : part)));
}

export function proseHtml(text, names, re) {
  const markup = renderMarkdown(shellNewlines(text));
  const agents = agentNameRe(names);
  if (!agents && !re) return markup;
  const root = document.createElement("template");
  root.innerHTML = markup;
  if (agents) {
    const known = new Map(names.map(name => [name.toLowerCase(), name]));
    replaceText(root.content, agents, el => el?.closest("a, code, pre"), said => {
      const link = document.createElement("a");
      link.className = "agent-ref";
      link.href = agentHash(known.get(said.replace("@", "").toLowerCase()));
      link.textContent = said;
      return link;
    });
  }
  if (re) replaceText(root.content, re, () => false, word => {
    const mark = document.createElement("mark");
    mark.textContent = word;
    return mark;
  });
  return root.innerHTML;
}

const NONE = [];
export function Prose({ text, names = NONE, re = null }) {
  // The page renders at every poll; the text is worked out only when it changes.
  const markup = renderMarkdown(shellNewlines(text)); // new when task links or math arrive
  const out = useMemo(() => proseHtml(text, names, re), [markup, names.join(" "), re?.source]);
  return html`<div class="md" dangerouslySetInnerHTML=${{ __html: out }} />`;
}
