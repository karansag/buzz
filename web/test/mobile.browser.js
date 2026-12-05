// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { mock, names, file, image, now } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

async function setup(width, height, touch = true) {
  const { page, errors } = await openPage(browser, { viewport: { width, height }, hasTouch: touch, isMobile: touch });
  const state = await mock(page);
  return { page, state, errors };
}
// Answers the page's own confirm or notice dialog and returns its message.
async function answer(page, button = 'OK') {
  const dialog = page.locator('dialog.page-dialog[open]');
  await dialog.waitFor();
  const message = await dialog.locator('.page-dialog-message').textContent();
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  return message;
}
async function fit(page) {
  await page.locator('img').evaluateAll(images => Promise.all(images.map(img => {
    img.loading = 'eager';
    return img.complete ? Promise.resolve() : new Promise(resolve => {
      img.addEventListener('load', resolve, {once:true});
      img.addEventListener('error', resolve, {once:true});
    });
  })));
  const measured = await page.evaluate(() => {
    const stage = document.querySelector('.stage');
    const width = document.documentElement.clientWidth;
    return {
      width, page: document.documentElement.scrollWidth,
      stage: stage.scrollWidth, stageWidth: stage.clientWidth,
      overflow: [...document.querySelectorAll('.stage *')].filter(e => {
        const r = e.getBoundingClientRect();
        return r.width && r.right > width + 1 && !e.closest('.sr-only');
      }).map(e => e.className),
      small: [...document.querySelectorAll('button, select, nav.views a, .bee-tile')].filter(e => {
        const r = e.getBoundingClientRect();
        return r.width && r.height && (r.height < 43.5 || r.width < 43.5) && !e.closest('[hidden]');
      }).map(e => e.className),
    };
  });
  assert.equal(measured.page, measured.width);
  assert.ok(measured.stage <= measured.stageWidth + 1);
  assert.deepEqual(measured.overflow, []);
  assert.deepEqual(measured.small, []);
}
for (const [width, height] of [[320,568],[390,844],[430,932],[768,1024],[820,1180],[1024,768]]) {
  test(`phone/tablet ${width}x${height}: overview, chat, long names, history fit`, async () => {
    const { page, errors } = await setup(width, height);
    try {
      for (const hash of ['#/', '#/agent/stoat', `#/agent/${names[1]}`, '#/tasks']) {
        await page.goto(base + hash);
        await page.waitForSelector('.stage');
        await fit(page);
        assert.equal(await page.locator('canvas').count(), 0);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('touch navigation, filtering, agent chips, task details and assignment', async () => {
  const { page, state, errors } = await setup(390,844);
  const patches = [];
  await page.route('**/tasks/73', async route => {
    const patch = route.request().postDataJSON();
    patches.push(patch); Object.assign(state.tasks[0], patch);
    await route.fulfill({ json: { ok: true } });
  });
  try {
    // These checks are about the tile grid, one of the phone agents views.
    await page.addInitScript(() => localStorage.setItem('agent-swarm:mobile-agents-view', 'tiles'));
    await page.goto(base);
    await page.waitForSelector('.bee-tile');
    assert.equal(await page.locator('.bee-tile').count(), 8);
    assert.equal(await page.locator('.bee-tile .bee-working-halo').count(), 2);
    const identity = await page.locator('.bee-tile').first().evaluate(tile => ({
      machine: tile.style.getPropertyValue('--machine'),
      body: tile.querySelector('ellipse[cx="26"]').getAttribute('fill'),
      harness: tile.querySelectorAll('path')[1].getAttribute('stroke'),
      halo: tile.querySelector('.bee-working-halo circle').getAttribute('stroke'),
    }));
    assert.equal(identity.machine, identity.body);
    assert.equal(identity.harness, '#56b4e9');
    assert.equal(identity.halo, '#9be879');
    await page.getByRole('button', { name: /karans-mbp.*connected/i }).tap();
    assert.equal(await page.locator('.bee-tile').count(), 4);
    await page.locator('.bee-tile').first().tap();
    await page.waitForSelector('.focus-back');
    assert.match(page.url(), /agent\/numbat/);
    assert.ok(await page.locator('.stage').evaluate(e => Math.abs(e.getBoundingClientRect().top) < 30));
    assert.equal(await page.locator('.status-history').getAttribute('open'), null);
    await page.locator('.status-history summary').tap();
    assert.notEqual(await page.locator('.status-history').getAttribute('open'), null);
    await page.locator('.focus-back').tap();
    await page.locator('.hive-task-picker select').selectOption('73');
    await page.locator('.hive-task-detail').getByRole('combobox', { name: 'Assign task #73' }).selectOption('t:1');
    await page.waitForFunction(() => document.querySelector('.hive-task-detail p').textContent.includes('team agent-swarm'));
    await page.locator('.hive-task-detail').getByRole('combobox', { name: 'Assign task #73' }).selectOption('ferret');
    await page.waitForFunction(() => document.querySelector('.hive-task-detail p').textContent.includes('ferret'));
    assert.deepEqual(patches, [{team_id:1,assignee:null}, {assignee:'ferret'}]);
    await fit(page);
    // Phones have no sidebar: the agents panel at the top holds the agents,
    // and its teams view has the management controls.
    assert.equal(await page.locator('#agent-sidebar').count(), 0);
    assert.deepEqual(await page.locator('.agents-view-switch > button').allTextContents(), ['teams', 'tiles']);
    await page.locator('.agents-view-switch button', { hasText: 'teams' }).tap();
    await page.locator('.agents-panel .team-mate', { hasText: names[1] }).first().tap();
    await page.waitForSelector('.focus-back');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('task completion has one note-aware action across board, agent, and honeycomb', async () => {
  const { page, state, errors } = await setup(390,844);
  const patches = [];
  await page.route('**/tasks/*', async route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    const id = Number(route.request().url().split('/').pop());
    const patch = route.request().postDataJSON();
    patches.push({ id, ...patch });
    const task = state.tasks.find(t => t.id === id);
    Object.assign(task, patch);
    await route.fulfill({ json: { ok: true, task } });
  });
  try {
    await page.goto(base);
    const card = page.locator('.col.picked_up .tcard').first();
    await card.getByRole('button', { name: 'complete task' }).tap();
    assert.equal(patches.length, 0);
    await card.locator('.task-verification textarea').fill('Check the mobile dashboard at 390px.');
    await card.getByRole('button', { name: 'complete task' }).tap();
    await page.waitForFunction(() => [...document.querySelectorAll('.col.done .tcard')]
      .some(e => e.textContent.includes('Make the dashboard mobile friendly')));
    assert.deepEqual(patches[0], { id: 73, status: 'done', note: 'Check the mobile dashboard at 390px.' });
    const done = page.locator('.col.done .tcard').filter({ has: page.locator('.t', { hasText: 'Make the dashboard mobile friendly' }) });
    assert.equal(await done.getByRole('combobox', { name: 'Assign task #73' }).isDisabled(), true);
    await done.getByRole('button', { name: 'reopen' }).tap();
    await page.waitForFunction(() => [...document.querySelectorAll('.col.picked_up .tcard')]
      .some(e => e.textContent.includes('Make the dashboard mobile friendly')));
    assert.deepEqual(patches[1], { id: 73, status: 'picked_up' });
    const unassigned = page.locator('.col.open .tcard').filter({ hasText: 'Long path regression' });
    assert.equal(await unassigned.getByRole('button', { name: 'start work' }).isDisabled(), true);
    await unassigned.getByRole('combobox', { name: 'Assign task #74' }).selectOption('stoat');
    await unassigned.getByRole('button', { name: 'start work' }).tap();
    await page.waitForFunction(() => [...document.querySelectorAll('.col.picked_up .tcard')]
      .some(e => e.textContent.includes('Long path regression')));
    assert.deepEqual(patches[2], { id: 74, assignee: 'stoat' });
    assert.deepEqual(patches[3], { id: 74, status: 'picked_up' });

    await page.goto(base + '#/agent/stoat');
    const row = page.locator('.trow').filter({ hasText: 'Make the dashboard mobile friendly' });
    await row.getByRole('button', { name: 'complete task' }).tap();
    await page.waitForFunction(() => [...document.querySelectorAll('.trow.done')]
      .some(e => e.textContent.includes('Make the dashboard mobile friendly')));
    assert.deepEqual(patches[4], { id: 73, status: 'done', note: 'Check the mobile dashboard at 390px.' });

    await page.goto(base);
    await page.locator('.hive-task-picker select').selectOption('74');
    const detail = page.locator('.hive-task-detail');
    await detail.getByRole('button', { name: 'complete task' }).tap();
    await detail.locator('.task-verification textarea').fill('Open the board and inspect task #74.');
    await detail.getByRole('button', { name: 'complete task' }).tap();
    await page.waitForFunction(() => document.querySelector('.hive-task-detail')?.textContent.includes('done'));
    assert.deepEqual(patches[5], { id: 74, status: 'done', note: 'Open the board and inspect task #74.' });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a queen's page lists the team's tasks; a member's page lists only theirs", async () => {
  const { page, state, errors } = await setup(1280, 900, false);
  // The hub files a member's task on the member's team (#72 here).
  state.tasks.find(t => t.id === 72).team_id = 1;
  state.tasks.push({id:75,title:'Team-wide sweep',status:'open',team_id:1,created_at:now,updated_at:now,depends_on:[],attachments:[]},
    {id:76,title:'Outside work',status:'open',assignee:names[5],created_at:now,updated_at:now,depends_on:[],attachments:[]});
  const ids = () => page.$$eval('.trow .tid', els => els.map(e => e.textContent).sort());
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.trow').first().waitFor();
    assert.deepEqual(await ids(), ['#72', '#73', '#75']);
    assert.match(await page.locator('h2', { hasText: 'whole team' }).textContent(), /tasks\s*· 3\s*· whole team/);
    // A new task from a queen's page goes to her team, marked as a team.
    assert.equal((await page.locator('.task-compose-fold summary').textContent()).trim(), '+ create a task for team agent-swarm');
    const pick = page.locator('.task-composer select[aria-label="Task assignee"]');
    assert.equal(await pick.inputValue(), 't:1');
    assert.equal((await pick.locator('option:checked').textContent()).trim(), '⬢ agent-swarm · team');
    await page.goto(base + `#/agent/${names[2]}`);
    await page.waitForFunction(() => document.querySelectorAll('.trow').length === 1);
    assert.deepEqual(await ids(), ['#72']);
    assert.equal(await page.locator('h2', { hasText: 'whole team' }).count(), 0);
    assert.equal(await page.locator('.task-composer select[aria-label="Task assignee"]').inputValue(), names[2]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('mobile attachments, message actions, and conversation controls stay usable', async () => {
  const { page, errors } = await setup(390,844);
  const sent = [];
  await page.route('**/attachments', r => r.fulfill({json:{name:r.request().headers()['x-attachment-filename']?.endsWith('.png') ? image : file}}));
  await page.route('**/send', async r => {
    sent.push(r.request().postDataJSON());
    await r.fulfill({json:{ok:true,status:'delivered',message_id:3}});
  });
  try {
    await page.goto(base+'#/agent/stoat');
    const composer = page.locator('.thread .composer').first();
    await composer.locator('input[type=file]').setInputFiles({name:'review.txt',mimeType:'text/plain',buffer:Buffer.from('mobile review')});
    await composer.getByRole('button',{name:/Remove/}).waitFor();
    await fit(page);
    await composer.getByRole('button',{name:/Remove/}).tap();
    assert.equal(await composer.locator('.compose-image').count(),0);
    await composer.locator('input[type=file]').setInputFiles({name:'review.txt',mimeType:'text/plain',buffer:Buffer.from('mobile review')});
    await composer.getByRole('button',{name:/Remove/}).waitFor();
    await composer.locator('textarea').fill('Verified the mobile dashboard.');
    await composer.getByRole('button',{name:'send',exact:true}).tap();
    await page.waitForTimeout(100);
    assert.equal(sent.length,1); assert.deepEqual(sent[0].attachments,[file]);
    assert.equal(sent[0].recipient,'stoat');
    const toggle=page.locator('.thread-toggle').first();
    await toggle.tap(); assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.tap(); assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    await fit(page);
    await page.goto(base);
    const taskComposer = page.locator('.task-composer');
    await taskComposer.locator('input[type=file]').setInputFiles({name:'layout.png',mimeType:'image/png',buffer:Buffer.from('mock image bytes')});
    await taskComposer.getByRole('button',{name:'Remove Image'}).waitFor();
    await fit(page);
    await taskComposer.getByRole('button',{name:'Remove Image'}).tap();
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

test('desktop baseline and rotation remount the canvas without errors', async () => {
  const {page, errors} = await setup(1001,900,false);
  try {
    await page.goto(base);
    await page.waitForSelector('canvas');
    assert.equal(await page.locator('.compact-hive').count(),0);
    await page.getByRole('button',{name:'Hide agents'}).click();
    await page.setViewportSize({width:390,height:844});
    await page.waitForSelector('.agents-panel');
    assert.equal(await page.locator('#agent-sidebar').isVisible(),false);
    assert.equal(await page.locator('canvas').count(),0);
    await page.setViewportSize({width:1440,height:900});
    await page.waitForSelector('canvas');
    assert.equal(await page.locator('.compact-hive').count(),0);
    await page.waitForFunction(()=>!!window.__hive);
    assert.equal(await page.locator('#agent-sidebar').isVisible(),false);
    assert.equal(await page.locator('canvas').count(),1);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

test('home-screen app gets a reload button; a browser tab does not', async () => {
  const { page, errors } = await setup(390, 844);
  try {
    await page.goto(base);
    await page.waitForSelector('.stage');
    assert.equal(await page.locator('header.top .reload').count(), 0);
    // iOS marks a page opened from the home screen with navigator.standalone.
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.reload();
    await page.waitForSelector('.stage');
    await fit(page);
    await page.evaluate(() => { window.beforeReload = true; });
    await page.locator('header.top .reload').click();
    await page.waitForSelector('.stage');
    assert.equal(await page.evaluate(() => window.beforeReload), undefined);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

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
    assert.match(await chip.textContent(), /stoat\s+The pinned plan: - step one - step two/);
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

for (const [width, height] of [[320,568], [390,844], [430,932], [844,390]]) {
  test(`mobile focused chat gives messages most of the screen at ${width}x${height}`, async () => {
    const { page, state, errors } = await setup(width, height);
    state.messages.push({ id: 3, sender: names[1], recipient: 'owner', content: 'A long agent handle should leave room for messages.', ts: state.now, status: 'delivered' });
    try {
      await page.goto(base + `#/agent/${names[1]}`);
      await page.getByRole('button', { name: 'Focus conversation', exact: true }).first().tap();
      const chat = page.locator('.thread.focused');
      const history = await chat.locator('.msgs').boundingBox();
      const header = await chat.locator('.thread-head').boundingBox();
      const composer = await chat.locator('.composer').boundingBox();
      assert.ok(history.height > height * (width > height ? .7 : .75), `history only ${history.height}/${height}px`);
      assert.ok(header.height <= 56, `header takes ${header.height}px`);
      assert.ok(composer.height <= 80, `empty composer takes ${composer.height}px`);
      assert.ok(Math.abs(composer.y + composer.height - height) <= 1);
      assert.equal(await chat.locator('.composer .context').isVisible(), false);
      assert.equal(await chat.getByRole('button', {name:'+ attach files', exact:true}).isVisible(), false);
      assert.equal(await chat.locator('.focus-key-hint').isVisible(), false);
      assert.equal(await chat.locator('.composer textarea').evaluate(e => document.activeElement === e), false);
      const overflow = await chat.evaluate(e => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight);
      assert.equal(overflow, false);
      for (let i = 0; i < 5; i++) await chat.getByRole('button', {name:'Larger text'}).tap();
      await chat.locator('textarea').fill('Hi');
      const input = await chat.locator('textarea').evaluate(e => ({
        font: getComputedStyle(e).fontSize, height: e.clientHeight, content: e.scrollHeight,
      }));
      assert.equal(input.font, '26px');
      assert.ok(input.content <= input.height + 1, 'large text is clipped inside the composer');
      await chat.getByRole('button', { name: 'Close focused conversation' }).tap();
      assert.equal(await page.locator('.thread.focused').count(), 0);
      assert.equal(await page.locator('.thread .composer .context').first().isVisible(), true);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('focused mobile chat keeps attachments, context, drafts and send accessible', async () => {
  const { page, errors } = await setup(390,844);
  const sent = [];
  await page.route('**/attachments', r => r.fulfill({json:{name:file}}));
  await page.route('**/owner/send', async r => {
    sent.push(r.request().postDataJSON());
    await r.fulfill({json:{ok:true,status:'delivered',message_id:3}});
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const draft = page.locator('.thread .composer textarea').first();
    await draft.fill('Keep this draft when focusing.');
    await page.getByRole('button', {name:'Focus conversation', exact:true}).first().tap();
    const chat = page.locator('.thread.focused');
    const composer = chat.locator('.composer');
    assert.equal(await composer.locator('textarea').inputValue(), 'Keep this draft when focusing.');
    const options = composer.getByRole('button', {name:'Message options'});
    await options.tap();
    assert.equal(await options.getAttribute('aria-expanded'), 'true');
    assert.equal(await composer.getByRole('button', {name:'+ attach files', exact:true}).isVisible(), true);
    await composer.getByRole('textbox', {name:'Optional context tag'}).fill('mobile-review');
    await composer.locator('input[type=file]').setInputFiles({name:'review.txt',mimeType:'text/plain',buffer:Buffer.from('chat layout')});
    await composer.getByRole('button', {name:/Remove/}).waitFor();
    await options.tap();
    assert.equal(await composer.getByRole('button', {name:/Remove/}).isVisible(), true);
    await composer.getByRole('button', {name:'send', exact:true}).tap();
    await composer.getByRole('status').filter({hasText:'delivered'}).waitFor();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].content, 'Keep this draft when focusing.');
    assert.equal(sent[0].context, 'mobile-review');
    assert.deepEqual(sent[0].attachments, [file]);
    assert.equal(await composer.locator('textarea').inputValue(), '');
    assert.equal(await options.getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('mobile focused composer follows a resized and panned visual viewport', async () => {
  const { page, errors } = await setup(390,844);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByRole('button', {name:'Focus conversation', exact:true}).first().tap();
    await page.locator('.thread.focused textarea').fill('Typing with the keyboard open');
    // Model the viewport events iOS emits when its software keyboard opens.
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, 'height', {configurable:true, value:420});
      Object.defineProperty(visualViewport, 'offsetTop', {configurable:true, value:24});
      visualViewport.dispatchEvent(new Event('resize'));
      visualViewport.dispatchEvent(new Event('scroll'));
    });
    const chat = await page.locator('.thread.focused').boundingBox();
    const composer = await page.locator('.thread.focused .composer').boundingBox();
    assert.equal(chat.y, 24);
    assert.equal(chat.height, 420);
    assert.ok(Math.abs(composer.y + composer.height - 444) <= 1);
    assert.ok((await page.locator('.thread.focused .msgs').boundingBox()).height > 250);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('desktop: the roster runs to the top and the header stops at its edge', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.roster-drawer.is-open');
    const roster = await page.locator('.roster-drawer').boundingBox();
    const header = await page.locator('header.top').boundingBox();
    assert.ok(roster.y <= 1);
    assert.ok(header.x + header.width <= roster.x + 1);
    // Keep the sidebar control in the header while the drawer is open and closed.
    const toggle = page.locator('.roster-toggle');
    assert.equal(await toggle.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Hide agents' }).click();
    await page.waitForSelector('.roster-toggle[aria-expanded="false"]');
    assert.equal(await toggle.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await toggle.click();
    await page.waitForSelector('.roster-drawer.is-open');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('desktop: the header sidebar toggle does not overlap conversation controls', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread-focus-toggle');
    const toggle = page.locator('.roster-toggle');
    const controls = page.locator('.thread-focus-toggle, .thread-focus[aria-label="Search conversation"]');
    const toggleBox = await toggle.boundingBox();
    const controlBoxes = await controls.evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()));
    for (const control of controlBoxes) {
      const overlaps = !(toggleBox.x + toggleBox.width <= control.x || control.x + control.width <= toggleBox.x
        || toggleBox.y + toggleBox.height <= control.y || control.y + control.height <= toggleBox.y);
      assert.equal(overlaps, false, '.roster-toggle overlaps a conversation control');
    }
    // The header button is in flow, not fixed, so it stays left of the sidebar.
    const header = await page.locator('header.top').boundingBox();
    assert.ok(toggleBox.x >= header.x && toggleBox.x + toggleBox.width <= header.x + header.width);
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

test('agent page: sections have headings; status history and the task form start folded', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread');
    const headings = await page.locator('.stage h2').evaluateAll(hs => hs.map(h => h.textContent.trim().split(/\s/)[0].toLowerCase()));
    assert.deepEqual(headings.slice(0, 3), ['status', 'conversations', 'tasks']);
    // Only the newest status shows until the history is opened.
    assert.ok(await page.locator('.doing-box .now').isVisible());
    const past = page.locator('.status-history .past');
    assert.equal(await past.isVisible(), false);
    assert.equal(await page.locator('.status-history > summary').innerText(), '1 earlier update');
    await page.locator('.status-history > summary').click();
    assert.equal(await past.isVisible(), true);
    const form = page.locator('.task-compose-fold .task-composer');
    assert.equal(await form.isVisible(), false);
    await page.locator('.task-compose-fold > summary').click();
    assert.equal(await form.isVisible(), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('team strip and Alt+] / Alt+[ switch teammates, keeping the draft and the cursor', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push(
    { id: 3, sender: 'numbat-claude-opus-karansmbp', recipient: 'stoat', content: 'peer note', ts: state.now, status: 'delivered', attachments: [] });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.team-strip');
    assert.equal(await page.locator('.team-strip .team-mate').count(), 3);
    assert.equal(await page.locator('.team-strip .team-mate.here').innerText().then(t => t.trim().split(/\s/)[0]), 'stoat');
    const box = page.locator('.thread .composer textarea').first();
    await box.fill('draft for stoat');
    await box.focus();
    await page.keyboard.press('Alt+BracketRight');
    await page.waitForFunction(() => location.hash === '#/agent/hoopoe-codex-gpt5-karanslinux');
    // A changed URL can still have the previous agent's focused composer.
    // Wait for the destination page before sending the next shortcut.
    await page.waitForFunction(() => document.querySelector('.fhead .nm')?.textContent.startsWith('hoopoe-codex-gpt5-karanslinux'));
    await page.waitForFunction(() => !!document.activeElement?.closest('.thread .composer'));
    await page.keyboard.press('Alt+BracketLeft');
    await page.waitForFunction(() => location.hash === '#/agent/stoat');
    await page.waitForFunction(() => document.querySelector('.thread .composer textarea')?.value === 'draft for stoat');
    // A conversation between two agents links to the other agent's page.
    await page.getByRole('button', {name:'Show agent chats', exact:true}).click();
    await page.locator('.thread-goto').click();
    await page.waitForFunction(() => location.hash === '#/agent/numbat-claude-opus-karansmbp');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [width, touch] of [[390, true], [1500, false]]) {
  test(`the agent page shows the harness's context figure, escalating when full, at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, touch);
    const stoat = state.recipients.find(r => r.user_id === 'stoat');
    const chip = page.locator('.fhead .ctx-use');
    try {
      assert.ok(stoat.pane_alive);
      await page.goto(base + '#/agent/stoat');
      await page.waitForSelector('.fhead');
      assert.equal(await chip.count(), 0);  // the harness shows no figure: say nothing
      const read = async context => {
        stoat.activity.context = context;
        await page.reload();
        await page.waitForSelector('.fhead');
      };
      const color = () => chip.evaluate(e => getComputedStyle(e).color);
      await read({ percent: 55, window: null });
      await chip.waitFor();
      assert.equal((await chip.innerText()).trim(), 'context 55%');
      assert.match(await chip.getAttribute('title'), /55% full/);
      const normal = await color();
      await read({ percent: 13.1, window: '1.0M' });
      assert.equal((await chip.innerText()).trim(), 'context 13.1%');
      assert.match(await chip.getAttribute('title'), /1\.0M-token window/);
      await read({ percent: 78, window: null });
      const warn = await color();
      await read({ percent: 95, window: null });
      const critical = await color();
      assert.equal(new Set([normal, warn, critical]).size, 3);
      assert.ok(await chip.evaluate(e => e.classList.contains('critical')));
      await read({ percent: null, window: '131K' });
      assert.equal((await chip.innerText()).trim(), 'context ?');
      // A stopped agent keeps no figure.
      const gone = state.recipients.find(r => r.pane_alive === false);
      gone.activity = { status: 'stopped', context: { percent: 40, window: null } };
      await page.goto(base + `#/agent/${gone.user_id}`);
      await page.waitForSelector('.fhead');
      assert.equal(await chip.count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('Alt+H goes back to the overview from any page, keeping the draft', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    const box = page.locator('.thread .composer textarea').first();
    await box.fill('draft for stoat');
    await box.focus();
    await page.keyboard.press('Alt+KeyH');
    await page.waitForFunction(() => location.hash === '#/');
    await page.waitForSelector('.harness-legend');
    await page.goto(base + '#/agent/stoat');
    await page.waitForFunction(() => document.querySelector('.thread .composer textarea')?.value === 'draft for stoat');
    await page.goto(base + '#/chats');
    await page.waitForSelector('nav.views a.on');
    await page.keyboard.press('Alt+KeyH');
    await page.waitForFunction(() => location.hash === '#/');
    // An open agent switcher keeps its keys.
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread .composer textarea');
    await page.keyboard.press('Control+KeyK');
    await page.waitForSelector('.quick-switch[open]');
    await page.keyboard.press('Alt+KeyH');
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
    assert.equal(await page.locator('nav.views a[href="#/"]').getAttribute('title'), 'Overview (Alt+H)');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

const focusedTitle = page => page.evaluate(() => document.activeElement?.classList.contains('task-title')
  && document.activeElement.getBoundingClientRect().height > 0);

for (const [width, touch] of [[390, true], [1500, false]]) {
  test(`Alt+T focuses the create-task box from the overview, an agent page, chats and a tab at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, touch);
    state.tabs = ['usage'];
    await page.route('**/tabs/usage/', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>AI Usage</title><input id=q>' }));
    try {
      await page.goto(base + '#/');
      await page.waitForSelector('.task-composer');
      await page.keyboard.press('Alt+KeyT');
      await page.waitForFunction(() => document.activeElement?.classList.contains('task-title'));
      assert.ok(await focusedTitle(page));
      // From the reply box on an agent page: that agent's folded box opens.
      await page.goto(base + '#/agent/stoat');
      const reply = page.locator('.thread .composer textarea').first();
      await reply.fill('half-written reply');
      await reply.focus();
      await page.keyboard.press('Alt+KeyT');
      await page.waitForFunction(() => document.activeElement?.classList.contains('task-title'));
      assert.ok(await focusedTitle(page));
      assert.equal(await page.locator('details.task-compose-fold').evaluate(d => d.open), true);
      assert.equal(await reply.inputValue(), 'half-written reply');
      // Pages without a box go to the overview first.
      await page.goto(base + '#/chats');
      await page.waitForSelector('nav.views a.on');
      await page.keyboard.press('Alt+KeyT');
      await page.waitForFunction(() => location.hash === '#/');
      await page.waitForFunction(() => document.activeElement?.classList.contains('task-title'));
      assert.ok(await focusedTitle(page));
      // From inside a tab's page.
      await page.goto(base + '#/tab/usage');
      await page.frameLocator('iframe.tab-frame').locator('#q').click();
      await page.keyboard.press('Alt+KeyT');
      await page.waitForFunction(() => location.hash === '#/');
      await page.waitForFunction(() => document.activeElement?.classList.contains('task-title'));
      // An open agent switcher keeps its keys.
      await page.keyboard.press('Control+KeyK');
      await page.waitForSelector('.quick-switch[open]');
      await page.keyboard.press('Alt+KeyT');
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('task-title')), false);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('a tab from AGENT_SWARM_TABS shows its page and passes shortcuts up', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.tabs = ['usage'];
  await page.route('**/tabs/usage/', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>AI Usage</title><h1>AI usage</h1><input id=q>' }));
  try {
    await page.goto(base + '#/');
    await page.locator('nav.views a', { hasText: 'usage' }).click();
    await page.waitForFunction(() => location.hash === '#/tab/usage');
    assert.equal(await page.locator('nav.views a.on').textContent(), 'usage');
    const frame = page.frameLocator('iframe.tab-frame');
    assert.equal(await frame.locator('h1').innerText(), 'AI usage');
    assert.ok(await page.locator('iframe.tab-frame').evaluate(e => e.getBoundingClientRect().height >= 480));
    // Alt+H typed inside the page still goes home.
    await frame.locator('#q').click();
    await page.keyboard.press('Alt+KeyH');
    await page.waitForFunction(() => location.hash === '#/');
    // A tab the hub no longer lists explains where tabs come from.
    await page.goto(base + '#/tab/gone');
    await page.waitForSelector('text=AGENT_SWARM_TABS');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});


for (const width of [390, 1500]) {
  test(`configured Usage and PR tabs follow built-ins and load their own pages at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    state.tabs = ['usage', 'prs'];
    const loads = [];
    await page.route('**/tabs/*/**', async route => {
      const path = new URL(route.request().url()).pathname;
      loads.push(path);
      const name = path.split('/')[2];
      if (path.endsWith('api/data')) return route.fulfill({json: {name}});
      if (path.endsWith('style.css')) return route.fulfill({contentType:'text/css',body:'h1 { color: rgb(1, 2, 3); }'});
      return route.fulfill({contentType:'text/html',body:`<!doctype html><link rel="stylesheet" href="style.css"><h1>${name}</h1><output></output><input id=q><script>fetch('api/data').then(r=>r.json()).then(d=>document.querySelector('output').textContent=d.name)</script>`});
    });
    try {
      await page.goto(base + '#/');
      // The first assertion reads the nav as soon as it exists; without this
      // wait a loaded machine can read it a beat before the tabs render.
      await page.waitForSelector('nav.views a[href="#/tab/usage"]');
      // The agent tab (latest owner conversation) sits between overview and chats.
      assert.deepEqual(await page.locator('nav.views a:not(.agent-view-tab)').allTextContents(), ['overview', 'chats', 'task history', 'boards', 'usage', 'prs']);
      assert.equal(await page.locator('nav.views a').nth(1).getAttribute('class'), 'agent-view-tab ');
      for (const name of ['usage', 'prs']) {
        await page.locator(`nav.views a[href="#/tab/${name}"]`).click();
        const frame = page.frameLocator('iframe.tab-frame');
        await frame.locator('output').filter({hasText:name}).waitFor();
        assert.equal(await frame.locator('h1').innerText(), name);
        assert.equal(await frame.locator('h1').evaluate(e=>getComputedStyle(e).color), 'rgb(1, 2, 3)');
        assert.equal(await page.locator('.tab-bar a').getAttribute('href'), `/tabs/${name}/`);
        assert.ok(loads.includes(`/tabs/${name}/api/data`));
        assert.ok(loads.includes(`/tabs/${name}/style.css`));
      }
      await page.reload();
      await page.frameLocator('iframe.tab-frame').getByRole('heading', {name:'prs',exact:true}).waitFor();
      assert.equal(await page.locator('nav.views a.on').textContent(), 'prs');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth), width);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('Ctrl+Shift+[ / ] step through the header views, including extra tabs', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.tabs = ['usage'];
  await page.route('**/tabs/usage/', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><input id=q>' }));
  try {
    await page.goto(base + '#/agent/stoat');
    const box = page.locator('.thread .composer textarea').first();
    await box.focus();
    const go = async (key, hash) => {
      await page.keyboard.press(key);
      await page.waitForFunction(h => location.hash === h, hash);
    };
    await go('Control+Shift+BracketRight', '#/chats');
    await go('Control+Shift+BracketRight', '#/tasks');
    await go('Control+Shift+BracketRight', '#/board');
    await go('Control+Shift+BracketRight', '#/tab/usage');
    // From inside the tab's page too.
    await page.frameLocator('iframe.tab-frame').locator('#q').click();
    await go('Control+Shift+BracketRight', '#/');
    await go('Control+Shift+BracketRight', '#/agent/stoat');
    await go('Control+Shift+BracketLeft', '#/');
    await go('Control+Shift+BracketLeft', '#/tab/usage');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('agent tab returns to the conversation with its draft and scroll, and survives reload', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push(...Array.from({length: 45}, (_, i) => ({
    id: i + 3, sender: 'stoat', recipient: 'owner', ts: now + i + 1,
    status: 'delivered', content: `Sample reply ${i + 1}`,
  })));
  const tab = page.locator('nav.views .agent-view-tab');
  const draft = page.locator('.thread .composer textarea').first();
  const messages = page.locator('.thread .msgs').first();
  const tasks = page.locator('nav.views a[href="#/tasks"]');
  try {
    await page.goto(base + '#/agent/stoat?m=15');
    await draft.fill('unsent draft');
    await messages.evaluate(el => { el.scrollTop = 500; });
    await page.waitForFunction(() => document.querySelector('.thread .msgs')?.scrollTop === 500);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await tab.getAttribute('href'), '#/agent/stoat');
    assert.equal(await tab.getAttribute('aria-current'), 'page');
    await tasks.click();
    await tab.click();
    assert.equal(await draft.inputValue(), 'unsent draft');
    assert.ok(Math.abs(await messages.evaluate(el => el.scrollTop) - 500) <= 2);
    await tasks.click();
    state.history = [...state.messages, { id: 48, sender: 'stoat', recipient: 'owner', ts: now + 60,
      status: 'delivered', content: 'A reply arrived while you were away.' }];
    await tab.click();
    await page.getByText('A reply arrived while you were away.').waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector('.thread .msgs');
      return el && el.scrollHeight - el.clientHeight - el.scrollTop < 8;
    });
    assert.equal(await draft.inputValue(), 'unsent draft');
    await tasks.click();
    await page.reload();
    await tab.click();
    assert.equal(await draft.inputValue(), 'unsent draft');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('before any agent page is opened, the agent tab offers the latest owner conversation', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const tab = page.locator('nav.views .agent-view-tab');
  const top = Math.max(...state.messages.map(m => m.id)) + 1;
  state.messages.push({ id: top, sender: 'owner', recipient: 'stoat', ts: now + 500,
    status: 'delivered', content: 'latest owner message' });
  try {
    await page.goto(base + '#/');
    await page.evaluate(() => localStorage.removeItem('swarm-last-agent'));
    await page.reload();
    await tab.waitFor();
    assert.equal(await tab.getAttribute('href'), '#/agent/stoat');
    assert.equal(await tab.getAttribute('aria-current'), null);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('390px agent tab fits and never points at a retired or unknown saved handle', async () => {
  const { page, state, errors } = await setup(390, 844);
  const user = names[1];
  const tab = page.locator('nav.views .agent-view-tab');
  try {
    await page.goto(base + '#/agent/' + user);
    await tab.waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.ok(await tab.locator('.agent-view-label').evaluate(el => el.scrollWidth > el.clientWidth));
    await page.locator('nav.views a[href="#/tasks"]').click();
    state.retired_agents = [{ original_id: user, archive_id: 'archive-id', retired_at: now }];
    // Even if the same handle was reclaimed before the next poll, it is a new conversation.
    await page.reload();
    await page.locator('.history').waitFor();
    // It may fall back to the latest conversation, but never to the retired agent.
    const href = async () => (await tab.count()) ? tab.getAttribute('href') : null;
    assert.notEqual(await href(), '#/agent/' + user);
    await page.evaluate(() => localStorage.setItem('swarm-last-agent',
      JSON.stringify({ user: 'unknown-agent', retirement: '' })));
    await page.reload();
    await page.locator('.history').waitFor();
    assert.notEqual(await href(), '#/agent/unknown-agent');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('offline agents show per team and can be retired, there or from their page', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const ghost = { user_id: 'old-ghost', node: 'karans-linux', flavor: 'claude', pane_alive: false, team_id: 1, registered_at: state.now - 9000, summaries: [] };
  state.recipients.push(ghost);
  const asked = [];
  await page.route('**/recipients/retire', async r => {
    const ids = r.request().postDataJSON().user_ids;
    asked.push(ids);
    state.recipients = state.recipients.filter(x => !ids.includes(x.user_id));
    await r.fulfill({ json: { ok: true, retired: ids, kept_live: [], unknown: [] } });
  });
  await page.route('**/agents/stopped-agent/retire', async r => {
    asked.push(['stopped-agent']);
    state.recipients = state.recipients.filter(x => x.user_id !== 'stopped-agent');
    state.retired_agents = [{ original_id: 'stopped-agent', archive_id: 'archive-id',
      retired_at: Date.UTC(2026, 10, 22) / 1000 }];
    await r.fulfill({ json: { ok: true, archive_id: 'archive-id', reopened_tasks: [] } });
  });
  try {
    await page.goto(base + '#/');
    const team = page.locator('#agent-sidebar .team-bees-group', { hasText: 'agent-swarm' });
    await team.locator('.team-bees-offline', { hasText: '1 offline: old-ghost' }).waitFor();
    await team.locator('button.retire').click();
    const question = await answer(page);
    await page.locator('#agent-sidebar .team-bees-offline', { hasText: 'old-ghost' }).waitFor({ state: 'detached' });
    assert.deepEqual(asked, [['old-ghost']]);
    assert.match(question, /Retire old-ghost\? It leaves the dashboard and its team\. History is archived, unfinished tasks are reopened, and the names can be used again\./);
    // A stopped agent's own page offers retire instead of stop.
    await page.goto(base + '#/agent/stopped-agent');
    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    await page.locator('.fhead button.retire', { hasText: 'retire agent' }).click();
    await answer(page);
    await page.getByRole('heading', { name: 'stopped-agent (retired Nov 22)' }).waitFor();
    assert.equal(await page.locator('.stage .composer').count(), 0);
    await page.reload();
    await page.getByRole('heading', { name: 'stopped-agent (retired Nov 22)' }).waitFor();
    assert.deepEqual(asked[1], ['stopped-agent']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a stopped agent can be resumed from its page', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const asked = [];
  await page.route('**/agents/*/resume', async r => {
    asked.push(r.request().url());
    if (asked.length === 1) return r.fulfill({ status: 409, json: { detail: { error: 'the hub does not know which folder stopped-agent ran in' } } });
    state.recipients.find(x => x.user_id === 'stopped-agent').pane_alive = true;
    await r.fulfill({ json: { ok: true, user_id: 'stopped-agent', pane_label: 'agents:7.0', cwd: '/home/k/agents', launch: 'ok' } });
  });
  try {
    await page.goto(base + '#/agent/stopped-agent');
    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    const resume = page.locator('.fhead').getByRole('button', { name: 'resume agent', exact: true });
    await resume.click();
    await page.getByText('Could not resume: the hub does not know which folder stopped-agent ran in', { exact: true }).waitFor();
    await resume.click();
    // Running again: the page offers stop, not resume.
    await page.locator('.fhead .stop-agent').waitFor();
    assert.equal(await resume.count(), 0);
    assert.equal(asked.length, 2);
    assert.match(asked[0], /\/agents\/stopped-agent\/resume$/);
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


for (const width of [390, 1500]) {
  test(`agent detail at ${width}px reveals peer chats only on request and keeps the owner draft`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    state.messages.push(
      {id:70,sender:'stoat',recipient:'ferret',content:'peer conversation',ts:state.now,status:'delivered'},
      {id:71,sender:'stoat',recipient:'stoat',content:'private reminder',ts:state.now,status:'delivered'});
    try {
      await page.goto(base + '#/agent/stoat');
      const show = page.getByRole('button', {name:'Show agent chats',exact:true});
      await show.waitFor();
      assert.equal(await show.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('.thread').count(), 1);
      assert.equal(await page.locator('.thread-goto').count(), 0);
      const draft = page.locator('.thread .composer textarea');
      await draft.fill('keep my draft');
      const owner = await page.locator('.thread').evaluate(e => { e.dataset.ownerLifetime='kept'; return true; });
      assert.ok(owner);
      await show.click();
      const hide = page.getByRole('button', {name:'Hide agent chats',exact:true});
      assert.equal(await hide.getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('.thread').count(), 3);
      assert.equal(await page.locator('.thread-goto').count(), 1);
      assert.equal(await draft.inputValue(), 'keep my draft');
      assert.equal(await page.locator('.thread').first().getAttribute('data-owner-lifetime'), 'kept');
      await hide.click();
      assert.equal(await page.locator('.thread').count(), 1);
      assert.equal(await draft.inputValue(), 'keep my draft');
      // Polling in more peer traffic must not reopen it.
      state.messages.push({id:72,sender:'tapir',recipient:'stoat',content:'new peer',ts:state.now+1,status:'delivered'});
      await page.waitForFunction(() => document.querySelector('.agent-chats-toggle').textContent.includes('3'));
      assert.equal(await page.locator('.thread').count(), 1);
      assert.equal(await show.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth), width);
      // Reload and another agent's page both start hidden again.
      await page.reload();
      await page.getByRole('button', {name:'Show agent chats',exact:true}).waitFor();
      assert.equal(await page.locator('.thread').count(), 1);
      await page.getByRole('button', {name:'Show agent chats',exact:true}).click();
      await page.goto(base + '#/agent/ferret');
      await page.getByRole('button', {name:'Show agent chats',exact:true}).waitFor();
      assert.equal(await page.locator('.thread').count(), 1);
      assert.equal(await page.locator('.composer textarea').count(), 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('agent detail orders peer threads by latest timestamp and id, then promotes new activity', async () => {
  const { page, state, errors } = await setup(390, 900);
  const now = Math.floor(state.now);
  state.messages.push(
    {id:73, sender:'stoat', recipient:'ferret', content:'older timestamp', ts:now-120, status:'delivered'},
    {id:71, sender:'stoat', recipient:'tapir', content:'lower tie id', ts:now-60, status:'delivered'},
    {id:72, sender:'jerboa', recipient:'stoat', content:'higher tie id', ts:now-60, status:'delivered'});
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByRole('button', {name:'Show agent chats', exact:true}).click();
    const headers = page.locator('#agent-chats-stoat .thread-toggle');
    const order = () => headers.locator('.thread-participants').allTextContents()
      .then(names => names.map(name => name.replace('stoat', '').replace('⇄', '').trim()));
    assert.deepEqual(await order(), ['jerboa', 'tapir', 'ferret']);
    assert.equal(await headers.first().locator('time').getAttribute('datetime'), new Date((now-60)*1000).toISOString());
    assert.match(await headers.first().locator('.n').innerText(), /1 msg · .+/);
    const ferret = headers.filter({hasText:'ferret'});
    await ferret.click();
    state.messages.push({id:74, sender:'ferret', recipient:'stoat', content:'newest now', ts:now, status:'delivered'});
    await headers.first().filter({hasText:'ferret'}).waitFor();
    assert.deepEqual(await order(), ['ferret', 'jerboa', 'tapir']);
    assert.equal(await ferret.getAttribute('aria-expanded'), 'true');
    assert.equal(await ferret.locator('time').getAttribute('datetime'), new Date(now*1000).toISOString());
    assert.match(await ferret.locator('.n').innerText(), /2 msgs · .+/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("between two agents, the page's agent sits on the right", async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const peer = 'numbat-claude-opus-karansmbp';
  state.messages.push(
    { id: 70, sender: 'stoat', recipient: peer, content: 'from stoat', ts: state.now, status: 'delivered', attachments: [] },
    { id: 71, sender: peer, recipient: 'stoat', content: 'from numbat', ts: state.now, status: 'delivered', attachments: [] },
    { id: 72, sender: 'stoat', recipient: 'stoat', content: 'note to self', ts: state.now, status: 'delivered', attachments: [] },
    { id: 73, sender: 'hub', recipient: 'stoat', context: 'digest', content: 'Since your last digest: 1 new message(s).', ts: state.now, status: 'delivered', attachments: [] });
  const sides = () => page.locator('.thread .msg').evaluateAll(els => Object.fromEntries(
    els.map(e => [e.querySelector('.md')?.textContent.trim(), e.classList.contains('right')])));
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByRole('button', {name:'Show agent chats', exact:true}).click();
    await page.locator('.thread').filter({ has: page.locator('.thread-goto') }).locator('.thread-toggle').click();
    await page.locator('.thread .msg .md').getByText('from stoat', { exact: true }).waitFor();
    let s = await sides();
    assert.equal(s['from stoat'], true);
    assert.equal(s['from numbat'], false);
    // A thread with itself, or with the hub (supervisor nudges), has no agent page to open.
    assert.equal(await page.locator('.thread-goto').count(), 1);
    await page.goto(base + '#/agent/' + peer);
    await page.getByRole('button', {name:'Show agent chats', exact:true}).click();
    await page.locator('.thread').filter({ has: page.locator('.thread-goto') }).locator('.thread-toggle').click();
    await page.locator('.thread .msg .md').getByText('from stoat', { exact: true }).waitFor();
    s = await sides();
    assert.equal(s['from numbat'], true);
    assert.equal(s['from stoat'], false);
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

test('two quick Alt+] presses step two teammates', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.team-strip');
    // Back to back, with no settle in between: the second press used to land
    // while the agent page was remounting and its key listener was detached,
    // so it was dropped (#542). Do not add a wait here; it would hide that.
    await page.keyboard.press('Alt+BracketRight');
    await page.keyboard.press('Alt+BracketRight');
    await page.waitForFunction(() => location.hash === '#/agent/numbat-claude-opus-karansmbp');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => location.hash), '#/agent/numbat-claude-opus-karansmbp');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('chats tab lists owner conversations newest first and searches them', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push(
    { id: 80, sender: 'owner', recipient: 'tapir', content: 'what about the zephyr reducers?', ts: state.now + 5, status: 'delivered', attachments: [] },
    { id: 81, sender: 'tapir', recipient: 'stoat', content: 'peer only', ts: state.now + 6, status: 'delivered', attachments: [] });
  try {
    await page.goto(base + '#/chats');
    await page.waitForSelector('.chat-row');
    const who = () => page.locator('.chat-who').evaluateAll(els => els.map(e => e.childNodes[0].textContent.trim()));
    assert.deepEqual(await who(), ['tapir', 'stoat']);
    await page.locator('.chats-search').fill('Zephyr');
    await page.waitForFunction(() => document.querySelectorAll('.chat-row').length === 1);
    assert.deepEqual(await who(), ['tapir']);
    assert.equal(await page.evaluate(() => location.hash), '#/chats?q=Zephyr');
    // A search match opens the conversation at that message; the plain row
    // opens the end of it.
    await page.locator('.chat-row').click();
    await page.waitForFunction(() => location.hash === '#/agent/tapir?m=80');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});


for (const width of [390, 1500]) {
  test(`dragging sidebar teams persists their order at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    state.teams[0].name = 'payments';
    state.recipients.find(r => r.user_id === 'numbat-claude-opus-karansmbp').team_id = 2;
    state.teams.push({ id: 2, name: 'research', queen: 'numbat-claude-opus-karansmbp', members: ['numbat-claude-opus-karansmbp'] });
    const reorders = [];
    await page.route('**/teams/reorder', route => {
      const body = route.request().postDataJSON();
      reorders.push(body);
      state.teams = body.order.map(id => state.teams.find(t => t.id === id));
      return route.fulfill({ json: { ok: true, teams: state.teams } });
    });
    try {
      await page.goto(base + '#/');
      const scope = width < 500 ? '.hive-panel' : '#agent-sidebar';
      await page.waitForSelector(`${scope} .team-bees-group`);
      const names = async () => (await page.locator(`${scope} .team-bees-group[data-team-id] .team-bees-name`).allInnerTexts()).map(x => x.toLowerCase());
      assert.deepEqual(await names(), ['payments', 'research']);
      const target = page.locator(`${scope} [data-team-id="2"]`);
      const source = page.locator(`${scope} [data-team-id="1"]`);
      const handle = source.locator('.team-bees-drag');
      // Hovering waits for the grip to stop moving; measure only after that.
      await handle.hover();
      const targetBox = await target.boundingBox();
      const handleBox = await handle.boundingBox();
      const reordered = page.waitForResponse(response => response.url().includes('/teams/reorder') && response.request().method() === 'POST');
      await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(handleBox.x + handleBox.width / 2, targetBox.y + targetBox.height + 3, { steps: 5 });
      await page.mouse.up();
      await reordered;
      assert.deepEqual(reorders, [{ order: [2, 1] }]);
      await page.waitForFunction(() => [...document.querySelectorAll('.team-bees-group .team-bees-name')]
        .map(e => e.innerText.toLowerCase()).slice(0, 2).join('|') === 'research|payments');
      assert.deepEqual(await names(), ['research', 'payments']);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('dragging a team down one place lands it just below its neighbour', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.teams[0].name = 'payments';
  for (const [id, name] of [[2, 'research'], [3, 'ops']]) state.teams.push({ id, name, queen: null, members: [] });
  const reorders = [];
  await page.route('**/teams/reorder', route => {
    const body = route.request().postDataJSON();
    reorders.push(body);
    state.teams = body.order.map(id => state.teams.find(t => t.id === id));
    return route.fulfill({ json: { ok: true, teams: state.teams } });
  });
  try {
    await page.goto(base + '#/');
    const scope = '#agent-sidebar';
    await page.waitForSelector(`${scope} .team-bees-group[data-team-id="3"]`);
    const grip = page.locator(`${scope} [data-team-id="1"] .team-bees-drag`);
    await grip.hover();  // waits for the grip to stop moving
    const handle = await grip.boundingBox();
    const middle = await page.locator(`${scope} [data-team-id="2"]`).boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    // Just past the middle of "research", above "ops".
    await page.mouse.move(handle.x + handle.width / 2, middle.y + middle.height * .75, { steps: 5 });
    await page.locator(`${scope} [data-team-id="3"].reorder-before`).waitFor();
    const reordered = page.waitForResponse(r => r.url().includes('/teams/reorder'));
    await page.mouse.up();
    await reordered;
    assert.deepEqual(reorders, [{ order: [2, 1, 3] }]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('desktop: long team and queen names stay within the title row above the controls', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.teams[0].name = 'A VERY LONG TEAM NAME THAT SHOULD ELLIPSIZE IN THE SIDEBAR';
  state.teams[0].queen = 'a-very-long-queen-name-that-should-also-ellipsize';
  try {
    await page.goto(base + '#/');
    const team = page.locator('#agent-sidebar .team-bees-group[data-team-id="1"]');
    await team.waitFor();
    const summary = team.locator('> summary');
    const box = await summary.boundingBox();
    const title = await summary.locator('.team-bees-title').boundingBox();
    const actions = await summary.locator('.team-bees-actions').boundingBox();
    assert.ok(title.y + title.height <= actions.y, 'team title and controls overlap');
    assert.ok(box.height <= 76, `team header is ${box.height}px high`);
    const children = await summary.evaluate(el => [...el.children].map(child => child.getBoundingClientRect().toJSON()));
    assert.ok(children.every(rect => rect.right <= box.x + box.width + 1), 'a header control overflows the row');
    const handle = team.locator('.team-bees-drag');
    assert.ok((await handle.boundingBox()).width <= 24, 'desktop reorder handle is too wide');
    assert.ok((await handle.boundingBox()).height >= 43.5, 'desktop reorder handle is clickable');
    const aligned = await summary.locator('.team-bees-actions').evaluate(row => {
      const controls = Array.from(row.children, el => el.getBoundingClientRect());
      return controls.length === 3 && controls[0].left === row.getBoundingClientRect().left
        && controls.every(r => r.y === controls[0].y && r.height === controls[0].height);
    });
    assert.ok(aligned, 'all three actions share a left-aligned row and equal height');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const width of [320, 1500]) {
  test(`queen chats at ${width}px filter current leads, search history, and survive reload`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    state.teams.push(
      { id: 2, name: 'research', queen: 'tapir', members: ['tapir'] },
      { id: 3, name: 'another team', queen: 'stoat', members: ['stoat'] },
      { id: 4, name: 'leaderless', queen: null, members: ['ferret'] });
    state.recipients.find(a => a.user_id === 'tapir').pane_alive = false;
    state.messages.push({ id: 80, sender: 'owner', recipient: 'ferret', content: 'member conversation', ts: state.now + 10, status: 'delivered', attachments: [] });
    const history = { id: 81, sender: 'tapir', recipient: 'owner', content: 'Zephyr research report', ts: state.now - 100, status: 'delivered', attachments: [] };
    state.ownerHistory = [history];
    const who = () => page.locator('.chat-who').evaluateAll(els => els.map(e => e.childNodes[0].textContent.trim()));
    try {
      await page.goto(base + '#/chats');
      const switches = page.getByRole('group', { name: 'Which chats' });
      // Read the switch buttons only once they exist: a loaded machine can
      // otherwise snapshot the page mid-render.
      await switches.getByRole('button').first().waitFor();
      assert.deepEqual(await switches.getByRole('button').allTextContents(), ['with you', 'you and queens', 'between agents']);
      const buttons = await switches.getByRole('button').evaluateAll(bs => bs.map(b => {
        const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, height: r.height };
      }));
      assert.ok(buttons.every(b => b.y === buttons[0].y));
      assert.ok(buttons[0].x < buttons[1].x && buttons[1].x < buttons[2].x);
      if (width < 500) assert.ok(buttons.every(b => b.height >= 44));
      await switches.getByRole('button', { name: 'you and queens', exact: true }).click();
      await page.waitForFunction(() => document.querySelectorAll('.chat-row').length === 2);
      assert.deepEqual(await who(), ['stoat', 'tapir']);
      assert.equal(await page.locator('.chat-row').nth(1).getAttribute('href'), '#/agent/tapir');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await page.getByRole('textbox', { name: 'Search your conversations with queens', exact: true }).fill('Zephyr');
      await page.waitForFunction(() => document.querySelectorAll('.chat-row').length === 1);
      assert.deepEqual(await who(), ['tapir']);
      assert.equal(await page.evaluate(() => location.hash), '#/chats?view=queens&q=Zephyr');
      await page.reload();
      await page.waitForSelector('.chat-row');
      assert.deepEqual(await who(), ['tapir']);
      assert.equal(await page.getByRole('button', { name: 'you and queens', exact: true }).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('.chats-search').inputValue(), 'Zephyr');
      await page.locator('.chats-search').press('Escape');
      assert.equal(await page.evaluate(() => location.hash), '#/chats?view=queens');
      // A new queen replaces the old one on the ordinary state poll, even with history loaded.
      state.teams[1].queen = 'ferret';
      await page.waitForFunction(() => [...document.querySelectorAll('.chat-who')].some(e => e.textContent.includes('ferret')));
      assert.deepEqual(await who(), ['ferret', 'stoat']);
      await switches.getByRole('button', { name: 'with you', exact: true }).click();
      await page.waitForFunction(() => document.querySelectorAll('.chat-row').length === 3);
      assert.deepEqual(await who(), ['ferret', 'stoat', 'tapir']);
      assert.equal(await page.evaluate(() => location.hash), '#/chats');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}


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

// Chats search finds a message by its text. Opening the match has to land on
// that message, not at the end of a conversation that may be hundreds of
// messages long, so the page loads the history around it.
for (const width of [390, 1500]) {
  test(`a chats search match opens at that message with older history loaded: ${width}`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    // A long conversation: the newest history page holds 300 messages, so the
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
      assert.match(await gap.innerText(), /229 messages between #1170 and #1400 are not loaded/);
      assert.equal(await page.locator('.history-gap').count(), 0, 'one marker, not two, when the hole is inside a thread');
      await gap.getByRole('button', { name: 'load them' }).click();
      await page.waitForFunction(() => !document.querySelector('.msg-gap'));
      assert.equal(await page.locator('[data-message-id="1200"]').count(), 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('a hole whose edges sit in different conversations is reported above them', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  // The newest page is agent-to-agent talk and the window around the match is
  // the owner thread, so neither thread holds both edges of the hole.
  const hit = { id: 1020, sender: 'stoat', recipient: 'owner', content: 'plover migration census needle', ts: state.now - 6800, status: 'delivered', attachments: [] };
  state.history = Array.from({ length: 700 }, (_, i) => {
    const id = 1000 + i;
    if (id === hit.id) return hit;
    const peer = id >= 1400;
    return {
      id, sender: peer ? (id % 2 ? 'stoat' : 'numbat-claude-opus-karansmbp') : (id % 2 ? 'owner' : 'stoat'),
      recipient: peer ? (id % 2 ? 'numbat-claude-opus-karansmbp' : 'stoat') : (id % 2 ? 'stoat' : 'owner'),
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

test('queen chats show an empty state when no team has a queen', async () => {
  const { page, state, errors } = await setup(390, 844);
  state.teams[0].queen = null;
  try {
    await page.goto(base + '#/chats?view=queens');
    await page.getByText('No conversations with current team queens yet.', { exact: true }).waitFor();
    assert.equal(await page.locator('.chat-row').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'you and queens', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'with you', exact: true }).click();
    await page.waitForSelector('.chat-row');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// The crown is the one marker for a team queen. It belongs wherever an agent
// is listed or picked, and it reads from team data rather than from sort
// order, so a promotion or a cleared queen shows up on the next poll.
for (const width of [390, 1500]) {
  test(`a team queen wears a crown in every list and picker: ${width}`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    const roster = width < 500 ? '.hive-panel' : '#agent-sidebar';
    const numbat = 'numbat-claude-opus-karansmbp';
    // A second team with no queen: the roster says so instead of staying silent.
    state.teams.push({ id: 2, name: 'leaderless', queen: null, members: ['jerboa'] });
    state.recipients.find(r => r.user_id === 'jerboa').team_id = 2;
    const crownCount = (scope) => page.locator(`${scope} .crown:not(.supervisor)`).count();
    const label = (name) => 'stoat · ♛ queen';
    try {
      await page.goto(base + '#/');
      await page.waitForSelector(`${roster} .team-bees`);
      // The roster chip and the team's own header both name the queen.
      assert.equal(await crownCount(`${roster} .team-mate[href="#/agent/stoat"]`), 1);
      assert.equal(await crownCount(`${roster} .team-mate[href="#/agent/${numbat}"]`), 0);
      assert.equal(await page.locator(`${roster} .team-bees-queen`).first().innerText(), '♛ stoat');
      assert.equal(await page.locator(`${roster} .team-bees-queen.none`).innerText(), 'no queen');

      // The tile grid.
      await page.locator(`${roster} .agents-view-switch button`, { hasText: 'tiles' }).click();
      await page.waitForSelector('.bee-tile');
      assert.equal(await crownCount('.bee-tile[href="#/agent/stoat"]'), 1);
      assert.equal(await crownCount(`.bee-tile[href="#/agent/${numbat}"]`), 0);
      await page.locator(`${roster} .agents-view-switch button`, { hasText: 'teams' }).click();

      // The agent switcher, in both its modes.
      await page.locator('.quick-switch-launchers > button').last().click();
      const dialog = page.getByRole('dialog', { name: 'Switch agent' });
      await dialog.waitFor();
      assert.equal(await crownCount('#switch-agent-stoat'), 1);
      assert.match(await dialog.locator('#switch-agent-stoat .crown-word').innerText(), /^queen$/i);
      assert.equal(await crownCount(`#switch-agent-${numbat}`), 0);
      await dialog.getByRole('button', { name: 'close' }).click();
      await page.locator('.quick-switch-launchers > button').first().click();
      const teamsDialog = page.getByRole('dialog', { name: 'Switch team' });
      await teamsDialog.waitFor();
      // A team row names the queen once, in the detail line, not also beside
      // the team name.
      assert.equal(await crownCount('#switch-team-1'), 0);
      assert.match(await teamsDialog.locator('#switch-team-1 small').first().innerText(), /opens stoat · ♛ queen/);
      assert.equal(await teamsDialog.locator('#switch-team-1 .crown-word').count(), 0);
      await teamsDialog.getByRole('button', { name: 'close' }).click();

      // Chat rows: a crown, plus the word "queen" where the row is not already
      // inside the "you and queens" list.
      await page.goto(base + '#/chats');
      await page.waitForSelector('.chat-row');
      assert.equal(await crownCount('.chat-row[href="#/agent/stoat"]'), 1);
      assert.match(await page.locator('.chat-row[href="#/agent/stoat"] .crown-word').innerText(), /^queen$/i);
      await page.getByRole('button', { name: 'you and queens', exact: true }).click();
      await page.waitForSelector('.chat-row');
      assert.equal(await crownCount('.chat-row[href="#/agent/stoat"]'), 1);
      assert.equal(await page.locator('.chat-row .crown-word').count(), 0);

      // The task board: the assignee line and the assignee menus.
      await page.goto(base + '#/');
      const card = page.locator('.col.picked_up .tcard').first();
      await card.waitFor();
      assert.equal(await crownCount('.col.picked_up .tcard .meta'), 1);
      assert.ok((await card.getByRole('combobox', { name: 'Assign task #73' }).locator('option').allTextContents()).includes(label()));
      assert.ok((await page.locator('.task-composer select[aria-label="Task assignee"] option').allTextContents()).some(t => t.startsWith(label())));

      // The hive task detail: the summary line and the agent picker.
      await page.locator('.hive-task-picker select').selectOption('73');
      const detail = page.locator('.hive-task-detail');
      await detail.waitFor();
      assert.match(await detail.locator('p').first().innerText(), /stoat · ♛ queen/);
      assert.ok((await detail.getByRole('combobox', { name: 'Assign task #73' }).locator('option').allTextContents()).includes(label()));

      // The agent's own page: the header, the teammate strip and its task rows.
      await page.goto(base + '#/agent/stoat');
      await page.waitForSelector('.fhead .nm .crown');
      assert.match(await page.locator('.fhead .nm .crown-word').innerText(), /^queen of agent-swarm$/i);
      assert.equal(await crownCount('.team-strip .team-mate[href="#/agent/stoat"]'), 1);
      assert.equal(await crownCount(`.team-strip .team-mate[href="#/agent/${numbat}"]`), 0);
      assert.ok((await page.locator('.trow select').first().locator('option').allTextContents()).includes(label()));

      // Task history: the tiles and the agent filter chips.
      await page.goto(base + '#/tasks');
      await page.waitForSelector('.htile');
      assert.equal(await crownCount('.htile'), 1);
      assert.equal(await crownCount('.h-agentchip'), 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const width of [390, 1500]) {
  test(`the crown follows team data: promotion, clearing and an offline queen: ${width}`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    const numbat = 'numbat-claude-opus-karansmbp';
    const crownCount = (scope) => page.locator(`${scope} .crown:not(.supervisor)`).count();
    try {
      await page.goto(base + '#/agent/stoat');
      await page.waitForSelector('.fhead .nm .crown');
      // A name that merely starts with the queen's name is not a queen.
      assert.equal(await crownCount(`.team-strip .team-mate[href="#/agent/${numbat}"]`), 0);

      // Promoted: the crown moves on the ordinary poll, without a reload.
      state.teams[0].queen = numbat;
      await page.waitForFunction(name => !!document.querySelector(`.team-strip .team-mate[href="#/agent/${name}"] .crown:not(.supervisor)`), numbat);
      assert.equal(await crownCount('.fhead .nm'), 0);

      // Cleared: every crown goes with it.
      state.teams[0].queen = null;
      await page.waitForFunction(() => !document.querySelector('.crown:not(.supervisor)'));
      assert.equal(await crownCount('body'), 0);

      // An offline queen keeps the crown: her team header still names her, and
      // she moves to the offline line rather than losing the role.
      state.teams[0].queen = 'stoat';
      state.recipients.find(r => r.user_id === 'stoat').pane_alive = false;
      await page.goto(base + '#/');
      await page.getByRole('button', {name: 'Choose queen for agent-swarm, currently stoat'}).waitFor();
      assert.equal(await page.locator('.team-bees-offline', { hasText: 'stoat' }).count(), 1);
      await page.goto(base + '#/agent/stoat');
      await page.waitForSelector('.fhead .nm .crown');
      assert.match(await page.locator('.fhead .nm .crown-word').innerText(), /^queen of agent-swarm$/i);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('chats tab: between agents groups talk into bursts and broadcasts, filters by team', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const t = state.now;
  const talk = [
    { id: 90, sender: 'tapir', recipient: 'jerboa', content: 'can you review **#12**?', ts: t - 7200 },
    { id: 91, sender: 'jerboa', recipient: 'tapir', content: 'on it', ts: t - 7100 },
    { id: 92, sender: 'stoat', recipient: 'ferret', content: 'lock busy', ts: t - 60 },
    { id: 93, sender: 'stoat', recipient: 'hedgehog', content: 'lock busy', ts: t - 59 },
    { id: 94, sender: 'stoat', recipient: 'stoat', content: 'wake up', ts: t - 30 },
  ].map(m => ({ ...m, status: 'delivered', attachments: [] }));
  await page.route('**/messages?limit=*', route => route.fulfill({ json: { messages: [...talk].reverse() } }));
  try {
    await page.goto(base + '#/chats');
    await page.getByRole('button', { name: 'between agents' }).click();
    await page.waitForSelector('.agent-talk-thread');
    assert.equal(await page.evaluate(() => location.hash), '#/chats?view=agents');
    const rows = () => page.locator('.agent-talk-thread > summary .chat-who').evaluateAll(els => els.map(e => e.childNodes.length && e.textContent.split(/\d{1,2}:\d{2}/)[0].replace(/\s+/g, ' ').trim()));
    assert.deepEqual(await rows(), ['stoat → ferret, hedgehog', 'jerboa ↔ tapir']);
    assert.match(await page.locator('.agent-talk-note').innerText(), /1 notes agents left themselves are hidden/);
    const pair = page.locator('.agent-talk-thread').nth(1);
    await pair.locator('summary').click();
    // Messages render on the toggle event, after the click returns.
    await pair.locator('.agent-talk-msg').nth(1).waitFor();
    assert.equal(await pair.locator('.agent-talk-msg').count(), 2);
    assert.equal(await pair.locator('.agent-talk-msg strong').first().innerText(), '#12');
    // Team agent-swarm is stoat, numbat and hoopoe: only stoat's broadcast stays.
    await page.getByRole('combobox', { name: 'Team' }).selectOption('1');
    await page.waitForFunction(() => document.querySelectorAll('.agent-talk-thread').length === 1);
    await page.getByRole('combobox', { name: 'Team' }).selectOption('');
    await page.locator('.chats-search').fill('review');
    await page.waitForFunction(() => document.querySelectorAll('.agent-talk-thread').length === 1);
    assert.deepEqual(await rows(), ['jerboa ↔ tapir']);
    await page.reload();
    await page.waitForSelector('.agent-talk-thread');
    assert.equal(await page.locator('.chats-search').inputValue(), 'review');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('phone agents panel: team view groups and collapses, and the view choice sticks', async () => {
  const { page, errors } = await setup(390, 844);
  try {
    await page.goto(base + '#/');
    await page.waitForSelector('.agents-panel');
    // Default view: live agents in team boxes, then a "no team" box.
    const groups = await page.locator('.team-bees-group .team-bees-name').allInnerTexts();
    assert.equal(groups[0].toLowerCase(), 'agent-swarm');
    assert.equal(groups[groups.length - 1].toLowerCase(), 'no team');
    assert.equal(await page.locator('.team-bees-group').first().locator('.team-mate').count(), 3);
    await page.locator('.team-bees-group .team-bees-name').first().click();
    assert.equal(await page.locator('.team-bees-group').first().locator('.team-mate').first().isVisible(), false);
    await page.locator('.agents-view-switch button', { hasText: 'tiles' }).click();
    assert.ok(await page.locator('.bee-grid').isVisible());
    await page.reload();
    await page.waitForSelector('.agents-panel .bee-grid');
    await page.locator('.agents-view-switch button', { hasText: 'teams' }).click();
    // Still collapsed after the reload.
    assert.equal(await page.locator('.team-bees-group').first().evaluate(d => d.open), false);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('desktop sidebar opens on the team view, which holds new team and spawn', async () => {
  const { page, errors } = await setup(1500, 900, false);
  // A browser that last chose the removed roster view lands on teams.
  await page.addInitScript(() => localStorage.setItem('agent-swarm:sidebar-agents-view', 'roster'));
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('#agent-sidebar .team-bees');
    assert.equal(await page.locator('#agent-sidebar .team-mate.here').innerText().then(t => t.trim().split(/\s/)[0]), 'stoat');
    assert.deepEqual(await page.locator('#agent-sidebar .agents-view-switch button').allTextContents(), ['teams', 'tiles']);
    assert.equal(await page.locator('#agent-sidebar .roster-heading').count(), 1);
    assert.ok(await page.locator('#agent-sidebar .team-bees form.newteam').isVisible());
    assert.ok(await page.locator('#agent-sidebar .team-bees form.spawn').isVisible());
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('edit team dialog focuses the name, changes queen and confirms removal', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const patches = [], deletes = [];
  await page.route('**/teams/1', async route => {
    if (route.request().method() === 'DELETE') {
      deletes.push(1);
      state.teams = state.teams.filter(t => t.id !== 1);
      return route.fulfill({ json: { ok: true } });
    }
    const body = route.request().postDataJSON();
    patches.push(body);
    state.teams[0].queen = body.queen;
    await route.fulfill({ json: { ok: true, team: state.teams[0] } });
  });
  try {
    await page.goto(base + '#/');
    const team = page.locator('#agent-sidebar .team-bees-group', { has: page.locator('.team-bees-name', { hasText: /^agent-swarm$/ }) });
    await team.getByRole('button', { name: 'Manage team agent-swarm' }).click();
    const dialog = page.getByRole('dialog', {name: 'Edit team agent-swarm'});
    assert.equal(await dialog.getByLabel('Team name').evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'detached'});
    await team.getByRole('button', {name: 'Manage team agent-swarm'}).click();
    const pick = dialog.getByRole('combobox', { name: 'Queen of agent-swarm' });
    assert.equal(await pick.inputValue(), 'stoat');
    const other = (await pick.locator('option').allTextContents()).find(o => o !== 'no queen' && o !== 'stoat');
    await pick.selectOption(other);
    await dialog.getByRole('textbox', { name: 'Objective for the queen' }).fill('ship it');
    await dialog.getByRole('button', { name: 'save' }).click();
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual(patches, [{ queen: other, objective: 'ship it' }]);
    await team.locator(`.team-mate[href="#/agent/${other}"] .crown`).waitFor();
    // Opening the edit dialog leaves the team expanded.
    assert.equal(await team.evaluate(d => d.open), true);
    await team.getByRole('button', {name: 'Manage team agent-swarm'}).click();
    const remove = dialog.getByRole('button', {name: 'Remove team agent-swarm'});
    await remove.click();
    const confirm = page.locator('dialog.page-dialog[open]').filter({has: page.locator('.page-dialog-message')});
    const question = await confirm.locator('.page-dialog-message').textContent();
    await confirm.getByRole('button', {name:'cancel'}).click();
    assert.deepEqual(deletes, []);
    await remove.click();
    await confirm.getByRole('button', {name:'remove team'}).click();
    await team.waitFor({ state: 'detached' });
    assert.deepEqual(deletes, [1]);
    assert.match(question, /Remove team agent-swarm\? Its agents keep running\./);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});


for (const width of [390, 1500]) {
  test(`team rename at ${width}px refreshes sidebar, canvas, switcher and task picker`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    const patches = [];
    await page.addInitScript(() => {
      window.teamLabels = [];
      const draw = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
        if (String(text).includes('renamed crew') && !window.teamLabels.includes(text)) window.teamLabels.push(text);
        return draw.call(this, text, ...args);
      };
    });
    await page.route('**/teams/1', async route => {
      const body = route.request().postDataJSON();
      patches.push(body);
      Object.assign(state.teams[0], body);
      await route.fulfill({ json: { ok: true, team: state.teams[0] } });
    });
    try {
      await page.goto(base + '#/');
      const team = page.locator(width < 500 ? '.hive-panel .team-bees-group' : '#agent-sidebar .team-bees-group').first();
      await team.getByRole('button', { name: 'Manage team agent-swarm' }).click();
      const dialog = page.getByRole('dialog', {name:'Edit team agent-swarm'});
      await dialog.getByRole('textbox', { name: 'Team name', exact: true }).fill('  renamed crew  ');
      await dialog.getByRole('button', { name: 'save', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
      await team.getByRole('button', { name: 'Manage team renamed crew', exact: true }).waitFor();
      assert.deepEqual(patches, [{ name: 'renamed crew' }]);
      assert.equal(state.teams[0].queen, 'stoat');
      if (width >= 500) await page.waitForFunction(() => window.teamLabels.some(t => t.startsWith('renamed crew')));
      await page.getByRole('button', { name: /^teams .*K/ }).click();
      const switcher = page.getByRole('dialog', { name: 'Switch team' });
      assert.match(await switcher.getByRole('option').first().textContent(), /renamed crew/);
      await page.keyboard.press('Escape');
      await page.locator('.hive-task-picker select').selectOption('73');
      assert.equal(await page.locator('.hive-task-detail').getByRole('combobox', { name: 'Assign task #73' }).locator('option[value="t:1"]').textContent(), '⬢ renamed crew · team');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the queen shortcut opens the picker on a folded team and saves its first queen', async () => {
  const {page, state} = await setup(1280, 900, false);
  state.teams[0].queen = null;
  await page.addInitScript(() => localStorage.setItem('agent-swarm:collapsed-teams', '["t:1"]'));
  await page.route('**/teams/1', async route => {
    Object.assign(state.teams[0], route.request().postDataJSON());
    await route.fulfill({json: {ok: true, team: state.teams[0]}});
  });
  try {
    await page.goto(base + '#/');
    const team = page.locator('#agent-sidebar [data-team-id="1"]');
    const queen = team.getByRole('button', {name: /Choose queen for agent-swarm/});
    assert.equal((await queen.innerText()).trim(), 'no queen');
    await queen.click();
    const dialog = page.getByRole('dialog', {name: 'Edit team agent-swarm'});
    const picker = dialog.getByRole('combobox');
    assert.equal(await picker.evaluate(el => el === document.activeElement), true);
    assert.equal(await picker.locator('option').first().textContent(), 'no queen');
    await picker.selectOption('stoat');
    await dialog.getByRole('button', {name:'save', exact:true}).click();
    await team.getByRole('button', {name: /currently stoat/}).waitFor();
    assert.equal((await queen.innerText()).trim(), '♛ stoat');
    assert.equal(await team.evaluate(el => el.open), false);
  } finally { await page.close(); }
});

test('team rename refuses an empty name without sending', async () => {
  const { page, errors } = await setup(1500, 900, false);
  const patches = [];
  await page.route('**/teams/1', async route => {
    patches.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  try {
    await page.goto(base + '#/');
    await page.getByRole('button', { name: 'Manage team agent-swarm' }).click();
    const form = page.locator('#agent-sidebar .team-manage');
    await form.getByRole('textbox', { name: 'Team name', exact: true }).fill('   ');
    await form.getByRole('button', { name: 'save', exact: true }).click();
    assert.equal(await form.getByRole('alert').textContent(), 'Team name cannot be empty.');
    assert.deepEqual(patches, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('team rename keeps the draft and shows the duplicate-name error inline', async () => {
  const { page, errors } = await setup(1500, 900, false);
  await page.route('**/teams/1', route => route.fulfill({ status: 409, json: { detail: { error: 'A team named "spare" already exists.' } } }));
  try {
    await page.goto(base + '#/');
    await page.getByRole('button', { name: 'Manage team agent-swarm' }).click();
    const form = page.locator('#agent-sidebar .team-manage');
    const name = form.getByRole('textbox', { name: 'Team name', exact: true });
    await name.fill('spare');
    await form.getByRole('button', { name: 'save', exact: true }).click();
    await form.getByRole('alert').waitFor();
    assert.equal(await form.getByRole('alert').textContent(), 'A team named "spare" already exists.');
    assert.equal(await name.inputValue(), 'spare');
    assert.equal(await form.getByRole('button', { name: 'save', exact: true }).isEnabled(), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('team view: dragging a chip onto the stop zone stops that agent', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const stops = [];
  await page.route('**/agents/*/stop', async route => {
    const user = decodeURIComponent(route.request().url().split('/agents/')[1].split('/')[0]);
    stops.push(user);
    state.recipients.find(r => r.user_id === user).pane_alive = false;
    await route.fulfill({ json: { ok: true, already_stopped: false } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('#agent-sidebar .team-bees');
    // The stop zone only exists during a drag.
    assert.equal(await page.locator('.team-bees-stop').count(), 0);
    const box = await page.locator('#agent-sidebar .team-mate[href="#/agent/stoat"]').boundingBox();
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 20, { steps: 5 });
    const zone = page.locator('#agent-sidebar .team-bees-stop');
    await zone.waitFor();
    assert.equal((await zone.textContent()).trim(), 'drop here to stop stoat');
    await zone.scrollIntoViewIfNeeded();
    const target = await zone.boundingBox();
    await page.mouse.move(target.x + 40, target.y + 10, { steps: 5 });
    await page.mouse.up();
    const question = await answer(page);
    await page.waitForFunction(() => location.hash !== '#/agent/stoat');
    assert.deepEqual(stops, ['stoat']);
    assert.match(question, /^Stop stoat on /);
    assert.equal(await page.locator('.team-bees-stop').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('harness filter: legend keys and sidebar icons filter agents by harness', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/');
    await page.waitForSelector('#agent-sidebar .team-bees');
    const live = h => state.recipients.filter(r => r.pane_alive && r.flavor === h).map(r => r.user_id).sort();
    const shown = () => page.locator('#agent-sidebar .team-mate-name').allInnerTexts().then(n => n.sort());
    assert.equal((await shown()).length, live('claude').length + live('codex').length);
    // The legend key filters the sidebar (team view) and dims other bees.
    await page.locator('.harness-legend button.harness-key', { hasText: 'Claude' }).click();
    assert.deepEqual(await shown(), live('claude'));
    assert.equal(await page.locator('#agent-sidebar .roster-heading .harness-filter button[aria-pressed=true]').getAttribute('aria-label'), 'Only Claude agents');
    // Sidebar icons switch the filter; the active one clears it.
    const codex = page.locator('#agent-sidebar .roster-heading .harness-filter button', { hasText: '◇' });
    await codex.click();
    assert.deepEqual(await shown(), live('codex'));
    assert.equal(await page.locator('.harness-legend button[aria-pressed=true]').textContent().then(t => t.replace(/\s/g, '')), '◇Codex');
    // The filter stays on an agent page, where the legend is gone.
    await page.goto(base + '#/agent/stoat');
    assert.deepEqual(await shown(), live('codex'));
    await codex.click();
    assert.equal(await page.locator('#agent-sidebar .roster-heading .harness-filter button[aria-pressed=true]').count(), 0);
    // Icon-only: the filter shares the heading row, so it adds no height.
    const rows = await page.locator('#agent-sidebar .roster-heading').evaluate(e => e.getBoundingClientRect().height);
    assert.ok(rows < 40, `heading row is ${rows}px tall`);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('team view: drag an agent chip to another team or to no team', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  // A second, empty team: it shows as one folded line, and opens as a target
  // while a chip is being dragged.
  state.teams.push({ id: 2, name: 'spare', queen: null, members: [] });
  const moves = [];
  await page.route('**/agents/*/team', async route => {
    const user = decodeURIComponent(route.request().url().split('/agents/')[1].split('/')[0]);
    const { team_id } = route.request().postDataJSON();
    moves.push([user, team_id]);
    state.recipients.find(r => r.user_id === user).team_id = team_id;
    await route.fulfill({ json: { ok: true } });
  });
  try {
    await page.goto(base + '#/');
    await page.waitForSelector('#agent-sidebar .team-bees');
    const group = name => page.locator('#agent-sidebar .team-bees-group', { has: page.locator('.team-bees-name', { hasText: new RegExp(`^${name}$`) }) });
    const chip = user => page.locator(`#agent-sidebar .team-mate[href="#/agent/${user}"]`);
    assert.equal(await group('spare').evaluate(d => d.classList.contains('empty')), true);

    await chip('stoat').dragTo(group('no team').locator('summary').first());
    await page.waitForFunction(() => document.querySelector('#agent-sidebar .team-bees-group.loose a[href="#/agent/stoat"]'));
    await chip('ferret').dragTo(group('agent-swarm').locator('summary').first());
    await page.waitForFunction(() => [...document.querySelectorAll('#agent-sidebar .team-bees-group:not(.loose) a')].some(a => a.getAttribute('href') === '#/agent/ferret'));
    // Dropping a chip on its own group changes nothing.
    await chip('ferret').dragTo(group('agent-swarm').locator('summary').first());
    // An empty team is a target while dragging.
    await page.mouse.move(0, 0);
    const box = await chip('smew').boundingBox();
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 20, { steps: 5 });
    await group('spare').waitFor();
    const spare = await group('spare').boundingBox();
    await page.mouse.move(spare.x + 40, spare.y + 20, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#agent-sidebar a[href="#/agent/smew"]')?.closest('details')?.querySelector('.team-bees-name')?.textContent === 'spare');
    assert.deepEqual(moves, [['stoat', null], ['ferret', 1], ['smew', 2]]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('inside the Mac app the page reports who needs attention', async () => {
  const { page, state, errors } = await setup(1280, 800, false);
  await page.addInitScript(() => {
    window.__calls = [];
    window.__TAURI__ = { core: { invoke: async (cmd, args) => { window.__calls.push([cmd, args.agents]); } } };
  });
  const waiting = () => state.recipients
    .filter(r => r.pane_alive && r.activity?.status === 'needs_attention').map(r => r.user_id).sort();
  try {
    await page.goto(base + '#/');
    await page.waitForFunction(() => window.__calls.length === 1);
    assert.ok(waiting().length > 0);
    assert.deepEqual(await page.evaluate(() => window.__calls), [['attention', waiting()]]);
    // Same list on the next poll: nothing new is sent.
    await page.waitForTimeout(2500);
    assert.equal(await page.evaluate(() => window.__calls.length), 1);
    state.recipients.find(r => r.activity?.status === 'working').activity.status = 'needs_attention';
    await page.waitForFunction(() => window.__calls.length === 2);
    assert.deepEqual((await page.evaluate(() => window.__calls))[1], ['attention', waiting()]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('opening the page on a gone agent falls back to the overview', async () => {
  const { page, errors } = await setup(1280, 800, false);
  try {
    await page.goto(base + '#/agent/long-gone');
    await page.waitForFunction(() => location.hash === '#/');
    // Only the first load redirects: following a link to a gone agent later
    // still says so.
    await page.evaluate(() => { location.hash = '#/agent/long-gone'; });
    await page.waitForSelector('text=No agent named');
    assert.equal(await page.evaluate(() => location.hash), '#/agent/long-gone');
    // An agent that still exists stays where it was opened.
    await page.evaluate(() => { location.hash = '#/agent/stoat'; });
    await page.reload();
    await page.waitForSelector('.stage');
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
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

test('detail stop confirms, handles failure, retries, and keeps history on the page', async () => {
  const { page, state, errors } = await setup(390, 844);
  let calls = 0;
  await page.route('**/agents/stoat/stop', async route => {
    calls++;
    assert.equal(route.request().method(), 'POST');
    if (calls === 1) return route.abort();
    state.recipients.find(r => r.user_id === 'stoat').pane_alive = false;
    await route.fulfill({ json: { ok: true, already_stopped: false } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    const stop = page.locator('.fhead').getByRole('button', { name: 'stop agent', exact: true });
    await stop.click();
    await answer(page, 'cancel');
    assert.equal(calls, 0);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), 'stop agent');
    await stop.click();
    assert.match(await answer(page), /stoat on karans-linux/);
    await page.getByText('Stop not confirmed. Check the agent\'s status before retrying.', { exact: true }).waitFor();
    assert.equal(await stop.isEnabled(), true);
    await stop.click();
    await answer(page);
    await page.getByText('Agent stopped. Messages and tasks are kept.', { exact: true }).waitFor();
    await stop.waitFor({ state: 'detached' });
    assert.equal(calls, 2);
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
    assert.ok(await page.locator('.thread .msg').count() > 0);
    assert.ok(await page.locator('.agent-task-row, .task-compose-fold').count() > 0);
    await page.goto(base + '#/agent/stopped-agent');
    await page.waitForSelector('.fhead');
    assert.equal(await page.locator('.fhead .stop-agent').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('compact and stop ask in the page: Esc cancels, Enter confirms, errors show a notice', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.recipients.find(r => r.user_id === 'stoat').compact_command = '/compact';
  const typed = [];
  await page.route('**/agents/stoat/terminal', async route => {
    typed.push(route.request().postDataJSON());
    if (typed.length === 1) return route.fulfill({ status: 409, json: { detail: { error: 'pane is busy' } } });
    await route.fulfill({ json: { ok: true } });
  });
  const stops = [];
  await page.route('**/agents/stoat/stop', async route => {
    stops.push(route.request().method());
    state.recipients.find(r => r.user_id === 'stoat').pane_alive = false;
    await route.fulfill({ json: { ok: true, already_stopped: false } });
  });
  const focused = () => page.evaluate(() => document.activeElement?.textContent.trim());
  try {
    await page.goto(base + '#/agent/stoat');
    const compact = page.getByRole('button', { name: 'compact', exact: true });
    const dialog = page.locator('dialog.page-dialog[open]');
    await compact.click();
    await dialog.waitFor();
    assert.equal(await dialog.locator('.page-dialog-message').textContent(),
      "Compact stoat's context? This types /compact into its pane.");
    assert.equal(await focused(), 'OK');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual(typed, []);
    assert.equal(await focused(), 'compact');

    await compact.click();
    await dialog.waitFor();
    await page.keyboard.press('Enter');
    assert.equal(await answer(page), 'Could not compact stoat: pane is busy');
    assert.deepEqual(typed, [{ text: '/compact' }]);

    const sent = page.waitForResponse(r => r.url().endsWith('/agents/stoat/terminal'));
    await compact.click();
    await answer(page);
    await sent;
    await page.getByRole('button', { name: 'compact', exact: true }).waitFor();
    assert.equal(typed.length, 2);
    assert.equal(await dialog.count(), 0);

    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    const stop = page.locator('.fhead').getByRole('button', { name: 'stop agent', exact: true });
    await stop.click();
    await dialog.waitFor();
    assert.match(await dialog.locator('.page-dialog-message').textContent(), /^Stop stoat on karans-linux\? /);
    await page.keyboard.press('Enter');
    await page.getByText('Agent stopped. Messages and tasks are kept.', { exact: true }).waitFor();
    assert.deepEqual(stops, ['POST']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('detail history survives global feed eviction, pages older, and preserves scroll', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const history = Array.from({ length: 340 }, (_, i) => ({ id: i + 10, sender: 'owner', recipient: 'stoat', ts: state.now - 1000 + i, content: `archived-message-${i + 10}`, status: 'delivered', attachments: [] }));
  state.messages = [{ id: 999, sender: 'owner', recipient: 'ferret', ts: state.now, content: 'unrelated traffic', status: 'delivered', attachments: [] }];
  await page.route('**/api/agents/stoat/messages?*', route => {
    const q = new URL(route.request().url()).searchParams;
    const before = Number(q.get('before') || Infinity), after = Number(q.get('after') || 0);
    const rows = history.filter(m => m.id < before && m.id > after).sort((a,b) => q.has('after') ? a.id-b.id : b.id-a.id);
    return route.fulfill({json:{messages:rows.slice(0,300),has_more:rows.length > 300}});
  });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByText('archived-message-349', { exact: true }).waitFor();
    assert.equal(await page.getByText(/Nothing yet/).count(), 0);
    const box = page.locator('.thread .msgs').first();
    const olderButton = page.locator('.thread .msgs .older-history');
    assert.equal(await olderButton.count(), 1);
    // Scrolling up near the top loads the older page by itself, in place.
    const before = await box.evaluate(el => { el.scrollTop = 250; return { top:el.scrollTop, height:el.scrollHeight }; });
    await page.getByText('archived-message-10', { exact: true }).waitFor({state:'attached'});
    const after = await box.evaluate(el => ({ top:el.scrollTop, height:el.scrollHeight }));
    assert.ok(Math.abs((after.top-before.top)-(after.height-before.height)) < 2,
      `the reader moved: ${JSON.stringify({ before, after })}`);
    assert.equal(await olderButton.count(), 0);
    history.push({ ...history[0], id: 350, ts: state.now, content: 'new scoped message' });
    await page.getByText('new scoped message', { exact: true }).waitFor({state:'attached'});
    await page.evaluate(() => { location.hash = '#/agent/ferret'; });
    await page.getByText('unrelated traffic', { exact: true }).waitFor();
    assert.equal(await page.getByText('archived-message-349', { exact: true }).count(), 0);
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

test('keyboard switchers search across teams and preserve focused chat on Escape', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.teams.push({ id:2, name:'Research lab', queen:'ferret', members:['ferret','hedgehog'] }, {id:3,name:'Empty team',members:[]});
  state.recipients.find(a => a.user_id === 'ferret').team_id = 2;
  state.recipients.find(a => a.user_id === 'hedgehog').team_id = 2;
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.thread-focus-toggle').first().click();
    const composer = page.locator('.thread.focused textarea').first();
    await composer.fill('keep this draft');
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', {name:'Switch agent'});
    await dialog.waitFor();
    await page.locator('dialog[open]').getByRole('combobox').fill('research ferret');
    assert.equal(await dialog.getByRole('option').count(), 1);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal(await page.locator('.thread.focused').count(), 1);
    assert.equal(await composer.inputValue(), 'keep this draft');
    assert.equal(await composer.evaluate(e => e === document.activeElement), true);
    await page.keyboard.press('Control+Shift+k');
    await page.getByRole('dialog', {name:'Switch team'}).waitFor();
    await page.locator('dialog[open]').getByRole('combobox').fill('research');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#/agent/ferret');
    // Offline agents are searchable too.
    await page.keyboard.press('Control+k');
    await page.locator('dialog[open]').getByRole('combobox').fill('stopped-agent');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#/agent/stopped-agent');
    await page.keyboard.press('Control+k');
    await page.locator('dialog[open]').getByRole('combobox').fill('no such agent');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stopped-agent');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+Shift+k');
    await page.locator('dialog[open]').getByRole('combobox').fill('empty team');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stopped-agent');
    assert.equal(await page.locator('dialog[open]').getByRole('option').getAttribute('aria-disabled'), 'true');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('switchers support arrows, touch, team fallback, and small viewports', async () => {
  const { page, state, errors } = await setup(390, 844);
  state.recipients.find(a => a.user_id === 'stoat').pane_alive = false;
  try {
    await page.goto(base + '#/');
    await page.getByRole('button', {name:/^teams .*K/}).click();
    const dialog = page.getByRole('dialog', {name:'Switch team'});
    await dialog.waitFor();
    await dialog.getByRole('option').first().click();
    await page.waitForFunction(() => location.hash.startsWith('#/agent/'));
    assert.notEqual(await page.evaluate(() => location.hash), '#/agent/stoat');
    await page.keyboard.press('Control+k');
    const active = () => page.locator('dialog[open]').getByRole('combobox').getAttribute('aria-activedescendant');
    const first = await active();
    await page.keyboard.press('ArrowDown');
    assert.notEqual(await active(), first);
    await page.keyboard.press('ArrowUp');
    assert.equal(await active(), first);
    const rect = await page.locator('dialog[open]').boundingBox();
    assert.ok(rect.x >= 0 && rect.x+rect.width <= 390);
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const platform of ['MacIntel', 'Linux x86_64']) {
  test(`switcher uses the platform modifier without stealing editing keys: ${platform}`, async () => {
    const { page, errors } = await setup(1500, 900, false);
    const mac = platform === 'MacIntel';
    await page.addInitScript(platform => Object.defineProperty(navigator, 'platform', {value:platform}), platform);
    try {
      await page.goto(base + '#/agent/stoat');
      const composer = page.locator('.thread textarea').first();
      await composer.fill('text to edit');
      // Record whether the page consumed these keys; Chromium on Linux cannot
      // reproduce AppKit's actual Emacs editing bindings.
      await page.evaluate(() => {
        window.keyChecks = [];
        document.addEventListener('keydown', e => window.keyChecks.push({code:e.code, prevented:e.defaultPrevented}));
      });
      const editingModifier = mac ? 'Control' : 'Meta';
      for (const key of ['a', 'e', 'k']) await composer.press(`${editingModifier}+${key}`);
      assert.equal(await page.locator('dialog[open]').count(), 0);
      const keys = await page.evaluate(() => window.keyChecks.filter(e => ['KeyA','KeyE','KeyK'].includes(e.code)));
      assert.equal(keys.length, 3);
      assert.ok(keys.every(e => !e.prevented));
      const shortcutModifier = mac ? 'Meta' : 'Control';
      await composer.press(`${shortcutModifier}+k`);
      await page.getByRole('dialog', {name:'Switch agent'}).waitFor();
      await page.keyboard.press('Escape');
      await composer.press(`${shortcutModifier}+Shift+k`);
      await page.getByRole('dialog', {name:'Switch team'}).waitFor();
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const platform of ['MacIntel', 'Linux x86_64']) {
  test(`sidebar shortcut toggles and persists without stealing Mac editing keys: ${platform}`, async () => {
    const { page, errors } = await setup(1500, 900, false);
    const modifier = platform === 'MacIntel' ? 'Meta' : 'Control';
    await page.addInitScript(platform => Object.defineProperty(navigator, 'platform', {value:platform}), platform);
    try {
      await page.goto(base + '#/agent/stoat');
      const composer = page.locator('.thread textarea').first();
      await composer.fill('keep typing here');
      const toggle = page.locator('.roster-toggle');
      await composer.press(`${modifier}+b`);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await composer.evaluate(e => e === document.activeElement), true);
      assert.equal(await composer.inputValue(), 'keep typing here');
      if (platform === 'MacIntel') {
        await composer.press('Control+b');
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      }
      await composer.press(`${modifier}+b`);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      await page.getByRole('button', {name:'Hide agents'}).focus();
      await page.keyboard.press(`${modifier}+b`);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await page.waitForFunction(() => document.activeElement === document.querySelector('.roster-toggle'));
      assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
      await page.reload();
      await page.waitForSelector('.roster-toggle');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await page.setViewportSize({width:390,height:844});
      await page.waitForSelector('.roster-toggle', {state:'detached'});
      await page.keyboard.press(`${modifier}+b`);
      assert.equal(await page.evaluate(() => localStorage.getItem('swarm-roster-open')), 'false');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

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

for (const platform of ['MacIntel', 'Linux x86_64']) {
  test(`focus modifier shortcut preserves drafts and leaves Vimium f alone: ${platform}`, async () => {
    const {page, errors} = await setup(1500,900,false);
    await page.addInitScript(platform => Object.defineProperty(navigator,'platform',{value:platform}),platform);
    try {
      await page.goto(base+'#/agent/stoat');
      const box = page.locator('.thread textarea').first();
      await box.fill('unsent draft');
      const chord = platform === 'MacIntel' ? 'Meta+Shift+L' : 'Control+Shift+L';
      await box.press(chord);
      assert.equal(await page.locator('.thread.focused').count(),1);
      await box.press(chord);
      assert.equal(await page.locator('.thread.focused').count(),0);
      assert.equal(await box.inputValue(),'unsent draft');
      await page.evaluate(() => {
        document.activeElement.blur();
        window.fConsumed = null;
        document.addEventListener('keydown', e => { if(e.key === 'f') window.fConsumed=e.defaultPrevented; });
      });
      await page.keyboard.press('f');
      assert.equal(await page.evaluate(() => window.fConsumed),false);
      assert.equal(await page.locator('.thread.focused').count(),0);
      assert.equal(await page.evaluate(() => location.hash),'#/agent/stoat');
      assert.deepEqual(errors,[]);
    } finally { await page.close(); }
  });
}

test('waggle dance button sends every bee round a figure eight, then home', async () => {
  const { page, errors } = await setup(1440, 900, false);
  try {
    await page.goto(base);
    await page.waitForFunction(() => window.__hive && window.__hive.bees().size > 1);
    const spots = () => page.evaluate(() =>
      [...window.__hive.bees()].map(([name, b]) => ({ name, x: b.x, y: b.y })));
    const before = await spots();
    await page.getByRole('button', { name: /waggle dance/ }).click();
    assert.equal(await page.evaluate(() => window.__hive.dancing()), true);
    await page.waitForTimeout(2500);
    const mid = await spots();
    // Mid-dance the bees share one figure eight around the canvas middle.
    const width = await page.evaluate(() => document.querySelector('canvas').clientWidth);
    const rx = Math.min(width * .38, 300);
    for (const b of mid) {
      assert.ok(Math.abs(b.x - width / 2) <= rx + 10, `${b.name} x ${b.x}`);
      assert.ok(Math.abs(b.y - 128) <= rx * .32 + 10, `${b.name} y ${b.y}`);
    }
    assert.ok(mid.some((b, i) => Math.hypot(b.x - before[i].x, b.y - before[i].y) > 40));
    await page.waitForFunction(() => !window.__hive.dancing(), null, { timeout: 8000 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a bee fetches a task from the comb, carries it home, then ships it to the corner', async () => {
  const { page, state, errors } = await setup(1440, 900, false);
  try {
    await page.goto(base);
    await page.waitForFunction(() => window.__hive?.taskCells().some(c => c.task.id === 74) && window.__hive.bees().has('ferret'));
    // Let the comb settle around the team outlines before reading the cell.
    await page.waitForTimeout(500);
    const cell = await page.evaluate(() => { const c = window.__hive.taskCells().find(c => c.task.id === 74); return { x: c.x, y: c.y }; });
    const home = await page.evaluate(() => { const b = window.__hive.bees().get('ferret'); return { x: b.x, y: b.y }; });
    // Sample ferret's drawn spot (the one hover and drag test against) and its errands.
    const track = (ms) => page.evaluate(async (ms) => {
      const out = [];
      for (const end = performance.now() + ms; performance.now() < end;) {
        const b = window.__hive.bees().get('ferret');
        out.push({ x: b.x, y: b.y, errands: window.__hive.errands(),
          inComb: window.__hive.taskCells().some(c => c.task.id === 74) });
        await new Promise(r => setTimeout(r, 50));
      }
      return out;
    }, ms);
    const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    // No jumps: between two samples 50 ms apart the bee moves a short way.
    const smooth = (track) => Math.max(...track.slice(1).map((s, i) => near(s, track[i])));
    Object.assign(state.tasks.find(t => t.id === 74), { assignee: 'ferret', status: 'picked_up' });
    const fetch = await track(9000);
    const started = fetch.findIndex(s => s.errands.some(e => e.queue.includes('fetch:74')));
    assert.ok(started >= 0, 'ferret never set off for #74');
    const atCell = fetch.findIndex(s => near(s, cell) < 10);
    assert.ok(atCell > started, `ferret never reached the comb cell (closest ${Math.min(...fetch.map(s => near(s, cell))).toFixed(1)}px)`);
    // The comb holds #74 until ferret takes it, then ferret carries it home.
    const taken = fetch.findIndex(s => !s.inComb);
    assert.ok(taken >= atCell && near(fetch[taken], cell) < 6, `taken at sample ${taken}, ${near(fetch[taken], cell).toFixed(1)}px from the cell`);
    assert.ok(fetch.slice(taken).every(s => !s.inComb));
    const last = fetch.at(-1);
    assert.deepEqual(last.errands, []);
    assert.ok(smooth(fetch) < 18, `ferret jumped ${smooth(fetch).toFixed(1)}px`);
    assert.ok(near(last, home) < 60, `ferret ended ${near(last, home).toFixed(1)}px from home`);
    // Each leg takes 1.5-2.5 s at 50 ms a sample.
    const back = fetch.findIndex((s, i) => i > atCell && s.errands.length === 0);
    assert.ok(atCell - started >= 25 && atCell - started <= 55, `out leg ${atCell - started} samples`);
    assert.ok(back - atCell >= 25 && back - atCell <= 55, `home leg ${back - atCell} samples`);

    const corner = await page.evaluate(() => ({ x: document.querySelector('.hive-panel canvas').clientWidth - 28, y: 28 }));
    Object.assign(state.tasks.find(t => t.id === 74), { status: 'done' });
    const ship = await track(9000);
    const shipping = ship.findIndex(s => s.errands.some(e => e.queue.includes('ship:74')));
    assert.ok(shipping >= 0, 'ferret never set off to ship #74');
    const atCorner = ship.findIndex(s => near(s, corner) < 10);
    assert.ok(atCorner > shipping, `ferret never reached the shipped corner (closest ${Math.min(...ship.map(s => near(s, corner))).toFixed(1)}px)`);
    assert.deepEqual(ship.at(-1).errands, []);
    assert.ok(near(ship.at(-1), home) < 60);
    assert.ok(smooth(ship) < 18, `ferret jumped ${smooth(ship).toFixed(1)}px`);
    if (process.env.TASK476_FRAMES) {
      Object.assign(state.tasks.find(t => t.id === 74), { status: 'open', assignee: null });
      await page.waitForFunction(() => window.__hive.taskCells().some(c => c.task.id === 74));
      Object.assign(state.tasks.find(t => t.id === 74), { assignee: 'ferret', status: 'picked_up' });
      await page.waitForFunction(() => window.__hive.errands().length > 0, null, { timeout: 4000 });
      for (let i = 0; i < 8; i++) {
        await page.locator('.hive-panel canvas').screenshot({ path: `${process.env.TASK476_FRAMES}/frame-${i}.png` });
        await page.waitForTimeout(500);
      }
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('with reduced motion a bee takes and ships a task without flying', async () => {
  const { page, state, errors } = await setup(1440, 900, false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await page.goto(base);
    await page.waitForFunction(() => window.__hive?.taskCells().some(c => c.task.id === 74));
    Object.assign(state.tasks.find(t => t.id === 74), { assignee: 'ferret', status: 'picked_up' });
    await page.waitForFunction(() => !window.__hive.taskCells().some(c => c.task.id === 74), null, { timeout: 6000 });
    assert.deepEqual(await page.evaluate(() => window.__hive.errands()), []);
    Object.assign(state.tasks.find(t => t.id === 74), { status: 'done' });
    await page.waitForTimeout(2500);
    assert.deepEqual(await page.evaluate(() => window.__hive.errands()), []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('task history tiles edit, complete, and reopen a task', async () => {
  const { page, state, errors } = await setup(390,844);
  const patches = [];
  await page.route('**/tasks/*', async route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    const id = Number(route.request().url().split('/').pop());
    const patch = route.request().postDataJSON();
    patches.push({ id, ...patch });
    Object.assign(state.tasks.find(t => t.id === id), patch);
    await route.fulfill({ json: { ok: true } });
  });
  try {
    await page.goto(base + '#/tasks');
    const tile = () => page.locator('.htile').filter({ has: page.locator('.h-id', { hasText: '#73' }) });
    await tile().getByRole('button', { name: 'Edit task #73' }).tap();
    await tile().getByLabel('Title').fill('Mobile dashboard, renamed');
    await tile().getByLabel('Description').fill('New description');
    await tile().getByRole('button', { name: 'save' }).tap();
    await page.waitForFunction(() => document.querySelector('.h-grid').textContent.includes('Mobile dashboard, renamed'));
    assert.deepEqual(patches[0], { id: 73, title: 'Mobile dashboard, renamed', description: 'New description' });
    await tile().getByRole('button', { name: 'complete task' }).tap();
    await tile().locator('.task-verification textarea').fill('Open #/tasks at 390px.');
    await tile().getByRole('button', { name: 'complete task' }).tap();
    await tile().getByRole('button', { name: 'reopen' }).waitFor();
    assert.deepEqual(patches[1], { id: 73, status: 'done', note: 'Open #/tasks at 390px.' });
    await tile().getByRole('button', { name: 'reopen' }).tap();
    await tile().getByRole('button', { name: 'complete task' }).waitFor();
    assert.deepEqual(patches[2], { id: 73, status: 'picked_up' });
    await fit(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('desktop hive task trash: cancel, failure, success, and card drop', async () => {
  const { page, state, errors } = await setup(1440, 1000, false);
  const deleted = [];
  let fail = false;
  await page.route('**/tasks/74', async route => {
    assert.equal(route.request().method(), 'DELETE');
    deleted.push(74);
    if (fail) return route.fulfill({status:409,json:{detail:{error:'Task has dependent tasks'}}});
    state.tasks = state.tasks.filter(t => t.id !== 74);
    await route.fulfill({json:{ok:true}});
  });
  const drag = async (cancel = false) => {
    await page.waitForFunction(() => window.__hive?.taskCells().some(c => c.task.id === 74));
    const cell = await page.evaluate(() => {
      const c = window.__hive.taskCells().find(c => c.task.id === 74);
      const r = document.querySelector('canvas').getBoundingClientRect();
      return {x:r.left+c.x,y:r.top+c.y};
    });
    const zoneNode = page.locator('.hive-trash-zone');
    assert.equal(await zoneNode.isVisible(),false);
    await page.mouse.move(cell.x, cell.y);
    await page.mouse.down();
    assert.equal(await zoneNode.isVisible(),false);
    await page.mouse.move(cell.x+8,cell.y+8,{steps:2});
    await zoneNode.waitFor({state:'visible'});
    assert.match(await zoneNode.innerText(),/Trash task/);
    const zone = await zoneNode.boundingBox();
    await page.mouse.move(zone.x+zone.width/2, zone.y+zone.height/2, {steps:12});
    assert.ok(await page.locator('.hive-trash-zone.over').count());
    if (cancel) await page.locator('canvas').dispatchEvent('pointercancel',{pointerId:1});
    await page.mouse.up();
    assert.equal(await zoneNode.isVisible(),false);
  };
  try {
    await page.goto(base+'#/');
    await page.locator('canvas').waitFor();
    await page.evaluate(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain','74');
      document.querySelector('canvas').dispatchEvent(new DragEvent('dragover',{bubbles:true,dataTransfer}));
    });
    assert.equal(await page.locator('.hive-trash-zone').isVisible(),false);
    if (process.env.TASK339_SCREENSHOT) await page.locator('.hive-panel').screenshot({path:process.env.TASK339_SCREENSHOT});
    await drag(true);
    assert.deepEqual(deleted,[]);
    await drag();
    assert.match(await answer(page, 'cancel'), /#74: Long path regression/);
    assert.deepEqual(deleted, []);
    fail = true;
    await drag();
    await answer(page);
    await page.getByRole('status').filter({hasText:'Task has dependent tasks'}).waitFor();
    assert.equal(state.tasks.some(t => t.id === 74), true);
    fail = false;
    await drag();
    await answer(page);
    await page.waitForFunction(() => !window.__hive.taskCells().some(c => c.task.id === 74));
    assert.deepEqual(deleted, [74,74]);
    // HTML task-card drops use the same corner and confirmation.
    state.tasks.push({id:74,title:'Long path regression',status:'open',created_at:state.now,depends_on:[]});
    await page.reload();
    await page.locator('canvas').waitFor();
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('application/x-agent-swarm-task','74');
      window.dispatchEvent(new DragEvent('dragstart',{dataTransfer}));
      const r = document.querySelector('.hive-trash-zone').getBoundingClientRect();
      if (!r.width) throw Error('Task-card drag must reveal the zone before entering canvas');
      canvas.dispatchEvent(new DragEvent('dragover',{bubbles:true,clientX:r.x+10,clientY:r.y+10,dataTransfer}));
      canvas.dispatchEvent(new DragEvent('drop',{bubbles:true,clientX:r.x+10,clientY:r.y+10,dataTransfer}));
    });
    await answer(page);
    await page.waitForFunction(() => document.querySelector('[role="status"]')?.textContent.includes('Trashed task #74'));
    assert.deepEqual(deleted, [74,74,74]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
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
    assert.equal(sent[0].content, 'looks good');
    assert.equal(sent[0].reply_to, 2);

    // The owner can reply to their own message too.
    await page.getByRole('button', { name: 'Reply to message 1' }).click();
    assert.match(await page.locator('.compose-reply').innerText(), /Replying to owner:/);
    await box.fill('following up');
    await box.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.compose-reply'));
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

test('the terminal view shows pane colors and chat colors code, diffs and Markdown', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const E = '\x1b';
  await page.route('**/api/peek/**', r => r.fulfill({ json: { pane_label: 'agent-swarm:0.1', error: null,
    text: `plain ${E}[31mred${E}[0m ${E}[1;38;5;174mpink${E}[0m <b>not bold</b>\n${E}[39m\n` } }));
  state.messages.push({ id: 61, sender: 'stoat', recipient: 'owner', ts: state.now, status: 'delivered', attachments: [],
    content: 'Patch:\n```\n--- a/x.py\n+++ b/x.py\n@@ -1 +1 @@\n-old\n+new\n```\n```python\ndef f(): pass\n```\n\nRun `buzz tasks` **now**:\n\n- one\n\n| a | b |\n|---|---|\n| 1 | 2 |' });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.scope summary').click();
    const pre = page.locator('.scope pre');
    await pre.getByText('red', { exact: true }).waitFor();
    const color = text => pre.locator('span', { hasText: text }).evaluate(e => {
      const s = getComputedStyle(e); return [s.color, s.fontWeight];
    });
    assert.deepEqual(await color('red'), ['rgb(224, 108, 85)', '400']);
    assert.deepEqual(await color('pink'), ['rgb(215, 135, 135)', '700']);
    assert.equal(await pre.locator('b').count(), 0);
    assert.match(await pre.innerText(), /^plain red pink <b>not bold<\/b>$/);
    const bubble = page.locator('.thread .msg .md').last();
    const tint = sel => bubble.locator(sel).first().evaluate(e => getComputedStyle(e).color);
    assert.equal(await tint('.hljs-addition'), 'rgb(143, 191, 111)');
    assert.equal(await tint('.hljs-deletion'), 'rgb(224, 108, 85)');
    assert.equal(await bubble.locator('.hljs-keyword').first().innerText(), 'def');
    // Inline code, bold and table headers are off honey (rgb(242, 169, 59)),
    // which marks the dashboard's own controls; fenced code keeps its colors.
    assert.equal(await tint('p > code'), 'rgb(166, 227, 161)');
    assert.equal(await tint('strong'), 'rgb(255, 135, 175)');
    assert.equal(await tint('th'), 'rgb(255, 247, 230)');
    assert.equal(await bubble.locator('li').first().evaluate(e => getComputedStyle(e, '::marker').color), 'rgb(168, 152, 120)');
    assert.notEqual(await tint('pre code'), 'rgb(166, 227, 161)');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});


for (const width of [390, 1500]) {
  test(`interrupt controls at ${width}px send control keys with terminal closed and guard rapid Ctrl+C`, async () => {
    const {page, state, errors} = await setup(width, 900, width < 500);
    const sent=[];
    let outcome='ok';
    await page.route('**/agents/stoat/terminal', async route => {
      sent.push(route.request().postDataJSON());
      if(outcome==='failed') return route.fulfill({status:409,json:{detail:{error:'recipient offline'}}});
      if(outcome==='unknown') return route.fulfill({status:502,json:{detail:{status:'unknown',error:'could not type into the pane',detail:'connection lost'}}});
      return route.fulfill({json:{ok:true,user_id:'stoat'}});
    });
    try {
      await page.goto(base+'#/agent/stoat');
      await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
      const group=page.getByRole('group',{name:'Interrupt stoat',exact:true});
      const ctrlC=group.getByRole('button',{name:'Send Ctrl+C to stoat',exact:true});
      const ctrlB=group.getByRole('button',{name:'Send Ctrl+B to stoat',exact:true});
      await ctrlC.waitFor();
      assert.equal(await page.locator('details.scope').getAttribute('open'),null);
      await ctrlC.click();
      await group.getByRole('status').filter({hasText:'Ctrl+C sent.'}).waitFor();
      assert.equal(await ctrlC.isDisabled(),true);
      // Even a synthetic extra click cannot bypass the synchronous guard.
      await ctrlC.evaluate(b=>b.dispatchEvent(new MouseEvent('click',{bubbles:true})));
      assert.deepEqual(sent,[{key:'C-c'}]);
      await ctrlB.click();
      await group.getByRole('status').filter({hasText:'Ctrl+B sent.'}).waitFor();
      assert.deepEqual(sent,[{key:'C-c'},{key:'C-b'}]);
      await page.waitForFunction(()=>!document.querySelector('.agent-interrupt button').disabled);
      outcome='unknown';
      await ctrlC.click();
      await group.getByRole('status').filter({hasText:'not confirmed'}).waitFor();
      assert.equal(sent.length,3);
      outcome='failed';
      await ctrlB.click();
      await group.getByRole('status').filter({hasText:'recipient offline'}).waitFor();
      assert.equal(await ctrlB.isEnabled(),true);
      assert.equal(await page.locator('details.scope').getAttribute('open'),null);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      state.recipients.find(r=>r.user_id==='stoat').pane_alive=false;
      await page.waitForFunction(()=>[...document.querySelectorAll('.agent-interrupt button')].every(b=>b.disabled));
      assert.equal(await ctrlC.isDisabled(),true);
      assert.equal(await ctrlB.isDisabled(),true);
      assert.deepEqual(errors,[]);
    } finally {await page.close();}
  });
}

test('owner notes edit on the agent detail page, persist beside live status, and clear', async () => {
  const { page, state, errors } = await setup(390,844);
  let fail = false;
  await page.route('**/agents/stoat/owner-note', async route => {
    if (fail) return route.fulfill({status:403,json:{detail:{error:'owner only'}}});
    const text = route.request().postDataJSON().text;
    state.recipients[0].owner_note = text || null;
    state.recipients[0].summaries.unshift({source:'owner',text,ts:state.now});
    await route.fulfill({json:{ok:true,owner_note:text || null}});
  });
  try {
    await page.goto(base+'#/agent/stoat');
    const note = page.locator('.stage .owner-note');
    await note.waitFor();
    assert.equal(await note.count(),1);
    assert.equal(await page.locator('#agent-sidebar .owner-note').count(),0);
    await note.getByRole('button', {name:'Add owner note for stoat'}).click();
    await note.getByRole('textbox').fill('rhizome integration plan');
    await note.getByRole('button', {name:'save note'}).click();
    await note.getByText('📌 you: rhizome integration plan').waitFor();
    assert.match(await page.locator('.doing-box .now').textContent(), /Reviewing mobile/);
    await page.locator('.status-history summary').click();
    await page.getByText('you noted: rhizome integration plan').waitFor();
    await note.getByRole('button', {name:'Edit owner note for stoat'}).click();
    await note.getByRole('textbox').fill('review design');
    fail = true;
    await note.getByRole('button', {name:'save note'}).click();
    await note.getByRole('alert').filter({hasText:'owner only'}).waitFor();
    assert.equal(state.recipients[0].owner_note,'rhizome integration plan');
    fail = false;
    await note.getByRole('button', {name:'save note'}).click();
    await note.getByText('📌 you: review design').waitFor();
    await page.reload();
    await note.getByText('📌 you: review design').waitFor();
    await note.getByRole('button', {name:'Edit owner note for stoat'}).click();
    await note.getByRole('button', {name:'clear note'}).click();
    await note.getByRole('button', {name:'Add owner note for stoat'}).waitFor();
    assert.equal(state.recipients[0].owner_note,null);
    await page.goto(base+'#/');
    await page.locator('.agents-panel').waitFor();
    assert.equal(await page.locator('.owner-note').count(),0);
    await fit(page);
    assert.deepEqual(errors,[]);
  } finally { await page.close(); }
});

for (const platform of ['MacIntel','Linux x86_64']) {
  test(`terminal shortcut toggles the detail pane without losing drafts: ${platform}`, async () => {
    const {page, errors} = await setup(1440,1000,false);
    await page.addInitScript(platform => Object.defineProperty(navigator,'platform',{value:platform}),platform);
    const modifier = platform === 'MacIntel' ? 'Meta' : 'Control';
    try {
      await page.goto(base+'#/agent/stoat');
      const scope = page.locator('.scope');
      assert.equal(await scope.getAttribute('open'),null);
      const composer = page.locator('.thread .composer textarea').first();
      await composer.fill('keep this chat draft');
      await composer.press(`${modifier}+Shift+y`);
      await page.waitForFunction(() => document.querySelector('.scope').open);
      await scope.locator('pre').filter({hasText:'Reviewing mobile layouts'}).waitFor();
      assert.equal(await composer.inputValue(),'keep this chat draft');
      const input = scope.getByRole('textbox');
      await input.fill('/model');
      await input.press(`${modifier}+Shift+y`);
      await page.waitForFunction(() => !document.querySelector('.scope').open);
      assert.equal(await scope.locator('summary').evaluate(e => e === document.activeElement),true);
      await page.keyboard.press(`${modifier}+Shift+y`);
      assert.equal(await input.inputValue(),'/model');
      // Bare typing, wrong modifiers, and key repeat never toggle it.
      await page.keyboard.press('y');
      await page.keyboard.press(`${modifier}+y`);
      await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyY',shiftKey:true,repeat:true,ctrlKey:navigator.platform!=='MacIntel',metaKey:navigator.platform==='MacIntel'})));
      assert.equal(await scope.evaluate(e => e.open),true);
      await page.keyboard.press(`${modifier}+k`);
      await page.keyboard.press(`${modifier}+Shift+y`);
      assert.equal(await scope.evaluate(e => e.open),true);
      await page.keyboard.press('Escape');
      await page.keyboard.press(`${modifier}+Shift+y`);
      await page.waitForFunction(() => !document.querySelector('.scope').open);
      await scope.locator('summary').click();
      await page.keyboard.press(`${modifier}+Shift+y`);
      await page.waitForFunction(() => !document.querySelector('.scope').open);
      assert.deepEqual(errors,[]);
    } finally { await page.close(); }
  });
}


test('the spawn form offers each machine its own start folders and sends the pick', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.nodes[0].spawn_dirs = ['~/agents', '~/oa/marin'];
  state.nodes[1].spawn_dirs = ['~/agents', '~/marin'];
  await page.route('**/api/spawn-options', r => r.fulfill({ json: { harnesses: [
    { flavor: 'claude', models: [] }, { flavor: 'codex', models: [] }] } }));
  const sent = [];
  await page.route('**/agents/spawn', r => { sent.push(r.request().postDataJSON());
    r.fulfill({ json: { ok: true, user_id: 'newbie', tmux_pane: '%9', launch: 'ok' } }); });
  try {
    await page.goto(base + '#/agent/stoat');
    const form = page.locator('#agent-sidebar form.spawn');
    const folder = form.locator('select[title="start folder"]');
    await folder.waitFor();
    assert.deepEqual(await folder.locator('option').allTextContents(), ['~/agents', '~/oa/marin']);
    await folder.selectOption('~/oa/marin');
    await form.locator('button[type=submit]').click();
    for (let i = 0; i < 20 && sent.length < 1; i++) await page.waitForTimeout(50);
    await form.locator('select[title="machine"]').selectOption('karans-mbp');
    // ~/oa/marin is not a Mac folder, so the pick falls back to the Mac's first.
    assert.deepEqual(await folder.locator('option').allTextContents(), ['~/agents', '~/marin']);
    assert.equal(await folder.inputValue(), '~/agents');
    await form.locator('button[type=submit]').click();
    await form.locator('button[type=submit]', { hasText: 'spawn agent' }).waitFor();
    for (let i = 0; i < 20 && sent.length < 2; i++) await page.waitForTimeout(50);
    assert.equal(sent[0].cwd, '~/oa/marin');
    assert.equal(sent[0].node, undefined);
    assert.deepEqual([sent[1].node, sent[1].cwd], ['karans-mbp', '~/agents']);
    // A machine that lists none shows no folder choice and sends none.
    state.nodes[1].spawn_dirs = [];
    await page.reload();
    await form.locator('select[title="machine"]').selectOption('karans-mbp');
    assert.equal(await folder.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the spawn form reloads its model lists when the tab comes back into view', async () => {
  const { page, errors } = await setup(1500, 900, false);
  let pi = ['openrouter/old/model'];
  await page.route('**/api/spawn-options', r => r.fulfill({ json: { harnesses: [
    { flavor: 'claude', models: [] }, { flavor: 'pi', models: pi }] } }));
  try {
    await page.goto(base + '#/agent/stoat');
    const form = page.locator('#agent-sidebar form.spawn');
    await form.locator('select[title="harness"] option[value="pi"]').waitFor({ state: 'attached' });
    await form.locator('select[title="harness"]').selectOption('pi');
    const model = form.locator('select[title="model"]');
    assert.deepEqual(await model.locator('option').allTextContents(), ['default model', 'openrouter/old/model']);
    pi = ['openrouter/new/one', 'local/new-two'];
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await model.locator('option', { hasText: 'local/new-two' }).waitFor({ state: 'attached' });
    assert.deepEqual(await model.locator('option').allTextContents(),
      ['default model', 'openrouter/new/one', 'local/new-two']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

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
    assert.ok(await box.evaluate(e => e.scrollHeight - e.scrollTop - e.clientHeight < 10));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('chat history is tall by default: about two thirds of the window, at least 340px', async () => {
  for (const [w, h, want] of [[1500, 900, 585], [1500, 500, 340], [1500, 1600, 900]]) {
    const { page, errors } = await setup(w, h, false);
    try {
      await page.goto(base + '#/agent/stoat');
      const box = page.locator('.thread .msgs').first();
      await box.waitFor();
      assert.equal(Math.round(await box.evaluate(e => e.getBoundingClientRect().height)), want);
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

for (const stale of ['success', 'error']) {
  test(`dashboard polls skip overlap and ignore superseded ${stale} completions`, async () => {
    const {page,state,errors} = await setup(1440,900,false);
    let calls = 0, releaseOld, releaseNew, oldStarted, newStarted;
    const oldReady = new Promise(resolve => oldStarted = resolve);
    const newReady = new Promise(resolve => newStarted = resolve);
    const oldGate = new Promise(resolve => releaseOld = resolve);
    const newGate = new Promise(resolve => releaseNew = resolve);
    await page.route('**/agents/stoat/owner-note', async route => {
      state.recipients[0].owner_note = route.request().postDataJSON().text;
      await route.fulfill({json:{ok:true}});
    });
    await page.route('**/api/state', async route => {
      const number = ++calls;
      const snapshot = structuredClone(state);
      if (number === 2) {
        snapshot.recipients[0].summaries[0].text = 'STALE SNAPSHOT';
        oldStarted(); await oldGate;
        return route.fulfill({status:stale === 'error' ? 503 : 200,json:snapshot});
      }
      if (number === 3) {
        newStarted(); await newGate;
        snapshot.recipients[0].summaries[0].text = 'CURRENT SNAPSHOT';
        snapshot.messages.push({id:3,sender:'stoat',recipient:'owner',content:'fresh after queued refresh',ts:state.now,status:'delivered',attachments:[]});
      }
      if (stale === 'error' && number === 4)
        return route.fulfill({status:503,json:snapshot});
      if (stale === 'error' && number >= 5)
        snapshot.recipients[0].summaries[0].text = 'RECOVERED SNAPSHOT';
      await route.fulfill({json:snapshot});
    });
    try {
      await page.goto(base+'#/agent/stoat');
      await page.locator('.doing-box .now').filter({hasText:'Reviewing mobile'}).waitFor();
      await oldReady;
      // At least one more periodic tick occurs while request 2 is held.
      await page.waitForTimeout(2200);
      assert.equal(calls,2);
      await page.locator('.stage').getByRole('button',{name:'Add owner note for stoat'}).click();
      await page.locator('.stage .owner-note textarea').fill('refresh after mutation');
      await page.locator('.stage .owner-note').getByRole('button',{name:'save note'}).click();
      await page.locator('.stage .owner-note').getByRole('button',{name:'Add owner note for stoat'}).waitFor();
      assert.equal(calls,2); // mutation refresh coalesces, rather than overlaps
      releaseOld(); await newReady;
      assert.match(await page.locator('.doing-box .now').innerText(),/Reviewing mobile/);
      assert.equal(await page.locator('header.top .beacon.down').count(),0);
      releaseNew();
      await page.locator('.doing-box .now').filter({hasText:'CURRENT SNAPSHOT'}).waitFor();
      await page.locator('.msg.fresh[data-message-id="3"]').waitFor();
      assert.equal(calls,3);
      if (stale === 'error') {
        await page.locator('header.top .beacon.down').waitFor();
        await page.locator('.doing-box .now').filter({hasText:'RECOVERED SNAPSHOT'}).waitFor();
        assert.equal(await page.locator('header.top .beacon.down').count(),0);
      }
      assert.deepEqual(errors,[]);
    } finally { releaseOld(); releaseNew(); await page.close(); }
  });
}

test('a refresh queued at poll completion gets its own fresh snapshot', async () => {
  const {page,state,errors} = await setup(1440,900,false);
  let calls=0, noteRequested;
  const noteReady=new Promise(resolve => noteRequested=resolve);
  await page.exposeFunction('noteRequested',()=>noteRequested());
  await page.addInitScript(() => {
    const originalFetch=window.fetch.bind(window);
    window.fetch=(input,options)=> {
      if (String(input).endsWith('/agents/stoat/owner-note')) {
        return new Promise(resolve => {
          window.releaseNote=()=>resolve(new Response('{}',{status:200}));
          window.noteRequested();
        });
      }
      return originalFetch(input,options);
    };
    window.__TAURI__={core:{invoke:()=>{
      window.releaseNote?.();
      return Promise.resolve();
    }}};
  });
  await page.route('**/api/state',async route=>{
    const number=++calls;
    const snapshot=structuredClone(state);
    snapshot.recipients[0].summaries[0].text=`snapshot ${number}`;
    if(number===2) {
      await noteReady;
      // Changed attention invokes the bridge during snapshot application.
      // This settles the mutation before the poll's promise finalizer runs.
      snapshot.recipients[1].activity.status='idle';
    }
    if(number>=3) snapshot.recipients[0].owner_note='saved note';
    await route.fulfill({json:snapshot});
  });
  try {
    await page.goto(base+'#/agent/stoat');
    await page.locator('.doing-box .now').filter({hasText:'snapshot 1'}).waitFor();
    await page.locator('.stage').getByRole('button',{name:'Add owner note for stoat'}).click();
    await page.locator('.stage .owner-note textarea').fill('saved note');
    await page.locator('.stage .owner-note').getByRole('button',{name:'save note'}).click();
    await page.locator('.stage .owner-note textarea').waitFor({state:'detached'});
    // A queued refresh must complete now, without waiting for the next 2s tick.
    await page.locator('.stage .owner-note').getByText('📌 you: saved note').waitFor({timeout:1000});
    assert.equal(calls,3);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});


test('hive stop corner appears only during bee drags and preserves registration', async () => {
  const {page,state,errors} = await setup(1440,1000,false);
  await page.emulateMedia({reducedMotion:'reduce'});
  let outcome='failed';
  const mutations=[];
  page.on('request',r=>{if(r.method()!=='GET') mutations.push(new URL(r.url()).pathname);});
  await page.route('**/agents/stoat/stop',async route=>{
    if(outcome==='failed') return route.fulfill({status:500,json:{detail:{error:'node busy'}}});
    if(outcome==='unknown') return route.fulfill({status:502,json:{detail:{error:'lost reply',status:'unknown'}}});
    state.recipients[0].pane_alive=false;
    await route.fulfill({json:{ok:true}});
  });
  const drag=async()=>{
    const bee=await page.evaluate(()=>{
      const b=window.__hive.bees().get('stoat');
      const r=document.querySelector('canvas').getBoundingClientRect();
      return{x:r.x+b.x,y:r.y+b.y};
    });
    const zone=page.locator('.hive-trash-zone');
    assert.equal(await zone.isVisible(),false);
    await page.mouse.move(bee.x,bee.y);
    await page.mouse.down();
    assert.equal(await zone.isVisible(),false);
    await page.mouse.move(bee.x+8,bee.y+8,{steps:2});
    await zone.waitFor({state:'visible'});
    assert.match(await zone.innerText(),/Stop agent/);
    const box=await zone.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:10});
    assert.equal(await zone.evaluate(e=>e.classList.contains('over')),true);
    await page.mouse.up();
    assert.equal(await zone.isVisible(),false);
  };
  try {
    await page.goto(base+'#/');
    await page.waitForFunction(()=>window.__hive?.bees().has('stoat'));
    const canvas=page.locator('canvas');
    assert.match(await canvas.getAttribute('aria-label'),/drop a bee.*stop its agent.*resume agent/);
    assert.equal(await page.locator('.hive-trash-zone').isVisible(),false);
    await drag();
    const prompt=await answer(page,'cancel');
    assert.match(prompt,/Stop stoat on karans-linux/);
    assert.match(prompt, /"resume agent" on its page brings it back/);
    assert.deepEqual(mutations,[]);
    await drag();
    await answer(page);
    await page.getByRole('status').filter({hasText:'Could not stop agent: node busy'}).waitFor();
    assert.equal(state.recipients[0].pane_alive,true);
    outcome='unknown';
    await drag();
    await answer(page);
    await page.getByRole('status').filter({hasText:'Stop not confirmed'}).waitFor();
    assert.equal(state.recipients[0].pane_alive,true);
    outcome='ok';
    await drag();
    await answer(page);
    await page.waitForFunction(()=>!window.__hive.bees().has('stoat'));
    assert.equal(state.recipients.some(r=>r.user_id==='stoat'),true);
    assert.equal(state.recipients[0].team_id,1);
    assert.equal(state.tasks[0].assignee,'stoat');
    assert.deepEqual(mutations,Array(3).fill('/agents/stoat/stop'));
    assert.equal(await page.locator('.hive-trash-zone').isVisible(),false);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

for (const width of [390,1440]) {
  test(`agent switcher previews and searches note before latest status: ${width}`, async () => {
    const {page,state,errors}=await setup(width,900,width<1000);
    const note='Rhizome integration plan '+('long preview '.repeat(24))+'needle-at-end';
    state.recipients[0].owner_note=note;
    state.recipients[0].summaries=[{source:'owner',text:'ignored owner history'}, {source:'agent',text:'overridden runtime update'}];
    state.recipients[1].summaries=[{source:'owner',text:'ignored owner history'}, {source:'title',text:'Investigating query latency'}, {source:'agent',text:'outdated runtime update'}];
    try {
      await page.goto(base+'#/');
      await page.locator('.quick-switch-launchers > button').last().click();
      const dialog=page.getByRole('dialog',{name:'Switch agent'});
      await dialog.waitFor();
      const stoat=dialog.locator('#switch-agent-stoat');
      const preview=stoat.locator('.quick-switch-summary');
      assert.equal(await preview.innerText(),'📌 note: '+note);
      assert.equal(await preview.getAttribute('title'),'📌 note: '+note);
      assert.match(await stoat.locator('small').first().innerText(),/agent-swarm · karans-linux · working/);
      const clipped=await preview.evaluate(el=>{
        const s=getComputedStyle(el);
        return{whiteSpace:s.whiteSpace,overflow:s.overflow,textOverflow:s.textOverflow,clipped:el.scrollWidth>el.clientWidth};
      });
      assert.deepEqual(clipped,{whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',clipped:true});
      const rect=await dialog.boundingBox();
      assert.ok(rect.x>=0 && rect.x+rect.width<=width+1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      const input=dialog.getByRole('combobox');
      await input.fill('rhizome needle-at-end');
      assert.equal(await dialog.getByRole('option').count(),1);
      assert.equal(await dialog.getByRole('option').locator('b').innerText(),'stoat');
      await input.fill('overridden runtime update');
      assert.equal(await dialog.getByRole('option').count(),0);
      await input.fill('query latency');
      assert.equal(await dialog.getByRole('option').count(),1);
      assert.equal(await dialog.getByRole('option').locator('.quick-switch-summary').innerText(),'Investigating query latency');
      await input.fill('ignored owner history');
      assert.equal(await dialog.getByRole('option').count(),0);
      await input.fill('outdated runtime update');
      assert.equal(await dialog.getByRole('option').count(),0);
      assert.deepEqual(errors,[]);
    } finally {await page.close();}
  });
}

test('sidebar chip and tile tooltips prefer owner note and fall back to current status', async () => {
  const {page,state,errors}=await setup(1440,900,false);
  state.recipients[0].owner_note='Pinned integration plan';
  state.recipients[0].summaries=[{source:'owner',text:'old owner history'}, {source:'agent',text:'Current runtime fallback'}];
  state.recipients[1].summaries=[{source:'owner',text:'old owner history'}, {source:'title',text:'Current status from title'}, {source:'agent',text:'older status'}];
  try {
    await page.goto(base+'#/');
    const sidebar=page.locator('#agent-sidebar');
    const chip=sidebar.locator('.team-mate[href="#/agent/stoat"]');
    await chip.waitFor();
    await chip.hover();
    const title=await chip.getAttribute('title');
    assert.match(title,/stoat · karans-linux · working/);
    assert.match(title,/📌 note: Pinned integration plan/);
    assert.doesNotMatch(title,/Current runtime fallback|old owner history/);
    const other=sidebar.locator(`.team-mate[href="#/agent/${names[1]}"]`);
    assert.match(await other.getAttribute('title'),/Current status from title/);
    assert.doesNotMatch(await other.getAttribute('title'),/old owner history|older status/);
    assert.doesNotMatch(await sidebar.innerText(),/Pinned integration plan|Current runtime fallback/);
    await sidebar.getByRole('button',{name:'tiles',exact:true}).click();
    const tile=sidebar.locator('.bee-tile[href="#/agent/stoat"]');
    await tile.waitFor();
    await tile.hover();
    assert.equal(await tile.getAttribute('title'),title);
    assert.match(await sidebar.locator(`.bee-tile[href="#/agent/${names[1]}"]`).getAttribute('title'),/Current status from title/);
    assert.doesNotMatch(await sidebar.innerText(),/Pinned integration plan|Current runtime fallback/);
    state.recipients[0].owner_note=null;
    await page.waitForFunction(()=>document.querySelector('#agent-sidebar .bee-tile[href="#/agent/stoat"]')?.title.includes('Current runtime fallback'));
    assert.doesNotMatch(await tile.getAttribute('title'),/📌 note:|old owner history|Pinned integration plan/);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

for (const width of [390, 1500]) {
  test(`explicit notifications at ${width}px: permission needs a click, bells in thread and Chats, hidden alerts open agent`, async () => {
    const {page, state, errors} = await setup(width, 900, width < 500);
    try {
      await page.addInitScript(() => {
        window.notificationRequests = 0;
        window.notices = [];
        window.testHidden = false;
        Object.defineProperty(document, 'hidden', {get: () => window.testHidden});
        window.Notification = class {
          static permission = 'default';
          static async requestPermission() { window.notificationRequests++; this.permission = 'granted'; return 'granted'; }
          constructor(title, options) { this.title = title; this.options = options; window.notices.push(this); }
          close() { this.closed = true; }
        };
      });
      // The hub sends notify: 0 on ordinary messages; that must not render as "0".
      for (const m of state.messages) m.notify = 0;
      state.messages[1].notify = 1; // Existing history: draw the bell, no system alert.
      state.messages[1].ts += 1;
      await page.goto(`${base}#/agent/${names[0]}`);
      await page.locator('.thread .notification-mark').waitFor();
      assert.deepEqual((await page.locator('.thread .tag').allInnerTexts()).filter(t => /^0/.test(t.trim())), []);
      assert.equal(await page.evaluate(() => window.notificationRequests), 0);
      assert.equal(await page.evaluate(() => window.notices.length), 0);
      await page.getByRole('button', {name: 'enable notifications', exact: true}).click();
      await page.getByRole('button', {name: 'enable notifications', exact: true}).waitFor({state:'detached'});
      assert.equal(await page.evaluate(() => window.notificationRequests), 1);
      await page.goto(`${base}#/chats`);
      await page.locator('.chat-line .notification-mark').waitFor();
      assert.deepEqual((await page.locator('.chat-line').allInnerTexts()).filter(t => /^0/.test(t.trim())), []);
      // Wait for the initial snapshot before adding a new notification.
      await page.evaluate(() => { window.testHidden = true; });
      state.messages.push({id: 9001, sender: names[0], recipient: 'owner', content: 'Fake long job finished',
        ts: Date.now() / 1000, status: 'delivered', notify: 1});
      await page.waitForFunction(() => window.notices.length === 1);
      assert.deepEqual(await page.evaluate(() => [window.notices[0].title, window.notices[0].options.body]),
        [names[0], 'Fake long job finished']);
      await page.evaluate(() => window.notices[0].onclick());
      await page.waitForFunction(agent => location.hash === `#/agent/${agent}`, names[0]);
      await page.locator('[data-message-id="9001"] .notification-mark').waitFor();
      assert.equal(await page.evaluate(() => window.notices[0].closed), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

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

test('the model label switches a Codex agent and shows why a switch failed', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  await page.route('**/api/spawn-options', r => r.fulfill({ json: { harnesses: [
    { flavor: 'codex', models: ['gpt-6.1-sol', 'gpt-6-luna'] }] } }));
  const sent = [];
  let fail = false;
  await page.route('**/agents/stoat/switch-model', r => {
    sent.push(r.request().postDataJSON());
    if (fail) return r.fulfill({ status: 502, json: { detail: {
      error: 'timed out waiting for the /model picker', screen: '› Ask Codex\n  GPT-6-Luna medium · ~/x' } } });
    state.recipients[0].model = 'gpt-6-luna';
    return r.fulfill({ json: { ok: true, user_id: 'stoat', model: 'gpt-6-luna' } });
  });
  await page.route('**/agents/stoat/model', r => { throw new Error('a switchable agent must not just be relabelled'); });
  try {
    await page.goto(base + '#/agent/stoat');
    const label = page.locator('button.model-label').first();
    assert.match(await label.getAttribute('title'), /^Switch this agent's model/);
    await label.click();
    // A real dropdown lists every known model, not just ones matching the box.
    const pick = page.getByRole('combobox', { name: 'Model for stoat' });
    assert.equal(await pick.evaluate(el => el.tagName), 'SELECT');
    assert.deepEqual(await pick.locator('option').allTextContents(), ['gpt-6.1-sol', 'gpt-6-luna', 'other…']);
    await pick.selectOption('gpt-6-luna');
    await page.getByRole('button', { name: 'switch', exact: true }).click();
    await page.locator('button.model-label', { hasText: 'gpt-6-luna' }).first().waitFor();
    assert.deepEqual(sent, [{ model: 'gpt-6-luna' }]);

    fail = true;
    await page.locator('button.model-label').first().click();
    await pick.selectOption({ label: 'other…' });
    const input = page.getByRole('textbox', { name: 'Model for stoat' });
    await input.fill('gpt-6.1-sol');
    await input.press('Enter');
    const message = await answer(page);
    assert.match(message, /^Could not switch stoat to gpt-6\.1-sol: timed out waiting for the \/model picker/);
    assert.match(message, /Last screen:\n› Ask Codex\n {2}GPT-6-Luna medium/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('an agent stopped by an error shows a red ! on its bee, with the error on hover', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const line = '■ You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at 1:32 PM.';
  const sick = state.recipients[2];
  sick.activity = { status: 'idle', detail: null, error: line, since: state.now };
  try {
    await page.goto(base + '#/');
    const row = page.locator('#agent-sidebar .team-mate', { hasText: sick.user_id });
    const badge = row.locator('svg.agent-bee .bee-error');
    await badge.waitFor();
    assert.equal(await badge.locator('title').textContent(), line);
    assert.match(await row.locator('svg.agent-bee').getAttribute('aria-label'), /error: ■ You’ve hit your usage limit/);
    // The small sidebar bee also gets a readable mark beside the name.
    assert.equal(await row.locator('.agent-error-mark').getAttribute('title'), line);
    // Only the agent with the error is marked.
    assert.equal(await page.locator('#agent-sidebar .bee-error').count(), 1);
    assert.equal(await page.locator('#agent-sidebar .agent-error-mark').count(), 1);
    await page.goto(base + `#/agent/${encodeURIComponent(sick.user_id)}`);
    await page.locator('.fhead svg.agent-bee .bee-error').waitFor();
    assert.equal(await page.locator('.fhead .agent-error').textContent(), `! ${line}`);
    // It clears when the hub stops reporting it.
    sick.activity = { status: 'working', detail: null, error: null, since: state.now };
    await page.locator('.fhead .bee-error').waitFor({ state: 'detached', timeout: 15000 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('agent switcher lists recently opened agents first and works without storage', async () => {
  const {page,state,errors}=await setup(1440,900,false);
  const names=async()=>page.locator('dialog[open] [role=option] b').allInnerTexts();
  // The visit is saved after the agent view renders, not when the hash changes.
  const seen=u=>u in JSON.parse(localStorage.getItem('agent-swarm:agent-opened')||'{}');
  const openSwitcher=async()=>{
    await page.locator('.quick-switch-launchers > button:not([disabled])').last().waitFor();
    await page.keyboard.press('Control+k');
    await page.getByRole('dialog',{name:'Switch agent'}).waitFor();
  };
  try {
    await page.goto(base+'#/');
    await openSwitcher();
    const before=await names();
    await page.keyboard.press('Escape');
    const [first,second,third]=[before.at(-1),before.at(-2),before[0]];
    for (const user of [first,second]) {
      await page.goto(base+'#/agent/'+encodeURIComponent(user));
      await page.waitForFunction(seen,user);
    }
    await openSwitcher();
    let order=await names();
    assert.deepEqual(order.slice(0,2),[second,first]);
    // Agents never opened keep the old order after the opened ones.
    assert.deepEqual(order.slice(2),before.filter(u=>u!==first&&u!==second));
    // Opening from the switcher counts too, and the order survives a reload.
    await page.locator('dialog[open]').getByRole('combobox').fill(third);
    await page.keyboard.press('Enter');
    await page.waitForFunction(seen,third);
    await page.reload();
    await openSwitcher();
    order=await names();
    assert.deepEqual(order.slice(0,3),[third,second,first]);
    await page.keyboard.press('Escape');
    // Broken or blocked storage falls back to the plain order.
    await page.evaluate(()=>localStorage.setItem('agent-swarm:agent-opened','not json'));
    await page.reload();
    await openSwitcher();
    assert.deepEqual(await names(),before);
    await page.keyboard.press('Escape');
    await page.addInitScript(()=>{
      Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked');}});
    });
    await page.reload();
    await openSwitcher();
    assert.deepEqual(await names(),before);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

for (const width of [390, 1280]) {
  test(`agent page disclosure and restart at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 800, width === 390);
    const agent = state.recipients.find(r => r.user_id === 'stoat');
    agent.compact_command = '/compact';
    // Exercise a remote agent through the same hub endpoint.
    agent.node = 'karans-mbp';
    const requests = [];
    let activity = 'idle';
    let forcedError = false;
    const launch = "cd '/Users/fake/project with spaces' && codex resume fake-session";
    await page.route('**/agents/stoat/restart', async route => {
      assert.equal(route.request().method(), 'POST');
      const payload = route.request().postDataJSON();
      requests.push(payload);
      if (activity === 'offline') {
        return route.fulfill({ json: { ok: true, status: 'skipped', reason: 'cannot observe tmux on node karans-mbp' } });
      }
      if (activity === 'working' && !payload.force) {
        return route.fulfill({ json: { ok: true, status: 'skipped',
          reason: 'Wait for a quieter moment', forceable: true, activity: 'working' } });
      }
      if (payload.dry_run && payload.force && forcedError) {
        return route.fulfill({ json: { ok: true, status: 'skipped', reason: 'its pane is not verified' } });
      }
      if (payload.dry_run) return route.fulfill({ json: { ok: true, status: 'planned', node: agent.node, pane: '%100', launch } });
      if (payload.force) return route.fulfill({ json: { ok: false, status: 'blocked', reason: 'a confirmation prompt blocked the harness' } });
      return route.fulfill({ json: { ok: true, status: 'restarted', node: agent.node, pane: '%100' } });
    });

    try {
      await page.goto(base + '#/agent/stoat');
      const controls = page.locator('.agent-controls');
      const more = controls.getByRole('button', { name: 'more', exact: true });
      const less = controls.getByRole('button', { name: 'less', exact: true });
      const restart = controls.getByRole('button', { name: 'restart agent', exact: true });
      const stop = controls.getByRole('button', { name: 'stop agent', exact: true });
      await more.waitFor();
      assert.deepEqual(await controls.getByRole('button').allTextContents(), ['copy pane', 'compact', 'more']);
      assert.equal(await more.getAttribute('aria-expanded'), 'false');
      assert.equal(await restart.count(), 0);
      await more.focus();
      await page.keyboard.press('Enter');
      assert.equal(await less.getAttribute('aria-expanded'), 'true');
      assert.equal(await restart.isVisible(), true);
      assert.equal(await stop.isVisible(), true);
      assert.equal(await controls.locator('code').textContent(), 'switch-client -t %100');
      await page.reload();
      await less.waitFor();
      assert.equal(await restart.isVisible(), true);
      await less.click();
      await page.reload();
      await more.waitFor();
      assert.equal(await restart.count(), 0);
      await more.click();

      const dialog = page.getByRole('dialog', { name: 'Restart stoat' });
      const apply = dialog.getByRole('button', { name: 'restart', exact: true });
      const force = dialog.getByRole('checkbox', { name: 'Force restart' });
      await restart.click();
      assert.equal(await dialog.locator('pre').textContent(), launch);
      assert.deepEqual(requests, [{ force: false, dry_run: true }]);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.equal(requests.length, 1);
      assert.equal(await restart.evaluate(el => el === document.activeElement), true);

      await restart.click();
      await apply.click();
      await controls.getByRole('status').getByText('Restarted on karans-mbp in pane %100.').waitFor();
      assert.deepEqual(requests.slice(1), [{ force: false, dry_run: true }, { force: false, dry_run: false }]);

      activity = 'working';
      forcedError = true;
      await restart.click();
      await dialog.getByText('Agent is currently working. Restarting may interrupt an active turn.', { exact: true }).waitFor();
      assert.equal(await force.isChecked(), false);
      assert.equal(await apply.isDisabled(), true);
      await force.check();
      await dialog.getByRole('alert').getByText('its pane is not verified').waitFor();
      assert.equal(await apply.isDisabled(), true);
      await force.uncheck();
      forcedError = false;
      await force.check();
      assert.equal(await dialog.locator('pre').textContent(), launch);
      assert.deepEqual(requests.slice(3), [
        { force: false, dry_run: true }, { force: true, dry_run: true }, { force: true, dry_run: true },
      ]);
      await force.uncheck();
      assert.equal(await dialog.locator('pre').textContent(), launch);
      assert.equal(await apply.isDisabled(), true);
      await force.check();
      await apply.click();
      await controls.getByRole('status').getByText(/Could not restart agent: a confirmation prompt blocked/).waitFor();
      assert.deepEqual(requests.at(-1), { force: true, dry_run: false });

      activity = 'offline';
      await restart.click();
      await controls.getByRole('status').getByText(/Could not plan restart: cannot observe tmux/).waitFor();
      assert.equal(await dialog.count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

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
      await assertFeedback('checking again', 'warning', '--honey');
      await assertFeedback('delivered', 'sent', '--moss');
      assert.equal(attempts, 2);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('an unchanged state answers 304 and the page keeps what it shows', async () => {
  const {page,state,errors} = await setup(1440,900,false);
  const sent = [];
  await page.route('**/api/state', async route => {
    const tag = route.request().headers()['if-none-match'] || null;
    sent.push(tag);
    if (tag === '"e1"') return route.fulfill({status:304,headers:{ETag:'"e1"'}});
    await route.fulfill({json:{...state,stamps:{tasks:'t1'}},headers:{ETag:'"e1"'}});
  });
  try {
    await page.goto(base+'#/agent/stoat');
    await page.locator('.doing-box .now').filter({hasText:'Reviewing mobile'}).waitFor();
    await page.waitForTimeout(4500);
    assert.ok(sent.length >= 3, `polls: ${sent.length}`);
    assert.equal(sent[0], null);
    assert.ok(sent.slice(1).every(tag => tag === '"e1"'), JSON.stringify(sent));
    assert.match(await page.locator('.doing-box .now').innerText(), /Reviewing mobile/);
    assert.equal(await page.locator('header.top .beacon.down').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('task history searches done tasks the polled state leaves out', async () => {
  const {page,state,errors} = await setup(1440,900,false);
  state.task_counts = {open:1, picked_up:1, done:2};
  const old = {id:12,title:'Archived spreadsheet cleanup',status:'done',assignee:'ferret',created_at:now-90000,updated_at:now-86000,note:'done long ago',depends_on:[],attachments:[]};
  await page.route('**/tasks', route => route.fulfill({json:{tasks:[...state.tasks, old]}}));
  try {
    await page.goto(base+'#/tasks');
    await page.locator('.h-title').filter({hasText:'Archived spreadsheet cleanup'}).waitFor();
    await page.locator('.h-title').filter({hasText:'Preserve working halos'}).waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
