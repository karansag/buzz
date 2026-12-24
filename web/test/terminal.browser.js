// The terminal panel: a one-line header, rows drawn as in the pane, and a
// height that fits them, on phones and on a desktop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch } from "./fixtures/browser.js";
import { openMocked } from "./fixtures/page.js";

let browser, base;
launch(started => ({ browser, base } = started));

// A small agy pane: rules as wide as the pane, a prompt, a footer.
const screen = (columns, extra = 0) => [
  "  Checked the sample numbers.",
  ...Array.from({ length: extra }, (_, i) => `  line ${i}`), "",
  "─".repeat(columns), "> /help", "─".repeat(columns),
  "Example Model · medium".padStart(columns), "ctx [██████░░░░] 63.0% (330k / 1.0M)", "", "",
].join("\n");

async function terminal(width, height, text, { touch = width < 1000 } = {}) {
  const opened = await openMocked(browser, width, height, touch);
  const { page } = opened;
  const pane = { text };
  await page.route("**/api/peek/**", r => r.fulfill({ json: { pane_label: "agents:0.0", error: null, text: pane.text } }));
  await page.goto(base + "#/agent/stoat");
  await page.locator(".agent-controls").getByRole("button", { name: "terminal", exact: true }).click();
  await page.locator(".scope pre", { hasText: "Checked the sample" }).waitFor();
  return { ...opened, pane };
}

const measure = page => page.evaluate(() => {
  const pre = document.querySelector(".scope pre");
  const css = getComputedStyle(pre);
  const bar = document.querySelector(".scope .bar");
  const middles = [...bar.children].map(e => e.getBoundingClientRect()).filter(r => r.width).map(r => r.top + r.height / 2);
  const line = parseFloat(css.lineHeight);
  const input = document.querySelector(".terminal-input input");
  const canvas = document.createElement("canvas").getContext("2d");
  canvas.font = getComputedStyle(input).font;
  return {
    page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    font: parseFloat(css.fontSize), height: pre.offsetHeight, sideways: pre.scrollWidth - pre.clientWidth,
    rows: Math.round(pre.firstElementChild.getBoundingClientRect().height / line),
    empty: (pre.clientHeight - pre.firstElementChild.getBoundingClientRect().height) / line,
    bar: bar.offsetHeight, barOverflow: bar.scrollWidth - bar.clientWidth, spread: Math.max(...middles) - Math.min(...middles),
    hint: input.clientWidth - canvas.measureText(input.placeholder).width,
  };
});

for (const [width, height] of [[390, 844], [320, 640], [1280, 900]]) {
  test(`a 56-column pane at ${width}px: one header line, whole rows, no large empty area`, async () => {
    const { page, errors } = await terminal(width, height, screen(56));
    try {
      const m = await measure(page);
      assert.equal(m.page, 0);
      assert.equal(m.rows, 7, "no row wraps");
      assert.ok(m.empty < 5, `${m.empty} empty rows`);
      assert.ok(m.bar <= 48 && m.barOverflow <= 0 && m.spread < 6, JSON.stringify(m));
      assert.ok(m.hint >= 0, `placeholder cut off by ${-m.hint}px`);
      assert.equal(await page.locator(".scope kbd").isVisible(), width > 1000);
      if (width === 390) assert.ok(m.sideways <= 0 && m.font < 12, JSON.stringify(m));
      if (width === 320) assert.ok(m.sideways > 0 && m.font === 9, JSON.stringify(m));
      if (width === 1280) assert.ok(m.sideways <= 0 && m.font === 12, JSON.stringify(m));
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("a 136-column pane on a phone scrolls sideways inside the panel, and in full view", async () => {
  const { page, errors } = await terminal(390, 844, screen(136, 60));
  try {
    for (const full of [false, true]) {
      if (full) await page.locator(".scope-full").click();
      await page.waitForFunction(on => !!document.querySelector(".scope.full") === on, full);
      const m = await measure(page);
      assert.equal(m.page, 0);
      assert.equal(m.rows, 67);
      assert.equal(m.font, 9);
      assert.ok(m.bar <= 48 && m.barOverflow <= 0, JSON.stringify(m));
      assert.ok(full ? m.height > 500 : m.height <= 380, JSON.stringify(m));
      const [left, bottom] = await page.locator(".scope pre").evaluate(e => {
        e.scrollLeft = 80;
        return [e.scrollLeft, e.scrollHeight - e.clientHeight - e.scrollTop];
      });
      assert.equal(left, 80);
      assert.ok(bottom <= 2, `shows the last rows, not ${bottom}px above`);
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a few rows more or less do not move the page; a large change does", async () => {
  const { page, pane } = await terminal(390, 844, screen(56, 3));
  try {
    const next = async extra => {
      pane.text = screen(56, extra).replace("sample", `sample ${extra}`);
      await page.locator(".scope pre", { hasText: `sample ${extra}` }).waitFor({ timeout: 10000 });
      return (await measure(page)).height;
    };
    const first = (await measure(page)).height;
    assert.equal(await next(5), first);
    assert.equal(await next(0), first);
    assert.ok(await next(12) > first);
  } finally { await page.close(); }
});

for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`the shortcut brings the whole panel into view at ${width}x${height}, with its input line`, async () => {
    const { page } = await openMocked(browser, width, height, width < 1000);
    await page.route("**/api/peek/**", async r => {
      await new Promise(resolve => setTimeout(resolve, 150)); // the panel opens before its text arrives
      await r.fulfill({ json: { pane_label: "agents:0.0", error: null, text: screen(80, 34) } });
    });
    try {
      await page.goto(base + "#/agent/stoat");
      await page.locator(".agent-controls").getByRole("button", { name: "terminal", exact: true }).waitFor();
      await page.keyboard.press("Control+Shift+Y");
      await page.locator(".scope pre", { hasText: "Checked the sample" }).waitFor();
      await page.waitForFunction(() => {
        const box = document.querySelector(".scope").getBoundingClientRect();
        return box.height > 300 && box.bottom <= innerHeight + 1;
      }, null, { timeout: 5000 });
    } finally { await page.close(); }
  });
}

test("the last row stays in sight when the size changes without a new capture", async () => {
  const { page } = await openMocked(browser, 390, 844);
  let captures = 0;
  await page.route("**/api/peek/**", r => (captures++
    ? new Promise(() => {}) // no answer: only the first capture arrives
    : r.fulfill({ json: { pane_label: "agents:0.0", error: null, text: screen(100, 73) } })));
  const pre = page.locator(".scope pre");
  const fromEnd = () => pre.evaluate(async e => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    return e.scrollHeight - e.clientHeight - e.scrollTop;
  });
  try {
    await page.goto(base + "#/agent/stoat");
    await page.locator(".agent-controls").getByRole("button", { name: "terminal", exact: true }).click();
    await page.locator(".scope pre", { hasText: "Checked the sample" }).waitFor();
    const steps = {
      "at first": async () => {},
      "full view": () => page.locator(".scope-full").click(),
      "back from full view": () => page.locator(".scope-full").click(),
      "landscape": () => page.setViewportSize({ width: 844, height: 390 }),
      "portrait again": () => page.setViewportSize({ width: 390, height: 844 }),
    };
    for (const [name, step] of Object.entries(steps)) {
      await step();
      assert.ok(await fromEnd() <= 2, `${name}: ${await fromEnd()}px above the last row`);
    }
    // Someone who reads further up stays there.
    await pre.evaluate(e => { e.scrollTop = 100; });
    await fromEnd();
    await page.setViewportSize({ width: 844, height: 390 });
    assert.ok(await fromEnd() > 100);
  } finally { await page.close(); }
});
