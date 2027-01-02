// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { fit, openMocked } from './fixtures/page.js';
import { mockTabs, pressInTab } from './fixtures/tab.js';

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

// The terminal fills the window: it covers the viewport and the page under it.
const fillsWindow = (page, width, height) => page.evaluate(([w, h]) => {
  const box = document.querySelector('.scope.full')?.getBoundingClientRect();
  const pre = document.querySelector('.scope.full pre')?.getBoundingClientRect();
  return !!box && box.left <= 0 && box.top <= 0 && box.right >= w - 1 && box.bottom >= h - 1 && pre.height > h / 2;
}, [width, height]);

for (const [platform, modifier] of [['MacIntel', 'Meta'], ['Linux x86_64', 'Control']]) {
  test(`${platform}: ${modifier}+Shift+S opens the supervisor's terminal full-window from any view`, async () => {
    const { page, state, errors } = await openMocked(browser, 1280, 900, false);
    await page.addInitScript(p => Object.defineProperty(navigator, 'platform', { value: p }), platform);
    try {
      state.supervisor = { user_id: 'stoat', objective: '', since: state.now, cursor: 0 };
      await page.goto(base + '#/tasks');
      await pin(page).waitFor();
      assert.match(await pin(page).getAttribute('title'), /S opens its terminal full-window/);
      await page.keyboard.press(`${modifier}+Shift+s`);
      await page.waitForFunction(() => location.hash === '#/agent/stoat');
      await page.locator('.scope.full[open] pre', { hasText: 'Reviewing mobile layouts' }).waitFor();
      assert.ok(await fillsWindow(page, 1280, 900));
      assert.equal(await page.evaluate(() => document.activeElement?.closest('.terminal-input') !== null), true);
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('terminal-full')), true);

      // Escape returns it to the page, still open; the key there toggles it.
      await page.keyboard.press('Escape');
      await page.locator('.scope[open]:not(.full)').waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('terminal-full')), false);
      await page.keyboard.press(`${modifier}+Shift+s`);
      await page.locator('.scope.full').waitFor();
      await page.keyboard.press(`${modifier}+Shift+s`);
      await page.locator('.scope[open]:not(.full)').waitFor();

      // The bar's button does the same, and closing the terminal leaves full.
      await page.locator('.scope .scope-full').click();
      await page.locator('.scope.full').waitFor();
      await page.keyboard.press(`${modifier}+Shift+t`);
      await page.waitForFunction(() => !document.querySelector('.scope').open && !document.querySelector('.scope.full'));

      // From another agent's page it moves to the supervisor's.
      await page.goto(base + '#/agent/hedgehog');
      await page.locator('.agent-controls').getByRole('button', { name: 'terminal', exact: true }).waitFor();
      await page.keyboard.press(`${modifier}+Shift+s`);
      await page.waitForFunction(() => location.hash === '#/agent/stoat');
      await page.locator('.scope.full').waitFor();

      // With nobody in the role, the key says so and stays on the page.
      await page.keyboard.press('Escape');
      state.supervisor = null;
      await pin(page).waitFor({ state: 'detached' });
      await page.goto(base + '#/tasks');
      await page.locator('nav.views a.on').waitFor();
      await page.keyboard.press(`${modifier}+Shift+s`);
      const notice = page.locator('dialog.page-dialog[open]');
      await notice.waitFor();
      assert.match(await notice.textContent(), /No supervisor is set.*buzz supervisor <handle>/s);
      // A second press while it is up does not stack another notice.
      await page.keyboard.press(`${modifier}+Shift+s`);
      assert.equal(await page.locator('dialog.page-dialog[open]').count(), 1);
      await notice.getByRole('button', { name: 'OK' }).click();
      await notice.waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => location.hash), '#/tasks');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the supervisor key opens no terminal from inside a tab page: a script there could press it', async () => {
  const { page, state, errors } = await openMocked(browser, 1280, 900, false);
  state.tabs = ['usage'];
  state.supervisor = { user_id: 'stoat', objective: '', since: state.now, cursor: 0 };
  await mockTabs(page);
  try {
    await page.goto(base + '#/tab/usage');
    const input = page.frameLocator('iframe.tab-frame').locator('#q');
    const focused = () => input.evaluate(q => document.hasFocus() && document.activeElement === q);
    // Chrome can give the first click to the parent while the frame is still opening.
    for (let attempt = 0; attempt < 5; attempt++) {
      await input.click();
      if (await focused()) break;
    }
    assert.ok(await focused(), 'The tab input must have the keyboard before the shortcut');
    await page.keyboard.press('Control+Shift+s');
    // One that works there: by then the first was handled.
    await pressInTab(page, 'Alt+KeyT', () => page.locator('dialog.task-dialog[open]').waitFor());
    assert.deepEqual(await page.evaluate(() => [location.hash, document.querySelectorAll('.scope.full').length]), ['#/tab/usage', 0]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the pin names the supervisor key in its tooltip', async () => {
  const { page, state, errors } = await openMocked(browser, 1280, 900, false);
  state.supervisor = { user_id: 'stoat', objective: '', since: state.now, cursor: 0 };
  try {
    await page.goto(base + '#/');
    await pin(page).waitFor();
    assert.match(await pin(page).getAttribute('title'), /Ctrl\+Shift\+S opens its terminal/);
    assert.equal(await pin(page).getAttribute('aria-keyshortcuts'), 'Control+Shift+S');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('#/supervisor (the Mac hotkey) resolves to the supervisor with its terminal full, or the overview', async () => {
  const { page, state, errors } = await openMocked(browser, 1280, 900, false);
  try {
    state.supervisor = { user_id: 'stoat', objective: '', since: state.now, cursor: 0 };
    await page.goto(base + '#/supervisor');
    await page.waitForFunction(() => location.hash === '#/agent/stoat');
    await page.locator('.scope.full').waitFor();
    assert.ok(await fillsWindow(page, 1280, 900));
    // Again while it is already full: it stays full rather than toggling.
    await page.evaluate(() => { location.hash = '#/supervisor'; });
    await page.waitForFunction(() => location.hash === '#/agent/stoat');
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.scope.full').count(), 1);
    // With nobody in the role it falls back to the overview.
    state.supervisor = null;
    await pin(page).waitFor({ state: 'detached' });
    await page.evaluate(() => { location.hash = '#/supervisor'; });
    await page.waitForFunction(() => location.hash === '#/');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('phone: the full terminal fits the screen', async () => {
  const { page, state, errors } = await openMocked(browser, 390, 844, true);
  try {
    state.supervisor = { user_id: 'stoat', objective: '', since: state.now, cursor: 0 };
    await page.goto(base + '#/supervisor');
    await page.locator('.scope.full').waitFor();
    assert.ok(await fillsWindow(page, 390, 844));
    const box = await page.locator('.scope .scope-full').boundingBox();
    assert.ok(box.x + box.width <= 391, JSON.stringify(box));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
