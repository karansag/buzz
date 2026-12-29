// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock, now } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

// Three tasks whose text mentions the fourth one's number, and an agent
// status line that does too: typing "310" used to list all four.
function historyState() {
  const state = fixture();
  const now = state.now;
  const task = (id, title, description, status) => ({
    id, title, description, status, created_at: now - id, updated_at: now - id / 2,
    depends_on: [], attachments: [],
  });
  state.tasks = [
    { ...task(310, 'Search by task number', 'A bare number should find its own task.', 'picked_up'), assignee: 'stoat' },
    task(311, 'Mention 310 in passing', 'Unrelated work: 310 was fixed elsewhere.', 'open'),
    task(312, 'Search fix for 310', 'Both words appear here, so a two-word query still matches.', 'done'),
    task(313, 'Notes about 999', 'No such task exists, so 999 is searched as text.', 'open'),
  ];
  state.recipients[0].summaries = [
    { text: 'working on #310 search', ts: now, source: 'agent' },
  ];
  return state;
}

async function openHistory(state = historyState(), viewport = { width: 1100, height: 900 }) {
  const { page, errors } = await openPage(browser, { viewport });
  await mock(page, state);
  await page.goto(base + '#/tasks');
  await page.waitForSelector('.h-search');
  return { page, errors };
}

// The ids of the task tiles on screen, in order, and the header's count.
async function shownIds(page) {
  return page.locator('.h-grid .htile').evaluateAll(tiles => tiles.map(t =>
    t.classList.contains('status-line') ? 'status' : (t.querySelector('.h-id')?.textContent || '?')));
}

async function search(page, text, expected) {
  await page.locator('.h-search').fill(text);
  await page.waitForFunction(
    n => document.querySelectorAll('.h-grid .htile').length === n, expected.length);
  return shownIds(page);
}

