// Replying to one comment in the task window (#1268): the target over the box,
// who gets it, and the quote that leads back to the original.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';
import { inSight } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

const LONG = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join('\n');

// stoat holds the task; ferret and a retired agent wrote in its thread too.
async function open({ width = 1280, height = 900, reducedMotion = 'reduce', change = () => {} } = {}) {
  const phone = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion });
  await page.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__copied.push(text); } } });
  });
  const state = fixture(), task = state.tasks.find(t => t.id === 73), now = Date.now() / 1000;
  const c = (id, author, ago, body, more) => ({ id, task_id: 73, author, body, created_at: now - ago, attachments: [], kind: 'comment', readers: null, reply_to: null, ...more });
  Object.assign(task, { team_id: 1, attachments: [], description: 'Try both.' });
  state.comments = { 73: [
    c(1, 'ferret', 9000, `The first plan\n${LONG}`), c(2, 'stoat', 8000, 'I have the mini run ready.'),
    c(3, 'ferret', 7000, 'Shall I start the big run now?'), c(4, 'owner', 6000, 'Wait a moment.', { readers: ['stoat'] }),
    c(5, 'gone~1', 5000, 'My last words.'), c(6, 'backup.service', 4000, 'The backup failed.'), c(7, 'stoat', 100, 'Waiting.'),
  ] };
  for (const t of state.tasks) t.team_id ??= 1;
  change(state, task, c);
  Object.assign(task, { comment_count: state.comments[73].length, last_comment_at: state.comments[73].at(-1).created_at });
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
  await mock(page, state);
  const posts = [];
  page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/tasks/73/comments')) posts.push(r.postDataJSON()); });
  await page.goto(`${base}#/tasks`);
  const opener = page.locator('.htile').filter({ has: page.locator('.h-id', { hasText: '#73' }) }).locator('.task-open').first();
  await opener.click();
  const win = page.locator('dialog.task-details'), comment = id => win.locator(`[data-comment-id="${id}"]`);
  await comment(1).waitFor();
  const press = async el => (phone ? el.tap() : el.click());
  return { page, errors, state, win, comment, posts, press, opener, to: win.getByLabel('Who gets this comment'),
    reply: id => press(win.getByRole('button', { name: `Reply to comment ${id}`, exact: true })),
    more: async id => press(await inSight(win.getByRole('button', { name: `More for comment ${id}`, exact: true }))),
    target: win.locator('.compose-reply'), menu: win.getByRole('menu'), said: win.locator('.text-form-status'),
    box: win.getByRole('textbox', { name: 'Comment on task #73' }),
    quote: id => comment(id).locator('.reply-quote'),
    inView: id => comment(id).evaluate(el => {
      const [c, b, bar] = [el, el.closest('.task-details-body'), document.querySelector('.thread-bar')].map(x => x.getBoundingClientRect());
      return c.top >= bar.bottom - 1 && c.top < b.bottom || JSON.stringify([c.top, c.bottom, b.top, b.bottom, bar.top, bar.bottom]);
    }) };
}

