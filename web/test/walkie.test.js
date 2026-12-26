// Walkie-talkie mode's state machine with fake effects.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HOLD_MS, createWalkie } from "../src/walkie-machine.js";

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

// Fake effects. Every call is logged in order in `log`; the test resolves
// the mic grant and has the outbox answer (words) when it chooses.
function rig() {
  const log = [];
  const r = { log, clock: 1000, mic: null, words: null, sent: [], spoken: [] };
  r.recording = { stop: async () => { log.push("stop"); return new Blob(["x"]); }, cancel: () => log.push("cancel"), keep: () => log.push("keep") };
  r.walkie = createWalkie({
    agent: "stoat", owner: "owner|stoat",
    open: (onFail, signal) => { log.push("open"); r.fail = onFail; r.signal = signal; return new Promise((resolve, reject) => { r.mic = { resolve: () => resolve(r.recording), reject }; }); },
    send: blob => { log.push("send"); r.sent.push(blob); return `c${r.sent.length}`; },
    speak: list => { log.push(`speak:${list.map(m => m.id).join(",")}`); r.spoken.push(...list.map(m => m.id)); },
    readFull: m => log.push(`full:${m.id}`),
    resume: () => log.push("resume"),
    stopAll: () => log.push("stopAll"),
    stopOwn: () => log.push("stopOwn"),
    now: () => r.clock,
  });
  // The outbox answers for the last recording.
  r.words = ({ text, error, kind = "transient" }) => {
    const clientId = `c${r.sent.length}`;
    if (error) r.walkie.settled({ clientId, ok: false, kind, reason: error });
    else r.walkie.words({ clientId, text });
  };
  r.phase = () => r.walkie.state().phase;
  // Hold the button for ms, then let go.
  r.hold = async (ms = HOLD_MS + 100) => {
    r.walkie.press(); r.mic.resolve(); await tick();
    r.clock += ms; r.walkie.release(); await tick();
  };
  return r;
}
const agent = (id, content = `reply ${id}`) => ({ id, sender: "stoat", recipient: "owner", content });
const own = (id, content = "mine") => ({ id, sender: "owner", recipient: "stoat", content });

test("hold: record, transcribe, outbox, wait, speak, then idle", async () => {
  const r = rig();
  r.walkie.messages([agent(1), own(2)]);
  assert.equal(r.phase(), "idle");
  r.walkie.press();
  assert.equal(r.phase(), "starting");
  assert.deepEqual(r.log, ["stopAll", "open"], "a press stops the reply and opens the mic, nothing else");
  r.mic.resolve(); await tick();
  assert.equal(r.phase(), "listening");
  r.clock += HOLD_MS + 100;
  r.walkie.release(); await tick();
  assert.equal(r.phase(), "transcribing");
  r.words({ text: "  please land it " }); await tick();
  assert.equal(r.phase(), "sending");
  assert.equal(r.sent.length, 1);
  assert.equal(r.walkie.state().transcript.trim(), "please land it");
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 3 });
  assert.equal(r.phase(), "waiting");
  r.walkie.messages([agent(1), own(2), own(3, "please land it")]);
  assert.equal(r.phase(), "waiting", "the owner's own message is not a reply");
  r.walkie.messages([agent(1), own(2), own(3), agent(4, "Landed.")]);
  assert.equal(r.phase(), "speaking");
  assert.deepEqual(r.spoken, [4]);
  assert.equal(r.walkie.state().reply.content, "Landed.");
  r.walkie.speech({ id: 4, phase: "loading", owner: "owner|stoat" });
  r.walkie.speech({ id: 4, phase: "playing", owner: "owner|stoat" });
  assert.equal(r.phase(), "speaking");
  r.walkie.speech({ id: null, phase: "idle", owner: null });
  assert.equal(r.phase(), "idle");
  // Later agent messages are read too, while the mode is on.
  r.walkie.messages([agent(1), own(2), own(3), agent(4), agent(5), agent(6)]);
  assert.deepEqual(r.spoken, [4, 5, 6]);
});

test("tap: a short press keeps listening until the next press", async () => {
  const r = rig();
  await r.hold(100);
  assert.equal(r.phase(), "listening");
  assert.equal(r.walkie.state().mode, "tap");
  r.clock += 5000;
  r.walkie.press();
  assert.equal(r.phase(), "transcribing");
  r.walkie.release(); // the second press's own release changes nothing
  await tick();
  r.words({ text: "hello" }); await tick();
  assert.equal(r.sent.length, 1);
  assert.equal(r.walkie.state().transcript, "hello");
});

