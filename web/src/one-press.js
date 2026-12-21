// One press, one action, for the chat's Send and the task form's Create.
import { useRef } from "preact/hooks";

// After a failure the button does nothing for this long. The second click of
// a double-click (or tap, or key press) can land just after the error, before
// anyone could read it; a retry must be a new press.
const RETRY_AFTER_MS = 1000;

// {start(), clear(), edit(set), on()}: start it when something fails, and
// ignore a press while it is on. A press after the owner changed the draft is
// not a repeat, so an owner's edit ends the pause: wrap its setter in edit().
// The page's own changes (dictated words going in) use the plain setter.
export function useRetryPause() {
  const failedAt = useRef(-Infinity);
  const clear = () => { failedAt.current = -Infinity; };
  return {
    start: () => { failedAt.current = performance.now(); },
    clear,
    edit: set => value => { clear(); set(value); },
    on: () => performance.now() - failedAt.current < RETRY_AFTER_MS,
  };
}

// For a form's keydown. A held Enter repeats, in a field or on a button: only
// the first press counts. Shift + Enter still repeats new lines.
export const heldEnter = e => { if (e.key === "Enter" && e.repeat && !e.shiftKey) e.preventDefault(); };
