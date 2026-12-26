// Run with `npm run test:browser` (see fixtures/browser.js).
// Hold Cmd+Shift+D (Ctrl+Shift+D off the Mac) in a chat with an agent to
// dictate, let go to stop. The microphone and the recorder are stubbed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, openPage } from "./fixtures/browser.js";
import { mock } from "./fixtures/mobile-state.js";
import { stubs } from "./fixtures/voice-stubs.js";

let browser, base;
launch(started => ({ browser, base } = started));

const later = ms => new Promise(resolve => setTimeout(resolve, ms));
const HELD_MS = 400; // longer than a slip (HOLD_MIN_MS in voice.js)

async function setup({ mac = false, hash = "#/agent/stoat" } = {}) {
  const { page, errors } = await openPage(browser, { viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.addInitScript(stubs);
  if (mac) await page.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }));
  // What the browser itself would still act on, and the repeats a held key sends.
  await page.addInitScript(() => {
    window.__keys = { prevented: 0, passed: 0 };
    addEventListener("keydown", e => { if (e.code === "KeyD") window.__keys[e.defaultPrevented ? "prevented" : "passed"]++; });
  });
  await mock(page);
  const calls = { transcribe: 0 };
  await page.route("**/voice", r => r.fulfill({ json: { voices: ["eve"], default_voice: "eve", max_text: 5000, max_audio_bytes: 10485760, stt: true, tts: true } }));
  await page.route("**/voice/transcribe", r => { calls.transcribe++; return r.fulfill({ json: { text: "please land it" } }); });
  await page.goto(base + hash);
  const mod = mac ? "Meta" : "Control";
  return {
    page, errors, calls, mod, box: page.locator(".composer textarea"),
    press: async () => { for (const key of [mod, "Shift", "KeyD"]) await page.keyboard.down(key); },
    recording: () => page.locator(".composer .mic.recording").waitFor(),
    words: () => page.waitForFunction(() => document.querySelector(".composer textarea").value.includes("please land it")),
    mics: () => page.evaluate(() => ({ started: window.__recStarts, closed: window.__micStops })),
  };
}
const ready = page => page.getByRole("button", { name: "Dictate a message" }).waitFor();

