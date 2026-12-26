// Run with `npm run test:browser` (see fixtures/browser.js).
// Hold Cmd+Shift+D (Ctrl+Shift+D off the Mac) in the new-task form: the popup
// and the board's form. The microphone and the recorder are stubbed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, openPage } from "./fixtures/browser.js";
import { mock } from "./fixtures/mobile-state.js";
import { stubs } from "./fixtures/voice-stubs.js";

let browser, base;
launch(started => ({ browser, base } = started));

const later = ms => new Promise(resolve => setTimeout(resolve, ms));
const HELD_MS = 400; // longer than a slip (HOLD_MIN_MS in voice.js)

// The popup for ferret over ferret's chat, or the board's own form.
async function setup({ where = "popup", mac = false, stt = true } = {}) {
  const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.addInitScript(stubs);
  if (mac) await page.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }));
  await page.addInitScript(() => {
    window.__keys = { prevented: 0, passed: 0 };
    addEventListener("keydown", e => { if (e.code === "KeyD") window.__keys[e.defaultPrevented ? "prevented" : "passed"]++; });
  });
  await mock(page);
  const calls = { transcribe: 0, tasks: 0 };
  await page.route("**/voice", r => r.fulfill({ json: { voices: ["eve"], default_voice: "eve", max_text: 5000, max_audio_bytes: 10485760, stt, tts: true } }));
  await page.route("**/voice/transcribe", r => { calls.transcribe++; return r.fulfill({ json: { text: "please land it" } }); });
  await page.route("**/tasks", r => { calls.tasks++; return r.fulfill({ status: 500, json: {} }); });
  await page.goto(base + (where === "popup" ? "#/agent/ferret" : "#/"));
  const chat = page.locator(".composer textarea");
  if (where === "popup") {
    await chat.waitFor();
    await page.locator(".focus-top").getByRole("button", { name: "Create task for ferret" }).click();
  }
  const form = page.locator(where === "popup" ? "dialog.task-dialog .task-composer" : ".task-composer");
  await form.waitFor();
  if (stt) await form.getByRole("button", { name: "Dictate the title" }).waitFor();
  const mod = mac ? "Meta" : "Control";
  const press = async () => { for (const key of [mod, "Shift", "KeyD"]) await page.keyboard.down(key); };
  const release = async () => { for (const key of ["KeyD", "Shift", mod]) await page.keyboard.up(key); };
  return {
    page, errors, calls, form, chat, mod, press, release,
    title: form.getByRole("textbox", { name: "Task title" }), details: form.getByRole("textbox", { name: "Task details" }),
    recording: () => form.locator(".mic.recording").waitFor(),
    has: (field, text) => field.elementHandle().then(el => page.waitForFunction(([e, t]) => e.value === t, [el, text])),
    mics: () => page.evaluate(() => ({ started: window.__recStarts, closed: window.__micStops })),
  };
}
const focused = field => field.evaluate(el => document.activeElement === el);

