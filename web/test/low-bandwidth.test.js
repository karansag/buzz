import assert from "node:assert/strict";
import { test } from "node:test";
import { LOW_POLL_MS, lowBandwidthFrom, pollMs } from "../src/low-bandwidth.js";
import { POLL_MS } from "../src/shared.js";

test("the owner's choice wins; without one, Save-Data decides", () => {
  assert.equal(lowBandwidthFrom(null, undefined), false);
  assert.equal(lowBandwidthFrom(null, false), false);
  assert.equal(lowBandwidthFrom(null, true), true);
  assert.equal(lowBandwidthFrom("0", true), false);
  assert.equal(lowBandwidthFrom("1", false), true);
  assert.equal(lowBandwidthFrom("junk", true), true);
});

test("low-bandwidth mode polls every 10 s instead of 2 s", () => {
  assert.equal(pollMs(false), POLL_MS);
  assert.equal(POLL_MS, 2000);
  assert.equal(pollMs(true), LOW_POLL_MS);
  assert.equal(LOW_POLL_MS, 10000);
});

test("the hub's clock bound is the tightest recent reply", async () => {
  const { hubAheadAtMost, noteHubClock } = await import("../src/hub-clock.js");
  const real = Date.now;
  let clock = 1_000_000; // ms
  try {
    Date.now = () => clock;
    assert.equal(hubAheadAtMost(), 0); // nothing seen yet
    // A slow reply: sent 1.3 s before the hub stamped it (hub clock = ours).
    noteHubClock(1000, 998_700);
    assert.ok(Math.abs(hubAheadAtMost() - 1.3) < 1e-9);
    // A fast one later tightens the bound.
    clock = 1_002_000;
    noteHubClock(1002, 1_001_980);
    assert.ok(Math.abs(hubAheadAtMost() - 0.02) < 1e-9);
    noteHubClock(undefined, 1_001_990); // a reply without a time changes nothing
    assert.ok(Math.abs(hubAheadAtMost() - 0.02) < 1e-9);
    // Eleven quiet minutes (304s carry no time): the newest reply still counts.
    clock = 1_002_000 + 11 * 60 * 1000;
    assert.ok(Math.abs(hubAheadAtMost() - 0.02) < 1e-9);
    // Old replies stop counting: after the hub's clock moves 30 s ahead,
    // only recent replies give the bound.
    noteHubClock(clock / 1000 + 30, clock - 50);
    assert.ok(Math.abs(hubAheadAtMost() - 30.05) < 1e-9);
    // And a long-idle offset of +300 s is kept, not dropped to 0.
    noteHubClock(clock / 1000 + 300, clock - 50);
    clock += 60 * 60 * 1000;
    assert.ok(Math.abs(hubAheadAtMost() - 300.05) < 1e-9);
  } finally { Date.now = real; }
});
