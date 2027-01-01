// After "create task" the window shows the new task, ready for a comment; and
// what is written in a task's box is kept for that task.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

const later = ms => new Promise(resolve => setTimeout(resolve, ms));

async function setup({ width = 1280, listed = true } = {}) {
  const touch = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height: 844 }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
  const state = fixture(), asked = [], posts = [];
  for (const t of state.tasks) t.team_id ??= 1;
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
  await mock(page, state);
  await page.route(/\/tasks\/\d+$/, r => { asked.push(r.request().url()); return r.fulfill({ status: 404, json: { detail: { error: 'unknown task' } } }); });
  await page.route('**/tasks', r => {
    const task = { team_id: null, assignee: null, ...r.request().postDataJSON(), id: 101, status: 'open', created_at: state.now, updated_at: state.now, depends_on: [] };
    if (listed) state.tasks.push(task);
    return r.fulfill({ status: 201, json: { task } });
  });
  page.on('request', r => { if (r.method() === 'POST' && /\/tasks\/\d+\/comments$/.test(r.url())) posts.push(r.postDataJSON()); });
  const made = page.locator('dialog.task-details');
  return { page, errors, state, asked, posts, made, box: made.locator('.task-thread-form textarea'), hash: () => page.evaluate(() => location.hash) };
}
const isFocused = field => field.evaluate(el => el === document.activeElement);
const fill = async page => {
  const form = page.locator('dialog.task-dialog');
  await form.getByRole('textbox', { name: 'Task title' }).fill('Mend the hive');
  await form.getByRole('textbox', { name: 'Task details' }).fill('The *north* side.');
  return form.getByRole('button', { name: 'create task' });
};

