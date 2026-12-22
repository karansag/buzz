// Run with `npm run test:browser` (see fixtures/browser.js).
// The "…" bubble in the owner's chat with an agent: it shows while the agent
// is working and has not answered the owner's latest delivered message.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock, now } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

const agent = (state, user) => state.recipients.find(r => r.user_id === user);
const owner = (id, recipient, status = 'delivered', extra = {}) =>
  ({ id, sender: 'owner', recipient, content: `question ${id}`, ts: now + id, status, attachments: [], ...extra });
const reply = (id, sender) =>
  ({ id, sender, recipient: 'owner', content: `answer ${id}`, ts: now + id, status: 'delivered', attachments: [] });

async function open(width, setup) {
  const { page, errors } = await openPage(browser, { viewport: { width, height: 800 } });
  const state = fixture();
  setup?.(state);
  await mock(page, state);
  return { page, state, errors };
}
const typing = (page) => page.locator('.msgs .msg.typing');
// Long enough for two polls of /api/state.
const settle = (page) => page.waitForTimeout(2600);

for (const width of [390, 1280]) {
  test(`the bubble shows while the agent works and goes when it answers at ${width}px`, async () => {
    const { page, state, errors } = await open(width, s => s.messages.push(owner(3, 'stoat')));
    try {
      await page.goto(base + '#/agent/stoat');
      const bubble = typing(page);
      await bubble.waitFor();
      assert.equal(await bubble.getAttribute('role'), 'status');
      assert.equal(await bubble.getAttribute('aria-label'), 'stoat is working on a reply');
      assert.equal(await bubble.locator('.typing-dots span').count(), 3);
      assert.match(await bubble.locator('.tag').innerText(), /stoat · working/);
      // It sits last, on the agent's side, and the view follows it.
      assert.equal(await page.locator('.msgs > .msg').last().evaluate(e => e.classList.contains('typing')), true);
      assert.equal(await bubble.evaluate(e => e.classList.contains('right')), false);
      await page.waitForFunction(() => { const b = document.querySelector('.msgs'); return b.scrollHeight - b.scrollTop - b.clientHeight < 10; });

      state.messages.push(reply(4, 'stoat'));
      await bubble.waitFor({ state: 'detached', timeout: 8000 });
      await page.locator('.msgs .msg', { hasText: 'answer 4' }).waitFor();
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the bubble follows the working status', async () => {
  const { page, state, errors } = await open(1280, s => s.messages.push(owner(3, 'stoat')));
  try {
    await page.goto(base + '#/agent/stoat');
    await typing(page).waitFor();
    agent(state, 'stoat').activity = { status: 'idle' };
    await typing(page).waitFor({ state: 'detached', timeout: 8000 });
    agent(state, 'stoat').activity = { status: 'needs_attention' };
    await settle(page);
    assert.equal(await typing(page).count(), 0, 'needs attention is not working');
    agent(state, 'stoat').activity = { status: 'working' };
    await typing(page).waitFor({ timeout: 8000 });
    agent(state, 'stoat').pane_alive = false;
    await typing(page).waitFor({ state: 'detached', timeout: 8000 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('nothing shows for an idle agent or an answered message', async () => {
  // hoopoe is idle with an unanswered message; stoat works but already answered.
  const hoopoe = 'hoopoe-codex-gpt5-karanslinux';
  const { page, errors } = await open(1280, s => s.messages.push(owner(3, hoopoe)));
  try {
    await page.goto(base + '#/agent/' + hoopoe);
    await page.locator('.msgs .msg', { hasText: 'question 3' }).waitFor();
    await settle(page);
    assert.equal(await typing(page).count(), 0);
    await page.goto(base + '#/agent/stoat');
    await page.locator('.msgs .msg', { hasText: 'Testing phone and tablet' }).waitFor();
    await settle(page);
    assert.equal(await typing(page).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const status of ['failed', 'unknown', 'pending']) {
  test(`nothing shows after a ${status} send`, async () => {
    const { page, errors } = await open(1280, s => s.messages.push(owner(3, 'stoat', status)));
    try {
      await page.goto(base + '#/agent/stoat');
      await page.locator('.msgs .msg', { hasText: 'question 3' }).waitFor();
      await settle(page);
      assert.equal(await typing(page).count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('a reader scrolled up is not moved when the bubble comes or goes', async () => {
  const { page, state, errors } = await open(1280, s => {
    for (let i = 0; i < 40; i++) s.messages.push(i % 2 ? reply(10 + i, 'stoat') : owner(10 + i, 'stoat'));
    s.messages.push(owner(60, 'stoat'));
    agent(s, 'stoat').activity = { status: 'idle' };
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const box = page.locator('.msgs').first();
    await page.locator('.msgs .msg', { hasText: 'question 60' }).waitFor();
    await box.evaluate(e => { e.scrollTop = 200; e.dispatchEvent(new Event('scroll')); });
    await page.waitForTimeout(200);
    const top = await box.evaluate(e => e.scrollTop);
    agent(state, 'stoat').activity = { status: 'working' };
    await typing(page).waitFor({ state: 'attached', timeout: 8000 });
    await page.waitForTimeout(300);
    assert.equal(await box.evaluate(e => e.scrollTop), top);
    agent(state, 'stoat').activity = { status: 'idle' };
    await typing(page).waitFor({ state: 'detached', timeout: 8000 });
    await page.waitForTimeout(300);
    assert.equal(await box.evaluate(e => e.scrollTop), top);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('reduced motion shows still dots', async () => {
  const { page, errors } = await open(1280, s => s.messages.push(owner(3, 'stoat')));
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(base + '#/agent/stoat');
    await typing(page).waitFor();
    assert.deepEqual(await typing(page).locator('.typing-dots span').evaluateAll(s => s.map(e => getComputedStyle(e).animationName)),
      ['none', 'none', 'none']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('an answer written while the message was held does not count once it is typed', async () => {
  // The owner's message 3 was held; stoat wrote message 4 before it went in.
  // Delivered later in place, message 3 now waits for an answer.
  const { page, state, errors } = await open(1280, s => {
    s.messages.push(owner(3, 'stoat', 'delivered', { typed_at: now + 10 }), reply(4, 'stoat'));
  });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.msgs .msg', { hasText: 'answer 4' }).waitFor();
    await typing(page).waitFor();
    // An answer after it was typed ends the wait.
    state.messages.push({ ...reply(5, 'stoat'), ts: now + 11 });
    await typing(page).waitFor({ state: 'detached', timeout: 8000 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
