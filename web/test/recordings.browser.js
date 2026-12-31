// A recording never gets lost between the end of the recording and its message:
// slow and cut networks, reloads, other agents, other tabs, full storage.
// Phone width. The microphone, Whisper and the hub are stand-ins.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';
import { stubs } from './fixtures/voice-stubs.js';

let browser, base;
launch(s => ({ browser, base } = s));
const later = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, what, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await check()) return; await later(40); }
  assert.fail(`timed out: ${what}`);
}

const DOWN = { status: 503, json: { detail: { error: 'speech to text is not running' } } };
const BUSY = { status: 429, json: { detail: { error: 'another recording is being transcribed' } } };
const CUT = 'cut'; // the connection breaks off

// One browser profile with a hub behind it, for one or more tabs. Like the real
// hub it takes each client id once, and refuses other text under the same id.
// hub.transcribe(n, sound) and hub.send(body, n) answer: undefined is a good answer.
async function profile(t, { init } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  t.after(() => context.close());
  await context.addInitScript(stubs);
  if (init) await context.addInitScript(init);
  const hub = { uploads: [], posts: [], got: new Map(), errors: [], words: { 'fake-m4a': 'please land it' }, transcribe: () => {}, send: () => {} };
  const give = async (route, answer) => { try { if (answer === CUT) await route.abort('connectionreset'); else await route.fulfill(answer); } catch { /* the page has gone */ } };
  hub.contents = () => [...hub.got.values()].map(m => `${m.recipient}: ${m.content}`);
  hub.open = async (where = '#/agent/stoat') => {
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => hub.errors.push(e.message));
    await mock(page, fixture());
    await page.route('**/voice', r => r.fulfill({ json: { stt: true, tts: false, voices: ['eve'], default_voice: 'eve', max_text: 5000 } }));
    await page.route('**/voice/transcribe', async r => {
      const sound = r.request().postData();
      hub.uploads.push(sound);
      hub.uploader = page;
      await give(r, await hub.transcribe(hub.uploads.length, sound) ?? { json: { text: hub.words[sound] } });
    });
    await page.route('**/owner/send', async r => {
      const body = r.request().postDataJSON();
      hub.posts.push(body);
      const answer = await hub.send(body, hub.posts.length);
      const known = hub.got.get(body.client_id);
      if (known && known.content !== body.content) return give(r, { status: 422, json: { detail: { error: 'this client id was used for another message' } } });
      if (answer === undefined || answer.lost) hub.got.set(body.client_id, body);
      await give(r, answer?.lost ? CUT : answer ?? { json: { ok: true, status: 'delivered' } });
    });
    await page.goto(base + where);
    return page;
  };
  hub.context = context;
  return hub;
}

const composer = page => page.locator('.composer').last();
const box = page => composer(page).locator('textarea');
const row = page => page.locator('.kept-recording');
const state = (page, text) => page.locator('.outbox-state').filter({ hasText: text });
const act = (page, name) => page.locator('.outbox-actions').getByRole('button', { name, exact: true });
const goTo = (page, agent) => page.evaluate(a => { location.hash = `#/agent/${a}`; }, agent);
async function talk(page, typed = '') {
  if (typed) await box(page).fill(typed);
  await composer(page).getByRole('button', { name: 'Dictate a message' }).tap();
  await composer(page).getByRole('button', { name: 'Stop dictation' }).waitFor();
}
const stop = page => composer(page).getByRole('button', { name: 'Stop dictation' }).tap();
const send = page => composer(page).locator('button[type=submit]').tap();
// What this device still keeps: the outbox and the sound.
const kept = page => page.evaluate(async () => {
  const items = Object.keys(localStorage).filter(k => /^agent-swarm:(outbox|recording):/.test(k)).map(k => JSON.parse(localStorage[k]));
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('agent-swarm-recordings', 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); r.onupgradeneeded = () => r.result.createObjectStore('sound', { keyPath: 'id' }); });
  const sounds = await new Promise(resolve => { const r = db.transaction('sound').objectStore('sound').count(); r.onsuccess = () => resolve(r.result); });
  db.close();
  return { items, sounds };
});
const clean = async page => { const k = await kept(page); return !k.items.length && !k.sounds; };
const inDraft = (page, text) => until(async () => await box(page).inputValue() === text, `the draft "${text}"`);
async function delivered(hub, page, ...contents) {
  await until(() => hub.got.size >= contents.length, 'the message at the hub', 12000);
  await until(() => clean(page), 'an empty device');
  await later(250);
  assert.deepEqual(hub.contents(), contents);
  assert.deepEqual(hub.errors, []);
}

// ---- Send, with trouble on the way ----