test('the new task takes the place of the form, ready for a comment, and closing gives the page back', async () => {
  const { page, errors, posts, made, box, hash } = await setup();
  try {
    await page.goto(base + '#/agent/stoat');
    const chat = page.locator('.composer textarea').first();
    await chat.fill('half-written');
    await page.locator('.thread .msg').first().waitFor();
    await page.keyboard.press('Control+Shift+KeyL');
    await page.locator('.thread.focused').waitFor();
    await chat.focus();
    await page.keyboard.press('Alt+KeyT');
    await fill(page);
    // In every frame from here on one window is open, and only one.
    await page.evaluate(() => {
      window.__open = new Set();
      const look = () => { window.__open.add(document.querySelectorAll('dialog[open]').length); requestAnimationFrame(look); };
      look();
    });
    await page.keyboard.press('Enter');
    await made.locator('.task-created').filter({ hasText: 'Created task #101 · assigned to team agent-swarm (queen stoat).' }).waitFor();
    await later(200);
    assert.deepEqual(await page.evaluate(() => [...window.__open]), [1]);
    assert.equal(await made.locator('h2').textContent(), 'Mend the hive');
    assert.equal(await made.locator('.task-details-text em').innerText(), 'north');
    assert.match(await made.locator('.task-facts').innerText(), /team agent-swarm/);
    assert.equal(await isFocused(box), true);
    await page.keyboard.type('And the south side.');
    await page.keyboard.press('Enter');
    await made.locator('.task-comment', { hasText: 'And the south side.' }).waitFor();
    assert.deepEqual(posts.map(p => [p.body, p.to]), [['And the south side.', 'assignee']]);
    await page.keyboard.press('Escape');
    await made.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.thread.focused').count(), 1, 'still in full screen');
    assert.equal(await isFocused(chat), true);
    assert.equal(await chat.inputValue(), 'half-written');
    assert.equal(await hash(), '#/agent/stoat');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('on a phone the keyboard stays away, and Back closes the task and not the page', async () => {
  const { page, errors, made, box, hash } = await setup({ width: 390 });
  try {
    await page.goto(base + '#/chats');
    await page.goto(base + '#/agent/ferret');
    const plus = page.locator('.focus-top').getByRole('button', { name: 'Create task for ferret' });
    const create = async () => { await plus.tap(); await (await fill(page)).tap(); await made.locator('.task-created').waitFor(); };
    await create();
    assert.equal(await isFocused(box), false);
    assert.equal(await page.evaluate(() => document.activeElement.matches('input, textarea')), false);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/created-390.png` });
    await page.goBack();
    await made.waitFor({ state: 'detached' });
    assert.equal(await hash(), '#/agent/ferret');
    // Closed with its button it leaves nothing behind for Back.
    await create();
    await made.getByRole('button', { name: 'close' }).tap();
    await made.waitFor({ state: 'detached' });
    await later(100);
    assert.equal(await hash(), '#/agent/ferret');
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#/chats');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a link in the new task leads there, and one Back from there leads to the page before', async () => {
  const { page, errors, made, hash } = await setup();
  try {
    await page.goto(base + '#/');
    await page.locator('.overview-top').getByRole('button', { name: '+ task' }).click();
    const create = await fill(page);
    await page.locator('dialog.task-dialog').getByRole('combobox').selectOption('ferret');
    await create.click();
    await made.locator('.task-holder a').click();
    await page.waitForFunction(() => location.hash === '#/agent/ferret' && !document.querySelector('dialog[open]'));
    await later(200);
    assert.equal(await hash(), '#/agent/ferret');
    await page.goBack();
    await page.locator('.overview').waitFor();
    assert.equal(await made.count(), 0);
    assert.equal(await page.evaluate(() => history.state?.dialog), undefined, 'no empty step is left');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a new task that the page has not listed yet stays, and is asked for nowhere', async () => {
  const { page, errors, state, asked, made } = await setup({ listed: false });
  try {
    await page.goto(base + '#/');
    await page.locator('.overview-top').getByRole('button', { name: '+ task' }).click();
    await (await fill(page)).click();
    await made.locator('.task-created').filter({ hasText: 'Created task #101 · unassigned.' }).waitFor();
    for (let i = 0; i < 2; i++) { state.version = `next-${i}`; await page.waitForResponse('**/api/state'); }
    await later(100);
    assert.equal(await made.locator('h2').textContent(), 'Mend the hive');
    assert.deepEqual(asked, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

const openCard = async (page, id) => {
  await page.locator('.htile').filter({ has: page.locator('.h-id', { hasText: `#${id}` }) }).locator('.task-open').first().click();
  await page.locator('.task-details .task-thread-form').waitFor();
};

test('text in a task window is kept for that task: closed, reloaded, done, with whom it is for', async () => {
  const { page, errors, state, posts, made, box } = await setup();
  try {
    state.comments[73] = [{ id: 1, task_id: 73, author: 'stoat', body: 'Which side?', created_at: state.now - 60, attachments: [], kind: 'comment' }];
    Object.assign(state.tasks.find(t => t.id === 73), { comment_count: 1, last_comment_at: state.now - 60 });
    await page.goto(base + '#/tasks');
    await openCard(page, 73);
    await made.getByRole('button', { name: /reply/i }).first().click();
    await box.fill('The north side');
    await made.getByLabel('Who gets this comment').selectOption('nobody');
    await made.getByRole('button', { name: 'close' }).click(); // Esc in the box takes the reply away first
    await made.waitFor({ state: 'detached' });
    await openCard(page, 74);
    assert.equal(await box.inputValue(), '', 'not in another task');
    await page.keyboard.press('Escape');
    await made.waitFor({ state: 'detached' });
    await page.reload();
    await openCard(page, 73);
    assert.equal(await box.inputValue(), 'The north side');
    assert.equal(await made.locator('.compose-reply').count(), 1);
    assert.equal(await made.getByLabel('Who gets this comment').inputValue(), 'nobody');
    // The task is done meanwhile: its card moves.
    Object.assign(state.tasks.find(t => t.id === 73), { status: 'done', note: 'Look.', updated_at: state.now + 1 });
    state.version = 'done';
    await page.locator('.htile.done .h-id', { hasText: '#73' }).waitFor({ state: 'attached' });
    if (!await made.count()) await openCard(page, 73);
    assert.equal(await box.inputValue(), 'The north side');
    await made.getByRole('button', { name: 'post', exact: true }).click();
    await made.getByRole('status').filter({ hasText: /Posted/ }).waitFor();
    assert.deepEqual(posts.map(p => [p.body, p.to, p.reply_to]), [['The north side', 'nobody', 1]]);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('comment-draft'))), []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('closed while a comment is on its way: no draft is left once it is posted; without an answer it is, under the same id', async () => {
  const { page, errors, made, box } = await setup();
  let answer; const ids = [];
  await page.route('**/tasks/73/comments', async r => {
    ids.push(r.request().postDataJSON().client_id);
    const reply = await new Promise(resolve => { answer = resolve; });
    await r.fulfill(reply);
  });
  const until = async check => { for (let i = 0; i < 100 && !await check(); i++) await later(25); assert.ok(await check()); };
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('agent-swarm:comment-draft:73'))?.text ?? null);
  try {
    await page.goto(base + '#/tasks');
    await openCard(page, 73);
    await box.fill('On its way');
    await box.press('Enter');
    await until(() => ids.length === 1);
    await page.keyboard.press('Escape');
    await made.waitFor({ state: 'detached' });
    answer({ status: 502, json: {} });
    await later(200);
    assert.equal(await kept(), 'On its way');
    await openCard(page, 73);
    await box.press('Enter');
    await until(() => ids.length === 2);
    assert.equal(ids[1], ids[0], 'the hub knows it as the same comment');
    await page.keyboard.press('Escape');
    await made.waitFor({ state: 'detached' });
    answer({ status: 201, json: { ok: true, comment: {}, deliveries: [] } });
    await until(async () => await kept() === null);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
