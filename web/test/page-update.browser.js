// An open page says when it is out of date, and its reload button comes back
// to the same place. It never reloads by itself. The hub's side is in tests/test_state_poll.py.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock, now } from './fixtures/mobile-state.js';
import { stubs } from './fixtures/voice-stubs.js';
import { answer, fit, settled } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

const HTML = readFileSync(new URL('../../agent_swarm/portal.html', import.meta.url), 'utf8');
const page_ = digest => ({ contentType: 'text/html', body: HTML.replace('name="buzz-page" content=""', `name="buzz-page" content="${digest}"`) });

// `hub.live` is what the state names, `hub.sent` what the hub sends as the page.
async function open({ width = 1280, height = 800, hash = '#/', change = () => {}, before = async () => {} } = {}) {
  const phone = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });
  const state = fixture();
  change(state);
  await mock(page, state);
  await before(page);
  const hub = { live: 'old', sent: 'old', since: null, ahead: 0, loads: 0, polls: 0 };
  await page.route('**/api/state', r => { hub.polls++; return r.fulfill({ json: { ...state, now: Date.now() / 1000 + hub.ahead, page: hub.live, restart_since: hub.since } }); });
  await page.route('**/portal.html', r => { hub.loads++; return r.fulfill(page_(hub.sent)); });
  await page.clock.install();
  await page.goto(base + hash);
  const line = page.locator('.update-bar .update-note');
  const poll = async () => { const n = hub.polls; await page.clock.runFor(2100); while (hub.polls === n) await page.waitForTimeout(20); await page.waitForTimeout(100); };
  await page.locator('.stage > *').first().waitFor();
  await poll();
  return { page, errors, state, hub, line, poll,
    land: async () => { hub.live = hub.sent = 'new'; await poll(); },
    wait: async seconds => { await page.clock.fastForward(seconds * 1000); await page.clock.runFor(100); await page.waitForTimeout(400); },
    reloaded: async n => { for (let i = 0; hub.loads < n; i++) { assert.ok(i < 150, 'no reload'); await page.waitForTimeout(20); } await page.locator('header .live').waitFor(); await page.clock.runFor(100); await page.locator('.stage > *:not(.empty)').first().waitFor(); } };
}

const long = state => {
  state.history = Array.from({ length: 420 }, (_, i) => ({ id: i + 1, sender: i % 2 ? 'stoat' : 'owner', recipient: i % 2 ? 'owner' : 'stoat',
    content: `Message ${i + 1}`, ts: now - 5000 + i, status: 'delivered', attachments: [] }));
  state.messages = state.history.slice(-20);
};

