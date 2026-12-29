// Finding a message: search in a conversation, jumps to a message, pins.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names, file } from './fixtures/mobile-state.js';
import { openMocked } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const setup = (width, height, touch = true) => openMocked(browser, width, height, touch);

for (const width of [390, 1280]) {
  test(`expanded pins render as full-width chat messages at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 800, width < 600);
    const content = [
      '## Deployment plan', '', '- First step', '- Second step', '',
      '| Check | State |', '| --- | --- |', '| Build | Ready |', '',
      'More detail for the change.'.repeat(650),
    ].join('\n');
    const original = {
      id: 499, sender: 'stoat', recipient: 'owner', content: 'The original question.',
      ts: state.now - 31, status: 'delivered', attachments: [],
    };
    const pin = {
      ...original, id: 500, sender: 'owner', recipient: 'stoat', content,
      ts: state.now - 30, reply_to: original.id, context: 'Deployment', attachments: [file],
    };
    state.messages.push(original, pin);
    state.pins = [{ ...pin, pinned_at: state.now }];
    try {
      await page.goto(base + '#/agent/stoat');
      const chat = page.locator('.thread .msg[data-message-id="500"]');
      await chat.waitFor();
      const bubble = chat.locator('.bubble');
      const body = await bubble.locator('.md').innerHTML();
      const color = await bubble.evaluate(el => getComputedStyle(el).backgroundColor);
      const font = await bubble.evaluate(el => getComputedStyle(el).fontSize);
      const chatScroll = page.locator('.thread .msgs').first();
      const top = await chatScroll.evaluate(el => el.scrollTop);

      await page.locator('.thread .pin-chip').click();
      const dialog = page.getByRole('dialog', { name: 'Pinned message' });
      const expanded = dialog.locator('.msg.right.from-owner');
      await expanded.waitFor();
      const expandedBubble = expanded.locator('.bubble');
      assert.equal(await expandedBubble.locator('.md').innerHTML(), body);
      assert.equal(await expandedBubble.evaluate(el => getComputedStyle(el).backgroundColor), color);
      assert.equal(await expandedBubble.evaluate(el => getComputedStyle(el).fontSize), font);
      assert.equal(await expandedBubble.locator('h2').textContent(), 'Deployment plan');
      assert.equal(await expandedBubble.locator('ul li').count(), 2);
      assert.equal(await expandedBubble.locator('table th').count(), 2);
      assert.equal(await expandedBubble.locator('.msg-images a').count(), 1);
      assert.match(await expanded.locator('.tag').textContent(), /owner.*Deployment/);
      assert.equal(await expanded.locator('.pin-mark').count(), 1);
      const bounds = await dialog.boundingBox();
      assert.ok(bounds.width >= width - 32 && bounds.width <= width);
      const scrollable = dialog.locator('.pin-dialog-body');
      assert.ok((await expandedBubble.boundingBox()).width >= bounds.width - 40);
      assert.ok(await scrollable.evaluate(el => el.scrollHeight > el.clientHeight));
      await expanded.getByRole('button', { name: 'Show original message 499' }).click();
      assert.match(await expanded.locator('.reply-original').textContent(), /The original question/);
      assert.equal(await chatScroll.evaluate(el => el.scrollTop), top);

      await dialog.getByRole('button', { name: 'close', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('pinned messages: pin from the menu, open from the strip, list on the chats page', async () => {
  const { page, state, errors } = await setup(1280, 800, false);
  state.pins = [];
  state.messages.push(
    { id: 501, sender: 'stoat', recipient: 'owner', content: 'The pinned plan:\n\n- step one\n- step two', ts: state.now - 30, status: 'delivered', attachments: [] },
    ...Array.from({ length: 40 }, (_, i) => ({ id: 502 + i, sender: i % 2 ? 'owner' : 'stoat', recipient: i % 2 ? 'stoat' : 'owner', content: `filler ${i}`, ts: state.now - 29 + i, status: 'delivered', attachments: [] })),
  );
  const posts = [];
  await page.route('**/api/messages/*/pin', async r => {
    const id = Number(new URL(r.request().url()).pathname.split('/')[3]);
    const { pinned } = r.request().postDataJSON();
    posts.push([id, pinned]);
    state.pins = state.pins.filter(m => m.id !== id);
    if (pinned) state.pins.unshift({ ...state.messages.find(m => m.id === id), pinned_at: state.now });
    await r.fulfill({ json: { ok: true, pins: state.pins } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const message = page.locator('.thread .msg[data-message-id="501"]');
    await message.waitFor();
    // Scroll it into view first: a menu closes when the chat scrolls.
    await message.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await message.click({ button: 'right' });
    await page.getByRole('menuitem', { name: '📌 pin' }).click();
    const chip = page.locator('.thread .pin-strip .pin-chip');
    await chip.waitFor();
    assert.deepEqual(posts, [[501, true]]);
    assert.match(await chip.textContent(), /^\s*The pinned plan: - step one - step two\s*$/);
    assert.equal(await message.locator('.pin-mark').count(), 1);
    // The pin opens on its own; the chat stays where it was.
    const box = page.locator('.thread .msgs').first();
    const top = await box.evaluate(el => el.scrollTop);
    await chip.click();
    const dialog = page.locator('dialog.pin-dialog[open]');
    await dialog.waitFor();
    assert.equal(await dialog.locator('.md li').count(), 2);
    const dialogBounds = await dialog.boundingBox();
    const shortBubble = await dialog.locator('.msg .bubble').boundingBox();
    assert.ok(shortBubble.width >= dialogBounds.width - 40);
    assert.equal(await box.evaluate(el => el.scrollTop), top);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.thread.focused').count(), 0);
    // The chats page lists it; a click goes to the message in its chat.
    await page.goto(base + '#/chats');
    const listed = page.locator('.pinned-list li');
    await listed.waitFor();
    assert.match(await listed.textContent(), /The pinned plan/);
    await listed.locator('a').click();
    await page.waitForFunction(() => location.hash === '#/agent/stoat?m=501');
    await page.locator('.thread .msg[data-message-id="501"]').waitFor();
    // Unpin from the menu.
    // Let the jump's scroll and highlight settle: a scroll closes the menu.
    await page.waitForTimeout(1200);
    await page.locator('.thread .msg[data-message-id="501"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'unpin' }).click();
    await chip.waitFor({ state: 'detached' });
    assert.deepEqual(posts, [[501, true], [501, false]]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
// Chats search finds a message by its text. Opening the match has to land on
// that message, not at the end of a conversation that may be hundreds of
// messages long, so the page loads the history around it.
for (const width of [390, 1500]) {
  test(`a chats search match opens at that message with older history loaded: ${width}`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    // A long conversation: the newest history page holds 60 messages, so the
    // match near the start of it is nowhere near the end.
    const hit = { id: 1020, sender: 'stoat', recipient: 'owner', content: 'plover migration census needle', ts: state.now - 6800, status: 'delivered', attachments: [] };
    state.history = Array.from({ length: 700 }, (_, i) => {
      const id = 1000 + i;
      return id === hit.id ? hit : {
        id, sender: id % 2 ? 'owner' : 'stoat', recipient: id % 2 ? 'stoat' : 'owner',
        content: `message ${id}`, ts: state.now - 7000 + i, status: 'delivered', attachments: [],
      };
    });
    try {
      await page.goto(base + '#/chats');
      // Without a search a row still opens the end of the conversation.
      await page.locator('.chat-row[href="#/agent/stoat"]').waitFor();
      await page.getByRole('textbox', { name: 'Search your conversations', exact: true }).fill('plover migration');
      const row = page.locator(`.chat-row[href="#/agent/stoat?m=${hit.id}"]`);
      await row.waitFor();
      await row.click();
      await page.waitForFunction(id => location.hash === `#/agent/stoat?m=${id}`, hit.id);
      const target = page.locator(`[data-message-id="${hit.id}"]`);
      await target.waitFor();
      // Flashed with the same highlight a reply quote uses, so the eye lands on
      // it even in a thread of hundreds of bubbles.
      await page.waitForFunction(id => document.querySelector(`[data-message-id="${id}"]`)?.classList.contains('reply-highlight'), hit.id);
      const view = await page.locator('.msgs').first().evaluate(el => ({
        top: el.scrollTop, height: el.clientHeight, scroll: el.scrollHeight,
        box: el.getBoundingClientRect().toJSON(),
      }));
      const bubble = await target.boundingBox();
      assert.ok(view.top > 0, 'the thread did not stay at the newest message');
      assert.ok(view.top + view.height < view.scroll - 20, 'the thread is showing its end, not the match');
      assert.ok(bubble.y >= view.box.y - 1 && bubble.y + bubble.height <= view.box.y + view.box.height + 1,
        'the matched message is inside the visible part of the thread');
      assert.ok(Math.abs((bubble.y + bubble.height / 2) - (view.box.y + view.box.height / 2)) < view.box.height / 2,
        'the matched message is scrolled into the middle');
      // The window loaded around the match does not reach the newest page, so
      // the hole is marked where it falls in the thread rather than showing a
      // conversation with its middle quietly gone, and it can be fetched.
      const gap = page.locator('.msg-gap');
      await gap.waitFor();
      assert.match(await gap.innerText(), /469 messages between #1170 and #1640 are not loaded/);
      assert.equal(await page.locator('.history-gap').count(), 0, 'one marker, not two, when the hole is inside a thread');
      await gap.getByRole('button', { name: 'load them' }).click();
      await page.waitForFunction(() => !document.querySelector('.msg-gap'));
      assert.equal(await page.locator('[data-message-id="1200"]').count(), 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('a peer link opens agent chats and a hole between different peer conversations is reported above them', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  // The newest page is agent-to-agent talk and the window around the match is
  // a different peer thread, so neither thread holds both edges of the hole.
  const hit = { id: 1020, sender: 'stoat', recipient: 'ferret', content: 'plover migration census needle', ts: state.now - 6800, status: 'delivered', attachments: [] };
  state.history = Array.from({ length: 700 }, (_, i) => {
    const id = 1000 + i;
    if (id === hit.id) return hit;
    const peer = id >= 1400;
    return {
      id, sender: peer ? (id % 2 ? 'stoat' : 'numbat-claude-opus-karansmbp') : (id % 2 ? 'ferret' : 'stoat'),
      recipient: peer ? (id % 2 ? 'numbat-claude-opus-karansmbp' : 'stoat') : (id % 2 ? 'stoat' : 'ferret'),
      content: `message ${id}`, ts: state.now - 7000 + i, status: 'delivered', attachments: [],
    };
  });
  try {
    await page.goto(base + `#/agent/stoat?m=${hit.id}`);
    await page.locator(`[data-message-id="${hit.id}"].reply-highlight`).waitFor();
    const gap = page.locator('.history-gap');
    await gap.waitFor();
    assert.match(await gap.innerText(), /229 messages between #1170 and #1400 are not loaded/);
    await gap.getByRole('button', { name: /load the missing messages/ }).click();
    await page.waitForFunction(() => !document.querySelector('.history-gap'));
    // Filling the hole joins the two stretches, so there is nothing left to mark.
    assert.equal(await page.locator('.msg-gap').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a jump asked for while another is loading still happens', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  // A search stepping quickly through matches asks for a second unloaded
  // message before the first window has arrived. The slow response makes that
  // overlap deterministic.
  state.history = Array.from({ length: 700 }, (_, i) => {
    const id = 1000 + i;
    return { id, sender: id % 2 ? 'owner' : 'stoat', recipient: id % 2 ? 'stoat' : 'owner',
      content: `message ${id}`, ts: state.now - 7000 + i, status: 'delivered', attachments: [] };
  });
  await page.route('**/api/agents/*/messages?*', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('around')) await new Promise(done => setTimeout(done, 400));
    const user = decodeURIComponent(url.pathname.split('/')[3]);
    const before = Number(url.searchParams.get('before') || Infinity);
    const after = Number(url.searchParams.get('after') || 0);
    const around = Number(url.searchParams.get('around') || 0);
    const mine = state.history.filter(m => (m.sender === user || m.recipient === user)
      && (around ? true : m.id < before && m.id > after)).sort((a, b) => a.id - b.id);
    if (around) {
      const older = mine.filter(m => m.id <= around).slice(-150);
      const newer = mine.filter(m => m.id > around).slice(0, 150);
      return route.fulfill({ json: { messages: [...older, ...newer], has_more: mine.filter(m => m.id <= around).length > 150 } });
    }
    const rows = after ? mine.slice(0, 300) : mine.slice(-300).reverse();
    return route.fulfill({ json: { messages: rows, has_more: mine.length > 300 } });
  });
  try {
    await page.goto(base + '#/agent/stoat?m=1020');
    await page.locator('[data-message-id="1020"].reply-highlight').waitFor();
    // Both ids are far below the newest page, so each jump needs its own window.
    await page.evaluate(() => { location.hash = '#/agent/stoat?m=1100'; });
    await page.evaluate(() => { location.hash = '#/agent/stoat?m=1200'; });
    await page.locator('[data-message-id="1200"].reply-highlight').waitFor({ timeout: 10000 });
    const box = await page.locator('.msgs').first().boundingBox();
    const bubble = await page.locator('[data-message-id="1200"]').boundingBox();
    assert.ok(bubble.y >= box.y && bubble.y + bubble.height <= box.y + box.height);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a jump keeps the cursor in whatever the reader is typing in', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  // An in-page search steps through matches from its own input; the jump must
  // not pull the cursor onto the message.
  state.history = Array.from({ length: 320 }, (_, i) => {
    const id = 1000 + i;
    return { id, sender: id % 2 ? 'owner' : 'stoat', recipient: id % 2 ? 'stoat' : 'owner',
      content: `message ${id}`, ts: state.now - 1000 + i, status: 'delivered', attachments: [] };
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const composer = page.locator('.thread .composer textarea').first();
    await composer.click();
    await page.evaluate(() => { location.hash = '#/agent/stoat?m=1010'; });
    await page.locator('[data-message-id="1010"].reply-highlight').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.closest('.thread .composer') !== null), true);
    // A jump from a link with nothing focused still lands on the message itself.
    await page.evaluate(() => document.activeElement.blur());
    await page.evaluate(() => { location.hash = '#/agent/stoat?m=1030'; });
    await page.waitForFunction(() => document.activeElement?.dataset?.messageId === '1030');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('changing the message id in the route jumps again in place', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  // Both ids are inside the window the first jump loads, so the second one is a
  // re-jump in the same rendered thread, the way a search's next-match button
  // would drive it.
  const hit = { id: 1020, sender: 'stoat', recipient: 'owner', content: 'first needle', ts: state.now - 6800, status: 'delivered', attachments: [] };
  state.history = Array.from({ length: 700 }, (_, i) => {
    const id = 1000 + i;
    return id === hit.id ? hit : { id, sender: id % 2 ? 'owner' : 'stoat', recipient: id % 2 ? 'stoat' : 'owner',
      content: `message ${id}`, ts: state.now - 7000 + i, status: 'delivered', attachments: [] };
  });
  try {
    await page.goto(base + `#/agent/stoat?m=${hit.id}`);
    await page.locator(`[data-message-id="${hit.id}"].reply-highlight`).waitFor();
    await page.evaluate(() => { location.hash = '#/agent/stoat?m=1100'; });
    await page.locator('[data-message-id="1100"].reply-highlight').waitFor();
    const box = await page.locator('.msgs').first().boundingBox();
    const bubble = await page.locator('[data-message-id="1100"]').boundingBox();
    assert.ok(bubble.y >= box.y && bubble.y + bubble.height <= box.y + box.height);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a link to a message this conversation does not have says so', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat?m=999999');
    await page.getByText('Message #999999 is not part of this conversation.').waitFor();
    // The page still works: the conversation is there, just without that jump.
    await page.waitForSelector('.thread .msgs .msg');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [390, 1500]) {
  test(`conversation search at ${width}px: arrows follow chat order, keyboard shortcuts, highlight and Escape`, async () => {
    const {page, state, errors} = await setup(width, 900, width < 500);
    const calls = [];
    state.messages[0].content = 'Oldest needle in this conversation';
    state.messages[1].content = 'Needle in **important** text with `needle` code and [a link](https://example.com/needle).';
    state.messages.push({id:900, sender:'owner', recipient:names[0], content:'Newest needle in this conversation', ts:state.now + 1, status:'delivered'});
    const found = [...state.messages].reverse();
    await page.route('**/api/agents/*/messages/search?*', route => {
      const url = new URL(route.request().url());
      calls.push(url.searchParams.get('q'));
      const query = url.searchParams.get('q').toLowerCase();
      const matches = query === 'needle' ? found.map(m => ({id:m.id,ts:m.ts,sender:m.sender,snippet:m.content})) : [];
      return route.fulfill({json:{matches,total:matches.length}});
    });
    try {
      await page.goto(`${base}#/agent/${names[0]}`);
      await page.locator('.thread .msg').first().waitFor();
      await page.locator('.thread-toggle').first().click();
      await page.keyboard.press('Control+f');
      const input = page.getByRole('searchbox', {name:'Search conversation history'});
      await input.waitFor();
      assert.equal(await input.evaluate(el => el === document.activeElement), true);
      await input.fill('needle');
      const count = page.locator('.conversation-search-count');
      const older = page.getByRole('button', {name:'Older match',exact:true});
      const newer = page.getByRole('button', {name:'Newer match',exact:true});
      const expectMatch = async (position, id) => {
        await count.filter({hasText:`${position} of 3`}).waitFor();
        await page.locator(`[data-message-id="${id}"].reply-highlight`).waitFor();
      };
      await expectMatch(3, 900);
      assert.ok(calls.includes('needle'));
      assert.equal(await page.locator('[data-message-id="2"] mark.conversation-match').count(), 2);
      assert.equal(await page.locator('[data-message-id="2"] .md a').getAttribute('href'), 'https://example.com/needle');
      await older.click();
      await expectMatch(2, 2);
      await newer.click();
      await expectMatch(3, 900);
      await input.press('Enter');
      await expectMatch(2, 2);
      await input.press('Shift+Enter');
      await expectMatch(3, 900);
      await newer.click();
      await expectMatch(1, 1);
      await older.click();
      await expectMatch(3, 900);
      await input.fill('not present');
      await page.getByRole('status').filter({hasText:'No matches'}).waitFor();
      await input.press('Escape');
      await input.waitFor({state:'detached'});
      assert.equal(await page.locator('mark.conversation-match').count(), 0);
      await page.keyboard.press('Meta+f');
      await input.waitFor();
      await page.getByRole('button', {name:'Close conversation search'}).click();
      await page.getByRole('button', {name:'Search conversation',exact:true}).click();
      await input.waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await input.press('Escape');
      await page.goto(`${base}#/`);
      await page.locator('.fhead').waitFor({state:'detached'});
      // Other views retain native browser find: no handler prevents the event.
      assert.equal(await page.evaluate(() => {
        const event = new KeyboardEvent('keydown', {key:'f',ctrlKey:true,bubbles:true,cancelable:true});
        dispatchEvent(event); return event.defaultPrevented;
      }), false);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('conversation search pages matches, ignores a superseded query and reports failures', async () => {
  const {page, state, errors} = await setup(1500, 900, false);
  let releaseSlow;
  const held = new Promise(resolve => { releaseSlow = resolve; });
  const requests = [];
  await page.route('**/api/agents/*/messages/search?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    const query = params.get('q'), offset = Number(params.get('offset'));
    requests.push([query, offset]);
    if (query === 'slow') await held;
    if (query === 'fail') return route.fulfill({status:503,json:{detail:'unavailable'}});
    const total = query === 'slow' ? 99 : 201;
    const matches = Array.from({length:Math.min(100,total-offset)}, (_,i) =>
      ({id: 1000-offset-i, ts:state.now, sender:names[0], snippet:'A matching historical message'}));
    await route.fulfill({json:{matches,total}}).catch(() => {}); // Canceled stale fetch is expected.
  });
  try {
    await page.goto(`${base}#/agent/${names[0]}`);
    await page.getByRole('button', {name:'Search conversation',exact:true}).click();
    const input = page.getByRole('searchbox', {name:'Search conversation history'});
    await input.fill('slow');
    await page.waitForRequest(request => request.url().includes('/messages/search?') && request.url().includes('q=slow'));
    await input.fill('needle');
    await page.getByRole('status').filter({hasText:'201 of 201'}).waitFor();
    releaseSlow();
    await input.press('Shift+Enter');
    await page.getByRole('status').filter({hasText:'1 of 201'}).waitFor();
    assert.ok(requests.some(([query,offset]) => query === 'needle' && offset === 200));
    await input.press('Enter');
    await page.getByRole('status').filter({hasText:'201 of 201'}).waitFor();
    await input.fill('fail');
    await page.getByRole('alert').filter({hasText:'Could not search this conversation'}).waitFor();
    await input.press('Escape');
    await page.getByRole('button', {name:'Focus conversation',exact:true}).click();
    await page.locator('.thread.focused').waitFor();
    await page.keyboard.press('Control+f');
    await input.waitFor();
    await input.press('Escape');
    assert.equal(await page.locator('.thread.focused').count(), 1);
    await input.waitFor({state:'detached'});
    await page.keyboard.press('Escape');
    await page.locator('.thread.focused').waitFor({state:'detached'});
    assert.deepEqual(errors, []);
  } finally { releaseSlow(); await page.close(); }
});
for (const width of [390, 1500]) {
  test(`conversation search jumps through unloaded history and keeps typing focus at ${width}px`, async () => {
    const {page, state, errors} = await setup(width, 900, width < 500);
    const ids = [1599, 600, 20];
    state.history = Array.from({length:1600}, (_,i) => ({id:i+1, sender:i%2 ? 'owner' : names[0],
      recipient:i%2 ? names[0] : 'owner', content:ids.includes(i+1) ? `Needle result ${i+1}` : `Message ${i+1}`,
      ts:state.now-1600+i, status:'delivered'}));
    state.messages = state.history.slice(-2);
    const around = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('/messages') && url.searchParams.has('around')) around.push(Number(url.searchParams.get('around')));
    });
    await page.route('**/api/agents/*/messages/search?*', route => route.fulfill({json:{total:3,
      matches:ids.map(id => ({id,ts:state.history[id-1].ts,sender:state.history[id-1].sender,snippet:`Needle result ${id}`}))}}));
    try {
      await page.goto(`${base}#/agent/${names[0]}`);
      await page.locator('[data-message-id="1599"]').waitFor();
      // The flash on a match ends after 2 s, sooner than a busy host may get
      // through the checks below. Hold it; the test ends each one itself.
      await page.addStyleTag({content:'.reply-highlight * { animation-play-state:paused !important; }'});
      assert.equal(await page.locator('[data-message-id="600"]').count(), 0);
      assert.equal(await page.locator('[data-message-id="20"]').count(), 0);
      const entries = await page.evaluate(() => history.length);
      await page.keyboard.press(width === 390 ? 'Meta+f' : 'Control+f');
      const input = page.getByRole('searchbox', {name:'Search conversation history'});
      await input.fill('needle');
      for (const [position,id] of ids.entries()) {
        if (position) await input.press('Enter');
        await page.getByRole('status').filter({hasText:`${ids.length - position} of ${ids.length}`}).waitFor();
        const target = page.locator(`[data-message-id="${id}"].reply-highlight`);
        await target.waitFor();
        assert.equal(await page.evaluate(() => location.hash), `#/agent/${names[0]}?m=${id}`);
        assert.equal(await input.evaluate(el => el === document.activeElement), true);
        assert.equal(await target.locator('mark.conversation-match').count(), 1);
        const visible = await target.evaluate(el => {
          const message = el.getBoundingClientRect(), box = el.closest('.msgs').getBoundingClientRect();
          return message.bottom > box.top && message.top < box.bottom;
        });
        assert.equal(visible, true);
        await target.evaluate(el => el.getAnimations({subtree:true}).forEach(a => a.finish()));
        await target.waitFor({state:'detached'});
      }
      await input.press('Shift+Enter');
      await page.getByRole('status').filter({hasText:'2 of 3'}).waitFor();
      await page.locator('[data-message-id="600"].reply-highlight').waitFor();
      assert.equal(await input.evaluate(el => el === document.activeElement), true);
      assert.deepEqual(around, [600,20]);
      assert.equal(await page.evaluate(() => history.length), entries);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await input.press('Escape');
      await input.waitFor({state:'detached'});
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
