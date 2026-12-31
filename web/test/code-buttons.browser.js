// The buttons on a code block in a message: copy the exact text, and put one
// line into the shell's field without running it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch } from "./fixtures/browser.js";
import { openMocked } from "./fixtures/page.js";

let browser, base;
launch(started => ({ browser, base } = started));

const LONG = `rsync -av --exclude='*.tmp' /mnt/evo-ssd/fast-scratch/some-task/ "/mnt/storage/karan runs/task/" && echo "done & <ok>"`;
const TWO = "cd ~/agent-swarm\n  git status --short";

async function chat(width, { shell = true, touch = width < 1000, text } = {}) {
  const opened = await openMocked(browser, width, 844, touch);
  const { page, state } = opened;
  state.shell = shell;
  const [asked, m] = state.messages;
  asked.content = "Which command?";
  Object.assign(m, { content: text ?? `Run this:\n\n\`\`\`bash\n${LONG}\n\`\`\`\n\nor these:\n\n\`\`\`\n${TWO}\n\`\`\`` });
  await page.addInitScript(() => {
    window.copies = [];
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async t => { if (window.noClipboard) throw Error("no"); window.copies.push(t); } } });
  });
  const typed = [];
  await page.route("**/api/shell", r => r.fulfill({ json: { running: true, text: "$ " } }));
  await page.route("**/api/shell/start", r => r.fulfill({ json: { ok: true } }));
  await page.route("**/api/shell/type", r => { typed.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); });
  await page.goto(base + `#/agent/${m.sender}`);
  const box = page.locator(".msg .code-box");
  await page.locator(".msg .code-box, .msg a.task-ref").first().waitFor();
  return { ...opened, box, typed, field: page.getByLabel("Type into the shell") };
}

for (const width of [390, 1280]) {
  test(`copy takes the exact text and covers nothing at ${width} px`, async () => {
    const { page, box, errors } = await chat(width);
    assert.equal(await box.count(), 2);
    for (const [n, text] of [[0, LONG], [1, TWO]]) {
      const button = box.nth(n).locator(".code-copy");
      await button.click();
      await page.locator('.code-copy[data-said="copied"]').nth(n).waitFor();
      assert.equal(await button.getAttribute("aria-label"), "copied");
      assert.equal((await page.evaluate(() => window.copies)).at(-1), text);
    }
    const m = await page.evaluate(() => {
      const over = (a, b) => a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5;
      const boxes = [...document.querySelectorAll(".msg .code-box")];
      return { page: document.documentElement.scrollWidth,
        covers: boxes.some(box => [...box.querySelectorAll("button")].some(b => {
          const range = document.createRange();
          range.selectNodeContents(box.querySelector("code"));
          const pre = box.querySelector("pre").getBoundingClientRect();
          return over(b.getBoundingClientRect(), pre) && [...range.getClientRects()].some(r => over(b.getBoundingClientRect(), r));
        })),
        out: boxes.some(box => box.getBoundingClientRect().right > box.closest(".bubble").getBoundingClientRect().right),
        least: Math.min(...boxes.flatMap(box => [...box.querySelectorAll("button")].filter(b => b.offsetWidth).map(b => Math.min(b.offsetWidth, b.offsetHeight)))) };
    });
    assert.equal(m.page, width);
    assert.ok(!m.covers && !m.out, JSON.stringify(m));
    assert.ok(m.least >= (width < 1000 ? 44 : 24), `${m.least} px`);
    // A selection over the whole message has the code, not the labels.
    const selected = await page.evaluate(() => { getSelection().selectAllChildren(document.querySelector(".msg:has(.code-box) .md")); return String(getSelection()); });
    assert.match(selected, /rsync/);
    assert.doesNotMatch(selected, /copy|copied|to shell/);
    // The label goes back.
    await page.locator(".code-copy[data-said]").first().waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
  });

  test(`a line goes into the shell's field at ${width} px and does not run`, async () => {
    const { page, box, typed, field } = await chat(width);
    assert.equal(await box.nth(1).locator(".code-shell").count(), 0, "two lines");
    await box.first().locator(".code-shell").click();
    await field.waitFor();
    assert.equal(await field.inputValue(), LONG);
    assert.ok(await field.evaluate(f => f.scrollHeight - f.clientHeight <= 2 && f.scrollTop === 0), "all of it shows");
    await page.getByText("Read all of it, then press enter.").waitFor();
    assert.equal(new URL(page.url()).hash, "#/shell");
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state]));
    assert.ok(!kept.includes("rsync"), "kept nowhere");
    await page.waitForTimeout(1000);
    assert.deepEqual(typed, []);
    await page.getByRole("button", { name: "enter", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".shell textarea").value === "");
    assert.deepEqual(typed.map(t => t.text), [LONG]);
    // It went over once: the next visit has an empty field.
    await page.goBack();
    await box.first().waitFor();
    await page.goForward();
    await field.waitFor();
    assert.equal(await field.inputValue(), "");
  });
}

