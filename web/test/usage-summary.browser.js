// The dashboard reads fixtures through the same owner-only route as the hub.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { preview } from "vite";
import { chromium } from "playwright";
import { fixture, mock } from "./fixtures/mobile-state.js";

let browser, server, base;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
  base = `http://127.0.0.1:${server.httpServer.address().port}/portal.html`;
  browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });
});
after(async () => {
  await browser?.close();
  if (server) await new Promise(resolve => server.httpServer.close(resolve));
});

const providers = [
  { id: "anthropic", label: "Anthropic", percent: 6, resets_at: "2099-12-03T10:00:00Z", severity: "normal" },
  { id: "openai", label: "OpenAI", percent: 82, resets_at: null, severity: "warning" },
  { id: "google", label: "Google", percent: 99, resets_at: null, severity: "critical" },
];

async function setup(width, initial, tabs = ["usage"]) {
  const mobile = width < 500;
  const page = await browser.newPage({
    viewport: { width, height: 800 }, isMobile: mobile, hasTouch: mobile,
    locale: "en-US", timezoneId: "America/New_York",
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const state = fixture();
  state.tabs = tabs;
  let response = initial, calls = 0;
  await mock(page, state);
  await page.route("**/api/usage-summary", route => {
    calls++;
    if (!response) return route.abort();
    return route.fulfill({ json: response });
  });
  await page.route("**/tabs/usage/", route => route.fulfill({
    contentType: "text/html", body: "<!doctype html><h1>Usage details</h1>",
  }));
  return { page, errors, change: next => { response = next; }, calls: () => calls };
}

for (const width of [320, 390, 1280]) {
  test(`weekly usage is compact, ordered and links to details at ${width}px`, async () => {
    const compact = width < 500;
    const rows = compact ? [{ ...providers[0], percent: 100, severity: "critical" }, ...providers.slice(1)] : providers;
    const { page, errors } = await setup(width, { providers: rows });
    try {
      await page.goto(base + "#/");
      const strip = page.locator("header.top .usage-summary");
      await strip.waitFor();
      assert.equal(await strip.getAttribute("href"), "#/tab/usage");
      assert.deepEqual(await strip.locator(".usage-provider-label").allTextContents(), ["Anthropic", "OpenAI", "Google"]);
      assert.deepEqual(await strip.locator(".usage-percent").allTextContents(), [compact ? "100%" : "6%", "82%", "99%"]);
      assert.match(await strip.locator(".usage-provider").first().getAttribute("title"), /Anthropic (6|100)% used.*resets Thu,? 05:00/);
      assert.equal(await strip.locator(".warning .usage-fill").evaluate(e => e.style.width), "82%");
      assert.equal(await strip.locator(".critical .usage-fill").last().evaluate(e => e.style.width), "99%");
      assert.equal(await strip.locator(".normal .usage-fill").count(), compact ? 0 : 1);
      assert.ok(await strip.locator(".usage-provider-label").evaluateAll(labels =>
        labels.every(label => label.scrollWidth <= label.clientWidth)));
      const bounds = await strip.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await strip.click();
      await page.frameLocator("iframe.tab-frame").getByRole("heading", { name: "Usage details" }).waitFor();
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const [name, initial] of [
  ["disabled", { providers: [], configured: false }],
  ["source error", { providers: [], error: "Source unavailable" }],
  ["request failure", null],
]) {
  test(`weekly usage leaves the header alone on ${name}`, async () => {
    const { page, errors, calls } = await setup(390, initial, []);
    try {
      const request = page.waitForRequest(r => r.url().endsWith("/api/usage-summary"));
      await page.goto(base + "#/");
      await (await request).response();
      await page.waitForSelector("#overview-agents .agents-panel");
      assert.equal(calls(), 1);
      assert.equal(await page.locator("header.top .usage-summary").count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("unavailable providers and stale summaries stay distinguishable without a usage tab", async () => {
  const { page, errors } = await setup(1280, {
    stale: true, providers: [providers[0], { id: "openai", label: "OpenAI", percent: null, error: "Could not read weekly usage" }],
  }, []);
  try {
    await page.goto(base + "#/");
    const strip = page.getByRole("group", { name: "Weekly usage" });
    await strip.waitFor();
    const unavailable = strip.locator(".usage-provider.unavailable");
    assert.equal(await unavailable.locator(".usage-percent").textContent(), "—");
    assert.equal(await unavailable.locator(".usage-fill").count(), 0);
    assert.match(await unavailable.getAttribute("title"), /Could not read weekly usage/);
    assert.equal(await strip.locator(".usage-stale").textContent(), "stale");
    assert.equal(await page.locator("a.usage-summary").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("weekly usage refreshes about every two minutes or upon returning to the dashboard", async () => {
  const { page, errors, change, calls } = await setup(1280, { providers });
  try {
    await page.clock.install();
    await page.goto(base + "#/");
    const strip = page.locator(".usage-summary");
    await strip.getByText("6%", { exact: true }).waitFor();
    await page.clock.fastForward(60_000);
    assert.equal(calls(), 1);
    change({ providers: [{ ...providers[0], percent: 9 }] });
    await page.clock.fastForward(61_000);
    await strip.getByText("9%", { exact: true }).waitFor();
    assert.equal(calls(), 2);
    const visibility = hidden => page.evaluate(hidden => {
      Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    await visibility(true);
    await page.clock.fastForward(120_000);
    assert.equal(calls(), 2);
    change({ providers: [{ ...providers[0], percent: 10 }] });
    await visibility(false);
    await strip.getByText("10%", { exact: true }).waitFor();
    assert.equal(calls(), 3);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// The bars, the connection, the settings and the clock.
// An hour of two digits makes the clock, and with it the status, wider.
for (const time of ["9:08:08 PM", "10:08:08 PM"]) for (const bars of [1, 3]) for (const sidebar of ["open", "closed"]) test(`${time}, ${bars} usage bar${bars > 1 ? "s" : ""}, sidebar ${sidebar}: the header's status ends the first line, or is at the left of the next one`, async () => {
  const { page, errors } = await setup(1400, { providers: providers.slice(0, bars) });
  try {
    await page.addInitScript(time => { Date.prototype.toLocaleTimeString = () => time; }, time);
    await page.emulateMedia({ reducedMotion: "reduce" }); // the sidebar's width would still be changing
    await page.goto(`${base}#/agent/stoat`);
    await page.locator(".usage-provider").nth(bars - 1).waitFor();
    if (sidebar === "closed") await page.locator(".roster-toggle").click();
    assert.equal(await page.locator("header.top .clock").textContent(), time);
    const seen = new Set();
    // Small steps where the sidebar button has room before the status: with 3 bars, 10 px of widths or less.
    for (let width = 1010; width <= 2410; width += width < 1300 ? 5 : 25) {
      await page.setViewportSize({ width, height: 844 });
      const at = await page.evaluate(() => {
        const header = document.querySelector("header.top"), status = header.querySelector(".right");
        const box = el => el.getBoundingClientRect(), own = box(status), name = box(header.querySelector("h1")), before = box(status.previousElementSibling);
        return { first: own.top < name.bottom, left: own.left - name.left, after: own.top < before.bottom ? own.left - before.right : null,
          right: box(header).right - parseFloat(getComputedStyle(header).paddingRight) - own.right, page: document.documentElement.scrollWidth };
      });
      const right = at.first ? Math.abs(at.right) <= 1 : Math.abs(at.left) <= 1 || (at.after !== null && at.after <= 23);
      assert.ok(right, `${width}px: ${JSON.stringify(at)}`);
      assert.equal(at.page, width);
      seen.add(at.first ? "first line" : at.after === null ? "its own line" : "behind the sidebar button");
    }
    assert.ok(seen.has("first line") && seen.has("its own line"), [...seen].join());
    if (sidebar === "open") assert.ok(seen.has("behind the sidebar button"));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const width of [320, 390, 1280]) {
  test(`the last Anthropic reading ages independently and disappears at reset at ${width}px`, async () => {
    const now = Date.parse("2026-12-02T17:00:00Z");
    const iso = minutes => new Date(now + minutes * 60000).toISOString();
    const { page, errors } = await setup(width, {
      providers: [{ ...providers[0], fetched_at: iso(-36), resets_at: iso(1) },
        { ...providers[1], fetched_at: iso(-14) }, providers[2]],
    });
    try {
      await page.clock.install({ time: new Date(now) });
      await page.goto(base + "#/");
      const strip = page.locator(".usage-summary");
      const first = strip.locator(".usage-provider").first();
      await first.getByText("36m ago").waitFor();
      assert.match(await first.getAttribute("title"), /6% used.*last update Wed,? 11:24/);
      assert.equal(await strip.locator(".usage-age").count(), 1);
      const box = await first.locator(".usage-age").boundingBox();
      assert.ok(box.x >= 0 && box.width > 0 && box.x + box.width <= width);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.clock.fastForward(61000);
      await first.getByText("—").waitFor();
      assert.equal(await first.locator(".usage-fill").count(), 0);
      await strip.getByText("15m ago").waitFor();
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