for (const [what, answers] of [
  ['the connection breaks during the upload', [CUT]],
  ['the hub is busy with another recording', [BUSY, BUSY]],
  ['Whisper is down for a moment', [DOWN]],
  ['the answer cannot be read', [{ body: '{not json', contentType: 'application/json' }]],
  ['the answer has no text', [{ json: { result: 'ok' } }]],
]) for (const when of ['while recording', 'while transcribing']) {
  test(`Send ${when}, and ${what}: it is sent by itself, once`, async t => {
    const hub = await profile(t);
    // The first answer comes after the press: before it, Send would be a new message.
    let sent; const pressed = new Promise(resolve => { sent = resolve; });
    hub.transcribe = async n => { await pressed; return answers[n - 1]; };
    const page = await hub.open();
    await talk(page, 'Typed first');
    if (when === 'while transcribing') { await stop(page); await page.locator('.mic.transcribing').waitFor(); }
    await send(page);
    assert.equal(await box(page).inputValue(), '', 'the message box is free at once');
    await page.locator('.voice-note').waitFor();
    assert.deepEqual(hub.posts, []);
    sent();
    await delivered(hub, page, 'stoat: Typed first please land it');
    assert.equal(hub.uploads.length, answers.length + 1);
    assert.equal(hub.posts.length, 1);
  });
}

test('a slow answer: the box is free, the chat says what happens', async t => {
  const hub = await profile(t);
  let answer;
  hub.transcribe = () => new Promise(resolve => { answer = resolve; });
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await state(page, 'transcribing, then sending').waitFor();
  assert.equal(await page.locator('.compose-status.error').count(), 0);
  await box(page).fill('Another one');
  await send(page);
  await until(() => hub.got.size === 1, 'the typed message');
  answer();
  await delivered(hub, page, 'stoat: Another one', 'stoat: Typed first please land it');
});

test('without a network the recording waits, and goes when it is back', async t => {
  const hub = await profile(t);
  const page = await hub.open();
  await talk(page);
  hub.transcribe = () => CUT;
  await send(page);
  await state(page, 'could not transcribe yet: the hub did not answer').waitFor();
  assert.equal((await kept(page)).sounds, 1);
  hub.transcribe = () => {};
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await delivered(hub, page, 'stoat: please land it');
});

test('after many tries it waits for the owner, with play, try again, edit and delete', async t => {
  const hub = await profile(t);
  hub.transcribe = () => DOWN;
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await state(page, 'could not transcribe yet').waitFor();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('agent-swarm:recording:'));
    localStorage[key] = JSON.stringify({ ...JSON.parse(localStorage[key]), attempts: 5, nextAt: 0 });
  });
  await state(page, 'Kept on this device until').waitFor();
  const uploads = hub.uploads.length;
  await later(1500);
  assert.equal(hub.uploads.length, uploads, 'no more tries by itself');
  for (const name of ['play', 'try again', 'edit', 'delete']) {
    const at = await act(page, name).boundingBox();
    assert.ok(at.height >= 44 && at.x >= 0 && at.x + at.width <= 390, `${name}: ${JSON.stringify(at)}`);
  }
  await act(page, 'play').tap();
  await until(() => page.evaluate(() => window.__plays.some(s => s.startsWith('blob:'))), 'the sound to play');
  hub.transcribe = () => {};
  await act(page, 'try again').tap();
  await delivered(hub, page, 'stoat: Typed first please land it');
});

for (const typed of ['Typed first', '']) test(`no speech ${typed ? 'with' : 'without'} typed text: nothing is sent and both are kept`, async t => {
  const hub = await profile(t);
  hub.transcribe = () => ({ json: { text: ' ' } });
  const page = await hub.open();
  await talk(page, typed);
  await send(page);
  await state(page, 'no speech heard. Not sent').waitFor();
  await page.locator('.compose-status').filter({ hasText: /^not sent: no speech heard\. The recording is kept above\.$/ }).waitFor();
  await later(300);
  assert.deepEqual(hub.posts, []);
  assert.equal((await kept(page)).sounds, 1);
  if (typed) assert.equal(await page.locator('.msg.pending .md').innerText(), typed);
  await act(page, 'edit').tap();
  await inDraft(page, typed);
  await row(page).filter({ hasText: 'no speech heard' }).waitFor();
  await row(page).getByRole('button', { name: 'delete' }).tap();
  await page.locator('dialog').getByRole('button', { name: 'delete' }).tap();
  await until(() => clean(page), 'the sound to go');
  assert.equal(await box(page).inputValue(), typed);
});

test('a recording that the hub refuses is kept and not tried by itself', async t => {
  const hub = await profile(t);
  hub.transcribe = () => ({ status: 413, json: { detail: { error: 'recording too large' } } });
  const page = await hub.open();
  await talk(page);
  await send(page);
  await state(page, 'could not transcribe: recording too large. Not sent').waitFor();
  await later(2500);
  assert.equal(hub.uploads.length, 1);
});

// ---- The right agent ----

test('Send, then another agent before the recorder has stopped', async t => {
  const hub = await profile(t);
  const page = await hub.open();
  await talk(page, 'For stoat');
  await page.evaluate(() => { window.__holdStop = true; });
  await send(page);
  await goTo(page, 'ferret');
  await page.locator('textarea[aria-label="Message ferret as owner"]').fill('For ferret');
  await page.evaluate(() => window.__releaseStop());
  await delivered(hub, page, 'stoat: For stoat please land it');
  assert.equal(await box(page).inputValue(), 'For ferret');
});

