// Run with `npm run test:browser` (see fixtures/browser.js).
// Dictation into the new-task form: the popup for an agent or a team and the
// board's form. The microphone and the recorder are stubbed in the page.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { launch, openPage } from "./fixtures/browser.js";
import { mock } from "./fixtures/mobile-state.js";
import { TWICE } from "./fixtures/press-twice.js";
import { stubs } from "./fixtures/voice-stubs.js";

let browser, base;
launch(started => ({ browser, base } = started));

const RETRY_MS = 1100; // past the pause after a failure (one-press.js)
const later = ms => new Promise(resolve => setTimeout(resolve, ms));
const TITLE = "Dictate the title", DETAILS = "Dictate the details", STOP = "Stop dictation";

async function setup(width = 1280, voice = { stt: true, tts: true }) {
  const touch = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height: 900 }, hasTouch: touch, isMobile: touch });
  page.setDefaultTimeout(5000);
  await page.addInitScript(stubs);
  const state = await mock(page);
  const calls = { tasks: [], transcribe: 0 };
  const control = { transcribe: async () => ({ json: { text: "fix the login page" } }) };
  await page.route("**/voice", r => r.fulfill({ json: { voices: ["eve"], default_voice: "eve", max_text: 5000, max_audio_bytes: 10485760, ...voice } }));
  await page.route("**/voice/transcribe", async r => {
    calls.transcribe++;
    const answer = await control.transcribe();
    try { await r.fulfill(answer); } catch { /* the page aborted it */ }
  });
  await page.route("**/tasks", async r => {
    const body = r.request().postDataJSON();
    calls.tasks.push(body);
    const refused = await control.create?.();
    if (refused) return r.fulfill(refused);
    const task = { ...body, id: 100 + calls.tasks.length, status: "open", created_at: state.now, updated_at: state.now, depends_on: [] };
    state.tasks.push(task);
    return r.fulfill({ status: 201, json: { task } });
  });
  return { page, errors, calls, control };
}

// The popup for ferret, or the board's own form, with its parts.
async function openForm(page, where = "popup") {
  await page.goto(base + (where === "popup" ? "#/agent/ferret" : "#/"));
  if (where === "popup") await page.locator(".focus-top").getByRole("button", { name: "Create task for ferret" }).click();
  const form = page.locator(where === "popup" ? "dialog.task-dialog .task-composer" : ".task-composer");
  await form.waitFor();
  const button = name => form.getByRole("button", { name });
  return { form, button, title: form.getByRole("textbox", { name: "Task title" }), details: form.getByRole("textbox", { name: "Task details" }),
    submit: form.locator(".task-compose-actions button.act"), note: form.getByRole("status") };
}

function holdTranscription(control) {
  // The page says "transcribing" before the request reaches the route, so an
  // answer given early waits for it.
  const held = {};
  const answered = new Promise(resolve => { held.answer = resolve; });
  control.transcribe = () => answered;
  return held;
}

const mics = page => page.evaluate(() => ({ opened: window.__audioLog.filter(x => x === "mic").length, closed: window.__micStops }));
const closed = page => page.locator("dialog.task-dialog").waitFor({ state: "detached" });

