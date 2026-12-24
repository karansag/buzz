import test from "node:test";
import assert from "node:assert/strict";
import { agentCounts } from "../src/agent-counts.js";

const recipients = [
  { user_id: "otter", pane_alive: true },
  { user_id: "tapir", pane_alive: true },
  { user_id: "puffin", pane_alive: false },
];

test("the agent filter lists only live agents, busiest first", () => {
  const counts = new Map([["puffin", 9], ["otter", 2], ["tapir", 5], ["ghost", 4]]);
  assert.deepEqual(agentCounts(counts, recipients, ""), [["tapir", 5], ["otter", 2]]);
});

test("the selected agent keeps its row even when dead", () => {
  const counts = new Map([["puffin", 3], ["otter", 1]]);
  assert.deepEqual(agentCounts(counts, recipients, "puffin"), [["puffin", 3], ["otter", 1]]);
  assert.deepEqual(agentCounts(new Map(), recipients, "ghost"), [["ghost", 0]]);
});
