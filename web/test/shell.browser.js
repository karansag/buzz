// The owner's shell: fits a phone, also over its keyboard, types once, and
// keeps nothing of what is typed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch } from "./fixtures/browser.js";
import { openMocked } from "./fixtures/page.js";

let browser, base;
launch(started => ({ browser, base } = started));

const SECRET = "correct horse battery";
const ROW = "0123456789".repeat(5); // as wide as the shell

async function shell(width = 390, height = 844, { running = true, touch = true } = {}) {
  const opened = await openMocked(browser, width, height, touch);
  const { page, state } = opened;
  state.shell = true;
  const hub = { running, text: `${ROW}\n${Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n")}\n$ `, typed: [], starts: 0, looks: 0, answer: null };
  await page.route("**/api/shell", r => { hub.looks++; return r.fulfill(hub.off ? { status: 404, json: { detail: "Not Found" } } : { json: { running: hub.running, text: hub.running ? hub.text : "" } }); });
  await page.route("**/api/shell/start", r => { hub.starts++; hub.running = true; return r.fulfill({ json: { ok: true } }); });
  // The overview asks for these two, if a test stays there for a moment.
  await page.route("**/api/spawn-options", r => r.fulfill({ json: { harnesses: [] } }));
  await page.route("**/unblock", r => r.fulfill({ json: { enabled: false } }));
  await page.route("**/api/shell/type", r => {
    hub.typed.push(r.request().postDataJSON());
    return hub.answer ? hub.answer(r) : r.fulfill({ json: { ok: true } });
  });
  await page.goto(base + "#/shell");
  await page.locator(".shell pre", { hasText: hub.off ? "" : /line 59|No shell/ }).waitFor();
  return { ...opened, hub, field: page.getByLabel("Type into the shell") };
}

for (const [width, height] of [[390, 844], [390, 380], [320, 380], [1280, 800]]) {
  test(`the shell fits ${width} by ${height}`, async () => {
    const { page, field, errors } = await shell(width, height, { touch: width < 1000 });
    const m = await page.evaluate(() => {
      const pre = document.querySelector(".shell pre");
      const box = s => document.querySelector(s).getBoundingClientRect();
      return { page: document.documentElement.scrollWidth, wide: pre.scrollWidth - pre.clientWidth, font: parseFloat(getComputedStyle(pre).fontSize),
        screen: box(".shell pre").height, bottom: box(".shell form").bottom, end: pre.scrollHeight - pre.scrollTop - pre.clientHeight,
        small: [...document.querySelectorAll(".shell-keys button, .shell-line button")].filter(b => b.offsetHeight < 44 || b.offsetWidth < 44).length };
    });
    assert.equal(m.page, width);
    assert.ok(m.wide <= 0, `${m.wide} px too wide`);
    assert.ok(m.font >= (width < 390 ? 9 : 11), `font ${m.font}`);
    assert.ok(m.screen >= 150, `screen ${m.screen}`);
    assert.ok(m.bottom <= height && m.end < 2 && m.small === 0, JSON.stringify(m));
    for (const [name, value] of [["autocorrect", "off"], ["autocapitalize", "off"], ["spellcheck", "false"], ["autocomplete", "off"]]) {
      assert.equal(await field.getAttribute(name), value);
    }
    assert.deepEqual(errors, []);
  });
}

test("the last line stays in sight when the keyboard opens, unless one reads above", async () => {
  const { page } = await shell();
  // Sooner than the next look at the hub, which would scroll too.
  const below = async () => {
    await page.waitForTimeout(300);
    return page.locator(".shell pre").evaluate(pre => pre.scrollHeight - pre.scrollTop - pre.clientHeight);
  };
  await page.setViewportSize({ width: 390, height: 400 });
  assert.ok(await below() < 2);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await below() < 2);
  await page.locator(".shell pre").evaluate(e => { e.scrollTop = 20; });
  await page.waitForTimeout(100);
  await page.setViewportSize({ width: 390, height: 400 });
  assert.ok(await below() > 100);
});

test("a line is sent whole, and Enter alone too; keys go by name", async () => {
  const { page, field, hub } = await shell();
  await field.fill("  cat <<E\nGrüße 🐝\nE");
  await field.press("Enter");
  await page.waitForFunction(() => document.querySelector(".shell textarea").value === "");
  await field.press("Enter");
  for (const name of ["Ctrl+C", "Page up", "y"]) await page.locator(".shell-keys").getByRole("button", { name, exact: true }).click();
  await page.waitForTimeout(100);
  assert.deepEqual(hub.typed.map(({ id, ...rest }) => rest), [{ text: "  cat <<E\nGrüße 🐝\nE" }, { text: "" }, { key: "C-c" }, { key: "PageUp" }, { key: "y" }]);
  assert.equal(new Set(hub.typed.map(t => t.id)).size, 5);
});