test("a release while the mic is still opening switches to tap", async () => {
  const r = rig();
  r.walkie.press();
  r.clock += 2000; // a permission prompt
  r.walkie.release();
  r.mic.resolve(); await tick();
  assert.equal(r.phase(), "listening");
  assert.equal(r.walkie.state().mode, "tap");
});

test("a press the system cancels keeps recording, in tap mode", async () => {
  const r = rig();
  r.walkie.press(); r.mic.resolve(); await tick();
  r.clock += 2000;
  r.walkie.cancelHold();
  r.walkie.release();
  assert.equal(r.phase(), "listening");
  assert.equal(r.walkie.state().mode, "tap");
});

test("keyboard: tap starts, tap again sends", async () => {
  const r = rig();
  r.walkie.tap(); r.mic.resolve(); await tick();
  assert.equal(r.walkie.state().mode, "tap");
  r.walkie.tap();
  assert.equal(r.phase(), "transcribing");
});

test("barge-in: a press while a reply plays stops it before recording", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "status?" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 10 });
  r.walkie.messages([own(10), agent(11, "A long answer…")]);
  r.walkie.speech({ id: 11, phase: "playing", owner: "owner|stoat" });
  assert.equal(r.phase(), "speaking");
  r.log.length = 0;
  r.walkie.press();
  assert.deepEqual(r.log, ["stopAll", "open"]);
  r.walkie.speech({ id: null, phase: "idle", owner: null }); // the stop's own notice
  assert.equal(r.phase(), "starting");
  r.mic.resolve(); await tick();
  assert.equal(r.phase(), "listening");
});

test("a reply that arrives while the owner talks is shown, not read over them", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "one" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 10 });
  r.walkie.press(); r.mic.resolve(); await tick();
  r.walkie.messages([own(10), agent(11, "ack")]);
  assert.equal(r.phase(), "listening");
  assert.deepEqual(r.spoken, []);
  assert.equal(r.walkie.state().reply.content, "ack");
});

test("only agent messages after the owner's own count as replies", async () => {
  const r = rig();
  r.walkie.messages([agent(1)]);
  await r.hold();
  r.words({ text: "go" }); await tick();
  // Before the hub has it: nothing is a reply yet.
  r.walkie.messages([agent(1), agent(5)]);
  assert.deepEqual(r.spoken, []);
  // Sent as message 7: agent message 5 (sent before it, polled late) is not a reply.
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 7 });
  assert.deepEqual(r.spoken, []);
  assert.equal(r.phase(), "waiting");
  r.walkie.messages([agent(1), agent(5), own(7), agent(8)]);
  assert.deepEqual(r.spoken, [8]);
});

test("a reply already in the thread when the outbox reports is read", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "go" }); await tick();
  r.walkie.messages([own(7), agent(8)]); // the outbox refreshed first
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 7 });
  assert.deepEqual(r.spoken, [8]);
});

test("exit keeps a recording of more than a second unsent, drops a shorter one and the reply", async () => {
  const listening = rig();
  listening.walkie.press(); listening.mic.resolve(); await tick();
  listening.walkie.exit();
  assert.ok(listening.log.includes("cancel"));
  assert.ok(listening.log.includes("stopOwn"));
  assert.equal(listening.phase(), "off");
  listening.walkie.press();
  assert.equal(listening.phase(), "off");

  const longer = rig();
  longer.walkie.press(); longer.mic.resolve(); await tick();
  longer.clock += 1500;
  longer.walkie.exit();
  assert.ok(longer.log.includes("keep") && !longer.log.includes("cancel"));
  assert.deepEqual(longer.sent, []);

  const transcribing = rig();
  await transcribing.hold();
  transcribing.walkie.exit();
  await tick();
  assert.equal(transcribing.sent.length, 1);
  assert.equal(transcribing.log.includes("cancel"), false);
  transcribing.words({ text: "late words" }); await tick();
  assert.equal(transcribing.phase(), "off");

  const opening = rig();
  opening.walkie.press();
  assert.equal(opening.signal.aborted, false);
  opening.walkie.exit();
  assert.equal(opening.signal.aborted, true, "exit calls off a mic still being opened");
  opening.mic.resolve(); await tick();
  assert.ok(opening.log.includes("cancel"), "a mic granted after exit is closed at once");

  const speaking = rig();
  await speaking.hold();
  speaking.words({ text: "x" }); await tick();
  speaking.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 1 });
  speaking.walkie.messages([own(1), agent(2)]);
  speaking.walkie.exit();
  assert.equal(speaking.log.at(-1), "stopOwn");
  speaking.walkie.messages([own(1), agent(2), agent(3)]);
  assert.deepEqual(speaking.spoken, [2], "nothing is read after exit");
});