for (const width of [390, 1280]) for (const where of ["popup", "board"]) {
  test(`words land in the field whose mic was used, and the form fits: ${where} at ${width}px`, async () => {
    const { page, errors, calls, control } = await setup(width);
    try {
      const { button, title, details, submit } = await openForm(page, where);
      await title.fill("Please today");
      await title.evaluate(el => el.setSelectionRange(6, 6));
      await button(TITLE).click();
      await button(STOP).waitFor();
      // One recording at a time: the other mic is off.
      assert.equal(await button(DETAILS).isDisabled(), true);
      for (const box of [await button(STOP).boundingBox(), await button(DETAILS).boundingBox(), await title.boundingBox(), await submit.boundingBox()]) {
        assert.ok(box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
        if (width < 500) assert.ok(box.height >= 44, `tap target ${box.height}px`);
      }
      assert.ok((await title.boundingBox()).width >= 200, "the title keeps room for its text");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${where}-${width}.png` });
      await button(STOP).click();
      await page.waitForFunction(el => el.value.includes("login"), await title.elementHandle());
      assert.equal(await title.inputValue(), "Please fix the login page today");
      assert.equal(await details.inputValue(), "");

      control.transcribe = async () => ({ json: { text: "It fails on Safari." } });
      await details.fill("Seen twice.");
      await button(DETAILS).click();
      await button(STOP).waitFor();
      assert.equal(await button(TITLE).isDisabled(), true);
      await button(STOP).click();
      await page.waitForFunction(el => el.value.includes("Safari"), await details.elementHandle());
      assert.equal(await details.inputValue(), "Seen twice. It fails on Safari.");
      assert.equal(await title.inputValue(), "Please fix the login page today");
      await later(200);
      assert.deepEqual(calls.tasks, [], "stopping with the mic never creates");
      assert.deepEqual(await mics(page), { opened: 2, closed: 2 });
      // Opening the mic touches no other audio (#1056).
      assert.deepEqual(await page.evaluate(() => window.__audioLog), ["mic", "mic"]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const [how, field] of [["the button", "title"], ["Enter", "title"], ["the button", "details"], ["Enter", "details"]]) {
  test(`Create by ${how} while recording the ${field} makes one task with the words`, async () => {
    const { page, errors, calls, control } = await setup();
    const held = holdTranscription(control);
    try {
      const form = await openForm(page);
      // A title still being dictated is enough: nothing typed.
      if (field === "details") await form.title.fill("Login");
      await form.button(field === "title" ? TITLE : DETAILS).click();
      await form.button(STOP).waitFor();
      assert.equal(await form.submit.isEnabled(), true);
      if (how === "Enter") { await form[field].press("Enter"); await form[field].press("Enter"); }
      else await form.submit.click();
      await page.locator(".mic.transcribing").waitFor();
      assert.match(await form.note.textContent(), /Transcribing, then creating/);
      assert.equal((await form.submit.textContent()).trim(), "transcribing…");
      await form.submit.click({ force: true });
      // Locked while it waits.
      assert.equal(await form.title.getAttribute("readonly"), "");
      assert.equal(await form.form.getByRole("combobox").isDisabled(), true);
      assert.equal(await form.button("+ attach files").isDisabled(), true);
      await later(100);
      assert.deepEqual(calls.tasks, []);
      held.answer({ json: { text: "fix the login page" } });
      await closed(page);
      await later(200);
      assert.deepEqual(calls.tasks, [{ title: field === "title" ? "fix the login page" : "Login",
        description: field === "title" ? null : "fix the login page", attachments: [], assignee: "ferret" }]);
      assert.equal(calls.transcribe, 1);
      assert.deepEqual(await mics(page), { opened: 1, closed: 1 });
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("Create after the mic's own stop waits for the words; the board's form is clean after", async () => {
  const { page, errors, calls, control } = await setup();
  const held = holdTranscription(control);
  try {
    const { button, title, submit, form } = await openForm(page, "board");
    await button(TITLE).click();
    await button(STOP).click();
    await page.locator(".mic.transcribing").waitFor();
    await submit.click();
    held.answer({ json: { text: "fix the login page" } });
    await form.getByRole("status").filter({ hasText: "Created task #101" }).waitFor();
    assert.equal(calls.tasks.length, 1);
    assert.equal(calls.tasks[0].title, "fix the login page");
    assert.equal(await title.inputValue(), "");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [what, answer, message] of [
  ["a failed transcription", { status: 502, json: { detail: "speech to text failed" } }, /Could not transcribe.*Task not created; draft kept/],
  ["no speech", { json: { text: "  " } }, /No speech heard\. Task not created; draft kept/],
  ["an unreadable answer", { json: { result: "ok" } }, /could not be read\. Task not created; draft kept/],
]) {
  test(`${what} creates nothing and keeps the draft, also with Enter held`, async () => {
    const { page, errors, calls, control } = await setup();
    const held = holdTranscription(control);
    try {
      const { form, button, title, submit } = await openForm(page);
      const note = form.locator(".task-compose-status");
      await title.fill("Typed first");
      await button(TITLE).click();
      await button(STOP).waitFor();
      await title.focus();
      await page.keyboard.down("Enter");
      await page.locator(".mic.transcribing").waitFor();
      held.answer(answer);
      await note.filter({ hasText: "not created" }).waitFor();
      for (let i = 0; i < 3; i++) await page.keyboard.down("Enter"); // still held: these repeat
      await page.keyboard.up("Enter");
      await later(200);
      assert.match(await note.textContent(), message);
      assert.deepEqual(calls.tasks, []);
      assert.equal(await title.inputValue(), "Typed first");
      // A new press, once the error could be read, creates what is typed.
      await later(RETRY_MS);
      await submit.click();
      await closed(page);
      assert.deepEqual(calls.tasks.map(t => t.title), ["Typed first"]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const phase of ["starting", "recording", "transcribing", "waiting to create"]) for (const how of ["Escape", "close"]) {
  test(`${how} while ${phase} frees the mic, creates nothing and keeps the words`, async () => {
    const { page, errors, calls, control } = await setup();
    const held = holdTranscription(control);
    try {
      const { button, title, submit } = await openForm(page);
      await title.fill("Typed first");
      if (phase === "starting") await page.evaluate(() => { window.__holdMic = true; });
      await button(TITLE).click();
      if (phase === "starting") {
        await page.waitForFunction(() => window.__releaseMic);
        assert.equal(await submit.isDisabled(), true);
      } else await button(STOP).waitFor();
      if (phase === "transcribing") await button(STOP).click();
      if (phase === "waiting to create") await submit.click();
      if (/transcribing|waiting/.test(phase)) await page.locator(".mic.transcribing").waitFor();
      if (how === "Escape") await page.keyboard.press("Escape");
      else await page.locator("dialog.task-dialog").getByRole("button", { name: "close" }).click();
      await closed(page);
      if (phase === "starting") await page.evaluate(() => { window.__holdMic = false; window.__releaseMic(); });
      const spoken = phase !== "starting";
      held.answer?.({ json: { text: "too late" } });
      await later(300);
      assert.deepEqual(await mics(page), { opened: 1, closed: 1 });
      assert.deepEqual(calls.tasks, []);
      // The typed draft is kept, and the mic works again.
      const again = await openForm(page);
      if (spoken) await page.waitForFunction(() => document.querySelector("dialog .task-title").value === "Typed first too late");
      else assert.equal(await again.title.inputValue(), "Typed first");
      await again.button(TITLE).click();
      await again.button(STOP).waitFor();
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("a team's popup has the mics too, and Create while recording files on the team", async () => {
  const { page, errors, calls } = await setup();
  try {
    await page.goto(base + "#/");
    await page.locator("#agent-sidebar").getByRole("button", { name: /task for (team )?agent-swarm/i }).click();
    const form = page.locator("dialog.task-dialog .task-composer");
    await form.getByRole("button", { name: TITLE }).click();
    await form.getByRole("button", { name: STOP }).waitFor();
    await form.locator(".task-compose-actions button.act").click();
    await closed(page);
    assert.deepEqual(calls.tasks, [{ title: "fix the login page", description: null, attachments: [], team_id: 1 }]);
    assert.deepEqual(await mics(page), { opened: 1, closed: 1 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("leaving the board while recording frees the mic and keeps the words for its form", async () => {
  const { page, errors, calls } = await setup();
  try {
    const { button } = await openForm(page, "board");
    await button(TITLE).click();
    await button(STOP).waitFor();
    await page.evaluate(() => { location.hash = "#/chats"; });
    await page.locator(".task-composer").waitFor({ state: "detached" });
    await later(200);
    assert.deepEqual(await mics(page), { opened: 1, closed: 1 });
    assert.equal(calls.transcribe, 1);
    await page.evaluate(() => { location.hash = "#/"; });
    await page.waitForFunction(() => document.querySelector(".task-composer .task-title")?.value === "fix the login page");
    assert.deepEqual(calls.tasks, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [how, twice] of Object.entries(TWICE)) for (const [what, posts, text, arrange] of [
  ["a transcription that fails at once", 0, /Could not transcribe.*not created/, c => { c.transcribe = async () => ({ status: 502, json: { detail: "down" } }); }],
  ["empty words", 0, /No speech heard.*not created/, c => { c.transcribe = async () => ({ json: { text: "" } }); }],
  ["a recorder whose stop() throws", 0, /Nothing was recorded.*not created/, (c, page) => page.evaluate(() => { window.__stopThrow = true; })],
  ["a hub error on create", 1, /not confirmed \(HTTP 500\)\. Check the board before retrying; draft kept/, c => { c.create = async () => ({ status: 500, json: { detail: "boom" } }); }],
  ["a refused create", 1, /Task not created: no such team\. Draft kept/, c => { c.create = async () => ({ status: 422, json: { detail: { error: "no such team" } } }); }],
]) {
  test(`${how} on Create after ${what} makes no extra request`, async () => {
    const { page, errors, calls, control } = await setup(how === "double tap" ? 390 : 1280);
    try {
      const { button, title, submit, note } = await openForm(page);
      await title.fill("Typed first");
      await button(TITLE).click();
      await button(STOP).waitFor();
      await arrange(control, page);
      await twice(page, submit, title);
      // Wait for the outcome the page shows, then watch a while longer, so an
      // extra request sent late is still counted and the outcome still stands.
      await note.filter({ hasText: text }).waitFor();
      await later(300);
      assert.match(await note.allTextContents().then(t => t.join(" ")), text);
      assert.equal(calls.tasks.length, posts);
      assert.equal(await title.inputValue(), posts ? "Typed first fix the login page" : "Typed first");
      // A later, separate press is a retry.
      control.create = null;
      await later(RETRY_MS);
      await submit.click();
      await closed(page);
      assert.equal(calls.tasks.length, posts + 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

// A press after an edit is a new try, not the second half of a gesture.
for (const [edit, press] of [["a new title", "Enter"], ["a new title", "click"], ["new details", "Enter"], ["new details", "click"], ["a file", "click"], ["another assignee", "click"]]) {
  test(`Create after a failed dictation and ${edit} goes at once: ${press}`, async () => {
    const { page, errors, calls, control } = await setup();
    control.transcribe = async () => ({ status: 502, json: { detail: "down" } });
    const file = "c".repeat(64) + ".file.notes.txt";
    await page.route("**/attachments", r => (r.request().method() === "POST" ? r.fulfill({ json: { name: file } }) : r.fallback()));
    try {
      const { form, button, title, details, submit, note } = await openForm(page);
      await title.fill("Typed first");
      await button(TITLE).click();
      await button(STOP).waitFor();
      await submit.click();
      await note.filter({ hasText: "not created" }).waitFor();
      const field = edit === "new details" ? details : title;
      if (edit === "a new title") await title.fill("New title");
      if (edit === "new details") await details.fill("New details");
      if (edit === "a file") {
        await form.locator("input[type=file]").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") });
        await form.locator(".compose-image").waitFor();
      }
      if (edit === "another assignee") await form.getByRole("combobox").selectOption("tapir");
      if (press === "Enter") await field.press("Enter"); else await submit.click();
      await closed(page);
      assert.deepEqual(calls.tasks, [{ title: edit === "a new title" ? "New title" : "Typed first",
        description: edit === "new details" ? "New details" : null, attachments: edit === "a file" ? [file] : [],
        assignee: edit === "another assignee" ? "tapir" : "ferret" }]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("Enter held on the Create button past the pause after a failure makes one request", async () => {
  const { page, errors, calls, control } = await setup();
  control.create = async () => ({ status: 500, json: { detail: "boom" } });
  try {
    const { title, submit } = await openForm(page);
    await title.fill("Typed only");
    await submit.focus();
    await page.keyboard.down("Enter");
    await later(RETRY_MS);
    await submit.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.down("Enter"); // still held: these repeat
    await page.keyboard.up("Enter");
    await later(200);
    assert.equal(calls.tasks.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const name of [TITLE, DETAILS]) {
  test(`Create clicked straight after "${name}", with the permission prompt open, waits`, async () => {
    const { page, errors, calls } = await setup();
    try {
      const { button, title, submit } = await openForm(page);
      await title.fill("Typed first");
      await page.evaluate(() => { window.__holdMic = true; });
      const mic = await button(name).boundingBox(), go = await submit.boundingBox();
      const at = b => [b.x + b.width / 2, b.y + b.height / 2];
      // Two real clicks, with nothing awaited between them.
      await Promise.all([page.mouse.click(...at(mic)), page.mouse.click(...at(go))]);
      await later(300);
      assert.deepEqual(calls.tasks, []);
      assert.equal(await page.locator("dialog.task-dialog").count(), 1);
      await page.evaluate(() => window.__releaseMic());
      await button(STOP).waitFor();
      await submit.click();
      await closed(page);
      assert.equal(calls.tasks.length, 1);
      assert.ok(JSON.stringify(calls.tasks[0]).includes("fix the login page"));
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

// Back from an agent's page to the board, with the popup open.
async function openThenBack(page) {
  await page.goto(base + "#/");
  await page.locator(".task-composer").waitFor();
  const form = await openForm(page);
  return { ...form, back: async () => {
    await page.goBack();
    await page.waitForFunction(() => location.hash === "#/");
  } };
}

for (const phase of ["starting", "recording", "waiting to create", "only typed"]) {
  test(`Back while ${phase} closes the popup, frees the mic and keeps the draft and the words`, async () => {
    const { page, errors, calls, control } = await setup(390);
    const held = holdTranscription(control);
    try {
      const { button, title, submit, back } = await openThenBack(page);
      await title.fill("Typed first");
      const talked = phase !== "only typed";
      if (phase === "starting") await page.evaluate(() => { window.__holdMic = true; });
      if (talked) await button(TITLE).click();
      if (phase === "starting") await page.waitForFunction(() => window.__releaseMic);
      else if (talked) await button(STOP).waitFor();
      if (phase === "waiting to create") { await submit.click(); await page.locator(".mic.transcribing").waitFor(); }
      await back();
      await closed(page);
      if (phase === "starting") await page.evaluate(() => { window.__holdMic = false; window.__releaseMic(); });
      held.answer?.({ json: { text: "too late" } });
      await later(300);
      assert.deepEqual(await mics(page), talked ? { opened: 1, closed: 1 } : { opened: 0, closed: 0 });
      assert.deepEqual(calls.tasks, []);
      const again = await openForm(page);
      if (/recording|waiting/.test(phase)) await page.waitForFunction(() => document.querySelector("dialog .task-title").value === "Typed first too late");
      else assert.equal(await again.title.inputValue(), "Typed first");
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const outcome of ["created", "refused"]) {
  test(`Back while the task is on the wire waits for the answer: ${outcome}`, async () => {
    const { page, errors, calls, control } = await setup(390);
    let answer;
    control.create = () => new Promise(resolve => { answer = resolve; });
    try {
      const { title, submit, note, back } = await openThenBack(page);
      await title.fill("Only once");
      await submit.click();
      await page.waitForFunction(() => document.querySelector("dialog .task-title").readOnly);
      await back();
      await later(200);
      assert.equal(await submit.isDisabled(), true, "still locked, so it cannot go twice");
      assert.equal(calls.tasks.length, 1);
      answer(outcome === "refused" ? { status: 422, json: { detail: { error: "no such team" } } } : null);
      if (outcome === "created") {
        await closed(page);
        await page.getByRole("status").filter({ hasText: "Created task #101 · assigned to ferret." }).waitFor();
        const again = await openForm(page);
        assert.equal(await again.title.inputValue(), "", "no draft left to create again");
      } else {
        await note.filter({ hasText: "Task not created: no such team. Draft kept." }).waitFor();
        assert.equal(await title.inputValue(), "Only once");
      }
      assert.equal(calls.tasks.length, 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

// A hub that takes the create and never finishes its answer: nothing at all,
// or the headers and half a body. finish() sends the rest, too late.
async function stuckHub(page, headers) {
  const hub = { posts: 0 };
  const server = createServer((req, res) => {
    hub.posts++;
    if (headers) { res.writeHead(201, { "content-type": "application/json" }); res.write('{"task":'); }
    hub.finish = () => {
      if (!headers) { res.writeHead(201, { "content-type": "application/json" }); res.write('{"task":'); }
      res.end('{"id":101,"assignee":"ferret"}}');
    };
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  await page.route("**/tasks", r => r.continue({ url: `http://127.0.0.1:${server.address().port}/tasks` }));
  hub.close = () => { server.closeAllConnections(); server.close(); };
  return hub;
}

for (const headers of [false, true]) for (const withBack of [false, true]) {
  test(`a create that gets ${headers ? "headers but no end of the body" : "no answer"} unlocks after 20 s${withBack ? ", Back pressed meanwhile" : ""}`, async () => {
    const { page, errors } = await setup(390);
    const hub = await stuckHub(page, headers);
    try {
      await page.clock.install();
      const { title, submit, note, back } = await openThenBack(page);
      const dialog = page.locator("dialog.task-dialog"), close = dialog.getByRole("button", { name: "close" });
      await title.fill("Only once");
      await submit.click();
      while (!hub.posts) await later(20);
      if (withBack) await back();
      await page.clock.runFor(15_000);
      assert.equal(await close.isDisabled(), true, "still waiting");
      await page.clock.runFor(6_000);
      await note.filter({ hasText: "Creation not confirmed. Check the board before retrying; draft kept." }).waitFor();
      assert.equal(await title.inputValue(), "Only once");
      hub.finish(); // too late: nothing changes
      await later(200);
      await page.clock.runFor(30_000);
      assert.equal(hub.posts, 1, "never retried by itself");
      assert.equal(await dialog.count(), 1);
      assert.equal(await title.inputValue(), "Only once");
      assert.equal(await page.getByText("Created task #101").count(), 0);
      assert.equal(await submit.isEnabled(), true);
      if (withBack) await page.keyboard.press("Escape"); else await close.click();
      await closed(page);
      const again = await openForm(page);
      assert.equal(await again.title.inputValue(), "Only once");
      assert.deepEqual(errors, []);
    } finally { hub.close(); await page.close(); }
  });
}

test("a popup opened before the page change's own event arrives stays; Back then closes it", async () => {
  const { page, errors } = await setup();
  try {
    // First in line for hashchange: holds each event until told to pass it on.
    await page.addInitScript(() => addEventListener("hashchange", e => {
      if (!window.__holdHash) return;
      e.stopImmediatePropagation();
      window.__passHash = () => { window.__holdHash = false; dispatchEvent(new HashChangeEvent("hashchange")); };
    }, true));
    await page.goto(base + "#/agent/stoat");
    await page.locator(".focus-top").getByRole("button", { name: "Create task for stoat" }).waitFor();
    await page.evaluate(() => { window.__holdHash = true; });
    await page.keyboard.press("Alt+BracketRight");
    await page.waitForFunction(() => window.__passHash);
    const user = await page.evaluate(() => location.hash.slice("#/agent/".length));
    assert.notEqual(user, "stoat");
    await page.keyboard.press("Alt+KeyT");
    const dialog = page.getByRole("dialog", { name: `New task for ${user}` });
    await dialog.waitFor();
    await later(200); // its own hashchange listener is in place
    await page.evaluate(() => window.__passHash());
    await page.locator(".focus-top").getByRole("button", { name: `Create task for ${user}`, includeHidden: true }).waitFor({ state: "attached" });
    await later(200);
    assert.equal(await dialog.count(), 1);
    await page.goBack();
    await closed(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a popup opened over a chat dictation does not start a second recording", async () => {
  const { page, errors } = await setup();
  try {
    await page.goto(base + "#/agent/ferret");
    await page.locator(".composer").getByRole("button", { name: "Dictate a message" }).first().click();
    await page.locator(".composer").getByRole("button", { name: STOP }).waitFor();
    await page.locator(".focus-top").getByRole("button", { name: "Create task for ferret" }).click();
    const dialog = page.locator("dialog.task-dialog");
    await dialog.getByRole("button", { name: TITLE }).click();
    await dialog.getByRole("status").filter({ hasText: "Another recording is running" }).waitFor();
    assert.deepEqual(await mics(page), { opened: 1, closed: 0 });
    // The chat's dictation goes on; once it ends, the form's mic works.
    await dialog.getByRole("button", { name: "close" }).click();
    await page.locator(".composer").getByRole("button", { name: STOP }).click();
    await page.waitForFunction(() => document.querySelector(".composer textarea").value === "fix the login page");
    await page.locator(".focus-top").getByRole("button", { name: "Create task for ferret" }).click();
    await dialog.getByRole("button", { name: TITLE }).click();
    await dialog.getByRole("button", { name: STOP }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("typing on after the mic starts: the words go where the cursor is now, and it follows them", async () => {
  const { page, errors } = await setup();
  try {
    const { button, title } = await openForm(page);
    await title.fill("Now");
    await button(TITLE).click();
    await button(STOP).waitFor();
    await title.focus();
    await title.press("End");
    await page.keyboard.type(" please today");
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
    await page.evaluate(() => document.querySelector("dialog .mic.recording").click()); // keeps focus in the title
    await page.waitForFunction(() => document.querySelector("dialog .task-title").value.includes("login"));
    await page.keyboard.type(" page"); // after the words
    assert.equal(await title.inputValue(), "Now please fix the login page page today");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("no mic without speech to text, or in a browser that cannot record", async () => {
  for (const [voice, noRecorder] of [[{ stt: false, tts: true }, false], [{ stt: true, tts: true }, true]]) {
    const { page, errors, calls } = await setup(390, voice);
    try {
      if (noRecorder) await page.addInitScript(() => { delete window.MediaRecorder; });
      const { form, title, submit } = await openForm(page);
      await later(300);
      assert.equal(await form.locator(".mic").count(), 0);
      await title.fill("Typed only");
      await submit.click();
      await closed(page);
      assert.deepEqual(calls.tasks.map(t => t.title), ["Typed only"]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
});

// The mic button loses the focus when it is switched off, so nothing on the
// page has it when the words come. The board's form then takes the hold keys
// only if the focus is put back into it.
const focused = page => page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName);
const keysFrom = async page => {
  await page.evaluate(() => {
    window.__passed = 0;
    addEventListener("keydown", e => { if (e.code === "KeyD" && !e.defaultPrevented) window.__passed++; });
  });
  return { hold: async () => { for (const key of ["Control", "Shift", "KeyD"]) await page.keyboard.down(key); },
    letGo: async () => { for (const key of ["KeyD", "Shift", "Control"]) await page.keyboard.up(key); } };
};
for (const [name, field, other] of [[TITLE, "title", "details"], [DETAILS, "details", "title"]]) {
  test(`the hold keys work on the board after the mic button was clicked: ${field}`, async () => {
    const { page, errors, calls } = await setup();
    try {
      const form = await openForm(page, "board");
      await form[other].fill("untouched");
      await form[field].fill("Now please");
      await form[field].evaluate(el => el.setSelectionRange(3, 3));
      const keys = await keysFrom(page);
      await form.button(name).click();
      await form.button(STOP).click();
      await page.waitForFunction(() => [...document.querySelectorAll(".task-composer input, .task-composer textarea")].some(e => e.value === "Now fix the login page please"));
      // The cursor is after the words, so the next ones follow them.
      await keys.hold();
      await form.button(STOP).waitFor();
      await later(400);
      await keys.letGo();
      await page.waitForFunction(() => [...document.querySelectorAll(".task-composer input, .task-composer textarea")].some(e => e.value === "Now fix the login page fix the login page please"));
      assert.equal(await form[other].inputValue(), "untouched");
      assert.equal(calls.transcribe, 2);
      assert.equal(await page.evaluate(() => window.__passed), 0); // none reached the browser
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("the hold keys work on the board after a dictation without speech", async () => {
  const { page, errors, control } = await setup();
  try {
    control.transcribe = async () => ({ json: { text: "" } });
    const { button } = await openForm(page, "board");
    const keys = await keysFrom(page);
    await button(TITLE).click();
    await button(STOP).click();
    await page.waitForFunction(() => document.querySelector(".task-composer").textContent.includes("no speech heard"));
    assert.equal(await focused(page), "Task title");
    await keys.hold();
    await button(STOP).waitFor();
    await keys.letGo();
    assert.equal(await page.evaluate(() => window.__passed), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("in the popup a second hold after a click on the title's mic goes to the details", async () => {
  const { page, errors } = await setup();
  try {
    const { button, title } = await openForm(page);
    const keys = await keysFrom(page);
    await button(TITLE).click();
    await button(STOP).click();
    await page.waitForFunction(() => document.querySelector("dialog .task-title").value === "fix the login page");
    await button(TITLE).waitFor();
    await keys.hold();
    await button(STOP).waitFor();
    await later(400);
    await keys.letGo();
    await page.waitForFunction(() => document.querySelector("dialog .task-composer textarea").value === "fix the login page");
    assert.equal(await title.inputValue(), "fix the login page");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a dictation takes the focus from nothing else, and brings up no phone keyboard", async () => {
  for (const width of [1280, 390]) {
    const { page, errors, control } = await setup(width);
    try {
      const { button, title } = await openForm(page, "board");
      const held = holdTranscription(control);
      await button(TITLE).click();
      await button(STOP).click();
      if (width === 1280) await page.locator(".task-composer select").first().focus();
      held.answer({ json: { text: "fix the login page" } });
      await page.waitForFunction(() => document.querySelector(".task-title").value === "fix the login page");
      assert.equal(await focused(page), width === 1280 ? "Task assignee" : "BODY");
      assert.equal(await title.inputValue(), "fix the login page");
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
});

test("on the board the keys stay with the form while the words are on the way, and after a slip", async () => {
  const { page, errors, calls } = await setup();
  try {
    let answer;
    const held = new Promise(resolve => { answer = resolve; });
    await page.route("**/voice/transcribe", async r => { calls.transcribe++; await held; await r.fulfill({ json: { text: "fix the login page" } }); });
    const { button, title } = await openForm(page, "board");
    const keys = await keysFrom(page);
    const passed = () => page.evaluate(() => window.__passed);
    // A slip: let go before the mic is open. It records nothing and says nothing.
    await button(TITLE).focus();
    await keys.hold(); await keys.letGo();
    await button(TITLE).waitFor();
    await page.evaluate(() => document.activeElement.blur()); // as when the button is switched off
    await keys.hold();
    await button(STOP).waitFor();
    await later(400);
    await keys.letGo();
    // The words are on the way: the keys do nothing, also not in the browser.
    await page.waitForFunction(() => !document.querySelector(".task-composer .mic.recording"));
    await page.evaluate(() => document.activeElement.blur());
    await keys.hold(); await keys.letGo();
    assert.equal(await passed(), 0);
    answer();
    await page.waitForFunction(() => document.querySelector(".task-composer .task-title").value === "fix the login page");
    assert.equal(calls.transcribe, 1);
    // A press on the page beside the form ends it.
    await title.evaluate(el => el.blur());
    await page.locator(".board .colhead").first().click();
    await keys.hold(); await keys.letGo();
    assert.equal(await passed(), 1);
    assert.equal(await page.locator(".task-composer .mic.recording").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
