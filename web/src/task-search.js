// The task history search: what a query matches, and how results rank.
//
// A query is a list of terms, and every term must match (AND):
//   word       a whole word, or the start of one. Words of one or two
//              letters must be whole ("pr" finds "PR" and "PRs", not
//              "prompt"); longer ones may be a prefix ("review" finds
//              "reviewers").
//   "a phrase" these words in this order, as whole words.
//   open-prs   a word with punctuation inside is a phrase of its parts.
//   #42        task 42 only.
//   42         task 42, or the number 42 in any text (not inside 1420).
//   a/b, URL   a path or link, matched as typed, in any text.
//
// Words and phrases look at the title, the assignee and the team first, then
// the "how to verify" note, and the description only when asked. Numbers and
// links look everywhere, so a PR number or URL finds the task whose note or
// description names it. A record that matches through its title alone ranks
// above one that needed the note: rank 0, then rank 1.

const CH = "[\\p{L}\\p{N}]";
const START = `(?<!${CH})`;
const END = `(?!${CH})`;
const GAP = "[^\\p{L}\\p{N}]+";

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordsOf = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

function wordPattern(w) {
  return w.length < 3 ? `${START}${escapeRe(w)}s?${END}` : `${START}${escapeRe(w)}${CH}*`;
}

function phrasePattern(words) {
  return `${START}${words.map(escapeRe).join(GAP)}${END}`;
}

function textTerm(words) {
  if (!words.length) return null;
  const source = words.length === 1 ? wordPattern(words[0]) : phrasePattern(words);
  return { kind: "text", source, re: new RegExp(source, "iu") };
}

function refTerm(source, id = null) {
  return { kind: "ref", source, id, re: new RegExp(source, "iu") };
}

// The terms of a query, in order. Unknown shapes become text words, and a
// query of punctuation alone has no terms.
export function parseQuery(query) {
  const terms = [];
  for (const m of query.matchAll(/"([^"]*)"?|(\S+)/g)) {
    if (m[1] !== undefined) {
      const t = textTerm(wordsOf(m[1]));
      if (t) terms.push(t);
      continue;
    }
    const tok = m[2];
    const id = /^#(\d+)$/.exec(tok);
    if (id) { terms.push({ kind: "id", id: Number(id[1]) }); continue; }
    if (/^\d+$/.test(tok)) { terms.push(refTerm(`(?<!\\p{N})${tok}(?!\\p{N})`, Number(tok))); continue; }
    if (tok.includes("/")) { terms.push(refTerm(escapeRe(tok))); continue; }
    const t = textTerm(wordsOf(tok));
    if (t) terms.push(t);
  }
  return terms;
}

// The task a query names on its own: "310" or "#310", when task 310 exists.
// Nobody types an id to read the tasks that mention it.
export function pickedTask(terms, tasks) {
  if (terms.length !== 1) return null;
  const id = terms[0].id;
  return id === undefined || id === null ? null : tasks.find(t => t.id === id) || null;
}

const PRIMARY = ["title", "assignee", "team", "status", "agent"];

// The rank of a record for these terms: 0 when its title and labels match,
// 1 when a term needed the note (or the description), null for no match.
// `rec` is { id?, fields: { name: text } }.
export function rankRecord(rec, terms, { descriptions = false } = {}) {
  const f = rec.fields;
  const hit = (re, names) => names.some(n => f[n] && re.test(f[n]));
  const secondary = descriptions ? ["note", "description"] : ["note"];
  const rest = Object.keys(f).filter(n => !PRIMARY.includes(n));
  let rank = 0;
  for (const t of terms) {
    if (t.kind === "id") {
      if (rec.id !== t.id) return null;
      continue;
    }
    if (t.id != null && rec.id === t.id) continue;
    if (hit(t.re, PRIMARY)) continue;
    if (!hit(t.re, t.kind === "ref" ? rest : secondary)) return null;
    rank = 1;
  }
  return rank;
}

// One pattern that marks every match of the text and ref terms, with a single
// capture group, for highlight.js's hl(); null when there is nothing to mark.
export function markPattern(terms) {
  const parts = terms.filter(t => t.source).map(t => t.source);
  return parts.length ? new RegExp(`((?:${parts.join(")|(?:")}))`, "giu") : null;
}
