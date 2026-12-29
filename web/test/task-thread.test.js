import assert from "node:assert/strict";
import { test } from "node:test";
import { agentNameRe } from "../src/prose.js";
import { choices, dayLabel, deliveryText, threadRows } from "../src/task-thread.js";
import { parseTaskComment, taskCommentHref } from "../src/markdown.js";

const noon = new Date(2026, 11, 24, 12).getTime() / 1000;
const c = (id, author, minutes, kind = "comment") => ({ id, author, kind, created_at: noon + minutes * 60 });
const shape = rows => rows.map(r => r.day || (r.fresh ? "new" : r.ping ? `ping ${r.ping.id}` : `${r.author} ${r.comments.map(x => x.id)}`));

test("a thread's rows: days, groups by one author within minutes, pings", () => {
  const thread = [c(1, "vole", -1440), c(2, "vole", 0), c(3, "vole", 9), c(4, "vole", 25), c(5, "owner", 26), c(6, "owner", 27, "ping"), c(7, "owner", 28)];
  assert.deepEqual(shape(threadRows(thread, undefined, noon + 3600)),
    ["Yesterday", "vole 1", "Today", "vole 2,3", "vole 4", "owner 5", "ping 6", "owner 7"]);
});

test("the new line stands before the first comment by another that the owner has not seen", () => {
  const thread = [c(1, "vole", 0), c(2, "vole", 1), c(3, "owner", 2), c(4, "vole", 3)];
  const at = seen => shape(threadRows(thread, seen, noon));
  assert.deepEqual(at(1), ["Today", "vole 1", "new", "vole 2", "owner 3", "vole 4"], "it splits a group");
  assert.deepEqual(at(2), ["Today", "vole 1,2", "owner 3", "new", "vole 4"], "the owner's own is not new");
  assert.ok(!at(4).includes("new"));
  assert.ok(!at(undefined).includes("new"), "a first look has no line");
});

test("day names", () => {
  assert.equal(dayLabel(noon, noon), "Today");
  assert.equal(dayLabel(noon - 86400, noon), "Yesterday");
  assert.match(dayLabel(noon - 5 * 86400, noon), /19/);
  assert.match(dayLabel(noon - 400 * 86400, noon), /2025/);
});

test("agent names in a text are whole words, not parts of paths, files or longer names", () => {
  const found = text => [...text.matchAll(agentNameRe(["vole", "vole-2", "stoat"]))].map(m => m[1]);
  assert.deepEqual(found("vole, @stoat and vole's; (Vole) vole-2. vole: ok"), ["vole", "@stoat", "vole", "Vole", "vole-2", "vole"]);
  assert.deepEqual(found("task/vole vole/x vole.js voles vole-3 a@vole.com my-vole #vole vole_x volée"), []);
  assert.equal(agentNameRe([]), null);
});

test("what a post reports: sent, later, unclear and lost", () => {
  const d = (recipient, status, delivery_error = null) => ({ recipient, status, ok: status === "delivered", delivery_error });
  assert.equal(deliveryText([]), "Posted. Sent to nobody.");
  assert.equal(deliveryText([d("a", "delivered"), d("b", "delivered")]), "Posted and sent to a, b.");
  assert.equal(deliveryText([d("a", "delivered"), d("b", "held", "held: the screen is blank"), d("f", "held", "held: recipient offline: pane %1 no longer exists"), d("c", "unknown"), d("e", "failed", { error: "not registered" })]),
    "Posted and sent to a. The hub delivers it to b when it is ready. f is offline and gets it when it is back. Unknown whether c got it; check the pane before posting again. Not delivered to e: not registered.");
});

test("who a comment can go to: the default is the assignee, and never a thread or a team", () => {
  const shown = (readers, task = {}) => choices(readers, { team: "Buzz", ...task }).map(o => `${o.kind}: ${o.label}`);
  assert.deepEqual(shown({ assignee: ["a"], thread: ["a", "b"], team: ["a", "b", "c"] }),
    ["assignee: a", "thread: this thread · 2", "team: team Buzz · 3", "nobody: nobody"]);
  assert.deepEqual(shown({ assignee: ["a"], thread: ["a"], team: ["a"] }), ["assignee: a", "nobody: nobody"]);
  assert.deepEqual(shown({ assignee: [], thread: ["b"], team: ["b", "c"] }),
    ["assignee: nobody", "thread: this thread · 1", "team: team Buzz · 2"]);
  assert.deepEqual(shown({ assignee: [], thread: [], team: [] }), ["assignee: nobody"]);
  assert.deepEqual(shown(null, { assignee: "a" }), ["assignee: a"]);
  assert.deepEqual(shown(null), ["assignee: the assignee"]);
});

test("a reply goes to the comment's author first, and to the assignee when that is no agent here", () => {
  const shown = (readers, author) => choices(readers, { team: "Buzz", author }).map(o => `${o.kind}: ${o.label}`);
  const readers = { assignee: ["a"], thread: ["a", "b"], team: ["a", "b", "c"] };
  assert.deepEqual(shown(readers, "b"), ["author: b", "assignee: a · has the task", "thread: this thread · 2", "team: team Buzz · 3", "nobody: nobody"]);
  assert.deepEqual(shown(readers, "a"), ["author: a", "thread: this thread · 2", "team: team Buzz · 3", "nobody: nobody"]);
  for (const author of ["owner", "backup.service", "gone", undefined]) assert.equal(shown(readers, author)[0], "assignee: a", author);
  assert.deepEqual(shown({ assignee: [], thread: ["b"], team: ["b"] }, "b"), ["author: b", "nobody: nobody"]);
  assert.deepEqual(shown({ assignee: ["a"], thread: ["a", "b"], team: ["a"] }, "b"), ["author: b", "assignee: a · has the task", "thread: this thread · 2", "nobody: nobody"]);
});

test("a comment's link", () => {
  assert.deepEqual(parseTaskComment(taskCommentHref(73, 9)), { id: 73, comment: 9 });
  for (const other of ["", "#/tasks?q=%2373", "#/tasks?q=%2373&comment=x", "#/agent/vole"]) assert.equal(parseTaskComment(other), null);
});
