// "send now" on the owner's last message: a busy agent takes its queued
// messages at once (#1172). Run with `npm run test:browser`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock, now } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

const owner = (id, extra = {}) => ({ id, sender: 'owner', recipient: 'stoat', content: `question ${id}`, ts: now + id, status: 'delivered', attachments: [], ...extra });
const reply = id => ({ id, sender: 'stoat', recipient: 'owner', content: `answer ${id}`, ts: now + id, status: 'delivered', attachments: [] });
const stoat = s => s.recipients.find(r => r.user_id === 'stoat');
const STOAT = '#/agent/stoat';

async function open({ width = 1280, theme = 'honey', answers = [], setup, wait = 150 } = {}) {
  const touch = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height: 800 }, hasTouch: touch, isMobile: touch });
  await page.addInitScript(t => localStorage.setItem('agent-swarm:theme', t), theme);
  const state = fixture();
  stoat(state).activity.queued = true;
  state.messages.push(owner(3), owner(4));
  setup?.(state);
  await mock(page, state);
  const sent = [];
  await page.route('**/agents/stoat/terminal', async r => {
    sent.push(r.request().postDataJSON());
    await new Promise(done => setTimeout(done, wait));
    await r.fulfill(answers.shift() ?? { json: { ok: true } });
  });
  await page.goto(base + STOAT);
  await page.locator('.msgs .msg').last().waitFor();
  return { page, state, errors, sent };
}
const button = page => page.getByRole('button', { name: /^Send message \d+ now$/ });
const polls = page => page.waitForTimeout(2600); // two polls of /api/state

