// The page's code colours for the iPhone app, which runs this in iOS's own
// JavaScript engine. `npm run app-code-colors` packs it with highlight.js into
// App/Sources/CodeColors.js. web/test/app-code-colors.test.js compares it with the page.
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import diff from "highlight.js/lib/languages/diff";
import ini from "highlight.js/lib/languages/ini";
import json from "highlight.js/lib/languages/json";
import python from "highlight.js/lib/languages/python";
import yaml from "highlight.js/lib/languages/yaml";

for (const [name, lang] of Object.entries({ bash, diff, ini, json, python, yaml })) hljs.registerLanguage(name, lang);

// The rules for ".md .hljs-..." in web/styles.css.
const LOOKS = {
  comment: "comment", quote: "comment", keyword: "keyword", "selector-tag": "keyword", built_in: "keyword", type: "keyword",
  string: "string", regexp: "string", symbol: "string", number: "number", literal: "number", title: "title", section: "title", name: "title",
  attr: "attr", attribute: "attr", variable: "attr", "template-variable": "attr", params: "attr", meta: "meta", addition: "addition", deletion: "deletion",
};
const SIGNS = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'" };

// [text, look, text, look, ...], or null when the page shows no colours.
export function codeColors(code, info) {
  const isDiff = /^@@ .* @@/m.test(code) || (/^--- /m.test(code) && /^\+\+\+ /m.test(code));
  const lang = (info || "").trim().split(/\s+/)[0].toLowerCase() || (isDiff ? "diff" : "");
  if (!lang || !hljs.getLanguage(lang)) return null;
  const html = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
  const out = [], open = [""];
  for (const [part, name] of html.matchAll(/<span class="(?:hljs-)?([\w-]+)[^>]*>|<\/span>|[^<]+/g)) {
    if (part === "</span>") open.pop();
    else if (name) open.push(LOOKS[name] ?? open.at(-1));
    else out.push(part.replace(/&(?:amp|lt|gt|quot|#x27);/g, sign => SIGNS[sign]), open.at(-1));
  }
  return out;
}
