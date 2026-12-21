import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SPEECH_LIMIT, speechParts, speechText } from "../src/speech-text.js";

test("plain sentences read as written, blocks end with a pause", () => {
  assert.equal(speechText("Tests pass\n\nNext I land it"), "Tests pass. Next I land it.");
  assert.equal(speechText("# Status\n- one\n- two"), "Status. one. two.");
});

test("code blocks and tables are named, not read", () => {
  assert.equal(speechText("Run this:\n\n```bash\nnpm test\n```\n\nDone."), "Run this: There's a code block on screen. Done.");
  assert.equal(speechText("| a | b |\n|---|---|\n| 1 | 2 |\n\nAfter."), "There's a table on screen with 1 row. After.");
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

const reads = cases => { for (const [said, heard] of cases) assert.equal(speechText(said), heard, said); };

test("several code blocks in a row are named together; a table says its rows", () => {
  reads([
    ["Try:\n\n```\na\n```\n\n```\nb\n```\n\n```\nc\n```\n\nThen stop.", "Try: There are 3 code blocks on screen. Then stop."],
    ["```\na\n```\n\nor\n\n```\nb\n```", "There's a code block on screen. or. There's a code block on screen."],
    ["| a |\n|---|\n| 1 |\n| 2 |\n| 3 |", "There's a table on screen with 3 rows."],
  ]);
});

test("#12 is a task, unless a word says what it is", () => {
  reads([
    ["**#1058: reproduced.**", "task 1058: reproduced."],
    ["Fixed #706 and `#707`.", "Fixed task 706 and task 707."],
    ["PR #12 and issue #345, task #9.", "PR 12 and issue 345, task 9."],
    ["Our #1 goal.", "Our number 1 goal."],
    ["Run `echo #123 here`.", "Run echo 123 here."],
    ["See https://example.com/x#123 now.", "See link now."],
    ["The color `#1a2b3c`.", "The color 1a2b3c."],
  ]);
});

test("commit hashes go; words, dates and versions stay", () => {
  reads([
    ["Landed as 93ae0b8.", "Landed as a commit."],
    ["On master (5d3e25e) now.", "On master now."],
    ["Commit `4c1d9ab` has it; head 38b853e too.", "Commit has it; head too."],
    ["Landed (`4c1d9ab`, pushed).", "Landed (pushed)."],
    ["He defaced the facade on 20261203.", "He defaced the facade on 20261203."],
    ["Version 0.177.4 on 2026-12-21 at 12:45.", "Version 0.177.4 on 2026-12-21 at 12:45."],
  ]);
});

test("a long number is an ID only after a word that says so", () => {
  reads([
    ["Message ID 123456789012345678 went.", "Message ID went."],
    ["ID: 123456789012345678.", "ID."],
    ["Job 123456789012 failed.", "Job failed."],
    ["Session 0a1b2c3d-1111-4222-8333-444455556666 ended.", "Session an ID ended."],
    ["Capacity 1000000000 bytes.", "Capacity 1000000000 bytes."],
    ["Latency 123456789 ms.", "Latency 123456789 milliseconds."],
    ["It cost $123456789.", "It cost $123456789."],
    ["Served 1000000000 requests.", "Served 1000000000 requests."],
    ["Request 1000000000 bytes more.", "Request 1000000000 bytes more."],
    ["Job 1234567890.5 and 123,456,789,012 rows.", "Job 1234567890.5 and 123,456,789,012 rows."],
    ["Call +14155550123.", "Call +14155550123."],
  ]);
});

test("speechParts loses nothing and cuts at sentence ends", () => {
  const text = Array.from({ length: 400 }, (_, i) => `Sentence ${i} is here, v2.3 and all${i % 3 ? "." : "?"}`).join(" ");
  const parts = speechParts(text, 5000);
  assert.ok(parts.length >= 3 && parts.every(p => p.length <= 5000 && /[.?]$/.test(p)));
  assert.equal(parts.join(" "), text);
  assert.deepEqual(speechParts("Short.", 5000), ["Short."]);
  assert.deepEqual(speechParts("", 5000), []);
  assert.deepEqual(speechParts("aa bb cc", 5), ["aa bb", "cc"]);
  const endless = "x😀".repeat(50);
  const cut = speechParts(endless, 7);
  assert.equal(cut.join(""), endless);
  assert.ok(cut.every(p => p.length <= 7 && p.isWellFormed()));
});

test("20,000 characters of one message are read, then a notice", () => {
  const long = "One sentence here. ".repeat(2000);
  const text = speechText(long);
  assert.ok(text.length <= SPEECH_LIMIT && text.length > SPEECH_LIMIT - 100);
  assert.match(text, /here\. The rest is cut short\.$/);
  assert.match(speechText("One sentence here. ".repeat(330) + "Do not approve."), /Do not approve\.$/);
});

test("paths are cut to their last part; other slashes stay", () => {
  reads([
    ["See `/tmp/a/b/run.py`.", "See run.py."],
    ["Edit web/src/voice.js:94 first.", "Edit voice.js line 94 first."],
    ["It is in ~/notes/walkie/ now.", "It is in walkie now."],
    ["Read ~/.config/app/settings.json.", "Read settings.json."],
    ["In /x/0a1b2c3d111142228333444455556666abcdef0123456789/ there.", "In a file there."],
    ["Send /compact and/or CPU/GPU, 5/10.", "Send /compact and/or CPU/GPU, 5/10."],
  ]);
});

test("units after a number are words", () => {
  reads([
    ["15 Mbit/s, 760 ms, 4 s, 1 s and 15ms.", "15 megabits per second, 760 milliseconds, 4 seconds, 1 second and 15 milliseconds."],
    ["1.5 GB, 20 MB/s, 12% and 70 °F.", "1.5 gigabytes, 20 megabytes per second, 12 percent and 70 degrees Fahrenheit."],
    ["A 30-min run, 48 h, ~5 min.", "A 30 minute run, 48 hours, about 5 minutes."],
    ["20 Mbps, 1 Gbps.", "20 megabits per second, 1 gigabit per second."],
    ["Music of the 90s, the late 80s and his 30s, 90s apart.", "Music of the 90s, the late 80s and his 30s, 90 seconds apart."],
    ["In the 1990s it's two 3090s and the s key.", "In the 1990s it's two 3090s and the s key."],
  ]);
});

test("code names are split into words", () => {
  reads([["`last_error` in `speechText`.", "last error in speech Text."]]);
});

// agent_swarm/spoken.py checks a summary's words; tests/test_spoken.py runs
// that check on the same file.
test("an accepted summary is heard word for word", () => {
  const { spoken } = JSON.parse(readFileSync(new URL("./fixtures/summaries.json", import.meta.url)));
  for (const { summary, heard = summary } of spoken) assert.equal(speechText(summary.normalize()), heard);
});
