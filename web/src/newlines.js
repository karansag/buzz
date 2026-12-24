import { mathAt } from "./math-syntax.js";

// Agents often run `buzz send --message "first\n\nsecond"`. Inside
// double quotes the shell keeps \n as two characters, so the message has no
// line breaks at all, only literal backslash-n. Such a message is shown with
// its \n as line breaks. A message that already has real line breaks used
// any \n on purpose (a prompt template, a shell command) and is left alone,
// as is anything inside `backticks`. Display only: the stored text and what
// agents receive are unchanged. In a formula, "\nabla" and the other LaTeX
// commands that start with n keep their backslash.
const TEX_N = /^\\n(?:abla|atural|cong|e|earrow|eg|eq|ewline|exists|geq|gtr|i|leq|less|mid|obreak|olimits|onumber|ot|otin|parallel|prec|rightarrow|Rightarrow|leftarrow|Leftarrow|sim|subseteq|succ|supseteq|u|warrow)(?![A-Za-z])/;

function breakLines(text) {
  let out = "", mathEnd = 0, start = 0;
  for (let i = 0; i < text.length;) {
    if (i >= mathEnd) mathEnd = mathAt(text, i, text.length, start)?.end ?? 0;
    if (text[i] !== "\\") { out += text[i++]; continue; }
    if (text[i + 1] === "n" && !(i < mathEnd && TEX_N.test(text.slice(i, i + 16)))) { out += "\n"; start = i + 2; }
    else out += text.slice(i, i + 2);
    i += 2;
  }
  return out;
}

export function shellNewlines(text) {
  if (!text || text.includes("\n") || !text.includes("\\n")) return text;
  return text
    .split(/(`[^`]*`)/)
    .map((part, i) => (i % 2 ? part : breakLines(part)))
    .join("");
}