for (const [width, theme] of [[1280, 'honey'], [390, 'solarized-light']]) {
  test(`one press sends, says so, and the button does not come back: ${width}px, ${theme}`, async () => {
    const { page, state, errors, sent } = await open({ width, theme });
    try {
      await button(page).waitFor();
      assert.equal(await button(page).count(), 1);
      assert.equal(await button(page).getAttribute('aria-label'), 'Send message 4 now');
      const box = await button(page).boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width);
      if (width < 500) assert.ok(box.height >= 43.5, `touch height ${box.height}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await button(page).dblclick();
      const tag = page.locator('[data-message-id="4"]');
      await tag.getByText('sent', { exact: true }).waitFor();
      assert.deepEqual(sent, [{ send_queued: true }]);
      await tag.getByText('sent', { exact: true }).waitFor({ state: 'detached' });
      // The key can end the turn: idle for a moment, then at work again.
      const agent = stoat(state), working = agent.activity;
      agent.activity = { status: 'idle' };
      await page.locator('.msg.typing').waitFor({ state: 'detached' });
      agent.activity = working;
      await page.locator('.msg.typing').waitFor();
      assert.equal(await button(page).count(), 0);
      // The next message has a button of its own.
      state.messages.push(owner(5));
      await page.getByRole('button', { name: 'Send message 5 now' }).waitFor();
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('a button that goes and comes back before the answer cannot be pressed again', async () => {
  const ends = [['sent', { json: { ok: true } }, 0], ['refused', { status: 409, json: { detail: { error: 'busy' } } }, 1]];
  await Promise.all(ends.map(async ([end, answer, back]) => {
    const { page, state, sent } = await open({ answers: [answer], wait: 7000 });
    try {
      const agent = stoat(state), working = agent.activity;
      const answered = page.waitForResponse('**/agents/stoat/terminal', { timeout: 15000 });
      await button(page).click();
      agent.activity = { status: 'idle' };
      await page.locator('.msg.typing').waitFor({ state: 'detached' });
      agent.activity = working;
      await page.locator('.msg.typing').waitFor();
      assert.equal(await button(page).count(), 0, `${end}: no second press before the answer`);
      await answered;
      if (back) await page.getByText('not pressed: busy').waitFor();
      await polls(page);
      assert.equal(await button(page).count(), back, end);
      assert.equal(sent.length, 1);
    } finally { await page.close(); }
  }));
});
for (const width of [1280, 390]) test(`a refusal or an unclear end says so under the line, and the owner can try again: ${width}px`, async () => {
  const { page, errors, sent } = await open({ width, answers: [
    { status: 409, json: { detail: { error: 'its input box holds a draft; send or clear that first' } } },
    { status: 502, json: { detail: { error: 'could not type into the pane', status: 'unknown', detail: 'x' } } },
  ] });
  try {
    const line = page.locator('[data-message-id="4"] .tag'), reply = line.locator('.msg-reply').first();
    await button(page).waitFor();
    const fonts = await line.evaluate(e => [e, ...e.querySelectorAll('button')].map(b => getComputedStyle(b).fontFamily));
    assert.equal(new Set(fonts).size, 1, 'one font');
    // Where they are within the message's line, read in one step: a new message slides in.
    const places = () => line.evaluate(e => { const t = e.getBoundingClientRect();
      return [...e.querySelectorAll('.send-now, .msg-reply')].map(b => b.getBoundingClientRect()).filter(b => b.width).map(b => [t.right - b.x, b.y - t.y, b.width]); });
    const before = await places();
    await button(page).click();
    await page.getByText('not pressed: its input box holds a draft; send or clear that first').waitFor();
    const after = await places();
    assert.ok(after.flat().every((v, i) => Math.abs(v - before.flat()[i]) <= 1), JSON.stringify({ before, after }));
    const note = await line.locator('.send-note').boundingBox(), at = await reply.boundingBox();
    assert.ok(note.y >= at.y + at.height - 1 && note.x >= 0 && note.x + note.width <= width);
    await button(page).click();
    await page.getByText('not confirmed: check the terminal before you try again').waitFor();
    await button(page).click();
    await page.locator('[data-message-id="4"]').getByText('sent', { exact: true }).waitFor();
    assert.equal(sent.length, 3);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('no button where nothing can be queued', async () => {
  const cases = {
    'nothing queued on its screen': s => { stoat(s).activity.queued = false; },
    'not known': s => { delete stoat(s).activity.queued; },
    'an idle agent': s => { stoat(s).activity = { status: 'idle', queued: true }; },
    'an agent that asks something': s => { stoat(s).activity = { status: 'needs_attention', queued: true }; },
    'an answered message': s => { s.messages.push(reply(5)); },
    'a held message': s => { s.messages.push(owner(5, { status: 'held' })); },
    'a failed message': s => { s.messages.push(owner(5, { status: 'failed' })); },
    'a cancelled message': s => { s.messages.push(owner(5, { status: 'cancelled' })); },
  };
  await Promise.all(Object.entries(cases).map(async ([name, setup]) => {
    const { page } = await open({ setup });
    try {
      await polls(page);
      assert.equal(await button(page).count(), 0, name);
    } finally { await page.close(); }
  }));
});
test('the button comes and goes with the queued message on the screen', async () => {
  const { page, state, errors } = await open({ setup: s => { stoat(s).activity.queued = false; } });
  try {
    await page.locator('.msg.typing').waitFor();
    assert.equal(await button(page).count(), 0);
    stoat(state).activity = { status: 'working', queued: true };
    await button(page).waitFor();
    stoat(state).activity = { status: 'working', queued: false };
    await button(page).waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('nothing queued any more at the press: the button goes, a line says so, and both follow the next look', async () => {
  const { page, state, sent } = await open({ answers: [{ json: { ok: true, queued: false } }] });
  try {
    await button(page).click();
    const line = page.locator('[data-message-id="4"] .send-note');
    await line.getByText('nothing is queued any more', { exact: true }).waitFor();
    assert.equal(await button(page).count(), 0);
    stoat(state).activity = { status: 'working', queued: false };
    await polls(page);
    assert.equal(await line.count(), 1, 'the line stays when the next look agrees');
    stoat(state).activity = { status: 'working', queued: true }; // taken back with Up, then sent again
    await button(page).waitFor();
    assert.equal(await line.count(), 0);
    await button(page).click();
    await page.locator('[data-message-id="4"]').getByText('sent', { exact: true }).waitFor();
    assert.equal(sent.length, 2);
  } finally { await page.close(); }
});
test('a refusal goes with the button and does not come back with it', async () => {
  const { page, state } = await open({ answers: [{ status: 409, json: { detail: { error: 'its input box holds a draft' } } }] });
  try {
    await button(page).click();
    const line = page.locator('.send-note');
    await line.getByText('not pressed: its input box holds a draft').waitFor();
    stoat(state).activity = { status: 'working', queued: false };
    await button(page).waitFor({ state: 'detached' });
    assert.equal(await line.count(), 0);
    stoat(state).activity = { status: 'working', queued: true };
    await button(page).waitFor();
    assert.equal(await line.count(), 0);
  } finally { await page.close(); }
});
test('the button goes when the answer arrives', async () => {
  const { page, state } = await open();
  try {
    await button(page).waitFor();
    state.messages.push(reply(5));
    await button(page).waitFor({ state: 'detached', timeout: 8000 });
  } finally { await page.close(); }
});
