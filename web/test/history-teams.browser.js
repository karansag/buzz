// Task history grouped by team. Run with `npm run test:browser`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';
import { fit } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

// Two teams, a task whose team was removed, an unassigned task, and one
// assigned to an agent outside any team. Higher ids are newer.
function teamState() {
  const state = fixture();
  const now = state.now;
  state.teams.push({ id: 2, name: 'reviews', queen: 'ferret', members: ['ferret'] });
  state.recipients.find(r => r.user_id === 'ferret').team_id = 2;
  const task = (id, title, status, extra = {}) => ({
    id, title, status, description: `About ${title.toLowerCase()}.`, note: status === 'done' ? 'Checked.' : null,
    created_at: now - 1000 + id, updated_at: now - 500 + id, depends_on: [], attachments: [], ...extra,
  });
  state.tasks = [
    task(201, 'Fix board sync', 'picked_up', { assignee: 'stoat', team_id: 1 }),
    task(202, 'Write team docs', 'open', { team_id: 1 }),
    ...[203, 204, 205, 206, 207, 208, 209, 210].map(id =>
      task(id, id === 204 ? 'Phone check' : `Old job ${id}`, 'done', { assignee: 'stoat', team_id: 1 })),
    task(220, 'Review phone layout', 'done', { assignee: 'ferret', team_id: 2 }),
    task(230, 'Orphan from a removed team', 'open', { team_id: 99 }),
    task(231, 'Unassigned idea', 'open'),
    task(232, 'Solo hedgehog work', 'picked_up', { assignee: 'hedgehog' }),
  ];
  return state;
}

async function openTeams(viewport = { width: 1440, height: 900 }, state = teamState()) {
  const { page, errors } = await openPage(browser, { viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });
  await mock(page, state);
  await page.route(/\/tasks\?compact=true$/, route => route.fulfill({ json: { tasks: state.tasks } }));
  await page.goto(base + '#/tasks');
  await page.waitForSelector('.h-team');
  return { page, errors, state };
}

const teamNames = (page) => page.locator('.h-team .h-team-name').allTextContents();
const toggle = (page, name) => page.locator('.h-team-toggle', { has: page.locator('.h-team-name', { hasText: new RegExp(`^${name}$`) }) });
const section = (page, name) => page.locator('.h-team', { has: toggle(page, name) });
const ids = (scope) => scope.locator('.htile .h-title .h-id').allTextContents();

