import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, openPage } from "./fixtures/browser.js";
import { mock } from "./fixtures/mobile-state.js";

let browser, base;
launch(started => ({ browser, base } = started));

test("task history shows one page at a time and searches beyond it", async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 390, height: 840 }, hasTouch: true, isMobile: true });
  const state = await mock(page);
  state.tasks = Array.from({ length: 125 }, (_, i) => ({
    id: 100 + i, title: i === 0 ? "needle in the oldest task" : `History task ${i}`,
    created_at: state.now - 125 + i, status: "done", note: "Verified.",
  }));
  // The flat list pages by 50; grouped by team, each team pages its own done tasks.
  await page.addInitScript(() => localStorage.setItem("agent-swarm.history.groupByTeam", "0"));
  try {
    await page.goto(base + "#/tasks");
    const tiles = page.locator(".h-grid .htile");
    const more = page.getByRole("button", { name: /show more/ });
    await more.waitFor();
    assert.equal(await tiles.count(), 50);
    assert.match(await tiles.first().innerText(), /#224/);
    assert.match(await page.locator(".history h2").innerText(), /125 of 125 tasks/i);
    await more.click();
    assert.equal(await tiles.count(), 100);
    await more.click();
    assert.equal(await tiles.count(), 125);
    assert.equal(await more.count(), 0);

    await page.getByRole("button", { name: /newest first/ }).click();
    assert.equal(await tiles.count(), 50);
    assert.match(await tiles.first().innerText(), /#100/);
    await page.getByRole("button", { name: /oldest first/ }).click();
    await page.getByRole("textbox", { name: "Search all tasks" }).fill("needle");
    await tiles.getByText("needle in the oldest task").waitFor();
    assert.equal(await tiles.count(), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("folded peer threads mount Markdown only while open and still open at a linked message", async () => {
  const { page, errors } = await openPage(browser);
  const state = await mock(page);
  state.messages.push({ id: 88, sender: "ferret", recipient: "stoat", content: "**Peer note**", ts: state.now + 1, status: "delivered" });
  try {
    await page.goto(base + "#/agent/stoat");
    await page.getByRole("button", { name: "Show agent chats" }).click();
    const toggle = page.getByRole("button", { name: /ferret.*stoat.*1 msg/ });
    const message = page.locator('[data-message-id="88"]');
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await message.count(), 0);
    await toggle.click();
    await message.locator("strong").getByText("Peer note").waitFor();
    await toggle.click();
    await message.waitFor({ state: "detached" });

    await page.goto(base + "#/agent/stoat?m=88");
    await message.waitFor();
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("hive frames leave closed task history alone and refresh the task comb on state change", async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 840 } });
  const state = await mock(page);
  await page.addInitScript(() => {
    // Detect work on one closed task that the canvas never lays out.
    window.closedStatusReads = 0;
    window.shippedFrames = 0;
    const json = Response.prototype.json;
    Response.prototype.json = async function () {
      const body = await json.call(this);
      if (this.url.endsWith("/api/state")) {
        const closed = body.tasks.find(t => t.id === 72);
        const status = closed.status;
        Object.defineProperty(closed, "status", {
          enumerable: true,
          get() { window.closedStatusReads++; return status; },
        });
      }
      return body;
    };
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (text.startsWith("shipped · ")) window.shippedFrames++;
      return fillText.call(this, text, ...args);
    };
  });
  try {
    await page.goto(base + "#/");
    await page.waitForFunction(() => window.__hive?.taskCells().some(cell => cell.task.id === 74));
    const before = await page.evaluate(() => ({ frames: window.shippedFrames, reads: window.closedStatusReads }));
    await page.waitForFunction(frames => window.shippedFrames >= frames + 12, before.frames);
    const reads = await page.evaluate(() => window.closedStatusReads);
    assert.ok(reads - before.reads < 12, `12+ frames reread the closed task ${reads - before.reads} times`);

    state.tasks.push({ id: 90, title: "New work from the poll", status: "open", created_at: state.now, updated_at: state.now });
    await page.waitForFunction(() => window.__hive.taskCells().some(cell => cell.task.id === 90));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("new team displays the hub reason, keeps the draft, and clears it on success", async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 840 } });
  const state = await mock(page);
  const attempts = [];
  await page.route("**/teams", route => {
    const { name } = route.request().postDataJSON();
    attempts.push(name);
    if (attempts.length === 1)
      return route.fulfill({ status: 409, json: { detail: { error: "That team name is already taken." } } });
    const team = { id: 2, name, members: [] };
    state.teams.push(team);
    return route.fulfill({ json: { ok: true, team } });
  });
  try {
    await page.goto(base + "#/");
    const form = page.locator("#agent-sidebar form.newteam");
    const name = form.getByPlaceholder("team name");
    const create = form.getByRole("button", { name: "new team" });
    await name.fill("release crew");
    await create.click();
    await form.getByRole("alert").getByText("That team name is already taken.").waitFor();
    assert.equal(await name.inputValue(), "release crew");
    await name.fill("release review");
    await create.click();
    await page.locator("#agent-sidebar .team-bees-name").getByText("release review").waitFor();
    assert.equal(await name.inputValue(), "");
    assert.equal(await form.getByRole("alert").count(), 0);
    assert.deepEqual(attempts, ["release crew", "release review"]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("all chat views distinguish an HTTP failure from a successful empty list", async () => {
  const { page, errors } = await openPage(browser);
  const state = await mock(page);
  state.messages = [];
  let fail = true;
  await page.route("**/api/chats?*", route => fail
    ? route.fulfill({ status: 503, json: { detail: { error: "Fixture chat index unavailable" } } })
    : route.fulfill({ json: { chats: [] } }));
  await page.route("**/messages?limit=*", route => fail
    ? route.fulfill({ status: 502, body: "bad gateway" })
    : route.fulfill({ json: { messages: [] } }));
  try {
    await page.goto(base + "#/chats");
    for (const [view, failure, empty] of [
      ["with you", "Fixture chat index unavailable", "No conversations yet."],
      ["you and queens", "Fixture chat index unavailable", "No conversations with current team queens yet."],
      ["between agents", "HTTP 502", "No agent talk yet."],
    ]) {
      fail = true;
      await page.getByRole("button", { name: view, exact: true }).click();
      const alert = page.getByRole("alert").filter({ hasText: failure });
      await alert.waitFor();
      assert.equal(await page.getByText(empty, { exact: true }).count(), 0);
      fail = false;
      await alert.getByRole("button", { name: "try again" }).click();
      await page.getByText(empty, { exact: true }).waitFor();
      assert.equal(await alert.count(), 0);
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("board, hive, and agent page send the same task assignment patches", async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 390, height: 840 }, hasTouch: true, isMobile: true });
  const state = await mock(page);
  const task = state.tasks.find(t => t.id === 74);
  task.team_id = 1;
  const patches = [];
  await page.route("**/tasks/74", route => {
    const patch = route.request().postDataJSON();
    patches.push(patch);
    Object.assign(task, patch);
    return route.fulfill({ json: { ok: true, task } });
  });

  try {
    await page.goto(base + "#/");
    const board = page.locator(".board").getByRole("combobox", { name: "Assign task #74" });
    await board.selectOption("stoat");
    await board.locator('option[value="stoat"]:checked').waitFor({ state: "attached" });
    await page.getByRole("combobox", { name: "Expand task" }).selectOption("74");
    const hive = page.locator(".hive-task-detail").getByRole("combobox", { name: "Assign task #74" });
    await hive.selectOption("t:1");
    await board.locator('option[value="t:1"]:checked').waitFor({ state: "attached" });
    await hive.selectOption("stoat");
    await board.locator('option[value="stoat"]:checked').waitFor({ state: "attached" });
    await board.selectOption("t:1");
    await hive.locator('option[value="t:1"]:checked').waitFor({ state: "attached" });

    await page.goto(base + "#/agent/stoat");
    const row = page.locator(".trow").getByRole("combobox", { name: "Assign task #74" });
    await row.locator('option[value="t:1"]:checked').waitFor({ state: "attached" });
    await row.selectOption("stoat");
    await row.locator('option[value="stoat"]:checked').waitFor({ state: "attached" });
    await row.selectOption("");
    await row.waitFor({ state: "detached" });
    assert.deepEqual(patches, [
      { assignee: "stoat" }, { team_id: 1, assignee: null },
      { assignee: "stoat" }, { team_id: 1, assignee: null },
      { assignee: "stoat" }, { assignee: null, team_id: null },
    ]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
