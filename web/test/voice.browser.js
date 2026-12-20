// Voice: dictation into the composer and agent messages read aloud.
// The microphone, the recorder and audio playback are stubbed in the page.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { preview } from "vite";
import { chromium } from "playwright";
import { fixture, image, mock, now } from "./fixtures/mobile-state.js";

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
// the recorder fail ("ctor" or "start"), __stopThrow makes stop() throw, __playMs sets how long audio plays,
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
      if (window.__stopThrow) throw new DOMException("cannot stop", "InvalidStateError");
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
  const calls = { speak: [], transcribe: [], send: [] };
  await page.route("**/voice", r => r.fulfill({ json: {
    voices: ["eve", "ara", "rex"], default_voice: "eve", max_text: 5000, max_audio_bytes: 10485760, ...voice } }));
  const control = {
    speak: async () => ({ body: "ID3fake", contentType: "audio/mpeg" }),
    transcribe: async () => ({ json: { text: "please land it" } }),
  };
  await page.route("**/voice/speak", async r => {
    calls.speak.push(r.request().postDataJSON());
    const answer = await control.speak(r.request().postDataJSON());
    try { await r.fulfill(answer); } catch { /* the page aborted it */ }
  });
  await page.route("**/voice/transcribe", async r => {
    calls.transcribe.push({ type: r.request().headers()["content-type"], body: r.request().postData() });
    const answer = await control.transcribe();
    try { await r.fulfill(answer); } catch { /* the page aborted it */ }
  });
  await page.route("**/owner/send", r => {
    calls.send.push(r.request().postDataJSON());
    return r.fulfill({ json: { ok: true, status: "delivered" } });
  });
  state.messages.push({ id: 6, sender: "stoat", recipient: "owner", ts: now + 1,
    content: "Second note.", status: "delivered", attachments: [] });
  return { page, errors, state, calls, control };
}

const later = ms => new Promise(resolve => setTimeout(resolve, ms));

// Start dictating in stoat's thread. Returns the composer and its Send button.
async function dictate(page, typed = "") {
  await page.goto(base + "#/agent/stoat");
  const composer = page.locator(".thread .composer");
  if (typed) await composer.locator("textarea").fill(typed);
  await composer.getByRole("button", { name: "Dictate a message" }).click();
  await composer.getByRole("button", { name: "Stop dictation" }).waitFor();
  return { composer, submit: composer.locator("button[type=submit]") };
}

// A transcription the test answers when it chooses.
function holdTranscription(control) {
  const held = {};
  control.transcribe = () => new Promise(resolve => { held.answer = resolve; });
  return held;
}

