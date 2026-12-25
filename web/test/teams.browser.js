// Teams: the sidebar, queens, renaming, dragging agents and teams.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names } from './fixtures/mobile-state.js';
import { openMocked, answer, fit } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const setup = (width, height, touch = true) => openMocked(browser, width, height, touch);

test('team strip and Alt+] / Alt+[ switch teammates, keeping the draft and the cursor', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push(
    { id: 3, sender: 'numbat-claude-opus-karansmbp', recipient: 'stoat', content: 'peer note', ts: state.now, status: 'delivered', attachments: [] });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.team-strip');
    assert.equal(await page.locator('.team-strip .team-mate').count(), 3);
    assert.equal(await page.locator('.team-strip .team-mate.here').innerText().then(t => t.trim().split(/\s/)[0]), 'stoat');
    const box = page.locator('.thread .composer textarea').first();
    await box.fill('draft for stoat');
    await box.focus();
    await page.keyboard.press('Alt+BracketRight');
    await page.waitForFunction(() => location.hash === '#/agent/hoopoe-codex-gpt5-karanslinux');
    // A changed URL can still have the previous agent's focused composer.
    // Wait for the destination page before sending the next shortcut.
    await page.waitForFunction(() => document.querySelector('.fhead .nm')?.textContent.startsWith('hoopoe-codex-gpt5-karanslinux'));
    await page.waitForFunction(() => !!document.activeElement?.closest('.thread .composer'));
    await page.keyboard.press('Alt+BracketLeft');
    await page.waitForFunction(() => location.hash === '#/agent/stoat');
    await page.waitForFunction(() => document.querySelector('.thread .composer textarea')?.value === 'draft for stoat');
    // A conversation between two agents links to the other agent's page.
    await page.getByRole('button', {name:'Show agent chats', exact:true}).click();
    await page.locator('.thread-goto').click();
    await page.waitForFunction(() => location.hash === '#/agent/numbat-claude-opus-karansmbp');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('two quick Alt+] presses step two teammates', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.team-strip');
    // Back to back, with no settle in between: the second press used to land
    // while the agent page was remounting and its key listener was detached,
    // so it was dropped (#542). Do not add a wait here; it would hide that.
    await page.keyboard.press('Alt+BracketRight');
    await page.keyboard.press('Alt+BracketRight');
    await page.waitForFunction(() => location.hash === '#/agent/numbat-claude-opus-karansmbp');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => location.hash), '#/agent/numbat-claude-opus-karansmbp');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [390, 1500]) {
  test(`dragging sidebar teams persists their order at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    state.teams[0].name = 'payments';
    state.recipients.find(r => r.user_id === 'numbat-claude-opus-karansmbp').team_id = 2;
    state.teams.push({ id: 2, name: 'research', queen: 'numbat-claude-opus-karansmbp', members: ['numbat-claude-opus-karansmbp'] });
    const reorders = [];
    await page.route('**/teams/reorder', route => {
      const body = route.request().postDataJSON();
      reorders.push(body);
      state.teams = body.order.map(id => state.teams.find(t => t.id === id));
      return route.fulfill({ json: { ok: true, teams: state.teams } });
    });
    try {
      await page.goto(base + '#/');
      const scope = width < 500 ? '.hive-panel' : '#agent-sidebar';
      await page.waitForSelector(`${scope} .team-bees-group`);
      const names = async () => (await page.locator(`${scope} .team-bees-group[data-team-id] .team-bees-name`).allInnerTexts()).map(x => x.toLowerCase());
      assert.deepEqual(await names(), ['payments', 'research']);
      const target = page.locator(`${scope} [data-team-id="2"]`);
      const source = page.locator(`${scope} [data-team-id="1"]`);
      const handle = source.locator('.team-bees-drag');
      // Hovering waits for the grip to stop moving; measure only after that.
      await handle.hover();
      const targetBox = await target.boundingBox();
      const handleBox = await handle.boundingBox();
      const reordered = page.waitForResponse(response => response.url().includes('/teams/reorder') && response.request().method() === 'POST');
      await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(handleBox.x + handleBox.width / 2, targetBox.y + targetBox.height + 3, { steps: 5 });
      await page.mouse.up();
      await reordered;
      assert.deepEqual(reorders, [{ order: [2, 1] }]);
      await page.waitForFunction(() => [...document.querySelectorAll('.team-bees-group .team-bees-name')]
        .map(e => e.innerText.toLowerCase()).slice(0, 2).join('|') === 'research|payments');
      assert.deepEqual(await names(), ['research', 'payments']);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('dragging a team down one place lands it just below its neighbour', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.teams[0].name = 'payments';
  for (const [id, name] of [[2, 'research'], [3, 'ops']]) state.teams.push({ id, name, queen: null, members: [] });
  const reorders = [];
  await page.route('**/teams/reorder', route => {
    const body = route.request().postDataJSON();
    reorders.push(body);
    state.teams = body.order.map(id => state.teams.find(t => t.id === id));
    return route.fulfill({ json: { ok: true, teams: state.teams } });
  });
  try {
    await page.goto(base + '#/');
    const scope = '#agent-sidebar';
    await page.waitForSelector(`${scope} .team-bees-group[data-team-id="3"]`);
    const grip = page.locator(`${scope} [data-team-id="1"] .team-bees-drag`);
    await grip.hover();  // waits for the grip to stop moving
    const handle = await grip.boundingBox();
    const middle = await page.locator(`${scope} [data-team-id="2"]`).boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    // Just past the middle of "research", above "ops".
    await page.mouse.move(handle.x + handle.width / 2, middle.y + middle.height * .75, { steps: 5 });
    await page.locator(`${scope} [data-team-id="3"].reorder-before`).waitFor();
    const reordered = page.waitForResponse(r => r.url().includes('/teams/reorder'));
    await page.mouse.up();
    await reordered;
    assert.deepEqual(reorders, [{ order: [2, 1, 3] }]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('desktop: long team and queen names stay within the title row above the controls', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.teams[0].name = 'A VERY LONG TEAM NAME THAT SHOULD ELLIPSIZE IN THE SIDEBAR';
  state.teams[0].queen = 'a-very-long-queen-name-that-should-also-ellipsize';
  try {
    await page.goto(base + '#/');
    const team = page.locator('#agent-sidebar .team-bees-group[data-team-id="1"]');
    await team.waitFor();
    const summary = team.locator('> summary');
    const box = await summary.boundingBox();
    const title = await summary.locator('.team-bees-title').boundingBox();
    const actions = await summary.locator('.team-bees-actions').boundingBox();
    assert.ok(title.y + title.height <= actions.y, 'team title and controls overlap');
    assert.ok(box.height <= 76, `team header is ${box.height}px high`);
    const children = await summary.evaluate(el => [...el.children].map(child => child.getBoundingClientRect().toJSON()));
    assert.ok(children.every(rect => rect.right <= box.x + box.width + 1), 'a header control overflows the row');
    const handle = team.locator('.team-bees-drag');
    assert.ok((await handle.boundingBox()).width <= 24, 'desktop reorder handle is too wide');
    assert.ok((await handle.boundingBox()).height >= 43.5, 'desktop reorder handle is clickable');
    const aligned = await summary.locator('.team-bees-actions').evaluate(row => {
      const controls = Array.from(row.children, el => el.getBoundingClientRect());
      return controls.length === 3 && controls[0].left === row.getBoundingClientRect().left
        && controls.every(r => r.y === controls[0].y && r.height === controls[0].height);
    });
    assert.ok(aligned, 'all three actions share a left-aligned row and equal height');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
// The crown is the one marker for a team queen. It belongs wherever an agent
// is listed or picked, and it reads from team data rather than from sort
// order, so a promotion or a cleared queen shows up on the next poll.
for (const width of [390, 1500]) {
  test(`a team queen wears a crown in every list and picker: ${width}`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    const roster = width < 500 ? '.hive-panel' : '#agent-sidebar';
    const numbat = 'numbat-claude-opus-karansmbp';
    // A second team with no queen: the roster says so instead of staying silent.
    state.teams.push({ id: 2, name: 'leaderless', queen: null, members: ['jerboa'] });
    state.recipients.find(r => r.user_id === 'jerboa').team_id = 2;
    const crownCount = (scope) => page.locator(`${scope} .crown:not(.supervisor)`).count();
    const label = (name) => 'stoat · ♛ queen';
    try {
      await page.goto(base + '#/');
      await page.waitForSelector(`${roster} .team-bees`);
      // The roster chip and the team's own header both name the queen.
      assert.equal(await crownCount(`${roster} .team-mate[href="#/agent/stoat"]`), 1);
      assert.equal(await crownCount(`${roster} .team-mate[href="#/agent/${numbat}"]`), 0);
      assert.equal(await page.locator(`${roster} .team-bees-queen`).first().innerText(), '♛ stoat');
      assert.equal(await page.locator(`${roster} .team-bees-queen.none`).innerText(), 'no queen');

      // The tile grid.
      await page.locator(`${roster} .agents-view-switch button`, { hasText: 'tiles' }).click();
      await page.waitForSelector('.bee-tile');
      assert.equal(await crownCount('.bee-tile[href="#/agent/stoat"]'), 1);
      assert.equal(await crownCount(`.bee-tile[href="#/agent/${numbat}"]`), 0);
      await page.locator(`${roster} .agents-view-switch button`, { hasText: 'teams' }).click();

      // The agent switcher, in both its modes.
      await page.locator('.quick-switch-launchers > button').last().click();
      const dialog = page.getByRole('dialog', { name: 'Switch agent' });
      await dialog.waitFor();
      assert.equal(await crownCount('#switch-agent-stoat'), 1);
      assert.match(await dialog.locator('#switch-agent-stoat .crown-word').innerText(), /^queen$/i);
      assert.equal(await crownCount(`#switch-agent-${numbat}`), 0);
      await dialog.getByRole('button', { name: 'close' }).click();
      await page.locator('.quick-switch-launchers > button').first().click();
      const teamsDialog = page.getByRole('dialog', { name: 'Switch team' });
      await teamsDialog.waitFor();
      // A team row names the queen once, in the detail line, not also beside
      // the team name.
      assert.equal(await crownCount('#switch-team-1'), 0);
      assert.match(await teamsDialog.locator('#switch-team-1 small').first().innerText(), /opens stoat · ♛ queen/);
      assert.equal(await teamsDialog.locator('#switch-team-1 .crown-word').count(), 0);
      await teamsDialog.getByRole('button', { name: 'close' }).click();

      // Chat rows: a crown, plus the word "queen" where the row is not already
      // inside the "you and queens" list.
      await page.goto(base + '#/chats');
      await page.waitForSelector('.chat-row');
      assert.equal(await crownCount('.chat-row[href="#/agent/stoat"]'), 1);
      assert.match(await page.locator('.chat-row[href="#/agent/stoat"] .crown-word').innerText(), /^queen$/i);
      await page.getByRole('button', { name: 'you and queens', exact: true }).click();
      await page.waitForSelector('.chat-row');
      assert.equal(await crownCount('.chat-row[href="#/agent/stoat"]'), 1);
      assert.equal(await page.locator('.chat-row .crown-word').count(), 0);

      // The task board: the assignee line and the assignee menus.
      await page.goto(base + '#/');
      const card = page.locator('.col.picked_up .tcard').first();
      await card.waitFor();
      assert.equal(await crownCount('.col.picked_up .tcard .meta'), 1);
      assert.ok((await card.getByRole('combobox', { name: 'Assign task #73' }).locator('option').allTextContents()).includes(label()));
      assert.ok((await page.locator('.task-composer select[aria-label="Task assignee"] option').allTextContents()).some(t => t.startsWith(label())));

      // The hive task detail: the summary line and the agent picker.
      await page.locator('.hive-task-picker select').selectOption('73');
      const detail = page.locator('.hive-task-detail');
      await detail.waitFor();
      assert.match(await detail.locator('p').first().innerText(), /stoat · ♛ queen/);
      assert.ok((await detail.getByRole('combobox', { name: 'Assign task #73' }).locator('option').allTextContents()).includes(label()));

      // The agent's own page: the header, the teammate strip and its task rows.
      await page.goto(base + '#/agent/stoat');
      await page.waitForSelector('.fhead .nm .crown');
      assert.match(await page.locator('.fhead .nm .crown-word').innerText(), /^queen of agent-swarm$/i);
      assert.equal(await crownCount('.team-strip .team-mate[href="#/agent/stoat"]'), 1);
      assert.equal(await crownCount(`.team-strip .team-mate[href="#/agent/${numbat}"]`), 0);
      assert.ok((await page.locator('.trow select').first().locator('option').allTextContents()).includes(label()));

      // Task history: the tiles and the agent filter's list.
      await page.evaluate(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
      await page.goto(base + '#/tasks');
      await page.waitForSelector('.htile');
      assert.equal(await crownCount('.htile'), 1);
      await page.locator('.h-agentbutton').click();
      await page.waitForSelector('.h-agentrow');
      assert.equal(await crownCount('.h-agentrow'), 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
for (const width of [390, 1500]) {
  test(`the crown follows team data: promotion, clearing and an offline queen: ${width}`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    const numbat = 'numbat-claude-opus-karansmbp';
    const crownCount = (scope) => page.locator(`${scope} .crown:not(.supervisor)`).count();
    try {
      await page.goto(base + '#/agent/stoat');
      await page.waitForSelector('.fhead .nm .crown');
      // A name that merely starts with the queen's name is not a queen.
      assert.equal(await crownCount(`.team-strip .team-mate[href="#/agent/${numbat}"]`), 0);

      // Promoted: the crown moves on the ordinary poll, without a reload.
      state.teams[0].queen = numbat;
      await page.waitForFunction(name => !!document.querySelector(`.team-strip .team-mate[href="#/agent/${name}"] .crown:not(.supervisor)`), numbat);
      assert.equal(await crownCount('.fhead .nm'), 0);

      // Cleared: every crown goes with it.
      state.teams[0].queen = null;
      await page.waitForFunction(() => !document.querySelector('.crown:not(.supervisor)'));
      assert.equal(await crownCount('body'), 0);

      // An offline queen keeps the crown: her team header still names her, and
      // she moves to the offline line rather than losing the role.
      state.teams[0].queen = 'stoat';
      state.recipients.find(r => r.user_id === 'stoat').pane_alive = false;
      await page.goto(base + '#/');
      await page.getByRole('button', {name: 'Choose queen for agent-swarm, currently stoat'}).waitFor();
      assert.equal(await page.locator('.team-bees-offline', { hasText: 'stoat' }).count(), 1);
      await page.goto(base + '#/agent/stoat');
      await page.waitForSelector('.fhead .nm .crown');
      assert.match(await page.locator('.fhead .nm .crown-word').innerText(), /^queen of agent-swarm$/i);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('phone agents panel: team view groups and collapses, and the view choice sticks', async () => {
  const { page, errors } = await setup(390, 844);
  try {
    await page.goto(base + '#/');
    await page.waitForSelector('.agents-panel');
    // Default view: live agents in team boxes, then a "no team" box.
    const groups = await page.locator('.team-bees-group .team-bees-name').allInnerTexts();
    assert.equal(groups[0].toLowerCase(), 'agent-swarm');
    assert.equal(groups[groups.length - 1].toLowerCase(), 'no team');
    assert.equal(await page.locator('.team-bees-group').first().locator('.team-mate').count(), 3);
    await page.locator('.team-bees-group .team-bees-name').first().click();
    assert.equal(await page.locator('.team-bees-group').first().locator('.team-mate').first().isVisible(), false);
    await page.locator('.agents-view-switch button', { hasText: 'tiles' }).click();
    assert.ok(await page.locator('.bee-grid').isVisible());
    await page.reload();
    await page.waitForSelector('.agents-panel .bee-grid');
    await page.locator('.agents-view-switch button', { hasText: 'teams' }).click();
    // Still collapsed after the reload.
    assert.equal(await page.locator('.team-bees-group').first().evaluate(d => d.open), false);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('desktop sidebar opens on the team view, which holds new team and spawn', async () => {
  const { page, errors } = await setup(1500, 900, false);
  // A browser that last chose the removed roster view lands on teams.
  await page.addInitScript(() => localStorage.setItem('agent-swarm:sidebar-agents-view', 'roster'));
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('#agent-sidebar .team-bees');
    assert.equal(await page.locator('#agent-sidebar .team-mate.here').innerText().then(t => t.trim().split(/\s/)[0]), 'stoat');
    assert.deepEqual(await page.locator('#agent-sidebar .agents-view-switch button').allTextContents(), ['teams', 'tiles']);
    assert.equal(await page.locator('#agent-sidebar .roster-heading').count(), 1);
    assert.ok(await page.locator('#agent-sidebar .team-bees form.newteam').isVisible());
    assert.ok(await page.locator('#agent-sidebar .team-bees form.spawn').isVisible());
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('edit team dialog focuses the name, changes queen and confirms removal', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const patches = [], deletes = [];
  await page.route('**/teams/1', async route => {
    if (route.request().method() === 'DELETE') {
      deletes.push(1);
      state.teams = state.teams.filter(t => t.id !== 1);
      return route.fulfill({ json: { ok: true } });
    }
    const body = route.request().postDataJSON();
    patches.push(body);
    state.teams[0].queen = body.queen;
    await route.fulfill({ json: { ok: true, team: state.teams[0] } });
  });
  try {
    await page.goto(base + '#/');
    const team = page.locator('#agent-sidebar .team-bees-group', { has: page.locator('.team-bees-name', { hasText: /^agent-swarm$/ }) });
    await team.getByRole('button', { name: 'Manage team agent-swarm' }).click();
    const dialog = page.getByRole('dialog', {name: 'Edit team agent-swarm'});
    assert.equal(await dialog.getByLabel('Team name').evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'detached'});
    await team.getByRole('button', {name: 'Manage team agent-swarm'}).click();
    const pick = dialog.getByRole('combobox', { name: 'Queen of agent-swarm' });
    assert.equal(await pick.inputValue(), 'stoat');
    const other = (await pick.locator('option').allTextContents()).find(o => o !== 'no queen' && o !== 'stoat');
    await pick.selectOption(other);
    await dialog.getByRole('textbox', { name: 'Objective for the queen' }).fill('ship it');
    await dialog.getByRole('button', { name: 'save' }).click();
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual(patches, [{ queen: other, objective: 'ship it' }]);
    await team.locator(`.team-mate[href="#/agent/${other}"] .crown`).waitFor();
    // Opening the edit dialog leaves the team expanded.
    assert.equal(await team.evaluate(d => d.open), true);
    await team.getByRole('button', {name: 'Manage team agent-swarm'}).click();
    const remove = dialog.getByRole('button', {name: 'Remove team agent-swarm'});
    await remove.click();
    const confirm = page.locator('dialog.page-dialog[open]').filter({has: page.locator('.page-dialog-message')});
    const question = await confirm.locator('.page-dialog-message').textContent();
    await confirm.getByRole('button', {name:'cancel'}).click();
    assert.deepEqual(deletes, []);
    await remove.click();
    await confirm.getByRole('button', {name:'remove team'}).click();
    await team.waitFor({ state: 'detached' });
    assert.deepEqual(deletes, [1]);
    assert.match(question, /Remove team agent-swarm\? Its agents keep running\./);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [390, 1500]) {
  test(`team rename at ${width}px refreshes sidebar, canvas, switcher and task picker`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    const patches = [];
    await page.addInitScript(() => {
      window.teamLabels = [];
      const draw = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
        if (String(text).includes('renamed crew') && !window.teamLabels.includes(text)) window.teamLabels.push(text);
        return draw.call(this, text, ...args);
      };
    });
    await page.route('**/teams/1', async route => {
      const body = route.request().postDataJSON();
      patches.push(body);
      Object.assign(state.teams[0], body);
      await route.fulfill({ json: { ok: true, team: state.teams[0] } });
    });
    try {
      await page.goto(base + '#/');
      const team = page.locator(width < 500 ? '.hive-panel .team-bees-group' : '#agent-sidebar .team-bees-group').first();
      await team.getByRole('button', { name: 'Manage team agent-swarm' }).click();
      const dialog = page.getByRole('dialog', {name:'Edit team agent-swarm'});
      await dialog.getByRole('textbox', { name: 'Team name', exact: true }).fill('  renamed crew  ');
      await dialog.getByRole('button', { name: 'save', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
      await team.getByRole('button', { name: 'Manage team renamed crew', exact: true }).waitFor();
      assert.deepEqual(patches, [{ name: 'renamed crew' }]);
      assert.equal(state.teams[0].queen, 'stoat');
      if (width >= 500) await page.waitForFunction(() => window.teamLabels.some(t => t.startsWith('renamed crew')));
      await page.locator('.quick-switch-launchers').getByRole('button', { name: 'teams' }).click();
      const switcher = page.getByRole('dialog', { name: 'Switch team' });
      assert.match(await switcher.getByRole('option').first().textContent(), /renamed crew/);
      await page.keyboard.press('Escape');
      await page.locator('.hive-task-picker select').selectOption('73');
      assert.equal(await page.locator('.hive-task-detail').getByRole('combobox', { name: 'Assign task #73' }).locator('option[value="t:1"]').textContent(), '⬢ renamed crew · team');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('the queen shortcut opens the picker on a folded team and saves its first queen', async () => {
  const {page, state} = await setup(1280, 900, false);
  state.teams[0].queen = null;
  await page.addInitScript(() => localStorage.setItem('agent-swarm:collapsed-teams', '["t:1"]'));
  await page.route('**/teams/1', async route => {
    Object.assign(state.teams[0], route.request().postDataJSON());
    await route.fulfill({json: {ok: true, team: state.teams[0]}});
  });
  try {
    await page.goto(base + '#/');
    const team = page.locator('#agent-sidebar [data-team-id="1"]');
    const queen = team.getByRole('button', {name: /Choose queen for agent-swarm/});
    assert.equal((await queen.innerText()).trim(), 'no queen');
    await queen.click();
    const dialog = page.getByRole('dialog', {name: 'Edit team agent-swarm'});
    const picker = dialog.getByRole('combobox');
    assert.equal(await picker.evaluate(el => el === document.activeElement), true);
    assert.equal(await picker.locator('option').first().textContent(), 'no queen');
    await picker.selectOption('stoat');
    await dialog.getByRole('button', {name:'save', exact:true}).click();
    await team.getByRole('button', {name: /currently stoat/}).waitFor();
    assert.equal((await queen.innerText()).trim(), '♛ stoat');
    assert.equal(await team.evaluate(el => el.open), false);
  } finally { await page.close(); }
});
test('team rename refuses an empty name without sending', async () => {
  const { page, errors } = await setup(1500, 900, false);
  const patches = [];
  await page.route('**/teams/1', async route => {
    patches.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  try {
    await page.goto(base + '#/');
    await page.getByRole('button', { name: 'Manage team agent-swarm' }).click();
    const form = page.locator('#agent-sidebar .team-manage');
    await form.getByRole('textbox', { name: 'Team name', exact: true }).fill('   ');
    await form.getByRole('button', { name: 'save', exact: true }).click();
    assert.equal(await form.getByRole('alert').textContent(), 'Team name cannot be empty.');
    assert.deepEqual(patches, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('team rename keeps the draft and shows the duplicate-name error inline', async () => {
  const { page, errors } = await setup(1500, 900, false);
  await page.route('**/teams/1', route => route.fulfill({ status: 409, json: { detail: { error: 'A team named "spare" already exists.' } } }));
  try {
    await page.goto(base + '#/');
    await page.getByRole('button', { name: 'Manage team agent-swarm' }).click();
    const form = page.locator('#agent-sidebar .team-manage');
    const name = form.getByRole('textbox', { name: 'Team name', exact: true });
    await name.fill('spare');
    await form.getByRole('button', { name: 'save', exact: true }).click();
    await form.getByRole('alert').waitFor();
    assert.equal(await form.getByRole('alert').textContent(), 'A team named "spare" already exists.');
    assert.equal(await name.inputValue(), 'spare');
    assert.equal(await form.getByRole('button', { name: 'save', exact: true }).isEnabled(), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('team view: dragging a chip onto the stop zone stops that agent', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const stops = [];
  await page.route('**/agents/*/stop', async route => {
    const user = decodeURIComponent(route.request().url().split('/agents/')[1].split('/')[0]);
    stops.push(user);
    state.recipients.find(r => r.user_id === user).pane_alive = false;
    await route.fulfill({ json: { ok: true, already_stopped: false } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('#agent-sidebar .team-bees');
    // The stop zone only exists during a drag.
    assert.equal(await page.locator('.team-bees-stop').count(), 0);
    const box = await page.locator('#agent-sidebar .team-mate[href="#/agent/stoat"]').boundingBox();
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 20, { steps: 5 });
    const zone = page.locator('#agent-sidebar .team-bees-stop');
    await zone.waitFor();
    assert.equal((await zone.textContent()).trim(), 'drop here to stop stoat');
    await zone.scrollIntoViewIfNeeded();
    const target = await zone.boundingBox();
    await page.mouse.move(target.x + 40, target.y + 10, { steps: 5 });
    await page.mouse.up();
    const question = await answer(page);
    await page.waitForFunction(() => location.hash !== '#/agent/stoat');
    assert.deepEqual(stops, ['stoat']);
    assert.match(question, /^Stop stoat on /);
    assert.equal(await page.locator('.team-bees-stop').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('harness filter: legend keys and sidebar icons filter agents by harness', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/');
    await page.waitForSelector('#agent-sidebar .team-bees');
    const live = h => state.recipients.filter(r => r.pane_alive && r.flavor === h).map(r => r.user_id).sort();
    const shown = () => page.locator('#agent-sidebar .team-mate-name').allInnerTexts().then(n => n.sort());
    assert.equal((await shown()).length, live('claude').length + live('codex').length);
    // The legend key filters the sidebar (team view) and dims other bees.
    await page.locator('.harness-legend button.harness-key', { hasText: 'Claude' }).click();
    assert.deepEqual(await shown(), live('claude'));
    assert.equal(await page.locator('#agent-sidebar .roster-heading .harness-filter button[aria-pressed=true]').getAttribute('aria-label'), 'Only Claude agents');
    // Sidebar icons switch the filter; the active one clears it.
    const codex = page.locator('#agent-sidebar .roster-heading .harness-filter button', { hasText: '◇' });
    await codex.click();
    assert.deepEqual(await shown(), live('codex'));
    assert.equal(await page.locator('.harness-legend button[aria-pressed=true]').textContent().then(t => t.replace(/\s/g, '')), '◇Codex');
    // The filter stays on an agent page, where the legend is gone.
    await page.goto(base + '#/agent/stoat');
    assert.deepEqual(await shown(), live('codex'));
    await codex.click();
    assert.equal(await page.locator('#agent-sidebar .roster-heading .harness-filter button[aria-pressed=true]').count(), 0);
    // Icon-only: the filter shares the heading row, so it adds no height.
    const rows = await page.locator('#agent-sidebar .roster-heading').evaluate(e => e.getBoundingClientRect().height);
    assert.ok(rows < 40, `heading row is ${rows}px tall`);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('team view: drag an agent chip to another team or to no team', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  // A second, empty team: it shows as one folded line, and opens as a target
  // while a chip is being dragged.
  state.teams.push({ id: 2, name: 'spare', queen: null, members: [] });
  const moves = [];
  await page.route('**/agents/*/team', async route => {
    const user = decodeURIComponent(route.request().url().split('/agents/')[1].split('/')[0]);
    const { team_id } = route.request().postDataJSON();
    moves.push([user, team_id]);
    state.recipients.find(r => r.user_id === user).team_id = team_id;
    await route.fulfill({ json: { ok: true } });
  });
  try {
    await page.goto(base + '#/');
    await page.waitForSelector('#agent-sidebar .team-bees');
    const group = name => page.locator('#agent-sidebar .team-bees-group', { has: page.locator('.team-bees-name', { hasText: new RegExp(`^${name}$`) }) });
    const chip = user => page.locator(`#agent-sidebar .team-mate[href="#/agent/${user}"]`);
    assert.equal(await group('spare').evaluate(d => d.classList.contains('empty')), true);

    await chip('stoat').dragTo(group('no team').locator('summary').first());
    await page.waitForFunction(() => document.querySelector('#agent-sidebar .team-bees-group.loose a[href="#/agent/stoat"]'));
    await chip('ferret').dragTo(group('agent-swarm').locator('summary').first());
    await page.waitForFunction(() => [...document.querySelectorAll('#agent-sidebar .team-bees-group:not(.loose) a')].some(a => a.getAttribute('href') === '#/agent/ferret'));
    // Dropping a chip on its own group changes nothing.
    await chip('ferret').dragTo(group('agent-swarm').locator('summary').first());
    // An empty team is a target while dragging.
    await page.mouse.move(0, 0);
    const box = await chip('smew').boundingBox();
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 20, { steps: 5 });
    await group('spare').waitFor();
    const spare = await group('spare').boundingBox();
    await page.mouse.move(spare.x + 40, spare.y + 20, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#agent-sidebar a[href="#/agent/smew"]')?.closest('details')?.querySelector('.team-bees-name')?.textContent === 'spare');
    assert.deepEqual(moves, [['stoat', null], ['ferret', 1], ['smew', 2]]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('agent menu: right-click or a long press moves an agent to a team, opens a task, or opens its page', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.teams.push({ id: 2, name: 'spare', queen: null, members: [] });
  const moves = [];
  await page.route('**/agents/*/team', async route => {
    const user = decodeURIComponent(route.request().url().split('/agents/')[1].split('/')[0]);
    const { team_id } = route.request().postDataJSON();
    moves.push([user, team_id]);
    state.recipients.find(r => r.user_id === user).team_id = team_id;
    await route.fulfill({ json: { ok: true } });
  });
  try {
    await page.goto(base + '#/');
    const chip = user => page.locator(`#agent-sidebar .team-mate[href="#/agent/${user}"]`);
    const group = name => page.locator('#agent-sidebar .team-bees-group', { has: page.locator('.team-bees-name', { hasText: new RegExp(`^${name}$`) }) });
    const menu = page.locator('dialog.agent-menu[open]');
    await chip('ferret').click({ button: 'right' });
    await menu.waitFor();
    assert.equal(await menu.getAttribute('aria-label'), 'Actions for ferret');
    // Every team is offered; the one the agent is in now is marked and cannot be picked.
    const teams = menu.getByRole('menuitemradio');
    assert.deepEqual(await teams.allTextContents(), ['agent-swarm', 'spare', 'no team']);
    assert.equal(await menu.getByRole('menuitemradio', { name: 'no team' }).isDisabled(), true);
    assert.equal(await menu.getByRole('menuitemradio', { name: 'no team' }).getAttribute('aria-checked'), 'true');
    await menu.getByRole('menuitemradio', { name: 'spare' }).click();
    await menu.waitFor({ state: 'detached' });
    await group('spare').locator('.team-mate[href="#/agent/ferret"]').waitFor();
    assert.deepEqual(moves, [['ferret', 2]]);
    // Back to no team.
    await chip('ferret').click({ button: 'right' });
    assert.equal(await menu.getByRole('menuitemradio', { name: 'spare' }).getAttribute('aria-checked'), 'true');
    await menu.getByRole('menuitemradio', { name: 'no team' }).click();
    await menu.waitFor({ state: 'detached' });
    assert.deepEqual(moves, [['ferret', 2], ['ferret', null]]);
    // A click outside closes it with no change.
    await chip('tapir').click({ button: 'right' });
    await menu.waitFor();
    await page.mouse.click(20, 20);
    await menu.waitFor({ state: 'detached' });
    assert.equal(moves.length, 2);
    // New task opens the task popup for that agent.
    await chip('tapir').click({ button: 'right' });
    await menu.getByRole('button', { name: '+ new task' }).click();
    await page.locator('dialog.task-dialog[open]').waitFor();
    assert.equal(await menu.count(), 0);
    assert.match(await page.locator('dialog.task-dialog[open] h2').innerText(), /tapir/i);
    await page.keyboard.press('Escape');
    // Open page goes to the agent.
    await chip('tapir').click({ button: 'right' });
    await menu.getByRole('link', { name: 'open page' }).click();
    await page.waitForFunction(() => location.hash === '#/agent/tapir');
    assert.equal(await menu.count(), 0);
    // The tile view opens the same menu.
    await page.locator('#agent-sidebar .agents-view-switch button', { hasText: 'tiles' }).click();
    await page.locator('#agent-sidebar .bee-tile', { hasText: 'hedgehog' }).click({ button: 'right' });
    assert.equal(await menu.getAttribute('aria-label'), 'Actions for hedgehog');
    await menu.getByRole('button', { name: 'close' }).click();
    await menu.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('phone: a long press on an agent opens the menu, which moves it to a team', async () => {
  const { page, state, errors } = await setup(390, 844);
  state.teams.push({ id: 2, name: 'spare', queen: null, members: [] });
  const moves = [];
  await page.route('**/agents/*/team', async route => {
    const user = decodeURIComponent(route.request().url().split('/agents/')[1].split('/')[0]);
    const { team_id } = route.request().postDataJSON();
    moves.push([user, team_id]);
    state.recipients.find(r => r.user_id === user).team_id = team_id;
    await route.fulfill({ json: { ok: true } });
  });
  try {
    await page.goto(base + '#/');
    await page.locator('.agents-view-switch button', { hasText: 'teams' }).tap();
    const panel = page.locator('.hive-panel');
    const chip = panel.locator('.team-mate[href="#/agent/ferret"]');
    await chip.scrollIntoViewIfNeeded();
    const box = await chip.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await page.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    const menu = page.locator('dialog.agent-menu[open]');
    await menu.waitFor();
    const spare = menu.getByRole('menuitemradio', { name: 'spare' });
    assert.ok((await spare.boundingBox()).height >= 44);
    await spare.tap();
    await menu.waitFor({ state: 'detached' });
    await panel.locator('.team-bees-group', { has: page.locator('.team-bees-name', { hasText: /^spare$/ }) })
      .locator('.team-mate[href="#/agent/ferret"]').waitFor();
    assert.deepEqual(moves, [['ferret', 2]]);
    assert.equal(await page.evaluate(() => location.hash), '#/');
    // No hold setting and no grip.
    assert.equal(await page.locator('.agent-hold-setting, .team-mate-grip').count(), 0);
    await fit(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
