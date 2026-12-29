import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './fixtures/browser.js';
import { openMocked } from './fixtures/page.js';
let browser, base; launch(s => ({ browser, base } = s));

const agent = (user_id, waiting = 1, minutes = 12) => ({ user_id, waiting, minutes, why: 'its screen shows something that Buzz does not know', running: true });
const screen = [...Array(40).keys()].map(i => `row ${i}`).join('\n') + '\n[1] Good [0] Skip <b>x</b>\n\n';

async function open(stuck, at = '#/', width = 1300, touch = false) {
  const { page, state } = await openMocked(browser, width, 800, touch);
  state.stuck = stuck;
  const sent = [];
  await page.route('**/api/peek/*', r => r.fulfill({ json: { text: screen, pane_label: 'x' } }));
  await page.route('**/agents/*/terminal', r => { sent.push([new URL(r.request().url()).pathname, r.request().postDataJSON()]); return r.fulfill({ json: { ok: true } }); });
  await page.goto(base + at);
  await page.locator('header').first().waitFor();
  return { page, state, sent };
}

test('stuck agents: a line on every page but the overview, which has cards, until it is solved', async () => {
  const { page, state } = await open([agent('tapir', 3)], '#/chats');
  const line = page.locator('.stuck li');
  await line.waitFor();
  assert.match((await line.textContent()).replace(/\s+/g, ' '), /tapir has not taken messages for 12 min: its screen shows something that Buzz does not know\. 3 waiting/);
  for (const at of ['#/tasks', '#/board', '#/agent/ferret']) {
    await page.goto(base + at);
    assert.equal(await line.count(), 1, at);
  }
  await page.goto(base + '#/');
  await page.locator('.need-stuck').waitFor();
  assert.equal(await line.count(), 0);
  await page.goto(base + '#/chats');
  await line.waitFor();
  state.stuck = [];
  await line.waitFor({ state: 'detached' });
  await page.close();
});

test('stuck agents: the last lines of the screen, and one key without Enter', async () => {
  const { page, sent } = await open([agent('tapir', 3)]);
  assert.equal(await page.locator('.stuck-screen').count(), 0);
  await page.getByRole('button', { name: "Show tapir's screen" }).click();
  const pre = page.locator('.stuck-screen pre');
  await page.waitForFunction(() => document.querySelector('.stuck-screen pre')?.textContent.includes('Skip'));
  const rows = (await pre.textContent()).split('\n');
  assert.equal(rows.length, 12);
  assert.equal(rows.at(-1), '[1] Good [0] Skip <b>x</b>');
  await page.locator('.stuck-screen').getByRole('button', { name: '0', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.stuck-screen .answer-keys button').disabled);
  assert.deepEqual(sent, [['/agents/tapir/terminal', { key: '0' }]]);
  await page.close();
});

test('stuck agents: with low data the screen is one snapshot, and one more after a key', async () => {
  const { page } = await open([agent('tapir')]);
  await page.evaluate(() => localStorage.setItem('agent-swarm:low-bandwidth', '1'));
  await page.reload();
  const peeks = [];
  page.on('request', r => { if (new URL(r.url()).pathname === '/api/peek/tapir') peeks.push(r.url()); });
  await page.getByRole('button', { name: "Show tapir's screen" }).click();
  await page.waitForFunction(() => document.querySelector('.stuck-screen pre')?.textContent.includes('Skip'));
  await page.waitForTimeout(2500);
  assert.equal(peeks.length, 1, 'no polling');
  const again = page.waitForRequest('**/api/peek/tapir');
  await page.locator('.stuck-screen').getByRole('button', { name: '0', exact: true }).click();
  await again;
  await page.close();
});

test("stuck agents: open on the agent's own page; the terminal button fills the window", async () => {
  const { page } = await open([agent('tapir'), agent('ferret')], '#/agent/tapir');
  await page.locator('.stuck-screen').waitFor();
  assert.equal(await page.locator('.stuck-screen').count(), 1);
  await page.getByRole('button', { name: "Open ferret's terminal" }).click();
  await page.locator('.scope.full').waitFor();
  assert.match(page.url(), /#\/agent\/ferret/);
  await page.close();
});

test('stuck agents: one that is not running has no screen and no keys', async () => {
  const { page } = await open([{ ...agent('tapir'), running: false, why: 'it is not running, and Buzz did not stop it' }], '#/agent/tapir');
  const line = page.locator('.stuck li');
  await line.waitFor();
  assert.match(await line.textContent(), /tapir has not taken messages for 12 min: it is not running, and Buzz did not stop it\./);
  assert.equal(await line.getByRole('button').count(), 0);
  assert.equal(await page.locator('.stuck-screen').count(), 0);
  await page.close();
});

test('stuck agents: more than two are one line that opens', async () => {
  const { page } = await open(['tapir', 'ferret', 'smew', 'stoat'].map(name => agent(name)), '#/chats', 390, true);
  const all = page.locator('.stuck-many > summary');
  assert.equal(await all.textContent(), '4 agents cannot take messages');
  assert.equal(await page.locator('.stuck li').first().isVisible(), false);
  assert.ok((await all.boundingBox()).height >= 44);
  await all.click();
  assert.equal(await page.locator('.stuck li:visible').count(), 4);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.close();
});
