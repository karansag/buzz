// The task window: the thread as a conversation, its links, and who gets a
// comment. Posting itself is in tasks.browser.js and text-forms.browser.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { THEMES } from '../src/theme.js';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';
import { fit } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

const LONG = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join('\n');
const TABLE = '| Harness | Key |\n|---|---|\n| Codex | Enter |\n| Claude Code | Ctrl+S |';

async function open({ width = 1280, height = 900, theme, seen, from, hash = '#/tasks', change = () => {} } = {}) {
  const phone = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });
  await page.addInitScript(({ theme, seen }) => {
    if (theme) localStorage.setItem('agent-swarm:theme', theme);
    if (seen && !localStorage.getItem('agent-swarm:task-comments-seen')) localStorage.setItem('agent-swarm:task-comments-seen', JSON.stringify({ 73: seen }));
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__copied.push(text); } } });
  }, { theme, seen });
  const state = fixture(), task = state.tasks.find(t => t.id === 73), now = Date.now() / 1000;
  const c = (id, author, ago, body) => ({ id, task_id: 73, author, body, created_at: now - ago, attachments: [], kind: 'comment' });
  Object.assign(task, { team_id: 1, attachments: [], description: 'Ask **stoat** or @ferret, see #74.\n\n- not `stoat`, not src/stoat.js' });
  state.comments = { 73: [
    c(1, 'stoat', 3000, `**Plan**\n\n${TABLE}\n\n${LONG}`), c(2, 'stoat', 2900, 'One more thing.'),
    c(3, 'owner', 2000, 'Fine.'), c(4, 'ferret', 1000, 'ferret here: see #74 and hedgehog.'), c(5, 'stoat', 300, `Last words\n${LONG}`),
  ] };
  for (const t of state.tasks) t.team_id ??= 1;
  change(state, task);
  Object.assign(task, { comment_count: state.comments[73].length, last_comment_at: state.comments[73].at(-1)?.created_at ?? null });
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
  await mock(page, state);
  await page.route(/\/tasks\/ids$/, r => r.fulfill({ json: { ids: state.tasks.map(t => t.id) } }));
  const posts = [];
  page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/tasks/73/comments')) posts.push(r.postDataJSON()); });
  if (from) await page.goto(base + from);
  await page.goto(base + hash);
  if (hash === '#/tasks') await page.locator('.htile').filter({ has: page.locator('.h-id', { hasText: '#73' }) }).locator('.task-open').first().click();
  const win = page.locator('dialog.task-details');
  await win.locator('.thread-bar h3').waitFor();
  const comment = id => win.locator(`[data-comment-id="${id}"]`);
  if (state.comments[73].length) await comment(state.comments[73].at(-1).id).waitFor({ state: 'attached' });
  const inView = id => comment(id).evaluate(el => {
    const [c, b] = [el, el.closest('.task-details-body')].map(x => x.getBoundingClientRect());
    return c.top < b.bottom && c.bottom > b.top;
  });
  return { page, errors, state, task, win, comment, inView, posts, to: win.getByLabel('Who gets this comment'),
    box: win.getByRole('textbox', { name: 'Comment on task #73' }), post: win.locator('.task-thread-form button.act'),
    said: win.locator('.text-form-status') };
}

