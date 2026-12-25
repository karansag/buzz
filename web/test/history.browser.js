// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';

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
