import assert from "node:assert/strict";
import { test } from "node:test";
import { fitFont, fitRows } from "../src/terminal-fit.js";

test("the font shrinks until a whole row fits, and no further than 9px", () => {
  assert.equal(fitFont({ width: 300, font: 12, room: 330, base: 12 }), 12);
  assert.equal(fitFont({ width: 400, font: 12, room: 330, base: 12 }), 9.9);
  assert.equal(fitFont({ width: 980, font: 12, room: 330, base: 12 }), 9);
  // Measured while already small: the same answer.
  assert.equal(fitFont({ width: 330, font: 9.9, room: 330, base: 12 }), 9.9);
  assert.equal(fitFont({ width: 0, font: 12, room: 330, base: 12 }), 12);
});

test("the height stays through small changes and follows large ones", () => {
  const first = fitRows(8, null);
  assert.equal(first, 10);
  for (const rows of [9, 10, 7, 5, 3]) assert.equal(fitRows(rows, first), first);
  assert.equal(fitRows(11, first), 13);
  assert.equal(fitRows(2, first), 4);
});