for (const width of [390, 1280]) {
  test(`Send while recording stops, transcribes and sends once at ${width}px`, async () => {
    const { page, errors, calls, control } = await setup(width);
    const held = holdTranscription(control);
    try {
      const { composer, submit } = await dictate(page, "Hi,");
      assert.equal(await submit.isEnabled(), true);
      assert.equal(await submit.getAttribute("title"), "Stop dictation and send");
      await submit.click();
      await page.locator(".mic.transcribing").waitFor();
      assert.equal(await submit.textContent().then(t => t.trim()), "transcribing…");
      assert.equal(await submit.isEnabled(), false);
      assert.match(await composer.locator(".compose-status").textContent(), /transcribing, then sending/);
      await submit.click({ force: true }); // a second tap is ignored
      await later(100);
      held.answer({ json: { text: "please land it" } });
      await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "");
      await later(200);
      assert.equal(calls.transcribe.length, 1);
      assert.equal(calls.send.length, 1);
      assert.equal(calls.send[0].recipient, "stoat");
      assert.equal(calls.send[0].content, "Hi, please land it");
      assert.equal(await page.evaluate(() => window.__micStops), 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("Send is live while recording with an empty draft, and Enter also sends", async () => {
  const { page, errors, calls } = await setup(1280);
  try {
    const { composer, submit } = await dictate(page);
    assert.equal(await submit.isEnabled(), true);
    await composer.locator("textarea").press("Enter");
    await page.waitForFunction(() => document.querySelector(".compose-status")?.textContent === "delivered");
    assert.equal(calls.send.length, 1);
    assert.equal(calls.send[0].content, "please land it");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a failed transcription shows the error, sends nothing and keeps the typed text", async () => {
  const { page, errors, calls, control } = await setup(390);
  control.transcribe = async () => ({ status: 502, json: { detail: "speech to text failed" } });
  try {
    const { composer, submit } = await dictate(page, "Typed first");
    await submit.click();
    await composer.locator(".compose-status.error").waitFor();
    assert.match(await composer.locator(".compose-status.error").textContent(), /Could not transcribe/);
    await later(200);
    assert.deepEqual(calls.send, []);
    assert.equal(await composer.locator("textarea").inputValue(), "Typed first");
    assert.equal(await submit.textContent().then(t => t.trim()), "send");
    assert.equal(await submit.isEnabled(), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// A 200 whose body is not {text: string} is a failure, not silence.
for (const [what, answer] of [
  ["broken JSON", { body: "{not json", contentType: "application/json" }],
  ["a non-string text", { json: { text: 42 } }],
  ["no text field", { json: { result: "ok" } }],
]) {
  test(`a 200 with ${what} is an error and sends nothing`, async () => {
    const { page, errors, calls, control } = await setup(390);
    control.transcribe = async () => answer;
    try {
      const { composer, submit } = await dictate(page, "Typed first");
      await submit.click();
      await composer.locator(".compose-status.error").waitFor();
      assert.match(await composer.locator(".compose-status.error").textContent(), /could not be read/);
      await later(200);
      assert.deepEqual(calls.send, []);
      assert.equal(await composer.locator("textarea").inputValue(), "Typed first");
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("a held Enter across a failed transcription sends nothing", async () => {
  const { page, errors, calls, control } = await setup(1280);
  const held = holdTranscription(control);
  try {
    const { composer } = await dictate(page, "Typed first");
    const box = composer.locator("textarea");
    await box.focus();
    await page.keyboard.down("Enter");
    await page.locator(".mic.transcribing").waitFor();
    held.answer({ status: 502, json: { detail: "speech to text failed" } });
    await composer.locator(".compose-status.error").waitFor();
    const repeats = await box.evaluate(el => {
      let seen = 0;
      el.addEventListener("keydown", e => { if (e.repeat) seen++; });
      return seen;
    });
    assert.equal(repeats, 0);
    for (let i = 0; i < 3; i++) await page.keyboard.down("Enter"); // the key is still held: these repeat
    await page.keyboard.up("Enter");
    await later(200);
    assert.deepEqual(calls.send, []);
    assert.equal(await box.inputValue(), "Typed first");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("Send waits while the browser asks for the mic", async () => {
  const { page, errors, calls } = await setup(1280);
  try {
    await page.goto(base + "#/agent/stoat");
    const composer = page.locator(".thread .composer");
    const box = composer.locator("textarea");
    await box.fill("Typed first");
    await page.evaluate(() => { window.__holdMic = true; });
    await composer.getByRole("button", { name: "Dictate a message" }).click();
    const submit = composer.locator("button[type=submit]");
    await page.waitForFunction(() => document.querySelector(".thread .composer button[type=submit]").disabled);
    assert.equal(await submit.getAttribute("title"), "Waiting for the microphone");
    await submit.click({ force: true });
    await box.press("Enter");
    await later(200);
    assert.deepEqual(calls.send, []);
    await page.evaluate(() => window.__releaseMic());
    await composer.getByRole("button", { name: "Stop dictation" }).waitFor();
    await submit.click();
    await page.waitForFunction(() => document.querySelector(".compose-status")?.textContent === "delivered");
    assert.equal(calls.send.length, 1);
    assert.equal(calls.send[0].content, "Typed first please land it");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("the draft is locked while it waits to send", async () => {
  const { page, errors, calls, control } = await setup(1280);
  const held = holdTranscription(control);
  try {
    const { composer, submit } = await dictate(page, "Typed first");
    await submit.click();
    await page.locator(".mic.transcribing").waitFor();
    const clear = composer.getByRole("button", { name: "clear" });
    assert.equal(await clear.isEnabled(), false);
    await clear.click({ force: true });
    const box = composer.locator("textarea");
    assert.equal(await box.getAttribute("readonly"), "");
    await box.focus();
    await page.keyboard.type(" extra");
    assert.equal(await box.inputValue(), "Typed first");
    held.answer({ json: { text: "please land it" } });
    await page.waitForFunction(() => document.querySelector(".compose-status")?.textContent === "delivered");
    assert.equal(calls.send.length, 1);
    assert.equal(calls.send[0].content, "Typed first please land it");
    assert.equal(await box.getAttribute("readonly"), null);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// While a send waits on Whisper, no file can join or leave the draft and
// no second recording can start: the picker, paste and drop are all off.
test("no uploads and no second recording while waiting to send", async () => {
  const { page, errors, calls, control } = await setup(1280);
  const held = holdTranscription(control);
  const uploads = [];
  await page.route("**/attachments", r => {
    if (r.request().method() !== "POST") return r.fallback();
    uploads.push(r.request().url());
    return r.fulfill({ json: { name: "c".repeat(64) + ".file.notes.txt" } });
  });
  try {
    const { composer, submit } = await dictate(page, "Typed first");
    await submit.click();
    await page.locator(".mic.transcribing").waitFor();
    assert.equal(await composer.getByRole("button", { name: "+ attach files" }).isEnabled(), false);
    assert.equal(await composer.locator("input[type=file]").isDisabled(), true);
    await composer.locator("textarea").evaluate(el => {
      const data = new DataTransfer();
      data.items.add(new File(["notes"], "notes.txt", { type: "text/plain" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      el.closest("form").dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    });
    held.answer({ json: { text: "please land it" } });
    await page.waitForFunction(() => document.querySelector(".compose-status")?.textContent === "delivered");
    assert.deepEqual(uploads, []);
    assert.equal(calls.send.length, 1);
    assert.deepEqual(calls.send[0].attachments, []);
    assert.equal(await page.evaluate(() => window.__recStarts), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a recorder whose stop() throws leaves Send usable", async () => {
  const { page, errors, calls } = await setup(390);
  try {
    const { composer, submit } = await dictate(page, "Typed first");
    await page.evaluate(() => { window.__stopThrow = true; });
    await submit.click();
    await composer.locator(".compose-status.error").waitFor();
    assert.match(await composer.locator(".compose-status.error").textContent(), /Recording stopped unexpectedly/);
    assert.equal(await submit.textContent().then(t => t.trim()), "send");
    assert.equal(await submit.isEnabled(), true);
    assert.equal(await composer.locator("textarea").getAttribute("readonly"), null);
    assert.equal(await page.evaluate(() => window.__micStops), 1);
    await later(200);
    assert.deepEqual(calls.send, []);
    await page.evaluate(() => { window.__stopThrow = false; });
    await submit.click();
    await page.waitForFunction(() => document.querySelector(".compose-status")?.textContent === "delivered");
    assert.equal(calls.send.length, 1);
    assert.equal(calls.send[0].content, "Typed first");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// The reply shown when Send was pressed is the one the message answers.
for (const change of ["none", "another reply", "Escape"]) {
  test(`reply while waiting to send: ${change}`, async () => {
    const { page, errors, calls, control } = await setup(1280);
    const held = holdTranscription(control);
    try {
      await page.goto(base + "#/agent/stoat");
      await page.getByRole("button", { name: "Reply to message 3" }).click();
      const composer = page.locator(".thread .composer");
      await composer.getByRole("button", { name: "Dictate a message" }).click();
      await composer.getByRole("button", { name: "Stop dictation" }).waitFor();
      await composer.locator("button[type=submit]").click();
      await page.locator(".mic.transcribing").waitFor();
      if (change === "another reply") await page.getByRole("button", { name: "Reply to message 6" }).click();
      if (change === "Escape") await composer.locator("textarea").press("Escape");
      held.answer({ json: { text: "please land it" } });
      if (change === "none") {
        await page.waitForFunction(() => document.querySelector(".compose-status")?.textContent === "delivered");
        assert.equal(calls.send.length, 1);
        assert.equal(calls.send[0].reply_to, 3);
        assert.match(calls.send[0].content, /please land it$/);
      } else {
        await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "please land it");
        await later(300);
        assert.deepEqual(calls.send, []);
        assert.match(await composer.locator(".compose-status").textContent(), /reply changed, so nothing was sent/);
        assert.equal(await composer.locator("button[type=submit]").isEnabled(), true);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("no speech and no typed text shows a notice instead of an empty send", async () => {
  const { page, errors, calls, control } = await setup(390);
  control.transcribe = async () => ({ json: { text: "" } });
  try {
    const { composer, submit } = await dictate(page);
    await submit.click();
    await composer.locator(".compose-status.error").waitFor();
    assert.match(await composer.locator(".compose-status.error").textContent(), /No speech heard. Nothing sent/);
    await later(200);
    assert.deepEqual(calls.send, []);
    assert.equal(await composer.getByRole("button", { name: "Dictate a message" }).isEnabled(), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("no speech with typed text sends the typed text", async () => {
  const { page, errors, calls, control } = await setup(390);
  control.transcribe = async () => ({ json: { text: "" } });
  try {
    const { submit } = await dictate(page, "Just this");
    await submit.click();
    await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "");
    await later(200);
    assert.equal(calls.send.length, 1);
    assert.equal(calls.send[0].content, "Just this");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// stoat and ferret have threads; smew and tapir have no messages, so their
// page shows the lone composer, which stays mounted across agents.
for (const [from, to] of [["stoat", "ferret"], ["smew", "tapir"]]) {
  test(`switching from ${from} to ${to} while transcribing to send sends nothing anywhere`, async () => {
    const { page, errors, calls, control } = await setup(1280);
    const held = holdTranscription(control);
    const failed = [];
    page.on("requestfailed", r => { if (r.url().includes("/voice/transcribe")) failed.push(r.url()); });
    const box = who => page.locator(".composer").filter({ has: page.locator(`textarea[aria-label="Message ${who} as owner"]`) });
    try {
      await page.goto(base + `#/agent/${from}`);
      const composer = box(from);
      await composer.locator("textarea").fill(`For ${from}`);
      await composer.getByRole("button", { name: "Dictate a message" }).click();
      await composer.getByRole("button", { name: "Stop dictation" }).click({ trial: true });
      await composer.locator("button[type=submit]").click();
      await page.locator(".mic.transcribing").waitFor();
      await page.evaluate(who => { location.hash = `#/agent/${who}`; }, to);
      const next = box(to);
      await next.waitFor();
      held.answer({ json: { text: "too late" } });
      await later(300);
      assert.deepEqual(calls.send, []);
      assert.equal(failed.length, 1, "the transcription request was aborted");
      assert.equal(await next.locator("textarea").inputValue(), "");
      assert.equal(await next.locator("button[type=submit]").textContent().then(t => t.trim()), "send");
      assert.equal(await next.getByRole("button", { name: "Dictate a message" }).isEnabled(), true);
      assert.equal(await page.locator(".compose-status").count(), 0);
      await page.evaluate(who => { location.hash = `#/agent/${who}`; }, from);
      await page.waitForFunction(who => document.querySelector(`textarea[aria-label="Message ${who} as owner"]`)?.value === `For ${who}`, from);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("Send during a transcription started by the mic sends it when it lands", async () => {
  const { page, errors, calls, control } = await setup(390);
  const held = holdTranscription(control);
  try {
    const { composer, submit } = await dictate(page, "Hi,");
    await composer.getByRole("button", { name: "Stop dictation" }).click();
    await page.locator(".mic.transcribing").waitFor();
    assert.equal(await submit.isEnabled(), true);
    await submit.click();
    assert.equal(await submit.isEnabled(), false);
    held.answer({ json: { text: "please land it" } });
    await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "");
    await later(200);
    assert.equal(calls.send.length, 1);
    assert.equal(calls.send[0].content, "Hi, please land it");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("stop-and-send keeps the draft's attachments", async () => {
  const { page, errors, calls } = await setup(1280);
  await page.addInitScript(img => localStorage.setItem("agent-swarm:draft:stoat:thread",
    JSON.stringify({ text: "", images: [img] })), image);
  try {
    const { submit } = await dictate(page);
    await submit.click();
    await page.waitForFunction(() => document.querySelector(".compose-status")?.textContent === "delivered");
    assert.equal(calls.send.length, 1);
    assert.equal(calls.send[0].content, "please land it");
    assert.deepEqual(calls.send[0].attachments, [image]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("the two-minute limit stops into the draft without sending", async () => {
  const { page, errors, calls } = await setup(390);
  await page.clock.install();
  try {
    await page.goto(base + "#/agent/stoat");
    const composer = page.locator(".thread .composer");
    await composer.getByRole("button", { name: "Dictate a message" }).click();
    await composer.getByRole("button", { name: "Stop dictation" }).waitFor();
    await page.clock.runFor(121_000);
    await page.waitForFunction(() => document.querySelector(".thread .composer textarea").value === "please land it");
    await page.clock.runFor(1000);
    assert.deepEqual(calls.send, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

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
      await later(200);
      assert.deepEqual(calls.send, [], "stopping with the mic never sends");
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

test("low-bandwidth mode pauses auto-read but keeps the choice and the speaker button", async () => {
  const { page, errors, state, calls } = await setup(390);
  // The hub stamps each reply with its own running clock.
  await page.route("**/api/state", r => r.fulfill({ json: { ...state, now: Date.now() / 1000 } }));
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("agent-swarm:auto-read:stoat", "1");
    localStorage.setItem("agent-swarm:low-bandwidth", "1");
  });
  try {
    await page.goto(base + "#/agent/stoat");
    const toggle = page.getByRole("button", { name: "Read new messages aloud" });
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    assert.match(await toggle.getAttribute("title"), /Low-bandwidth mode pauses auto-read/);
    assert.match(await toggle.getAttribute("class"), /\bpaused\b/);
    assert.equal(await toggle.innerText(), "⏸");
    state.messages.push({ id: 20, sender: "stoat", recipient: "owner", ts: now + 5, content: "While paused.", status: "delivered", attachments: [] });
    await page.waitForFunction(() => document.querySelector('[data-message-id="20"]'), null, { timeout: 15000 });
    await page.waitForTimeout(500);
    assert.deepEqual(calls.speak, [], "nothing read automatically");
    assert.equal(await page.evaluate(() => localStorage.getItem("agent-swarm:auto-read:stoat")), "1");
    // The speaker button on a message still reads it.
    await page.getByRole("button", { name: "Read message 20 aloud" }).click();
    await page.waitForFunction(() => window.__plays.length > 0);
    assert.deepEqual(calls.speak.map(c => c.text), ["While paused."]);
    // Off again: auto-read resumes with the next message, without the backlog.
    await page.getByRole("button", { name: "Low-bandwidth mode" }).click();
    await page.waitForFunction(() => !document.querySelector(".auto-read.paused"));
    assert.equal(await toggle.innerText(), "🔊");
    await page.waitForTimeout(300); // sent a moment after resuming
    state.messages.push({ id: 21, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "After.", status: "delivered", attachments: [] });
    await page.waitForFunction(() => document.querySelector('[data-message-id="21"]'), null, { timeout: 15000 });
    for (const end = Date.now() + 5000; calls.speak.length < 2 && Date.now() < end;) await page.waitForTimeout(100);
    assert.deepEqual(calls.speak.map(c => c.text), ["While paused.", "After."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("turning low-bandwidth mode off does not read what arrived while it was on", async () => {
  const { page, errors, state, calls } = await setup(390);
  // The hub stamps each reply with its own running clock.
  await page.route("**/api/state", r => r.fulfill({ json: { ...state, now: Date.now() / 1000 } }));
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("agent-swarm:auto-read:stoat", "1");
    localStorage.setItem("agent-swarm:low-bandwidth", "1");
  });
  try {
    await page.goto(base + "#/agent/stoat");
    await page.getByRole("button", { name: "Read new messages aloud" }).waitFor();
    await page.waitForTimeout(500);
    // Sent while paused, and not yet polled (polls are 10 s apart).
    state.messages.push({ id: 30, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Sent while paused.", status: "delivered", attachments: [] });
    await page.waitForTimeout(200);
    await page.getByRole("button", { name: "Low-bandwidth mode" }).click();
    // The poll right after turning it off brings it in: shown, not read.
    await page.waitForFunction(() => document.querySelector('[data-message-id="30"]'), null, { timeout: 5000 });
    await page.waitForTimeout(800);
    assert.deepEqual(calls.speak, []);
    // A message sent after that is read as usual.
    state.messages.push({ id: 31, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Sent after.", status: "delivered", attachments: [] });
    for (const end = Date.now() + 8000; calls.speak.length < 1 && Date.now() < end;) await page.waitForTimeout(100);
    assert.deepEqual(calls.speak.map(c => c.text), ["Sent after."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const slowFirst of [false, true]) {
  test(`resuming after the overview, a message sent just before is not read${slowFirst ? " (slow first state)" : ""}`, async () => {
    const { page, errors, state, calls } = await setup(390);
    // The hub stamps each reply with its own time; the first can be slow.
    let replies = 0;
    await page.route("**/api/state", async r => {
      if (slowFirst && replies++ === 0) await new Promise(resolve => setTimeout(resolve, 1300));
      await r.fulfill({ json: { ...state, now: Date.now() / 1000 } });
    });
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("agent-swarm:auto-read:stoat", "1");
      localStorage.setItem("agent-swarm:low-bandwidth", "1");
    });
    try {
      await page.goto(base + "#/");
      await page.getByRole("button", { name: "Low-bandwidth mode" }).waitFor();
      await page.waitForTimeout(2000); // the state shown is now 2 s old
      await page.evaluate(() => { location.hash = "#/agent/stoat"; });
      await page.getByRole("button", { name: "Read new messages aloud" }).waitFor();
      state.messages.push({ id: 40, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Just before.", status: "delivered", attachments: [] });
      await page.waitForTimeout(350);
      await page.getByRole("button", { name: "Low-bandwidth mode" }).click();
      const resumed = Date.now();
      await page.waitForFunction(() => document.querySelector('[data-message-id="40"]'), null, { timeout: 5000 });
      // Sent 800 ms after resuming, stamped with the hub's real time.
      await page.waitForTimeout(Math.max(0, resumed + 800 - Date.now()));
      state.messages.push({ id: 41, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Just after.", status: "delivered", attachments: [] });
      for (const end = Date.now() + 8000; calls.speak.length < 1 && Date.now() < end;) await page.waitForTimeout(100);
      assert.deepEqual(calls.speak.map(c => c.text), ["Just after."], "the message from before resuming stays unread; the one after plays");
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
