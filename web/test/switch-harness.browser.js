import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, openPage } from "./fixtures/browser.js";
import { mock } from "./fixtures/mobile-state.js";

let browser, base;
launch(started => ({ browser, base } = started));

for (const width of [390, 1280]) {
  test(`switch harness previews, applies and reports a trust prompt at ${width}px`, async () => {
    const { page, errors } = await openPage(browser, {
      viewport: { width, height: 800 }, isMobile: width === 390, hasTouch: width === 390,
    });
    const state = await mock(page);
    const agent = state.recipients.find(row => row.user_id === "stoat");
    agent.flavor = "claude";
    agent.activity.status = "working";
    const requests = [];
    let warning;
    let release;
    await page.route("**/api/spawn-options", route => route.fulfill({ json: {
      // What a spawn takes; the dialog offers what a switch takes.
      harnesses: [{ flavor: "codex", models: ["codex-spawn-only"] }],
      switch_models: { codex: ["codex-test-model"] },
    } }));
    await page.route("**/agents/stoat/switch", async route => {
      assert.equal(route.request().method(), "POST");
      const request = route.request().postDataJSON();
      requests.push(request);
      const plan = {
        from_flavor: agent.flavor, to: request.to, model: request.model || null,
        turns: 14, chars: 3200, cwd: "/tmp/fictional-project", dropped: 3, max_chars: 150000,
        startup_note: request.to === "codex" ? "to find Codex, Buzz starts your login shell" : null,
        given_note: `${request.to} gets the whole conversation as its first message (3,900 bytes)`,
        copy_note: `the conversation is copied to ${request.to} and goes to its model provider`,
        access_note: request.to === "codex" ? "codex starts with --yolo: it runs every command without asking" : null,
        effort_note: "effort high is not carried over",
        image_note: "3 images in tool results are left out",
        model_note: request.model ? "this model is not in your shortlist" : null,
        budget_note: request.model ? "its summary and last turn alone are 3,200 characters, over the 2,000 budget" : null,
        review_note: request.model ? "1 image was left out" : null,
        unchecked: "Buzz cannot check for subagents or background jobs",
        fingerprint: `${request.to}-${request.model || "default"}`,
      };
      if (!request.dry_run) {
        await new Promise(resolve => { release = resolve; });
        agent.flavor = request.to;
      }
      await route.fulfill({ json: { ok: true, applied: !request.dry_run, plan, warning } });
    });

    try {
      await page.goto(base + "#/agent/stoat");
      const controls = page.locator(".agent-controls");
      await controls.getByRole("button", { name: "more", exact: true }).click();
      const trigger = controls.getByRole("button", { name: "switch harness" });
      await trigger.click();

      const dialog = page.getByRole("dialog", { name: "Switch harness for stoat" });
      const target = dialog.getByRole("combobox", { name: "Target harness" });
      const model = dialog.getByRole("combobox", { name: "Model" });
      const apply = dialog.getByRole("button", { name: "switch", exact: true });
      const cancel = dialog.getByRole("button", { name: "cancel" });
      assert.deepEqual(await target.locator("option").allTextContents(), ["Choose a harness", "codex", "pi", "agy"]);
      assert.equal(await target.evaluate(el => document.activeElement === el), true);
      assert.equal(await apply.isDisabled(), true);
      await target.selectOption("codex");
      await dialog.getByText("codex gets the whole conversation as its first message (3,900 bytes).").waitFor();
      assert.deepEqual(await model.locator("option").allTextContents(), ["Harness default", "codex-test-model"]);
      await dialog.getByText("Moves 14 turns (3200 chars) from claude to codex in /tmp/fictional-project. 3 older turns dropped to fit 150000 chars.", { exact: true }).waitFor();
      assert.equal(await dialog.getByText(/over the .* budget/).count(), 0);
      assert.equal(await dialog.getByText(/will wait for you/).count(), 0);
      await dialog.getByText("Buzz cannot check for subagents or background jobs.", { exact: true }).waitFor();
      await dialog.getByText("Note: the conversation is copied to codex and goes to its model provider.", { exact: true }).waitFor();
      await dialog.getByText("codex starts with --yolo: it runs every command without asking.", { exact: true }).waitFor();
      await dialog.getByText("Note: effort high is not carried over.", { exact: true }).waitFor();
      await dialog.getByText("Note: 3 images in tool results are left out.", { exact: true }).waitFor();
      await dialog.getByText("This agent is working. Switching will interrupt its active turn.").waitFor();
      assert.equal(await model.inputValue(), "");
      await model.selectOption("codex-test-model");
      await dialog.getByText("its summary and last turn alone are 3,200 characters, over the 2,000 budget.", { exact: true }).waitFor();
      await dialog.getByText("stoat will wait for you after the switch: 1 image was left out.", { exact: true }).waitFor();
      await dialog.getByText("Note: to find Codex, Buzz starts your login shell.", { exact: true }).waitFor();
      await dialog.getByText("this model is not in your shortlist.", { exact: true }).waitFor();
      await apply.click();
      await dialog.getByText("Switching to codex…").waitFor();
      for (const control of [apply, cancel, target, model]) assert.equal(await control.isDisabled(), true);
      // Every control is disabled, so the key goes to the page. It must not
      // close the agents panel behind the dialog either.
      const panelOpen = () => page.locator("main.dashboard-layout").evaluate(el => el.classList.contains("roster-open"));
      assert.equal(await panelOpen(), width === 1280);
      await page.keyboard.press("Escape");
      assert.equal(await dialog.isVisible(), true);
      assert.equal(await panelOpen(), width === 1280);
      assert.ok(await dialog.evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && el.scrollWidth <= el.clientWidth;
      }));
      release();
      await dialog.waitFor({ state: "detached" });
      await controls.getByText("now codex · waits for you: 1 image was left out", { exact: true }).waitFor();
      assert.deepEqual(requests, [
        { to: "codex", dry_run: true },
        { to: "codex", model: "codex-test-model", dry_run: true },
        { to: "codex", model: "codex-test-model", dry_run: false, fingerprint: "codex-codex-test-model" },
      ]);
      assert.equal(await trigger.evaluate(el => document.activeElement === el), true);

      warning = "Answer the trust prompt in the pane.";
      await trigger.click();
      assert.equal(await target.locator('option[value="codex"]').count(), 0);
      await target.selectOption("pi");
      await apply.click();
      await dialog.getByText("Switching to pi…").waitFor();
      release();
      await controls.getByText("now pi · Answer the trust prompt in the pane.", { exact: true }).waitFor();
      assert.deepEqual(requests.slice(3), [{ to: "pi", dry_run: true }, { to: "pi", dry_run: false, fingerprint: "pi-default" }]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("hub rejection and launch failure stay in the switch dialog", async () => {
  const { page, errors } = await openPage(browser);
  const state = await mock(page);
  const requests = [];
  await page.route("**/api/spawn-options", route => route.fulfill({ json: { switch_models: {} } }));
  await page.route("**/agents/stoat/switch", route => {
    const request = route.request().postDataJSON();
    requests.push(request);
    const plan = { from_flavor: "codex", to: request.to, turns: 3, chars: 151, cwd: "/tmp/demo", dropped: 0, fingerprint: "seen" };
    if (request.to === "pi") {
      return route.fulfill({ status: 409, json: { detail: { error: "No transcript for this session." } } });
    }
    if (request.dry_run) return route.fulfill({ json: { ok: true, applied: false, plan } });
    return route.fulfill({ status: 502, json: { detail: { error: "The target did not start.", plan } } });
  });

  try {
    await page.goto(base + "#/agent/stoat");
    const controls = page.locator(".agent-controls");
    await controls.getByRole("button", { name: "more", exact: true }).click();
    const trigger = controls.getByRole("button", { name: "switch harness" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Switch harness for stoat" });
    const target = dialog.getByRole("combobox", { name: "Target harness" });
    const apply = dialog.getByRole("button", { name: "switch", exact: true });
    await target.selectOption("pi");
    await dialog.getByRole("alert").getByText("No transcript for this session.").waitFor();
    assert.equal(await apply.isDisabled(), true);
    await target.selectOption("agy");
    await apply.click();
    await dialog.getByRole("alert").getByText("The target did not start.").waitFor();
    await dialog.getByText(/Moves 3 turns/).waitFor();
    await dialog.getByRole("button", { name: "cancel" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(requests, [
      { to: "pi", dry_run: true }, { to: "agy", dry_run: true }, { to: "agy", dry_run: false, fingerprint: "seen" },
    ]);

    const agent = state.recipients.find(row => row.user_id === "stoat");
    agent.node = "karans-mbp";
    await page.reload();
    await controls.getByRole("button", { name: "more", exact: true }).click();
    await trigger.waitFor();
    assert.equal(await trigger.isDisabled(), false);
    agent.no_switch = "node karans-mbp runs an older Buzz that cannot switch harnesses; update Buzz on karans-mbp";
    await page.reload();
    await controls.getByRole("button", { name: "more", exact: true }).click();
    await trigger.waitFor();
    assert.equal(await trigger.isDisabled(), true);
    assert.match(await trigger.getAttribute("title"), /update Buzz on karans-mbp/);
    // The reason shows as text beside the button, and the button looks off.
    const why = page.locator(".agent-action-why");
    assert.match(await why.textContent(), /node karans-mbp runs an older Buzz that cannot switch harnesses; update Buzz on karans-mbp\./);
    assert.equal(await trigger.getAttribute("aria-describedby"), await why.getAttribute("id"));
    const look = await trigger.evaluate(e => { const c = getComputedStyle(e); return [Number(c.opacity), c.cursor]; });
    assert.ok(look[0] < 0.6, `opacity ${look[0]}`);
    assert.equal(look[1], "not-allowed");
    agent.no_switch = null;
    agent.pane_alive = false;
    await page.reload();
    await controls.getByRole("button", { name: "more", exact: true }).click();
    await trigger.waitFor();
    assert.equal(await trigger.isDisabled(), true);
    assert.equal(await trigger.getAttribute("title"), "The agent is not running.");
    assert.equal(await page.locator(".agent-action-why").textContent(), "The agent is not running.");
    assert.equal(requests.length, 3);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const width of [390, 1280]) {
  test(`an agent that changed since the preview shows its new plan before a switch at ${width}px`, async () => {
    const { page, errors } = await openPage(browser, { viewport: { width, height: 800 } });
    const state = await mock(page);
    const agent = state.recipients.find(row => row.user_id === "stoat");
    agent.flavor = "claude";
    const requests = [];
    let turns = 3;
    await page.route("**/api/spawn-options", route => route.fulfill({ json: { switch_models: {} } }));
    await page.route("**/agents/stoat/switch", route => {
      const request = route.request().postDataJSON();
      requests.push(request);
      const plan = { from_flavor: "claude", to: request.to, turns, chars: 151, cwd: "/tmp/demo", dropped: 0,
        max_chars: 5000, fingerprint: `after-${turns}` };
      if (!request.dry_run && request.fingerprint !== plan.fingerprint) {
        return route.fulfill({ status: 409, json: { detail: { changed: true, plan,
          error: "stoat has another session now since the plan; nothing was switched. Look at the new plan, then switch again" } } });
      }
      if (!request.dry_run) agent.flavor = request.to;
      return route.fulfill({ json: { ok: true, applied: !request.dry_run, plan } });
    });
    try {
      await page.goto(base + "#/agent/stoat");
      const controls = page.locator(".agent-controls");
      await controls.getByRole("button", { name: "more", exact: true }).click();
      await controls.getByRole("button", { name: "switch harness" }).click();
      const dialog = page.getByRole("dialog", { name: "Switch harness for stoat" });
      const apply = dialog.getByRole("button", { name: "switch", exact: true });
      await dialog.getByRole("combobox", { name: "Target harness" }).selectOption("pi");
      await dialog.getByText(/Moves 3 turns/).waitFor();
      turns = 8;
      await apply.click();
      await dialog.getByRole("alert").getByText("stoat has another session now since the plan; nothing was switched. Look at the new plan, then switch again.", { exact: true }).waitFor();
      await dialog.getByText(/Moves 8 turns/).waitFor();
      assert.equal(await dialog.getByText(/Moves 3 turns/).count(), 0);
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);
      assert.equal(await apply.isEnabled(), true);
      await apply.click();
      await dialog.waitFor({ state: "detached" });
      await controls.getByText("now pi", { exact: true }).waitFor();
      assert.deepEqual(requests, [{ to: "pi", dry_run: true }, { to: "pi", dry_run: false, fingerprint: "after-3" },
        { to: "pi", dry_run: false, fingerprint: "after-8" }]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("the switch dialog opens again at once after a switch, before the browser has reported the last one closed", async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 800 } });
  const state = await mock(page);
  const agent = state.recipients.find(row => row.user_id === "stoat");
  agent.flavor = "claude";
  // A busy browser: each close event waits until the test lets it go.
  await page.addInitScript(() => {
    window.heldCloses = [];
    addEventListener("close", event => {
      if (!event.isTrusted) return;
      event.stopImmediatePropagation();
      const dialog = event.target;
      window.heldCloses.push(() => dialog.dispatchEvent(new Event("close")));
    }, true);
  });
  await page.route("**/api/spawn-options", route => route.fulfill({ json: { switch_models: {} } }));
  await page.route("**/agents/stoat/switch", route => {
    const { to, dry_run } = route.request().postDataJSON();
    const plan = { from_flavor: agent.flavor, to, turns: 3, chars: 151, dropped: 0, fingerprint: "seen" };
    if (!dry_run) agent.flavor = to;
    return route.fulfill({ json: { ok: true, applied: !dry_run, plan } });
  });
  try {
    await page.goto(base + "#/agent/stoat");
    const controls = page.locator(".agent-controls");
    await controls.getByRole("button", { name: "more", exact: true }).click();
    const trigger = controls.getByRole("button", { name: "switch harness" });
    const dialog = page.getByRole("dialog", { name: "Switch harness for stoat" });
    const target = dialog.getByRole("combobox", { name: "Target harness" });
    await trigger.click();
    await target.selectOption("pi");
    await dialog.getByRole("button", { name: "switch", exact: true }).click();
    await controls.getByText("now pi", { exact: true }).waitFor();
    await page.waitForFunction(() => window.heldCloses.length === 1);
    await trigger.press("Enter");
    await target.waitFor();
    await target.selectOption("agy");
    await page.evaluate(() => window.heldCloses.shift()());
    await dialog.getByText(/from pi to agy/).waitFor();
    assert.equal(await target.inputValue(), "agy");
    // Its own close event still closes it, and it opens once more.
    await dialog.getByRole("button", { name: "cancel" }).click();
    await page.waitForFunction(() => window.heldCloses.length === 1);
    await page.evaluate(() => window.heldCloses.shift()());
    await page.waitForFunction(() => !document.querySelector(".switch-harness-dialog"));
    assert.doesNotMatch(await trigger.evaluate(el => el.parentElement.textContent), /harness\s*0/);
    assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
    await trigger.press("Enter");
    await target.waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const open of [true, false]) {
  test(`the page keeps its width when it has loaded, with the agents panel ${open ? "open" : "closed"}`, async () => {
    const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 800 } });
    const state = await mock(page);
    await page.addInitScript(value => localStorage.setItem("swarm-roster-open", value), String(open));
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route("**/api/state", async route => { await held; await route.fulfill({ json: state }); });
    // The buttons must not move under the pointer, so nothing may animate here.
    await page.addInitScript(() => {
      window.moves = [];
      addEventListener("transitionrun", event => {
        if (event.propertyName === "grid-template-columns") window.moves.push(event.target.className);
      }, true);
    });
    try {
      await page.goto(base + "#/agent/stoat");
      const width = () => page.locator("main .stage").evaluate(el => el.getBoundingClientRect().width);
      await page.getByText("connecting…", { exact: true }).waitFor();
      const before = await width();
      release();
      await page.locator(".agent-controls").waitFor();
      assert.equal(await page.locator("main.roster-open").count(), open ? 1 : 0);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.deepEqual(await page.evaluate(() => window.moves), []);
      assert.equal(await width(), before);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const width of [390, 1280]) {
  test(`an agent that was on the harness before continues there, or is converted on request, at ${width}px`, async () => {
    const { page, errors } = await openPage(browser, {
      viewport: { width, height: 800 }, isMobile: width === 390, hasTouch: width === 390,
    });
    const state = await mock(page);
    state.recipients.find(row => row.user_id === "stoat").flavor = "codex";
    const requests = [];
    await page.route("**/agents/stoat/switch", async route => {
      const request = route.request().postDataJSON();
      requests.push(request);
      const returns = request.to === "claude" && !request.convert;
      await route.fulfill({ json: { ok: true, applied: !request.dry_run, plan: {
        from_flavor: "codex", to: request.to, turns: 14, chars: 3200, cwd: "/tmp/fictional-project", dropped: 0, max_chars: 150000,
        returns, fingerprint: `${request.to}-${returns}`,
        return_note: returns ? "it was on claude before and continues a copy of that session (12.3 MB), plus the 14 turns since then"
          : `the conversation is converted for ${request.to}, because ${request.convert ? "that is what was asked for"
            : "Buzz knows no earlier pi session of this agent"}`,
      } } });
    });
    try {
      await page.goto(base + "#/agent/stoat");
      const controls = page.locator(".agent-controls");
      await controls.getByRole("button", { name: "more", exact: true }).click();
      await controls.getByRole("button", { name: "switch harness" }).click();
      const dialog = page.getByRole("dialog", { name: "Switch harness for stoat" });
      const target = dialog.getByRole("combobox", { name: "Target harness" });
      const convert = dialog.getByRole("checkbox", { name: "Convert the conversation instead" });
      // Never there before: nothing to choose, and the reason is said.
      await target.selectOption("pi");
      await dialog.getByText("Note: the conversation is converted for pi, because Buzz knows no earlier pi session of this agent.", { exact: true }).waitFor();
      assert.equal(await dialog.getByRole("checkbox").count(), 0);
      await target.selectOption("claude");
      await dialog.getByText("stoat: it was on claude before and continues a copy of that session (12.3 MB), plus the 14 turns since then. Folder: /tmp/fictional-project.", { exact: true }).waitFor();
      assert.equal(await dialog.getByText(/^Moves 14 turns/).count(), 0);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/return-${width}.png` });
      await convert.check();
      await dialog.getByText("Note: the conversation is converted for claude, because that is what was asked for.", { exact: true }).waitFor();
      await dialog.getByText(/^Moves 14 turns/).waitFor();
      assert.equal(await convert.isChecked(), true);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/convert-${width}.png` });
      await convert.uncheck();
      await dialog.getByText(/^stoat: it was on claude before/).waitFor();
      await dialog.getByRole("button", { name: "switch", exact: true }).click();
      await dialog.waitFor({ state: "detached" });
      assert.deepEqual(requests.map(request => [request.to, request.convert, request.dry_run]), [
        ["pi", undefined, true], ["claude", undefined, true], ["claude", true, true], ["claude", undefined, true],
        ["claude", undefined, false]]);
      assert.equal(requests.at(-1).fingerprint, "claude-true");
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
}
