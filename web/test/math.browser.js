// LaTeX math in messages, on the built page: loading, layout, copying.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch } from "./fixtures/browser.js";
import { threadPart } from "./fixtures/mobile-state.js";
import { openMocked } from "./fixtures/page.js";

let browser, base;
launch(started => ({ browser, base } = started));

const WIDE = "\\sum_{i=1}^{n} \\left( \\alpha_i x_i + \\beta_i y_i + \\gamma_i z_i \\right) = \\int_0^1 f(t)\\,dt + \\frac{a_1 + a_2 + a_3 + a_4}{b_1 + b_2 + b_3 + b_4} + c_1 + c_2 + c_3";
const TEXT = [
  "**Two settings matter:**", "",
  "1. **The $G_{\\mathrm{spike}}$ term** stays near zero.",
  "2. We used $\\beta=0.5$, at $5 to $10 a run.", "",
  "$$", WIDE, "$$", "",
  "| case | value |", "|---|---|", "| $x_1$ | \\(\\frac{1}{3}\\) |", "",
  "Last line, with `$HOME` and $\\frac{a$.",
].join("\n");

async function chat(width, height, content, before = async () => {}) {
  const opened = await openMocked(browser, width, height, width < 800);
  const { page, state } = opened;
  state.messages.push({ id: 900, sender: "stoat", recipient: "owner", content, ts: state.now + 1, status: "delivered" });
  const asked = [];
  page.on("request", r => { if (/katex/i.test(r.url())) asked.push(new URL(r.url()).pathname); });
  await before(page, state);
  await page.goto(base + "#/agent/stoat");
  const body = page.locator('[data-message-id="900"] .bubble > .md');
  await body.waitFor();
  return { ...opened, asked, body };
}

