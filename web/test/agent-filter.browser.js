// The task history's agent filter. Run with `npm run test:browser`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';
import { fit } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

// 40 live agents: agent-01 has 40 tasks, agent-02 has 39, and so on. The
// first one is a queen. One agent is offline.
const agent = n => `agent-${String(n).padStart(2, '0')}`;
function crowd() {
  const state = fixture();
  const like = state.recipients[0];
  state.recipients = Array.from({ length: 40 }, (_, i) => ({ ...like, user_id: agent(i + 1), pane_alive: true, team_id: 1, summaries: [] }));
  state.recipients.push({ ...like, user_id: 'sleeper', pane_alive: false, team_id: 1, summaries: [] });
  state.teams = [{ id: 1, name: 'hive', queen: agent(1), members: state.recipients.map(r => r.user_id) }];
  state.tasks = [];
  const add = (assignee, title = 'Sweep the comb') => state.tasks.push({
    id: state.tasks.length + 1, title, assignee, status: 'picked_up', description: null, note: null, team_id: 1,
    created_at: state.now - 1000 + state.tasks.length, updated_at: state.now, depends_on: [], attachments: [],
  });
  for (let n = 1; n <= 40; n++) for (let i = n; i <= 40; i++) add(agent(n), n === 3 && i === 3 ? 'Paint the door' : undefined);
  add('sleeper');
  return { state, add };
}

async function open({ hash = '#/tasks', width = 1280, height = 800, shown = true } = {}) {
  const { state, add } = crowd();
  const phone = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height }, hasTouch: phone, isMobile: phone });
  let polls = 0;
  await mock(page, state);
  await page.route('**/api/state', r => { polls += 1; return r.fulfill({ json: state }); });
  await page.route(/\/tasks\?compact=true$/, r => r.fulfill({ json: { tasks: state.tasks } }));
  await page.goto(base + hash);
  await page.waitForSelector('.h-agentbutton');
  const button = page.locator('.h-agentbutton'), dialog = page.locator('.h-agentlist'), field = dialog.getByRole('combobox');
  if (shown) { await button.click(); await dialog.waitFor(); }
  return {
    page, errors, state, add, button, dialog, field,
    label: async () => (await button.innerText()).replace(/\s+/g, ' ').trim(),
    names: () => dialog.locator('.h-agentrow-name').allTextContents(),
    active: () => dialog.locator('.h-agentrow.active .h-agentrow-name').textContent(),
    row: name => dialog.getByRole('option', { name: new RegExp(`^${name}`) }),
    focused: () => page.evaluate(() => document.activeElement.className || document.activeElement.type),
    // Two more answers: the page has then drawn the state as it is now.
    polled: async () => { const from = polls; while (polls < from + 2) await page.waitForTimeout(50); },
    done: async () => { assert.deepEqual(errors, []); await page.close(); },
  };
}

const inside = async (page, locator) => {
  const box = await locator.boundingBox(), view = page.viewportSize();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height, JSON.stringify(box));
};

