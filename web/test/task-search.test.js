import test from "node:test";
import assert from "node:assert/strict";
import { markPattern, parseQuery, pickedTask, rankRecord } from "../src/task-search.js";

const rec = (id, fields) => ({ id, fields: { title: "", description: "", note: "", assignee: "", worktree: "", team: "", ...fields } });
const rank = (q, r, opts) => rankRecord(r, parseQuery(q), opts);

test("short words match whole words and plurals, not the start of longer words", () => {
  assert.equal(rank("pr", rec(1, { title: "Review PR #12" })), 0);
  assert.equal(rank("pr", rec(1, { title: "organize the open PRs" })), 0);
  assert.equal(rank("pr", rec(1, { title: "open-prs-recap.md" })), 0);
  assert.equal(rank("pr", rec(1, { title: "Freeze prompt progress principles" })), null);
});

test("longer words match the start of a word, never the middle", () => {
  assert.equal(rank("review", rec(1, { title: "three reviewers" })), 0);
  assert.equal(rank("view", rec(1, { title: "three reviewers" })), null);
});

test("every term must match (AND)", () => {
  const r = rec(1, { title: "Review Marin PR #12785" });
  assert.equal(rank("PR review", r), 0);
  assert.equal(rank("PR review dashboard", r), null);
});

test("a quoted phrase matches those words in order, as whole words", () => {
  const r = rec(1, { title: "organize the open PRs by theme" });
  assert.equal(rank('"open prs"', r), 0);
  assert.equal(rank('"prs open"', r), null);
  assert.equal(rank('"open pr"', r), null);
  // A word with punctuation inside is a phrase of its parts.
  assert.equal(rank("open-prs", r), 0);
  assert.equal(rank("open-prs", rec(1, { title: "open the PRs" })), null);
});

test("titles rank above notes; descriptions count only when asked", () => {
  const title = rec(1, { title: "Recap open PRs" });
  const note = rec(2, { title: "Recap", note: "Audited 35 open PRs" });
  const desc = rec(3, { title: "Recap", description: "list the open PRs" });
  assert.equal(rank("open PRs", title), 0);
  assert.equal(rank("open PRs", note), 1);
  assert.equal(rank("open PRs", desc), null);
  assert.equal(rank("open PRs", desc, { descriptions: true }), 1);
  // The worktree path is never searched for words.
  assert.equal(rank("swarm", rec(4, { worktree: "/home/k/agent-swarm-task-4" })), null);
});

test("agent and team names count as title matches", () => {
  assert.equal(rank("chinchilla tokens", rec(1, { title: "improve the tokens page", assignee: "chinchilla" })), 0);
});

test("a PR number or link finds any text, descriptions and worktrees too", () => {
  const r = rec(768, { title: "improve the page", description: "see https://github.com/o/r/pull/12960 first" });
  assert.equal(rank("12960", r), 1);
  assert.equal(rank("https://github.com/o/r/pull/12960", r), 1);
  assert.equal(rank("pull/12960", r), 1);
  // Not inside a longer number.
  assert.equal(rank("1296", r), null);
  assert.equal(rank("12960", rec(1, { title: "https://github.com/o/r/pull/12960" })), 0);
  assert.equal(rank("k/agent-swarm-task-4", rec(4, { worktree: "/home/k/agent-swarm-task-4" })), 1);
});

test("task numbers: #42 is that task only; 42 is that task or the number in text", () => {
  const tasks = [{ id: 42 }, { id: 43 }];
  assert.equal(pickedTask(parseQuery("#42"), tasks), tasks[0]);
  assert.equal(pickedTask(parseQuery("42"), tasks), tasks[0]);
  assert.equal(pickedTask(parseQuery("99"), tasks), null);
  assert.equal(pickedTask(parseQuery("42 fix"), tasks), null);
  assert.equal(pickedTask(parseQuery("fix"), tasks), null);
  assert.equal(rank("#42", rec(43, { title: "fix #42" })), null);
  assert.equal(rank("42 fix", rec(43, { title: "fix #42" })), 0);
  assert.equal(rank("42 fix", rec(42, { title: "fix the thing" })), 0);
});

test("highlights mark the same matches the search uses", () => {
  const re = markPattern(parseQuery('PR review "open prs" 12960 #7'));
  const marked = "PRs prompt review reviewers open-prs 129601 12960 #7".split(re).filter((_, i) => i % 2);
  assert.deepEqual(marked, ["PRs", "review", "reviewers", "open-prs", "12960"]);
  assert.equal(markPattern(parseQuery("#7")), null);
  assert.equal(markPattern(parseQuery('"" ...')), null);
});
