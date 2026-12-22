// The idle compaction panel on the overview: it asks the hub only once
// opened, shows each harness and each skipped agent, and saves changes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, openPage } from "./fixtures/browser.js";
import { fixture, mock } from "./fixtures/mobile-state.js";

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
  await panel.getByLabel("after idle minutes").press("Tab");
  await page.waitForFunction(() => document.querySelector("details.idle-compact").innerText.includes("idle minutes"));
  await page.waitForTimeout(200);
  assert.deepEqual(puts, [{ enabled: true }, { idle_minutes: 90 }]);
  assert.deepEqual(errors, []);
  await page.close();
});