test('without Send, leaving while recording keeps the words for that agent', async t => {
  const hub = await profile(t);
  const page = await hub.open();
  await talk(page, 'For stoat');
  await goTo(page, 'ferret');
  await page.locator('textarea[aria-label="Message ferret as owner"]').waitFor();
  await until(() => hub.uploads.length === 1, 'the upload');
  await later(300);
  assert.equal(await box(page).inputValue(), '');
  await goTo(page, 'stoat');
  await inDraft(page, 'For stoat please land it');
  await until(() => clean(page), 'an empty device');
  await page.reload();
  await inDraft(page, 'For stoat please land it');
  assert.deepEqual(hub.posts, []);
});

test('two recordings in a row, with a hub that takes one at a time', async t => {
  const hub = await profile(t);
  hub.words = { one: 'first words', two: 'second words' };
  let taken = 0;
  hub.transcribe = async (n) => { if (taken || n === 2) return BUSY; taken++; await later(700); taken--; };
  const page = await hub.open();
  for (const [sound, typed] of [['one', 'A'], ['two', 'B']]) {
    await page.evaluate(s => { window.__sound = s; }, sound);
    await talk(page, typed);
    await send(page);
  }
  await delivered(hub, page, 'stoat: A first words', 'stoat: B second words');
});

test('a recording to one agent does not hold a message to another', async t => {
  const hub = await profile(t);
  hub.transcribe = () => DOWN;
  const page = await hub.open();
  await talk(page);
  await send(page);
  await state(page, 'could not transcribe yet').waitFor();
  await goTo(page, 'ferret');
  await page.locator('textarea[aria-label="Message ferret as owner"]').fill('hello');
  await send(page);
  await until(() => hub.got.size === 1, 'the other message');
  assert.deepEqual(hub.contents(), ['ferret: hello']);
});

// ---- Reload at each step ----

test('reload during the upload', async t => {
  const hub = await profile(t);
  hub.transcribe = n => (n === 1 ? new Promise(() => {}) : undefined);
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await until(() => hub.uploads.length === 1, 'the upload');
  await page.reload();
  await delivered(hub, page, 'stoat: Typed first please land it');
});

test('reload while it waits for its next try', async t => {
  const hub = await profile(t);
  hub.transcribe = n => (n === 1 ? DOWN : undefined);
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await state(page, 'could not transcribe yet').waitFor();
  await page.reload();
  await delivered(hub, page, 'stoat: Typed first please land it');
});

test('reload with the words in: they are not transcribed again', async t => {
  const hub = await profile(t);
  hub.transcribe = n => ({ json: { text: `words ${n}` } });
  hub.send = (b, n) => (n === 1 ? new Promise(() => {}) : undefined);
  const page = await hub.open();
  await talk(page);
  await send(page);
  await until(() => hub.posts.length === 1, 'the send');
  await page.reload();
  await delivered(hub, page, 'stoat: words 1');
  assert.equal(hub.uploads.length, 1);
});

for (const reload of [false, true]) test(`the answer to the send is lost${reload ? ', then a reload' : ''}: the same message again, recorded once`, async t => {
  const hub = await profile(t);
  hub.transcribe = n => ({ json: { text: `words ${n}` } });
  hub.send = (b, n) => (n === 1 ? { lost: true } : undefined);
  const page = await hub.open();
  await talk(page);
  await send(page);
  await until(() => hub.posts.length === 1, 'the send');
  if (reload) await page.reload();
  await delivered(hub, page, 'stoat: words 1');
  assert.equal(new Set(hub.posts.map(p => `${p.client_id} ${p.content}`)).size, 1);
  assert.equal(hub.uploads.length, 1);
});

test('reload during a dictation without Send: the words come into the draft', async t => {
  const hub = await profile(t);
  hub.transcribe = n => (n === 1 ? new Promise(() => {}) : undefined);
  const page = await hub.open();
  await talk(page, 'Typed first');
  await stop(page);
  await until(() => hub.uploads.length === 1, 'the upload');
  await page.reload();
  await inDraft(page, 'Typed first please land it');
  await until(() => clean(page), 'an empty device');
  assert.deepEqual(hub.posts, []);
});

// ---- Taking it back ----

test('delete during the upload: it is never sent', async t => {
  const hub = await profile(t);
  let answer;
  hub.transcribe = () => new Promise(resolve => { answer = resolve; });
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await until(() => answer, 'the upload');
  await act(page, 'delete').tap();
  await page.locator('dialog').getByRole('button', { name: 'delete' }).tap();
  answer();
  await until(() => clean(page), 'an empty device');
  await later(500);
  assert.deepEqual(hub.posts, []);
});

