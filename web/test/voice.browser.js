// Voice: dictation into the composer and agent messages read aloud.
// The microphone, the recorder and audio playback are stubbed in the page.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { preview } from "vite";
import { chromium } from "playwright";
import { fixture, image, mock, now } from "./fixtures/mobile-state.js";
import { TWICE } from "./fixtures/press-twice.js";
import { settled } from "./fixtures/page.js";
import { stubs } from "./fixtures/voice-stubs.js";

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
  const calls = { speak: [], summary: [], transcribe: [], send: [], recordings: [] };
  await page.route("**/voice", r => r.fulfill({ json: {
    voices: ["eve", "ara", "rex"], default_voice: "eve", max_text: 5000, max_audio_bytes: 10485760, ...voice } }));
  const control = {
    speak: async () => ({ body: "ID3fake", contentType: "audio/mpeg" }),
    transcribe: async () => ({ json: { text: "please land it" } }),
    summary: async () => ({ json: { summary: null, reason: "short" } }),
  };
  await page.route("**/voice/summary", async r => {
    calls.summary.push(r.request().postDataJSON().text);
    const answer = await control.summary(r.request().postDataJSON());
    try { await r.fulfill(answer); } catch { /* the page aborted it */ }
  });
  await page.route("**/voice/speak", async r => {
    calls.speak.push(r.request().postDataJSON());
    const answer = await control.speak(r.request().postDataJSON());
    try { await r.fulfill(answer); } catch { /* the page aborted it */ }
  });
  await page.route("**/voice/transcribe", async r => {
    calls.transcribe.push({ type: r.request().headers()["content-type"], body: r.request().postData() });
    calls.recordings.push(r.request().headers());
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

const RETRY_MS = 1100; // past the pause after a failure (one-press.js)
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
  // The page says "transcribing" before the request reaches the route, so an
  // answer given early waits for it.
  const held = {};
  const answered = new Promise(resolve => { held.answer = resolve; });
  control.transcribe = () => answered;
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

for (const how of ["Send", "Enter"]) for (const answer of ["granted", "denied"]) {
  test(`${how} straight after the mic sends nothing while the browser asks; ${answer} after`, async () => {
    const { page, errors, calls } = await setup(1280);
    try {
      await page.goto(base + "#/agent/stoat");
      const composer = page.locator(".thread .composer");
      const box = composer.locator("textarea"), submit = composer.locator("button[type=submit]");
      await box.fill("Typed first");
      await page.evaluate(() => { window.__holdMic = true; });
      await submit.scrollIntoViewIfNeeded(); // raw mouse clicks do not scroll
      const at = async l => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const mic = await at(composer.getByRole("button", { name: "Dictate a message" })), go = await at(submit);
      // Two real clicks, with nothing awaited between them. For Enter, the
      // mic is clicked just before the box sees the real key.
      if (how === "Send") await Promise.all([page.mouse.click(...mic), page.mouse.click(...go)]);
      else {
        await box.evaluate(el => addEventListener("keydown", () => el.closest("form").querySelector(".mic").click(), { capture: true, once: true }));
        await box.press("Enter");
      }
      await page.waitForFunction(() => window.__releaseMic);
      await later(300);
      assert.deepEqual(calls.send, []);
      assert.equal(await box.inputValue(), "Typed first");
      if (answer === "denied") {
        await page.evaluate(() => window.__denyMic());
        await composer.locator(".compose-status.error").filter({ hasText: "Microphone permission was denied." }).waitFor();
        await later(200);
        assert.deepEqual(calls.send, [], "a denied mic sends nothing by itself");
        await later(RETRY_MS);
        assert.equal(await box.inputValue(), "Typed first");
        assert.equal(calls.transcribe.length, 0);
      } else {
        await page.evaluate(() => window.__releaseMic());
        await composer.getByRole("button", { name: "Stop dictation" }).waitFor();
        await later(200);
        assert.deepEqual(calls.send, [], "the early press is not remembered");
      }
      if (how === "Send") await submit.click(); else await box.press("Enter");
      await page.waitForFunction(() => document.querySelector(".compose-status")?.textContent === "delivered");
      await later(200);
      assert.deepEqual(calls.send.map(m => m.content), [answer === "granted" ? "Typed first please land it" : "Typed first"]);
      assert.equal(calls.transcribe.length, answer === "granted" ? 1 : 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

const contents = calls => calls.send.map(m => m.content);

// With typed text, silence still sends it once (as before); that is no error.
for (const [how, twice] of Object.entries(TWICE)) for (const [what, typed, sent, arrange] of [
  ["a transcription that fails at once", "Typed first", [], c => { c.transcribe = async () => ({ status: 502, json: { detail: "down" } }); }],
  ["empty words after typed text", "Typed first", ["Typed first"], c => { c.transcribe = async () => ({ json: { text: "" } }); }],
  ["empty words alone", "", [], c => { c.transcribe = async () => ({ json: { text: "" } }); }],
  ["a recorder whose stop() throws", "Typed first", [], (c, page) => page.evaluate(() => { window.__stopThrow = true; })],
]) {
  test(`${how} on Send after ${what} sends ${sent.length ? "once" : "nothing"}`, async () => {
    const { page, errors, calls, control } = await setup(how === "double tap" ? 390 : 1280);
    try {
      const { composer, submit } = await dictate(page, typed);
      const box = composer.locator("textarea");
      await arrange(control, page);
      await twice(page, submit, box);
      // Wait for the outcome the page shows, not a fixed time: a send ends
      // in "delivered", no send in an error. Then watch a while longer, so a
      // duplicate sent late is still counted.
      const delivered = composer.locator(".compose-status", { hasText: /^delivered$/ });
      const DUPLICATE_WINDOW_MS = 300;
      if (sent.length) await delivered.waitFor();
      else await composer.locator(".compose-status.error").waitFor();
      await later(DUPLICATE_WINDOW_MS);
      assert.deepEqual(contents(calls), sent);
      if (!sent.length) {
        assert.equal(await box.inputValue(), typed);
        // A later, separate press sends the draft, once.
        await later(RETRY_MS);
        if (!typed) await box.fill("Typed after");
        await submit.click();
        await delivered.waitFor();
        await later(DUPLICATE_WINDOW_MS);
        assert.deepEqual(contents(calls), [typed || "Typed after"]);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

// A press after an edit is a new message, not the second half of a gesture.
for (const [edit, press] of [["new text", "Enter"], ["new text", "click"], ["a file added", "click"], ["a file removed", "click"], ["a reply", "click"], ["the reply dropped", "click"]]) {
  test(`Send after a failed dictation and ${edit} goes at once: ${press}`, async () => {
    const { page, errors, calls, control } = await setup(1280);
    control.transcribe = async () => ({ status: 502, json: { detail: "down" } });
    const file = "c".repeat(64) + ".file.notes.txt";
    await page.route("**/attachments", r => (r.request().method() === "POST" ? r.fulfill({ json: { name: file } }) : r.fallback()));
    if (edit === "a file removed") await page.addInitScript(img => localStorage.setItem("agent-swarm:draft:stoat:thread",
      JSON.stringify({ text: "Typed first", images: [img] })), image);
    try {
      const { composer, submit } = await dictate(page, "Typed first");
      const box = composer.locator("textarea");
      if (edit === "the reply dropped") await page.getByRole("button", { name: "Reply to message 3" }).click();
      await submit.click();
      await composer.locator(".compose-status.error").waitFor();
      if (edit === "new text") await box.fill("New message");
      if (edit === "a file added") {
        await composer.locator("input[type=file]").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") });
        await composer.locator(".compose-image").waitFor();
      }
      if (edit === "a file removed") await composer.locator(".compose-image .remove").click();
      if (edit === "a reply") await page.getByRole("button", { name: "Reply to message 3" }).click();
      if (edit === "the reply dropped") await composer.getByRole("button", { name: "Cancel reply" }).click();
      if (press === "Enter") await box.press("Enter"); else await submit.click();
      await later(400);
      assert.equal(calls.send.length, 1);
      const [sent] = calls.send;
      assert.equal(sent.content, edit === "new text" ? "New message" : "Typed first");
      assert.deepEqual(sent.attachments, edit === "a file added" ? [file] : []);
      assert.equal(sent.reply_to, edit === "a reply" ? 3 : null);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("Enter held on the Send button past the pause after a failure sends nothing", async () => {
  const { page, errors, calls, control } = await setup(1280);
  control.transcribe = async () => ({ status: 502, json: { detail: "down" } });
  try {
    const { composer, submit } = await dictate(page, "Typed first");
    await submit.focus();
    await page.keyboard.down("Enter");
    await composer.locator(".compose-status.error").waitFor();
    await later(RETRY_MS);
    await submit.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.down("Enter"); // still held: these repeat
    await page.keyboard.up("Enter");
    await later(200);
    assert.deepEqual(calls.send, []);
    assert.equal(await composer.locator("textarea").inputValue(), "Typed first");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [how, twice] of Object.entries(TWICE)) {
  test(`typed text only: ${how} sends once, and two quick messages both go`, async () => {
    const { page, errors, calls } = await setup(how === "double tap" ? 390 : 1280);
    try {
      await page.goto(base + "#/agent/stoat");
      const composer = page.locator(".thread .composer");
      const box = composer.locator("textarea");
      await box.fill("Once");
      await twice(page, composer.locator("button[type=submit]"), box);
      await later(300);
      assert.deepEqual(contents(calls), ["Once"]);
      // No pause between the two: only a failure starts one.
      await box.fill("One"); await box.press("Enter");
      await box.fill("Two"); await box.press("Enter");
      for (let i = 0; i < 50 && calls.send.length < 3; i++) await later(100);
      await later(200);
      assert.deepEqual(contents(calls), ["Once", "One", "Two"]);
      assert.equal(new Set(calls.send.map(m => m.client_id)).size, 3);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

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
    await later(RETRY_MS); // a retry is a new press, after the pause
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
      await settled(stop);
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
      assert.deepEqual(calls.speak, [{ text: "Done. See the PR. There's a code block on screen. Next I land it.", voice: "eve" }]);
      // The owner's own messages get no listen button.
      assert.equal(await page.getByRole("button", { name: "Read message 1 aloud" }).count(), 0);
      await page.getByRole("button", { name: "Read message 3 aloud" }).waitFor();
      await page.getByRole("button", { name: "Read message 3 aloud" }).click();
      await page.waitForTimeout(200);
      assert.equal(calls.speak.length, 1, "replay comes from the cache");
      if (width < 500) {
        const speak = page.locator(".msg-speak").first();
        await settled(speak);
        const box = await speak.boundingBox();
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

// ---- Walkie-talkie mode --------------------------------------------------

// The hub stores each owner message (id from 40) and answers with its id;
// replies[i], when given, arrives with the i-th message.
async function walkieHub(page, state, calls, replies = []) {
  let id = 40;
  await page.route("**/owner/send", r => {
    const body = r.request().postDataJSON();
    calls.send.push(body);
    const mine = id++;
    state.messages.push({ id: mine, sender: "owner", recipient: body.recipient, ts: Date.now() / 1000, content: body.content, status: "delivered", attachments: [] });
    const reply = replies[calls.send.length - 1];
    if (reply) state.messages.push({ id: id++, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: reply, status: "delivered", attachments: [] });
    return r.fulfill({ json: { ok: true, status: "delivered", message_id: mine } });
  });
}
const talk = page => page.locator(".walkie-talk");
const walkieStatus = page => page.locator(".walkie-status");
const press = (page, type = "touch") => talk(page).dispatchEvent("pointerdown", { button: 0, pointerId: 7, isPrimary: true, pointerType: type });
const lift = (page, type = "touch") => talk(page).dispatchEvent("pointerup", { button: 0, pointerId: 7, isPrimary: true, pointerType: type });
async function openWalkie(page) {
  await page.goto(base + "#/agent/stoat");
  await page.getByRole("button", { name: "Walkie-talkie mode" }).click();
  await page.locator(".walkie").waitFor();
}
const speakTexts = calls => calls.speak.map(c => c.text);
async function until(check, ms = 8000) {
  for (const end = Date.now() + ms; !check() && Date.now() < end;) await later(100);
}

test("walkie: hold to talk sends through the outbox and reads the reply at 390px", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls);
  try {
    await openWalkie(page);
    assert.equal(await page.locator(".thread form.composer").isHidden(), true, "the message box steps aside");
    assert.equal(await walkieStatus(page).innerText(), "Hold or tap to talk");
    await press(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening… release to send"));
    assert.equal(await page.evaluate(() => window.__recStarts), 1);
    await later(500);
    await lift(page);
    await until(() => calls.send.length === 1);
    assert.equal(calls.transcribe.length, 1);
    assert.equal(calls.send[0].content, "please land it");
    assert.equal(calls.send[0].recipient, "stoat");
    assert.ok(calls.send[0].client_id, "sent by the outbox, with a client id");
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Waiting for stoat…");
    assert.equal(await page.evaluate(() => window.__micStops), 1, "the mic is released");
    assert.match(await page.locator(".walkie-said").innerText(), /You: please land it/);
    assert.deepEqual(speakTexts(calls), [], "nothing is read before the reply");
    await page.evaluate(() => { window.__playMs = 1500; });
    state.messages.push({ id: 60, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Roger, landing it.", status: "delivered", attachments: [] });
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Speaking…", null, { timeout: 8000 });
    await until(() => calls.speak.length > 0);
    assert.deepEqual(speakTexts(calls), ["Roger, landing it."]);
    assert.match(await page.locator(".walkie-reply").innerText(), /stoat: Roger, landing it\./);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Hold or tap to talk", null, { timeout: 5000 });
    // Back to chat: the message box returns, auto-read stays as it was.
    await page.getByRole("button", { name: "✕ back to chat" }).click();
    await page.locator(".walkie").waitFor({ state: "detached" });
    assert.equal(await page.locator(".thread form.composer").isVisible(), true);
    assert.equal(await page.getByRole("button", { name: "Walkie-talkie mode" }).getAttribute("aria-pressed"), "false");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: a long press selects nothing and opens no menu", async () => {
  const { page, errors } = await setup(390);
  try {
    await openWalkie(page);
    const style = await talk(page).evaluate(el => { const c = getComputedStyle(el); return { select: c.userSelect, touch: c.touchAction }; });
    assert.deepEqual(style, { select: "none", touch: "none" });
    const blocked = await talk(page).evaluate(el => ["contextmenu", "touchstart"].map(type => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    }));
    assert.deepEqual(blocked, [true, true]);
    // Chrome drops -webkit-touch-callout when parsing, so check the sheet's text.
    const css = await page.evaluate(async () => (await fetch([...document.styleSheets].find(s => s.href?.includes("portal")).href)).text());
    assert.match(css, /\.walkie-talk \{[^}]*-webkit-touch-callout: none/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: tap to start, tap again to send, with a mouse at 1280px", async () => {
  const { page, errors, state, calls } = await setup(1280);
  await walkieHub(page, state, calls);
  try {
    await openWalkie(page);
    await talk(page).click();
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening… tap to send"));
    await later(300);
    assert.equal(calls.transcribe.length, 0, "a tap does not stop it");
    await talk(page).click();
    await until(() => calls.send.length === 1);
    assert.equal(calls.send[0].content, "please land it");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: Enter starts and sends from the keyboard", async () => {
  const { page, errors, state, calls } = await setup(1280);
  await walkieHub(page, state, calls);
  try {
    await openWalkie(page);
    await talk(page).focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening… tap to send"));
    await page.keyboard.press("Enter");
    await until(() => calls.send.length === 1);
    assert.equal(calls.send.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: pressing while the reply plays stops it, then records", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls, ["A long answer that takes a while to read."]);
  try {
    await page.addInitScript(() => { window.__playMs = 20000; });
    await openWalkie(page);
    await press(page); await later(450); await lift(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Speaking…", null, { timeout: 8000 });
    const pauses = await page.evaluate(() => window.__pauses);
    await press(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening"));
    assert.ok(await page.evaluate(() => window.__pauses) > pauses, "playback stopped");
    assert.equal(await page.evaluate(() => window.__recStarts), 2);
    await lift(page); // a quick press: tap mode
    await page.getByRole("button", { name: "discard" }).click();
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Hold or tap to talk");
    assert.match(await page.locator(".walkie-note").innerText(), /discarded/);
    assert.equal(calls.send.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: with auto-read on, the reply is read once", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("agent-swarm:auto-read:stoat", "1");
  });
  try {
    await openWalkie(page);
    await press(page); await later(450); await lift(page);
    // The reply comes in a later poll, so walkie and auto-read both see it there.
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Waiting for stoat…", null, { timeout: 8000 });
    state.messages.push({ id: 70, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Only once.", status: "delivered", attachments: [] });
    await until(() => calls.speak.length > 0);
    await later(1500); // the stub plays for 50 ms: a second reading would be over by now
    assert.deepEqual(speakTexts(calls), ["Only once."]);
    // A second reading would come from the cache, with no new request: count plays.
    assert.equal(await page.evaluate(() => window.__plays.filter(src => !window.__silent.has(src)).length), 1);
    assert.equal(await page.evaluate(() => localStorage.getItem("agent-swarm:auto-read:stoat")), "1");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: low-bandwidth mode still reads the reply aloud", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls, ["Heard you."]);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("agent-swarm:low-bandwidth", "1");
  });
  try {
    await openWalkie(page);
    await press(page); await later(450); await lift(page);
    await until(() => calls.speak.length > 0, 12000);
    assert.deepEqual(speakTexts(calls), ["Heard you."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: leaving mid-recording sends nothing and frees the mic", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls);
  try {
    await openWalkie(page);
    await page.locator(".thread form.composer textarea").evaluate(() => {}); // still in the page
    await press(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening"));
    await page.getByRole("button", { name: "Walkie-talkie mode" }).click();
    await page.locator(".walkie").waitFor({ state: "detached" });
    await later(500);
    assert.equal(calls.transcribe.length, 0);
    assert.equal(calls.send.length, 0);
    assert.equal(await page.evaluate(() => window.__micStops), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const late of ["granted", "denied"]) test(`walkie: leaving while the browser asks for the mic lets a new task record; ${late} later, nothing else starts`, async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls);
  try {
    await openWalkie(page);
    await page.evaluate(() => { window.__holdMic = true; });
    await press(page);
    await page.waitForFunction(() => window.__releaseMic);
    await page.getByRole("button", { name: "Walkie-talkie mode" }).click();
    await page.locator(".walkie").waitFor({ state: "detached" });
    await page.evaluate(() => { window.__holdMic = false; });
    await page.locator(".focus-top").getByRole("button", { name: "Create task for stoat" }).click();
    const dialog = page.locator("dialog.task-dialog");
    await dialog.getByRole("button", { name: "Dictate the title" }).click();
    await dialog.getByRole("button", { name: "Stop dictation" }).waitFor();
    await page.evaluate(() => { window.__mine = window.__recorder; });
    await page.evaluate(l => (l === "granted" ? window.__releaseMic() : window.__denyMic()), late);
    await later(200);
    assert.equal(await page.evaluate(() => window.__recorder === window.__mine), true, "no recorder is made for the late mic");
    assert.equal(await page.evaluate(() => window.__recStarts), 1);
    assert.equal(await page.evaluate(() => window.__micStops), late === "granted" ? 1 : 0);
    // The task's own recording is untouched.
    await dialog.getByRole("button", { name: "Stop dictation" }).click();
    await page.waitForFunction(() => document.querySelector("dialog .task-title").value === "please land it");
    assert.equal(await page.evaluate(() => window.__micStops), late === "granted" ? 2 : 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: the message box keeps its draft and the mic still dictates", async () => {
  const { page, errors } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    const textarea = page.locator(".thread form.composer textarea");
    await textarea.fill("half a thought");
    await page.getByRole("button", { name: "Walkie-talkie mode" }).click();
    await page.getByRole("button", { name: "✕ back to chat" }).click();
    assert.equal(await textarea.inputValue(), "half a thought");
    await page.getByRole("button", { name: "Dictate a message" }).click();
    await page.getByRole("button", { name: "Stop dictation" }).click();
    await page.waitForFunction(() => document.querySelector(".thread form.composer textarea").value.includes("please land it"));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: no toggle without speech to text", async () => {
  const { page, errors } = await setup(390, { stt: false, tts: true });
  try {
    await page.goto(base + "#/agent/stoat");
    await page.locator(".thread form.composer").waitFor();
    await later(300);
    assert.equal(await page.getByRole("button", { name: "Walkie-talkie mode" }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const width of [390, 1280]) {
  test(`walkie: the panel fits at ${width}px`, async () => {
    const { page, errors } = await setup(width);
    try {
      await openWalkie(page);
      const box = await talk(page).boundingBox();
      assert.ok(box.width >= 110 && box.height >= 110, `talk button ${box.width}x${box.height}`);
      assert.ok(box.x >= 0 && box.x + box.width <= width);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, "no sideways scroll");
      const exit = await page.getByRole("button", { name: "✕ back to chat" }).boundingBox();
      if (width < 500) assert.ok(exit.height >= 44, `exit ${exit.height}px tall`);
      const head = await page.locator(".thread-head").evaluate(el => el.scrollWidth <= el.clientWidth + 1);
      assert.ok(head, "the thread header does not overflow");
      await page.screenshot({ path: `/mnt/evo-ssd/fast-scratch/task-1054/walkie-${width}.png` }).catch(() => {});
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test("walkie: a press the moment the panel appears still shows", async () => {
  const { page, errors } = await setup(1280);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.getByRole("button", { name: "Walkie-talkie mode" }).waitFor();
    // Press as soon as the button exists, before the panel's effects have run.
    await page.evaluate(() => new Promise(resolve => {
      const seen = new MutationObserver(() => {
        const button = document.querySelector(".walkie-talk");
        if (!button) return;
        seen.disconnect();
        button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
        resolve();
      });
      seen.observe(document.body, { childList: true, subtree: true });
      document.querySelector('[aria-label="Walkie-talkie mode"]').click();
    }));
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening… tap to send"));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: the first message to an agent keeps the mode as the thread appears", async () => {
  const { page, errors, state, calls } = await setup(390);
  // ferret has no conversation yet: its page shows a lone message box.
  let id = 80;
  await page.route("**/owner/send", r => {
    const body = r.request().postDataJSON();
    calls.send.push(body);
    const mine = id++;
    state.messages.push({ id: mine, sender: "owner", recipient: "ferret", ts: Date.now() / 1000, content: body.content, status: "delivered", attachments: [] });
    return r.fulfill({ json: { ok: true, status: "delivered", message_id: mine } });
  });
  try {
    await page.goto(base + "#/agent/ferret");
    await page.locator(".lone-walkie").getByRole("button", { name: "Walkie-talkie mode" }).click();
    await page.locator(".walkie").waitFor();
    await press(page); await later(450); await lift(page);
    await until(() => calls.send.length === 1);
    assert.equal(calls.send[0].recipient, "ferret");
    // The conversation now exists; walkie mode carried over into it.
    await page.locator(".thread .thread-head").waitFor();
    await page.waitForFunction(() => document.querySelector(".walkie-status")?.textContent === "Waiting for ferret…", null, { timeout: 8000 });
    assert.equal(await page.locator(".walkie").count(), 1);
    assert.equal(await page.locator(".thread-head").getByRole("button", { name: "Walkie-talkie mode" }).getAttribute("aria-pressed"), "true");
    state.messages.push({ id: 90, sender: "ferret", recipient: "owner", ts: Date.now() / 1000, content: "Hello from ferret.", status: "delivered", attachments: [] });
    await until(() => calls.speak.length > 0);
    assert.deepEqual(speakTexts(calls), ["Hello from ferret."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: leaving the agent's page ends the mode", async () => {
  const { page, errors } = await setup(390);
  try {
    await openWalkie(page);
    await press(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening"));
    await page.evaluate(() => { location.hash = "#/"; });
    await later(400);
    assert.equal(await page.evaluate(() => window.__micStops), 1, "the mic is freed");
    await page.evaluate(() => { location.hash = "#/agent/stoat"; });
    await page.locator(".thread .composer textarea").waitFor();
    assert.equal(await page.locator(".walkie").count(), 0, "back to the message box");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: entering stops a dictation in progress, and every mic is released", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls);
  try {
    const { composer } = await dictate(page, "typed first");
    assert.equal(await page.evaluate(() => window.__recStarts), 1);
    await page.getByRole("button", { name: "Walkie-talkie mode" }).click();
    await page.locator(".walkie").waitFor();
    await page.waitForFunction(() => window.__micStops === 1);
    await press(page); await lift(page); // tap: walkie records
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening… tap to send"));
    assert.equal(await page.evaluate(() => window.__recStarts), 2);
    await page.getByRole("button", { name: "✕ back to chat" }).click();
    await page.locator(".walkie").waitFor({ state: "detached" });
    await later(500);
    assert.deepEqual(await page.evaluate(() => [window.__recStarts, window.__micStops]), [2, 2], "every started mic stopped");
    assert.equal(calls.transcribe.length, 0, "the dictation's words were dropped");
    assert.equal(calls.send.length, 0);
    assert.equal(await composer.locator("textarea").inputValue(), "typed first");
    assert.match(await composer.locator(".compose-status").innerText(), /Dictation stopped for walkie-talkie mode/);
    assert.equal(await composer.getByRole("button", { name: "Dictate a message" }).isEnabled(), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: entering during Send while recording drops the send", async () => {
  const { page, errors, state, calls, control } = await setup(390);
  await walkieHub(page, state, calls);
  const held = holdTranscription(control);
  try {
    const { composer, submit } = await dictate(page, "typed first");
    await submit.click();
    await page.locator(".mic.transcribing").waitFor();
    await page.getByRole("button", { name: "Walkie-talkie mode" }).click();
    await page.locator(".walkie").waitFor();
    held.answer({ json: { text: "late dictated words" } });
    await later(800);
    assert.equal(calls.send.length, 0, "nothing was sent");
    await page.getByRole("button", { name: "✕ back to chat" }).click();
    assert.equal(await composer.locator("textarea").inputValue(), "typed first", "the late words stayed out");
    assert.equal(await composer.locator("textarea").evaluate(el => el.readOnly), false, "the draft is editable again");
    assert.deepEqual(await page.evaluate(() => [window.__recStarts, window.__micStops]), [1, 1]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: a reply in a later poll queues behind the one playing", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls, ["First part."]);
  try {
    await page.addInitScript(() => { window.__playMs = 2500; });
    await openWalkie(page);
    await press(page); await later(450); await lift(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Speaking…", null, { timeout: 8000 });
    await until(() => calls.speak.length === 1);
    const pauses = await page.evaluate(() => window.__pauses);
    state.messages.push({ id: 75, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Second part.", status: "delivered", attachments: [] });
    await page.locator(".walkie-more").waitFor({ timeout: 8000 });
    assert.match(await page.locator(".walkie-reply").innerText(), /First part\. 1 more$/);
    assert.equal(await page.evaluate(() => window.__pauses), pauses, "the first reply was not cut off");
    await until(() => calls.speak.length === 2, 10000);
    assert.deepEqual(speakTexts(calls), ["First part.", "Second part."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: a reply still blocked stays blocked when another arrives", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls, ["First part."]);
  try {
    await openWalkie(page);
    await page.evaluate(() => { window.__blockPlay = true; });
    await press(page); await later(450); await lift(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Tap to hear stoat's reply", null, { timeout: 8000 });
    state.messages.push({ id: 76, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Second part.", status: "delivered", attachments: [] });
    await page.locator(".walkie-more").waitFor({ timeout: 8000 });
    assert.match(await page.locator(".walkie-reply").innerText(), /First part\. 1 more$/);
    assert.equal(await walkieStatus(page).innerText(), "Tap to hear stoat's reply");
    await page.evaluate(() => { window.__blockPlay = false; });
    await press(page); await lift(page); // the tap plays the held reply, then the next
    await until(() => calls.speak.length === 2, 10000);
    assert.deepEqual(speakTexts(calls), ["First part.", "Second part."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: another tab sending the message still moves on to the reply", async () => {
  const { page, errors, state, calls } = await setup(390);
  // Another tab won the outbox's send lock. What this tab sees: no answer
  // of its own (the request here never comes back), the hub's row with our
  // client id plus the reply in the thread, and the outbox entry removed
  // from shared storage, announced by a storage event.
  await page.route("**/owner/send", r => { calls.send.push(r.request().postDataJSON()); });
  try {
    await openWalkie(page);
    await press(page); await later(450); await lift(page);
    await until(() => calls.send.length === 1);
    const clientId = calls.send[0].client_id;
    state.messages.push({ id: 40, sender: "owner", recipient: "stoat", ts: Date.now() / 1000, content: calls.send[0].content, status: "delivered", attachments: [], client_id: clientId });
    state.messages.push({ id: 41, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Got it in the other tab.", status: "delivered", attachments: [] });
    await page.evaluate(key => {
      const oldValue = localStorage.getItem(key);
      localStorage.removeItem(key);
      dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue: null, storageArea: localStorage }));
    }, `agent-swarm:outbox:${clientId}`);
    await until(() => calls.speak.length > 0, 10000);
    assert.deepEqual(speakTexts(calls), ["Got it in the other tab."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: leaving while the recorder's stop is slow frees the mic at once", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls);
  try {
    await openWalkie(page);
    await page.evaluate(() => { window.__holdStop = true; });
    await press(page); await later(450); await lift(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Sending… (transcribing)"));
    assert.equal(await page.evaluate(() => window.__micStops), 0);
    await page.getByRole("button", { name: "✕ back to chat" }).click();
    await page.waitForFunction(() => window.__micStops === 1);
    await page.evaluate(() => window.__releaseStop()); // the late stop event changes nothing
    await later(400);
    assert.equal(calls.transcribe.length, 0);
    assert.equal(calls.send.length, 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const withError of [true, false]) test(`walkie: a recorder that ${withError ? "fails" : "stops"} by itself sends nothing`, async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls);
  try {
    await openWalkie(page);
    await press(page); await lift(page); // tap mode
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening… tap to send"));
    await page.evaluate(withError => {
      const r = window.__recorder;
      if (withError) r.onerror?.(new Event("error"));
      r.ondataavailable?.({ data: new Blob(["partial"], { type: "audio/mp4" }) });
      r.state = "inactive";
      r.onstop?.();
    }, withError);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Hold or tap to talk");
    assert.match(await page.locator(".walkie-note").innerText(),
      withError ? /Recording failed\. Nothing was sent\./ : /Recording stopped unexpectedly\. Nothing was sent\./);
    assert.equal(await page.evaluate(() => window.__micStops), 1, "the mic is released");
    // The next tap records afresh; the partial audio is never sent.
    await press(page); await lift(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening… tap to send"));
    assert.equal(calls.transcribe.length, 0);
    assert.equal(calls.send.length, 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: leaving says what it drops, and a pending message stays pending", async () => {
  const { page, errors, calls } = await setup(390);
  // The hub does not answer yet: the message waits in the outbox.
  await page.route("**/owner/send", r => { calls.send.push(r.request().postDataJSON()); });
  try {
    await openWalkie(page);
    const exit = page.getByRole("button", { name: "✕ back to chat" });
    const hint = await exit.evaluate(el => document.getElementById(el.getAttribute("aria-describedby"))?.textContent);
    assert.equal(hint, "Leaving drops only an unfinished recording. Messages already sent still go.");
    await press(page); await later(450); await lift(page);
    await until(() => calls.send.length === 1);
    await exit.click();
    await page.locator(".walkie").waitFor({ state: "detached" });
    await page.locator(".thread .msg", { hasText: "please land it" }).locator(".outbox-actions").waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// What this tab sees when another tab settles its outbox message: the entry
// leaves shared storage, announced by a storage event.
async function otherTabTookIt(page, clientId) {
  await page.evaluate(key => {
    const oldValue = localStorage.getItem(key);
    localStorage.removeItem(key);
    dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue: null, storageArea: localStorage }));
  }, `agent-swarm:outbox:${clientId}`);
}

test("walkie: failed here, delivered by another tab's retry: the reply is read", async () => {
  const { page, errors, state, calls } = await setup(390);
  // This tab hears 409 offline every time; the hub keeps the row as failed.
  await page.route("**/owner/send", r => {
    const body = r.request().postDataJSON();
    calls.send.push(body);
    if (!state.messages.some(m => m.id === 40)) {
      state.messages.push({ id: 40, sender: "owner", recipient: "stoat", ts: Date.now() / 1000, content: body.content, status: "failed", attachments: [], client_id: body.client_id });
    }
    return r.fulfill({ status: 409, json: { detail: { error: "recipient offline", message_id: 40 } } });
  });
  try {
    await openWalkie(page);
    await press(page); await later(450); await lift(page);
    await page.waitForFunction(() => /Not sent: /.test(document.querySelector(".walkie-note")?.textContent || ""), null, { timeout: 8000 });
    const clientId = calls.send[0].client_id;
    // Another tab's retry delivered the same row; the agent answered.
    state.messages.find(m => m.id === 40).status = "delivered";
    state.messages.push({ id: 41, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Back online, got it.", status: "delivered", attachments: [] });
    await otherTabTookIt(page, clientId);
    await until(() => calls.speak.length > 0, 10000);
    assert.deepEqual(speakTexts(calls), ["Back online, got it."]);
    assert.equal(await page.locator(".walkie-note").count(), 0, "the stale failure note is gone");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: another tab's unknown outcome still leads to the reply", async () => {
  const { page, errors, state, calls } = await setup(390);
  await page.route("**/owner/send", r => { calls.send.push(r.request().postDataJSON()); });
  try {
    await openWalkie(page);
    await press(page); await later(450); await lift(page);
    await until(() => calls.send.length === 1);
    const clientId = calls.send[0].client_id;
    state.messages.push({ id: 40, sender: "owner", recipient: "stoat", ts: Date.now() / 1000, content: calls.send[0].content, status: "unknown", attachments: [], client_id: clientId });
    state.messages.push({ id: 41, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "It did arrive.", status: "delivered", attachments: [] });
    await otherTabTookIt(page, clientId);
    await until(() => calls.speak.length > 0, 10000);
    assert.deepEqual(speakTexts(calls), ["It did arrive."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const answer of ["pending", "none"]) {
  test(`walkie: an uncertain answer here (${answer}), delivered by another tab: the reply is read`, async () => {
    const { page, errors, state, calls } = await setup(390);
    // This tab never learns the outcome: the hub is still delivering it (then
    // it has the message), or the request gets no answer at all.
    await page.route("**/owner/send", r => {
      const body = r.request().postDataJSON();
      calls.send.push(body);
      if (!state.messages.some(m => m.id === 40)) {
        state.messages.push({ id: 40, sender: "owner", recipient: "stoat", ts: Date.now() / 1000, content: body.content, status: "pending", attachments: [], client_id: body.client_id });
      }
      return answer === "pending"
        ? r.fulfill({ json: { ok: false, status: "pending", message_id: 40, delivery_error: "the hub is delivering this message now" } })
        : r.abort("connectionreset");
    });
    try {
      await openWalkie(page);
      await press(page); await later(450); await lift(page);
      const [note, status] = answer === "pending" ? ["Waiting: ", "Waiting for stoat…"] : ["Not sent yet", "Sending…"];
      await page.waitForFunction(note => document.querySelector(".walkie-note")?.textContent.includes(note), note, { timeout: 8000 });
      assert.equal(await walkieStatus(page).innerText(), status);
      const clientId = calls.send[0].client_id;
      state.messages.find(m => m.id === 40).status = "delivered";
      state.messages.push({ id: 41, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: "Delivered after all.", status: "delivered", attachments: [] });
      await otherTabTookIt(page, clientId);
      await until(() => calls.speak.length > 0, 10000);
      assert.deepEqual(speakTexts(calls), ["Delivered after all."]);
      assert.equal(await page.locator(".walkie-note").count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

// #1056: on iPhone Safari, walkie recordings came out under a second long,
// while Dictate worked. Each press played the silent unlock sound and called
// speechSynthesis just as the mic opened; Dictate does neither. Now the
// mode's toggle unlocks audio, and a press touches nothing but the mic.
test("walkie: audio is unlocked by the toggle, and a press touches only the mic", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls, ["Heard you."]);
  try {
    await openWalkie(page);
    const unlocked = await page.evaluate(() => window.__audioLog.splice(0));
    assert.ok(unlocked.includes("play-silent"), `the toggle's tap unlocks audio: ${unlocked}`);
    assert.ok(!unlocked.includes("mic"));
    // Read while the mic is open: the press and the recording.
    const turn = async () => {
      await press(page);
      await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening"));
      await later(450);
      const log = await page.evaluate(() => window.__audioLog.splice(0));
      await lift(page);
      return log;
    };
    assert.deepEqual(await turn(), ["mic"], "nothing plays or speaks as the mic opens");
    // The reply is read, then the next turn: again only the mic.
    await until(() => calls.speak.length === 1);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent === "Hold or tap to talk", null, { timeout: 8000 });
    await page.evaluate(() => window.__audioLog.splice(0));
    assert.deepEqual(await turn(), ["mic"]);
    await until(() => calls.transcribe.length === 2);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: barge-in pauses the reply, then opens the mic, with no unlock sound", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls, ["A long reply."]);
  try {
    await page.addInitScript(() => { window.__playMs = 5000; });
    await openWalkie(page);
    await press(page); await later(450); await lift(page);
    await page.waitForFunction(() => window.__audioLog.includes("play"), null, { timeout: 8000 }); // the reply is playing
    await page.evaluate(() => window.__audioLog.splice(0));
    await press(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening"));
    const log = await page.evaluate(() => window.__audioLog.splice(0));
    assert.equal(log.at(-1), "mic");
    assert.ok(log.includes("pause"), `the reply is stopped: ${log}`);
    assert.ok(!log.includes("play-silent") && !log.includes("play") && !log.includes("synth-speak"), `nothing plays: ${log}`);
    assert.ok(!log.includes("synth-cancel"), `the browser voice was idle, so it is left alone: ${log}`);
    await lift(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie and Dictate tell the hub how long the recording ran and if the mic was muted", async () => {
  const { page, errors, state, calls } = await setup(390);
  await walkieHub(page, state, calls);
  try {
    await openWalkie(page);
    await press(page);
    await page.waitForFunction(() => document.querySelector(".walkie-status").textContent.startsWith("Listening"));
    await later(700);
    await page.evaluate(() => window.__track.dispatchEvent(new Event("mute")));
    await lift(page);
    await until(() => calls.transcribe.length === 1);
    const h = calls.recordings[0];
    assert.ok(Number(h["x-recording-ms"]) >= 600, `clock time: ${h["x-recording-ms"]}`);
    assert.equal(h["x-recording-chunks"], "1");
    assert.equal(h["x-recording-muted"], "1");
    // Dictate in the message box sends the same.
    await page.getByRole("button", { name: "✕ back to chat" }).click();
    await page.getByRole("button", { name: "Dictate a message" }).click();
    await page.waitForFunction(() => window.__recStarts === 2);
    await later(300);
    await page.getByRole("button", { name: "Stop dictation" }).click();
    await until(() => calls.transcribe.length === 2);
    const d = calls.recordings[1];
    assert.ok(Number(d["x-recording-ms"]) >= 200, `clock time: ${d["x-recording-ms"]}`);
    assert.equal(d["x-recording-muted"], "0");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// Entering walkie mode unlocks audio only when the player is idle: the
// unlock takes over the shared element, so it would drop a message still
// loading or waiting for "tap to play" (#1060).
test("walkie: entering keeps a message waiting for 'tap to play'", async () => {
  const { page, errors, calls } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.evaluate(() => { window.__blockPlay = true; });
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    await page.locator(".msg-speak.blocked").waitFor();
    await page.getByRole("button", { name: "Walkie-talkie mode" }).click();
    await page.locator(".walkie").waitFor();
    await page.getByRole("button", { name: "✕ back to chat" }).click();
    await page.locator(".walkie").waitFor({ state: "detached" });
    await page.evaluate(() => { window.__blockPlay = false; window.__audioLog.splice(0); });
    await page.locator(".msg-speak.blocked").click();
    await page.waitForFunction(() => window.__audioLog.includes("play"));
    // It plays to the end and the button is ready again.
    await page.waitForFunction(() => document.querySelector('[aria-label="Read message 3 aloud"]')?.textContent.includes("listen"));
    assert.equal(calls.speak.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: entering keeps a message that is still loading", async () => {
  const { page, errors, calls, control } = await setup(390);
  let answer;
  control.speak = () => new Promise(resolve => { answer = resolve; });
  try {
    await page.goto(base + "#/agent/stoat");
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    await until(() => calls.speak.length === 1);
    await page.evaluate(() => window.__audioLog.splice(0)); // the listen tap's own unlock
    await page.getByRole("button", { name: "Walkie-talkie mode" }).click();
    await page.locator(".walkie").waitFor();
    assert.ok(!(await page.evaluate(() => window.__audioLog)).includes("play-silent"), "no unlock over the loading message");
    await page.getByRole("button", { name: "✕ back to chat" }).click();
    answer({ body: "ID3fake", contentType: "audio/mpeg" });
    await page.waitForFunction(() => window.__audioLog.includes("play"));
    await page.waitForFunction(() => document.querySelector('[aria-label="Read message 3 aloud"]')?.textContent.includes("listen"));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// ---- Walkie-talkie: spoken summaries -------------------------------------

const LONG = "The export **failed** at step 3.\n\nThe disk was full, so I moved the old logs away and started it again.";
const statusIs = (page, text) => page.waitForFunction(t => document.querySelector(".walkie-status")?.textContent === t, text, { timeout: 8000 });
const sayIt = async page => { await press(page); await later(450); await lift(page); };

test("walkie: a reply is read as a summary, and in full on a tap", async () => {
  const { page, errors, state, calls, control } = await setup(390);
  await walkieHub(page, state, calls, [LONG]);
  control.summary = async () => ({ json: { summary: "The export failed, and it is running again.", reason: null } });
  try {
    await page.addInitScript(() => { window.__playMs = 20000; });
    await openWalkie(page);
    await sayIt(page);
    await statusIs(page, "Speaking a summary…");
    await until(() => calls.speak.length === 1);
    assert.deepEqual(calls.summary, [LONG]);
    assert.deepEqual(speakTexts(calls), ["The export failed, and it is running again."]);
    assert.match(await page.locator(".walkie-reply").innerText(), /The disk was full/, "the whole reply stays on screen");
    assert.match(calls.send[0].context, /^walkie-talkie: /, "the agent is told the owner is listening");
    const full = page.getByRole("button", { name: "read in full" });
    assert.ok((await full.boundingBox()).height >= 44, "a phone-sized target");
    const pauses = await page.evaluate(() => window.__pauses);
    await full.click();
    await until(() => calls.speak.length === 2);
    await statusIs(page, "Speaking…");
    assert.ok(await page.evaluate(() => window.__pauses) > pauses, "the summary stops");
    assert.equal(calls.speak[1].text, "The export failed at step 3. The disk was full, so I moved the old logs away and started it again.");
    assert.equal(calls.summary.length, 1);
    assert.equal(await full.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [name, answer] of [["busy", { json: { summary: null, reason: "busy" } }], ["failing", { status: 500, body: "no" }], ["odd", { json: { summary: 5 } }]]) {
  test(`walkie: a ${name} summary route means the full text`, async () => {
    const { page, errors, state, calls, control } = await setup(390);
    await walkieHub(page, state, calls, [LONG]);
    control.summary = async () => answer;
    try {
      await page.addInitScript(() => { window.__playMs = 20000; });
      await openWalkie(page);
      await sayIt(page);
      await statusIs(page, "Speaking…");
      await until(() => calls.speak.length === 1);
      assert.match(calls.speak[0].text, /^The export failed at step 3\. The disk/);
      assert.equal(await page.getByRole("button", { name: "read in full" }).count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const way of ["talking again", "leaving"]) test(`walkie: ${way} while the summary is made plays nothing later`, async () => {
  const { page, errors, state, calls, control } = await setup(390);
  await walkieHub(page, state, calls, [LONG]);
  let release;
  control.summary = () => new Promise(resolve => { release = () => resolve({ json: { summary: "Too late.", reason: null } }); });
  try {
    await openWalkie(page);
    await sayIt(page);
    await until(() => calls.summary.length === 1);
    const aborted = page.waitForEvent("requestfailed", r => r.url().endsWith("/voice/summary"));
    await page.evaluate(() => { window.__audioLog.length = 0; });
    if (way === "leaving") await page.getByRole("button", { name: "✕ back to chat" }).click();
    else { await press(page); await page.waitForFunction(() => window.__recStarts === 2); }
    await aborted;
    const log = await page.evaluate(() => window.__audioLog);
    if (way === "talking again") assert.deepEqual(log, ["pause", "mic"], "only the pause before the mic opens");
    release();
    await later(500);
    assert.deepEqual(speakTexts(calls), []);
    assert.ok(!(await page.evaluate(() => window.__audioLog)).some(e => e.startsWith("play")));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: two replies are summarised and read in order", async () => {
  const { page, errors, state, calls, control } = await setup(390);
  await walkieHub(page, state, calls);
  control.summary = async ({ text }) => { if (text.startsWith("One")) await later(600); return { json: { summary: `Short ${text.split(" ")[0]}.`, reason: null } }; };
  try {
    await openWalkie(page);
    await sayIt(page);
    await until(() => calls.send.length === 1);
    for (const [id, word] of [[60, "One"], [61, "Two"]]) {
      state.messages.push({ id, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: `${word} long reply`, status: "delivered", attachments: [] });
    }
    await until(() => calls.speak.length === 2, 12000);
    assert.deepEqual(speakTexts(calls), ["Short One.", "Short Two."]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("the listen button and auto-read keep the full text", async () => {
  const { page, errors, state, calls } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    await until(() => calls.speak.length === 1);
    await page.getByRole("button", { name: "Read new messages aloud" }).click();
    state.messages.push({ id: 60, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: LONG, status: "delivered", attachments: [] });
    await until(() => calls.speak.length === 2);
    assert.equal(calls.speak.length, 2);
    assert.deepEqual(calls.summary, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: a retried message keeps its voice context, and the thread shows it short", async () => {
  const { page, errors, state, calls } = await setup(390);
  let tries = 0;
  await page.route("**/owner/send", r => {
    const body = r.request().postDataJSON();
    calls.send.push(body);
    if (!tries++) return r.fulfill({ status: 503, json: { detail: "restarting" } });
    state.messages.push({ id: 40, sender: "owner", recipient: "stoat", ts: Date.now() / 1000, content: body.content, context: body.context, status: "delivered", attachments: [] });
    return r.fulfill({ json: { ok: true, status: "delivered", message_id: 40 } });
  });
  try {
    await openWalkie(page);
    await sayIt(page);
    await until(() => calls.send.length === 2, 12000);
    assert.equal(calls.send.length, 2);
    assert.match(calls.send[0].context, /^walkie-talkie: .*spoken/);
    assert.deepEqual(calls.send[1], calls.send[0], "the same message, context and all");
    await page.getByRole("button", { name: "✕ back to chat" }).click();
    await page.locator(".ctx", { hasText: "walkie-talkie" }).first().waitFor();
    assert.deepEqual(await page.locator(".ctx", { hasText: "walkie-talkie" }).allInnerTexts(), ["walkie-talkie"]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("walkie: with two replies, the panel shows the one being read", async () => {
  const { page, errors, state, calls, control } = await setup(390);
  await walkieHub(page, state, calls);
  control.summary = async ({ text }) => ({ json: { summary: `Short ${text.split(" ")[0]}.`, reason: null } });
  const reply = () => page.locator(".walkie-reply").innerText();
  const full = page.getByRole("button", { name: "read in full" });
  try {
    await page.addInitScript(() => { window.__playMs = 60000; });
    await openWalkie(page);
    await sayIt(page);
    await until(() => calls.send.length === 1);
    for (const [id, word] of [[60, "One"], [61, "Two"]]) {
      state.messages.push({ id, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: `${word} long reply`, status: "delivered", attachments: [] });
    }
    await statusIs(page, "Speaking a summary…");
    await page.locator(".walkie-more").waitFor();
    assert.match(await reply(), /One long reply 1 more$/);
    await full.click();
    await until(() => calls.speak.length === 2);
    await statusIs(page, "Speaking…");
    assert.equal(calls.speak[1].text, "One long reply.");
    assert.match(await reply(), /One long reply 1 more$/);
    await page.waitForFunction(() => window.__plays.filter(s => !window.__silent.has(s)).length === 2);
    await page.evaluate(() => window.__audio.onended());
    await until(() => calls.speak.length === 3);
    await statusIs(page, "Speaking a summary…");
    assert.equal(calls.speak[2].text, "Short Two.");
    assert.match(await reply(), /Two long reply$/);
    await full.click();
    await until(() => calls.speak.length === 4);
    assert.equal(calls.speak[3].text, "Two long reply.");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// ---- Long messages, read in parts ------------------------------------------

const PARTS = [..."ABC"].map(c => `${c} is a part of it. `.repeat(200).trim()); // each under 5,000, no two together
const longMessage = `${PARTS.join("\n\n")}\n\nDo not approve.`;
const heardAll = calls => speakTexts(calls).join(" ");

async function openLong(page, state) {
  state.messages.push({ id: 50, sender: "stoat", recipient: "owner", ts: Date.now() / 1000, content: longMessage, status: "delivered", attachments: [] });
  await page.addInitScript(() => { window.__playMs = 600000; });
  await page.goto(base + "#/agent/stoat");
  await page.getByRole("button", { name: "Read message 50 aloud" }).click();
}
// Say how far the playing part is, as the browser would.
const at = (page, currentTime, duration) => page.evaluate(([c, d]) => {
  Object.defineProperty(window.__audio, "currentTime", { configurable: true, get: () => c });
  Object.defineProperty(window.__audio, "duration", { configurable: true, get: () => d });
  window.__audio.dispatchEvent(new Event("timeupdate"));
}, [currentTime, duration]);
const partEnds = page => page.evaluate(() => window.__audio.onended());

test("a long message starts with a small part and is read to its last line, later parts asked for when needed", async () => {
  const { page, errors, state, calls } = await setup(390);
  try {
    await openLong(page, state);
    const stop = page.getByRole("button", { name: "Stop reading message 50" });
    await stop.waitFor();
    const played = n => page.waitForFunction(k => window.__plays.filter(s => !window.__silent.has(s)).length === k, n);
    await until(() => calls.speak.length === 2); // at once, with nothing said about the time
    assert.ok(calls.speak[0].text.length >= 400 && calls.speak[0].text.length <= 600);
    assert.ok(calls.speak[1].text.length > 4000);
    await at(page, 35, 36);
    await later(100);
    assert.equal(calls.speak.length, 2, "asked for once");
    await partEnds(page);
    await played(2);
    await at(page, 10, 300);
    await later(200);
    assert.equal(calls.speak.length, 2, "nothing asked for early");
    await at(page, 285, 300);
    await until(() => calls.speak.length === 3);
    await at(page, 290, 300);
    await later(100);
    assert.equal(calls.speak.length, 3, "asked for once");
    await partEnds(page);
    await played(3);
    await stop.waitFor();
    // No timeupdate near the end (or no known length): asked for at the end.
    for (let n = 4; !/Do not approve\.$/.test(calls.speak.at(-1).text); n++) {
      await partEnds(page);
      await until(() => calls.speak.length === n);
      await played(n);
    }
    assert.ok(calls.speak.length >= 4 && calls.speak.every(c => c.text.length <= 5000));
    assert.equal(heardAll(calls), longMessage.replaceAll("\n\n", " "));
    await partEnds(page);
    await page.waitForFunction(() => !document.querySelector(".msg-speak:not(.idle)"));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("stopping a long message ends all of it, also between two parts", async () => {
  const { page, errors, state, calls, control } = await setup(390);
  try {
    // The second part never comes.
    control.speak = ({ text }) => (text.length > 600 ? new Promise(() => {}) : { body: "ID3fake", contentType: "audio/mpeg" });
    await openLong(page, state);
    const stop = page.getByRole("button", { name: "Stop reading message 50" });
    await stop.waitFor();
    await partEnds(page);
    await until(() => calls.speak.length === 2);
    const aborted = page.waitForEvent("requestfailed", r => r.url().endsWith("/voice/speak"));
    await stop.click();
    await aborted;
    await page.evaluate(() => { window.__audioLog.length = 0; window.__audio.onended?.(); });
    await later(300);
    assert.equal(calls.speak.length, 2);
    assert.deepEqual(await page.evaluate(() => window.__audioLog), []);
    assert.equal(await page.locator(".msg-speak:not(.idle)").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a later part that fails says the reading stopped early; one held back waits for a tap", async () => {
  const { page, errors, state, calls, control } = await setup(390);
  try {
    await openLong(page, state);
    await page.getByRole("button", { name: "Stop reading message 50" }).waitFor();
    await page.evaluate(() => { window.__blockPlay = true; });
    await partEnds(page);
    const held = page.locator(".msg-speak.blocked");
    await held.waitFor();
    await page.evaluate(() => { window.__blockPlay = false; });
    await held.click();
    await page.getByRole("button", { name: "Stop reading message 50" }).waitFor();
    assert.equal(calls.speak.length, 2, "the tap plays what was loaded");
    control.speak = async () => ({ status: 502, json: { detail: { error: "text to speech failed" } } });
    await partEnds(page);
    await page.locator(".speech-error").waitFor();
    assert.match(await page.locator(".speech-error").textContent(), /Reading stopped early, after part 2 of \d: text to speech failed/);
    assert.equal(await page.locator(".msg-speak:not(.idle)").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// A blob URL that is not in use any more is only allowed in the cache: one
// per part that was asked for and arrived.
const audioUrls = page => page.evaluate(() => window.__audioUrls);

test("nothing is fetched ahead while a part is held back", async () => {
  const { page, errors, state, calls } = await setup(390);
  try {
    await page.addInitScript(() => { window.__blockPlay = true; });
    await openLong(page, state);
    const held = page.locator(".msg-speak.blocked");
    await held.waitFor();
    await at(page, 0, 25);
    await later(200);
    assert.equal(calls.speak.length, 1);
    await page.evaluate(() => { window.__blockPlay = false; });
    await held.click();
    await page.getByRole("button", { name: "Stop reading message 50" }).waitFor();
    await at(page, 1, 25);
    await until(() => calls.speak.length === 2);
    assert.equal(calls.speak.length, 2);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a last timeupdate from a part that is over fetches nothing", async () => {
  const { page, errors, state, calls, control } = await setup(390);
  try {
    await openLong(page, state);
    const played = n => page.waitForFunction(k => window.__plays.filter(s => !window.__silent.has(s)).length === k, n);
    await page.waitForFunction(() => window.__audioUrls === 2);
    await partEnds(page);
    await played(2);
    let release;
    control.speak = () => new Promise(resolve => { release = () => resolve({ body: "ID3fake", contentType: "audio/mpeg" }); });
    await partEnds(page);
    await until(() => calls.speak.length === 3);
    await at(page, 299, 300);
    await later(200);
    assert.equal(calls.speak.length, 3, "part 4 is not asked for while part 3 loads");
    release();
    await played(3);
    assert.equal(calls.speak.length, 3);
    assert.equal(await audioUrls(page), 3);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const way of ["fails", "is stopped"]) test(`when a part ${way}, the one fetched ahead is dropped`, async () => {
  const { page, errors, state, calls, control } = await setup(390);
  try {
    let release;
    const answer = { body: "ID3fake", contentType: "audio/mpeg" };
    control.speak = ({ text }) => (text.length <= 600 ? answer : new Promise(resolve => { release = () => resolve(answer); }));
    await openLong(page, state);
    const stop = page.getByRole("button", { name: "Stop reading message 50" });
    await stop.waitFor();
    await until(() => calls.speak.length === 2);
    const aborted = page.waitForEvent("requestfailed", r => r.url().endsWith("/voice/speak"));
    if (way === "fails") {
      await page.evaluate(() => window.__audio.onerror());
      await page.locator(".speech-error", { hasText: "the audio did not play" }).waitFor();
    } else await stop.click();
    await aborted;
    release();
    await at(page, 299, 300);
    await later(300);
    assert.equal(calls.speak.length, 2);
    assert.equal(await audioUrls(page), 1, "the late answer makes no blob URL");
    assert.equal(await page.locator(".msg-speak:not(.idle)").count(), 0);
    assert.ok(await page.evaluate(() => !window.__audio.onended && !window.__audio.onerror && !window.__audio.ontimeupdate));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("turning on auto-read leaves a message held back for a tap alone", async () => {
  const { page, errors, calls } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.evaluate(() => { window.__blockPlay = true; window.__playMs = 60000; });
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    const held = page.locator(".msg-speak.blocked");
    await held.waitFor();
    const plays = await page.evaluate(() => window.__plays.length);
    await page.getByRole("button", { name: "Read new messages aloud" }).click();
    assert.equal(await page.evaluate(() => window.__plays.length), plays, "no silence over the message");
    await page.evaluate(() => { window.__blockPlay = false; });
    await held.click();
    await page.getByRole("button", { name: "Stop reading message 3" }).waitFor();
    assert.ok(await page.evaluate(() => !window.__silent.has(window.__plays.at(-1))));
    assert.equal(calls.speak.length, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("turning on auto-read as a message starts to play leaves it playing", async () => {
  const { page, errors } = await setup(390);
  try {
    await page.goto(base + "#/agent/stoat");
    // The toggle is tapped after play() is called and before it resolves.
    await page.evaluate(() => {
      window.__playMs = 60000;
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        const started = play.call(this);
        if (!window.__silent.has(this.src) && !window.__toggled) {
          window.__toggled = true;
          document.querySelector(".auto-read").click();
        }
        return started;
      };
    });
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    await page.getByRole("button", { name: "Stop reading message 3" }).waitFor();
    assert.ok(await page.evaluate(() => window.__toggled && !window.__silent.has(window.__plays.at(-1))));
    assert.equal(await page.locator(".auto-read.on").count(), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("auto-read turned on while idle unlocks audio; listening to another message does too", async () => {
  const { page, errors } = await setup(390);
  const silent = () => page.evaluate(() => window.__plays.filter(s => window.__silent.has(s)).length);
  try {
    await page.goto(base + "#/agent/stoat");
    await page.getByRole("button", { name: "Read new messages aloud" }).click();
    assert.equal(await silent(), 1);
    await page.evaluate(() => { window.__blockPlay = true; });
    await page.getByRole("button", { name: "Read message 3 aloud" }).click();
    await page.locator(".msg-speak.blocked").waitFor();
    const before = await silent();
    await page.evaluate(() => { window.__blockPlay = false; });
    await page.getByRole("button", { name: "Read message 6 aloud" }).click();
    await page.waitForFunction(() => !document.querySelector(".msg-speak:not(.idle)"));
    assert.equal(await silent(), before + 1, "this tap unlocks too, over the message held back");
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
