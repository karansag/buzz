import test from "node:test";
import assert from "node:assert/strict";
import { speechText } from "../src/speech-text.js";

test("plain sentences read as written, blocks end with a pause", () => {
  assert.equal(speechText("Tests pass\n\nNext I land it"), "Tests pass. Next I land it.");
  assert.equal(speechText("# Status\n- one\n- two"), "Status. one. two.");
});

test("code blocks and tables are named, not read", () => {
  assert.equal(speechText("Run this:\n\n```bash\nnpm test\n```\n\nDone."), "Run this: (code omitted). Done.");
  assert.equal(speechText("| a | b |\n|---|---|\n| 1 | 2 |\n\nAfter."), "(table omitted). After.");
});

test("inline code keeps its words; formatting marks go", () => {
  assert.equal(speechText("Fixed **`db.py`** and _tests_."), "Fixed db.py and tests.");
});

test("links read their text; bare URLs become 'link'", () => {
  assert.equal(speechText("See [the PR](https://github.com/x/y/pull/1)."), "See the PR.");
  assert.equal(speechText("See https://example.com/a?b=c now"), "See link now.");
  assert.equal(speechText("`https://example.com/x`"), "link.");
});

test("emoji are dropped", () => {
  assert.equal(speechText("Landed 🎉 ✅"), "Landed.");
});

test("long text is cut at a sentence", () => {
  const text = speechText("One sentence here. ".repeat(50), 200);
  assert.ok(text.length <= 200, text.length);
  assert.match(text, /here\. The rest is cut short\.$/);
});
