// The owner's outbox: messages wait in localStorage until the hub has them,
// go out one at a time per agent, and survive failures and reloads.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, openPage } from "./fixtures/browser.js";
import { mock } from "./fixtures/mobile-state.js";
import { answer, inSight } from "./fixtures/page.js";

let browser, base;
launch(started => ({ browser, base } = started));

const later = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, what, ms = 5000) {
  for (let t = 0; t < ms; t += 25) { if (await check()) return; await later(25); }
  assert.fail(`timed out waiting for ${what}`);
}

// A page with a fake hub. `hub.answer(body)` decides each /owner/send:
// a response, or "hold" to keep it open until hub.release().
async function setup({ width = 1280, page: given, state: shared } = {}) {
  const opened = given ? { page: given, errors: [] } : await openPage(browser, { viewport: { width, height: 900 } });
  const { page, errors } = opened;
  const state = shared || await mock(page);
  if (shared) await mock(page, shared);
  const hub = { posts: [], cancels: [], cancel: () => ({ json: { ok: true, status: "cancelled", message_id: null } }), held: [], open: 0, most: 0, nextId: 700,
    answer: () => ({ json: { ok: true, status: "delivered" } }) };
  hub.release = () => { const h = hub.held.splice(0); h.forEach(resolve => resolve()); };
  await page.route("**/owner/cancel", async route => {
    const body = route.request().postDataJSON();
    hub.cancels.push(body.client_id);
    const reply = hub.cancel(body);
    if (reply === "none") return route.abort();
    await route.fulfill(reply);
  });
  await page.route("**/owner/send", async route => {
    const body = route.request().postDataJSON();
    hub.posts.push(body);
    hub.open++; hub.most = Math.max(hub.most, hub.open);
    let reply = hub.answer(body);
    if (reply === "hold") { await new Promise(resolve => hub.held.push(resolve)); reply = hub.answer(body); }
    hub.open--;
    if (reply?.json?.status === "delivered") {
      const known = state.messages.find(m => m.client_id === body.client_id);
      const id = known?.id ?? ++hub.nextId;
      if (known) Object.assign(known, { status: "delivered", delivery_error: null });
      else state.messages.push({ id, client_id: body.client_id, sender: "owner", recipient: body.recipient,
        content: body.content, ts: state.now + id, status: "delivered", attachments: body.attachments || [] });
      reply = { json: { ...reply.json, message_id: id } };
    }
    try { await route.fulfill(reply); } catch { /* the page went away */ }
  });
  return { page, errors, state, hub };
}

// Every stored outbox message, oldest first, from its own key.
const outbox = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("agent-swarm:outbox:"))
  .map(k => JSON.parse(localStorage.getItem(k))).sort((a, b) => a.order - b.order));
const composerOf = page => page.locator(".thread .composer").first();
async function send(page, text) {
  const box = composerOf(page).locator("textarea");
  await box.fill(text);
  await box.press("Enter");
}
const bubble = (page, text) => page.locator(".msg", { hasText: text });
const offline = { status: 409, json: { detail: { error: "recipient offline: pane is a bare shell" } } };

