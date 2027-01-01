// Run with `npm run test:browser` (see fixtures/browser.js).
// The task popup for one agent: Alt+T, the + task button, and right-click or
// a long press on an agent in the agents panel.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { mock } from './fixtures/mobile-state.js';
import { sidebar } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

async function setup(width, touch = false) {
  const { page, errors } = await openPage(browser, { viewport: { width, height: 900 }, hasTouch: touch, isMobile: touch });
  const state = await mock(page);
  const submitted = [];
  await page.route('**/tasks', route => {
    const body = route.request().postDataJSON();
    submitted.push(body);
    const task = { ...body, id: 100 + submitted.length, status: 'open',
      created_at: state.now, updated_at: state.now, depends_on: [] };
    state.tasks.push(task);
    return route.fulfill({ status: 201, json: { task } });
  });
  return { page, state, errors, submitted };
}

const popup = (page, user) => page.getByRole('dialog', { name: `New task for ${user}` });

// Fills and sends the popup, then checks that the new task shows, and closes it.
// `target` is where "Assign to" starts: the agent, or "t:<id>" for a team.
async function create(page, user, title, id, target = user, member = null) {
  const dialog = popup(page, user);
  const titleBox = dialog.getByRole('textbox', { name: 'Task title' });
  assert.equal(await titleBox.evaluate(el => el === document.activeElement), true);
  assert.equal(await dialog.getByRole('combobox', { name: 'Task assignee' }).inputValue(), target);
  if (member) await dialog.getByRole('combobox', { name: 'Task assignee' }).selectOption(member);
  await titleBox.fill(title);
  await dialog.getByRole('button', { name: 'create task' }).click();
  await dialog.waitFor({ state: 'detached' });
  const to = member ?? (target.startsWith('t:') ? 'team agent-swarm (queen stoat)' : user);
  const made = page.locator('dialog.task-details[open]');
  await made.getByRole('status').filter({ hasText: `Created task #${id} · assigned to ${to}.` }).waitFor();
  await made.getByRole('button', { name: 'close' }).click();
  await made.waitFor({ state: 'detached' });
  await page.waitForFunction(() => !history.state?.dialog); // its entry for Back goes a moment later
}