test("silence, a failed transcription and an empty recording end the wait with a note", async () => {
  const silent = rig();
  await silent.hold();
  silent.words({ error: "no speech heard", kind: "silent" }); await tick();
  assert.equal(silent.phase(), "idle");
  assert.match(silent.walkie.state().note, /no speech heard/);

  const failed = rig();
  await failed.hold();
  failed.words({ error: "Could not transcribe: HTTP 503" }); await tick();
  assert.equal(failed.phase(), "idle");
  assert.match(failed.walkie.state().note, /HTTP 503/);

  const empty = rig();
  await empty.hold();
  empty.words({ error: "Nothing was recorded.", kind: "lost" });
  assert.equal(empty.phase(), "idle");
  assert.match(empty.walkie.state().note, /Nothing was recorded/);

  const denied = rig();
  denied.walkie.press();
  denied.mic.reject(new Error("Microphone permission was denied."));
  await tick();
  assert.equal(denied.phase(), "idle");
  assert.match(denied.walkie.state().note, /denied/);
});

test("discard throws the recording away", async () => {
  const r = rig();
  await r.hold(100);
  r.walkie.discard();
  assert.ok(r.log.includes("cancel"));
  assert.equal(r.phase(), "idle");
  assert.deepEqual(r.sent, []);
});

test("outbox failures: transient keeps waiting, refused gives up", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "a" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: false, kind: "transient", reason: "no answer from the hub" });
  assert.equal(r.phase(), "sending");
  assert.match(r.walkie.state().note, /will try again/);
  r.walkie.settled({ clientId: "other", ok: false, kind: "refused", reason: "x" });
  assert.equal(r.phase(), "sending", "another message's outcome is not ours");
  r.walkie.settled({ clientId: "c1", ok: false, kind: "refused", reason: "message too long" });
  assert.equal(r.phase(), "idle");
  assert.match(r.walkie.state().note, /Not sent: message too long/);
});

test("a reply the browser holds back waits for a tap", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "a" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 1 });
  r.walkie.messages([own(1), agent(2)]);
  r.walkie.speech({ id: 2, phase: "blocked", owner: "owner|stoat" });
  assert.equal(r.phase(), "blocked");
  r.log.length = 0;
  r.walkie.press();
  assert.deepEqual(r.log, ["resume"]);
  r.walkie.speech({ id: 2, phase: "playing", owner: "owner|stoat" });
  assert.equal(r.phase(), "speaking");
});

test("several replies play in turn without dropping to idle between them", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "a" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 1 });
  r.walkie.messages([own(1), agent(2), agent(3)]);
  assert.deepEqual(r.spoken, [2, 3]);
  r.walkie.speech({ id: 2, phase: "playing", owner: "owner|stoat" });
  r.walkie.speech({ id: null, phase: "idle", owner: null });
  r.walkie.speech({ id: 3, phase: "loading", owner: "owner|stoat" });
  assert.equal(r.phase(), "speaking");
  // Another conversation's audio does not count as ours.
  r.walkie.speech({ id: 3, phase: "playing", owner: "owner|otter" });
  assert.equal(r.phase(), "idle");
});

test("the hub's row for our message settles it, whichever tab sent it", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "go" }); await tick();
  assert.equal(r.phase(), "sending");
  // Another tab sent it: no settle here, but the row arrives with our client id.
  r.walkie.messages([{ ...own(7, "go"), client_id: "other", status: "delivered" }]);
  assert.equal(r.phase(), "sending", "someone else's message is not ours");
  r.walkie.messages([{ ...own(7, "go"), client_id: "c1", status: "pending" }]);
  assert.equal(r.phase(), "sending", "not delivered yet");
  r.walkie.messages([{ ...own(7, "go"), client_id: "c1", status: "delivered" }, agent(8)]);
  assert.deepEqual(r.spoken, [8]);
});

test("leaving while the stop is still under way keeps the recording that was sent", async () => {
  const r = rig();
  let release;
  r.recording.stop = () => { r.log.push("stop"); return new Promise(resolve => { release = resolve; }); };
  r.walkie.press(); r.mic.resolve(); await tick();
  r.clock += HOLD_MS + 100;
  r.walkie.release(); await tick();
  assert.equal(r.phase(), "transcribing");
  r.walkie.exit();
  assert.equal(r.log.includes("cancel"), false);
  release(new Blob(["late"]));
  assert.equal((await r.sent[0]).size, 4);
});