test("a failed send survives a reload and goes out under the same id", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => ({ status: 503, body: "hub restarting" });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "first words");
    await bubble(page, "first words").locator(".outbox-state.failed").waitFor();
    assert.match(await bubble(page, "first words").locator(".outbox-state").textContent(), /failed: HTTP 503 \(retrying by itself\)/);
    assert.equal((await outbox(page)).length, 1);
    await page.reload();
    await bubble(page, "first words").locator(".outbox-state").waitFor();
    hub.answer = () => ({ json: { ok: true, status: "delivered" } });
    await bubble(page, "first words").getByRole("button", { name: "retry" }).click().catch(() => {});
    await until(async () => (await outbox(page)).length === 0, "the outbox to empty");
    await page.waitForFunction(() => [...document.querySelectorAll(".msg")].filter(m => m.textContent.includes("first words")).length === 1
      && !document.querySelector(".msg .outbox-state"));
    const ids = new Set(hub.posts.map(p => p.client_id));
    assert.equal(ids.size, 1, "every attempt used one client id");
    assert.ok(hub.posts.length >= 2);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("messages to one agent go one at a time, in order", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => (hub.held.length < 1 && hub.posts.length === 1 && !hub.released ? "hold" : { json: { ok: true, status: "delivered" } });
  try {
    await page.goto(base + "#/agent/stoat");
    for (const text of ["one", "two", "three"]) await send(page, `msg ${text}`);
    await until(() => hub.posts.length === 1, "the first post");
    await later(300);
    assert.equal(hub.posts.length, 1, "the others wait for the first");
    assert.match(await bubble(page, "msg two").locator(".outbox-state").textContent(), /queued behind an earlier message/);
    assert.equal((await outbox(page)).map(i => i.content).join(","), "msg one,msg two,msg three");
    hub.released = true;
    hub.release();
    await until(async () => (await outbox(page)).length === 0, "the outbox to drain");
    assert.deepEqual(hub.posts.map(p => p.content), ["msg one", "msg two", "msg three"]);
    assert.equal(hub.most, 1, "never two at once");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a failed message holds back later ones until it is retried", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => offline;
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "the context");
    await bubble(page, "the context").locator(".outbox-state.failed").waitFor();
    assert.match(await bubble(page, "the context").locator(".outbox-state").textContent(), /retrying when the agent is back/);
    await send(page, "the follow-up");
    await later(2500);
    assert.deepEqual(hub.posts.map(p => p.content), ["the context"], "no spam while offline, nothing out of order");
    hub.answer = () => ({ json: { ok: true, status: "delivered" } });
    await bubble(page, "the context").getByRole("button", { name: "retry" }).click();
    await until(async () => (await outbox(page)).length === 0, "the outbox to drain");
    assert.deepEqual(hub.posts.map(p => p.content), ["the context", "the context", "the follow-up"]);
    assert.equal(hub.posts[0].client_id, hub.posts[1].client_id);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("discarding a failed message lets the next one go", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = body => (body.content === "doomed" ? offline : { json: { ok: true, status: "delivered" } });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "doomed");
    await bubble(page, "doomed").locator(".outbox-state.failed").waitFor();
    await send(page, "next one");
    await later(300);
    assert.equal(hub.posts.length, 1);
    await bubble(page, "doomed").getByRole("button", { name: "discard" }).click();
    assert.match(await answer(page, "OK"), /Discard this message\? The agent will not get it/);
    await until(() => hub.posts.length === 2, "the next message");
    assert.equal(hub.posts[1].content, "next one");
    assert.deepEqual(hub.cancels, [hub.posts[0].client_id], "the hub was told before the message went");
    await until(async () => (await outbox(page)).length === 0, "the outbox to empty");
    assert.equal(await bubble(page, "doomed").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

const lost = { status: 503, body: "hub restarting" };
const gone = async page => (await outbox(page)).length === 0;

test("a discard without an answer is not a discard yet, and is asked again until the hub confirms", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => lost;
  hub.cancel = () => "none";
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "doomed");
    const doomed = bubble(page, "doomed");
    await doomed.locator(".outbox-state.failed").waitFor();
    await doomed.getByRole("button", { name: "discard" }).click();
    await answer(page, "OK");
    await page.waitForFunction(() => /not discarded yet: no answer from the hub/.test(document.querySelector(".msg .outbox-state")?.textContent));
    assert.equal(await doomed.getByRole("button", { name: "retry" }).count(), 0);
    const posts = hub.posts.length;
    await page.reload();
    await until(() => hub.cancels.length >= 2, "the hub to be asked again", 10000);
    assert.equal(hub.posts.length, posts, "it is not sent meanwhile");
    hub.cancel = () => ({ json: { ok: true, status: "cancelled", message_id: null } });
    await page.evaluate(() => window.dispatchEvent(new Event("online"))); // back: now, not after the delay
    await until(() => gone(page), "the outbox to empty");
    assert.equal(hub.posts.length, posts);
    assert.equal(new Set([...hub.cancels, ...hub.posts.map(p => p.client_id)]).size, 1);
    assert.equal(await doomed.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [status, says] of [["delivered", /the agent already has this message/], ["unknown", /the agent may have it/],
  ["pending", /cancelled only if nothing reaches the agent/]]) {
  for (const wish of ["discard", "edit"]) {
    test(`${wish} of a message whose lost send is ${status} says so and shows the hub's copy`, async () => {
      const { page, errors, hub, state } = await setup();
      hub.answer = body => {
        if (hub.posts.length === 1) state.messages.push({ id: 650, client_id: body.client_id, sender: "owner", recipient: "stoat",
          content: body.content, ts: state.now + 5, status, delivery_error: null, attachments: [], cancel_wanted: 0 });
        return lost;
      };
      hub.cancel = () => ({ json: { ok: false, status, message_id: 650 } });
      try {
        await page.goto(base + "#/agent/stoat");
        await send(page, "too late");
        await bubble(page, "too late").locator(".outbox-state.failed").waitFor();
        await bubble(page, "too late").getByRole("button", { name: wish }).click();
        if (wish === "discard") await answer(page, "OK");
        assert.match(await answer(page, "OK"), says);
        await page.locator('[data-message-id="650"]').waitFor();
        assert.equal(await bubble(page, "too late").count(), 1);
        assert.equal(await gone(page), true);
        assert.equal(await composerOf(page).locator("textarea").inputValue(), "", "nothing to send twice");
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
  }
}

test("edit waits for the hub, and without an answer the message stays and is not sent", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => lost;
  hub.cancel = () => "none";
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "second thoughts");
    const mine = bubble(page, "second thoughts");
    await mine.locator(".outbox-state.failed").waitFor();
    await mine.getByRole("button", { name: "edit" }).click();
    await page.waitForFunction(() => /not taken back yet: no answer from the hub/.test(document.querySelector(".msg .outbox-state")?.textContent));
    assert.equal(await composerOf(page).locator("textarea").inputValue(), "");
    const posts = hub.posts.length;
    await later(2500);
    assert.deepEqual([hub.posts.length, hub.cancels.length], [posts, 1]);
    hub.cancel = () => ({ json: { ok: true, status: "cancelled", message_id: null } });
    await mine.getByRole("button", { name: "edit" }).click();
    await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "second thoughts");
    assert.equal(await gone(page), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// The page retries a failed message by itself, also while the owner reads the
// question: the discard is of the message that was clicked, wherever it is now.
for (const where of ["on the wire", "at the hub", "on the wire in another tab", "queued, then at the hub"]) {
  test(`a discard confirmed when the message is ${where} still reaches the hub`, async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const { page, errors, hub, state } = await setup({ page: await context.newPage() });
    const other = where.includes("another tab") ? await setup({ page: await context.newPage(), state }) : null;
    const sender = other?.hub || hub;
    const queued = where.startsWith("queued");
    const held = { json: { ok: false, status: "held", message_id: 650, delivery_error: "held: stoat is busy" } };
    hub.answer = () => lost;
    try {
      await page.goto(base + "#/agent/stoat");
      if (queued) await send(page, "the first");
      await send(page, "doomed");
      const doomed = bubble(page, "doomed");
      await (queued ? bubble(page, "the first") : doomed).locator(".outbox-state.failed").waitFor();
      await doomed.getByRole("button", { name: "discard" }).click();
      await page.locator("dialog.page-dialog[open]").waitFor();
      const [{ client_id: id }] = (await outbox(page)).filter(i => i.content === "doomed");
      const onWire = where.startsWith("on the wire");
      if (other) sender.answer = () => (sender.released ? held : "hold");
      else hub.answer = () => (onWire && !hub.released ? "hold" : held);
      if (other) {
        // Only the other tab gets the lock for a send, so the retry is its own.
        await page.evaluate(() => {
          const request = navigator.locks.request.bind(navigator.locks);
          navigator.locks.request = (name, options, run) => (options?.ifAvailable ? run(null) : request(name, options));
        });
        await other.page.goto(base + "#/agent/stoat");
      }
      if (onWire) await until(async () => sender.held.length === 1 && (await outbox(page))[0]?.state === "sending", "the retry", 8000);
      else await until(() => gone(page), "the hub to have it", 8000);
      await answer(page, "OK");
      await later(200);
      if (onWire) { assert.deepEqual(hub.cancels, []); sender.released = true; sender.release(); }
      await until(() => hub.cancels.length > 0, "the hub to be told");
      await until(() => gone(page), "the entry to go");
      assert.deepEqual([...new Set(hub.cancels)], [id]);
      const posts = hub.posts.length + (other?.hub.posts.length || 0);
      await later(1200);
      assert.equal(hub.posts.length + (other?.hub.posts.length || 0), posts, "and it is not sent again");
      assert.deepEqual([...errors, ...(other?.errors || [])], []);
    } finally { await context.close(); }
  });
}

test("a discard confirmed while the page still refreshes after the send reaches the hub", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => lost;
  let slow = false;
  const waiting = [];
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "doomed");
    await bubble(page, "doomed").locator(".outbox-state.failed").waitFor();
    await bubble(page, "doomed").getByRole("button", { name: "discard" }).click();
    await page.route("**/api/state**", async route => {
      if (slow) await new Promise(resolve => waiting.push(resolve));
      await route.fallback();
    });
    hub.answer = () => { slow = true; return { json: { ok: false, status: "held", message_id: 650 } }; };
    await until(() => hub.posts.length === 2 && waiting.length > 0, "the retry, and the refresh after it", 8000);
    await later(100);
    assert.equal((await outbox(page))[0]?.state, "sending");
    await answer(page, "OK");
    slow = false;
    waiting.splice(0).forEach(go => go());
    await until(() => hub.cancels.length === 1, "the hub to be told");
    await until(() => gone(page), "the entry to go");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a discard of a message that has left, without an answer, is asked again after a reload", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => lost;
  hub.cancel = () => "none";
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "doomed");
    await bubble(page, "doomed").locator(".outbox-state.failed").waitFor();
    await bubble(page, "doomed").getByRole("button", { name: "discard" }).click();
    hub.answer = () => ({ json: { ok: false, status: "held", message_id: 650 } });
    await until(() => gone(page), "the hub to have it", 8000);
    await answer(page, "OK");
    await bubble(page, "doomed").getByText("not discarded yet: no answer from the hub").waitFor();
    await page.reload();
    hub.cancel = () => ({ json: { ok: true, status: "cancelled", message_id: 650 } });
    await bubble(page, "doomed").waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await until(() => gone(page), "the outbox to empty");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// Room for the compact record only, so this tab keeps its own full copy.
const compactOnly = page => page.addInitScript(() => {
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (key.startsWith("agent-swarm:outbox:") && value.includes('"nextAt"')) throw new DOMException("full", "QuotaExceededError");
    return set.call(this, key, value);
  };
});

test("with full storage a discard without an answer says so and waits before it asks again", async () => {
  const { page, errors, hub } = await setup();
  await compactOnly(page);
  hub.answer = () => offline;
  hub.cancel = () => "none";
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "doomed");
    await bubble(page, "doomed").locator(".outbox-state.failed").waitFor();
    await bubble(page, "doomed").getByRole("button", { name: "discard" }).click();
    await answer(page, "OK");
    await bubble(page, "doomed").getByText("not discarded yet: no answer from the hub").waitFor();
    await later(3000); // the next try is 5 s after the first
    assert.equal(hub.cancels.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a tab with full storage sees a discard made in another tab, and does not send", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const full = await setup({ page: await context.newPage() });
  const other = await setup({ page: await context.newPage(), state: full.state });
  full.hub.answer = other.hub.answer = () => offline;
  other.hub.cancel = full.hub.cancel = () => "none";
  await compactOnly(full.page);
  try {
    await full.page.goto(base + "#/agent/stoat");
    await send(full.page, "doomed");
    await bubble(full.page, "doomed").locator(".outbox-state.failed").waitFor();
    assert.equal("nextAt" in (await outbox(full.page))[0], false, "stored compact");
    await other.page.goto(base + "#/agent/stoat");
    await bubble(other.page, "doomed").getByRole("button", { name: "discard" }).click();
    await answer(other.page, "OK");
    const sent = full.hub.posts.length + other.hub.posts.length;
    await bubble(other.page, "doomed").getByText("not discarded yet").waitFor();
    full.state.recipients.find(r => r.user_id === "stoat").registered_at += 50; // the agent is back
    await later(3000); // a poll or two
    assert.equal(full.hub.posts.length + other.hub.posts.length, sent, "nothing is sent after the discard");
    await bubble(full.page, "doomed").getByText(/not discarded yet|discarding…/).waitFor();
    assert.deepEqual([...full.errors, ...other.errors], []);
  } finally { await context.close(); }
});

for (const wish of ["edit", "discard"]) {
  test(`${wish === "edit" ? "an edit" : "a discard"} cut off when the page was killed can go on`, async () => {
    const { page, errors, hub } = await setup();
    // What a page that dies during the request leaves behind.
    await page.addInitScript(item => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(`agent-swarm:outbox:${item.client_id}`, JSON.stringify(item));
    }, { client_id: "cut-1", recipient: "stoat", content: "half back", text: "half back", attachments: [], ts: Date.now() / 1000 - 60,
      order: Date.now() - 60000, state: "failed", kind: "transient", wish, error: "", attempts: 1, nextAt: Date.now() - 1000, messageIds: [] });
    try {
      await page.goto(base + "#/agent/stoat");
      if (wish === "edit") {
        const mine = bubble(page, "half back");
        await mine.getByText("not taken back yet: no answer from the hub").waitFor();
        assert.equal(hub.posts.length, 0, "it is not sent meanwhile");
        await mine.getByRole("button", { name: "edit" }).click();
        await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "half back");
        await composerOf(page).locator("textarea").fill("");
      }
      await until(() => gone(page), "the entry to go");
      await send(page, "the next one");
      await until(() => hub.posts.length === 1, "the next message");
      assert.deepEqual([hub.cancels, hub.posts[0].content], [["cut-1"], "the next one"]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("a message the hub tries again stays a waiting one, with its cancel button", async () => {
  const { page, errors, hub, state } = await setup();
  hub.answer = body => {
    state.messages.push({ id: 650, client_id: body.client_id, sender: "owner", recipient: "stoat", content: body.content,
      ts: state.now + 5, status: "pending", held_reason: "held: stoat is busy", attachments: [], cancel_wanted: 0, history_wait: 0, in_history: 0 });
    return { json: { ok: false, status: "pending", message_id: 650, delivery_error: "the hub is delivering this message now" } };
  };
  const cancelled = [];
  await page.route("**/api/messages/650/cancel", route => {
    cancelled.push(1);
    Object.assign(state.messages.find(m => m.id === 650), { status: "cancelled" });
    return route.fulfill({ json: { ok: true, message: {} } });
  });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "update it");
    const row = page.locator('[data-message-id="650"]');
    await row.waitFor();
    assert.equal(await gone(page), true, "the hub has it: nothing failed");
    assert.match(await row.textContent(), /held: stoat is busy/);
    assert.doesNotMatch(await row.locator(".tag").textContent(), /0/, "no stray number from a flag");
    assert.match(await composerOf(page).locator(".compose-status").textContent(), /waiting: the hub delivers it/);
    await row.getByRole("button", { name: "Cancel message 650" }).click();
    await row.getByText("cancelled, not delivered").waitFor();
    assert.equal(await row.getByRole("button", { name: "Cancel message 650" }).count(), 0);
    assert.equal(cancelled.length, 1);
    assert.equal(hub.posts.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("on a phone each message has a button for the menu with copy and pin", async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  const state = await mock(page);
  state.messages.push({ id: 650, sender: "stoat", recipient: "owner", content: "keep this", ts: state.now + 5, status: "delivered", attachments: [] });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(base).origin });
  const pins = [];
  await page.route("**/api/messages/650/pin", route => { pins.push(route.request().postDataJSON().pinned); return route.fulfill({ json: { ok: true, pins: [] } }); });
  try {
    await page.goto(base + "#/agent/stoat");
    const more = page.getByRole("button", { name: "More for message 650" });
    await (await inSight(more)).tap();
    const menu = page.getByRole("menu");
    for (const item of await menu.getByRole("menuitem").all()) assert.ok((await item.boundingBox()).height >= 43.5);
    const box = await menu.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 800);
    await menu.getByRole("menuitem", { name: "copy text" }).tap();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "keep this");
    await (await inSight(more)).tap();
    await menu.getByRole("menuitem", { name: "pin" }).tap();
    await until(() => pins.length === 1, "the pin");
    assert.deepEqual(pins, [true]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("an agent that comes back gets its message without a retry tap", async () => {
  const { page, errors, hub, state } = await setup();
  hub.answer = () => offline;
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "while you were out");
    await bubble(page, "while you were out").locator(".outbox-state.failed").waitFor();
    await later(2500); // a poll or two with the agent unchanged
    assert.equal(hub.posts.length, 1);
    hub.answer = () => ({ json: { ok: true, status: "delivered" } });
    const stoat = state.recipients.find(r => r.user_id === "stoat");
    stoat.registered_at += 50; // it registered again
    await until(async () => (await outbox(page)).length === 0, "the outbox to empty", 8000);
    assert.equal(hub.posts.length, 2);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("agents do not wait for each other", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = body => (body.recipient === "stoat" && !hub.released ? "hold" : { json: { ok: true, status: "delivered" } });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "for stoat");
    await until(() => hub.posts.length === 1, "stoat's post");
    await page.goto(base + "#/agent/ferret");
    await composerOf(page).locator("textarea[aria-label='Message ferret as owner']").waitFor();
    await send(page, "for ferret");
    await until(() => hub.posts.some(p => p.recipient === "ferret"), "ferret's post");
    await until(async () => (await outbox(page)).map(i => i.recipient).join() === "stoat", "ferret's to leave, stoat's to stay");
    hub.released = true;
    hub.release();
    await until(async () => (await outbox(page)).length === 0, "the outbox to empty");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("edit puts a failed message back after the draft, and copy copies it", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => offline;
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(base).origin });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "please fix the build");
    const failed = bubble(page, "please fix the build");
    await failed.locator(".outbox-state.failed").waitFor();
    await failed.getByRole("button", { name: "copy" }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "please fix the build");
    await composerOf(page).locator("textarea").fill("Hi stoat,");
    await failed.getByRole("button", { name: "edit" }).click();
    await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "Hi stoat,\n\nplease fix the build");
    assert.deepEqual(await outbox(page), []);
    assert.equal(await failed.count(), 0);
    assert.equal(hub.posts.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("the hub's failed attempts hide behind the outbox entry", async () => {
  const { page, errors, hub, state } = await setup();
  // The hub records a failed row for the 409, as it does, under the client id.
  hub.answer = body => {
    if (hub.posts.length === 1) {
      state.messages.push({ id: 650, client_id: body.client_id, sender: "owner", recipient: "stoat", content: body.content,
        ts: state.now + 5, status: "failed", delivery_error: "offline", attachments: [] });
      return { status: 409, json: { detail: { error: "offline", message_id: 650 } } };
    }
    return { json: { ok: true, status: "delivered" } };
  };
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "one copy only");
    await bubble(page, "one copy only").locator(".outbox-state.failed").waitFor();
    await later(2200); // the poll brings the hub's failed row
    assert.equal(await bubble(page, "one copy only").count(), 1);
    assert.equal(await page.locator('[data-message-id="650"]').count(), 0);
    await bubble(page, "one copy only").getByRole("button", { name: "retry" }).click();
    await until(async () => (await outbox(page)).length === 0, "the outbox to empty");
    await page.waitForFunction(() => document.querySelector('[data-message-id="650"]') && !document.querySelector(".msg .outbox-state"));
    assert.equal(await bubble(page, "one copy only").count(), 1);
    assert.equal(await page.locator('[data-message-id="650"] .resend').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("going back online retries at once", async () => {
  const { page, errors, hub } = await setup();
  const now = Date.now();
  await page.addInitScript(item => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(`agent-swarm:outbox:${item.client_id}`, JSON.stringify(item));
    }
  }, { client_id: "seeded-1", recipient: "stoat", content: "sent on the train", text: "sent on the train", attachments: [],
    ts: now / 1000, state: "failed", kind: "transient", error: "no answer from the hub", attempts: 5, nextAt: now + 600000, messageIds: [] });
  try {
    await page.goto(base + "#/agent/stoat");
    await bubble(page, "sent on the train").locator(".outbox-state.failed").waitFor();
    await later(1500);
    assert.equal(hub.posts.length, 0, "it waits for its delay");
    await page.context().setOffline(true);
    await page.context().setOffline(false);
    await until(() => hub.posts.length === 1, "the retry after going online");
    assert.equal(hub.posts[0].client_id, "seeded-1");
    await until(async () => (await outbox(page)).length === 0, "the outbox to empty");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("two tabs never send the same message twice", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const one = await setup({ page: await context.newPage() });
  const two = await setup({ page: await context.newPage(), state: one.state });
  for (const tab of [one, two]) tab.hub.answer = () => (one.released ? { json: { ok: true, status: "delivered" } } : "hold");
  two.hub.answer = one.hub.answer = () => (one.released ? { json: { ok: true, status: "delivered" } } : "hold");
  try {
    await one.page.goto(base + "#/agent/stoat");
    await two.page.goto(base + "#/agent/stoat");
    await send(one.page, "from tab one");
    await bubble(two.page, "from tab one").waitFor();
    await later(2500);
    const posts = [...one.hub.posts, ...two.hub.posts].filter(p => p.content === "from tab one");
    assert.equal(posts.length, 1, "the other tab sees it but leaves it to the sender");
    one.released = true;
    one.hub.release(); two.hub.release();
    await until(async () => (await outbox(two.page)).length === 0, "both outboxes to empty");
    await two.page.waitForFunction(() => !document.querySelector(".msg .outbox-state"));
    assert.deepEqual([...one.errors, ...two.errors], []);
  } finally { await context.close(); }
});

test("a dictated message sent while recording waits in the outbox", async () => {
  const { page, errors, hub } = await setup({ width: 390 });
  hub.answer = () => ({ status: 502, body: "bad gateway" });
  await page.addInitScript(() => {
    const stream = { getTracks: () => [{ stop() {} }] };
    navigator.mediaDevices.getUserMedia = () => Promise.resolve(stream);
    window.MediaRecorder = class {
      static isTypeSupported(t) { return t === "audio/mp4"; }
      constructor(s, o) { this.mimeType = o?.mimeType || ""; this.state = "inactive"; }
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.ondataavailable?.({ data: new Blob(["m4a"], { type: "audio/mp4" }) }); setTimeout(() => this.onstop?.(), 0); }
    };
  });
  await page.route("**/voice", r => r.fulfill({ json: { stt: true, tts: false, voices: ["eve"], default_voice: "eve", max_text: 5000 } }));
  await page.route("**/voice/transcribe", r => r.fulfill({ json: { text: "ship it tonight" } }));
  try {
    await page.goto(base + "#/agent/stoat");
    const composer = composerOf(page);
    await composer.locator("textarea").fill("Update:");
    await composer.getByRole("button", { name: "Dictate a message" }).click();
    await composer.getByRole("button", { name: "Stop dictation" }).waitFor();
    await composer.locator("button[type=submit]").click();
    await bubble(page, "Update: ship it tonight").locator(".outbox-state.failed").waitFor();
    await page.reload();
    await bubble(page, "Update: ship it tonight").locator(".outbox-state").waitFor();
    assert.equal((await outbox(page))[0].content, "Update: ship it tonight");
    assert.equal(new Set(hub.posts.map(p => p.client_id)).size, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a full localStorage keeps the outbox in the tab and says so", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => ({ status: 503, body: "down" });
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("agent-swarm:outbox:")) throw new DOMException("full", "QuotaExceededError");
      return set.call(this, key, value);
    };
  });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "no room on the device");
    await bubble(page, "no room on the device").locator(".outbox-state.failed").waitFor();
    assert.match(await composerOf(page).locator(".compose-status").textContent(), /could not save the outbox/);
    hub.answer = () => ({ json: { ok: true, status: "delivered" } });
    await bubble(page, "no room on the device").getByRole("button", { name: "retry" }).click();
    await page.waitForFunction(() => !document.querySelector(".msg .outbox-state"));
    assert.equal(new Set(hub.posts.map(p => p.client_id)).size, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("tabs that send at the same moment keep each other's messages", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const one = await setup({ page: await context.newPage() });
  const two = await setup({ page: await context.newPage(), state: one.state });
  one.hub.answer = two.hub.answer = () => "hold";
  try {
    await one.page.goto(base + "#/agent/stoat");
    await two.page.goto(base + "#/agent/ferret");
    await Promise.all([send(one.page, "from one"), send(two.page, "from two")]);
    await until(async () => (await outbox(one.page)).length === 2, "both messages stored");
    assert.deepEqual((await outbox(two.page)).map(i => i.content).sort(), ["from one", "from two"]);
    assert.deepEqual([...one.errors, ...two.errors], []);
  } finally { await context.close(); }
});

test("a tab that cannot save never wipes another tab's messages", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const full = await setup({ page: await context.newPage() });
  const fine = await setup({ page: await context.newPage(), state: full.state });
  await full.page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("agent-swarm:outbox:")) throw new DOMException("full", "QuotaExceededError");
      return set.call(this, key, value);
    };
  });
  full.hub.answer = () => offline;
  fine.hub.answer = () => offline;
  try {
    await full.page.goto(base + "#/agent/stoat");
    await fine.page.goto(base + "#/agent/ferret");
    await send(full.page, "only in tab one");
    await bubble(full.page, "only in tab one").locator(".outbox-state.failed").waitFor();
    await send(fine.page, "saved by tab two");
    await bubble(fine.page, "saved by tab two").locator(".outbox-state.failed").waitFor();
    await bubble(full.page, "only in tab one").getByRole("button", { name: "discard" }).click();
    await answer(full.page, "OK");
    await until(async () => await bubble(full.page, "only in tab one").count() === 0, "the discard");
    assert.deepEqual((await outbox(fine.page)).map(i => i.content), ["saved by tab two"]);
    assert.deepEqual([...full.errors, ...fine.errors], []);
  } finally { await context.close(); }
});