test('the thread reads as a conversation: heads, sides, the new line, the latest', async () => {
  const { page, errors, win, comment, inView } = await open({ seen: 3 });
  try {
    assert.deepEqual(await win.locator('.task-comment-author').allInnerTexts(), ['stoat', 'you', 'ferret', 'stoat'], 'two by one author share a head');
    assert.equal(await win.locator('.comment-face').count(), 3);
    const [theirs, mine] = [await comment(2).locator('.bubble').boundingBox(), await comment(3).locator('.bubble').boundingBox()];
    assert.ok(mine.x > theirs.x + 100, 'the owner is on the right');
    const order = await win.locator('.task-thread-list > li').evaluateAll(rows => rows.map(r => r.innerText.split('\n')[0]));
    assert.equal(order.indexOf('new') + 1, order.indexOf('ferret'));
    assert.equal(await win.locator('.newest-mark').count(), 1);
    assert.equal(await win.locator('.comment-group').last().locator('.newest-mark').count(), 1);
    // It opens at the title, and one press goes to the end.
    assert.equal(await win.locator('.task-details-body').evaluate(el => el.scrollTop), 0);
    assert.equal(await inView(5), false);
    await win.getByRole('button', { name: 'Jump to the latest comment' }).click();
    assert.equal(await inView(5), true);
    const [bar, body] = [await win.locator('.thread-bar').boundingBox(), await win.locator('.task-details-body').boundingBox()];
    assert.ok(Math.abs(bar.y - body.y) < 2, 'the bar stays at the top');
    // Seen now: the next look has no line.
    await page.reload();
    await page.locator('.htile').filter({ has: page.locator('.h-id', { hasText: '#73' }) }).locator('.task-open').first().click();
    await comment(5).waitFor({ state: 'attached' });
    assert.equal(await win.locator('.thread-new').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a long comment is cut, except the newest, which also stays whole when another arrives', async () => {
  const { page, errors, state, task, win, comment } = await open();
  try {
    const cut = id => comment(id).locator('.cut').evaluate(el => el.scrollHeight - el.clientHeight > 20);
    assert.deepEqual([await cut(1), await cut(2), await cut(5)], [true, false, false]);
    state.comments[73].push({ id: 6, task_id: 73, author: 'ferret', body: 'More', created_at: Date.now() / 1000, attachments: [], kind: 'comment' });
    Object.assign(task, { comment_count: 6, last_comment_at: Date.now() / 1000 });
    state.version = 'next';
    await comment(6).waitFor({ state: 'attached' });
    assert.equal(await cut(5), false, 'not cut under the reader');
    await win.getByRole('button', { name: 'show all' }).click();
    assert.equal(await cut(1), false);
    assert.equal(await win.getByRole('button', { name: 'show all' }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('agents and tasks are links; a link to another page closes the window', async () => {
  const { page, errors, win, comment } = await open();
  try {
    const refs = scope => scope.locator('a.agent-ref').evaluateAll(links => links.map(a => [a.textContent, a.getAttribute('href')]));
    assert.deepEqual(await refs(win.locator('.task-details-text')), [['stoat', '#/agent/stoat'], ['@ferret', '#/agent/ferret']]);
    assert.deepEqual(await refs(comment(4)), [['ferret', '#/agent/ferret'], ['hedgehog', '#/agent/hedgehog']]);
    assert.equal(await win.locator('.task-details-text a.task-ref').getAttribute('data-task-id'), '74');
    assert.match(await win.locator('.task-facts').innerText(), /agent-swarm/);
    assert.equal(await win.locator('.task-comment-author').first().getAttribute('href'), '#/agent/stoat');
    // A task link opens that task over this one, and this one is still there after it.
    await win.locator('.task-details-text a.task-ref').click();
    await page.locator('dialog.task-details').nth(1).waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('dialog.task-details').length === 1);
    await win.locator('.task-details-text a.agent-ref').first().click();
    await page.waitForFunction(() => location.hash === '#/agent/stoat' && !document.querySelector('dialog.task-details'));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the time of a comment copies a link, and that link opens the window there', async () => {
  const { page, errors, comment, win } = await open();
  let link;
  try {
    await win.locator('.comment-group').first().locator('.task-comment-head .task-comment-time').click();
    await win.locator('.link-said', { hasText: 'link copied' }).waitFor();
    await comment(2).locator('.task-comment-time').click();
    [, link] = await page.evaluate(() => window.__copied);
    assert.match(link, /#\/tasks\?q=%2373&comment=2$/);
    assert.equal(await win.count(), 1, 'the window stays');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
  const there = await open({ hash: new URL(link).hash });
  try {
    await there.win.locator('.task-comment.is-target[data-comment-id="2"]').waitFor();
    assert.equal(await there.inView(2), true);
    await there.win.getByRole('button', { name: 'close' }).click();
    await there.page.waitForFunction(() => location.hash === '#/tasks?q=%2373');
    assert.equal(await there.win.count(), 0);
    assert.deepEqual(there.errors, []);
  } finally { await there.page.close(); }
});

test('who gets a comment: the kind goes to the hub, the button says how many, and the choice goes back', async () => {
  const { page, errors, state, win, to, box, post, posts, said } = await open();
  try {
    assert.deepEqual(await to.locator('option').allInnerTexts(), ['stoat', 'this thread · 2', 'team agent-swarm · 3', 'nobody']);
    assert.equal(await to.inputValue(), 'assignee');
    for (const [kind, label, message] of [['thread', 'post to 2', /^Posted and sent to stoat, ferret\.$/],
      ['team', 'post to 3', /^Posted and sent to stoat, numbat-claude-opus-willowmbp, hoopoe-codex-gpt5-willowlinux\.$/],
      ['nobody', 'post', /^Posted\. Sent to nobody\.$/], ['assignee', 'post', /^Posted and sent to stoat\.$/]]) {
      await to.selectOption(kind);
      assert.equal(await post.innerText(), label);
      await box.fill(`for ${kind}`);
      await box.press('Enter');
      await said.filter({ hasText: message }).waitFor();
      assert.equal(await to.inputValue(), 'assignee', 'back to the assignee');
      assert.deepEqual(Object.keys(posts.at(-1)).sort(), ['body', 'client_id', 'to']);
      assert.equal(posts.at(-1).to, kind);
    }
    assert.equal(new Set(posts.map(p => p.client_id)).size, 4);
    // The names under a comment are the stored ones.
    assert.deepEqual(await win.locator('.comment-readers').allInnerTexts(), ['to stoat, ferret',
      'to stoat, numbat-claude-opus-willowmbp, hoopoe-codex-gpt5-willowlinux', 'to stoat']);
    // Someone leaves the team: the number follows.
    state.teams[0].members = state.teams[0].members.slice(0, 2);
    state.version = 'smaller';
    await to.locator('option', { hasText: 'team agent-swarm · 2' }).waitFor({ state: 'attached' });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [width, height] of [[1280, 900], [390, 844]]) {
  test(`${width} px: the queen can get a comment, alone or with the agent that has the task`, async () => {
    const { page, errors, state, task, win, to, box, post, posts, said } = await open({ width, height, change: state => { state.teams[0].queen = 'ferret'; } });
    try {
      assert.deepEqual(await to.locator('option').allInnerTexts(),
        ['stoat', '♛ ferret · queen', 'stoat + ♛ ferret', 'this thread · 2', 'team agent-swarm · 3', 'nobody']);
      for (const [kind, label, hint, message] of [['queen', 'post', 'Comment to ferret · Enter to post', /^Posted and sent to ferret\.$/],
        ['assignee_queen', 'post to 2', 'Comment to 2 agents · Enter to post', /^Posted and sent to stoat, ferret\.$/]]) {
        await to.selectOption(kind);
        assert.equal(await post.innerText(), label);
        assert.equal(await box.getAttribute('placeholder'), hint);
        const wide = await win.evaluate(el => [el, el.querySelector('.task-thread-form')].map(x => x.scrollWidth - x.clientWidth));
        assert.deepEqual(wide, [0, 0]);
        await box.fill(`for ${kind}`);
        await box.press('Enter');
        await said.filter({ hasText: message }).waitFor();
        assert.equal(await to.inputValue(), 'assignee', 'back to the assignee');
        assert.equal(posts.at(-1).to, kind);
      }
      assert.deepEqual(await win.locator('.comment-readers').allInnerTexts(), ['to ferret', 'to stoat, ferret']);
      // The queen takes the task over: the first choice is the queen.
      await to.selectOption('assignee_queen');
      task.assignee = 'ferret';
      state.version = 'taken';
      await to.locator('option', { hasText: /^ferret$/ }).waitFor({ state: 'attached' });
      assert.deepEqual(await to.locator('option').allInnerTexts(), ['ferret', 'this thread · 2', 'team agent-swarm · 4', 'nobody']);
      assert.equal(await to.inputValue(), 'assignee');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('a repeat after a lost answer has the same id; another text or kind has a new one', async () => {
  const { page, errors, to, box, posts, said } = await open();
  await page.route('**/tasks/73/comments', r => (r.request().method() === 'POST' ? r.abort('connectionreset') : r.fallback()));
  try {
    const press = async () => { const n = posts.length; await page.waitForTimeout(1100); await box.press('Enter');
      while (posts.length === n) await page.waitForTimeout(20); await said.filter({ hasText: 'Unknown whether it was posted; draft kept.' }).waitFor(); };
    await to.selectOption('team');
    await box.fill('Once');
    await press(); await press();
    assert.equal(await to.inputValue(), 'team', 'the choice stays with the draft');
    await to.selectOption('thread');
    await press();
    await box.fill('Twice');
    await press();
    const [a, b, c, d] = posts.map(p => p.client_id);
    assert.equal(a, b);
    assert.equal(new Set([a, c, d]).size, 3);
    assert.deepEqual(errors.filter(e => !/Failed to load resource|ERR_/.test(e)), []);
  } finally { await page.close(); }
});

test('with nobody on the task, Enter wakes nobody; the thread and the team must be picked', async () => {
  const { page, errors, state, to, box, post, posts, said } = await open({ change: (state, task) => {
    Object.assign(task, { assignee: null }); state.teams[0].queen = null;
  } });
  try {
    assert.deepEqual(await to.locator('option').allInnerTexts(), ['nobody', 'this thread · 2', `team agent-swarm · ${state.teams[0].members.length}`]);
    assert.equal(await post.innerText(), 'post');
    await box.fill('A thought'); await box.press('Enter');
    await said.filter({ hasText: /^Posted\. Sent to nobody\.$/ }).waitFor();
    await to.selectOption('thread');
    assert.equal(await post.innerText(), 'post to 2');
    await box.fill('For you two'); await box.press('Enter');
    await said.filter({ hasText: /^Posted and sent to stoat, ferret\.$/ }).waitFor();
    assert.deepEqual(posts.map(p => p.to), ['assignee', 'thread']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const how of ['slow', 'failed']) {
  test(`with a ${how} load of the thread, Enter still goes to the assignee`, async () => {
    const { page, errors, win, box, post, posts, said, to } = await open();
    let release; const held = new Promise(done => { release = done; });
    try {
      await win.getByRole('button', { name: 'close' }).click();
      await page.route('**/tasks/73/comments?*', async r => {
        if (how === 'failed') return r.fulfill({ status: 500, json: { detail: 'database is locked' } });
        await held; return r.fallback();
      });
      await page.locator('.htile').filter({ has: page.locator('.h-id', { hasText: '#73' }) }).locator('.task-open').first().click();
      await box.waitFor();
      assert.deepEqual(await to.locator('option').allInnerTexts(), ['stoat']);
      assert.equal(await post.innerText(), 'post');
      await box.fill('Early'); await box.press('Enter');
      while (!posts.length) await page.waitForTimeout(20);
      assert.equal(posts[0].to, 'assignee');
      release();
      await said.filter({ hasText: /^Posted and sent to stoat\.$/ }).waitFor();
      assert.deepEqual(errors.filter(e => !/500|Failed to load/.test(e)), []);
    } finally { release(); await page.close(); }
  });
}

for (const [width, height] of [[1280, 900], [390, 844], [390, 420]]) {
  test(`the window fits ${width} x ${height}, with the comment box in reach`, async () => {
    const { page, errors, win, box, post, comment } = await open({ width, height });
    try {
      const frame = await win.boundingBox();
      assert.ok(frame.x >= 0 && frame.x + frame.width <= width && frame.y >= 0 && frame.y + frame.height <= height, JSON.stringify(frame));
      const wide = await win.evaluate(el => [el, el.querySelector('.task-details-body')].map(x => x.scrollWidth - x.clientWidth));
      assert.deepEqual(wide, [0, 0], 'nothing scrolls sideways');
      if (height > 480) {
        const seen = async el => { const b = await el.boundingBox(); return b.y >= frame.y && b.y + b.height <= frame.y + frame.height; };
        assert.ok(await seen(box) && await seen(post), 'the box is there without scrolling');
      }
      if (width === 390) {
        const tall = () => box.evaluate(el => el.getBoundingClientRect().height);
        assert.ok(await tall() <= 46, `one line while empty: ${await tall()}`);
        await box.focus();
        assert.ok(await tall() > 46);
        await box.fill('text'); await box.blur();
        assert.ok(await tall() > 46, 'and while it holds a draft');
        const form = await win.locator('.task-thread-form').boundingBox();
        assert.ok(form.height < 175, `the box takes ${form.height}px`);
        if (height > 480) await fit(page);
        await win.getByRole('button', { name: 'Jump to the latest comment' }).tap();
        const b = await comment(5).boundingBox();
        assert.ok(b.y < height && b.y + b.height > 0);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

// WCAG contrast of the thread's small text against what is behind it.
test('names, times and marks can be read in every theme', async () => {
  const bad = [];
  await Promise.all(THEMES.map(async ({ key }) => {
    const { page, errors, win } = await open({ theme: key, seen: 3, change: state => {
      // Agents of many colours.
      const names = ['vole', 'trogon', 'galago', 'otter', 'lynx', 'heron', 'newt', 'tapir', 'civet', 'ibis', 'marten', 'quokka'];
      state.comments[73].push(...names.map((author, i) => ({ id: 20 + i, task_id: 73, author, body: 'x', created_at: Date.now() / 1000 - 200 + i, attachments: [], kind: 'comment' })));
    } });
    bad.push(...await win.evaluate((el, key) => {
      const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (color, under) => {
        canvas.fillStyle = under ? `rgb(${under})` : '#000'; canvas.fillRect(0, 0, 1, 1);
        canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1);
        return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const behind = node => { const up = []; for (let n = node; n; n = n.parentElement) up.unshift(getComputedStyle(n).backgroundColor); return up.reduce((under, color) => rgb(color, under), [0, 0, 0]); };
      const light = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
      return [...el.querySelectorAll('.task-comment-author, .task-comment-time, .newest-mark, .thread-new span, .thread-day span, .task-facts span, .thread-bar span, .thread-bar h3')]
        .filter(n => n.checkVisibility() && n.textContent.trim()).map(n => {
          const b = behind(n), [x, y] = [light(rgb(getComputedStyle(n).color, b)), light(b)].sort((p, q) => q - p);
          return [`${key}: ${n.className} ${n.textContent.trim().slice(0, 20)}`, (x + .05) / (y + .05)];
        }).filter(([, ratio]) => ratio < 4.5).map(([name, ratio]) => `${name} ${ratio.toFixed(2)}`);
    }, key));
    assert.deepEqual(errors, []);
    await page.close();
  }));
  assert.deepEqual(bad, []);
});

// Back is the button, or the swipe on a phone.
test('Back closes the task window that is on top, and leaves the page as it is', async () => {
  const { page, errors, win } = await open({ width: 390, from: '#/chats' });
  try {
    const hash = () => page.evaluate(() => location.hash), left = n => page.waitForFunction(k => document.querySelectorAll('dialog.task-details').length === k, n);
    const card = page.locator('.htile').filter({ has: page.locator('.h-id', { hasText: '#73' }) }).locator('.task-open').first();
    await win.locator('.task-details-text a.task-ref').tap(); // #74, over #73
    await left(2);
    await page.goBack();
    await left(1);
    assert.equal(await win.locator('.tid').first().textContent(), '#73');
    await page.goBack();
    await left(0);
    assert.equal(await hash(), '#/tasks');
    // Closed with its button it leaves nothing for Back.
    await card.tap();
    await win.getByRole('button', { name: 'close' }).tap();
    await left(0);
    await page.waitForFunction(() => !history.state?.dialog);
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#/chats');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('Back after a task link that took the place of another task closes the window once', async () => {
  const { page, errors, state, win } = await open();
  try {
    const hash = () => page.evaluate(() => location.hash);
    state.tasks.find(t => t.id === 74).description = 'See #73.';
    state.version = 'next';
    await page.waitForResponse('**/api/state');
    await win.locator('.task-details-text a.task-ref').click(); // #74 over the card's window
    const top = page.locator('dialog.task-details').last();
    await top.locator('.task-details-text a.task-ref', { hasText: '#73' }).click(); // #73 in its place
    await page.waitForFunction(() => [...document.querySelectorAll('dialog.task-details .task-details-header .tid')].every(t => t.textContent === '#73'));
    await page.waitForTimeout(200);
    assert.equal(await win.count(), 2, 'the new one stays');
    for (const n of [1, 0]) {
      await page.goBack();
      await page.waitForFunction(k => document.querySelectorAll('dialog.task-details').length === k, n);
    }
    assert.equal(await hash(), '#/tasks');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('Back from a window that a link to a comment opened leaves both', async () => {
  const { page, errors, win } = await open();
  try {
    await win.getByRole('button', { name: 'close' }).click();
    await page.waitForFunction(() => !history.state?.dialog);
    await page.evaluate(() => { location.hash = '#/tasks?q=%2373&comment=2'; });
    await win.waitFor();
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#/tasks' && !document.querySelector('dialog[open]'));
    await page.waitForTimeout(200);
    assert.equal(await win.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
