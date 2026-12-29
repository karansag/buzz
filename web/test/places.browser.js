// Back returns to the place that a page had; a link opens it anew. The page
// does it alone: the browser's own help is off (place.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock, now } from './fixtures/mobile-state.js';
import { overview } from './fixtures/overview-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

async function open(hash, { width = 390, change = () => {}, late = 0 } = {}) {
  const phone = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height: 844 }, hasTouch: phone, isMobile: phone });
  // As Safari: a change above the window moves what is in it.
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.overflowAnchor = 'none'; }));
  const state = overview();
  const agents = state.recipients.map(r => r.user_id);
  state.messages = agents.map((id, i) => ({ id: 500 + i, sender: id, recipient: 'owner', content: `Report ${i}`, ts: now - i * 60, status: 'delivered', attachments: [] }));
  const tasks = Array.from({ length: 130 }, (_, i) => ({ id: 1000 - i, title: `Old task ${i}`, status: 'done', assignee: agents[i % 20], created_at: now - 9e5 - i, updated_at: now - 9e5 - i, depends_on: [], attachments: [] }));
  const posts = Array.from({ length: 40 }, (_, i) => ({ id: 40 - i, author: agents[i % 20], subject: `Post ${40 - i}`, created_at: now - i * 60, reply_to: null, preview: `Post ${40 - i}`, mentions_me: false, replies: 0 }));
  change(state);
  await mock(page, state);
  const slow = json => async route => { if (late) await new Promise(r => setTimeout(r, late)); return route.fulfill({ json }).catch(() => {}); };
  await page.route(/^https?:\/\/[^/]+\/tasks\?compact=true$/, slow({ tasks }));
  await page.route(/\/teams\/\d+\/board(\?.*)?$/, slow({ team_id: 1, name: 'alpha', archived: false, posts: [...posts].reverse(), has_older: false, has_newer: false, unread: 0 }));
  await page.route(/\/teams\/\d+\/board\/\d+$/, slow({ post: { ...posts[0], team_id: 1, body: 'The whole post.' }, replies: [] }));
  await page.goto(base + hash);
  // Where a link stands in the window, once nothing moves any more.
  const top = async link => { await page.waitForTimeout(350); return (await link.boundingBox())?.y; };
  return { page, errors, state, top };
}

