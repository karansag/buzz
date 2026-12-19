// Voice: dictation into the composer and agent messages read aloud.
// The microphone, the recorder and audio playback are stubbed in the page.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { preview } from "vite";
import { chromium } from "playwright";
import { fixture, mock, now } from "./fixtures/mobile-state.js";

let browser, server, base;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
  base = `http://127.0.0.1:${server.httpServer.address().port}/portal.html`;
  browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });
});
after(async () => {
  await browser?.close();
  if (server) await new Promise(resolve => server.httpServer.close(resolve));
});

// Stand-ins for the phone's hardware, installed before the page's own code.
// Window flags steer them: __holdMic delays the mic grant, __recThrow makes
// the recorder fail ("ctor" or "start"), __playMs sets how long audio plays,
// __blockPlay refuses playback like an autoplay policy.
function stubs() {
  Object.assign(window, { __plays: [], __micStops: 0, __recStarts: 0, __pauses: 0, __audioUrls: 0, __revoked: 0 });
  const stream = () => ({ getTracks: () => [{ stop: () => { window.__micStops++; } }] });
  navigator.mediaDevices.getUserMedia = () => window.__holdMic
    ? new Promise(resolve => { window.__releaseMic = () => resolve(stream()); })
    : Promise.resolve(stream());
  window.MediaRecorder = class {
    static isTypeSupported(type) { return type === "audio/mp4"; } // as on iOS Safari
    constructor(s, options) {
      if (window.__recThrow === "ctor") throw new DOMException("no recorder", "NotSupportedError");
      this.mimeType = options?.mimeType || ""; this.state = "inactive";
    }
    start() {
      if (window.__recThrow === "start") throw new DOMException("cannot start", "InvalidStateError");
      window.__recStarts++; this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["fake-m4a"], { type: "audio/mp4" }) });
      setTimeout(() => this.onstop?.(), 0);
    }
  };
  const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = blob => { if (blob.type !== "audio/wav") window.__audioUrls++; return create(blob); };
  URL.revokeObjectURL = url => { window.__revoked++; return revoke(url); };
  // Keep the fake audio from loading: Chrome would fire "error" on its bytes.
  Object.defineProperty(HTMLMediaElement.prototype, "src", {
    configurable: true, get() { return this.__src || ""; }, set(value) { this.__src = value; },
  });
  HTMLMediaElement.prototype.play = function () {
    window.__plays.push(this.src);
    if (window.__blockPlay) return Promise.reject(new DOMException("needs a tap", "NotAllowedError"));
    clearTimeout(this.__timer);
    this.__timer = setTimeout(() => this.onended?.(), window.__playMs ?? 50);
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function () { window.__pauses++; clearTimeout(this.__timer); };
}

async function setup(width, voice = { stt: true, tts: true }) {
  const mobile = width < 500;
  const page = await browser.newPage({ viewport: { width, height: 800 }, isMobile: mobile, hasTouch: mobile });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(stubs);
  const state = fixture();
  state.messages.push({ id: 3, sender: "stoat", recipient: "owner", ts: now,
    content: "Done. See [the PR](https://example.com/pr/1).\n\n```bash\nnpm test\n```\n\nNext I land it 🎉", status: "delivered", attachments: [] });
  await mock(page, state);
  const calls = { speak: [], transcribe: [] };
  await page.route("**/voice", r => r.fulfill({ json: {
    voices: ["eve", "ara", "rex"], default_voice: "eve", max_text: 5000, max_audio_bytes: 10485760, ...voice } }));
  const control = { speak: async () => ({ body: "ID3fake", contentType: "audio/mpeg" }) };
  await page.route("**/voice/speak", async r => {
    calls.speak.push(r.request().postDataJSON());
    const answer = await control.speak(r.request().postDataJSON());
    try { await r.fulfill(answer); } catch { /* the page aborted it */ }
  });
  await page.route("**/voice/transcribe", r => {
    calls.transcribe.push({ type: r.request().headers()["content-type"], body: r.request().postData() });
    return r.fulfill({ json: { text: "please land it" } });
  });
  state.messages.push({ id: 6, sender: "stoat", recipient: "owner", ts: now + 1,
    content: "Second note.", status: "delivered", attachments: [] });
  return { page, errors, state, calls, control };
}