const blur = page => page.evaluate(() => window.dispatchEvent(new Event("blur")));
const hide = page => page.evaluate(() => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  document.dispatchEvent(new Event("visibilitychange"));
});
for (const [how, mac, letGo] of [
  ["D", false, page => page.keyboard.up("KeyD")],
  ["Shift", false, page => page.keyboard.up("Shift")],
  ["Ctrl", false, page => page.keyboard.up("Control")],
  ["Cmd on a Mac, with no keyup for D", true, page => page.keyboard.up("Meta")],
  ["the window's focus", false, blur],
  ["the page, now hidden", false, hide],
]) {
  test(`holding records and letting go of ${how} inserts the words`, async () => {
    const { page, errors, calls, box, press, recording, words, mics } = await setup({ mac });
    try {
      await ready(page);
      await press();
      await recording();
      for (let i = 0; i < 3; i++) await page.keyboard.down("KeyD"); // held: these repeat
      await later(HELD_MS);
      assert.deepEqual(await mics(), { started: 1, closed: 0 });
      await letGo(page);
      await words();
      assert.deepEqual(await mics(), { started: 1, closed: 1 });
      if (how !== "D") for (let i = 0; i < 3; i++) await page.keyboard.down("KeyD"); // still held: these repeat
      await later(100);
      assert.equal(await box.inputValue(), "please land it");
      assert.equal((await mics()).started, 1);
      assert.equal(calls.transcribe, 1);
      assert.equal((await page.evaluate(() => window.__keys)).passed, 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("works with nothing focused, and puts the words at the cursor when the box has it", async () => {
  const { page, errors, box, press, recording, words } = await setup();
  try {
    await ready(page);
    await page.evaluate(() => document.activeElement.blur());
    await press(); await recording(); await later(HELD_MS);
    await page.keyboard.up("KeyD"); await words();
    await page.keyboard.up("Shift"); await page.keyboard.up("Control");
    await box.fill("Now today");
    await box.press("End");
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
    await press(); await recording(); await later(HELD_MS);
    await page.keyboard.up("KeyD"); await words();
    await page.keyboard.up("Shift"); await page.keyboard.up("Control");
    await page.keyboard.type(" and rest");
    assert.equal(await box.inputValue(), "Now please land it and rest today");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a short press transcribes nothing and frees the mic", async () => {
  const { page, errors, calls, box, press, recording, words, mics } = await setup();
  try {
    await ready(page);
    await page.evaluate(() => { const real = performance.now.bind(performance), t = real(); performance.now = () => window.__slow ? real() : t; });
    await press(); await recording();
    await page.keyboard.up("KeyD");
    await ready(page);
    await later(200);
    assert.deepEqual(await mics(), { started: 1, closed: 1 });
    assert.equal(calls.transcribe, 0);
    assert.equal(await box.inputValue(), "");
    // The next hold records as usual.
    await page.evaluate(() => { window.__slow = true; });
    await press(); await recording(); await later(HELD_MS);
    await page.keyboard.up("KeyD"); await words();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("letting go while the browser still asks for the mic records nothing later", async () => {
  const { page, errors, calls, press, mics } = await setup();
  try {
    await ready(page);
    await page.evaluate(() => { window.__holdMic = true; });
    await press();
    await page.locator(".composer .mic.starting").waitFor();
    await later(HELD_MS);
    await blur(page); // the permission prompt takes the focus
    await page.locator(".compose-status.error", { hasText: "not open yet" }).waitFor();
    await page.evaluate(() => window.__releaseMic());
    await page.waitForFunction(() => window.__micStops === 1);
    assert.deepEqual(await mics(), { started: 0, closed: 1 });
    assert.equal(calls.transcribe, 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a recording started with the button is not the key's to stop", async () => {
  const { page, errors, press, mics } = await setup();
  try {
    await page.getByRole("button", { name: "Dictate a message" }).click();
    await page.getByRole("button", { name: "Stop dictation" }).waitFor();
    await press(); await later(HELD_MS); await page.keyboard.up("KeyD");
    await later(100);
    assert.deepEqual(await mics(), { started: 1, closed: 0 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("leaving the agent while holding frees the mic and keeps what was said", async () => {
  const { page, errors, calls, press, recording, mics } = await setup();
  try {
    await ready(page);
    await press(); await recording(); await later(HELD_MS);
    await page.evaluate(() => { location.hash = "#/agent/ferret"; });
    await page.waitForFunction(() => window.__micStops === 1);
    await page.keyboard.down("KeyD"); // still held: a repeat
    await page.keyboard.up("KeyD");
    await later(200);
    assert.deepEqual(await mics(), { started: 1, closed: 1 });
    assert.equal(calls.transcribe, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("does nothing on a page with no message box, and leaves the key to the browser", async () => {
  const { page, errors, press, mics } = await setup({ hash: "#/" });
  try {
    await page.locator(".task-title").first().waitFor();
    await press(); await later(HELD_MS); await page.keyboard.up("KeyD");
    assert.deepEqual(await mics(), { started: 0, closed: 0 });
    assert.deepEqual(await page.evaluate(() => window.__keys), { prevented: 0, passed: 1 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("does nothing in walkie-talkie mode", async () => {
  const { page, errors, press, mics } = await setup();
  try {
    await page.getByRole("button", { name: "Walkie-talkie mode" }).click();
    await page.locator(".walkie").waitFor();
    await page.locator(".walkie-talk").focus();
    await page.keyboard.press("Enter"); // walkie records
    await page.waitForFunction(() => window.__recStarts === 1);
    await press(); await later(HELD_MS); await page.keyboard.up("KeyD");
    assert.deepEqual(await mics(), { started: 1, closed: 0 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("does nothing under the task form while its mic records", async () => {
  const { page, errors, press, mics } = await setup();
  try {
    await ready(page);
    await page.locator(".focus-top").getByRole("button", { name: "Create task for stoat" }).click();
    const dialog = page.locator("dialog.task-dialog");
    await dialog.getByRole("button", { name: "Dictate the title" }).click();
    await dialog.getByRole("button", { name: "Stop dictation" }).waitFor();
    await press(); await later(HELD_MS); await page.keyboard.up("KeyD");
    assert.deepEqual(await mics(), { started: 1, closed: 0 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("an open task form over a focused conversation takes the keys, and the chat records nothing", async () => {
  const { page, errors, calls, box, press, mics } = await setup();
  try {
    await ready(page);
    await page.keyboard.press("Control+Shift+KeyL");
    await page.locator(".thread.focused").waitFor();
    // The focused conversation covers the button, so press it from code.
    await page.getByRole("button", { name: "Create task for stoat", includeHidden: true }).first().evaluate(el => el.click());
    await page.locator("dialog.task-dialog[open]").waitFor();
    assert.equal(await page.locator(".thread.focused").count(), 1);
    await press(); await page.locator(".task-dialog .mic.recording").waitFor();
    assert.equal(await page.locator(".composer .mic.recording").count(), 0);
    await later(HELD_MS); await page.keyboard.up("KeyD");
    await page.waitForFunction(() => document.querySelector(".task-dialog .task-title").value === "please land it");
    await later(200);
    assert.deepEqual(await mics(), { started: 1, closed: 1 });
    assert.equal(calls.transcribe, 1);
    assert.equal(await box.inputValue(), "");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a late error from a cancelled recording leaves the next one alone", async () => {
  const { page, errors, calls, press, recording, words, mics } = await setup();
  try {
    await ready(page);
    await page.evaluate(() => { const real = performance.now.bind(performance), t = real(); performance.now = () => window.__slow ? real() : t; });
    await press(); await recording();
    await page.evaluate(() => { window.__first = window.__recorder; });
    await page.keyboard.up("KeyD");
    await ready(page);
    await page.evaluate(() => { window.__slow = true; });
    await press(); await recording();
    await page.evaluate(() => window.__first.onerror());
    await later(HELD_MS);
    assert.equal(await page.locator(".composer .mic.recording").count(), 1);
    assert.equal(await page.locator(".compose-status.error").count(), 0);
    await page.keyboard.up("KeyD");
    await words();
    assert.deepEqual(await mics(), { started: 2, closed: 2 });
    assert.equal(calls.transcribe, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("hiding the page closes the mic at once, and the words still come when the recorder ends", async () => {
  const { page, errors, calls, press, recording, words, mics } = await setup();
  try {
    await ready(page);
    await page.evaluate(() => { window.__holdStop = true; });
    await press(); await recording(); await later(HELD_MS);
    await hide(page);
    assert.deepEqual(await mics(), { started: 1, closed: 1 });
    await page.locator(".composer .mic.transcribing").waitFor();
    assert.equal(calls.transcribe, 0);
    await page.evaluate(() => window.__releaseStop());
    await words();
    assert.equal(calls.transcribe, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("D still held after switching agents types nothing; a fresh D types", async () => {
  const { page, errors, press, recording } = await setup();
  try {
    await ready(page);
    await press(); await recording(); await later(HELD_MS);
    await page.evaluate(() => { location.hash = "#/agent/ferret"; });
    const box = page.getByRole("textbox", { name: "Message ferret as owner" });
    await box.focus();
    await page.keyboard.up("Control"); await page.keyboard.up("Shift");
    for (let i = 0; i < 3; i++) await page.keyboard.down("KeyD");
    assert.equal(await box.inputValue(), "");
    await page.keyboard.up("KeyD");
    await page.keyboard.press("KeyD");
    assert.equal(await box.inputValue(), "d");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [mac, key, aria] of [[false, "Ctrl+Shift+D", "Control+Shift+D"], [true, "⌘⇧D", "Meta+Shift+D"]]) {
  test(`the mic button's tooltip names ${key}`, async () => {
    const { page } = await setup({ mac });
    try {
      const mic = page.getByRole("button", { name: "Dictate a message" });
      assert.match(await mic.getAttribute("title"), new RegExp(`hold ${key.replaceAll("+", "\\+")}`));
      assert.equal(await mic.getAttribute("aria-keyshortcuts"), aria);
    } finally { await page.close(); }
  });
}
