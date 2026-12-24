// Loads KaTeX the first time a message needs it.
import { setMathLibrary } from "./markdown.js";
import { whenMathWanted } from "./math.js";

// After a failed load (the hub was restarting, the phone lost its network).
const RETRY_MS = 30_000;

export function loadMathWhenWanted(loaded) {
  let nextTry = 0;
  whenMathWanted(async () => {
    if (Date.now() < nextTry) return;
    nextTry = Infinity;
    try {
      setMathLibrary((await import("./katex.js")).default);
      loaded();
    } catch {
      nextTry = Date.now() + RETRY_MS; // the source stays on screen
    }
  });
}