for (const [width, height] of [[1280, 900], [390, 844]]) {
  test(`${width} px: a reply shows its target, goes to that comment's author, and the box is normal after it`, async () => {
    const { page, errors, comment, posts, to, reply, target, said, box, quote, win } = await open({ width, height });
    try {
      assert.equal(await target.count(), 0);
      await reply(3);
      assert.match(await target.innerText(), /^Replying to ferret: Shall I start the big run now\?/);
      assert.equal(await box.evaluate(el => el === document.activeElement), true, 'typing starts at once');
      assert.equal(await box.getAttribute('placeholder'), 'Reply to ferret · Enter to post');
      assert.deepEqual(await to.locator('option').allInnerTexts(), ['ferret', 'stoat · has the task', 'this thread · 2', 'team agent-swarm · 3', 'nobody']);
      const wide = await win.evaluate(el => [el, el.querySelector('.task-details-body'), el.querySelector('.task-thread-form')].map(x => x.scrollWidth - x.clientWidth));
      assert.deepEqual(wide, [0, 0, 0]);
      await box.fill('yes');
      await box.press('Enter');
      await said.filter({ hasText: /^Posted and sent to ferret\.$/ }).waitFor();
      const { client_id, ...post } = posts[0];
      assert.deepEqual(post, { body: 'yes', to: 'author', reply_to: 3 });
      assert.equal(await target.count(), 0);
      assert.equal(await to.inputValue(), 'assignee');
      assert.equal(await box.inputValue(), '');
      // The posted comment shows whose words it answers.
      const id = await comment(9007).getAttribute('data-comment-id');
      assert.equal(await quote(id).innerText().then(t => t.replace(/\s+/g, ' ')), 'ferret Shall I start the big run now?');
      await box.fill('and a plain one'); await box.press('Enter');
      await said.filter({ hasText: /^Posted and sent to stoat\.$/ }).waitFor();
      assert.deepEqual(Object.keys(posts[1]).sort(), ['body', 'client_id', 'to']);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the owner picks someone else for a reply; another target or a cancel starts the choice again', async () => {
  const { page, errors, win, to, posts, reply, target, box, said } = await open();
  try {
    await reply(3);
    await to.selectOption('assignee');
    await box.fill('for the holder');
    await reply(2);
    assert.equal(await to.inputValue(), 'author');
    assert.deepEqual((await to.locator('option').allInnerTexts()).slice(0, 2), ['stoat', 'this thread · 2'], 'the author holds the task: named once');
    assert.equal(await box.inputValue(), 'for the holder', 'the draft stays');
    await reply(3);
    await to.selectOption('thread');
    await win.getByRole('button', { name: 'Cancel reply' }).click();
    assert.equal(await target.count(), 0);
    assert.equal(await to.inputValue(), 'assignee');
    assert.equal(await box.inputValue(), 'for the holder');
    await reply(3);
    await to.selectOption('assignee');
    await box.press('Enter');
    await said.filter({ hasText: /^Posted and sent to stoat\.$/ }).waitFor();
    assert.deepEqual([posts[0].to, posts[0].reply_to], ['assignee', 3]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a reply to the owner, a service or an agent that is gone goes to the assignee', async () => {
  const { page, errors, to, reply, target, box } = await open();
  try {
    for (const [id, who] of [[4, 'you'], [5, 'gone~1'], [6, 'backup.service']]) {
      await reply(id);
      assert.match(await target.innerText(), new RegExp(`^Replying to ${who}:`));
      assert.equal(await to.inputValue(), 'assignee');
      assert.equal(await box.getAttribute('placeholder'), 'Reply to stoat · Enter to post');
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('Esc closes the menu, then the reply, then the window', async () => {
  const { page, errors, win, comment, reply, target, menu, box } = await open();
  try {
    await reply(3);
    await (await inSight(comment(2).locator('.bubble'))).click({ button: 'right' });
    await menu.waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual([await menu.count(), await target.count(), await win.count()], [0, 1, 1]);
    await box.focus();
    await page.keyboard.press('Escape');
    assert.deepEqual([await target.count(), await win.count()], [0, 1]);
    await page.keyboard.press('Escape');
    await win.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the menu replies with the selected words, and copies the comment', async () => {
  const { page, errors, comment, posts, target, menu, box, said } = await open();
  try {
    await inSight(comment(3));
    await comment(3).locator('.md').evaluate(el => {
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode(), range = document.createRange();
      const at = text.data.indexOf('the big run');
      range.setStart(text, at); range.setEnd(text, at + 11);
      getSelection().removeAllRanges(); getSelection().addRange(range);
    });
    const at = await page.evaluate(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await menu.getByRole('menuitem', { name: 'reply' }).click();
    assert.match(await target.innerText(), /^Replying to ferret: “the big run”/);
    await box.fill('not this one'); await box.press('Enter');
    await said.filter({ hasText: /^Posted and sent to ferret\.$/ }).waitFor();
    assert.equal(posts[0].body, '> the big run\n\nnot this one');
    await (await inSight(comment(2).locator('.bubble'))).click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'copy text' }).click();
    assert.deepEqual(await page.evaluate(() => window.__copied), ['I have the mini run ready.']);
    assert.equal(await menu.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('on a phone the menu has a button, and it stays inside the screen', async () => {
  const { page, errors, win, more, menu, target } = await open({ width: 390, height: 844 });
  try {
    for (const name of ['Reply to comment 3', 'More for comment 3']) {
      const b = await win.getByRole('button', { name, exact: true }).boundingBox();
      assert.ok(b.width >= 44 && b.height >= 44, JSON.stringify(b));
    }
    await more(3);
    const b = await menu.boundingBox();
    assert.ok(b.x >= 0 && b.x + b.width <= 390 && b.y >= 0 && b.y + b.height <= 844, JSON.stringify(b));
    await menu.getByRole('menuitem', { name: 'reply' }).tap();
    assert.match(await target.innerText(), /^Replying to ferret:/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [width, height] of [[1280, 900], [390, 844]]) {
  test(`${width} px: a quote leads to its original and marks it, also when that was cut`, async () => {
    const { page, errors, comment, quote, inView, press } = await open({ width, height, reducedMotion: 'no-preference', change: (state, _, c) => {
      state.comments[73].push(c(8, 'owner', 50, 'To the plan.', { reply_to: 1 }), c(9, 'owner', 40, 'To the question.', { reply_to: 3 }));
    } });
    try {
      const cut = () => comment(1).locator('.is-cut').count();
      assert.equal(await cut(), 1);
      for (const [from, original] of [[8, 1], [9, 3], [8, 1]]) {
        await press(quote(from));
        await page.locator(`.reply-highlight[data-comment-id="${original}"]`).waitFor();
        assert.equal(await inView(original), true, `the start of ${original} is in sight`);
        assert.equal(await comment(original).evaluate(el => el === document.activeElement), true);
      }
      assert.equal(await cut(), 0, 'and it is shown whole');
      await page.waitForFunction(() => !document.querySelector('.reply-highlight')); // the mark goes by itself
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('a quote whose original is not in the thread says so', async () => {
  const { page, errors, quote } = await open({ change: (state, _, c) => { state.comments[73].push(c(8, 'owner', 50, 'Yes.', { reply_to: 999 })); } });
  try {
    assert.match(await quote(8).innerText(), /comment 999\s+The original comment is no longer here\./);
    assert.equal(await quote(8).isDisabled(), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('after a lost answer the draft, its target and its id stay; another target is another post', async () => {
  const { page, errors, posts, reply, target, box, said, to } = await open();
  await page.route('**/tasks/73/comments', r => (r.request().method() === 'POST' ? r.abort('connectionreset') : r.fallback()));
  try {
    const press = async () => { const n = posts.length; await page.waitForTimeout(1100); await box.press('Enter');
      while (posts.length === n) await page.waitForTimeout(20); await said.filter({ hasText: 'Unknown whether it was posted; draft kept.' }).waitFor(); };
    await reply(3);
    await box.fill('yes');
    await press(); await press();
    assert.match(await target.innerText(), /^Replying to ferret:/);
    assert.equal(await to.inputValue(), 'author');
    await reply(1);
    await press();
    const [a, b, c] = posts;
    assert.deepEqual(a, b);
    assert.deepEqual([c.reply_to, c.to], [1, 'author']);
    assert.notEqual(c.client_id, a.client_id);
    assert.deepEqual(errors.filter(e => !/Failed to load resource|ERR_/.test(e)), []);
  } finally { await page.close(); }
});

test('while a reply is on its way, its target cannot change', async () => {
  const { page, errors, win, posts, reply, target, box, said } = await open();
  let release; const held = new Promise(done => { release = done; });
  await page.route('**/tasks/73/comments', async r => { if (r.request().method() === 'POST') await held; return r.fallback(); });
  try {
    await reply(3);
    await box.fill('yes'); await box.press('Enter');
    while (!posts.length) await page.waitForTimeout(20);
    await win.locator('.msg-reply[aria-label="Reply to comment 2"]:disabled').waitFor();
    assert.equal(await win.getByRole('button', { name: 'Cancel reply' }).isDisabled(), true);
    release();
    await said.filter({ hasText: /^Posted and sent to ferret\.$/ }).waitFor();
    assert.equal(await target.count(), 0);
    await win.locator('.msg-reply[aria-label="Reply to comment 2"]:enabled').waitFor();
    assert.deepEqual(errors, []);
  } finally { release(); await page.close(); }
});