const PAGES = [
  ['the agents of the overview', '#/', page => page.locator('.team-mate[href="#/agent/fox"]')],
  ['a card of the overview', '#/', page => page.locator('.need', { hasText: 'bravo-2' }).getByRole('link', { name: 'open chat' })],
  ['the end of the overview, below the finished tasks', '#/', page => page.getByRole('link', { name: 'older ones' })],
  ['the task history', '#/tasks', page => page.locator('.htile', { hasText: 'Old task 41' }).locator('.h-agent').first()],
  ['the chats', '#/chats', page => page.locator('.chat-row').nth(17)],
  ['the forum of a team', '#/board?team=1&view=forum', page => page.locator('.board-preview-link', { hasText: 'Post 19' })],
];
for (const width of [390, 1280]) for (const [name, hash, find] of PAGES) {
  if (width > 1000 && name.startsWith('the agents')) continue; // they stand in the sidebar
  test(`Back returns to ${name}, at ${width}px, also when the page fills late`, async () => {
    const { page, errors, top } = await open(hash, { width, late: 400, change: s => { s.group = 1; } });
    try {
      await page.evaluate(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
      if (hash === '#/tasks') await page.reload();
      const link = find(page);
      await link.waitFor();
      await link.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const from = await top(link), y = await page.evaluate(() => scrollY);
      assert.ok(y > 150, `the page is long enough: ${y}`);
      await link.click();
      await page.waitForFunction(was => location.hash !== was, hash);
      await page.waitForTimeout(300);
      await page.goBack();
      await link.waitFor();
      await page.waitForTimeout(700);
      assert.ok(Math.abs(await top(link) - from) < 3, `${await top(link)} for ${from}`);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the agent that was opened is in sight again, though the list has changed; the button on the agent page does the same, a menu link does not', async () => {
  const { page, errors, state, top } = await open('#/');
  try {
    const link = page.locator('.team-mate[href="#/agent/fox"]');
    await link.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const from = await top(link), bee = state.recipients.find(r => r.user_id === 'alpha-1');
    for (const way of ['Back', 'button']) {
      await link.tap();
      await page.locator('.focus-back').waitFor();
      for (let i = 0; i < 6; i++) state.recipients.push({ ...bee, user_id: `alpha-${way}-${i}` });
      await page.waitForTimeout(2500); // a poll brings them
      if (way === 'Back') await page.goBack(); else await page.locator('.focus-back').tap();
      await page.locator(`.team-mate[href="#/agent/alpha-${way}-5"]`).waitFor();
      assert.ok(Math.abs(await top(link) - from) < 3, way);
    }
    await link.tap();
    await page.locator('.focus-back').waitFor();
    await page.getByRole('link', { name: 'overview', exact: true }).tap();
    await link.waitFor();
    assert.ok(await top(link) > 844);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('Back finds "show all" and "show more" as they were, and a reload the place', async () => {
  const { page, errors, top } = await open('#/tasks', { change: () => {} });
  try {
    await page.evaluate(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
    await page.reload();
    await page.locator('.h-more', { hasText: 'show more' }).tap();
    const link = page.locator('.htile', { hasText: 'Old task 88' }).locator('.h-agent').first();
    await link.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const from = await top(link);
    await link.tap();
    await page.locator('.focus-back').waitFor();
    await page.goBack();
    await link.waitFor();
    assert.ok(Math.abs(await top(link) - from) < 3);
    await page.reload();
    await link.waitFor();
    assert.ok(Math.abs(await top(link) - from) < 3);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a return ends when the owner scrolls', async () => {
  const { page, top } = await open('#/');
  try {
    const link = page.locator('.team-mate[href="#/agent/fox"]');
    await link.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await top(link);
    await link.tap();
    await page.locator('.focus-back').waitFor();
    await page.goBack();
    await link.waitFor();
    await top(link);
    await page.evaluate(() => { dispatchEvent(new WheelEvent('wheel')); scrollTo(0, 100); document.querySelector('.stage').style.paddingBottom = '900px'; });
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => scrollY), 100);
  } finally { await page.close(); }
});

test('Back finds the older posts of a forum that were loaded', async () => {
  const { page, errors, top } = await open('#/');
  try {
    const post = id => ({ id, author: 'fox', subject: `Post ${id}`, created_at: now - 9000 + id, reply_to: null, preview: `Post ${id}`, mentions_me: false, replies: 0 });
    await page.route(/\/teams\/1\/board\?/, r => {
      const q = new URL(r.request().url()).searchParams, before = Number(q.get('before') || 91), after = Number(q.get('after') || 0);
      const posts = Array.from({ length: 90 }, (_, i) => post(i + 1)).filter(p => p.id < before && p.id > after).slice(-30);
      return r.fulfill({ json: { team_id: 1, name: 'alpha', archived: false, posts, has_older: !!posts.length && posts[0].id > 1, has_newer: false, unread: 0 } });
    });
    await page.evaluate(() => { location.hash = '#/board?team=1&view=forum'; });
    for (const first of [61, 31]) {
      await page.locator('.board-preview-link', { hasText: `Post ${first}` }).waitFor();
      await page.getByRole('button', { name: 'load older posts' }).click();
    }
    const link = page.locator('.board-preview-link', { hasText: /^\s*Post 12\s*$/ });
    await link.waitFor();
    for (const way of ['Back', 'Back to feed']) {
      await link.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const from = await top(link);
      await link.click();
      const feed = page.getByRole('link', { name: 'Back to feed' });
      await feed.waitFor();
      if (way === 'Back') await page.goBack(); else await feed.click();
      await link.waitFor();
      assert.ok(Math.abs(await top(link) - from) < 3, way);
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const scrolled of [0, 300]) test(`on a phone the chat stands where it was after Back, the window at ${scrolled}`, async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const state = fixture();
  state.history = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, sender: i % 2 ? 'stoat' : 'owner', recipient: i % 2 ? 'owner' : 'stoat', content: `Message ${i + 1} ${'word '.repeat(i % 7 * 9)}`, ts: now - 5000 + i, status: 'delivered', attachments: [] }));
  state.messages = state.history.slice(-20);
  await mock(page, state);
  try {
    await page.goto(base + '#/agent/stoat');
    const message = page.locator('[data-message-id="150"]');
    await page.locator('[data-message-id="200"]').waitFor();
    await message.evaluate((el, y) => { el.closest('.msgs').scrollTop += el.getBoundingClientRect().top - el.closest('.msgs').getBoundingClientRect().top - 100; scrollTo(0, y); }, scrolled);
    await page.waitForTimeout(400);
    const from = (await message.boundingBox()).y;
    await page.evaluate(() => { location.hash = '#/tasks'; });
    await page.locator('.h-search').waitFor();
    await page.waitForTimeout(300);
    await page.goBack();
    await message.waitFor();
    await page.waitForTimeout(500);
    assert.ok(Math.abs((await message.boundingBox()).y - from) < 3, `${(await message.boundingBox()).y} for ${from}`);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const width of [390, 1280]) test(`a linked message higher than the chat shows its start at ${width}px, one that fits its middle, also while a picture above loads`, async () => {
  const phone = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height: 844 }, hasTouch: phone, isMobile: phone });
  const state = fixture();
  state.history = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, sender: 'stoat', recipient: 'owner', content: i === 29 ? 'A long line of the report.\n\n'.repeat(60) : `Message ${i + 1}`, ts: now - 5000 + i, status: 'delivered', attachments: i === 25 ? [`${'a'.repeat(64)}.png`] : [] }));
  state.messages = state.history.slice(-5);
  await mock(page, state);
  let give;
  const picture = new Promise(r => { give = r; });
  await page.route('**/attachments/**', async r => { await picture; return r.fulfill({ body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"/>', contentType: 'image/svg+xml' }); });
  try {
    await page.goto(base + '#/agent/stoat?m=30');
    const at = id => page.locator(`[data-message-id="${id}"]`).evaluate(el => {
      const box = el.closest('.msgs').getBoundingClientRect(), own = el.getBoundingClientRect();
      return { start: own.top - box.top, middle: own.top + own.height / 2 - box.top - box.height / 2, higher: own.height > box.height, inner: el.closest('.msgs').scrollHeight };
    });
    await page.locator('[data-message-id="30"].reply-highlight').waitFor();
    await page.waitForTimeout(300);
    const before = await at(30);
    assert.ok(before.higher && Math.abs(before.start) < 3, JSON.stringify(before));
    give();
    await page.waitForTimeout(500);
    const after = await at(30);
    assert.ok(after.inner > before.inner + 30 && Math.abs(after.start) < 3, JSON.stringify([before, after]));
    await page.evaluate(() => { location.hash = '#/agent/stoat?m=20'; });
    await page.locator('[data-message-id="20"].reply-highlight').waitFor();
    await page.waitForTimeout(300);
    assert.ok(Math.abs((await at(20)).middle) < 3);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('Back to a forum whose older posts do not load asks for them once, and leaves the button', async () => {
  const { page } = await open('#/');
  try {
    let asked = 0, broken = false;
    await page.route(/\/teams\/1\/board\?/, r => {
      const q = new URL(r.request().url()).searchParams, before = Number(q.get('before') || 61), after = Number(q.get('after') || 0);
      if (broken && q.has('before')) { asked++; return r.fulfill({ status: 503, json: {} }); }
      const posts = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, author: 'fox', subject: `Post ${i + 1}`, created_at: now - 9000 + i, reply_to: null, preview: `Post ${i + 1}`, mentions_me: false, replies: 0 })).filter(p => p.id < before && p.id > after).slice(-30);
      return r.fulfill({ json: { team_id: 1, name: 'alpha', archived: false, posts, has_older: !!posts.length && posts[0].id > 1, has_newer: false, unread: 0 } });
    });
    await page.evaluate(() => { location.hash = '#/board?team=1&view=forum'; });
    const older = page.getByRole('button', { name: 'load older posts' });
    await older.click();
    await page.locator('.board-preview-link', { hasText: 'Post 12' }).click();
    await page.getByRole('link', { name: 'Back to feed' }).waitFor();
    broken = true;
    await page.goBack();
    await page.locator('.board-error').waitFor();
    await page.waitForTimeout(1500);
    assert.equal(asked, 1);
    broken = false;
    await older.click();
    await page.locator('.board-preview-link', { hasText: 'Post 12' }).waitFor();
  } finally { await page.close(); }
});
