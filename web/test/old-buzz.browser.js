// A machine that runs older Buzz code than the hub says so in the machine bar
// and on its agents' pages (#1188). Run with `npm run test:browser`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

for (const [width, theme] of [[1280, 'honey'], [390, 'solarized-light']]) {
  test(`the machine bar and the agent page say it, quietly: ${width}px, ${theme}`, async () => {
    const touch = width < 500;
    const { page, errors } = await openPage(browser, { viewport: { width, height: 800 }, hasTouch: touch, isMobile: touch });
    await page.addInitScript(t => localStorage.setItem('agent-swarm:theme', t), theme);
    const state = fixture();
    const mac = state.nodes.find(n => n.name === 'karans-mbp');
    const [onMac, onHub] = state.recipients.filter(r => r.pane_alive);
    onMac.node = 'karans-mbp'; onHub.node = 'karans-linux';
    mac.outdated = true;
    await mock(page, state);
    try {
      const card = name => page.locator('.machine-choice').filter({ hasText: name });
      const line = page.locator('.old-buzz');
      await page.goto(base + '#/');
      await card('karans-mbp').getByText('Buzz is out of date', { exact: true }).waitFor();
      assert.equal(await line.count(), 1);
      assert.match(await line.getAttribute('title'), /Update Buzz there and restart its buzz-node/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);

      await page.goto(base + `#/agent/${onMac.user_id}`);
      await page.getByText('Buzz on karans-mbp is out of date', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.equal(await page.locator('.who').getByRole('button', { name: /update/i }).count(), 0);
      // Offline, it is what the node ran when it was last here.
      mac.connected = false;
      await page.getByText('Buzz on karans-mbp was out of date when last connected').waitFor();
      // Updated, the line goes by itself.
      Object.assign(mac, { connected: true, outdated: false });
      await line.waitFor({ state: 'detached' });

      mac.outdated = true;
      await page.goto(base + `#/agent/${onHub.user_id}`);
      await page.locator('.who').waitFor();
      assert.equal(await line.count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
