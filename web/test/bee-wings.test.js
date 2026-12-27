import test from "node:test";
import assert from "node:assert/strict";
import { BEES, drawing, HARNESSES } from "../src/bees.js";
import { machineColor } from "../src/machines.js";

// The bee faces right: head at x=44, tail at x=7. A wing tilted the other way
// puts its outer end over the head, which reads as a fish tail on the wrong
// end. These checks pin the sweep direction rather than the exact numbers.
const HEAD_X = 44;

function ellipses(art) {
  return [...art.matchAll(/<ellipse ([^>]+)>/g)].map(([, attrs]) =>
    Object.fromEntries([...attrs.matchAll(/([a-z]+)="([^"]+)"/g)].map(([, k, v]) => [k, v])));
}

// The two ends of a wing ellipse's long axis, from `rotate(deg cx cy)`.
function tips({ transform, rx }) {
  const match = /^rotate\((-?[\d.]+) (-?[\d.]+) (-?[\d.]+)\)$/.exec(transform);
  assert.ok(match, `wing transform ${transform} is not a plain rotate(deg cx cy)`);
  const [deg, cx, cy] = match.slice(1).map(Number);
  const rad = deg * Math.PI / 180;
  const dx = Number(rx) * Math.cos(rad);
  const dy = Number(rx) * Math.sin(rad);
  // The outer end is the one furthest from the body's centre line at y=23.
  const ends = [[cx - dx, cy - dy], [cx + dx, cy + dy]];
  ends.sort((a, b) => Math.abs(b[1] - 23) - Math.abs(a[1] - 23));
  return { cx, cy, outer: ends[0] };
}

test("each bee wing tilts back toward the tail", () => {
  const wings = ellipses(drawing(1, "pi", "linux", "linux"))
    .filter(e => e.transform);
  assert.equal(wings.length, 2, "expected a top wing and a bottom wing");

  for (const wing of wings) {
    const { cx, cy, outer } = tips(wing);
    assert.notEqual(cy, 23, "wings sit above and below the body's centre line");
    assert.ok(outer[0] < cx, `wing tip x=${outer[0].toFixed(1)} is forward of its anchor x=${cx}`);
    assert.ok(
      Math.abs(outer[0] - HEAD_X) > Math.abs(cx - HEAD_X),
      "the wing tip must sit further from the head than the wing's anchor",
    );
  }
});

test("the default gives both wings to the machine and the body to the harness", () => {
  const [top, bottom, body] = ellipses(drawing(1, "codex", "other", "hub"));
  assert.equal(body.fill, "#56b4e9");
  assert.equal(top.fill, machineColor("other"));
  assert.equal(bottom.fill, top.fill);
});

test("each design distinguishes all five harnesses without colour and handles unknown agents", () => {
  for (const [n] of BEES) {
    const art = Object.keys(HARNESSES).map(h => drawing(n, h, "hub", "hub", false, false));
    assert.equal(new Set(art.map(s => s.replace(/bee-body-\d+/g, "body").replace(/#[a-f0-9]{6}/gi, ""))).size, 6, String(n));
    for (const flavor of [...Object.keys(HARNESSES), "constructor", "__proto__", "<svg onload=x>"]) {
      for (const node of ["hub", "raspberrypi", "karans-mbp", "<script>"]) {
        const s = drawing(n, flavor, node, "hub", true, "oops");
        assert.ok(s.includes("<"));
        assert.doesNotMatch(s, /undefined|NaN|onload|script|oops/);
      }
    }
  }
});
