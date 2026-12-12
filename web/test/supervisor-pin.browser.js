// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { fit, openMocked } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

const pin = (page) => page.locator('a.supervisor-pin');

for (const [label, width, height, touch] of [['desktop', 1280, 900, false], ['phone', 390, 844, true]]) {
  test(`${label}: the supervisor is pinned under the header, follows changes and opens its page`, async () => {
    const { page, state, errors } = await openMocked(browser, width, height, touch);
    try {
      const agent = state.recipients.find(r => r.user_id === 'hedgehog');
      agent.summaries = [{ text: 'watching the swarm for stuck tasks', ts: state.now, source: 'agent' }];
      state.supervisor = { user_id: 'hedgehog', objective: '', since: state.now, cursor: 0 };
      await page.goto(base + '#/');
      await pin(page).waitFor();
      assert.equal(await pin(page).count(), 1);
      assert.equal(await pin(page).getAttribute('href'), '#/agent/hedgehog');
      assert.match(await pin(page).textContent(), /supervisor\s*hedgehog.*watching the swarm for stuck tasks/s);
      // It sits between the header and the page, on every view.
      const [headerBottom, pinTop] = await page.evaluate(() => [
        document.querySelector('header.top').getBoundingClientRect().bottom,
        document.querySelector('.supervisor-pin').getBoundingClientRect().top]);
      assert.ok(Math.abs(pinTop - headerBottom) <= 1, `${pinTop} vs ${headerBottom}`);
      const box = await pin(page).boundingBox();
      assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= width + 1, JSON.stringify(box));
      if (touch) await fit(page);

      // One click opens the supervisor's page, and the pin marks it current.
      await pin(page).click();
      await page.waitForFunction(() => location.hash === '#/agent/hedgehog');
      await page.waitForSelector('a.supervisor-pin.on[aria-current="page"]');

      // A new supervisor shows on the next poll; clearing it hides the pin.
      state.supervisor = { user_id: 'smew', objective: '', since: state.now, cursor: 0 };
      await page.waitForFunction(() => document.querySelector('a.supervisor-pin')?.getAttribute('href') === '#/agent/smew');
      assert.equal(await page.locator('a.supervisor-pin.on').count(), 0);
      state.supervisor = null;
      await pin(page).waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('a supervisor that is no longer registered still shows, marked stopped', async () => {
  const { page, state, errors } = await openMocked(browser, 1280, 900, false);
  try {
    state.supervisor = { user_id: 'ghost', objective: '', since: state.now, cursor: 0 };
    await page.goto(base + '#/tasks');
    await pin(page).waitFor();
    assert.match(await pin(page).textContent(), /ghost.*not registered/s);
    assert.equal(await pin(page).locator('.status.stopped').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
