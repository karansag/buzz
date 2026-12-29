// One conversation: focus mode, the composer, sending and retrying, replies.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names, file, image } from './fixtures/mobile-state.js';
import { openMocked, answer, fit } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const setup = (width, height, touch = true) => openMocked(browser, width, height, touch);

test('a send whose answer is lost is retried under the same id, not duplicated', async () => {
  const { page, errors } = await setup(390, 844);
  const ids = [];
  await page.route('**/owner/send', async route => {
    ids.push(route.request().postDataJSON().client_id);
    // The first answer is lost on the way back; the retry gets the server's word.
    if (ids.length === 1) return route.abort('connectionreset');
    await route.fulfill({ json: { ok: true, status: 'delivered', message_id: 1 } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const box = page.locator('form.composer textarea').first();
    await box.fill('airplane wifi');
    await box.press('Enter');
    await page.waitForFunction(() => document.querySelector('form.composer [role=status]')?.textContent === 'delivered', null, { timeout: 8000 });
    assert.equal(ids.length, 2);
    assert.ok(ids[0] && ids[0] === ids[1]);
    assert.equal(await box.inputValue(), '');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('the desktop composer has no context tag field and sends without one', async () => {
  const { page, errors } = await setup(1280, 900, false);
  const sent = [];
  await page.route('**/owner/send', async route => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, status: 'delivered', message_id: 1 } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const composer = page.locator('.thread .composer').first();
    await composer.locator('textarea').waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Optional context tag' }).count(), 0);
    assert.equal(await page.locator('.composer .context').count(), 0);
    await composer.locator('textarea').fill('ship it');
    await composer.getByRole('button', { name: 'send', exact: true }).click();
    await composer.getByRole('status').filter({ hasText: 'delivered' }).waitFor();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].content, 'ship it');
    assert.equal('context' in sent[0], false);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
// Focus mode sets its own type size and padding, so the conversation reflows
// taller or shorter. Anchoring on the scroll position from the top puts the
// reader somewhere else; it has to anchor on the distance from the bottom.
for (const width of [390, 1500]) {
  test(`focus mode keeps the reader's place at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    for (let i = 0; i < 60; i++) {
      state.messages.push({ id: 200 + i, sender: i % 2 ? 'stoat' : 'owner', recipient: i % 2 ? 'owner' : 'stoat',
        content: `filler ${i} with a sentence that wraps a couple of times in the bubble.`, ts: state.now + i, status: 'delivered', attachments: [] });
    }
    const box = page.locator('.thread .msgs').first();
    const metrics = () => box.evaluate(e => ({
      distance: Math.round(e.scrollHeight - e.scrollTop - e.clientHeight),
      height: e.clientHeight, scroll: e.scrollHeight,
    }));
    const toggle = () => page.keyboard.press('Control+Shift+L');
    try {
      await page.goto(base + '#/agent/stoat');
      await box.waitFor();
      await page.waitForTimeout(200);
      // Wheel down to the very bottom, as a reader does.
      await box.hover();
      for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 2000); await page.waitForTimeout(30); }
      await page.waitForTimeout(200);
      assert.ok((await metrics()).distance <= 2, 'the test did not reach the bottom first');
      // Bottom stays bottom, in to focus mode and back out.
      await toggle();
      await page.waitForSelector('.thread.focused');
      await page.waitForTimeout(250);
      const entered = await metrics();
      assert.ok(entered.distance <= 2, `entering focus mode left the bottom by ${entered.distance}px`);
      await toggle();
      await page.waitForTimeout(250);
      const left = await metrics();
      assert.ok(left.distance <= 2, `leaving focus mode left the bottom by ${left.distance}px`);
      // The owner's report: stopping a few pixels short of the bottom (where the
      // thread is no longer following the newest message) used to drop the
      // reader a few hundred pixels back into the conversation.
      await box.evaluate(e => { e.scrollTop = e.scrollHeight - e.clientHeight - 20; e.dispatchEvent(new Event('scroll')); });
      await page.waitForTimeout(150);
      const near = await metrics();
      assert.equal(near.distance, 20);
      await toggle();
      await page.waitForTimeout(300);
      assert.ok(Math.abs((await metrics()).distance - near.distance) <= 8,
        'entering focus mode moved a reader who had stopped just above the bottom');
      await toggle();
      await page.waitForTimeout(300);
      assert.ok(Math.abs((await metrics()).distance - near.distance) <= 8,
        'leaving focus mode moved a reader who had stopped just above the bottom');
      // Partway through the thread, the distance from the bottom survives both
      // toggles, and so does the size buttons' reflow.
      await box.evaluate(e => { e.scrollTop = Math.round(e.scrollHeight * 0.45); e.dispatchEvent(new Event('scroll')); });
      await page.waitForTimeout(150);
      const mid = await metrics();
      assert.ok(mid.distance > 200, 'the test is not partway through the thread');
      await toggle();
      await page.waitForTimeout(300);
      const midIn = await metrics();
      assert.ok(Math.abs(midIn.distance - mid.distance) <= 8,
        `entering focus mode moved the reader ${midIn.distance - mid.distance}px from the bottom`);
      await page.getByRole('button', { name: 'Larger text' }).click();
      await page.waitForTimeout(300);
      const bigger = await metrics();
      assert.ok(Math.abs(bigger.distance - mid.distance) <= 8,
        `the larger text button moved the reader ${bigger.distance - mid.distance}px from the bottom`);
      await page.getByRole('button', { name: 'Smaller text' }).click();
      await page.waitForTimeout(200);
      await toggle();
      await page.waitForTimeout(300);
      const midOut = await metrics();
      assert.ok(Math.abs(midOut.distance - mid.distance) <= 8,
        `leaving focus mode moved the reader ${midOut.distance - mid.distance}px from the bottom`);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('a conversation expands to fill the window and back (button, shortcut, Esc)', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread');
    const history = page.locator('.thread .msgs').first();
    const before = (await history.boundingBox()).height;
    // Messages and the reply box share one size.
    const size = sel => page.locator(sel).first().evaluate(e => getComputedStyle(e).fontSize);
    assert.equal(await size('.thread .msg .bubble'), '14px');
    assert.equal(await size('.thread .composer textarea'), '14px');
    await page.locator('.thread-focus-toggle').first().click();
    assert.equal(await page.locator('.thread.focused').count(), 1);
    assert.ok((await history.boundingBox()).height > before + 50);  // the default is already ~2/3 of the window
    const bubble = page.locator('.thread.focused .msg .bubble').first();
    const font = () => bubble.evaluate(e => getComputedStyle(e).fontSize);
    assert.equal(await font(), '16px');
    await page.getByRole('button', { name: 'Larger text' }).click();
    assert.equal(await font(), '18px');
    await page.getByRole('button', { name: 'Smaller text' }).click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.thread.focused').count(), 0);
    await page.keyboard.press('Control+Shift+L');
    assert.equal(await page.locator('.thread.focused').count(), 1);
    // Typing "f" into the composer is text, not the shortcut.
    const box = page.locator('.thread.focused textarea').first();
    await box.focus();
    await page.keyboard.type('f');
    assert.equal(await box.inputValue(), 'f');
    assert.equal(await page.locator('.thread.focused').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('each agent page reopens its chat focused or not, as it was left', async () => {
  const { page, errors } = await setup(1280, 800);
  try {
    const focused = () => page.locator('.thread.focused').count();
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread');
    assert.equal(await focused(), 0);
    await page.keyboard.press('Control+Shift+L');
    await page.waitForSelector('.thread.focused');
    await page.goto(base + `#/agent/${names[1]}`);
    await page.waitForSelector('.thread');
    assert.equal(await focused(), 0, 'an agent never focused opens normally');
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread.focused');
    await page.reload();
    await page.waitForSelector('.thread.focused');
    await page.keyboard.press('Escape');
    assert.equal(await focused(), 0);
    await page.goto(base + `#/agent/${names[1]}`);
    await page.waitForSelector('.thread');
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread');
    assert.equal(await focused(), 0, 'leaving focus mode is saved too');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('owner messages sit on the right of a 1:1 thread, the agent on the left', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread .msg');
    const sides = await page.locator('.thread .msg').first().locator('..').locator('.msg').evaluateAll(els =>
      els.map(e => [e.querySelector('.tag').textContent.split('·')[0].trim(), e.classList.contains('right')]));
    assert.ok(sides.length >= 2);
    for (const [who, right] of sides) assert.equal(right, who === 'owner', `${who} on the wrong side`);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('the first message to an agent clears the composer', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  await page.route('**/owner/send', async route => {
    const body = route.request().postDataJSON();
    state.messages.push({ id: 50, sender: 'owner', recipient: body.recipient, content: body.content, ts: state.now, status: 'delivered', attachments: [] });
    await route.fulfill({ json: { ok: true, status: 'delivered', message_id: 50 } });
  });
  try {
    // hoopoe has no conversation with the owner yet: the page shows a lone composer.
    await page.goto(base + '#/agent/hoopoe-codex-gpt5-karanslinux');
    const box = page.locator('.thread .composer textarea').first();
    await box.fill('first line\n\nsecond paragraph');
    await box.press('Enter');
    await page.waitForFunction(() => document.querySelector('.thread .composer [role=status]')?.textContent === 'delivered');
    assert.equal(await page.locator('.thread .composer textarea').first().inputValue(), '');
    assert.equal(await page.evaluate(() => localStorage.getItem('agent-swarm:draft:hoopoe-codex-gpt5-karanslinux:thread')), null);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a message sent with literal \\n from the shell shows line breaks', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push({ id: 60, sender: 'stoat', recipient: 'owner', ts: state.now, status: 'delivered', attachments: [],
    content: 'checkpoint:\\n\\ns3://bucket/step-272\\nResults: ok' });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread .msg');
    const bubble = page.locator('.thread .msg .md').last();
    assert.equal(await bubble.locator('p').count(), 2);
    assert.ok(!(await bubble.innerText()).includes('\\n'));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [390, 1500]) {
  test(`failed owner message retry at ${width}px preserves payload, reports failure, then sends`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    const failed = { id: 80, sender: 'owner', recipient: 'stoat', content: 'Please review the attached plan', context: 'review', attachments: [file, image], reply_to: 1, reply_preview: { id: 1, sender: 'owner', content: 'original request' }, status: 'failed', delivery_error: 'pane vanished', ts: state.now + 1 };
    state.messages.push(failed, { id: 81, sender: 'stoat', recipient: 'owner', content: 'incoming historical failure', status: 'failed', ts: state.now + 2 });
    const requests = [];
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/owner/send', async route => {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (requests.length === 1) {
        await held;
        return route.fulfill({ json: { ok: false, status: 'failed', message_id: 82, delivery_error: 'still offline' } });
      }
      state.messages.push({ ...failed, id: 83, status: 'delivered', delivery_error: null, ts: state.now + 3 });
      await route.fulfill({ json: { ok: true, status: 'delivered', message_id: 83 } });
    });
    try {
      await page.goto(base + '#/agent/stoat');
      const row = page.locator('[data-message-id="80"]');
      const retry = row.getByRole('button', { name: 'Retry message 80', exact: true });
      await retry.waitFor();
      assert.equal(await retry.textContent(), 'retry');
      assert.equal(await page.locator('[data-message-id="81"] .resend').count(), 0);
      await retry.click();
      assert.equal(await retry.isDisabled(), true);
      assert.equal(await retry.textContent(), 'sending…');
      assert.equal(await page.locator('dialog[open]').count(), 0);
      release();
      await row.getByRole('status').waitFor();
      assert.match(await row.getByRole('status').textContent(), /failed: still offline/);
      assert.equal(await retry.isEnabled(), true);
      await retry.click();
      await page.locator('[data-message-id="83"]').waitFor();
      // The poll can show delivery before this request's receipt settles.
      await page.waitForFunction(() => document.querySelector('[data-message-id="80"] .resend').textContent === 'sent');
      assert.equal(await retry.textContent(), 'sent');
      assert.equal(await retry.isDisabled(), true);
      assert.equal(requests.length, 2);
      const {client_id, ...payload} = requests[0];
      assert.match(client_id, /^[a-f0-9]{32}$/);
      assert.deepEqual(payload, { recipient: 'stoat', content: failed.content, context: 'review', attachments: [file, image], reply_to: 1 });
      assert.deepEqual(requests[1], requests[0]);
      assert.equal(await page.locator('[data-message-id="83"] .resend').count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.deepEqual(errors, []);
    } finally { release(); await page.close(); }
  });
}
test('failed message retry reuses its attempt id after an unreadable response', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push({ id: 80, sender: 'owner', recipient: 'stoat', content: 'retry once', status: 'failed', ts: state.now + 1 });
  const requests = [];
  await page.route('**/owner/send', async route => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.fulfill({ status: 200, body: '{', contentType: 'application/json' });
    await route.fulfill({ json: { ok: true, status: 'delivered', message_id: 82 } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const row = page.locator('[data-message-id="80"]');
    const retry = row.getByRole('button', { name: 'Retry message 80', exact: true });
    await retry.click();
    await row.getByRole('status').waitFor();
    assert.match(await row.getByRole('status').textContent(), /uncertain:.*could not be read/);
    await retry.click();
    await page.waitForFunction(() => document.querySelector('[data-message-id="80"] .resend').textContent === 'sent');
    assert.equal(requests.length, 2);
    assert.equal(requests[1].client_id, requests[0].client_id);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('unknown delivery still requires confirmation before sending again', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push({ id: 80, sender: 'owner', recipient: 'stoat', content: 'possibly already sent', status: 'unknown', delivery_error: 'connection lost', ts: state.now + 1 });
  const requests = [];
  await page.route('**/owner/send', async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, status: 'delivered', message_id: 82 } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const resend = page.locator('[data-message-id="80"] .resend');
    await resend.click();
    assert.match(await answer(page, 'cancel'), /agent may already have it/);
    assert.equal(requests.length, 0);
    await resend.click();
    await answer(page);
    await page.waitForFunction(() => document.querySelector('[data-message-id="80"] .resend').textContent === 'sent');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].content, 'possibly already sent');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const rosterOpen of [true, false]) {
  test(`focused conversation fills wide windows; Escape preserves route (roster ${rosterOpen})`, async () => {
    const { page, errors } = await setup(1800, 1000, false);
    try {
      await page.addInitScript(open => localStorage.setItem('swarm-roster-open', String(open)), rosterOpen);
      await page.goto(base + '#/agent/stoat');
      await page.locator('.thread-focus-toggle').first().click();
      for (const width of [1800, 2400]) {
        await page.setViewportSize({ width, height: 1000 });
        const rect = await page.locator('.thread.focused').boundingBox();
        assert.equal(rect.x, 24);
        assert.equal(rect.width, width - 48);
      }
      // With a toolbar button focused, both old window handlers used to run.
      await page.keyboard.press('Escape');
      await page.waitForSelector('.thread.focused', { state: 'detached' });
      assert.equal(await page.locator('.roster-drawer.is-open').count(), Number(rosterOpen));
      assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
      await page.locator('.thread-focus-toggle').first().click();
      // Escape from the composer also closes only the conversation overlay.
      await page.locator('.thread.focused textarea').first().focus();
      await page.keyboard.press('Escape');
      await page.waitForSelector('.thread.focused', { state: 'detached' });
      assert.equal(await page.locator('.roster-drawer.is-open').count(), Number(rosterOpen));
      assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
      await page.evaluate(() => document.activeElement.blur());
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('detail history survives global feed eviction, pages older, and preserves scroll', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const history = Array.from({ length: 100 }, (_, i) => ({ id: i + 10, sender: 'owner', recipient: 'stoat', ts: state.now - 1000 + i, content: `archived-message-${i + 10}`, status: 'delivered', attachments: [] }));
  state.messages = [{ id: 999, sender: 'owner', recipient: 'ferret', ts: state.now, content: 'unrelated traffic', status: 'delivered', attachments: [] }];
  const pages = [];
  await page.route('**/api/agents/stoat/messages?*', route => {
    const q = new URL(route.request().url()).searchParams;
    const before = Number(q.get('before') || Infinity), after = Number(q.get('after') || 0);
    const rows = history.filter(m => m.id < before && m.id > after).sort((a,b) => q.has('after') ? a.id-b.id : b.id-a.id);
    const limit = Number(q.get('owner_limit') || q.get('limit'));
    if (!after) pages.push(limit);
    return route.fulfill({json:{messages:rows.slice(0,limit),has_more:rows.length > limit}});
  });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByText('archived-message-109', { exact: true }).waitFor();
    assert.equal(await page.getByText(/Nothing yet/).count(), 0);
    const box = page.locator('.thread .msgs').first();
    const olderButton = page.locator('.thread .msgs .older-history');
    assert.equal(await olderButton.count(), 1);
    // Scrolling up near the top loads the older page by itself, in place.
    const before = await box.evaluate(el => { el.scrollTop = 400; return { top:el.scrollTop, height:el.scrollHeight }; });
    await page.getByText('archived-message-10', { exact: true }).waitFor({state:'attached'});
    const after = await box.evaluate(el => ({ top:el.scrollTop, height:el.scrollHeight }));
    assert.ok(Math.abs((after.top-before.top)-(after.height-before.height)) < 2,
      `the reader moved: ${JSON.stringify({ before, after })}`);
    assert.deepEqual(pages, [60, 60]);
    assert.equal(await olderButton.count(), 0);
    history.push({ ...history[0], id: 350, ts: state.now, content: 'new scoped message' });
    await page.getByText('new scoped message', { exact: true }).waitFor({state:'attached'});
    await page.evaluate(() => { location.hash = '#/agent/ferret'; });
    await page.getByText('unrelated traffic', { exact: true }).waitFor();
    assert.equal(await page.getByText('archived-message-109', { exact: true }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('failed detail history shows a retry message, never a false empty conversation', async () => {
  const { page, state, errors } = await setup(390, 844);
  state.messages = [];
  let failed = true;
  await page.route('**/api/agents/stoat/messages?*', route => failed
    ? route.fulfill({ status: 503, json: { detail: 'temporarily unavailable' } })
    : route.fulfill({ json: { messages: [{ id: 41, sender: 'owner', recipient: 'stoat', content: 'recovered history', ts:state.now, status:'delivered', attachments:[] }], has_more:false } }));
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByText('Could not load conversation history. Retrying…', {exact:true}).waitFor();
    assert.equal(await page.getByText(/Nothing yet/).count(), 0);
    failed = false;
    await page.getByText('recovered history', {exact:true}).waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('an agent page focuses the reply box on desktop, not on touch screens', async () => {
  const desk = await setup(1500, 900, false);
  try {
    await desk.page.goto(base + '#/agent/stoat');
    const box = desk.page.locator('.thread textarea').first();
    await assert.doesNotReject(() => box.evaluate(e => new Promise((ok, no) => {
      const t0 = Date.now();
      (function wait() { document.activeElement === e ? ok() : Date.now() - t0 > 3000 ? no(new Error('not focused')) : setTimeout(wait, 50); })();
    })));
    await desk.page.keyboard.type('hi');
    assert.equal(await box.inputValue(), 'hi');
    assert.deepEqual(desk.errors, []);
  } finally { await desk.page.close(); }
  const phone = await setup(390, 844);
  try {
    await phone.page.goto(base + '#/agent/stoat');
    await phone.page.locator('.thread textarea').first().waitFor();
    await phone.page.waitForTimeout(300);
    assert.equal(await phone.page.evaluate(() => document.activeElement?.tagName), 'BODY');
  } finally { await phone.page.close(); }
});
test('reply to one agent message by button or right-click', async () => {
  const { page, errors } = await setup(1500, 900, false);
  const sent = [];
  await page.route('**/owner/send', async route => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, status: 'delivered', message_id: 50 + sent.length } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const box = page.locator('form.composer textarea').first();
    await page.getByRole('button', { name: 'Reply to message 2' }).click();
    assert.match(await page.locator('.compose-reply').innerText(), /Replying to stoat: Testing phone and tablet navigation\./);
    // The composer takes focus after the render, so typing starts the reply.
    await page.waitForFunction(() => document.activeElement?.matches('form.composer textarea'));
    await box.fill('looks good');
    await box.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.compose-reply'));
    for (let i = 0; i < 100 && sent.length < 1; i++) await page.waitForTimeout(20);
    assert.equal(sent[0].content, 'looks good');
    assert.equal(sent[0].reply_to, 2);

    // The owner can reply to their own message too.
    await page.getByRole('button', { name: 'Reply to message 1' }).click();
    assert.match(await page.locator('.compose-reply').innerText(), /Replying to owner:/);
    await box.fill('following up');
    await box.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.compose-reply'));
    for (let i = 0; i < 100 && sent.length < 2; i++) await page.waitForTimeout(20);
    assert.equal(sent[1].content, 'following up');
    assert.equal(sent[1].reply_to, 1);

    await page.locator('[data-message-id="2"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: '↩ reply' }).click();
    await page.locator('.compose-reply').waitFor();
    await box.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.compose-reply'));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const [label, passage, quote] of [
  ['short', 'the switch   respawned the pane', 'the switch respawned the pane'],
  ['long', 'word '.repeat(59) + 'abc🦦 more text', 'word '.repeat(59) + 'abc🦦…'],
]) {
  test(`selection-menu replies preview and send a ${label} highlighted passage`, async () => {
    const { page, state, errors } = await setup(1280, 900, false);
    state.messages.push({id: 420, sender: 'stoat', recipient: 'owner', ts: state.now, status: 'delivered',
      content: `Unselected lead **${passage}** unselected tail.`});
    await page.route('**/owner/send', route => route.fulfill({json: {ok: true, status: 'delivered', message_id: 501}}));
    try {
      await page.goto(base + '#/agent/stoat');
      await page.getByRole('button', {name: 'Focus conversation', exact: true}).first().click();
      const highlight = page.locator('.thread.focused [data-message-id="420"] .md strong');
      await highlight.scrollIntoViewIfNeeded();
      const point = await highlight.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        const firstLine = range.getClientRects()[0];
        return {x: firstLine.left + 2, y: firstLine.top + firstLine.height / 2};
      });
      await page.mouse.click(point.x, point.y, {button: 'right'});
      await page.getByRole('menuitem', {name: '↩ reply'}).click();
      const preview = page.locator('.compose-reply span');
      await preview.waitFor();
      assert.equal(await preview.innerText(), `Replying to stoat: “${quote}”`);
      const box = page.locator('form.composer textarea').first();
      await box.fill('Please expand on this.');
      const posted = page.waitForRequest(r => r.url().endsWith('/owner/send'));
      await box.press('Enter');
      const body = (await posted).postDataJSON();
      assert.equal(body.content, `> ${quote}\n\nPlease expand on this.`);
      assert.equal(body.reply_to, 420);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
for (const width of [390, 1500]) {
  test(`message emphasis, inline code and underlined links have distinct colors at ${width}px`, async () => {
    const {page,state,errors}=await setup(width,900,width<500);
    const content='**Important result**: run `buzz tasks` and read the [review notes](https://example.com/review).\n\n[**Bold link**](https://example.com/bold) and [`code link`](https://example.com/code).\n\n| Check | Result |\n|---|---|\n| API | Ready |\n\n```\nneutral fenced text\n```';
    state.messages.push({id:420,sender:'stoat',recipient:'owner',content,ts:state.now,status:'delivered',attachments:[]});
    try {
      await page.goto(base+'#/agent/stoat');
      const body=page.locator('[data-message-id="420"] .md');
      await body.locator('strong').first().waitFor();
      const colors=await body.evaluate(e=>{
        const style=s=>getComputedStyle(e.querySelector(s));
        return {strong:style('p > strong').color,weight:style('p > strong').fontWeight,
          code:style('p > code').color,codeBg:style('p > code').backgroundColor,
          link:style('a').color,decoration:style('a').textDecorationLine,
          boldLink:style('a strong').color,codeLink:style('a code').color,
          header:style('th').color,fence:style('pre code').color,
          alert:getComputedStyle(document.documentElement).getPropertyValue('--alert').trim()};
      });
      assert.equal(new Set([colors.strong,colors.code,colors.link]).size,3);
      assert.equal(colors.strong,'rgb(255, 135, 175)');
      assert.equal(colors.code,'rgb(166, 227, 161)');
      assert.ok(Number(colors.weight)>=650);
      assert.notEqual(colors.codeBg,'rgba(0, 0, 0, 0)');
      assert.ok(colors.decoration.includes('underline'));
      assert.equal(colors.boldLink,colors.link);
      assert.equal(colors.codeLink,colors.link);
      assert.equal(colors.header,'rgb(255, 247, 230)');
      assert.notEqual(colors.fence,colors.code);
      assert.equal(colors.alert,'#e06c55');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      assert.deepEqual(errors,[]);
    } finally {await page.close();}
  });
}
test('an owner chat scrolled up offers a jump to the newest message, counting new ones', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  for (let i = 0; i < 40; i++) {
    state.messages.push({ id: 200 + i, sender: i % 2 ? 'stoat' : 'owner', recipient: i % 2 ? 'owner' : 'stoat',
      content: `filler ${i}`, ts: state.now, status: 'delivered', attachments: [] });
  }
  try {
    await page.goto(base + '#/agent/stoat');
    const box = page.locator('.thread .msgs', { hasText: 'filler 39' }).first();
    await box.getByText('filler 39').waitFor();
    const jump = box.locator('.jump-bottom');
    assert.equal(await jump.count(), 0);  // at the bottom: nothing to jump to
    await box.evaluate(e => { e.scrollTop = 0; e.dispatchEvent(new Event('scroll')); });
    await jump.waitFor();
    assert.equal((await jump.innerText()).trim(), '↓ jump to bottom');
    // New agent messages while away are counted on the button; the view stays put.
    state.messages.push({ id: 300, sender: 'stoat', recipient: 'owner', content: 'fresh news', ts: state.now,
      status: 'delivered', attachments: [] });
    await jump.getByText('· 1 new').waitFor({ timeout: 15000 });
    assert.ok(await box.evaluate(e => e.scrollTop < 50));
    await jump.click();
    await jump.waitFor({ state: 'detached' });
    // The jump scrolls smoothly, and the button goes once the view is near
    // the bottom, before the scroll ends: wait for it to arrive.
    await page.waitForFunction(e => e.scrollHeight - e.scrollTop - e.clientHeight < 10, await box.elementHandle());
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('chat history fills the window down to the reply box; a low window keeps at least 340px', async () => {
  for (const [w, h] of [[1500, 900], [1500, 1600], [1500, 500]]) {
    const { page, errors } = await setup(w, h, false);
    try {
      await page.goto(base + '#/agent/stoat');
      await page.locator('.thread .composer textarea').waitFor();
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity));
      const { history, end } = await page.evaluate(() => ({ history: document.querySelector('.thread .msgs').offsetHeight,
        end: document.querySelector('.thread .composer').getBoundingClientRect().bottom + scrollY }));
      if (h === 500) assert.equal(history, 340);
      else assert.ok(end <= h && end > h - 20 && history > h / 2, JSON.stringify({ h, history, end }));
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
});
for (const width of [320,390,1440]) {
  test(`reply quote jumps to a loaded message without horizontal overflow: ${width}`, async () => {
    const {page,state,errors} = await setup(width,844,width<1000);
    const original = state.messages[1];
    for (let i=3;i<50;i++) state.messages.push({id:i,sender:'stoat',recipient:'owner',content:`filler message ${i}`,ts:state.now+i,status:'delivered',attachments:[]});
    state.messages.push({id:50,sender:'owner',recipient:'stoat',content:'a linked answer',reply_to:2,reply_preview:{sender:'stoat',content:original.content},ts:state.now+50,status:'delivered',attachments:[]});
    state.messages.push({id:51,sender:'owner',recipient:'stoat',content:'backfilled answer',reply_to:2,reply_preview:{sender:'stoat',content:original.content},ts:state.now+51,status:'delivered',attachments:[]});
    try {
      await page.goto(base+'#/agent/stoat');
      const quote = page.locator('[data-message-id="50"] .reply-quote');
      await quote.waitFor();
      if (width === 390 && process.env.TASK354_SCREENSHOT) await page.locator(".thread").screenshot({path:process.env.TASK354_SCREENSHOT});
      assert.match(await quote.innerText(),/stoat\nTesting phone/);
      const originalNode = page.locator('[data-message-id="2"]');
      const history = page.locator('.thread .msgs');
      assert.ok(await history.evaluate(e => e.scrollTop)>100);
      await quote.click();
      await page.waitForFunction(() => document.querySelector('[data-message-id="2"]').classList.contains('reply-highlight'));
      const [target,box] = await Promise.all([originalNode.boundingBox(),history.boundingBox()]);
      assert.ok(target.y>=box.y && target.y < box.y+box.height);
      assert.doesNotMatch(await page.locator('[data-message-id="51"] .bubble').innerText(), /reply to message/);
      assert.match(await page.locator('[data-message-id="51"] .reply-quote').innerText(),/stoat/);
      if (width < 1100) await fit(page);
      assert.deepEqual(errors,[]);
    } finally { await page.close(); }
  });
}
test('reply quote opens an unloaded original in place and handles unavailable history', async () => {
  const {page,state,errors} = await setup(390,844);
  state.messages = [{id:900,sender:'owner',recipient:'stoat',content:'answer with off-page original',reply_to:5,reply_preview:{sender:'stoat',content:'original off-page snippet'},ts:state.now,status:'delivered',attachments:[]}];
  let missing = true;
  await page.route('**/messages?id=5', r => missing
    ? r.fulfill({status:404,json:{detail:{error:'no message'}}})
    : r.fulfill({json:{messages:[{id:5,sender:'stoat',recipient:'owner',content:'The entire original message '+('longword'.repeat(30)),attachments:[]}]}}));
  try {
    await page.goto(base+'#/agent/stoat');
    const quote = page.getByRole('button',{name:'Show original message 5'});
    await quote.click();
    await page.getByRole('alert').filter({hasText:'no longer available'}).waitFor();
    missing = false;
    await quote.click();
    await page.locator('.reply-original').filter({hasText:'The entire original message'}).waitFor();
    await fit(page);
    await quote.click();
    assert.equal(await page.locator('.reply-original').count(),0);
    assert.deepEqual(errors,[]);
  } finally { await page.close(); }
});
for (const width of [390, 1280]) {
  test(`composer colors distinguish upload failure, unconfirmed send, and delivery at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 800, width === 390);
    let attempts = 0;
    await page.route('**/attachments', route => route.fulfill({
      status: 413, json: { detail: { error: 'fixture upload rejected' } },
    }));
    await page.route('**/owner/send', route => {
      if (++attempts === 1) return route.fulfill({ status: 502, body: 'reply lost' });
      const payload = route.request().postDataJSON();
      state.messages.push({ id: 35, sender: 'owner', recipient: 'stoat', content: payload.content,
        ts: state.now + 1, status: 'delivered', attachments: [] });
      return route.fulfill({ json: { status: 'delivered', message_id: 35 } });
    });
    try {
      await page.goto(base + '#/agent/stoat');
      if (width === 390) await page.getByRole('button', { name: 'Focus conversation' }).first().click();
      const composer = page.locator(width === 390 ? '.compact-composer' : '.thread .composer').first();
      const feedback = composer.getByRole('status');
      async function assertFeedback(text, tone, cssVariable) {
        const status = feedback.filter({ hasText: text });
        await status.waitFor();
        const colors = await status.evaluate((el, token) => {
          const sample = document.createElement('span');
          sample.style.color = `var(${token})`;
          el.append(sample);
          const result = [getComputedStyle(el).color, getComputedStyle(sample).color];
          sample.remove();
          return result;
        }, cssVariable);
        assert.equal(colors[0], colors[1]);
        assert.ok((await status.getAttribute('class')).split(' ').includes(tone));
      }

      await composer.locator('input[type=file]').setInputFiles({
        name: 'sample.txt', mimeType: 'text/plain', buffer: Buffer.from('fixture'),
      });
      await assertFeedback('sample.txt not added: fixture upload rejected', 'error', '--alert');
      await composer.getByRole('textbox', { name: 'Message stoat as owner' }).fill('Check receipt.');
      await composer.getByRole('button', { name: 'send', exact: true }).click();
      await assertFeedback('will be tried again', 'warning', '--accent');
      await assertFeedback('delivered', 'sent', '--ok');
      assert.equal(attempts, 2);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('the history resize handle works from the keyboard and by dragging', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    const thread = page.locator('.thread', { has: page.locator('textarea') }).first();
    const box = thread.locator('.msgs');
    const handle = thread.getByRole('separator', { name: 'Resize conversation history' });
    await handle.waitFor();
    const height = () => box.evaluate(e => Math.round(e.getBoundingClientRect().height));
    const becomes = async want => {
      for (let i = 0; i < 40 && await height() !== want; i++) await page.waitForTimeout(25);
      assert.equal(await height(), want);
    };
    const start = await height();
    await handle.focus();
    await page.keyboard.press('ArrowUp');
    await becomes(start - 40);
    await page.keyboard.press('Home');
    await becomes(120);
    assert.equal(await handle.getAttribute('aria-valuenow'), '120');
    // Dragging the handle down by 60px makes the history 60px taller.
    const at = await handle.boundingBox();
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2 + 60, { steps: 4 });
    await page.mouse.up();
    await becomes(180);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a held message shows why it waits, a held count, and can be cancelled; a waited-for one can be marked seen', async () => {
  const { page, state, errors } = await setup(1280, 900, false);
  state.messages.push(
    { id: 300, sender: 'owner', recipient: 'stoat', content: 'typed, not yet in the transcript', ts: state.now, status: 'delivered',
      typed_at: state.now, in_history: 0, history_wait: 1, attachments: [] },
    { id: 301, sender: 'owner', recipient: 'stoat', content: 'waiting for the agent', ts: state.now + 1, status: 'held',
      held_reason: 'held: pane too small to see the input box (5 rows); enlarge it', attachments: [] });
  const posts = [];
  let refuse = false;
  await page.route('**/api/messages/*/*', async route => {
    posts.push(new URL(route.request().url()).pathname);
    await route.fulfill(refuse ? { status: 409, json: { detail: { error: 'typed already' } } } : { json: { ok: true } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByText('pane too small to see the input box (5 rows); enlarge it').waitFor();
    assert.match(await page.locator('.thread .held-count').first().textContent(), /1 held/);
    await page.getByRole('button', { name: 'Cancel message 301' }).click();
    await page.getByRole('button', { name: 'Mark message 300 seen' }).click();
    await page.waitForFunction(() => true);
    for (let i = 0; i < 50 && posts.length < 2; i++) await page.waitForTimeout(50);
    assert.deepEqual(posts.sort(), ['/api/messages/300/seen', '/api/messages/301/cancel']);
    refuse = true;
    await page.getByRole('button', { name: 'Cancel message 301' }).click();
    await page.getByText('not cancelled: typed already').waitFor();
    await page.getByRole('button', { name: 'Mark message 300 seen' }).click();
    await page.getByText('not marked: typed already').waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [390, 1280]) {
  test(`a held message that fails later says so and why in the open chat at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    const m = { id: 310, sender: 'owner', recipient: 'stoat', content: 'please rebase', ts: state.now, status: 'held',
      held_reason: 'held: waiting for stoat to register after its restart', attachments: [] };
    state.messages.push(m);
    try {
      await page.goto(base + '#/agent/stoat');
      const row = page.locator('[data-message-id="310"]');
      await row.getByText('waiting for stoat to register').waitFor();
      Object.assign(m, { status: 'failed', held_reason: null,
        delivery_error: 'stoat is now another agent (codex in desk 0:1.0), registered without a restart or switch; send it again if it still applies' });
      await row.getByText('undelivered: stoat is now another agent (codex in desk 0:1.0)').waitFor();
      assert.equal(await row.getByText('waiting for stoat').count(), 0);
      assert.equal(await page.locator('.thread .held-count').count(), 0);
      const alert = await page.evaluate(() => {
        const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'color: var(--alert)' }));
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
      assert.equal(await row.locator('.ctx').last().evaluate(e => getComputedStyle(e).color), alert);
      assert.equal(await row.locator('.bubble').evaluate(e => getComputedStyle(e).borderTopColor), alert);
      await row.getByRole('button', { name: 'Retry message 310' }).waitFor();
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/failed-${width}.png` });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the feed cannot expand the first page, and catch-up crosses two full pages without a hole', async () => {
  const { page, state, errors } = await setup(390, 844);
  const row = id => ({ id, sender: 'stoat', recipient: 'owner', content: 'Report ' + id,
    ts: state.now - 1000 + id, status: 'delivered', attachments: [] });
  state.history = Array.from({ length: 300 }, (_, i) => row(i + 1));
  state.messages = state.history.slice();
  const first = Promise.withResolvers();
  await page.route('**/api/agents/stoat/messages?limit=*', async route => {
    await first.promise;
    return route.fallback();
  });
  const after = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/agents/stoat/messages' && url.searchParams.has('after'))
      after.push(Number(url.searchParams.get('after')));
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const rows = page.locator('.msgs [data-message-id]');
    await page.locator('[data-message-id="300"]').waitFor({ state: 'attached' });
    assert.equal(await rows.count(), 60);
    first.resolve();
    await page.locator('.older-history').waitFor({ state: 'attached' });
    assert.equal(await rows.count(), 60);
    state.history.push(...Array.from({ length: 601 }, (_, i) => row(i + 301)));
    await page.locator('[data-message-id="901"]').waitFor({ state: 'attached' });
    assert.deepEqual([...new Set(after.filter(n => n < 901))], [300, 600, 900]);
    assert.deepEqual(await rows.evaluateAll(els => els.map(el => Number(el.dataset.messageId))),
      Array.from({ length: 661 }, (_, i) => i + 241));
    assert.deepEqual(errors, []);
  } finally { first.resolve(); await page.close(); }
});

for (const peers of [0, 70]) test(`opening a chat keeps held and queued sends with ${peers} newer peer messages`, async () => {
  const { page, state, errors } = await setup(390, 844);
  state.recipients.find(r => r.user_id === 'stoat').activity.queued = true;
  state.messages = Array.from({ length: 100 }, (_, i) => ({
    id: i + 1, sender: 'stoat', recipient: i >= 100 - peers ? 'ferret' : 'owner',
    ts: state.now - 100 + i, status: 'delivered', attachments: [], content: 'Line ' + i,
  }));
  Object.assign(state.messages[29], { sender: 'owner', recipient: 'stoat', status: 'held' });
  // The other messages predate the time this send was actually typed.
  Object.assign(state.messages[30], { sender: 'owner', recipient: 'stoat', typed_at: state.now });
  const first = Promise.withResolvers();
  await page.route('**/api/agents/stoat/messages?limit=*', async route => {
    await first.promise;
    return route.fallback();
  });
  const check = async () => {
    await page.getByText('1 held', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Send message 31 now' }).waitFor();
    await page.locator('.msgs .typing').waitFor();
    assert.equal(await page.locator('.msgs [data-message-id]').count(), peers ? 31 : 71);
  };
  try {
    await page.goto(base + '#/agent/stoat');
    await check();
    const history = page.waitForResponse(r => r.url().includes('/api/agents/stoat/messages?limit='));
    first.resolve();
    await (await history).finished();
    if (!peers) await page.locator('.older-history').waitFor({ state: 'attached' });
    await check();
    assert.deepEqual(errors, []);
  } finally { first.resolve(); await page.close(); }
});