for (const [width, height] of [[390, 840], [1280, 900]]) {
  test(`a message with math at ${width}x${height}: laid out, wide formulas scroll inside it`, async () => {
    const { page, errors, body, asked } = await chat(width, height, TEXT);
    try {
      await body.locator(".katex").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await body.locator(".math").count(), 5);
      assert.equal(await body.locator("li strong .math .katex").count(), 1);
      assert.equal(await body.locator("td .math .katex").count(), 2);
      assert.equal(await body.locator(".tex").textContent(), "$\\frac{a$");
      assert.match(await body.innerText(), /at \$5 to \$10 a run/);
      assert.ok(asked.some(path => path.endsWith("/KaTeX_Math-Italic.woff2")), asked.join());
      assert.equal(await page.evaluate(() => document.fonts.check("16px KaTeX_Math")), true);
      const box = await page.evaluate(() => {
        const md = document.querySelector('[data-message-id="900"] .bubble > .md');
        const wide = md.querySelector(".math.display");
        return {
          page: document.documentElement.scrollWidth, window: document.documentElement.clientWidth,
          md: [md.scrollWidth, md.clientWidth, md.scrollHeight, md.clientHeight],
          wide: [wide.scrollWidth, wide.clientWidth, wide.scrollHeight, wide.clientHeight],
          // List numbers hang out to the left of the list's own box.
          room: md.querySelector("ol").getBoundingClientRect().left - md.getBoundingClientRect().left,
          inside: wide.getBoundingClientRect().right <= md.getBoundingClientRect().right + 1,
        };
      });
      assert.equal(box.page, box.window);
      assert.equal(box.md[0], box.md[1], "the text itself does not scroll");
      assert.ok(box.md[2] <= box.md[3] + 1, `cut off: ${box.md}`);
      assert.ok(box.wide[2] <= box.wide[3] + 1, `formula cut off: ${box.wide}`);
      assert.ok(box.inside);
      assert.ok(box.room >= 9, `list numbers cut off: ${box.room}`);
      if (width < 800) {
        assert.ok(box.wide[0] > box.wide[1] + 20, `should scroll: ${box.wide}`);
        const moved = await body.locator(".math.display").evaluate(el => { el.scrollLeft = 50; return el.scrollLeft; });
        assert.equal(moved, 50);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("a long piece of math in the text does not widen the page on a phone", async () => {
  const { page, body } = await chat(390, 840, `So $\\text{${"a_very_long_name_".replaceAll("_", "\\_").repeat(6)}}$ here, and $\\hspace{-900em}x$.`);
  try {
    await body.locator(".katex").first().waitFor();
    const [wide, own, content] = await page.evaluate(() => {
      const md = document.querySelector('[data-message-id="900"] .bubble > .md');
      return [document.documentElement.scrollWidth - document.documentElement.clientWidth, md.clientWidth, md.scrollWidth];
    });
    assert.equal(wide, 0);
    assert.ok(content > own);
  } finally { await page.close(); }
});

test("KaTeX loads with the first message that has math, once", async () => {
  const { page, state, asked, body } = await chat(390, 840, "Costs $5 and $10, in $HOME.");
  try {
    await page.waitForTimeout(300);
    assert.deepEqual(asked, []);
    const id = 901;
    state.messages.push({ id, sender: "stoat", recipient: "owner", content: "Now $x_1$ and $x_2$.", ts: state.now + 2, status: "delivered" });
    await page.locator(`[data-message-id="${id}"] .math`).first().waitFor({ timeout: 15000 });
    assert.equal(asked.filter(path => path.endsWith("/katex.js")).length, 1);
    assert.equal(asked.filter(path => path.endsWith("/katex.css")).length, 1);
    assert.equal(await body.locator(".math, .tex").count(), 0);
    const scripts = await page.evaluate(() => performance.getEntriesByType("resource").filter(r => /portal\.js/.test(r.name)).length);
    assert.equal(scripts, 1);
  } finally { await page.close(); }
});

test("while KaTeX cannot load, a formula shows as its source", async () => {
  const { page, body, errors } = await chat(390, 840, "Now $x_1$.", p => p.route("**/katex.js", r => r.abort()));
  try {
    await body.locator(".tex").waitFor();
    await page.waitForTimeout(300);
    assert.equal(await body.innerText(), "Now $x_1$.");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const file of ["katex.js", "katex.css"]) {
  test(`after a failed load of ${file}, the formula appears by itself, with its layout`, async () => {
    let tries = 0;
    const { page, body } = await chat(390, 840, "Now $\\frac{1}{x_1}$.", async p => {
      await p.route(`**/${file}`, r => (++tries <= 2 ? r.abort() : r.continue()));
      await p.clock.install();
    });
    try {
      await body.locator(".tex").waitFor();
      for (let i = 0; i < 40 && !await body.locator(".katex").count(); i++) {
        await page.clock.runFor(2000);
        await page.waitForTimeout(50); // for the network, which has its own clock
      }
      assert.equal(await body.locator(".math .katex").count(), 1);
      assert.equal(tries, 3);
      // katex.css hides the MathML copy; without it the formula shows twice.
      assert.equal(await body.locator(".katex-mathml").evaluate(e => getComputedStyle(e).position), "absolute");
      assert.equal(await page.locator('link[href*="katex.css"]').count(), 1);
    } finally { await page.close(); }
  });
}

test("copied text and a reply quote have the LaTeX source", async () => {
  const { page, body } = await chat(1280, 900, "First $\\beta=0.5$ here.\n\n$$\nx^2\n$$\n\n- one\n- two $n$");
  try {
    await body.locator(".katex").first().waitFor();
    const copy = (from, to) => page.evaluate(([a, b]) => {
      const md = document.querySelector('[data-message-id="900"] .bubble > .md');
      const pick = path => path.split(" ").reduce((node, step) => (step === "$" ? node.querySelector(".katex-html .mord") : node.children[step]), md);
      const range = document.createRange();
      range.setStart(pick(a), 0);
      range.setEnd(pick(b), pick(b).childNodes.length);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      const data = new DataTransfer();
      const event = new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true });
      md.dispatchEvent(event);
      return [event.defaultPrevented, data.getData("text/plain"), data.getData("text/html")];
    }, [from, to]);
    const [taken, text, markup] = await copy("0", "2");
    assert.equal(taken, true);
    assert.equal(text.trim().replace(/\n+/g, "\n"), "First $\\beta=0.5$ here.\n$$\nx^2\n$$\none\ntwo $n$");
    assert.doesNotMatch(markup, /katex/);
    // From the middle of a formula: the whole formula.
    assert.equal((await copy("0 $", "0"))[1].trim(), "$\\beta=0.5$ here.");
    // No formula: the browser copies it as always.
    assert.equal((await copy("2 0", "2 0"))[0], false);
    assert.equal(await page.evaluate(() => document.querySelectorAll("body > div:not(#app)").length), 0);
  } finally { await page.close(); }
});

test("a search marks a formula as a whole and leaves its layout alone", async () => {
  const { page, body } = await chat(1280, 900, "The beta value: $\\beta=0.5$ and $x$.");
  try {
    await body.locator(".katex").first().waitFor();
    const before = await body.locator(".math").first().innerHTML();
    await page.route("**/messages/search?*", r => r.fulfill({ json: { total: 1, terms: ["beta"], matches: [{ id: 900, ts: 1, sender: "stoat", snippet: "beta" }] } }));
    await page.keyboard.press("Control+f");
    await page.getByRole("searchbox", { name: "Search conversation history" }).fill("beta");
    await body.locator("mark").first().waitFor();
    assert.equal(await body.locator("mark").count(), 1);
    assert.equal(await body.locator(".math.conversation-match").count(), 1);
    assert.equal(await body.locator(".math").first().innerHTML(), before);
  } finally { await page.close(); }
});

test("task comments render math too", async () => {
  const { page, state } = await openMocked(browser, 390, 840);
  const comment = { id: 5, task_id: 73, author: "stoat", kind: "comment", body: "Bound: $O(n^2)$", created_at: state.now, attachments: [] };
  await page.route("**/tasks/73/comments?*", r => r.fulfill({ json: threadPart([comment], new URL(r.request().url()).searchParams) }));
  try {
    await page.goto(base + "#/tasks");
    await page.getByText("Make the dashboard mobile friendly").first().click();
    await page.locator(".task-comment .katex").waitFor();
  } finally { await page.close(); }
});
