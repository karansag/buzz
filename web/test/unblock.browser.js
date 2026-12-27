import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, openPage } from "./fixtures/browser.js";
import { fixture, mock } from "./fixtures/mobile-state.js";

let browser, base;
launch(ready => ({ browser, base } = ready));

for (const width of [390, 1280]) test(`unblock setting and decision history at ${width}px`, async () => {
  const { page, errors } = await openPage(browser, { viewport: { width, height: 880 } });
  try {
    await mock(page, fixture());
    const changes = [];
    const view = { enabled: false, looks: [
      { id: 2, started: 1797900000, agent: "otter", question: "a feedback survey", rule: "survey", key: "0", result: "cleared" },
    ] };
    await page.route("**/unblock", route => {
      if (route.request().method() === "PUT") {
        changes.push(route.request().postDataJSON());
        view.enabled = changes.at(-1).enabled;
      }
      return route.fulfill({ json: view });
    });
    await page.goto(base);
    const panel = page.locator("details.unblock");
    // The closed line says it, so the switch is found.
    await panel.locator("summary").filter({ hasText: "stuck agents · automatic help is off" }).waitFor();
    await panel.locator("summary").click();
    await panel.locator("li").waitFor();
    assert.match(await panel.locator("li").innerText(), /otter *· a feedback survey · survey · 0 · cleared/);
    for (const state of ["on", "off"]) {
      await panel.getByRole("checkbox").click();
      await panel.locator("summary").filter({ hasText: "automatic help is " + state }).waitFor();
    }
    assert.deepEqual(changes, [{enabled:true}, {enabled:false}]);
    assert.equal(await panel.evaluate(e => e.scrollWidth <= e.clientWidth), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
