// Loads KaTeX the first time a message needs it.
import { setMathLibrary } from "./markdown.js";
import { whenMathWanted } from "./math.js";

// After a failed load (the hub was restarting, the phone lost its network).
const RETRY_MS = 15_000;

// The bundler adds a chunk's stylesheet to the page once, also when it did not
// load: a second import() would give formulas without their layout.
async function reloadStyles() {
  const link = document.querySelector('link[rel="stylesheet"][href*="/katex.css"]');
  if (!link) return;
  const fresh = link.cloneNode();
  await new Promise((resolve, reject) => {
    fresh.onload = resolve;
    fresh.onerror = reject;
    link.replaceWith(fresh);
  });
}

export function loadMathWhenWanted(loaded) {
  let started = false;
  const load = async again => {
    try {
      if (again) await reloadStyles();
      setMathLibrary((await import("./katex.js")).default);
    } catch {
      setTimeout(load, RETRY_MS, true); // the source stays on screen
      return;
    }
    loaded();
  };
  whenMathWanted(() => {
    if (started) return;
    started = true;
    load(false);
  });
}