test("typed quotes and dashes stay plain, pasted ones stay as they are", async () => {
  const { page, field, hub } = await shell();
  await field.focus();
  for (const c of ["“", "a", "”", "’", "—"]) await page.keyboard.insertText(c);
  assert.equal(await field.inputValue(), "\"a\"'--");
  await field.fill("“pasted”");
  await field.press("Enter");
  await page.waitForFunction(() => document.querySelector(".shell textarea").value === "");
  assert.equal(hub.typed[0].text, "“pasted”");
});

test("the field can be hidden, and what is typed is kept nowhere", async () => {
  const { page, field, hub } = await shell();
  const said = [];
  page.on("console", m => said.push(m.text()));
  await page.getByRole("button", { name: "hide field" }).click();
  assert.equal(await field.evaluate(e => getComputedStyle(e).webkitTextSecurity), "disc");
  await field.pressSequentially(SECRET);
  const kept = () => page.evaluate(async secret => {
    const stores = JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href, document.cookie]);
    const shown = document.body.innerHTML + document.title;
    const done = ask => new Promise((ok, no) => { ask.onsuccess = () => ok(ask.result); ask.onerror = no; });
    const rows = [];
    for (const { name } of await indexedDB.databases()) {
      const db = await done(indexedDB.open(name));
      for (const store of db.objectStoreNames) rows.push(await done(db.transaction(store).objectStore(store).getAll()));
      db.close();
    }
    return [stores.includes(secret), shown.includes(secret), JSON.stringify(rows).includes(secret)];
  }, SECRET);
  assert.deepEqual(await kept(), [false, false, false]);
  await field.press("Enter");
  await page.waitForFunction(() => document.querySelector(".shell textarea").value === "");
  assert.deepEqual(await kept(), [false, false, false]);
  await page.goto(base + "#/");
  await page.waitForTimeout(200); // until the overview has asked the hub
  await page.goto(base + "#/shell");
  assert.equal(await field.inputValue(), "");
  assert.deepEqual(said, []);
  assert.equal(hub.typed.length, 1);
});

test("a lost answer is not clear: nothing goes twice by itself, and again is the same press", async () => {
  const { page, field, hub } = await shell();
  hub.answer = r => r.abort();
  await field.fill("make once");
  await field.press("Enter");
  await page.getByText("Not clear if that was typed").waitFor();
  await page.waitForTimeout(1800);
  assert.equal(hub.typed.length, 1);
  assert.equal(await field.inputValue(), "make once");
  hub.answer = r => r.fulfill({ json: { ok: true, repeated: true } });
  await field.press("Enter");
  await page.getByText("It was not typed again").waitFor();
  assert.equal(hub.typed[0].id, hub.typed[1].id);
  hub.answer = r => r.fulfill({ status: 422, json: { detail: { why: "control", error: "SERVER WORDS" } } });
  await field.fill("make twice");
  await field.press("Enter");
  await page.getByText("It has control characters").waitFor();
  assert.notEqual(hub.typed[1].id, hub.typed[2].id);
  assert.equal(await page.getByText("SERVER WORDS").count(), 0);
});

test("the first visit makes a shell; one that ended waits for a press", async () => {
  const { page, hub } = await shell(390, 844, { running: false });
  await page.locator(".shell pre", { hasText: "line 59" }).waitFor();
  assert.equal(hub.starts, 1);
  hub.running = false;
  const again = page.getByRole("button", { name: "start a new shell" });
  await again.waitFor();
  await page.waitForTimeout(1700);
  assert.equal(hub.starts, 1);
  await again.click();
  await page.locator(".shell pre", { hasText: "line 59" }).waitFor();
  assert.equal(hub.starts, 2);
});

test("a page out of sight does not ask", async () => {
  const { page, hub } = await shell();
  await page.evaluate(() => Object.defineProperty(document, "hidden", { configurable: true, get: () => true }));
  await page.waitForTimeout(200);
  const before = hub.looks;
  await page.waitForTimeout(3300);
  assert.equal(hub.looks, before);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForTimeout(300);
  assert.ok(hub.looks > before);
});

test("it is reached from settings and the More menu, only while the hub has it", async () => {
  for (const has of [true, false]) {
    const { page, state } = await openMocked(browser, 390, 844);
    state.shell = has;
    await page.goto(base);
    await page.getByRole("button", { name: "More views" }).click();
    assert.equal(await page.locator(".nav-more-list a", { hasText: "shell" }).count(), has ? 1 : 0);
    await page.keyboard.press("Escape");
    await page.locator(".settings-button").click();
    const link = page.getByRole("link", { name: "open the shell" });
    assert.equal(await link.count(), has ? 1 : 0);
    if (!has) continue;
    await page.route("**/api/shell", r => r.fulfill({ json: { running: true, text: "$ here" } }));
    await link.click();
    await page.locator(".shell pre", { hasText: "$ here" }).waitFor();
    assert.equal(await page.locator("dialog[open]").count(), 0);
  }
});