test("a recording that ends by itself is dropped, and the next press starts afresh", async () => {
  const r = rig();
  r.walkie.press(); r.mic.resolve(); await tick();
  r.fail("Recording failed. Nothing was sent.");
  assert.equal(r.phase(), "idle");
  assert.match(r.walkie.state().note, /Nothing was sent/);
  r.walkie.press();
  assert.equal(r.phase(), "starting", "a new recording, not a stop of the dead one");
  r.mic.resolve(); await tick();
  assert.equal(r.phase(), "listening");
  assert.deepEqual(r.sent, []);
  // Failing before the recording reached the machine.
  const early = rig();
  early.walkie.press();
  early.fail("Recording failed. Nothing was sent.");
  early.mic.resolve(); await tick();
  assert.equal(early.phase(), "idle");
  assert.ok(early.log.includes("cancel"));
});

test("a new reply keeps a blocked reply blocked", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "a" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 1 });
  r.walkie.messages([own(1), agent(2)]);
  r.walkie.speech({ id: 2, phase: "blocked", owner: "owner|stoat" });
  r.walkie.messages([own(1), agent(2), agent(3)]);
  assert.equal(r.phase(), "blocked");
  assert.deepEqual(r.spoken, [2, 3]);
});

test("a message this tab saw fail, then another tab delivered, settles from the hub's row", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "go" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: false, kind: "offline", reason: "offline" });
  assert.equal(r.phase(), "idle");
  assert.match(r.walkie.state().note, /Not sent: offline/);
  r.walkie.messages([{ ...own(40, "go"), client_id: "c1", status: "failed" }]);
  assert.match(r.walkie.state().note, /Not sent/, "still failed on the hub");
  r.walkie.messages([{ ...own(40, "go"), client_id: "c1", status: "delivered" }]);
  assert.equal(r.phase(), "waiting");
  assert.equal(r.walkie.state().note, "", "the stale failure note is gone");
  r.walkie.messages([{ ...own(40, "go"), client_id: "c1", status: "delivered" }, agent(41)]);
  assert.deepEqual(r.spoken, [41]);
});

test("another tab's unknown outcome settles too, with a note", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "go" }); await tick();
  r.walkie.messages([{ ...own(40, "go"), client_id: "c1", status: "unknown" }]);
  assert.equal(r.phase(), "waiting");
  assert.match(r.walkie.state().note, /Outcome unknown/);
  r.walkie.messages([{ ...own(40, "go"), client_id: "c1", status: "unknown" }, agent(41)]);
  assert.deepEqual(r.spoken, [41]);
});

test("a held message waits for the agent, then its reply is read", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "go" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "held", reason: "held: stoat is restarting", messageId: 50 });
  assert.equal(r.phase(), "waiting");
  assert.match(r.walkie.state().note, /Waiting: held: stoat is restarting/);
  r.walkie.messages([{ ...own(50, "go"), client_id: "c1", status: "delivered", ts: 1, typed_at: 2 }, { ...agent(51), ts: 3 }]);
  assert.deepEqual(r.spoken, [51]);
});

test("nothing the agent says while our message is held is its reply", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "go" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "held", reason: "held: stoat is restarting", messageId: 3 });
  r.walkie.messages([{ ...own(3, "go"), client_id: "c1", status: "held", ts: 100 }, { ...agent(4), ts: 101 }]);
  assert.deepEqual(r.spoken, []);
  assert.equal(r.phase(), "waiting");
  // Typed at 102: message 4 came before it, 5 after.
  r.walkie.messages([{ ...own(3, "go"), client_id: "c1", status: "delivered", ts: 100, typed_at: 102 },
    { ...agent(4), ts: 101 }, { ...agent(5), ts: 103 }]);
  assert.deepEqual(r.spoken, [5]);
});

for (const [why, row] of [["still being typed", { status: "pending", typed_at: 100 }], ["failed", { status: "failed" }], ["missing", null]]) {
  test(`after a hold, nothing is a reply while our message is ${why}`, async () => {
    const r = rig();
    await r.hold();
    r.words({ text: "go" }); await tick();
    r.walkie.settled({ clientId: "c1", ok: true, status: "held", messageId: 3 });
    const list = [{ ...agent(4), ts: 101 }];
    if (row) list.unshift({ ...own(3, "go"), client_id: "c1", ts: 99, ...row });
    r.walkie.messages(list);
    assert.deepEqual(r.spoken, []);
    if (why === "failed") assert.match(r.walkie.state().note, /Not delivered/);
  });
}