for (const where of ["popup", "board"]) for (const mac of [false, true]) for (const name of ["title", "details"]) {
  test(`holding in the ${name} puts the words at its cursor and keeps the focus: ${where}${mac ? " on a Mac" : ""}`, async () => {
    const s = await setup({ where, mac });
    const { page, errors, calls, press, recording, has, mics } = s;
    const field = s[name], other = name === "title" ? s.details : s.title;
    try {
      await other.fill("Other");
      await field.fill("Now today");
      await field.evaluate(el => el.setSelectionRange(3, 3));
      await press(); await recording();
      for (let i = 0; i < 3; i++) await page.keyboard.down("KeyD"); // held: these repeat
      await later(HELD_MS);
      assert.equal(await page.locator(".mic.recording").count(), 1);
      if (mac) await page.keyboard.up("Meta"); // macOS sends no keyup for D
      else await page.keyboard.up("KeyD");
      await has(field, "Now please land it today");
      assert.equal(await focused(field), true);
      assert.equal(await field.evaluate(el => el.selectionStart), "Now please land it".length);
      assert.equal(await other.inputValue(), "Other");
      await later(200);
      assert.deepEqual(await mics(), { started: 1, closed: 1 });
      assert.deepEqual(calls, { transcribe: 1, tasks: 0 });
      assert.equal((await page.evaluate(() => window.__keys)).passed, 0);
      if (where === "popup") assert.equal(await s.chat.inputValue(), "");
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const where of ["popup", "board"]) for (const control of ["Task assignee", "+ attach files", "Dictate the title", "Dictate the details"]) {
  test(`with the focus on "${control}" the words go to the empty title, then to the details: ${where}`, async () => {
    const { page, errors, form, title, details, press, release, recording, has, mics } = await setup({ where });
    try {
      const target = control === "Task assignee" ? form.getByRole("combobox") : form.getByRole("button", { name: control });
      const chosen = await form.getByRole("combobox").inputValue();
      for (const field of [title, details]) {
        // The form switches its other mic back on a moment after the words are in.
        await target.elementHandle().then(el => el.waitForElementState("enabled"));
        await target.focus();
        await press(); await recording(); await later(HELD_MS); await release();
        await has(field, "please land it");
        await form.getByRole("button", { name: "Dictate the title" }).waitFor();
      }
      assert.equal(await title.inputValue(), "please land it");
      assert.equal(await form.getByRole("combobox").inputValue(), chosen);
      assert.deepEqual(await mics(), { started: 2, closed: 2 });
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("closing the popup while holding frees the mic, keeps the words for that form, and the chat does not take over", async () => {
  const { page, errors, calls, form, chat, press, release, recording, mics } = await setup();
  try {
    await press(); await recording(); await later(HELD_MS);
    await page.locator("dialog.task-dialog").getByRole("button", { name: "close" }).evaluate(el => el.click());
    await form.waitFor({ state: "detached" });
    await chat.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.down("KeyD"); // still held: these repeat
    await release();
    await later(200);
    assert.deepEqual(await mics(), { started: 1, closed: 1 });
    assert.equal(calls.transcribe, 1);
    assert.equal(await chat.inputValue(), "");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("the window losing the focus while holding stops the recording", async () => {
  const { page, errors, title, press, recording, has, mics } = await setup();
  try {
    await press(); await recording(); await later(HELD_MS);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await has(title, "please land it");
    assert.deepEqual(await mics(), { started: 1, closed: 1 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const mine of ["title", "details"]) {
  test(`the keys leave a recording started with the title's button alone, from the ${mine}`, async () => {
    const s = await setup();
    const { page, errors, form, press, release, recording, mics } = s;
    try {
      await form.getByRole("button", { name: "Dictate the title" }).click();
      await recording();
      await s[mine].focus();
      await press(); await later(HELD_MS); await release();
      await later(100);
      assert.deepEqual(await mics(), { started: 1, closed: 0 });
      assert.equal(await form.getByRole("status").count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("a dialog over the popup keeps its mics off", async () => {
  const { page, errors, press, release, mics } = await setup();
  try {
    await page.evaluate(() => { const d = document.createElement("dialog"); d.append("Sure?"); document.body.append(d); d.showModal(); });
    await press(); await later(HELD_MS); await release();
    assert.deepEqual(await mics(), { started: 0, closed: 0 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("without speech to text nothing records, and the chat behind stays quiet", async () => {
  const { page, errors, calls, title, press, release, mics } = await setup({ stt: false });
  try {
    await title.focus();
    await press(); await later(HELD_MS); await release();
    assert.deepEqual(await mics(), { started: 0, closed: 0 });
    assert.equal(calls.transcribe, 0);
    assert.equal(await title.inputValue(), "");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("the board's form leaves the keys to the browser when the focus is elsewhere", async () => {
  const { page, errors, press, release, mics } = await setup({ where: "board" });
  try {
    await page.evaluate(() => document.activeElement.blur());
    await press(); await later(HELD_MS); await release();
    assert.deepEqual(await mics(), { started: 0, closed: 0 });
    assert.deepEqual(await page.evaluate(() => window.__keys), { prevented: 0, passed: 1 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [mac, key] of [[false, "Ctrl+Shift+D"], [true, "⌘⇧D"]]) {
  test(`both mic buttons' tooltips name ${key}`, async () => {
    const { page, form } = await setup({ mac });
    try {
      for (const name of ["Dictate the title", "Dictate the details"]) {
        assert.ok((await form.getByRole("button", { name }).getAttribute("title")).includes(`hold ${key}`));
      }
    } finally { await page.close(); }
  });
}