test('edit during the upload: text, file and words come into the draft, nothing is sent', async t => {
  const hub = await profile(t, { init: () => { localStorage.setItem('agent-swarm:draft:stoat:thread', JSON.stringify({ text: '', images: ['a'.repeat(64) + '.file.notes.txt'] })); } });
  let answer;
  hub.transcribe = () => new Promise(resolve => { answer = resolve; });
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await until(() => answer, 'the upload');
  assert.equal(await page.locator('.compose-image').count(), 0);
  await act(page, 'edit').tap();
  await inDraft(page, 'Typed first');
  await page.locator('.compose-image').waitFor();
  answer();
  await inDraft(page, 'Typed first please land it');
  await until(() => clean(page), 'an empty device');
  assert.deepEqual(hub.posts, []);
});

// ---- Without Send ----

test('a failed dictation is kept under the message box, and try again puts its words in', async t => {
  const hub = await profile(t);
  hub.transcribe = n => (n === 1 ? { status: 400, json: { detail: { error: 'bad sound' } } } : undefined);
  const page = await hub.open();
  await talk(page, 'Typed first');
  await stop(page);
  await row(page).filter({ hasText: 'could not transcribe: bad sound. Kept on this device until' }).waitFor();
  for (const button of await row(page).getByRole('button').all()) {
    const at = await button.boundingBox();
    assert.ok(at.height >= 44 && at.x >= 0 && at.x + at.width <= 390, JSON.stringify(at));
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await row(page).getByRole('button', { name: 'play' }).tap();
  await until(() => page.evaluate(() => window.__plays.some(s => s.startsWith('blob:'))), 'the sound to play');
  await box(page).fill('Typed first, and more');
  await row(page).getByRole('button', { name: 'try again' }).tap();
  await inDraft(page, 'Typed first, and more please land it');
  await until(() => clean(page), 'an empty device');
  assert.equal(await row(page).count(), 0);
  assert.deepEqual(hub.posts, []);
});

test('a recorder that breaks off keeps what was said', async t => {
  const hub = await profile(t);
  const page = await hub.open();
  await talk(page, 'Typed first');
  await page.evaluate(() => {
    const r = window.__recorder;
    r.ondataavailable({ data: new Blob(['fake'], { type: 'audio/mp4' }) });
    r.state = 'inactive';
    r.onerror(new Event('error'));
    r.ondataavailable({ data: new Blob(['-m4a'], { type: 'audio/mp4' }) });
    r.onstop();
  });
  await inDraft(page, 'Typed first please land it');
  assert.deepEqual(hub.uploads, ['fake-m4a']);
});

// ---- The page ends while it records ----

const piece = (page, text) => page.evaluate(t => window.__recorder.ondataavailable({ data: new Blob([t], { type: 'audio/mp4' }) }), text);
const storedPieces = async (page, n) => until(async () => (await kept(page)).sounds === n, `${n} stored pieces`);

for (const how of ['a reload', 'closing the page']) test(`${how} while recording: what was said until then comes into the draft`, async t => {
  const hub = await profile(t);
  hub.words = { 'one two ': 'said so far' };
  let page = await hub.open();
  await talk(page, 'Typed first');
  await piece(page, 'one ');
  await piece(page, 'two ');
  await storedPieces(page, 2);
  if (how === 'a reload') await page.reload(); else { await page.close(); page = await hub.open(); }
  await inDraft(page, 'Typed first said so far');
  await until(() => clean(page), 'an empty device');
  await later(300);
  assert.deepEqual(hub.uploads, ['one two ']);
  assert.deepEqual(hub.posts, []);
  assert.deepEqual(hub.errors, []);
});

test('the page ends after Send, before the recorder has stopped: the message goes with the sound that is stored', async t => {
  const hub = await profile(t);
  hub.words = { 'one ': 'said so far' };
  const page = await hub.open();
  await talk(page, 'Typed first');
  await piece(page, 'one ');
  await storedPieces(page, 1);
  await page.evaluate(() => { window.__holdStop = true; });
  await send(page);
  await page.reload();
  await delivered(hub, page, 'stoat: Typed first said so far');
});

test('a reload before the first second is recorded leaves nothing behind', async t => {
  const hub = await profile(t);
  const page = await hub.open();
  await talk(page, 'Typed first');
  await page.reload();
  await until(() => clean(page), 'an empty device');
  assert.equal(await row(page).count(), 0);
  await inDraft(page, 'Typed first');
});

test('another tab leaves a recording alone while it runs, and takes it over when its page closes', async t => {
  const hub = await profile(t);
  hub.words = { 'one ': 'said so far' };
  const one = await hub.open(), two = await hub.open();
  await talk(one);
  await piece(one, 'one ');
  await storedPieces(one, 1);
  await later(2500);
  assert.deepEqual(hub.uploads, []);
  await one.close();
  await inDraft(two, 'said so far');
});

test('a normal recording keeps no pieces, and is uploaded whole', async t => {
  const hub = await profile(t);
  hub.words = { 'one fake-m4a': 'please land it' };
  const page = await hub.open();
  await talk(page);
  await piece(page, 'one ');
  await storedPieces(page, 1);
  await send(page);
  await delivered(hub, page, 'stoat: please land it');
});

for (const [ms, kept] of [[1300, true], [0, false]]) test(`walkie: leaving ${kept ? 'after more than' : 'within'} a second of recording ${kept ? 'puts the words into the message box, unsent' : 'drops it'}`, async t => {
  const hub = await profile(t);
  const page = await hub.open();
  await box(page).fill('Typed first');
  await page.getByRole('button', { name: 'Walkie-talkie mode' }).tap();
  await page.locator('.walkie-talk').tap();
  await page.locator('.walkie-talk.listening').waitFor();
  await later(ms);
  await page.getByRole('button', { name: '✕ back to chat' }).tap();
  await page.locator('.walkie').waitFor({ state: 'detached' });
  if (kept) await inDraft(page, 'Typed first please land it');
  await until(() => clean(page), 'an empty device');
  await later(400);
  assert.equal(await box(page).inputValue(), kept ? 'Typed first please land it' : 'Typed first');
  assert.equal(hub.uploads.length, kept ? 1 : 0);
  assert.equal(await page.evaluate(() => window.__micStops), 1);
  assert.deepEqual(hub.posts, []);
});

test('walkie: the page ends while it records: the words come into the message box, nothing is sent', async t => {
  const hub = await profile(t);
  hub.words = { 'one ': 'said so far' };
  const page = await hub.open();
  await page.getByRole('button', { name: 'Walkie-talkie mode' }).tap();
  await page.locator('.walkie-talk').tap();
  await page.locator('.walkie-talk.listening').waitFor();
  await piece(page, 'one ');
  await storedPieces(page, 1);
  await page.reload();
  await inDraft(page, 'said so far');
  await until(() => clean(page), 'an empty device');
  assert.deepEqual(hub.posts, []);
});

// ---- Two tabs ----

test('two tabs: one upload, one message', async t => {
  const hub = await profile(t);
  hub.transcribe = () => later(1500);
  const one = await hub.open(), two = await hub.open();
  await talk(one, 'Typed first');
  await send(one);
  await state(two, 'transcribing, then sending').waitFor();
  await delivered(hub, one, 'stoat: Typed first please land it');
  assert.equal(hub.uploads.length, 1);
  assert.equal(await box(two).inputValue(), '');
});

test('two tabs: another tab goes on when the one that uploads closes', async t => {
  const hub = await profile(t);
  hub.transcribe = n => (n === 1 ? new Promise(() => {}) : undefined);
  const one = await hub.open(), two = await hub.open();
  await talk(one, 'Typed first');
  await send(one);
  await until(() => hub.uploads.length === 1, 'the upload');
  // Either tab may have taken it: the one that did closes.
  const [taker, other] = hub.uploader === one ? [one, two] : [two, one];
  await taker.close();
  await delivered(hub, other, 'stoat: Typed first please land it');
});

test('two tabs with the same agent: dictated words go where they were spoken', async t => {
  const hub = await profile(t);
  hub.transcribe = () => later(300);
  const one = await hub.open(), two = await hub.open();
  await talk(two, 'Here');
  await stop(two);
  await inDraft(two, 'Here please land it');
  await until(() => clean(two), 'an empty device');
  assert.equal(await box(one).inputValue(), '');
  assert.equal(hub.uploads.length, 1);
});

// ---- Storage ----

for (const [what, init] of [
  ['the sound cannot be stored', () => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; }],
  ['the database does not open', () => { indexedDB.open = () => { throw new DOMException('blocked', 'SecurityError'); }; }],
  ['no storage works at all', () => {
    indexedDB.open = () => { throw new DOMException('blocked', 'SecurityError'); };
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  }],
]) test(`${what}: it is kept in the tab, the page says so, and it is sent`, async t => {
  const hub = await profile(t, { init });
  hub.transcribe = n => (n === 1 ? DOWN : undefined);
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await page.getByText(/This device could not save/).waitFor();
  await until(() => hub.got.size === 1, 'the message', 12000);
  assert.deepEqual(hub.contents(), ['stoat: Typed first please land it']);
  await until(async () => await page.getByText(/This device could not save/).count() === 0, 'the note to go');
  assert.deepEqual(hub.errors, []);
});