for (const width of [390, 1280]) {
  test(`create team tasks from the agent list at ${width}px`, async () => {
    const { page, state, errors, submitted } = await setup(width, width < 600);
    try {
      await page.goto(base + '#/');
      const panel = await sidebar(page);
      const group = panel.locator('details[data-team-id="1"]');
      const button = group.getByRole('button', { name: 'Create task for agent-swarm' });
      const dialog = popup(page, 'agent-swarm');
      const open = async () => {
        await button.click();
        await dialog.waitFor();
        assert.equal(await dialog.getByRole('textbox', { name: 'Task title' }).inputValue(), '');
      };
      await open();
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.equal(await button.evaluate(el => el === document.activeElement), true);
      assert.equal(await group.evaluate(el => el.open), true);
      await open();
      await create(page, 'agent-swarm', 'Task from the agent list', 101, 't:1');
      assert.equal(await button.evaluate(el => el === document.activeElement), true);
      await open();
      const member = state.teams[0].members[1];
      await create(page, 'agent-swarm', 'Task for a team member', 102, 't:1', member);
      assert.deepEqual(submitted, [
        { title: 'Task from the agent list', description: null, attachments: [], team_id: 1 },
        { title: 'Task for a team member', description: null, attachments: [], team_id: 1, assignee: member },
      ]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  test(`the agent page has no inline form or setting, removes the old key, and Alt+T opens the popup at ${width}px`, async () => {
    const { page, errors, submitted } = await setup(width, width < 600);
    try {
      await page.addInitScript(() => {
        localStorage.setItem('agent-swarm:task-popup', 'false');
        localStorage.setItem('agent-swarm:task-draft:ferret', JSON.stringify({ title: 'Saved draft', description: 'from old form' }));
      });
      await page.goto(base + '#/agent/ferret');
      await page.locator('.composer textarea').first().waitFor();
      assert.equal(await page.getByRole('checkbox', { name: 'task form as a popup' }).count(), 0);
      assert.equal(await page.locator('details.task-compose-fold').count(), 0);
      assert.equal(await page.evaluate(() => localStorage.getItem('agent-swarm:task-popup')), null);

      // From the reply box: the popup opens with the old draft, and closing gives the cursor back.
      const reply = page.locator('.composer textarea').first();
      await reply.fill('half-written reply');
      await reply.focus();
      await page.keyboard.press('Alt+KeyT');
      const dialog = popup(page, 'ferret');
      await dialog.waitFor();
      assert.equal(await dialog.getByRole('textbox', { name: 'Task title' }).inputValue(), 'Saved draft');
      assert.equal(await dialog.getByRole('textbox', { name: 'Task details' }).inputValue(), 'from old form');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.equal(await reply.evaluate(el => el === document.activeElement), true);
      assert.equal(await reply.inputValue(), 'half-written reply');

      await page.keyboard.press('Alt+KeyT');
      await dialog.waitFor();
      await create(page, 'ferret', 'Task from Alt+T', 101);
      assert.deepEqual(submitted, [{ title: 'Task from Alt+T', description: 'from old form', attachments: [], assignee: 'ferret' }]);

      // Still popup-only after a reload.
      await page.reload();
      await page.locator('.composer textarea').first().waitFor();
      assert.equal(await page.getByRole('checkbox', { name: 'task form as a popup' }).count(), 0);
      assert.equal(await page.locator('details.task-compose-fold').count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the + task button opens the popup, also in focused reading mode', async () => {
  const { page, errors, submitted } = await setup(1500);
  try {
    await page.goto(base + '#/agent/stoat');
    const top = page.locator('.focus-top').getByRole('button', { name: 'Create task for stoat' });
    await top.waitFor();
    assert.equal(await page.locator('details.task-compose-fold').count(), 0);
    await top.click();
    // A queen's popup starts on her team.
    await popup(page, 'stoat').waitFor();
    await create(page, 'stoat', 'Task from the top button', 101, 't:1');
    assert.equal(await top.evaluate(el => el === document.activeElement), true);

    await page.keyboard.press('Control+Shift+KeyL');
    await page.locator('.thread.focused').waitFor();
    const focusedButton = page.locator('.thread.focused').getByRole('button', { name: 'Create task for stoat' });
    await focusedButton.click();
    await popup(page, 'stoat').waitFor();
    // Esc closes the popup, not focus mode.
    await page.keyboard.press('Escape');
    await popup(page, 'stoat').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.thread.focused').count(), 1);
    await focusedButton.click();
    await create(page, 'stoat', 'Task from focus mode', 102, 't:1');
    assert.equal(await page.locator('.thread.focused').count(), 1);
    assert.deepEqual(submitted.map(t => [t.title, t.assignee, t.team_id]), [
      ['Task from the top button', undefined, 1],
      ['Task from focus mode', undefined, 1],
    ]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('right-click on an agent in the sidebar opens its menu, whose new task creates a task', async () => {
  const { page, errors, submitted } = await setup(1500);
  const newTask = () => page.locator('dialog.agent-menu[open]').getByRole('button', { name: '+ new task' }).click();
  try {
    await page.goto(base + '#/');
    const chip = page.locator('#agent-sidebar .team-mate', { hasText: 'ferret' });
    await chip.click({ button: 'right' });
    await newTask();
    await popup(page, 'ferret').waitFor();
    assert.equal(await page.evaluate(() => location.hash), '#/');
    await create(page, 'ferret', 'Task from the sidebar', 101);
    assert.deepEqual(submitted, [{ title: 'Task from the sidebar', description: null, attachments: [], assignee: 'ferret' }]);
    // A plain click still opens the agent's page.
    await chip.click();
    await page.waitForFunction(() => location.hash === '#/agent/ferret');
    assert.equal(await page.locator('dialog.task-dialog').count(), 0);
    // So does right-click in the tile view.
    await page.locator('#agent-sidebar .agents-view-switch button', { hasText: 'tiles' }).click();
    await page.locator('#agent-sidebar .bee-tile', { hasText: 'hedgehog' }).click({ button: 'right' });
    await newTask();
    await popup(page, 'hedgehog').waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// A touch held at one point for `ms`, then lifted, sent straight to Chrome.
async function hold(page, locator, ms, moveBy = 0) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  if (moveBy) {
    await page.waitForTimeout(100);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + moveBy, y }] });
  }
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

test('a long press on an agent at phone width opens its menu without opening its page', async () => {
  const { page, errors, submitted } = await setup(390, true);
  try {
    await page.goto(base + '#/');
    const chip = (await sidebar(page)).locator('.team-mate', { hasText: 'ferret' });
    await chip.scrollIntoViewIfNeeded();
    // Moved: no popup, and no tap.
    await hold(page, chip, 700, 30);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('dialog.task-dialog, dialog.agent-menu').count(), 0);
    assert.equal(await page.evaluate(() => location.hash), '#/');
    // Lifted early: an ordinary tap, which opens the agent's page.
    await hold(page, chip, 200);
    await page.waitForFunction(() => location.hash === '#/agent/ferret');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('dialog.task-dialog').count(), 0);
    await page.goto(base + '#/');
    await sidebar(page);
    await chip.scrollIntoViewIfNeeded();

    await hold(page, chip, 700);
    await page.locator('dialog.agent-menu[open]').getByRole('button', { name: '+ new task' }).tap();
    await popup(page, 'ferret').waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => location.hash), '#/');
    assert.equal(await page.evaluate(() => getSelection().toString()), '');
    await create(page, 'ferret', 'Task from a long press', 101);
    assert.deepEqual(submitted, [{ title: 'Task from a long press', description: null, attachments: [], assignee: 'ferret' }]);
    // A tap still opens the page.
    await chip.tap();
    await page.waitForFunction(() => location.hash === '#/agent/ferret');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// The hub files a member's task on the member's team itself
// (tests/test_teams.py), so only a queen's popup starts on the team.
test("Alt+T and right-click start a queen's popup on her team and a member's on the member", async () => {
  const { page, errors, submitted } = await setup(1500);
  const member = 'numbat-claude-opus-willowmbp';
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.focus-top').getByRole('button', { name: 'Create task for stoat' }).waitFor();
    await page.keyboard.press('Alt+KeyT');
    await create(page, 'stoat', 'Queen task from Alt+T', 101, 't:1');

    const chip = name => page.locator('#agent-sidebar .team-mate', { hasText: name }).first();
    // Right-click opens the agent menu; its new task opens the popup.
    const newTask = () => page.locator('dialog.agent-menu[open]').getByRole('button', { name: '+ new task' }).click();
    await chip('stoat').click({ button: 'right' });
    await newTask();
    await create(page, 'stoat', 'Queen task from the sidebar', 102, 't:1');
    await chip(member).click({ button: 'right' });
    await newTask();
    await create(page, member, 'Member task from the sidebar', 103);
    assert.deepEqual(submitted.map(t => [t.title, t.assignee, t.team_id]), [
      ['Queen task from Alt+T', undefined, 1],
      ['Queen task from the sidebar', undefined, 1],
      ['Member task from the sidebar', member, undefined],
    ]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