test('tasks start as one closed summary card per team, with Other last', async () => {
  const { page, errors } = await openTeams();
  try {
    assert.deepEqual(await teamNames(page), ['agent-swarm', 'reviews', 'Other']);
    // Nothing but the cards: no task tiles until a team opens.
    assert.equal(await page.locator('.htile').count(), 0);
    for (const name of ['agent-swarm', 'reviews', 'Other']) {
      assert.equal(await toggle(page, name).getAttribute('aria-expanded'), 'false');
    }
    const swarm = section(page, 'agent-swarm');
    assert.equal((await swarm.locator('.h-team-queen').textContent()).replace(/\s+/g, ''), '♛stoat');
    assert.equal((await swarm.locator('.h-team-counts').innerText()).replace(/\s+/g, ' '), '1 in progress 1 open 8 done');
    // In progress: the title and who holds it. Open and done ones are only counted.
    assert.deepEqual(await swarm.locator('.h-team-working .task-open').allInnerTexts(), ['#201 Fix board sync']);
    assert.match(await swarm.locator('.h-team-working .h-working-who').innerText(), /stoat$/);
    assert.equal((await section(page, 'reviews').locator('.h-team-working').innerText()).trim(), 'nothing in progress');
    // A removed team's task, an unassigned one and a teamless agent's one.
    const other = section(page, 'Other');
    assert.equal(await other.locator('.h-team-queen').count(), 0);
    assert.equal((await other.locator('.h-team-counts').innerText()).replace(/\s+/g, ' '), '1 in progress 2 open 0 done');
    assert.match(await other.locator('.h-team-working').innerText(), /#232 Solo hedgehog work[\s\S]*hedgehog/);
    // A working title opens the task, without opening the team.
    await swarm.getByRole('button', { name: /Fix board sync/ }).click();
    await page.getByRole('dialog', { name: 'Fix board sync' }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await toggle(page, 'agent-swarm').getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('an open team lists work in progress, then open, then the newest done tasks in short tiles', async () => {
  const { page, errors } = await openTeams();
  try {
    await toggle(page, 'agent-swarm').click();
    const swarm = section(page, 'agent-swarm');
    await swarm.locator('.htile').first().waitFor();
    assert.equal(await toggle(page, 'agent-swarm').getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await ids(swarm), ['#201', '#202', '#210', '#209', '#208', '#207', '#206']);
    assert.deepEqual(await swarm.locator('.h-tier').allTextContents(), ['done · 8']);
    // Done tiles skip the description and note; open ones keep them.
    const done = swarm.locator('.htile.done');
    assert.equal(await done.count(), 5);
    assert.equal(await swarm.locator('.htile.done.compact').count(), 5);
    assert.equal(await done.locator('.h-field').count(), 0);
    assert.equal(await swarm.locator('.htile.open .h-field').count(), 1);
    // The heading names the team, so tiles do not.
    assert.doesNotMatch(await swarm.locator('.h-team-body').innerText(), /team agent-swarm/);
    // The card's working list makes way for the tiles.
    assert.equal(await swarm.locator('.h-team-working').count(), 0);
    await swarm.getByRole('button', { name: 'show 3 more done' }).click();
    assert.deepEqual((await ids(swarm)).slice(-3), ['#205', '#204', '#203']);
    assert.equal(await swarm.locator('.h-more').count(), 0);
    // The other teams stay closed, and the open one stays open after a reload.
    assert.equal(await section(page, 'reviews').locator('.htile').count(), 0);
    await page.reload();
    await section(page, 'agent-swarm').locator('.htile').first().waitFor();
    assert.equal(await toggle(page, 'reviews').getAttribute('aria-expanded'), 'false');
    // Closing it is kept too.
    await toggle(page, 'agent-swarm').click();
    await page.reload();
    await page.waitForSelector('.h-team');
    assert.equal(await page.locator('.htile').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a search opens each team with a match and hides the rest, without changing what is kept open', async () => {
  const { page, errors } = await openTeams();
  try {
    await page.locator('.h-search').fill('phone');
    await page.waitForFunction(() => document.querySelectorAll('.h-team').length === 2);
    assert.deepEqual(await teamNames(page), ['agent-swarm', 'reviews']);
    assert.deepEqual(await ids(section(page, 'agent-swarm')), ['#204']);
    assert.deepEqual(await ids(section(page, 'reviews')), ['#220']);
    assert.equal(await section(page, 'reviews').locator('.h-team-matches').innerText(), '1 match');
    // The counts are still the team's whole load, not just the matches.
    assert.match(await section(page, 'agent-swarm').locator('.h-team-counts').innerText(), /8\s+done/);
    // A matching done task shows whole, with its text highlighted.
    assert.equal(await section(page, 'agent-swarm').locator('.htile.compact').count(), 0);
    assert.deepEqual(await section(page, 'reviews').locator('mark').allTextContents(), ['phone', 'phone']);
    // Closing a team during a search lasts only for that search.
    await toggle(page, 'reviews').click();
    assert.equal(await section(page, 'reviews').locator('.htile').count(), 0);
    await page.locator('.h-search').fill('');
    await page.waitForFunction(() => document.querySelectorAll('.h-team').length === 3);
    assert.equal(await page.locator('.htile').count(), 0);
    await page.locator('.h-search').fill('phone');
    await section(page, 'reviews').locator('.htile').waitFor();
    // A status chip filters inside the teams too, and hides the teams it empties.
    await page.locator('.h-search').fill('');
    await page.getByRole('button', { name: /^picked up/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.h-team').length === 2);
    assert.deepEqual(await teamNames(page), ['agent-swarm', 'Other']);
    assert.deepEqual(await ids(section(page, 'Other')), ['#232']);
    // No match anywhere: one message, no empty teams.
    await page.locator('.h-search').fill('zebra');
    await page.locator('.history .empty').waitFor();
    assert.equal(await page.locator('.h-team').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('in a team, status lines have their own part and paging, apart from done tasks', async () => {
  const state = teamState();
  const now = state.now;
  // "quiet" has no done tasks; its member's eight status lines all match.
  state.teams.push({ id: 3, name: 'quiet', queen: 'hedgehog', members: ['hedgehog'] });
  const hedgehog = state.recipients.find(r => r.user_id === 'hedgehog');
  hedgehog.team_id = 3;
  hedgehog.summaries = Array.from({ length: 8 }, (_, i) => ({ text: `nebulous idea ${i}`, ts: now - i, source: 'agent' }));
  // "reviews" mixes a matching done task with its queen's matching line.
  state.tasks.find(t => t.id === 220).title = 'Review nebulous layout';
  state.recipients.find(r => r.user_id === 'ferret').summaries = [{ text: 'nebulous review', ts: now, source: 'agent' }];
  const { page, errors } = await openTeams({ width: 390, height: 844 }, state);
  try {
    await page.locator('.h-search').fill('nebulous');
    await page.getByRole('button', { name: /^status lines/ }).click();
    const quiet = section(page, 'quiet');
    await quiet.locator('.htile.status-line').first().waitFor();
    assert.deepEqual(await teamNames(page), ['reviews', 'quiet']);
    assert.match(await quiet.locator('.h-team-counts').innerText(), /0\s+done/);
    assert.deepEqual(await quiet.locator('.h-tier').allTextContents(), ['status lines · 8']);
    assert.equal(await quiet.locator('.htile.done').count(), 0);
    assert.equal(await quiet.locator('.htile.status-line').count(), 5);
    await quiet.getByRole('button', { name: 'show 3 more status lines' }).click();
    assert.equal(await quiet.locator('.htile.status-line').count(), 8);
    assert.equal(await quiet.locator('.h-more').count(), 0);
    // The done task keeps its own part; the line does not take its place.
    const reviews = section(page, 'reviews');
    assert.deepEqual(await reviews.locator('.h-tier').allTextContents(), ['done · 1', 'status lines · 1']);
    assert.deepEqual(await reviews.locator('.h-team-part.done .h-id').allTextContents(), ['#220']);
    assert.equal(await reviews.locator('.h-team-part.done .htile.status-line').count(), 0);
    assert.equal(await reviews.locator('.h-team-part.lines .htile.status-line').count(), 1);
    await fit(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('"group by team" turns off to the flat list, and the choice is kept', async () => {
  const { page, errors } = await openTeams();
  const chip = () => page.getByRole('button', { name: 'group by team' });
  try {
    assert.equal(await chip().getAttribute('aria-pressed'), 'true');
    await chip().click();
    await page.waitForSelector('.h-grid .htile');
    assert.equal(await page.locator('.h-team').count(), 0);
    assert.equal(await chip().getAttribute('aria-pressed'), 'false');
    // Newest first, done tasks whole, and each tile names its team again.
    assert.deepEqual((await ids(page)).slice(0, 4), ['#232', '#231', '#230', '#220']);
    assert.equal(await page.locator('.htile.compact').count(), 0);
    assert.match(await page.locator('.htile', { hasText: 'Review phone layout' }).innerText(), /team reviews/);
    await page.reload();
    await page.waitForSelector('.h-grid .htile');
    assert.equal(await page.locator('.h-team').count(), 0);
    await chip().click();
    await page.waitForSelector('.h-team');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a page scoped to one team is a plain list with no grouping toggle', async () => {
  const { page, errors } = await openTeams();
  try {
    await page.goto(base + '#/tasks?team=2');
    await page.waitForSelector('.h-grid .htile');
    assert.equal(await page.locator('.h-team').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'group by team' }).count(), 0);
    assert.deepEqual(await ids(page), ['#220']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('on a phone the cards stack in one column and an open team fits the width', async () => {
  const { page, errors } = await openTeams({ width: 390, height: 844 });
  try {
    const lefts = await page.locator('.h-team').evaluateAll(cards => cards.map(c => Math.round(c.getBoundingClientRect().left)));
    assert.equal(new Set(lefts).size, 1, `cards share one column: ${lefts}`);
    await fit(page);
    await toggle(page, 'agent-swarm').tap();
    await section(page, 'agent-swarm').locator('.htile').first().waitFor();
    await fit(page);
    const box = await toggle(page, 'agent-swarm').boundingBox();
    assert.ok(box.height >= 44, `the team toggle is a 44px target: ${box.height}`);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