test("a cancelled message ends the wait without a reply", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "go" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "held", messageId: 3 });
  r.walkie.messages([{ ...own(3, "go"), client_id: "c1", status: "cancelled", ts: 100 }, { ...agent(4), ts: 101 }]);
  assert.deepEqual(r.spoken, []);
  assert.equal(r.phase(), "idle");
  assert.match(r.walkie.state().note, /Cancelled/);
});

test("another tab's held message settles too, as waiting", async () => {
  const r = rig();
  await r.hold();
  r.words({ text: "go" }); await tick();
  r.walkie.messages([{ ...own(60, "go"), client_id: "c1", status: "held" }]);
  assert.equal(r.phase(), "waiting");
  assert.match(r.walkie.state().note, /Waiting/);
});

test("discard while the mic is opening calls it off; a later press opens a new one", async () => {
  const r = rig();
  r.walkie.press();
  const first = r.signal;
  r.walkie.discard();
  assert.equal(first.aborted, true);
  r.mic.reject(new Error("called off")); await tick();
  assert.equal(r.walkie.state().note, "Recording discarded. Nothing sent.");
  r.walkie.press();
  assert.equal(r.signal.aborted, false);
  r.mic.resolve(); await tick();
  assert.equal(r.phase(), "listening");
  r.walkie.exit();
  assert.equal(r.signal.aborted, false, "an open recording is cancelled, not called off");
  assert.ok(r.log.includes("cancel"));
});

test("a summary can be read in full, until the owner talks or another reply plays", async () => {
  const r = rig();
  const playing = (id, brief, phase = "playing") => r.walkie.speech({ id, phase, owner: "owner|stoat", brief });
  const idle = () => r.walkie.speech({ id: null, phase: "idle", owner: null, brief: true });
  await r.hold(); r.words({ text: "status?" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 3 });
  r.walkie.messages([own(3), agent(4), agent(5)]);
  playing(4, false, "loading");
  assert.equal(r.walkie.state().summary, null);
  r.walkie.readFull();
  assert.ok(!r.log.some(l => l.startsWith("full")), "no summary, nothing to read in full");
  playing(4, true);
  assert.equal(r.walkie.state().summary.id, 4);
  r.walkie.readFull();
  assert.equal(r.log.at(-1), "full:4");
  playing(4, false);
  assert.equal(r.walkie.state().summary, null, "the full text is playing");
  playing(5, true); idle();
  assert.equal(r.walkie.state().summary.id, 5, "still offered once the summary is over");
  // Someone else's sound does not touch it.
  r.walkie.speech({ id: 9, phase: "playing", owner: "other", brief: false });
  assert.equal(r.walkie.state().summary.id, 5);
  r.walkie.press();
  assert.equal(r.walkie.state().summary, null, "talking again drops it");
  r.walkie.readFull();
  assert.equal(r.log.filter(l => l.startsWith("full")).length, 1);
});

test("text and summary mark belong to the reply being read; the newest shows otherwise", async () => {
  const r = rig();
  const plays = (id, phase = "playing", brief = true) => r.walkie.speech({ id, phase, owner: "owner|stoat", brief });
  const shows = () => { const s = r.walkie.state(); return [s.reply?.id ?? null, s.more, s.summary?.id ?? null]; };
  await r.hold(); r.words({ text: "status?" }); await tick();
  r.walkie.settled({ clientId: "c1", ok: true, status: "delivered", messageId: 3 });
  r.walkie.messages([own(3), agent(4), agent(5)]);
  plays(4);
  assert.deepEqual(shows(), [4, 1, 4]);
  r.walkie.messages([own(3), agent(4), agent(5), agent(6)]);
  assert.deepEqual(shows(), [4, 2, 4], "a new reply waits its turn");
  plays(4, "loading", false);
  assert.deepEqual(shows(), [4, 2, null], "read in full: still this one");
  plays(5, "blocked", false);
  assert.deepEqual(shows(), [5, 1, null]);
  plays(6);
  assert.deepEqual(shows(), [6, 0, 6]);
  r.walkie.speech({ id: null, phase: "idle", owner: null, brief: true });
  assert.deepEqual(shows(), [6, 0, 6]);
  plays(5);
  r.walkie.speech({ id: 9, phase: "playing", owner: "other", brief: false });
  assert.deepEqual(shows(), [6, 0, null], "no offer for a reply that is not on screen");
  plays(5);
  r.walkie.press();
  assert.deepEqual(shows(), [6, 0, null], "talking shows the newest");
});