// A storage that takes a request and never answers, for reading or for writing.
const hang = mode => {
  const real = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (stores, m = 'readonly') {
    if (m !== mode) return real.call(this, stores, m);
    window.__hung = (window.__hung || 0) + 1;
    return { objectStore: () => ({ put() {}, get() {}, delete() {}, openCursor: () => ({}) }) };
  };
};
test('a storage that never answers a save: the recording is sent from memory, and the next one too', async t => {
  const hub = await profile(t);
  const page = await hub.open();
  await page.evaluate(hang, 'readwrite');
  for (const typed of ['One', 'Two']) { await talk(page, typed); await send(page); }
  await page.getByText(/This device could not save a recording/).waitFor({ timeout: 12000 });
  await until(() => hub.got.size === 2, 'both messages', 25000);
  assert.deepEqual(hub.contents(), ['stoat: One please land it', 'stoat: Two please land it']);
  assert.ok(await page.evaluate(() => window.__hung) > 0);
});

test('a storage that never answers a read: it is tried again, and holds nothing back', async t => {
  const hub = await profile(t);
  const page = await hub.open();
  await page.evaluate(hang, 'readonly');
  await talk(page, 'One');
  await send(page);
  await state(page, "could not transcribe yet: this device's storage did not answer").waitFor({ timeout: 12000 });
  await page.reload(); // the storage answers again
  await talk(page, 'Two');
  await send(page);
  await until(() => hub.got.size === 2, 'both messages', 15000);
  assert.deepEqual(hub.contents().sort(), ['stoat: One please land it', 'stoat: Two please land it']);
});

