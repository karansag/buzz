// A queen's row has its own colour in every list of agents. Run with `npm run test:browser`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { mock } from './fixtures/mobile-state.js';
import { overview } from './fixtures/overview-state.js';
import { sidebar } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

async function open(hash, phone = false) {
  const { page, errors } = await openPage(browser, { viewport: { width: phone ? 390 : 1280, height: 900 }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });
  const state = overview();
  state.messages = ['alpha-2', 'alpha-1', 'fox', 'bravo-1'].map((sender, i) => ({ id: 950 - i, sender, recipient: 'owner',
    content: 'One part is ready.', ts: state.now - 60 * (i + 1), status: 'delivered', context: null, notify: false }));
  await mock(page, state);
  await page.goto(base + hash);
  return { page, state, errors };
}
const look = row => row.evaluate(el => {
  const { backgroundColor, borderTopColor, boxShadow } = getComputedStyle(el);
  return { backgroundColor, borderTopColor, boxShadow };
});
const names = rows => rows.evaluateAll(all => all.map(el => el.querySelector('.team-mate-name, .chat-who, .bee-name, b, .h-agentrow-name').textContent.match(/^[a-z]+-?\d*/)[0]));

for (const phone of [false, true]) {
  test(`${phone ? 'phone' : 'desktop'}: queens, and only they, have the colour in the chats and the agent lists`, async () => {
    const { page, state, errors } = await open('#/chats', phone);
    try {
      await page.locator('.chat-row').first().waitFor();
      assert.deepEqual(await names(page.locator('.chat-row.queen-row')), ['alpha-1', 'bravo-1']);
      const queen = await look(page.locator('.chat-row.queen-row').first()), other = await look(page.locator('.chat-row:not(.queen-row)').first());
      for (const part of Object.keys(queen)) assert.notEqual(queen[part], other[part], part);

      const panel = await sidebar(page);
      assert.deepEqual(await names(panel.locator('.team-mate.queen-row')), ['alpha-1', 'bravo-1', 'charlie-1', 'delta-1']);
      await panel.getByRole('button', { name: 'tiles', exact: true }).click();
      await panel.locator('.bee-tile').first().waitFor();
      assert.deepEqual((await names(panel.locator('.bee-tile.queen-row'))).sort(), ['alpha-1', 'bravo-1', 'charlie-1', 'delta-1']);

      // Another queen: the colour goes with the role.
      await panel.getByRole('button', { name: 'teams', exact: true }).click();
      state.teams[0].queen = 'alpha-4';
      await panel.locator('.team-mate.queen-row', { hasText: 'alpha-4' }).waitFor();
      assert.equal(await panel.locator('.team-mate.queen-row', { hasText: 'alpha-1' }).count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('a selected or unread queen still shows that it is selected or unread', async () => {
  const { page, state, errors } = await open('#/agent/alpha-1');
  try {
    const panel = await sidebar(page);
    const mate = name => panel.locator('.team-mate', { hasText: name });
    await panel.locator('.team-mate.here.queen-row').waitFor();
    const [here, queen, other] = [await look(mate('alpha-1')), await look(mate('bravo-1')), await look(mate('bravo-3'))];
    assert.notEqual(here.borderTopColor, queen.borderTopColor);
    assert.ok(here.boxShadow.startsWith(queen.boxShadow) && here.boxShadow !== queen.boxShadow); // the edge stays, a thicker frame comes
    assert.notEqual(queen.borderTopColor, other.borderTopColor);

    state.messages.unshift({ ...state.messages[0], id: 990, sender: 'bravo-1', ts: state.now });
    await mate('bravo-1').locator('.team-mate-unread').waitFor();

    await page.goto(base + '#/agent/alpha-3');
    await page.locator('.team-strip .team-mate.here', { hasText: 'alpha-3' }).waitFor();
    assert.deepEqual(await names(page.locator('.team-strip .queen-row')), ['alpha-1']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the agent switcher and the task filter show queens, too', async () => {
  const { page, errors } = await open('#/tasks');
  try {
    await page.locator('.h-agentbutton').click();
    await page.locator('.h-agentrow.queen-row').first().waitFor();
    assert.ok((await names(page.locator('.h-agentrow.queen-row'))).every(name => name.endsWith('-1')));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+KeyK');
    await page.locator('.quick-switch-option').first().waitFor();
    assert.deepEqual((await names(page.locator('.quick-switch-option.queen-row'))).sort(), ['alpha-1', 'bravo-1', 'charlie-1', 'delta-1']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
