// A task with a long thread (#1287): the window has one part of it at a time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

const LONG = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n');

// A hundred comments, ids 1-100. Four by one author and minute, so that parts
// begin inside a group; every fifth is long.
async function open({ width = 1280, height = 900, seen, link, before = async () => {}, change = () => {} } = {}) {
  const phone = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });
  await page.addInitScript(seen => { if (seen) localStorage.setItem('agent-swarm:task-comments-seen', JSON.stringify({ 73: seen })); }, seen);
  const state = fixture(), task = state.tasks.find(t => t.id === 73), now = Date.now() / 1000;
  const add = (id, more) => {
    const c = { id, task_id: 73, author: ['stoat', 'ferret', 'owner'][Math.floor(id / 4) % 3], body: id % 5 ? `Comment ${id}.` : `Comment ${id}.\n${LONG}`,
      created_at: now - (101 - Math.floor(id / 4) * 4) * 300, attachments: [], kind: 'comment', readers: null, reply_to: null, ...more };
    state.comments[73].push(c);
    Object.assign(task, { comment_count: state.comments[73].length, last_comment_at: c.created_at });
    state.version = `${id}`;
  };
  state.comments = { 73: [] };
  for (let id = 1; id <= 100; id++) add(id);
  Object.assign(task, { team_id: 1, attachments: [], description: 'A long one.' });
  for (const t of state.tasks) t.team_id ??= 1;
  change(state, task);
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
  await mock(page, state);
  await before(page);
  const gets = [];
  page.on('request', r => { if (r.method() === 'GET' && /\/tasks\/73\/comments/.test(r.url())) gets.push(new URL(r.url()).search); });
  await page.goto(base + (link ? `#/tasks?q=%2373&comment=${link}` : '#/tasks'));
  const opener = page.locator('.htile').filter({ has: page.locator('.h-id', { hasText: '#73' }) }).locator('.task-open').first();
  if (!link) await opener.click();
  const win = page.locator('dialog.task-details'), comment = id => win.locator(`[data-comment-id="${id}"]`);
  const ids = () => win.locator('[data-comment-id]').evaluateAll(all => all.map(el => Number(el.dataset.commentId)));
  const button = name => win.getByRole('button', { name });
  const top = id => comment(id).evaluate(el => el.getBoundingClientRect().top);
  const inView = id => comment(id).evaluate(el => {
    const [c, b] = [el, el.closest('.task-details-body')].map(x => x.getBoundingClientRect());
    return c.top < b.bottom && c.bottom > b.top;
  });
  // Two frames: what a render, a cut and the browser's own scrolling need.
  const settled = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  return { page, errors, state, task, add, gets, win, comment, ids, button, top, inView, settled, opener, bar: win.locator('.thread-bar'),
    earlier: button(/^show earlier comments/), later: button(/^show later comments/), latest: button('Jump to the latest comment'),
    post: win.locator('.task-thread-form button.act'), box: win.getByRole('textbox', { name: 'Comment on task #73' }), said: win.locator('.text-form-status') };
}
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