test('a page that ends after the sound is stored, before the outbox knows: it is picked up', async t => {
  const hub = await profile(t);
  hub.transcribe = () => new Promise(() => {});
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await until(() => hub.uploads.length === 1, 'the upload');
  const item = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('agent-swarm:recording:'));
    return [key, JSON.stringify({ ...JSON.parse(localStorage[key]), state: 'queued', recording: { ready: false } })];
  });
  await page.close();
  hub.transcribe = () => {};
  await hub.context.addInitScript(([key, value]) => { if (!localStorage.__seeded) { localStorage.__seeded = '1'; localStorage[key] = value; } }, item);
  const next = await hub.open();
  await delivered(hub, next, 'stoat: Typed first please land it');
});

test('a sound that only the first tab holds is not called lost by the second', async t => {
  const hub = await profile(t, { init: () => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; } });
  hub.transcribe = n => (n === 1 ? DOWN : undefined);
  const one = await hub.open(), two = await hub.open();
  await talk(one, 'Typed first');
  await send(one);
  await state(two, 'could not transcribe yet').waitFor();
  await two.evaluate(() => dispatchEvent(new Event('online')));
  await until(() => hub.got.size === 1, 'the message', 12000);
  assert.deepEqual(hub.contents(), ['stoat: Typed first please land it']);
  assert.equal(await state(two, 'no longer on this device').count(), 0);
});

test('an entry whose sound is gone says so, sends nothing, and gives its text back', async t => {
  const hub = await profile(t);
  hub.transcribe = () => DOWN;
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await state(page, 'could not transcribe yet').waitFor();
  await page.evaluate(() => new Promise(resolve => {
    indexedDB.open('agent-swarm-recordings', 1).onsuccess = e => { const tx = e.target.result.transaction('sound', 'readwrite'); tx.objectStore('sound').clear(); tx.oncomplete = () => { e.target.result.close(); resolve(); }; };
  }));
  await state(page, 'the recording is no longer on this device').waitFor();
  await page.locator('.compose-status').filter({ hasText: 'The message is kept above.' }).waitFor();
  assert.deepEqual(hub.posts, []);
  assert.equal(await act(page, 'try again').count(), 0);
  await act(page, 'edit').tap();
  await inDraft(page, 'Typed first');
  await until(() => clean(page), 'an empty device');
});

test('after 7 days the sound goes and the typed text stays', async t => {
  const hub = await profile(t);
  hub.transcribe = () => ({ status: 400, json: { detail: { error: 'bad sound' } } });
  const page = await hub.open();
  await talk(page, 'Typed first');
  await send(page);
  await state(page, 'Kept on this device until').waitFor();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('agent-swarm:recording:'));
    const item = JSON.parse(localStorage[key]);
    localStorage[key] = JSON.stringify({ ...item, ts: item.ts - 7 * 86400 - 60 });
  });
  await state(page, 'deleted after 7 days').waitFor();
  await until(async () => (await kept(page)).sounds === 0, 'the sound to go');
  assert.equal(await page.locator('.msg.pending .md').innerText(), 'Typed first');
  assert.deepEqual(hub.posts, []);
});

test('finished words wait for their agent longer than 7 days; only the sound goes', async t => {
  const hub = await profile(t);
  const page = await hub.open();
  await talk(page, 'Typed first');
  await goTo(page, 'ferret');
  await until(async () => (await kept(page)).items.some(i => i.words), 'the words');
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('agent-swarm:recording:'));
    const item = JSON.parse(localStorage[key]);
    localStorage[key] = JSON.stringify({ ...item, ts: item.ts - 30 * 86400 });
  });
  await until(async () => (await kept(page)).sounds === 0, 'the sound to go');
  await later(1500);
  await goTo(page, 'stoat');
  await inDraft(page, 'Typed first please land it');
  await until(() => clean(page), 'an empty device');
});

