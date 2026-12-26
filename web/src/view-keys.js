// Cmd+1 to Cmd+9 (Ctrl elsewhere) open the view at that place in the header.
// While Cmd or Ctrl alone is held, the header shows the numbers.
import { useEffect, useRef, useState } from "preact/hooks";
import { IS_MAC, platformModifier } from "./shared.js";
import { atView } from "./views.js";

const MODIFIER = IS_MAC ? "Meta" : "Control";
const HOLD_MS = 500;
const dialogOpen = () => !!document.querySelector("dialog[open]");

// The number of a key press, or 0. By physical key: the digits of some
// keyboards need Shift. On the number pad only while it types digits.
function digitOf(e) {
  const [, pad, digit] = /^(Digit|Numpad)([1-9])$/.exec(e.code) || [];
  return digit && (pad === "Digit" || e.key === digit) ? Number(digit) : 0;
}

/** `views` is the header in order, null for a place that is empty now. Returns whether to show the numbers. */
export function useViewKeys(views) {
  const now = useRef(views);
  now.current = views;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let timer;
    const hide = () => { clearTimeout(timer); setShown(false); };
    const down = e => {
      if (e.key === MODIFIER && e.repeat) return; // still held
      hide();
      if (!platformModifier(e) || e.shiftKey || e.altKey || e.isComposing || dialogOpen()) return;
      if (e.key === MODIFIER) {
        timer = setTimeout(() => setShown(!dialogOpen()), HOLD_MS);
        return;
      }
      const digit = digitOf(e);
      if (!digit) return;
      // An empty place takes the key too, or the browser would change its tab.
      e.preventDefault();
      const view = now.current[digit - 1];
      if (view && !atView(location.hash, view.href)) location.hash = view.href;
    };
    const up = e => { if (e.key === MODIFIER) hide(); };
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    addEventListener("blur", hide);
    return () => {
      hide();
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
      removeEventListener("blur", hide);
    };
  }, []);
  return shown;
}
