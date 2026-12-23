// The idle compaction panel on the overview: it asks the hub only once
// opened, shows each harness and each skipped agent, and saves changes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, openPage } from "./fixtures/browser.js";
import { fixture, mock } from "./fixtures/mobile-state.js";
import { advanceUntil, freezeClock } from "./fixtures/page.js";

let browser, base;
launch(ready => ({ browser, base } = ready));

const VIEW = {
  settings: { enabled: false, min_tokens: 200000, idle_minutes: 54, enabled_at: null },
  harnesses: [
    { flavor: "agy", mode: "on", note: "agy 1.6.1 or newer, on this machine. Jobs started outside agy are not visible to Buzz." },
    { flavor: "codex", mode: "off", note: "off: Buzz does not compact Codex." },
    { flavor: "claude", mode: "native", note: "native: Claude Code compacts idle sessions itself, so Buzz never sends /compact." },
    { flavor: "pi", mode: "off", note: "off: Pi's /compact stops work that is running." },
  ],
  agents: [{ user_id: "galago", flavor: "claude", state: "skipped", reason: "native" },
           { user_id: "armadillo", flavor: "agy", state: "skipped", reason: "pane is 56 columns, under 80" }],
  recent: [{ id: 1, user_id: "gnu", claimed_at: 1797900000, result: "compacted", detail: null, tokens: 512000 }],
};

test("the idle compaction panel loads when opened and saves a change", async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 900 } });
  await mock(page, fixture());
  const puts = [];
  let gets = 0;
  await page.route("**/idle-compact", route => {
    if (route.request().method() === "PUT") {
      const change = route.request().postDataJSON();
      puts.push(change);
      return route.fulfill({ json: { ...VIEW, settings: { ...VIEW.settings, ...change } } });
    }
    gets++;
    return route.fulfill({ json: VIEW });
  });
  await page.goto(base);
  const panel = page.locator("details.idle-compact");
  await panel.locator("summary").waitFor();
  assert.equal(gets, 0, "nothing is asked while it is closed");
  await panel.locator("summary").click();
  await panel.getByText("Jobs started outside agy are not visible to Buzz.", { exact: false }).waitFor();
  assert.equal(gets, 1);
  assert.match(await panel.locator(".idle-compact-agents").innerText(), /armadillo skipped: pane is 56 columns, under 80/);
  assert.match(await panel.locator(".idle-compact-recent").innerText(), /gnu compacted · 512,000 tokens/);
  // It shows what the hub saved, not just what was clicked.
  await panel.getByLabel("on").click();
  await panel.locator("summary").filter({ hasText: "· on" }).waitFor();
  assert.equal(await panel.getByLabel("on").isChecked(), true);
  await panel.getByLabel("after idle minutes").fill("90");
  const saved = page.waitForRequest(r => r.method() === "PUT" && r.postDataJSON().idle_minutes === 90);
  await panel.getByLabel("after idle minutes").press("Tab");
  await saved;
  await page.waitForTimeout(200);
  assert.deepEqual(puts, [{ enabled: true }, { idle_minutes: 90 }]);
  assert.deepEqual(errors, []);
  await page.close();
});

// The panel open on a frozen clock, with the hub's answers in the test's hands.
async function openPanel(hub) {
  const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 900 } });
  await mock(page, fixture());
  await page.route("**/idle-compact", hub);
  await freezeClock(page);
  await page.goto(base);
  const panel = page.locator("details.idle-compact");
  await advanceUntil(page, () => panel.locator("summary").isVisible());
  await panel.locator("summary").click();
  const tokens = panel.getByLabel("from tokens"), minutes = panel.getByLabel("after idle minutes");
  await advanceUntil(page, () => minutes.isVisible());
  // Once a minute the panel asks for the settings again.
  const poll = () => page.clock.fastForward(61000);
  const shows = (field, value) => advanceUntil(page, async () => await field.inputValue() === value);
  return { page, errors, panel, tokens, minutes, poll, shows };
}

test("a number typed back to the old one does not hide later changes from another tab", async () => {
  let settings = VIEW.settings;
  const puts = [];
  const { page, errors, tokens, minutes, poll, shows } = await openPanel(route => {
    if (route.request().method() === "PUT") puts.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...VIEW, settings } });
  });
  await minutes.fill("90");
  await minutes.fill("54");
  settings = { ...settings, idle_minutes: 60, min_tokens: 210000 };
  await poll();
  await shows(tokens, "210000");
  assert.equal(await minutes.inputValue(), "54", "the poll wiped the typing");
  await minutes.press("Tab");
  await shows(minutes, "60");
  settings = { ...settings, idle_minutes: 75 };
  await poll();
  await shows(minutes, "75");
  assert.deepEqual(puts, []);
  assert.deepEqual(errors, []);
  await page.close();
});