test('one button holds every live agent, busiest first', async () => {
  const p = await open({ shown: false });
  assert.equal(await p.label(), 'agent: all ▾');
  assert.equal(await p.button.getAttribute('aria-expanded'), 'false');
  await p.button.click();
  assert.equal(await p.button.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(await p.names(), ['all agents', ...Array.from({ length: 40 }, (_, i) => agent(i + 1))]);
  assert.match(await p.row(agent(1)).innerText(), /♛[\s\S]*40/);
  assert.equal(await p.dialog.locator('.crown').count(), 1);
  assert.equal(await p.dialog.locator('#h-agent-heading').textContent(), 'tasks by agent');
  await inside(p.page, p.dialog);
  // The list scrolls inside itself.
  assert.ok(await p.dialog.getByRole('listbox').evaluate(e => e.scrollHeight > e.clientHeight));
  await p.done();
});

test('picking an agent filters the page, and the button names it and clears it', async () => {
  const p = await open();
  await p.row(agent(38)).click();
  assert.equal(await p.dialog.isVisible(), false);
  assert.equal(await p.label(), 'agent: agent-38 ▾');
  assert.match(p.page.url(), /agent=agent-38/);
  assert.match(await p.page.locator('.history h2 .count').textContent(), /^· 3 of /);
  await p.button.click();
  assert.equal(await p.row(agent(38)).getAttribute('aria-selected'), 'true');
  assert.equal(await p.active(), agent(38));
  await p.row('all agents').click();
  assert.equal(await p.label(), 'agent: all ▾');
  await p.button.click();
  await p.row(agent(2)).click();
  await p.page.getByRole('button', { name: 'Clear the agent filter (agent-02)' }).click();
  assert.equal(await p.label(), 'agent: all ▾');
  assert.match(await p.focused(), /h-agentbutton/);
  assert.doesNotMatch(p.page.url(), /agent=/);
  await p.done();
});

test('the keyboard alone finds and picks an agent', async () => {
  const p = await open({ hash: '#/tasks?q=comb', shown: false });
  await p.button.focus();
  await p.page.keyboard.press('Enter');
  await p.dialog.waitFor();
  assert.equal(await p.field.evaluate(e => e === document.activeElement), true);
  assert.equal(await p.active(), 'all agents');
  await p.page.keyboard.press('ArrowUp');
  assert.equal(await p.active(), agent(40));
  await inside(p.page, p.row(agent(40)));
  await p.page.keyboard.press('ArrowDown');
  await p.page.keyboard.press('ArrowDown');
  assert.equal(await p.active(), agent(1));
  assert.equal(await p.page.evaluate(() =>
    document.getElementById(document.activeElement.getAttribute('aria-activedescendant')).innerText.startsWith('agent-01')), true);
  // Escape closes the list only: the search stays, and focus goes back.
  await p.page.keyboard.press('Escape');
  assert.equal(await p.dialog.isVisible(), false);
  assert.equal(await p.page.locator('.h-search').inputValue(), 'comb');
  assert.match(await p.focused(), /h-agentbutton/);
  await p.page.keyboard.press('Enter');
  await p.page.keyboard.type('nt-2');
  assert.equal((await p.names()).length, 10);
  await p.page.keyboard.press('ArrowDown');
  await p.page.keyboard.press('Enter');
  assert.equal(await p.label(), 'agent: agent-21 ▾');
  assert.match(await p.focused(), /h-agentbutton/);
  // Nothing matches: Enter does nothing.
  await p.page.keyboard.press('Enter');
  await p.page.keyboard.type('zebra');
  assert.equal(await p.dialog.getByRole('status').innerText(), 'No agent matches.');
  await p.page.keyboard.press('Enter');
  assert.equal(await p.dialog.isVisible(), true);
  await p.done();
});

test('during a search the list says who worked on it', async () => {
  const p = await open({ hash: '#/tasks?q=door' });
  assert.equal(await p.dialog.locator('#h-agent-heading').textContent(), 'who worked on this');
  assert.deepEqual(await p.names(), ['all agents', agent(3)]);
  await p.done();
});

test('a page update leaves the open list as it is, with new counts', async () => {
  const p = await open();
  const rows = p.dialog.getByRole('listbox');
  await p.field.fill('agent');
  await rows.evaluate(e => { e.scrollTop = 300; });
  const before = await p.names();
  // agent-30 becomes the busiest, and a new agent comes in.
  for (let i = 0; i < 60; i++) p.add(agent(30));
  p.state.recipients.push({ ...p.state.recipients[0], user_id: 'agent-new' });
  p.add('agent-new');
  await p.polled();
  assert.equal(await p.dialog.isVisible(), true);
  assert.equal(await p.field.inputValue(), 'agent');
  assert.equal(await rows.evaluate(e => e.scrollTop), 300);
  assert.deepEqual(await p.names(), [...before, 'agent-new']);
  assert.match(await p.row(agent(30)).innerText(), /71/);
  // Opened again, the list is in the new order.
  await p.page.keyboard.press('Escape');
  await p.button.click();
  assert.equal((await p.names())[1], agent(30));
  await p.done();
});

test('an agent that goes away while the list is open keeps its row and the highlight', async () => {
  const p = await open({ hash: '#/tasks?agent=agent-05' });
  const before = await p.names();
  await p.page.keyboard.press('ArrowUp');
  await p.page.keyboard.press('ArrowUp');
  assert.equal(await p.active(), agent(3));
  const spot = await p.row(agent(6)).boundingBox();
  // agent-03 goes offline with its tasks; agent-04 stays and loses its tasks.
  p.state.recipients.find(r => r.user_id === agent(3)).pane_alive = false;
  p.state.tasks = p.state.tasks.filter(t => t.assignee !== agent(4));
  p.state.task_counts = { ...p.state.task_counts, picked_up: p.state.tasks.length };
  await p.page.waitForFunction(() => [...document.querySelectorAll('.h-agentrow')].some(r => /^agent-04\s*0 tasks$/.test(r.textContent.trim())));
  assert.deepEqual(await p.names(), before);
  assert.deepEqual(await p.row(agent(6)).boundingBox(), spot);
  assert.equal(await p.active(), agent(3));
  assert.match(await p.row(agent(3)).innerText(), /38/);
  await p.page.keyboard.press('Enter');
  assert.equal(await p.label(), 'agent: agent-03 ▾');
  assert.match(await p.page.locator('.history h2 .count').textContent(), /^· 38 of /);
  await p.done();
});

test('"all agents" counts what picking it shows, with status lines on', async () => {
  const p = await open({ hash: '#/tasks?agent=agent-02', shown: false });
  p.state.recipients[1].summaries = [1, 2, 3].map(i => ({ text: `sweeping ${i}`, ts: p.state.now - i, source: 'agent' }));
  await p.page.getByRole('button', { name: /^status lines 3/ }).click();
  await p.page.locator('.htile.status-line').first().waitFor();
  await p.button.click();
  const said = parseInt((await p.row('all agents').innerText()).match(/\d+/)[0]);
  assert.equal(said, p.state.tasks.length);
  await p.row('all agents').click();
  assert.match(await p.page.locator('.history h2 .count').textContent(), new RegExp(`^· ${said} of ${said} tasks$`));
  await p.done();
});

test('the focus goes back to the button also when the click did not focus it', async () => {
  const p = await open({ shown: false });
  await p.page.evaluate(() => { document.activeElement.blur(); document.querySelector('.h-agentbutton').click(); });
  await p.dialog.waitFor();
  await p.page.keyboard.press('Escape');
  assert.match(await p.focused(), /h-agentbutton/);
  await p.done();
});

test('a click outside closes the list and does nothing else', async () => {
  const p = await open();
  await p.page.mouse.click(1200, 780);
  assert.equal(await p.dialog.isVisible(), false);
  // A drag that starts in the field and ends outside does not close it.
  await p.button.click();
  const box = await p.field.boundingBox();
  await p.page.mouse.move(box.x + 20, box.y + 10);
  await p.page.mouse.down();
  await p.page.mouse.move(1200, 780);
  await p.page.mouse.up();
  assert.equal(await p.dialog.isVisible(), true);
  await p.done();
});

test("a tile's button, the address, an offline agent and a team's page use the same filter", async () => {
  const p = await open({ hash: '#/tasks?team=1&agent=sleeper', shown: false });
  assert.equal(await p.label(), 'agent: sleeper ▾');
  await p.button.click();
  assert.equal(await p.active(), 'sleeper');
  await p.page.keyboard.press('Escape');
  await p.page.getByRole('button', { name: 'clear filters' }).click();
  assert.equal(await p.label(), 'agent: all ▾');
  assert.match(p.page.url(), /team=1/);
  await p.page.getByRole('button', { name: "Show only agent-40's tasks" }).first().click();
  assert.equal(await p.label(), 'agent: agent-40 ▾');
  await p.done();
});

for (const [width, height] of [[390, 844], [390, 420], [320, 568]]) {
  test(`the list fits a phone: ${width}x${height}`, async () => {
    const p = await open({ width, height });
    await inside(p.page, p.dialog);
    await fit(p.page);
    // The keyboard stays down until the search field is touched.
    assert.match(await p.focused(), /h-agentrows/);
    assert.ok((await p.row(agent(1)).boundingBox()).height >= 43.5);
    assert.ok((await p.field.boundingBox()).height >= 43.5);
    await p.row(agent(40)).tap();
    assert.equal(await p.label(), 'agent: agent-40 ▾');
    await fit(p.page);
    await p.done();
  });
}

test('a window that shrinks under the open list keeps it on screen', async () => {
  const p = await open({ width: 390, height: 844 });
  await p.page.setViewportSize({ width: 390, height: 400 });
  await p.page.waitForFunction(() => document.querySelector('.h-agentlist').getBoundingClientRect().bottom <= innerHeight);
  await inside(p.page, p.dialog);
  await p.done();
});