for (const width of [390, 1280]) {
  test(`dictation fills the draft and stops the mic at ${width}px`, async () => {
    const { page, errors, calls } = await setup(width);
    try {
      await page.goto(base + "#/agent/stoat");
      const composer = page.locator(".thread .composer");
      await composer.locator("textarea").fill("Hi,");
      const mic = composer.getByRole("button", { name: "Dictate a message" });
      await mic.click();
      const stop = composer.getByRole("button", { name: "Stop dictation" });
      await stop.waitFor();
      assert.equal(await stop.getAttribute("aria-pressed"), "true");
      const box = await stop.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width);
      if (width < 500) assert.ok(box.height >= 44, `tap target ${box.height}px`);
      await stop.click();
      await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value.includes("land"));
      assert.equal(await composer.locator("textarea").inputValue(), "Hi, please land it");
      assert.deepEqual(calls.transcribe, [{ type: "audio/mp4", body: "fake-m4a" }]);
      assert.equal(await page.evaluate(() => window.__micStops), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  test(`an agent message is read aloud once and replayed from cache at ${width}px`, async () => {
    const { page, errors, calls } = await setup(width);
    try {
      await page.goto(base + "#/agent/stoat");
      const listen = page.getByRole("button", { name: "Read message 3 aloud" });
      await listen.click();
      await page.waitForFunction(() => window.__plays.some(src => src.startsWith("blob:") && !src.includes("wav")));
      assert.deepEqual(calls.speak, [{ text: "Done. See the PR. (code omitted). Next I land it.", voice: "eve" }]);
      // The owner's own messages get no listen button.
      assert.equal(await page.getByRole("button", { name: "Read message 1 aloud" }).count(), 0);
      await page.getByRole("button", { name: "Read message 3 aloud" }).waitFor();
      await page.getByRole("button", { name: "Read message 3 aloud" }).click();
      await page.waitForTimeout(200);
      assert.equal(calls.speak.length, 1, "replay comes from the cache");
      if (width < 500) {
        const box = await page.locator(".msg-speak").first().boundingBox();
        assert.ok(box.height >= 44);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("auto-read reads new agent messages only, in the chosen voice", async () => {
  const { page, errors, state, calls } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.locator(".thread .composer .compose-options-toggle, .thread .composer .voice-pick").first().waitFor();
    await page.evaluate(() => localStorage.setItem("agent-swarm:voice", "rex"));
    const toggle = page.getByRole("button", { name: "Read new messages aloud" });
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await page.waitForTimeout(300);
    assert.equal(calls.speak.length, 0, "turning it on reads nothing old");
    state.messages.push({ id: 10, sender: "stoat", recipient: "owner", ts: now + 5, content: "Landed.", status: "delivered", attachments: [] });
    state.messages.push({ id: 11, sender: "owner", recipient: "stoat", ts: now + 6, content: "Thanks", status: "delivered", attachments: [] });
    await page.waitForFunction(() => document.querySelector('[data-message-id="10"]'), null, { timeout: 15000 });
    await page.waitForFunction(() => window.__plays.length > 1, null, { timeout: 5000 });
    assert.deepEqual(calls.speak, [{ text: "Landed.", voice: "rex" }]);
    assert.equal(await page.evaluate(() => localStorage.getItem("agent-swarm:auto-read:stoat")), "1");
    await toggle.click();
    assert.equal(await page.evaluate(() => localStorage.getItem("agent-swarm:auto-read:stoat")), null);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a refused autoplay asks for a tap instead of failing silently", async () => {
  const { page, errors, calls } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.evaluate(() => { window.__blockPlay = true; });
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    await page.locator(".msg-speak.blocked").waitFor();
    assert.match(await page.locator(".msg-speak.blocked").textContent(), /tap to play/);
    await page.evaluate(() => { window.__blockPlay = false; });
    await page.locator(".msg-speak.blocked").click();
    await page.waitForFunction(() => window.__plays.filter(src => src.startsWith("blob:")).length >= 3);
    assert.equal(calls.speak.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("without voice routes nothing shows; without stt the mic says why", async () => {
  const { page, errors } = await setup(390, { stt: false, tts: true });
  try {
    await page.goto(base + "#/agent/stoat");
    const mic = page.locator(".thread .composer .mic");
    await mic.waitFor();
    assert.equal(await mic.isDisabled(), true);
    assert.match(await mic.getAttribute("title"), /not running/);
    await page.unroute("**/voice");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
  // A hub without the voice routes: the dashboard shows no voice controls.
  const bare = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  try {
    await mock(bare, fixture());
    await bare.route("**/voice", r => r.fulfill({ status: 404, json: { detail: "Not Found" } }));
    await bare.goto(base + "#/agent/stoat");
    await bare.locator(".thread .composer textarea").waitFor();
    await bare.waitForTimeout(300);
    assert.equal(await bare.locator(".mic, .msg-speak, .auto-read").count(), 0);
  } finally { await bare.close(); }
});

const later = ms => new Promise(resolve => setTimeout(resolve, ms));

test("leaving before the mic is granted stops it and records nothing", async () => {
  const { page, errors, calls } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.evaluate(() => { window.__holdMic = true; });
    await page.getByRole("button", { name: "Dictate a message" }).click();
    await page.evaluate(() => { location.hash = "#/"; });
    await page.waitForFunction(() => !document.querySelector(".thread .composer .mic"));
    await page.evaluate(() => window.__releaseMic());
    await page.waitForFunction(() => window.__micStops === 1);
    await later(300);
    assert.equal(await page.evaluate(() => window.__recStarts), 0);
    assert.deepEqual(calls.transcribe, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const where of ["ctor", "start"]) {
  test(`a recorder that fails in ${where} releases the mic and resets the button`, async () => {
    const { page, errors } = await setup(390);
    try {
      await page.goto(base + "#/agent/stoat");
      await page.evaluate(w => { window.__recThrow = w; }, where);
      const mic = page.getByRole("button", { name: "Dictate a message" });
      await mic.click();
      await page.locator(".compose-status.error").waitFor();
      assert.match(await page.locator(".compose-status.error").textContent(), /Could not start recording/);
      assert.equal(await page.evaluate(() => window.__micStops), 1);
      assert.equal(await mic.isEnabled(), true);
      await page.evaluate(() => { window.__recThrow = null; });
      await mic.click();
      await page.getByRole("button", { name: "Stop dictation" }).waitFor();
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("leaving during transcription aborts the upload", async () => {
  const { page, errors } = await setup(390);
  const failed = [];
  page.on("requestfailed", r => { if (r.url().includes("/voice/transcribe")) failed.push(r.failure()?.errorText); });
  let release;
  await page.route("**/voice/transcribe", async r => {
    await new Promise(resolve => { release = resolve; });
    try { await r.fulfill({ json: { text: "too late" } }); } catch { /* aborted */ }
  });
  try {
    await page.goto(base + "#/agent/stoat");
    await page.getByRole("button", { name: "Dictate a message" }).click();
    await page.getByRole("button", { name: "Stop dictation" }).click();
    await page.locator(".mic.transcribing").waitFor();
    await page.evaluate(() => { location.hash = "#/"; });
    await page.waitForFunction(() => !document.querySelector(".thread .composer .mic"));
    await later(200);
    release?.();
    await later(200);
    assert.equal(failed.length, 1, "the transcription request was aborted");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("auto-read reads every message of a burst, in order", async () => {
  const { page, errors, state, calls } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.getByRole("button", { name: "Read new messages aloud" }).click();
    for (const [id, content] of [[20, "First."], [21, "Second."], [22, "Third."]]) {
      state.messages.push({ id, sender: "stoat", recipient: "owner", ts: now + id, content, status: "delivered", attachments: [] });
    }
    await page.waitForFunction(() => document.querySelector('[data-message-id="22"]'), null, { timeout: 15000 });
    await page.waitForFunction(() => window.__plays.filter(s => s.startsWith("blob:")).length >= 4, null, { timeout: 5000 });
    assert.deepEqual(calls.speak.map(c => c.text), ["First.", "Second.", "Third."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a failed second message stops the first and leaves no stuck button", async () => {
  const { page, errors, control } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.evaluate(() => { window.__playMs = 60000; });
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    await page.getByRole("button", { name: "Stop reading message 3" }).waitFor();
    control.speak = async () => ({ status: 503, json: { detail: { error: "text to speech is not set up" } } });
    const pausesBefore = await page.evaluate(() => window.__pauses);
    await page.getByRole("button", { name: "Read message 6 aloud" }).click();
    await page.locator(".speech-error").waitFor();
    assert.ok(await page.evaluate(() => window.__pauses) > pausesBefore, "message 3 was paused");
    assert.equal(await page.locator(".msg-speak:not(.idle)").count(), 0);
    assert.match(await page.locator(".speech-error").textContent(), /not set up/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("leaving the conversation stops its audio and its queue", async () => {
  const { page, errors, state, calls } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.evaluate(() => { window.__playMs = 60000; });
    await page.getByRole("button", { name: "Read new messages aloud" }).click();
    for (const [id, content] of [[30, "One."], [31, "Two."]]) {
      state.messages.push({ id, sender: "stoat", recipient: "owner", ts: now + id, content, status: "delivered", attachments: [] });
    }
    await page.waitForFunction(() => document.querySelector('[data-message-id="31"]'), null, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector(".msg-speak.playing"));
    const pauses = await page.evaluate(() => window.__pauses);
    await page.evaluate(() => { location.hash = "#/"; });
    await page.waitForFunction(() => !document.querySelector(".thread .composer .mic"));
    assert.ok(await page.evaluate(() => window.__pauses) > pauses);
    await later(500);
    assert.deepEqual(calls.speak.map(c => c.text), ["One."], "the queued message was dropped");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("an abandoned fetch never becomes a blob URL", async () => {
  const { page, errors, calls, control } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    const gates = [];
    control.speak = () => new Promise(resolve => gates.push(() => resolve({ body: "ID3fake", contentType: "audio/mpeg" })));
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    await page.locator(".msg-speak.loading").waitFor();
    await page.locator(".msg-speak.loading").click(); // stop while loading
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    await page.waitForFunction(() => document.querySelector(".msg-speak.loading"));
    while (gates.length < 2) await later(20);
    gates[0]();
    await later(200);
    gates[1]();
    await page.waitForFunction(() => window.__plays.some(s => s.startsWith("blob:")) && !document.querySelector(".msg-speak.loading"));
    await later(200);
    assert.equal(calls.speak.length, 2);
    assert.equal(await page.evaluate(() => window.__audioUrls), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("tapping a blocked auto-read message keeps the rest of the burst", async () => {
  const { page, errors, state, calls } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.evaluate(() => { window.__blockPlay = true; });
    await page.getByRole("button", { name: "Read new messages aloud" }).click();
    for (const [id, content] of [[104, "First."], [105, "Second."], [106, "Third."]]) {
      state.messages.push({ id, sender: "stoat", recipient: "owner", ts: now + id, content, status: "delivered", attachments: [] });
    }
    await page.locator(".msg-speak.blocked").waitFor({ timeout: 15000 });
    await page.evaluate(() => { window.__blockPlay = false; });
    await page.locator(".msg-speak.blocked").click();
    await page.waitForFunction(() => !document.querySelector(".msg-speak:not(.idle)") && window.__plays.length >= 5, null, { timeout: 5000 });
    assert.deepEqual(calls.speak.map(c => c.text), ["First.", "Second.", "Third."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