for (const when of ["before", "during"]) for (const refuse of [false, true]) {
  test(`a poll sent ${when} a ${refuse ? "refused save keeps its message" : "save does not undo it on screen"}`, async () => {
    let settings = VIEW.settings, hold = false, held = null, answerPut = null;
    const { page, errors, panel, minutes, poll, shows } = await openPanel(async route => {
      if (route.request().method() === "PUT") {
        const change = route.request().postDataJSON();
        await new Promise(resolve => { answerPut = resolve; });
        if (refuse) return route.fulfill({ status: 422, json: { detail: { error: "too long" } } });
        settings = { ...settings, ...change };
        return route.fulfill({ json: { ...VIEW, settings } });
      }
      const old = settings;
      if (hold) await new Promise(resolve => { held = resolve; });
      return route.fulfill({ json: { ...VIEW, settings: old } });
    });
    const sendPoll = async () => { hold = true; await poll(); await advanceUntil(page, () => held); };
    await minutes.fill("90");
    if (when === "before") await sendPoll();
    await minutes.press("Tab");
    await advanceUntil(page, () => answerPut);
    if (when === "during") await sendPoll();
    await page.clock.runFor(500);
    assert.equal(await minutes.inputValue(), "90", "the old number showed while saving");
    answerPut();
    await advanceUntil(page, () => minutes.isEnabled());
    const shown = refuse ? "54" : "90";
    await shows(minutes, shown);
    const late = page.waitForResponse(r => r.url().endsWith("/idle-compact") && r.request().method() === "GET");
    held();
    await (await late).finished();
    await page.clock.runFor(500);
    assert.equal(await minutes.inputValue(), shown, "the older answer replaced the saved number");
    assert.equal(await panel.getByText("Not changed: too long").count(), refuse ? 1 : 0);
    // The next poll counts again.
    hold = false; settings = { ...settings, idle_minutes: 75 };
    await poll();
    await shows(minutes, "75");
    assert.deepEqual(errors.filter(e => !/422/.test(e)), []);
    await page.close();
  });
}

test("a number being typed outlives the page's refreshes until it is saved", async () => {
  let settings = VIEW.settings, refuse = false, refreshes = 0;
  const puts = [];
  const { page, errors, panel, tokens, minutes, poll, shows } = await openPanel(route => {
    if (route.request().method() === "PUT") {
      puts.push(route.request().postDataJSON());
      if (refuse) return route.fulfill({ status: 422, json: { detail: { error: "too long" } } });
      settings = { ...settings, ...puts.at(-1) };
    }
    return route.fulfill({ json: { ...VIEW, settings } });
  });
  page.on("requestfinished", r => { if (new URL(r.url()).pathname === "/api/state") refreshes++; });
  // The page redraws when a poll answers; its clock moves only here.
  const refresh = async () => {
    const from = refreshes;
    await advanceUntil(page, () => refreshes >= from + 3);
    await page.clock.runFor(200);
  };
  // Type, wait, leave the field, and let the page settle.
  const enter = async (field, text) => {
    await field.fill(text);
    await refresh();
    assert.equal(await field.inputValue(), text, "a refresh wiped the typing");
    await field.press("Tab");
    await refresh();
  };

  await enter(tokens, "300000");
  await enter(minutes, "90");
  assert.deepEqual(puts, [{ min_tokens: 300000 }, { idle_minutes: 90 }]);
  assert.deepEqual([await tokens.inputValue(), await minutes.inputValue()], ["300000", "90"]);

  // Not a number the hub would take: nothing is sent and the saved one is back.
  await enter(minutes, "0");
  await enter(minutes, "");
  assert.equal(puts.length, 2);
  assert.equal(await minutes.inputValue(), "90");

  // Typed back to the saved number: nothing to save, and a later change made
  // elsewhere still shows.
  await minutes.fill("95");
  await enter(minutes, "90");
  settings = { ...settings, idle_minutes: 60 };
  await poll();
  await shows(minutes, "60");

  refuse = true;
  await enter(minutes, "120");
  assert.equal(await minutes.inputValue(), "60", "a refused number stayed in the field");
  assert.match(await panel.getByRole("status").innerText(), /Not changed: too long/);
  assert.deepEqual(errors.filter(e => !/422/.test(e)), []);
  await page.close();
});
