import test from "node:test";
import assert from "node:assert/strict";
import { formatDate, stamp } from "../src/shared.js";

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

test("one formatter serves every time of a kind, and another place or kind has its own", () => {
  const Real = Intl.DateTimeFormat;
  let made = 0;
  Intl.DateTimeFormat = class extends Real { constructor(...args) { super(...args); made++; } };
  try {
    for (let i = 0; i < 50; i++) formatDate(now + i * 86400, { month: "long" }, "en-US");
    assert.equal(made, 1);
    assert.equal(formatDate(now, { month: "long" }, "de-DE"), "Dezember");
    assert.equal(formatDate(now, { month: "long" }, "en-US"), "December");
    assert.equal(made, 2);
  } finally { Intl.DateTimeFormat = Real; }
});