test("a double tap or a held Enter does not run the command", async () => {
  const { page, box, typed, field } = await chat(1280);
  await box.first().locator(".code-shell").focus();
  await page.keyboard.down("Enter");
  await field.waitFor();
  await page.waitForFunction(() => document.activeElement?.matches(".shell textarea"));
  for (let i = 0; i < 3; i++) await page.keyboard.down("Enter"); // repeats
  await page.waitForTimeout(900);
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  assert.equal(await field.inputValue(), LONG);
  assert.deepEqual(typed, []);
  await page.goBack();
  await box.first().locator(".code-shell").click();
  await field.waitFor();
  await page.evaluate(() => { document.querySelector(".shell-line button").click(); document.querySelector('.shell-keys [aria-label="Enter"]').click(); });
  await page.waitForTimeout(300);
  assert.deepEqual(typed, []);
});

test("text in an open field stays", async () => {
  const { page, box, typed, field } = await chat(390);
  await box.first().locator(".code-shell").click();
  await field.fill("half a line");
  await page.evaluate(() => {
    const message = document.createElement("div");
    message.innerHTML = '<div class="code-box"><pre><code>other\n</code></pre><button class="code-shell"></button></div>';
    document.body.append(message);
    message.querySelector("button").click();
  });
  await page.getByText("The field has text already").waitFor();
  assert.equal(await field.inputValue(), "half a line");
  assert.deepEqual(typed, []);
});

test("no way into the shell when it is off, or for a character one does not see", async () => {
  const off = await chat(390, { shell: false });
  assert.equal(await off.box.first().locator(".code-copy").isVisible(), true);
  assert.equal(await off.box.first().locator(".code-shell").isVisible(), false);
  const odd = await chat(390, { text: "```\nls \u202e x\n```" });
  assert.equal(await odd.box.locator(".code-shell").count(), 0);
});

test("without a clipboard the code is selected and the button says so", async () => {
  const { page, box } = await chat(390);
  await page.evaluate(() => { window.noClipboard = true; });
  await box.first().locator(".code-copy").click();
  await page.locator('.code-copy[data-said="copy it from the selection"]').waitFor();
  assert.equal((await page.evaluate(() => String(getSelection()))).trim(), LONG);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
});

for (const width of [390, 1280]) {
  test(`from a task's window, which does not stay over the shell, at ${width} px`, async () => {
    const { page, state, field, typed } = await chat(width, { text: "See #73." });
    state.comments = { 73: [{ id: 1, task_id: 73, author: "stoat", body: `\`\`\`\n${LONG}\n\`\`\``, created_at: state.now - 60, attachments: [], kind: "comment" }] };
    await page.locator(".msg a.task-ref").click();
    const box = page.locator("dialog.task-details .task-thread-list .code-box");
    await box.locator(".code-copy").click();
    await box.locator('.code-copy[data-said="copied"]').waitFor();
    assert.deepEqual(await page.evaluate(() => window.copies), [LONG]);
    await box.locator(".code-shell").click();
    await field.waitFor();
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    assert.equal(await field.inputValue(), LONG);
    assert.deepEqual(typed, []);
    await page.goBack();
    await page.locator(".msg a.task-ref").waitFor();
    assert.equal(await page.evaluate(() => history.state?.dialog), undefined, "one Back leads to the chat, no empty step is left");
  });
}

for (const width of [390, 1280]) {
  test(`a command longer than the field says that there is more, at ${width} px`, async () => {
    const { page, box, field } = await chat(width, { text: `\`\`\`\necho ${"a".repeat(6000)}; echo end\n\`\`\`` });
    await box.locator(".code-shell").click();
    await field.waitFor();
    await page.getByText("There is more below: scroll to its end").waitFor();
    assert.ok(await field.evaluate(f => f.scrollHeight > f.clientHeight + 2 && f.scrollTop === 0));
    assert.ok(await page.locator(".shell form").evaluate(f => f.getBoundingClientRect().bottom <= innerHeight), "enter is in sight");
  });
}