for (const where of ['a draft', 'a new task']) test(`a page that ends just after the words went into ${where} does not put them in twice`, async t => {
  const hub = await profile(t);
  const page = await hub.open(where === 'a draft' ? '#/agent/stoat' : '#/');
  // The entry as it is in that moment: its words are placed, and it is not gone yet.
  await page.evaluate(() => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) { if (!key.startsWith('agent-swarm:recording:')) remove.call(this, key); };
  });
  const newTask = () => page.locator('.overview-top').getByRole('button', { name: '+ task' }).tap();
  if (where === 'a new task') await newTask();
  const form = where === 'a draft' ? composer(page) : page.locator('.task-composer');
  const field = where === 'a draft' ? box(page) : form.getByRole('textbox', { name: 'Task title' });
  await form.getByRole('button', { name: where === 'a draft' ? 'Dictate a message' : 'Dictate the title' }).tap();
  await form.getByRole('button', { name: 'Stop dictation' }).tap();
  await until(async () => (await field.inputValue()).startsWith('please land it') && (await kept(page)).items.some(i => i.placed), 'the words');
  await page.reload();
  if (where === 'a new task') await newTask();
  await until(async () => (await kept(page)).items.length === 0, 'the entry to go');
  await later(300);
  assert.equal(await field.inputValue(), 'please land it');
});

test('two tabs: an upload that hangs in one does not hold back the other', async t => {
  const hub = await profile(t);
  hub.words = { one: 'first', two: 'second' };
  hub.transcribe = (n, sound) => (sound === 'one' ? new Promise(() => {}) : undefined);
  const one = await hub.open(), two = await hub.open();
  await one.evaluate(() => { window.__sound = 'one'; });
  await two.evaluate(() => { window.__sound = 'two'; });
  await talk(one, 'A');
  await send(one);
  await until(() => hub.uploads.length === 1, 'the upload that hangs');
  const [free] = hub.uploader === one ? [two] : [one];
  await free.evaluate(() => { window.__sound = 'two'; });
  await talk(free, 'B');
  await send(free);
  await until(() => hub.got.size === 1, 'the second message', 12000);
  assert.deepEqual(hub.contents(), ['stoat: B second']);
});

// ---- Other text fields ----

