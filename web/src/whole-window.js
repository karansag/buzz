// A part of the page that fills the window: a chat in full screen, the shell.
// On a phone it is then the only thing on the page (html.whole-window in
// styles.css), not a layer over it: an iPhone goes on scrolling what is under a
// layer, and can cut the layer itself off where its keyboard was.
import { useLayoutEffect, useRef } from "preact/hooks";
import { COMPACT_LAYOUT } from "./use-media.js";

const KEYBOARD = 40; // what is missing from the window by less is no keyboard
// An iPhone can report the keyboard late, or not at all: look again after these.
const LATER = [100, 350, 1000];
const root = document.documentElement;
const alone = () => matchMedia(COMPACT_LAYOUT).matches;

/** `ref`: an element that the styles let fill the window while `on`. It gets
 * --part-top and --part-height only while a text field in it has the cursor
 * and the keyboard takes a part of the window. Otherwise the whole window is
 * its, whatever the browser says about the keyboard. */
export function useWholeWindow(ref, on = true) {
  // Read while the page is still drawn. null: it began in full screen.
  const place = useRef(null), was = useRef(null);
  if (on && was.current === false) place.current = scrollY;
  useLayoutEffect(() => {
    const before = was.current;
    was.current = on;
    if (on || !before) return;
    const y = place.current;
    place.current = null;
    if (!alone()) return;
    // After the page has its old height again, before it is painted.
    const frame = requestAnimationFrame(() => {
      if (y === null) document.querySelector(".stage")?.scrollIntoView({ block: "start" });
      else scrollTo({ top: y, behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [on]);
  useLayoutEffect(() => {
    if (!on) return;
    const el = ref.current, view = window.visualViewport;
    const fit = () => {
      const field = document.activeElement;
      const text = !!field?.matches("input, textarea, select, [contenteditable]");
      const typing = text && el.contains(field);
      const seen = view ? view.height * view.scale : innerHeight; // the same when it is zoomed
      const keyboard = typing && Math.max(innerHeight, root.clientHeight) - seen > KEYBOARD;
      if (keyboard) {
        el.style.setProperty("--part-top", `${view.offsetTop + (alone() ? scrollY : 0)}px`);
        el.style.setProperty("--part-height", `${view.height}px`);
        return;
      }
      el.style.removeProperty("--part-top");
      el.style.removeProperty("--part-height");
      // The window can stay moved up when the keyboard has gone. Not while the
      // cursor is in a dialog over this: there the phone moved it to that field.
      if (alone() && !text && (scrollY > 0 || (view?.offsetTop > 0 && view.scale <= 1))) scrollTo(0, 0);
    };
    let timers = [];
    const look = () => {
      timers.forEach(clearTimeout);
      timers = LATER.map(ms => setTimeout(fit, ms));
      fit();
    };
    root.classList.add("whole-window");
    look();
    const events = [[view, "resize", fit], [view, "scroll", fit], [el, "focusin", look], [el, "focusout", look],
      [window, "resize", look], [window, "orientationchange", look], [window, "pageshow", look], [document, "visibilitychange", look]];
    for (const [target, type, act] of events) target?.addEventListener(type, act);
    return () => {
      root.classList.remove("whole-window");
      timers.forEach(clearTimeout);
      for (const [target, type, act] of events) target?.removeEventListener(type, act);
      el.style.removeProperty("--part-top");
      el.style.removeProperty("--part-height");
    };
  }, [on]);
}