test('a hub restart with the same files, or files that are just being changed, say nothing', async () => {
  const { page, errors, state, hub, line, poll, wait } = await open();
  try {
    state.boot = 'other';
    await poll(); await wait(300);
    hub.live = null;
    await poll(); await wait(300);
    assert.equal(await line.count(), 0);
    assert.equal(hub.loads, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`at ${width}px the page says it is out of date, stays, and its button comes back to the same place`, async () => {
    const { page, errors, state, hub, line, wait, land, reloaded, poll } = await open({ width, height, hash: '#/agent/stoat', change: long });
    const box = page.locator('.thread .msgs').first();
    try {
      // Older messages loaded, scrolled up to one of them; another agent has a new reply.
      await page.getByText('Message 420', { exact: true }).waitFor();
      for (let id = 301; id > 0; id -= 60) {
        await box.evaluate(el => { el.dispatchEvent(new WheelEvent('wheel', { bubbles: true })); el.scrollTop = 0; });
        await page.locator(`[data-message-id="${id}"]`).waitFor({ state: 'attached' });
      }
      await page.getByText('Message 100', { exact: true }).evaluate(el => el.scrollIntoView({ block: 'center' }));
      if (width > 500) await page.keyboard.press('Control+Shift+L');
      state.messages.push({ id: 900, sender: 'ferret', recipient: 'owner', content: 'new', ts: now, status: 'delivered', attachments: [] });
      await poll();
      const unread = () => page.evaluate(() => [...document.querySelectorAll('.team-mate-unread, .unread-mark, [title="new reply"]')].length);
      const seen = () => page.evaluate(() => {
        const box = document.querySelector('.thread .msgs'), r = box.getBoundingClientRect();
        const rows = [...box.querySelectorAll('.msg')].filter(m => m.getBoundingClientRect().bottom > r.top);
        return { hash: location.hash, first: rows[0]?.innerText.match(/Message \d+/)?.[0], top: Math.round(rows[0]?.getBoundingClientRect().top),
          focused: !!document.querySelector('.thread.focused') };
      });
      await page.waitForTimeout(300);
      const marks = await unread();
      await land();
      assert.equal(await line.count(), 1);
      const was = await seen();
      await wait(3600);
      assert.equal(hub.loads, 1, 'it never reloads by itself');
      await page.locator(width > 500 ? '.thread.focused .update-note button' : '.update-bar .update-note button').evaluate(el => el.click());
      await reloaded(2);
      await page.getByText('Message 100', { exact: true }).waitFor();
      await page.waitForTimeout(300);
      const is = await seen();
      assert.ok(Math.abs(is.top - was.top) <= 8, JSON.stringify([was, is]));
      assert.deepEqual({ ...is, top: 0 }, { ...was, top: 0 });
      assert.equal(await unread(), marks);
      assert.ok(marks > 0 || width < 500, 'the roster shows an unread mark');
      assert.equal(await page.locator('.update-note').count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  test(`at ${width}px a draft stays over the reload`, async () => {
    const { page, errors, hub, line, wait, land, reloaded } = await open({ width, height, hash: '#/agent/stoat' });
    const box = page.getByRole('textbox', { name: 'Message stoat as owner' });
    try {
      await box.fill('Half a thought');
      await land();
      assert.match(await line.innerText(), /^Buzz was updated\s+reload$/i);
      if (width < 500) await fit(page);
      await line.getByRole('button').click();
      await reloaded(2);
      assert.equal(await box.inputValue(), 'Half a thought');
      assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
      assert.equal(await line.count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('a server that keeps sending the old page: the line stays, and nothing loops', async () => {
  const { page, errors, hub, line, wait, poll, reloaded } = await open();
  try {
    hub.live = 'new'; // and `sent` stays old
    await poll();
    await line.getByRole('button').click();
    await reloaded(2); await poll(); await wait(900);
    assert.equal(hub.loads, 2);
    assert.equal(await line.count(), 1);
    // The hub goes back to the old version: the page is up to date again.
    hub.live = 'old';
    await poll();
    assert.equal(await line.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`at ${width}px an update that waits for a hub restart is told, but only when it is late`, async () => {
    const { page, errors, hub, line, wait, poll } = await open({ width, height });
    try {
      hub.ahead = 5000; // the hub's clock is not this machine's
      hub.since = Date.now() / 1000 + 5000;
      hub.live = null; // the page's files are part of the update
      await poll(); await wait(30);
      assert.equal(await line.count(), 0, 'a normal landing');
      hub.since -= 290;
      await poll();
      assert.match(await line.innerText(), /^An update waits for a hub restart\s+5m$/);
      assert.equal(await line.getByRole('button').count(), 0, 'a reload would not help');
      if (width < 500) await fit(page);
      // Restarted: now this page is what is old.
      Object.assign(hub, { since: null, live: 'new', sent: 'new' });
      await poll();
      assert.match(await line.innerText(), /^Buzz was updated\s+reload$/i);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  test(`at ${width}px the line is in reach in every view, in focus mode and in the full terminal`, async () => {
    const { page, errors, hub, line, land } = await open({ width, height });
    // On top at its own middle: nothing covers the button.
    const reach = async (note, where) => {
      const button = note.getByRole('button');
      await button.waitFor(); await page.clock.runFor(500);
      assert.ok(await button.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), where);
    };
    try {
      await land();
      for (const hash of ['#/chats', '#/tasks', '#/board', '#/agent/ferret', '#/agent/stoat']) {
        await page.evaluate(h => { location.hash = h; }, hash);
        await page.clock.runFor(300);
        await page.evaluate(() => scrollTo(0, 400)); // the header scrolls away, the line does not
        await reach(line, hash);
        assert.ok(await line.evaluate(el => el.getBoundingClientRect().top >= 0), hash);
      }
      await page.locator('.thread-focus-toggle').first().click();
      await reach(page.locator('.thread.focused .update-note'), 'focus mode');
      await page.keyboard.press('Escape');
      await page.locator('.thread.focused').waitFor({ state: 'detached' });
      await page.keyboard.press('Control+Shift+T');
      await page.getByRole('button', { name: 'Fill the window with the terminal' }).click();
      await reach(page.locator('.scope.full .update-note'), 'full terminal');
      assert.equal(hub.loads, 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the message box does not move when the line comes', async () => {
  const { page, errors, line, land } = await open({ hash: '#/agent/stoat', change: long });
  try {
    await page.getByText('Message 420', { exact: true }).waitFor();
    const box = () => page.locator('.thread .composer').evaluate(el => Math.round(el.getBoundingClientRect().top));
    await settled(page.locator('.thread'));
    const was = await box();
    await land();
    assert.equal(await line.count(), 1);
    assert.equal(await box(), was);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// Press reload, answer "cancel", and see that the page is still there.
async function asked({ page, hub, line }, what) {
  await line.getByRole('button').click();
  assert.match(await answer(page, 'cancel'), /not saved or sent yet/, what);
  assert.equal(hub.loads, 1, what);
}

test('text that is not saved is asked about before the reload', async () => {
  const opened = await open(), { page, errors, line, land, reloaded } = opened;
  await page.route(/\/teams\/1\/board(\?|$)/, r => r.fulfill({ json: { team: { id: 1, name: 'agent-swarm' }, posts: [], unread: 0 } }));
  try {
    await land();
    const team = page.getByPlaceholder('team name').first();
    await team.fill('Night sh');
    await asked(opened, 'team name');
    assert.equal(await team.inputValue(), 'Night sh');
    await team.fill('');
    await page.evaluate(() => { location.hash = '#/board?team=1&view=forum'; });
    const body = page.locator('.board-composer textarea');
    await body.fill('Not posted yet');
    await asked(opened, 'board post');
    assert.equal(await body.inputValue(), 'Not posted yet');
    await line.getByRole('button').click();
    // Not answer(): the dialog goes away with its page.
    await page.locator('dialog.page-dialog[open]').getByRole('button', { name: 'reload' }).click();
    await reloaded(2);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a dictation, a walkie-talkie recording and an upload are asked about; a search is not', async () => {
  const opened = await open({ hash: '#/agent/stoat', before: async page => {
    await page.addInitScript(stubs);
    await page.route('**/voice', r => r.fulfill({ json: { voices: ['eve'], default_voice: 'eve', max_text: 5000, stt: true, tts: true } }));
    await page.route('**/voice/transcribe', r => r.fulfill({ json: { text: 'land it' } }));
  } });
  const { page, errors, line, land, reloaded } = opened;
  let done; const stored = new Promise(resolve => { done = resolve; });
  await page.route('**/attachments', async r => { await stored; return r.fulfill({ json: { ok: true, name: `${'c'.repeat(64)}.file.note.txt` } }); });
  try {
    await land();
    await page.getByRole('button', { name: 'Dictate a message' }).click();
    const stop = page.getByRole('button', { name: 'Stop dictation' });
    await stop.waitFor();
    await asked(opened, 'dictation');
    await page.evaluate(() => { window.__holdStop = true; });
    await stop.click();
    await page.locator('.mic.transcribing').waitFor();
    await asked(opened, 'recording that is not stored yet');
    await page.evaluate(() => { window.__holdStop = false; window.__releaseStop(); });
    const box = page.getByRole('textbox', { name: 'Message stoat as owner' });
    for (let i = 0; !await box.inputValue(); i++) { assert.ok(i < 150, 'no words'); await page.waitForTimeout(20); }
    await page.locator('.composer input[type=file]').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await page.getByText('Uploading 1…').waitFor();
    await asked(opened, 'upload');
    done();
    await page.getByText('Uploading 1…').waitFor({ state: 'detached' });
    await page.locator('.walkie-toggle').first().click();
    await page.locator('.walkie-talk').click();
    await page.locator('.walkie-talk.listening').waitFor();
    await asked(opened, 'walkie-talkie');
    await page.locator('.walkie-toggle').first().click();
    await page.locator('.walkie-talk').waitFor({ state: 'detached' });
    await page.evaluate(() => { location.hash = '#/chats'; });
    await page.locator('.chats-search').first().fill('mobile');
    await line.getByRole('button').click();
    await reloaded(2);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a history request rejected after a hub update leaves the chat and draft usable', async () => {
  const { page, hub, line, land, errors } = await open({
    hash: '#/agent/stoat',
    change(state) {
      state.history = [{ id: 41, sender: 'stoat', recipient: 'owner', ts: state.now,
        content: 'Already loaded', status: 'delivered', attachments: [] }];
      state.messages = [];
    },
  });
  try {
    const row = page.getByText('Already loaded', { exact: true });
    const box = page.getByRole('textbox', { name: 'Message stoat as owner' });
    await row.waitFor();
    await box.fill('Send after the update');
    // The old page has no scope. Reproduce the new hub's 422 here.
    await page.route('**/api/agents/stoat/messages?*', r => r.fulfill({ status: 422, json: { detail: 'scope required' } }));
    const sent = [];
    await page.route('**/owner/send', r => {
      sent.push(r.request().postDataJSON().content);
      return r.fulfill({ json: { ok: true, status: 'delivered', message_id: 42 } });
    });
    await land();
    await page.getByText('Could not load conversation history. Retrying…', { exact: true }).waitFor();
    assert.match(await line.innerText(), /reload/i);
    assert.equal(await box.inputValue(), 'Send after the update');
    await row.waitFor();
    await page.locator('.thread .composer button[type=submit]').click();
    await page.clock.runFor(500);
    await page.waitForFunction(() => !document.querySelector('.thread textarea').value);
    assert.deepEqual(sent, ['Send after the update']);
    assert.equal(hub.loads, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