test('a new task: a failed dictation is kept and named, and try again puts its words in', async t => {
  const hub = await profile(t);
  hub.transcribe = n => (n === 1 ? { status: 400, json: { detail: { error: 'bad sound' } } } : undefined);
  const page = await hub.open('#/');
  await page.locator('.overview-top').getByRole('button', { name: '+ task' }).tap();
  const form = page.locator('.task-composer');
  await form.getByRole('textbox', { name: 'Task title' }).fill('Typed first');
  await form.getByRole('button', { name: 'Dictate the title' }).tap();
  await form.getByRole('button', { name: 'Stop dictation' }).waitFor();
  await form.locator('.task-compose-actions button.act').tap();
  await form.getByRole('status').filter({ hasText: 'Task not created; draft kept.' }).waitFor();
  await row(page).filter({ hasText: 'bad sound' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.reload();
  await page.locator('.overview-top').getByRole('button', { name: '+ task' }).tap();
  await row(page).filter({ hasText: 'bad sound' }).waitFor();
  await row(page).getByRole('button', { name: 'try again' }).tap();
  await until(async () => await form.getByRole('textbox', { name: 'Task title' }).inputValue() === 'Typed first please land it', 'the words in the title');
  await until(() => clean(page), 'an empty device');
});

test('words for a form that was closed wait for it, and go to no other', async t => {
  const hub = await profile(t);
  let answer;
  hub.transcribe = () => new Promise(resolve => { answer = resolve; });
  const page = await hub.open('#/');
  await page.locator('.overview-top').getByRole('button', { name: '+ task' }).tap();
  const title = page.locator('.task-composer').getByRole('textbox', { name: 'Task title' });
  await page.locator('.task-composer').getByRole('button', { name: 'Dictate the title' }).tap();
  await page.locator('.task-composer').getByRole('button', { name: 'Stop dictation' }).tap();
  await until(() => answer, 'the upload');
  await goTo(page, 'stoat');
  await box(page).waitFor();
  answer();
  await later(400);
  assert.equal(await box(page).inputValue(), '');
  await page.evaluate(() => { location.hash = '#/'; });
  await page.locator('.overview-top').getByRole('button', { name: '+ task' }).tap();
  await until(async () => await title.inputValue() === 'please land it', 'the words in the title');
  await until(() => clean(page), 'an empty device');
});

// ---- Words that come while a form, or a message, is being sent (#1237) ----

const REFUSED = { status: 400, json: { detail: { error: 'bad sound' } } };
const tryAgain = page => row(page).getByRole('button', { name: 'try again' });
// The new-task form with typed text and a recording that failed; its request waits for release().
async function newTask(t, { on, answer = {} }) {
  const hub = await profile(t);
  const page = await hub.open(on);
  const created = [];
  let release;
  const go = new Promise(resolve => { release = resolve; });
  await page.route('**/tasks', async r => {
    if (r.request().method() !== 'POST') return r.fallback();
    created.push(r.request().postDataJSON());
    await go;
    await r.fulfill({ json: { ok: true, task: { id: 500, ...created[0], status: 'open', depends_on: [], attachments: [], created_at: 1, updated_at: 1 } }, ...answer }).catch(() => {});
  });
  const openForm = async () => {
    if (on === '#/') await page.locator('.overview-top').getByRole('button', { name: '+ task' }).tap();
    else { await box(page).waitFor(); await page.keyboard.press('Alt+t'); }
    await page.locator('.task-composer').waitFor();
  };
  await openForm();
  const form = page.locator('.task-composer'), title = form.getByRole('textbox', { name: 'Task title' });
  hub.transcribe = () => REFUSED;
  await form.getByRole('button', { name: 'Dictate the title' }).tap();
  await form.getByRole('button', { name: 'Stop dictation' }).tap();
  await tryAgain(page).waitFor();
  await title.fill('Typed'); await later(900); // the pause after a failed recording
  await form.locator('.task-compose-actions button.act').tap();
  await until(() => created.length === 1, 'the create');
  return { hub, page, form, title, created, release, openForm };
}
for (const [where, on] of [['the overview', '#/'], ['an agent page', '#/agent/stoat']]) for (const wait of [0, 15, 40, 300]) test(`new task from ${where}: words that come ${wait} ms before the hub's answer are in the next form`, async t => {
  const { hub, page, form, title, created, release, openForm } = await newTask(t, { on });
  hub.transcribe = () => { setTimeout(release, wait); };
  await tryAgain(page).tap();
  await form.waitFor({ state: 'detached' });
  await later(300);
  await page.locator('dialog.task-details').getByRole('button', { name: 'close' }).tap(); // the task that was created
  await openForm();
  await until(async () => await title.inputValue() === 'please land it', 'the words in the next form');
  await until(() => clean(page), 'an empty device');
  await later(200);
  assert.equal(await title.inputValue(), 'please land it');
  assert.deepEqual(created.map(c => c.title), ['Typed']);
  assert.deepEqual(hub.errors, []);
});

test('new task: refused while words are on their way, the form keeps its text and gets them', async t => {
  const { hub, page, title, release } = await newTask(t, { on: '#/', answer: { status: 400, json: { detail: { error: 'no' } } } });
  hub.transcribe = () => { setTimeout(release, 100); };
  await tryAgain(page).tap();
  await until(async () => await title.inputValue() === 'Typed please land it', 'typed text and words');
  await until(() => clean(page), 'an empty device');
  assert.deepEqual(hub.errors, []);
});

test('new task: a reload while it is sent and words wait: they are in the form once', async t => {
  const { hub, page, title, release, openForm } = await newTask(t, { on: '#/' });
  hub.transcribe = () => {};
  await tryAgain(page).tap();
  await row(page).filter({ hasText: 'waits until this is sent' }).waitFor();
  assert.equal(await title.inputValue(), 'Typed');
  await page.reload();
  release();
  await openForm();
  await until(async () => await title.inputValue() === 'Typed please land it', 'draft and words');
  await until(() => clean(page), 'an empty device');
  await later(200);
  assert.equal(await title.inputValue(), 'Typed please land it');
});

for (const wait of [0, 40, 300]) test(`chat: words of an older recording that come ${wait} ms before the hub has the message are in the next draft`, async t => {
  const hub = await profile(t);
  const page = await hub.open();
  let release;
  const go = new Promise(resolve => { release = resolve; });
  hub.transcribe = () => REFUSED;
  await talk(page); await stop(page);
  await tryAgain(page).waitFor();
  await box(page).fill('Typed'); await later(900);
  hub.send = async () => { await go; };
  hub.transcribe = () => { setTimeout(release, wait); };
  await send(page);
  await until(() => hub.posts.length === 1, 'the message on its way');
  await tryAgain(page).tap();
  await inDraft(page, 'please land it');
  await until(() => clean(page), 'an empty device');
  await later(200);
  assert.equal(await box(page).inputValue(), 'please land it');
  assert.deepEqual(hub.contents(), ['stoat: Typed']);
});

test('walkie: a recording that failed in the message box comes there while walkie sends its own', async t => {
  const hub = await profile(t);
  const page = await hub.open();
  hub.transcribe = () => REFUSED;
  await talk(page); await stop(page);
  await tryAgain(page).waitFor();
  let release;
  const go = new Promise(resolve => { release = resolve; });
  hub.send = async () => { await go; };
  hub.transcribe = () => {};
  await page.getByRole('button', { name: 'Walkie-talkie mode' }).tap();
  await page.locator('.walkie-talk').tap();
  await page.locator('.walkie-talk.listening').waitFor();
  await page.locator('.walkie-talk').tap();
  await until(() => hub.posts.length === 1, 'the spoken message on its way');
  await page.getByRole('button', { name: '✕ back to chat' }).tap();
  await tryAgain(page).tap();
  await later(100); release();
  await inDraft(page, 'please land it');
  await until(() => clean(page), 'an empty device');
  assert.equal(hub.got.size, 1);
});
