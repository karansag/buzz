// Tasks on a team's board, in the history and on an agent's page.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names, now, threadPart } from './fixtures/mobile-state.js';
import { openMocked, openTasks, fit, settled, sidebar, teamBoard } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const setup = (width, height, touch = true) => openMocked(browser, width, height, touch);

test('touch navigation, filtering and agent chips', async () => {
  const { page, errors } = await setup(390,844);
  try {
    // These checks are about the tile grid, one of the sidebar's views.
    await page.addInitScript(() => localStorage.setItem('agent-swarm:sidebar-agents-view', 'tiles'));
    await page.goto(base);
    await page.waitForSelector('.overview');
    assert.equal(await page.locator('#agent-sidebar').isVisible(), false);
    const panel = await sidebar(page);
    await page.waitForSelector('.bee-tile');
    assert.equal(await page.locator('.bee-tile').count(), 8);
    assert.equal(await page.locator('.bee-tile .bee-working-halo').count(), 2);
    const identity = await page.locator('.bee-tile').first().evaluate(tile => ({
      machine: tile.style.getPropertyValue('--machine'),
      wing: tile.querySelector('ellipse[transform]').getAttribute('fill'),
      harness: tile.querySelector('ellipse[cx="25"]').getAttribute('fill'),
      halo: tile.querySelector('.bee-working-halo circle').getAttribute('stroke'),
    }));
    assert.equal(identity.machine, identity.wing);
    assert.equal(identity.harness, '#56b4e9');
    assert.equal(identity.halo, '#9be879');
    await panel.locator('.harness-filter button[aria-label*="Claude" i]').tap();
    assert.equal(await page.locator('.bee-tile').count(), 4);
    await page.locator('.bee-tile').first().tap();
    await page.waitForSelector('.focus-back');
    assert.match(page.url(), /agent\/numbat/);
    assert.ok(await page.locator('.stage').evaluate(e => Math.abs(e.getBoundingClientRect().top) < 30));
    assert.equal(await page.locator('.status-history').getAttribute('open'), null);
    await page.locator('.status-history summary').tap();
    assert.notEqual(await page.locator('.status-history').getAttribute('open'), null);
    await page.locator('.focus-back').tap();
    // Wait for the inline list. During hashchange the toggle still describes
    // the closed drawer and a click can hide the newly mounted list.
    await page.locator("#overview-agents").waitFor();
    assert.deepEqual(await page.locator('.agents-view-switch > button').allTextContents(), ['teams', 'tiles']);
    await page.locator('.agents-view-switch button', { hasText: 'teams' }).tap();
    await page.locator('.agents-panel .team-mate', { hasText: names[1] }).first().tap();
    await page.waitForSelector('.focus-back');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('task completion has one note-aware action across board, agent page, and history', async () => {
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
    await teamBoard(page, base, state);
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
    await unassigned.getByRole('combobox', { name: 'Assign task #74' }).selectOption('stoat');
    await unassigned.getByRole('button', { name: 'start work' }).tap();
    await page.waitForFunction(() => [...document.querySelectorAll('.col.picked_up .tcard')]
      .some(e => e.textContent.includes('Long path regression')));
    assert.deepEqual(patches[2], { id: 74, assignee: 'stoat' });
    assert.deepEqual(patches[3], { id: 74, status: 'picked_up' });

    await page.goto(base + '#/agent/stoat');
    await openTasks(page);
    const row = page.locator('.trow').filter({ hasText: 'Make the dashboard mobile friendly' });
    await row.getByRole('button', { name: 'complete task' }).tap();
    await page.waitForFunction(() => [...document.querySelectorAll('.trow.done')]
      .some(e => e.textContent.includes('Make the dashboard mobile friendly')));
    assert.deepEqual(patches[4], { id: 73, status: 'done', note: 'Check the mobile dashboard at 390px.' });

    await page.evaluate(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
    await page.goto(base + '#/tasks');
    const tile = page.locator('.htile').filter({ hasText: 'Long path regression' });
    await tile.getByRole('button', { name: 'complete task' }).tap();
    await tile.locator('.task-verification textarea').fill('Open the board and inspect task #74.');
    await tile.getByRole('button', { name: 'complete task' }).tap();
    await tile.getByRole('button', { name: 'reopen' }).waitFor();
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
    assert.equal((await page.locator('.agent-tasks-toggle').innerText()).trim(), 'tasks · 2 open · 3 in all');
    await openTasks(page);
    await page.locator('.trow').first().waitFor();
    assert.deepEqual(await ids(), ['#72', '#73', '#75']);
    assert.match(await page.locator('.agent-tasks-head').innerText(), /the whole team's tasks/);
    // A new task from a queen's page goes to her team, marked as a team.
    await page.locator('.focus-top').getByRole('button', { name: 'Create task for stoat' }).click();
    const pick = page.locator('dialog.task-dialog[open] select[aria-label="Task assignee"]');
    assert.equal(await pick.inputValue(), 't:1');
    assert.equal((await pick.locator('option:checked').textContent()).trim(), '⬢ agent-swarm · team');
    await page.keyboard.press('Escape');
    await page.goto(base + `#/agent/${names[2]}`);
    await page.locator('.agent-tasks-toggle', { hasText: '0 open · 1 in all' }).waitFor();
    await openTasks(page);
    assert.deepEqual(await ids(), ['#72']);
    assert.doesNotMatch(await page.locator('.agent-tasks-head').innerText(), /whole team/);
    await page.locator('.focus-top').getByRole('button', { name: `Create task for ${names[2]}` }).click();
    assert.equal(await page.locator('dialog.task-dialog[open] select[aria-label="Task assignee"]').inputValue(), names[2]);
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
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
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
test('task history searches done tasks the polled state leaves out', async () => {
  const {page,state,errors} = await setup(1440,900,false);
  state.task_counts = {open:1, picked_up:1, done:2};
  const old = {id:12,title:'Archived spreadsheet cleanup',status:'done',assignee:'ferret',created_at:now-90000,updated_at:now-86000,note:'done long ago',depends_on:[],attachments:[]};
  await page.route('**/tasks?compact=true', route => route.fulfill({json:{tasks:[...state.tasks, old]}}));
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
  try {
    await page.goto(base+'#/tasks');
    await page.locator('.h-title').filter({hasText:'Archived spreadsheet cleanup'}).waitFor();
    await page.locator('.h-title').filter({hasText:'Preserve working halos'}).waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a task card shows its number as a chip, links to its assignee and shows the note on request', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.tasks[0].note = 'Open the page at 390px and check the task list.';
  try {
    await teamBoard(page, base, state);
    const card = page.locator('.tcard', { hasText: 'Make the dashboard mobile friendly' }).first();
    await card.waitFor();
    // The task number is a honey chip, not dim meta text.
    const number = card.locator('.meta .tid');
    assert.equal(await number.innerText(), '#73');
    assert.equal(await number.evaluate(el => getComputedStyle(el).color), 'rgb(242, 169, 59)');
    const owner = card.locator('.meta', { hasText: 'picked up by' });
    assert.equal(await owner.locator('a').innerText(), 'stoat');
    assert.match(await owner.locator('a').getAttribute('href'), /#\/agent\/stoat$/);
    assert.equal(await card.locator('.tnote-body').count(), 0);
    await card.getByRole('button', { name: /how to verify/ }).click();
    assert.equal(await card.locator('.tnote-body').innerText(), state.tasks[0].note);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('on a phone, every task list opens the task detail and links to the agent', async () => {
  const { page, state, errors } = await setup(390, 844);
  const task = state.tasks.find(t => t.id === 73);
  task.team_id = 1;
  await page.route(/^https?:\/\/[^/]+\/tasks\?compact=true$/, route => route.fulfill({ json: { tasks: state.tasks } }));
  await page.route('**/teams/1/tasks?done_limit=10', route => route.fulfill({ json: { tasks: [task] } }));
  // Open #73 from the list, check the dialog, and close it with Escape.
  const openDetail = async (list) => {
    const opener = list.getByRole('button', { name: new RegExp(task.title) }).first();
    await opener.tap();
    const dialog = page.getByRole('dialog', { name: task.title });
    await dialog.waitFor();
    assert.equal(await dialog.locator('header').getByText('#73').count(), 1);
    assert.equal(await dialog.locator('.task-details-text').first().innerText(), task.description);
    assert.match(await dialog.getByRole('link', { name: 'stoat' }).getAttribute('href'), /#\/agent\/stoat$/);
    const box = await dialog.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await opener.evaluate(el => el === document.activeElement), true);
  };
  try {
    // A team's board.
    await teamBoard(page, base, state);
    const card = page.locator('.board .tcard', { hasText: task.title }).first();
    await card.waitFor();
    await settled(card);
    // At rest the title is underlined, and its label sits at the top of the
    // 44px tap target instead of being centred in it.
    const look = await card.locator('.task-open').evaluate(button => {
      const label = button.querySelector('.task-open-label');
      return { line: getComputedStyle(label).textDecorationLine, height: button.getBoundingClientRect().height,
        gap: label.getBoundingClientRect().top - button.getBoundingClientRect().top };
    });
    assert.equal(look.line, 'underline');
    assert.ok(look.height >= 44);
    assert.ok(look.gap < 2);
    await openDetail(card);
    assert.equal(await card.getByRole('link', { name: 'stoat', exact: true }).count(), 1);

    // An agent's page: the row opens the detail, and a link next to the
    // assignee select opens the agent; the select still assigns.
    await page.goto(base + '#/agent/stoat');
    await openTasks(page);
    const row = page.locator('.trow', { hasText: task.title });
    await row.waitFor();
    assert.equal(await row.getByRole('button', { name: /#73/ }).count(), 1);
    await openDetail(row);
    const agent = row.getByRole('link', { name: 'open stoat →' });
    assert.match(await agent.getAttribute('href'), /#\/agent\/stoat$/);
    assert.ok((await agent.boundingBox()).height >= 44);
    assert.equal(await row.getByRole('combobox', { name: 'Assign task #73' }).inputValue(), 'stoat');
    await fit(page);

    // History.
    await page.evaluate(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
    await page.goto(base + '#/tasks');
    const tile = page.locator('.htile', { hasText: task.title });
    await tile.waitFor();
    await openDetail(tile);

    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a task thread shows Markdown comments, takes an owner comment, and the card counts it', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const task = state.tasks.find(t => t.id === 73);
  const at = Date.now() / 1000 - 600;
  state.comments = { 73: [
    { id: 1, task_id: 73, author: 'owner', body: 'Any **news**?', created_at: at - 60, attachments: [], kind: 'comment' },
    { id: 2, task_id: 73, author: 'stoat', body: '- phones done\n- tablets next', created_at: at, attachments: [], kind: 'comment' },
  ] };
  Object.assign(task, { comment_count: 2, last_comment_at: at });
  const posts = [];
  page.on('request', req => { if (req.method() === 'POST' && req.url().endsWith('/tasks/73/comments')) posts.push(req.postDataJSON()); });
  try {
    await teamBoard(page, base, state);
    const card = page.locator('.tcard', { hasText: task.title }).first();
    await card.waitFor();
    assert.equal(await card.locator('.tcomments').innerText(), '💬 2 comments · latest 10m ago');
    await card.getByRole('button', { name: new RegExp(task.title) }).click();
    const dialog = page.getByRole('dialog', { name: task.title });
    const items = dialog.locator('.task-comment');
    await items.nth(1).waitFor();
    // Newest last, each rendered as Markdown.
    assert.equal(await items.nth(0).locator('.md strong').innerText(), 'news');
    assert.deepEqual(await items.nth(1).locator('.md li').allInnerTexts(), ['phones done', 'tablets next']);
    assert.equal(await dialog.locator('.task-comment-author').nth(1).innerText(), 'stoat');
    const box = dialog.getByRole('textbox', { name: 'Comment on task #73' });
    await box.fill('Please post the tablet plan.');
    await box.press('Enter');
    await dialog.getByRole('status').filter({ hasText: 'Posted and sent to stoat.' }).waitFor();
    assert.deepEqual(posts.map(({ client_id, ...post }) => post), [{ body: 'Please post the tablet plan.', to: 'assignee' }]);
    assert.equal(await box.inputValue(), '');
    await items.nth(2).waitFor();
    assert.equal(await items.nth(2).locator('.md').innerText(), 'Please post the tablet plan.');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a quiet picked-up task can be pinged for an update once, and an offline holder cannot', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const wall = Date.now() / 1000;
  const task = state.tasks.find(t => t.id === 73);
  Object.assign(task, { updated_at: wall - 5 * 3600 - 60 });
  state.tasks.push({ id: 75, title: 'Held by a stopped agent', assignee: 'stopped-agent', status: 'picked_up',
    created_at: wall - 100, updated_at: wall - 100, depends_on: [], attachments: [] });
  const pings = [];
  await page.route('**/tasks/*/ping', route => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[2]);
    pings.push(id);
    const comment = { id: 9100, task_id: id, author: 'owner', kind: 'ping', created_at: Date.now() / 1000,
      body: 'Please post a short status update on this task.', attachments: [] };
    (state.comments[id] ||= []).push(comment);
    return route.fulfill({ status: 201, json: { ok: true, comment,
      delivery: { ok: true, status: 'delivered', recipient: 'stoat', message_id: 5 } } });
  });
  try {
    await teamBoard(page, base, state);
    const card = page.locator('.tcard', { hasText: task.title }).first();
    await card.waitFor();
    assert.equal(await card.locator('.task-quiet').innerText(), 'no update for 5h');
    const ping = card.getByRole('button', { name: 'ping for update' });
    await ping.click();
    await card.getByRole('button', { name: 'pinged just now' }).waitFor();
    assert.ok(await card.getByRole('button', { name: 'pinged just now' }).isDisabled());
    assert.deepEqual(pings, [73]);

    const held = page.locator('.tcard', { hasText: 'Held by a stopped agent' }).first();
    const offline = held.getByRole('button', { name: 'stopped-agent offline' });
    await offline.waitFor();
    assert.ok(await offline.isDisabled());
    assert.equal(await held.locator('.task-quiet').count(), 0);

    // In the task's dialog the ping shows in the thread, marked as a ping.
    await card.getByRole('button', { name: new RegExp(task.title) }).click();
    const dialog = page.getByRole('dialog', { name: task.title });
    const item = dialog.locator('.task-comment.ping');
    await item.waitFor();
    assert.equal(await item.locator('.task-comment-kind').innerText(), 'ping');
    assert.deepEqual(pings, [73]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('the task dialog knows what the card knows: an offline queen, and a ping a lost answer stored', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const wall = Date.now() / 1000;
  // A team task with no assignee reaches the team's queen; give it a stopped pane.
  state.teams[0].queen = 'stopped-agent';
  state.tasks.push({ id: 76, title: 'Team task with a stopped queen', status: 'picked_up', team_id: 1,
    created_at: wall - 100, updated_at: wall - 100, depends_on: [], attachments: [] });
  const task = state.tasks.find(t => t.id === 73);
  // The ping is stored, but its answer never arrives.
  let pings = 0;
  await page.route('**/tasks/73/ping', route => {
    pings += 1;
    (state.comments[73] ||= []).push({ id: 9200, task_id: 73, author: 'owner', kind: 'ping',
      body: 'Please post a short status update on this task.', created_at: Date.now() / 1000, attachments: [] });
    return route.abort();
  });
  try {
    await teamBoard(page, base, state);
    const queenCard = page.locator('.tcard', { hasText: 'Team task with a stopped queen' }).first();
    await queenCard.getByRole('button', { name: 'stopped-agent offline' }).waitFor();
    await queenCard.getByRole('button', { name: /Team task with a stopped queen/ }).click();
    const queenDialog = page.getByRole('dialog', { name: 'Team task with a stopped queen' });
    const offline = queenDialog.getByRole('button', { name: 'stopped-agent offline' });
    await offline.waitFor();
    assert.ok(await offline.isDisabled());
    await queenDialog.getByRole('button', { name: 'close' }).click();

    const card = page.locator('.tcard', { hasText: task.title }).first();
    await card.getByRole('button', { name: new RegExp(task.title) }).click();
    const dialog = page.getByRole('dialog', { name: task.title });
    await dialog.getByRole('button', { name: 'ping for update' }).click();
    await dialog.getByRole('status').filter({ hasText: 'Unknown whether the ping went out' }).waitFor();
    // The reloaded thread shows the stored ping, so the button does too.
    await dialog.locator('.task-comment.ping').waitFor();
    const after = dialog.getByRole('button', { name: 'pinged just now' });
    await after.waitFor();
    assert.ok(await after.isDisabled());
    assert.equal(pings, 1);
    assert.deepEqual(errors.filter(e => !/Failed to load resource|ERR_FAILED/.test(e)), []);
  } finally { await page.close(); }
});
test('a comment whose outcome is unclear says so and reloads the thread before a retry', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const task = state.tasks.find(t => t.id === 73);
  state.comments = { 73: [] };
  let gets = 0, mode = 'lost';
  // Registered after the fixture's route, so it answers first.
  await page.route(/\/tasks\/73\/comments(\?|$)/, async route => {
    if (route.request().method() === 'GET') { gets += 1; return route.fulfill({ json: threadPart(state.comments[73], new URL(route.request().url()).searchParams, { assignee: ['stoat'], thread: ['stoat'], team: ['stoat'], nobody: [] }) }); }
    const comment = { id: 50, task_id: 73, author: 'owner', created_at: Date.now() / 1000, attachments: [], kind: 'comment',
      ...route.request().postDataJSON() };
    if (mode === 'lost') {
      // Stored on the hub, but the answer never reaches the page.
      state.comments[73].push(comment);
      return route.abort('connectionreset');
    }
    if (mode === 'broken') return route.fulfill({ status: 201, contentType: 'application/json', body: '{"ok": tr' });
    return route.fulfill({ status: 201, json: { ok: true, comment,
      deliveries: [{ ok: false, status: 'unknown', recipient: 'stoat', delivery_error: 'timed out' }] } });
  });
  try {
    await teamBoard(page, base, state);
    const card = page.locator('.tcard', { hasText: task.title }).first();
    await card.getByRole('button', { name: new RegExp(task.title) }).click();
    const dialog = page.getByRole('dialog', { name: task.title });
    await dialog.locator('.task-thread-empty', { hasText: 'No comments yet.' }).waitFor();
    const loaded = gets;
    const box = dialog.getByRole('textbox', { name: 'Comment on task #73' });
    await box.fill('Any news?');
    await dialog.getByRole('button', { name: 'post', exact: true }).click();
    await dialog.getByRole('status').filter({ hasText: 'Unknown whether it was posted; draft kept.' }).waitFor();
    // The thread is read again after that and shows the stored comment; the
    // draft stays.
    await dialog.locator('.task-comment .md', { hasText: 'Any news?' }).waitFor();
    assert.ok(gets > loaded);
    assert.equal(await box.inputValue(), 'Any news?');
    // A 201 whose body breaks after the headers is unclear too: draft kept.
    mode = 'broken';
    await box.fill('Broken answer');
    const before = gets;
    await dialog.getByRole('button', { name: 'post', exact: true }).click();
    // The status reads as before, so wait for the thread to be read again.
    for (let i = 0; gets <= before && i < 250; i++) await page.waitForTimeout(20);
    assert.ok(gets > before);
    await page.waitForFunction(() => document.querySelector('.task-thread-form button.act').textContent === 'post');
    assert.match(await dialog.getByRole('status').innerText(), /Unknown whether it was posted/);
    assert.equal(await box.inputValue(), 'Broken answer');
    mode = 'unknown';
    await box.fill('Second try');
    await dialog.getByRole('button', { name: 'post', exact: true }).click();
    await dialog.getByRole('status').filter({ hasText: 'Posted. Unknown whether stoat got it; check the pane' }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