for (const [width, height] of [[1280, 900], [390, 844], [844, 390]]) {
  test(`${width} x ${height}: it opens with the newest, and earlier ones come in above without a jump`, async () => {
    const { page, errors, win, comment, ids, earlier, top, bar, settled, gets } = await open({ width, height });
    try {
      await comment(100).waitFor({ state: 'attached' });
      assert.deepEqual(await ids(), range(71, 100));
      assert.match(await bar.innerText(), /100 comments/);
      assert.equal(await earlier.innerText(), 'show earlier comments (70)');
      assert.equal(await win.getByRole('button', { name: /first new/ }).count(), 0);
      await comment(75).getByRole('button', { name: 'show all' }).click();
      const kept = await comment(71).elementHandle();
      for (const [first, left] of [[41, 40], [11, 10]]) {
        const old = first + 30;
        await earlier.scrollIntoViewIfNeeded();
        await settled();
        const at = await top(old);
        await earlier.click();
        await comment(first).waitFor({ state: 'attached' });
        await settled();
        assert.ok(Math.abs(await top(old) - at) <= 1, `comment ${old} was at ${at} and is at ${await top(old)}`);
        assert.equal(await earlier.innerText(), `show earlier comments (${left})`);
      }
      await earlier.click();
      await comment(1).waitFor({ state: 'attached' });
      assert.deepEqual(await ids(), range(1, 100));
      assert.equal(await earlier.count(), 0);
      assert.equal(await kept.evaluate(el => el.isConnected), true, 'the comments that were there are not drawn again');
      assert.equal(await comment(75).getByRole('button', { name: 'show all' }).count(), 0, 'and stay whole');
      assert.deepEqual(gets, ['?limit=30', '?limit=30&before=71', '?limit=30&before=41', '?limit=30&before=11']);
      const wide = await win.evaluate(el => [el, el.querySelector('.task-details-body')].map(x => x.scrollWidth - x.clientWidth));
      assert.deepEqual(wide, [0, 0]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('on a phone a wide table scrolls inside its comment', async () => {
  const cell = 'a_long_word_without_a_space';
  const { page, errors, comment } = await open({ width: 390, height: 844, change: s => { s.comments[73][98].body = `| A | B | C |\n|---|---|---|\n| ${cell} | ${cell} | ${cell} |`; } });
  try {
    await comment(99).waitFor({ state: 'attached' });
    const [table, bubble, frame] = await comment(99).evaluate(el => [el.querySelector('table'), el.querySelector('.bubble'), el.closest('.task-details-body')]
      .map(x => ({ right: x.getBoundingClientRect().right, over: x.scrollWidth - x.clientWidth })));
    assert.ok(bubble.right <= frame.right, `${bubble.right} > ${frame.right}`);
    assert.ok(table.over > 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a link opens at its comment, with the part around it; the bar leads to the newest', async () => {
  const { page, errors, comment, ids, inView, top, later, latest, earlier, gets, settled } = await open({ link: 40 });
  try {
    await comment(40).waitFor();
    await settled();
    assert.deepEqual(await ids(), range(25, 54));
    assert.equal(await inView(40), true);
    assert.equal(await comment(40).evaluate(el => el.matches('.is-target') && el === document.activeElement), true);
    assert.equal(await earlier.innerText(), 'show earlier comments (24)');
    await later.scrollIntoViewIfNeeded();
    await settled();
    const at = await top(54);
    await later.click();
    await comment(84).waitFor({ state: 'attached' });
    assert.equal(await later.innerText(), 'show later comments (16)');
    await settled();
    assert.equal(await top(54), at, 'the place stays');
    await latest.click();
    await comment(100).waitFor();
    await settled();
    assert.equal(await inView(100), true);
    assert.equal(await later.count(), 0);
    assert.deepEqual(gets, ['?limit=30&around=40', '?limit=30&after=54', '?limit=30']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a quote shows its original from another part of the thread, and a press leads there', async () => {
  const { page, errors, state, comment, ids, inView, settled } = await open({ change: s => {
    s.comments[73][99].reply_to = 10; s.comments[73][98].reply_to = 9999;
  } });
  try {
    await comment(100).waitFor({ state: 'attached' });
    assert.match(await comment(100).locator('.reply-quote').innerText(), /Comment 10\. line 1/);
    assert.match(await comment(99).locator('.reply-quote').innerText(), /no longer here/);
    await comment(100).locator('.reply-quote').click();
    await comment(10).waitFor();
    await settled();
    assert.deepEqual(await ids(), range(1, 30));
    assert.equal(await inView(10), true);
    assert.equal(await comment(10).evaluate(el => el === document.activeElement), true);
    assert.equal(await comment(10).getByRole('button', { name: 'show all' }).count(), 0, 'the original is whole');
    assert.equal(state.comments[73].length, 100);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the first new comment is one press away when it is not among the newest', async () => {
  const { page, errors, win, comment, button, ids, inView, latest, settled } = await open({ seen: 43 });
  const known = () => page.evaluate(() => JSON.parse(localStorage.getItem('agent-swarm:task-comments-seen'))[73]);
  try {
    await comment(100).waitFor({ state: 'attached' });
    assert.equal(await win.locator('.thread-new').count(), 0, 'no line at a wrong place');
    await button('go to the first new one').click();
    // 44 to 47 are the owner's own.
    await win.locator('.thread-new').waitFor();
    await settled();
    assert.deepEqual(await ids(), range(33, 62));
    assert.equal(await inView(48), true);
    assert.equal(await win.locator('.thread-new + .comment-group [data-comment-id]').first().getAttribute('data-comment-id'), '48');
    assert.equal(await button('go to the first new one').count(), 0);
    await latest.click();
    await comment(100).waitFor();
    assert.equal(await known(), 100);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a window at an old comment does not mark the rest of the thread as seen', async () => {
  const { page, errors, comment, settled } = await open({ seen: 5, link: 20 });
  try {
    await comment(20).waitFor();
    await settled();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('agent-swarm:task-comments-seen'))[73]), 5);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a new comment, a post and other agents bring only what is new, and draw nothing again', async () => {
  const { page, errors, state, add, comment, ids, gets, box, said, win } = await open();
  try {
    await comment(100).waitFor({ state: 'attached' });
    await win.locator('.task-thread-list').evaluate(ol => { window.__first = [...ol.querySelectorAll('.md')]; });
    const same = () => page.evaluate(() => window.__first.every(el => el.isConnected));
    add(101, { author: 'ferret', created_at: Date.now() / 1000 });
    await comment(101).waitFor({ state: 'attached' });
    assert.deepEqual(gets.splice(0), ['?limit=30', '?limit=30&after=100']);
    await box.fill('Mine'); await box.press('Enter');
    await said.filter({ hasText: /^Posted/ }).waitFor();
    await comment(9101).waitFor({ state: 'attached' });
    assert.deepEqual((await ids()).slice(-3), [100, 101, 9101]);
    state.teams[0].members = state.teams[0].members.slice(0, 2); state.version = 'smaller';
    await win.locator('option', { hasText: '· 2' }).first().waitFor({ state: 'attached' });
    assert.ok(gets.length && gets.every(g => /^\?limit=30&after=(101|9101)$/.test(g)), gets.join(' '));
    assert.equal(await same(), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('while the owner reads an old part, a new comment changes only the numbers', async () => {
  const { page, errors, add, comment, ids, gets, later, top, settled } = await open({ link: 20 });
  try {
    await comment(20).waitFor();
    await settled();
    const [had, at] = [await ids(), await top(20)];
    add(101, { created_at: Date.now() / 1000 });
    await later.filter({ hasText: '(67)' }).waitFor();
    assert.deepEqual(await ids(), had);
    assert.equal(await top(20), at);
    assert.equal(gets.at(-1), `?limit=0&after=${had.at(-1)}`);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('news during a slow first load does not start it again', async () => {
  let release; const held = new Promise(done => { release = done; });
  const { page, errors, add, state, comment, gets, win } = await open({ before: page => page.route('**/tasks/73/comments?*', async r => { await held; return r.fallback(); }) });
  try {
    await win.getByText('Loading…').waitFor();
    for (const id of [101, 102]) {
      const polled = page.waitForResponse('**/api/state');
      add(id, { created_at: Date.now() / 1000 + id });
      await polled;
    }
    state.teams[0].members = state.teams[0].members.slice(0, 2); state.version = 'smaller';
    await page.waitForResponse('**/api/state');
    assert.deepEqual(gets, ['?limit=30']);
    release();
    await comment(102).waitFor({ state: 'attached' });
    await page.waitForTimeout(100);
    assert.deepEqual(gets, ['?limit=30', '?limit=30&after=102'], 'one look for all that changed');
    assert.deepEqual(errors, []);
  } finally { release(); await page.close(); }
});

for (const what of ['first load', 'news']) {
  test(`${what} without an answer does not lock the box, and is asked for again`, async () => {
    let hang = what === 'first load';
    const { page, errors, add, comment, gets, box, post, said, bar, win } = await open({ before: async page => {
      await page.clock.install();
      await page.route('**/tasks/73/comments?*', r => (hang ? new Promise(() => {}) : r.fallback()));
    } });
    try {
      const asked = async n => { while (gets.length < n) await page.waitForTimeout(20); };
      if (what === 'news') {
        await comment(100).waitFor({ state: 'attached' });
        hang = true;
        add(101, { created_at: Date.now() / 1000 });
        await page.clock.runFor(5000); // the next poll
        await asked(2);
      } else await asked(1);
      for (const words of ['One', 'Two']) {
        await box.fill(words); await box.press('Enter');
        await said.filter({ hasText: /^Posted/ }).waitFor();
        assert.equal(await box.inputValue(), '');
        assert.equal(await post.innerText(), 'post');
        await page.clock.runFor(1100);
      }
      const n = gets.length;
      await page.clock.runFor(10_000);
      await bar.getByRole('alert').filter({ hasText: 'could not load the thread' }).waitFor();
      await asked(n + 1);
      hang = false;
      await page.clock.runFor(10_000);
      await page.clock.runFor(3000);
      await comment(what === 'news' ? 9102 : 9101).waitFor({ state: 'attached' });
      await bar.getByRole('alert').waitFor({ state: 'detached' });
      assert.equal(await win.getByText('Loading…').count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('a hub in trouble is asked again by one timer, also after many changes', async () => {
  let broken = false;
  const { page, errors, add, comment, gets, bar } = await open({ before: async page => {
    await page.clock.install();
    await page.route('**/tasks/73/comments?*', r => (broken ? r.fulfill({ status: 500, json: { detail: { error: 'database is locked' } } }) : r.fallback()));
  } });
  // Page time in small steps, with real time for the answers.
  const pass = async ms => { for (let t = 0; t < ms; t += 250) { await page.clock.runFor(250); await page.waitForTimeout(15); } };
  try {
    await comment(100).waitFor({ state: 'attached' });
    broken = true;
    for (let id = 101; id <= 105; id++) { add(id, { created_at: Date.now() / 1000 + id }); await pass(2500); }
    await bar.getByRole('alert').waitFor();
    const had = gets.length;
    assert.ok(had >= 4, `the changes were asked for: ${had}`);
    await pass(9000);
    const more = gets.length - had;
    assert.ok(more >= 2 && more <= 4, `${more} requests in 9 s`);
    broken = false;
    await pass(3500);
    await comment(105).waitFor({ state: 'attached' });
    const done = gets.length;
    await pass(7000);
    assert.equal(gets.length, done, 'and not after an answer');
    assert.deepEqual(errors.filter(e => !/500|Failed to load/.test(e)), []);
  } finally { await page.close(); }
});

test('earlier comments that load do not stop the next try for news that did not', async () => {
  const { page, errors, add, comment, earlier, bar } = await open({ before: page => page.clock.install() });
  try {
    await comment(100).waitFor({ state: 'attached' });
    let broken = true;
    await page.route('**/tasks/73/comments?*after=*', r => (broken ? r.fulfill({ status: 500, json: { detail: { error: 'database is locked' } } }) : r.fallback()));
    add(101, { created_at: Date.now() / 1000 });
    await page.clock.runFor(2500); // the next poll
    await bar.getByRole('alert').waitFor();
    broken = false;
    await earlier.click();
    await comment(41).waitFor({ state: 'attached' });
    assert.equal(await comment(101).count(), 0);
    await page.clock.runFor(3000);
    await comment(101).waitFor({ state: 'attached' });
    assert.deepEqual(errors.filter(e => !/500|Failed to load/.test(e)), []);
  } finally { await page.close(); }
});

test('a comment that came in just before earlier ones were asked for is not seen until it is shown', async () => {
  const { page, errors, state, comment, earlier, bar } = await open();
  const known = () => page.evaluate(() => JSON.parse(localStorage.getItem('agent-swarm:task-comments-seen'))[73]);
  try {
    await comment(100).waitFor({ state: 'attached' });
    const task = state.tasks.find(t => t.id === 73);
    // The hub has it; the page's poll does not say so yet.
    state.comments[73].push({ ...state.comments[73][0], id: 101, author: 'ferret', body: 'Just in.', created_at: Date.now() / 1000 });
    await earlier.click();
    await comment(41).waitFor({ state: 'attached' });
    assert.equal(await known(), 100);
    assert.equal(await comment(100).evaluate(el => el.classList.contains('newest')), true);
    Object.assign(task, { comment_count: 101, last_comment_at: Date.now() / 1000 }); state.version = 'polled';
    await comment(101).waitFor({ state: 'attached' });
    assert.equal(await known(), 101);
    assert.match(await bar.innerText(), /101 comments/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('earlier comments that do not load say so in the bar, and a second press gets them', async () => {
  const { page, errors, comment, ids, earlier, bar } = await open();
  try {
    await comment(100).waitFor({ state: 'attached' });
    let broken = true;
    await page.route('**/tasks/73/comments?*', r => (broken ? r.fulfill({ status: 500, json: { detail: { error: 'database is locked' } } }) : r.fallback()));
    await earlier.click();
    await bar.getByRole('alert').filter({ hasText: 'database is locked' }).waitFor();
    assert.deepEqual(await ids(), range(71, 100));
    broken = false;
    await earlier.click();
    await comment(41).waitFor({ state: 'attached' });
    assert.equal(await bar.getByRole('alert').count(), 0);
    assert.deepEqual(errors.filter(e => !/500|Failed to load/.test(e)), []);
  } finally { await page.close(); }
});

test('long comments are cut without a new layout of the thread for each', async () => {
  const { page, errors, win, comment, opener } = await open({ change: s => { for (const c of s.comments[73]) c.body = LONG; } });
  try {
    await comment(100).waitFor({ state: 'attached' });
    await win.getByRole('button', { name: 'close' }).click();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'LayoutCount').value;
    const had = await layouts();
    await opener.click();
    await win.getByRole('button', { name: 'show all' }).nth(28).waitFor({ state: 'attached' });
    const done = await layouts() - had;
    assert.ok(done < 20, `${done} layouts for 29 cut comments`);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