test('a bare task number shows only that task, not every mention of it', async () => {
  const { page, errors } = await openHistory();
  try {
    assert.deepEqual(await search(page, '310', ['#310']), ['#310']);
    // No status line either, though one says "working on #310 search".
    assert.equal(await page.locator('.htile.status-line').count(), 0);
    assert.equal(await page.locator('.history h2 .count').textContent(), '· 1 of 4 tasks');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('status lines are hidden until the chip is turned on, and the choice is kept', async () => {
  const { page, errors } = await openHistory();
  const chip = () => page.getByRole('button', { name: /^status lines/ });
  const heading = () => page.locator('.history h2 .count').textContent();
  try {
    // Nothing to add while not searching or filtering: no chip.
    assert.equal(await chip().count(), 0);
    assert.deepEqual(await search(page, '310 search', ['#310', '#312']), ['#310', '#312']);
    assert.equal(await heading(), '· 2 of 4 tasks');
    assert.equal(await chip().getAttribute('aria-pressed'), 'false');
    assert.equal((await chip().textContent()).trim(), 'status lines 1');
    // On: the line shows, and the heading counts it.
    await chip().click();
    await page.waitForFunction(() => document.querySelectorAll('.h-grid .htile.status-line').length === 1);
    assert.equal(await chip().getAttribute('aria-pressed'), 'true');
    assert.match(await heading(), /^· 3 of 4 tasks \+ \d+ status lines$/);
    // Remembered across a reload, still on.
    await page.reload();
    await page.waitForSelector('.h-search');
    await page.locator('.h-search').fill('310 search');
    await page.waitForSelector('.htile.status-line');
    assert.equal(await chip().getAttribute('aria-pressed'), 'true');
    // Off again: hidden, and a status chip also hides the toggle.
    await chip().click();
    await page.waitForFunction(() => document.querySelectorAll('.htile.status-line').length === 0);
    assert.equal(await heading(), '· 2 of 4 tasks');
    await page.getByRole('button', { name: /^done/ }).click();
    assert.equal(await chip().count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the agent filter counts tasks only while status lines are hidden', async () => {
  const { page, errors } = await openHistory();
  try {
    await page.locator('.h-search').fill('310 search');
    const counts = async () => {
      await page.locator('.h-agentbutton').click();
      await page.waitForSelector('.h-agentrow');
      const rows = await page.locator('.h-agentrow').evaluateAll(all => all.map(r =>
        [r.querySelector('.h-agentrow-name').textContent, parseInt(r.querySelector('.n').textContent)]));
      await page.keyboard.press('Escape');
      return Object.fromEntries(rows.filter(([name]) => name !== 'all agents'));
    };
    // stoat has task 310; the status line's agent is the first recipient.
    const hidden = await counts();
    assert.deepEqual(hidden, { stoat: 1 });
    await page.getByRole('button', { name: /^status lines/ }).click();
    await page.waitForSelector('.htile.status-line');
    const shown = await counts();
    assert.equal(Object.values(shown).reduce((a, n) => a + n, 0), 2, JSON.stringify(shown));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('#310 picks the same task', async () => {
  const { page, errors } = await openHistory();
  try {
    assert.deepEqual(await search(page, '#310', ['#310']), ['#310']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a number that is no task id is still searched as text', async () => {
  const { page, errors } = await openHistory();
  try {
    // Task 313's text mentions 999; no task has that id.
    assert.deepEqual(await search(page, '999', ['#313']), ['#313']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('several words keep the usual AND search', async () => {
  const { page, errors } = await openHistory();
  try {
    // In a longer query a number still matches its task's id, as before, and
    // "search" then has to appear too: 310's title and 312's both have it.
    // The status line holds both words and is the newest record, but status
    // lines stay hidden until the chip is on.
    assert.deepEqual(await search(page, '310 search', ['#310', '#312']), ['#310', '#312']);
    await page.getByRole('button', { name: /^status lines/ }).click();
    assert.deepEqual(await search(page, '310 search', ['status', '#310', '#312']),
                     ['status', '#310', '#312']);
    // No task 310 here, so the number is plain text: only 311's title fits.
    assert.deepEqual(await search(page, '310 passing', ['#311']), ['#311']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('task details show the full text at a readable size and return focus on close', async () => {
  const state = historyState();
  const [task] = state.tasks;
  task.description = 'First paragraph.\n\n' + 'More task context. '.repeat(60) + 'End of description.';
  task.note = 'Verify this step. '.repeat(30) + 'End of verification.';
  const viewport = { width: 390, height: 680 };
  const { page, errors } = await openHistory(state, viewport);
  try {
    await search(page, '310', ['#310']);
    const opener = page.locator('.htile .task-open');
    const preview = page.locator('.htile .h-field').first();
    assert.ok(!(await preview.textContent()).includes('End of description.'));
    await opener.focus();
    await opener.press('Enter');
    const dialog = page.getByRole('dialog', { name: task.title });
    await dialog.waitFor();
    const sections = dialog.locator('.task-details-text');
    const flat = text => text.replace(/\s+/g, ' ').trim();
    assert.deepEqual((await sections.allTextContents()).map(flat), [task.description, task.note].map(flat));
    const previewSize = await preview.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    const fullSize = await sections.first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(fullSize > previewSize);
    const bounds = await dialog.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width);
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= viewport.height);
    const scrollable = dialog.locator('.task-details-body');
    assert.ok(await scrollable.evaluate(el => el.scrollHeight > el.clientHeight));
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.classList.contains('task-open'));
    assert.equal(await page.locator('.h-search').inputValue(), '310');

    await opener.click();
    await dialog.getByRole('button', { name: 'close' }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// Titles about PRs, one whose note names them, and one where only the
// description does, beside words that merely start with "pr".
function prState() {
  const state = historyState();
  const now = state.now;
  const task = (id, title, extra = {}) => ({
    id, title, description: '', note: null, status: 'done', created_at: now - id,
    updated_at: now - id, depends_on: [], attachments: [], ...extra,
  });
  state.tasks = [
    task(401, 'Organize the open PRs by theme'),
    task(402, 'Recap the work', { note: 'Audited 35 open PRs; opened PR 13210.' }),
    task(403, 'Freeze prompt progress', { description: 'list the open PRs here' }),
    task(404, 'Draft principles for prompts'),
  ];
  state.recipients[0].summaries = [];
  return state;
}

test('words match titles first, then notes, and short words stay whole', async () => {
  const { page, errors } = await openHistory(prState());
  const chip = () => page.getByRole('button', { name: /^descriptions/ });
  try {
    await page.evaluate(() => localStorage.removeItem('agent-swarm.history.descriptions'));
    // The divider between title and note matches is in the flat list; a team
    // puts its open tasks first, so there is none.
    await page.getByRole('button', { name: 'group by team' }).click();
    assert.deepEqual(await search(page, 'open PRs', ['#401', '#402']), ['#401', '#402']);
    // A divider sits between the title match and the note match.
    assert.deepEqual(await page.locator('.h-grid > *').evaluateAll(els => els.map(e =>
      e.classList.contains('h-tier') ? e.textContent : e.querySelector('.h-id').textContent)),
      ['#401', 'also matched in notes', '#402']);
    assert.deepEqual(await page.locator('.h-grid mark').allTextContents(), ['open', 'PRs', 'open', 'PRs', 'opened']);
    // The description is searched only with the chip on.
    assert.equal(await chip().getAttribute('aria-pressed'), 'false');
    assert.equal((await chip().textContent()).trim(), 'descriptions +1');
    await chip().click();
    await page.waitForFunction(() => document.querySelectorAll('.h-grid .htile').length === 3);
    assert.deepEqual(await shownIds(page), ['#401', '#402', '#403']);
    assert.equal((await chip().textContent()).trim(), 'descriptions −1');
    await chip().click();
    // "pr" is a whole word: no prompt, progress or principles; 402's note
    // says "opened PR 13210".
    assert.deepEqual(await search(page, 'pr', ['#401', '#402']), ['#401', '#402']);
    // A PR number finds the note that names it.
    assert.deepEqual(await search(page, '13210', ['#402']), ['#402']);
    assert.deepEqual(await page.locator('.h-grid mark').allTextContents(), ['13210']);
    // A quoted phrase must appear as written.
    assert.deepEqual(await search(page, '"themes open"', []), []);
    assert.deepEqual(await search(page, '"by theme"', ['#401']), ['#401']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a failed fetch of older status lines says so and can be tried again', async () => {
  const state = historyState();
  const user = state.recipients[0].user_id;
  const { page, errors } = await openPage(browser, { viewport: { width: 1100, height: 900 } });
  await mock(page, state);
  let failing = true;
  await page.route('**/api/summaries', route => failing
    ? route.fulfill({ status: 500, json: { detail: { error: 'boom' } } })
    : route.fulfill({ json: { summaries: { [user]: [
      { text: 'working on #310 search', ts: state.now, source: 'agent' },
      { text: 'older #310 search note', ts: state.now - 500, source: 'agent' }] } } }));
  const notice = page.locator('.h-lines-failed');
  try {
    await page.goto(base + '#/tasks');
    await page.waitForSelector('.h-search');
    await search(page, '310 search', ['#310', '#312']);
    await page.getByRole('button', { name: /^status lines/ }).click();
    await notice.waitFor();
    assert.match(await notice.innerText(), /Could not load older status lines/);
    assert.equal(await page.locator('.htile.status-line').count(), 1);
    failing = false;
    await notice.getByRole('button', { name: 'try again' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.htile.status-line').length === 2);
    assert.equal(await notice.count(), 0);
    assert.deepEqual(errors.filter(e => !/500/.test(e)), []);
  } finally { await page.close(); }
});

test('equal counts keep compact history, and old search text is loaded once across polls', async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 1100, height: 900 } });
  const state = historyState();
  state.task_counts = { open: 2, done: 302, picked_up: 1 };
  const older = Array.from({ length: 301 }, (_, i) => ({
    id: i + 1, title: 'Archived job ' + i, status: 'done', needs_text: true,
    updated_at: now - 3000, created_at: now - 4000, attachments: [],
  }));
  const calls = [], ids = [];
  await mock(page, state);
  page.on('request', r => {
    const u = new URL(r.url());
    if (u.pathname === '/tasks') calls.push(u.search);
  });
  await page.route('**/tasks?compact=true', r => r.fulfill({ json: { tasks: older } }));
  await page.route('**/tasks/text?*', r => {
    const batch = new URL(r.request().url()).searchParams.get('ids').split(',').map(Number);
    ids.push(...batch);
    return r.fulfill({ json: { tasks: batch.map(id => ({ id, updated_at: now - 3000,
      note: id === 1 ? 'pelican verified' : '', description: id === 301 ? 'penguin details' : '' })) } });
  });
  try {
    await page.goto(base + '#/tasks');
    await page.locator('.history h2').filter({ hasText: '305 tasks' }).waitFor();
    assert.deepEqual(ids, []);
    const search = page.locator('.h-search');
    await search.fill('pelican');
    await page.getByText('pelican verified').waitFor();
    await search.fill('penguin');
    await page.locator('.h-desc').click();
    await page.getByText('penguin details').waitFor();
    // A fresh snapshot with equal counts must not fetch either list again.
    state.tasks[0].title = 'another penguin';
    await page.getByText('another penguin', { exact: false }).first().waitFor();
    await search.fill('#301');
    await page.locator('.htile .task-open').click();
    await page.locator('dialog.task-details').getByText('penguin details').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Edit task #301' }).click();
    assert.equal(await page.locator('.h-edit textarea').inputValue(), 'penguin details');
    assert.deepEqual(calls, ['?compact=true']);
    assert.deepEqual(ids.sort((a, b) => a - b), older.map(t => t.id));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('an old task cannot be edited with stale or missing text, and retry reads the list again', async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 1100, height: 900 } });
  await mock(page, historyState());
  let version = 1;
  await page.route('**/tasks?compact=true', r => r.fulfill({ json: { tasks: [
    { id: 27, title: 'Older task', status: 'done', created_at: now, updated_at: version, needs_text: true },
  ] } }));
  await page.route('**/tasks/text?*', r => r.fulfill({ json: { tasks: [
    { id: 27, description: 'new description', note: 'new note', updated_at: 2 },
  ] } }));
  try {
    await page.goto(base + '#/tasks?q=%2327');
    const retry = page.getByRole('button', { name: 'try again' });
    await retry.waitFor();
    const edit = page.getByRole('button', { name: 'Edit task #27' });
    assert.ok(await edit.isDisabled());
    assert.ok(await page.locator('.htile .task-open').isDisabled());
    version = 2;
    await retry.click();
    await edit.click();
    assert.equal(await page.locator('.h-edit textarea').inputValue(), 'new description');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// Real state deltas omit unchanged counts. Age a done task out of the
// recent window without making the page read the compact list again.
async function agingHistory(startInFeed) {
  const { page, errors } = await openPage(browser, { viewport: { width: 1100, height: 900 } });
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
  const state = historyState();
  await mock(page, state);
  const task = state.tasks.find(t => t.id === 312);
  const others = state.tasks.filter(t => t !== task);
  const { description, ...row } = task;
  let current = startInFeed ? task : null, changes = 0, lists = 0;
  const stamps = { tasks: '0', task_counts: 'same' };
  await page.route('**/api/state', r => {
    const tasks = current ? [...others, current] : others;
    const body = { ...state, tasks, boot: '12345678', stamps };
    if (!r.request().headers()['x-state-have']) body.task_counts = { done: 1, picked_up: 1, open: 2 };
    return r.fulfill({ json: body });
  });
  await page.route('**/tasks?compact=true', r => {
    lists++;
    return r.fulfill({ json: { tasks: [...others, { ...row, needs_text: true }] } });
  });
  await page.route('**/tasks/text?*', r => r.fulfill({ json: { tasks: [
    { id: task.id, updated_at: task.updated_at, description, note: null },
  ] } }));
  await page.goto(base + '#/tasks');
  await page.getByText(description).waitFor();
  async function update(next) {
    current = next;
    stamps.tasks = String(++changes);
    others[0].title = 'Poll ' + changes;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('.htile').filter({ hasText: others[0].title }).waitFor();
    assert.equal(lists, 1);
  }
  return { page, errors, task, update };
}

for (const editor of [true, false]) {
  test(`aging out of current tasks preserves the ${editor ? 'edit draft' : 'open window'}`, async () => {
    const { page, errors, update } = await agingHistory(true);
    try {
      if (editor) {
        await page.getByRole('button', { name: 'Edit task #312' }).click();
        await page.locator('.h-edit textarea').fill('unsaved words');
      } else {
        await page.locator('.task-open').filter({ hasText: '#312' }).click();
        await page.locator('dialog.task-details').waitFor();
      }
      await update(null);
      if (editor) assert.equal(await page.locator('.h-edit textarea').inputValue(), 'unsaved words');
      else assert.equal(await page.locator('dialog.task-details').count(), 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('an edited task keeps its newest text when it leaves the current tasks', async () => {
  const { page, errors, update, task } = await agingHistory(false);
  try {
    await update({ ...task, updated_at: now, description: 'Edited yesterday' });
    await page.getByText('Edited yesterday').waitFor();
    await update(null);
    await page.getByRole('button', { name: 'Edit task #312' }).click();
    assert.equal(await page.locator('.h-edit textarea').inputValue(), 'Edited yesterday');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('one missing row leaves other note matches searchable', async () => {
  const { page } = await openPage(browser, { viewport: { width: 1100, height: 900 } });
  await mock(page, historyState());
  await page.route('**/tasks?compact=true', r => r.fulfill({ json: { tasks: [5, 6].map(id => ({
    id, status: 'done', title: 'Old ' + id, created_at: now, updated_at: now, needs_text: true,
  })) } }));
  await page.route('**/tasks/text?*', r => r.fulfill({ json: { tasks: [
    { id: 5, updated_at: now, description: '', note: 'pelican verified' },
  ] } }));
  try {
    await page.goto(base + '#/tasks?q=pelican');
    await page.getByRole('button', { name: 'try again' }).waitFor();
    assert.deepEqual(await shownIds(page), ['#5']);
  } finally { await page.close(); }
});

test('waiting for older status lines does not claim there are no matches', async () => {
  const { page } = await openPage(browser, { viewport: { width: 1100, height: 900 } });
  const state = historyState();
  await mock(page, state);
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.statusLines', '1'));
  let release;
  const gate = new Promise(r => { release = r; });
  await page.route('**/api/summaries', async r => {
    await gate;
    await r.fulfill({ json: { summaries: { [state.recipients[0].user_id]: [
      { text: 'pelican progress', ts: now - 1000, source: 'agent' },
    ] } } });
  });
  try {
    await page.goto(base + '#/tasks?q=pelican');
    await page.getByText('Searching…').waitFor();
    assert.equal(await page.getByText(/No tasks match/).count(), 0);
    release();
    await page.getByText('pelican progress').waitFor();
  } finally { release(); await page.close(); }
});

test('a new status after the first search keeps the previous matches visible without Searching', async () => {
  const { page } = await openPage(browser, { viewport: { width: 1100, height: 900 } });
  const state = historyState();
  await mock(page, state);
  const who = state.recipients[0];
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.statusLines', '1'));
  await page.route('**/api/summaries', r => r.fulfill({ json: { summaries: {
    [who.user_id]: [{ text: 'pelican yesterday', ts: now - 1000, source: 'agent' }],
  } } }));
  try {
    await page.goto(base + '#/tasks?q=pelican');
    const prior = page.getByText('pelican yesterday');
    await prior.waitFor();
    who.summaries.unshift({ text: 'pelican today', ts: now + 1, source: 'agent' });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('.history').getByText('pelican today').waitFor();
    assert.equal(await prior.count(), 1);
    assert.equal(await page.getByText('Searching…').count(), 0);
  } finally { await page.close(); }
});

for (const mode of ['editor', 'dialog', 'editor after failed fetch']) {
  test(`a newer archive revision keeps an open ${mode} mounted`, async () => {
    const editor = mode !== 'dialog';
    const { page } = await openPage(browser, { viewport: { width: 1100, height: 900 } });
    const state = historyState();
    state.task_counts = { done: 23 };
    await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
    await mock(page, state);
    let version = 1, writes = 0;
    await page.route('**/tasks/27', r => { writes++; return r.fulfill({ json: {} }); });
    await page.route('**/tasks?compact=true', r => r.fulfill({ json: { tasks: [
      { id: 27, title: 'Old row', updated_at: version, created_at: now - 9000, status: 'done', needs_text: true },
    ] } }));
    await page.route('**/tasks/text?*', r => r.fulfill({ json: { tasks: version === 2 && mode.includes('failed') ? [] : [
      { id: 27, updated_at: version, description: 'description ' + version, note: 'tested' },
    ] } }));
    try {
      await page.goto(base + '#/tasks');
      await page.locator('.htile').getByText('description 1').waitFor();
      if (editor) {
        await page.getByRole('button', { name: 'Edit task #27' }).click();
        await page.locator('.h-edit textarea').fill('my draft');
      } else {
        await page.locator('.task-open').filter({ hasText: '#27' }).click();
        await page.locator('dialog.task-details').waitFor();
      }
      // Another edit came and went while the tab was away. The count
      // change now refreshes the archive, but no full row is in the feed.
      version++;
      state.task_counts.done++;
      const response = page.waitForResponse(r => r.url().includes('/tasks/text?'));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await response;
      await page.getByText('Loading task history…').waitFor({ state: 'detached' });
      if (editor) {
        const draft = page.locator('.h-edit textarea');
        if (mode.includes('failed')) await page.getByRole('button', { name: 'try again' }).waitFor();
        else await page.getByText(/title or description changed/).waitFor();
        assert.equal(await draft.inputValue(), 'my draft');
        assert.ok(await draft.isEditable());
        assert.ok(await page.locator('.h-edit button[type=submit]').isDisabled());
        await draft.press('Enter');
        assert.equal(writes, 0);
      } else await page.locator('dialog.task-details').getByText('description 2').waitFor();
    } finally { await page.close(); }
  });
}

test('the feed confirming a save after a lost response does not block the matching draft', async () => {
  const { page } = await openPage(browser, { viewport: { width: 1100, height: 900 } });
  const state = historyState();
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
  await mock(page, state);
  await page.route('**/tasks/311', r => {
    state.tasks = state.tasks.map(t => t.id === 311 ? { ...t, description: 'mine', updated_at: now }
      : t.id === 310 ? { ...t, title: 'Feed refreshed' } : t);
    return r.abort();
  });
  try {
    await page.goto(base + '#/tasks');
    await page.getByRole('button', { name: 'Edit task #311' }).click();
    const draft = page.locator('.h-edit textarea');
    await draft.fill('mine');
    await draft.press('Enter');
    await page.getByText(/not confirmed/).waitFor();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('.htile').getByText(/Feed refreshed/).waitFor();
    assert.equal(await draft.inputValue(), 'mine');
    assert.equal(await page.getByText(/title or description changed/).count(), 0);
    assert.ok(await page.locator('.h-edit button[type=submit]').isEnabled());
  } finally { await page.close(); }
});

for (const grouped of [false, true]) {
  test(`a note-only search keeps the draft through a missing and then nonmatching note (grouped=${grouped})`, async () => {
    const { page } = await openPage(browser);
    const state = historyState();
    state.task_counts = { done: 23 };
    await page.addInitScript(v => localStorage.setItem('agent-swarm.history.groupByTeam', v), grouped ? '1' : '0');
    await mock(page, state);
    let version = 1, resume;
    const hold = new Promise(resolve => { resume = resolve; });
    await page.route('**/tasks?compact=true', r => r.fulfill({ json: { tasks: [
      { id: 27, title: 'Old row', updated_at: version, created_at: now - 9000, status: 'done', needs_text: true },
    ] } }));
    await page.route('**/tasks/text?*', async r => {
      if (version === 2) await hold;
      await r.fulfill({ json: { tasks: [
        { id: 27, updated_at: version, description: 'original', note: version === 1 ? 'pelican' : 'gone' },
      ] } });
    });
    try {
      await page.goto(base + '#/tasks?q=pelican');
      await page.getByRole('button', { name: 'Edit task #27' }).click();
      const draft = page.locator('.h-edit textarea');
      await draft.fill('my draft');
      version++;
      state.task_counts.done++;
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.getByText(/Waiting for the latest task text/).waitFor({ timeout: 5000 });
      assert.equal(await draft.inputValue(), 'my draft');
      resume();
      await page.getByText(/Waiting for the latest task text/).waitFor({ state: 'detached' });
      assert.equal(await draft.inputValue(), 'my draft');
      await page.locator('.h-edit').getByText('cancel').click();
      await page.getByText(/No tasks match/).waitFor();
    } finally { resume(); await page.close(); }
  });
}

test('a task window stays open when an update removes the search match and moves it to done', async () => {
  const { page } = await openPage(browser);
  const state = historyState();
  await mock(page, state);
  try {
    await page.goto(base + '#/tasks?q=passing');
    await page.locator('.htile .task-open').filter({ hasText: '#311' }).click();
    const dialog = page.locator('dialog.task-details');
    await dialog.waitFor();
    state.tasks = state.tasks.map(t => t.id === 311 ? { ...t, title: 'Revised', status: 'done', updated_at: now } : t);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await dialog.getByText(/Revised/).first().waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.getByText(/No tasks match/).waitFor();
  } finally { await page.close(); }
});

test('changing the search keeps a draft even when clearing the search collapses the team', async () => {
  const { page } = await openPage(browser);
  await mock(page, historyState());
  try {
    await page.goto(base + '#/tasks?q=passing');
    await page.getByRole('button', { name: 'Edit task #311' }).click();
    const draft = page.locator('.h-edit textarea');
    await draft.fill('my draft');
    await page.locator('.h-search').fill('unmatched');
    assert.equal(await draft.inputValue(), 'my draft');
    await page.locator('.h-search').fill('');
    await draft.waitFor({ state: 'hidden' });
    await page.locator('.h-search').fill('unmatched');
    assert.equal(await draft.inputValue(), 'my draft');
    await page.locator('.h-edit').getByText('cancel').click();
    await page.getByText(/No tasks match/).waitFor();
  } finally { await page.close(); }
});

for (const grouped of [false, true]) {
  for (const editor of [false, true]) {
    test(`a middle hit keeps ${editor ? 'keyboard focus' : 'a modal dialog'} through a rename and pickup (grouped=${grouped})`, async () => {
      const { page } = await openPage(browser);
      const state = historyState();
      state.tasks = state.tasks.map(t => ({ ...t, status: 'open', title: 'Pelican ' + t.id }));
      await page.addInitScript(v => localStorage.setItem('agent-swarm.history.groupByTeam', v), grouped ? '1' : '0');
      await mock(page, state);
      try {
        await page.goto(base + '#/tasks?q=pelican');
        const draft = page.locator('.h-edit textarea');
        const dialog = page.locator('dialog.task-details');
        if (editor) {
          await page.getByRole('button', { name: 'Edit task #312' }).click();
          await draft.fill('my draft');
        } else {
          await page.locator('.htile .task-open').filter({ hasText: '#312' }).click();
          await dialog.waitFor();
        }
        state.tasks = state.tasks.map(t => t.id === 312
          ? { ...t, title: 'Renamed', status: 'picked_up', assignee: 'stoat', updated_at: now } : t);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        if (editor) {
          await page.getByText(/title or description changed/).waitFor();
          await page.keyboard.type(' continues');
          assert.equal(await draft.inputValue(), 'my draft continues');
        } else {
          await dialog.getByText(/Renamed/).first().waitFor();
          assert.ok(await dialog.evaluate(d => d.matches(':modal')));
        }
      } finally { await page.close(); }
    });
  }
}

test('Back to a collapsed team closes the window and leaves the search box usable', async () => {
  const { page } = await openPage(browser);
  await mock(page, historyState());
  try {
    await page.goto(base + '#/tasks');
    await page.locator('.h-search').waitFor();
    await page.evaluate(() => { location.hash = '#/tasks?q=passing'; });
    await page.locator('.htile .task-open').filter({ hasText: '#311' }).click();
    await page.locator('dialog.task-details').waitFor();
    await page.goBack();
    await page.locator('dialog.task-details').waitFor({ state: 'detached' });
    await page.locator('.h-search').click();
  } finally { await page.close(); }
});
