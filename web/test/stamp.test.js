import test from "node:test";
import assert from "node:assert/strict";
import { stamp } from "../src/shared.js";

const at = (...parts) => new Date(...parts).getTime() / 1000;
const now = at(2026, 11, 1, 15, 0); // Dec 1 2026, 3:00 PM local time

test("a task from today shows only its time", () => {
  assert.equal(stamp(at(2026, 11, 1, 9, 5), now, "en-US").short, "09:05 AM");
});

test("an earlier day this year shows the day and time", () => {
  assert.equal(stamp(at(2026, 10, 28, 17, 14), now, "en-US").short, "Nov 28, 05:14 PM");
});

test("a task from another year shows the year", () => {
  assert.equal(stamp(at(2025, 11, 31, 23, 0), now, "en-US").short, "Dec 31, 2025, 11:00 PM");
});

test("the full form always has the date", () => {
  assert.equal(stamp(at(2026, 11, 1, 9, 5), now, "en-US").full, "Dec 1, 2026, 09:05 AM");
});
