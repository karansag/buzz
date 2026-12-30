// Every keyboard shortcut of the page, in the order of the "Keyboard shortcuts"
// window. The window, the tooltips and aria-keyshortcuts all read this table.
// Mod is Cmd on a Mac and Ctrl elsewhere; two keys are a pair
// (previous, next), with `either` do the same, and with `range` are the first
// and the last of a row.
// Left out: the usual keys of a control that has the focus, such as arrows in
// a list. web/test/shortcuts.browser.js presses every key here.
import { IS_MAC } from "./shared.js";

export const SHORTCUTS = [
  { title: "Go to", rows: [
    { id: "agents", keys: ["Mod+K"], text: "Find an agent" },
    { id: "teams", keys: ["Mod+Shift+K"], text: "Find a team" },
    { id: "overview", keys: ["Alt+H"], text: "Overview" },
    { id: "place", keys: ["Mod+1", "Mod+9"], range: true, text: "The view at that place in the header", note: `hold ${IS_MAC ? "⌘" : "Ctrl"} to see the numbers` },
    { id: "views", keys: ["Mod+Shift+[", "Mod+Shift+]"], text: "Previous or next view", note: "a browser may keep these for its tabs" },
    { id: "supervisor", keys: ["Mod+Shift+S"], text: "The supervisor's terminal" },
    { id: "sidebar", keys: ["Mod+B"], text: "Show or hide the sidebar" },
    { id: "history", keys: ["/"], text: "Search", note: "in the task history" },
    { id: "help", keys: ["Mod+/", "?"], either: true, text: "This window", note: "? only outside a text field" },
  ] },
  { title: "Voice", rows: [
    { id: "dictate", keys: ["Mod+Shift+D"], text: "Hold to dictate, let go to stop" },
  ] },
  { title: "Tasks", rows: [
    { id: "task", keys: ["Alt+T"], text: "New task" },
  ] },
  { title: "Agent and chat", rows: [
    { id: "teammates", keys: ["Alt+[", "Alt+]"], text: "Previous or next agent of the team" },
    { id: "focus", keys: ["Mod+Shift+L"], text: "Conversation in the whole window" },
    { id: "terminal", keys: ["Mod+Shift+T"], text: "Show or hide the terminal", note: "Works in the Buzz app. A browser tab may reopen a closed tab instead." },
    { id: "search", keys: ["Mod+F"], text: "Search the conversation" },
    { id: "older", keys: ["Enter"], text: "Older match", note: "in the search" },
    { id: "newer", keys: ["Shift+Enter"], text: "Newer match", note: "in the search" },
    { id: "leave", keys: ["Escape"], text: "Leave the search, the whole window or the sidebar" },
  ] },
  { title: "Writing", rows: [
    { id: "send", keys: ["Enter"], text: "Send or save" },
    { id: "line", keys: ["Shift+Enter"], text: "New line" },
    { id: "unreply", keys: ["Escape"], text: "Cancel the reply" },
  ] },
];

const MAC = { Mod: "⌘", Shift: "⇧", Alt: "⌥", Enter: "↩", Escape: "esc" };
const OTHER = { Mod: "Ctrl", Escape: "Esc" };
const ARIA = { Mod: IS_MAC ? "Meta" : "Control" };
const named = (key, names) => key.split("+").map(part => names[part] ?? part);
const rowOf = id => SHORTCUTS.flatMap(group => group.rows).find(row => row.id === id);

/** One key as the owner reads it: "⌘⇧K" on a Mac, "Ctrl+Shift+K" elsewhere. */
export const keyText = key => named(key, IS_MAC ? MAC : OTHER).join(IS_MAC ? "" : "+");
/** The keys of a shortcut for a tooltip: "Alt+[ / Alt+]". */
export const shortcut = id => rowOf(id).keys.map(keyText).join(rowOf(id).either ? " or " : " / ");
/** One key for aria-keyshortcuts: "Control+Shift+K". */
export const ariaKey = key => named(key, ARIA).join("+");
export const ariaKeys = id => rowOf(id).keys.map(ariaKey).join(" ");