test("edit keeps the message when the draft cannot be saved", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => offline;
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("agent-swarm:draft:") && window.__draftFull) throw new DOMException("full", "QuotaExceededError");
      return set.call(this, key, value);
    };
  });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "keep me safe");
    await bubble(page, "keep me safe").locator(".outbox-state.failed").waitFor();
    await page.evaluate(() => { window.__draftFull = true; });
    await bubble(page, "keep me safe").getByRole("button", { name: "edit" }).click();
    // The open composer took it, so it may leave the outbox.
    await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "keep me safe");
    assert.deepEqual(await outbox(page), []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a message another tab refused meanwhile is not sent", async () => {
  const { page, errors, hub } = await setup();
  const now = Date.now();
  await page.addInitScript(item => {
    window.__lockDelay = 600;
    const real = navigator.locks.request.bind(navigator.locks);
    navigator.locks.request = (name, options, callback) => real(name, options, async lock => {
      if (lock && window.__lockDelay) await new Promise(resolve => setTimeout(resolve, window.__lockDelay));
      return callback(lock);
    });
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(`agent-swarm:outbox:${item.client_id}`, JSON.stringify(item));
    }
  }, { client_id: "raced-1", recipient: "stoat", content: "raced", text: "raced", attachments: [], ts: now / 1000,
    order: now, state: "queued", error: "", kind: null, attempts: 0, nextAt: 0, messageIds: [] });
  try {
    await page.goto(base + "#/agent/stoat");
    // While the lock is being taken, another tab records a refusal.
    await page.evaluate(() => {
      const key = "agent-swarm:outbox:raced-1";
      const item = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({ ...item, state: "failed", kind: "refused", error: "refused elsewhere" }));
    });
    await later(1500);
    assert.deepEqual(hub.posts, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a hub row whose answer was lost hides behind its outbox entry by client id", async () => {
  const { page, errors, hub, state } = await setup();
  let first = true;
  await page.route("**/owner/send", async route => {
    const body = route.request().postDataJSON();
    hub.posts.push(body);
    if (first) {
      first = false;
      state.messages.push({ id: 660, client_id: body.client_id, sender: "owner", recipient: "stoat", content: body.content,
        ts: state.now + 6, status: "failed", delivery_error: "offline", attachments: [] });
      return route.abort("connectionreset"); // the 409 never arrives
    }
    return route.fulfill({ status: 409, json: { detail: { error: "offline", message_id: 660 } } });
  });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "lost answer");
    await bubble(page, "lost answer").locator(".outbox-state.failed").waitFor();
    await later(2300); // a poll brings the hub's failed row
    assert.equal(await bubble(page, "lost answer").count(), 1);
    assert.equal(await page.locator('[data-message-id="660"]').count(), 0);
    assert.equal(await page.locator(".msg .resend").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("edit of a failed message leaves a recording that was sent on its way", async () => {
  const { page, errors, hub } = await setup({ width: 390 });
  hub.answer = body => (body.content === "DO NOT SEND" ? offline : { json: { ok: true, status: "delivered" } });
  let transcribed;
  await page.addInitScript(() => {
    const stream = { getTracks: () => [{ stop() {} }] };
    navigator.mediaDevices.getUserMedia = () => Promise.resolve(stream);
    window.MediaRecorder = class {
      static isTypeSupported(t) { return t === "audio/mp4"; }
      constructor(s, o) { this.mimeType = o?.mimeType || ""; this.state = "inactive"; }
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.ondataavailable?.({ data: new Blob(["m4a"], { type: "audio/mp4" }) }); setTimeout(() => this.onstop?.(), 0); }
    };
  });
  await page.route("**/voice", r => r.fulfill({ json: { stt: true, tts: false, voices: ["eve"], default_voice: "eve", max_text: 5000 } }));
  await page.route("**/voice/transcribe", async r => { await new Promise(resolve => { transcribed = resolve; }); await r.fulfill({ json: { text: "spoken" } }); });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "DO NOT SEND");
    await bubble(page, "DO NOT SEND").locator(".outbox-state.failed").waitFor();
    const composer = composerOf(page);
    await composer.getByRole("button", { name: "Dictate a message" }).click();
    await composer.getByRole("button", { name: "Stop dictation" }).waitFor();
    await composer.locator("button[type=submit]").click();
    await until(() => transcribed, "the upload");
    await bubble(page, "DO NOT SEND").getByRole("button", { name: "edit" }).click();
    await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "DO NOT SEND");
    transcribed();
    await until(() => hub.posts.some(p => p.content === "spoken"), "the recording's message");
    await later(500);
    assert.equal(hub.posts.filter(p => p.content !== "DO NOT SEND").length, 1);
    assert.equal(await composer.locator("textarea").inputValue(), "DO NOT SEND");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("edit with draft storage denied merges into what the composer holds", async () => {
  const { page, errors, hub } = await setup();
  hub.answer = () => offline;
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("agent-swarm:draft:")) throw new DOMException("denied", "QuotaExceededError");
      return set.call(this, key, value);
    };
  });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "recoverme");
    await bubble(page, "recoverme").locator(".outbox-state.failed").waitFor();
    await composerOf(page).locator("textarea").fill("unsaved draft");
    await bubble(page, "recoverme").getByRole("button", { name: "edit" }).click();
    await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "unsaved draft\n\nrecoverme");
    assert.deepEqual(await outbox(page), []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a refusal too big to store still replaces the stored 'sending' copy", async () => {
  const { page, errors, hub } = await setup();
  const verbose = "refused: " + "x".repeat(300);
  hub.answer = () => ({ status: 422, json: { detail: { error: verbose, message_id: 31 } } });
  await page.addInitScript(() => {
    // Room for a message as first stored, plus one character ("sending" is
    // one longer than "queued"): no more.
    const set = Storage.prototype.setItem;
    const room = {};
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("agent-swarm:outbox:")) {
        room[key] ??= value.length + 1;
        if (value.length > room[key]) throw new DOMException("full", "QuotaExceededError");
      }
      return set.call(this, key, value);
    };
  });
  try {
    await page.goto(base + "#/agent/stoat");
    await send(page, "refuse me");
    await bubble(page, "refuse me").locator(".outbox-state.failed").waitFor();
    // This tab still shows why.
    await bubble(page, "refuse me").getByText(verbose.slice(0, 40), { exact: false }).first().waitFor();
    const [stored] = await outbox(page);
    assert.equal(stored.state, "failed");
    assert.equal(stored.kind, "refused");
    assert.equal(await page.locator(".compose-status", { hasText: "could not save the outbox" }).count(), 0);
    await page.reload();
    await bubble(page, "refuse me").locator(".outbox-state.failed").waitFor();
    await later(1500);
    assert.equal(hub.posts.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
