// A press on a code block's buttons (withCodeButtons in markdown.js): copy, and
// into the shell. One listener serves the whole page.
import { copyText } from "./message-reply.js";
import { toShell } from "./shell.js";

async function copy(button, code, text) {
  const done = await copyText(text);
  // Without a clipboard the text is selected, for the browser's own copy.
  if (!done) getSelection().selectAllChildren(code);
  const said = done ? "copied" : "copy it from the selection";
  button.dataset.said = said;
  button.setAttribute("aria-label", said);
  clearTimeout(button.back);
  button.back = setTimeout(() => {
    delete button.dataset.said;
    button.setAttribute("aria-label", "Copy this code");
  }, 2000);
}

// Whether the press was for the shell.
export function onCodeButton(event) {
  const button = event.target.closest?.(".code-copy, .code-shell");
  if (!button) return false;
  const code = button.closest(".code-box").querySelector("pre code");
  const text = code.textContent.replace(/\n$/, "");
  if (button.classList.contains("code-copy")) { copy(button, code, text); return false; }
  button.closest("dialog[open]")?.close();
  toShell(text);
  return true;
}
