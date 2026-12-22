// The header's More menu: one row of views at any width, with the rest of
// the views (and every AGENT_SWARM_TABS page) behind one button.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { fit, openMocked } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const TABS = ['usage', 'prs', 'system', 'services', 'iris'];
async function setup(width, touch, tabs = TABS) {
  const opened = await openMocked(browser, width, 844, touch);
  opened.state.tabs = tabs;
  await opened.page.route('**/tabs/*/', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><input id=q>' }));
  return opened;
}
const button = page => page.locator('.nav-more-button');
const list = page => page.locator('.nav-more-list');
// Every link and the More button sit on the same line, inside the window.
const oneRow = page => page.evaluate(() => {
  const items = [...document.querySelectorAll('nav.views > a, .nav-more-button')];
  const boxes = items.map(e => e.getBoundingClientRect());
  return {
    rows: new Set(boxes.map(b => Math.round(b.top))).size,
    right: Math.max(...boxes.map(b => b.right)),
    width: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
  };
});

for (const [width, touch] of [[390, true], [1500, false]]) {
  test(`at ${width}px the views fit one row and the open view shows on More`, async () => {
    const { page, errors } = await setup(width, touch);
    try {
      await page.goto(base + '#/agent/stoat');
      await button(page).waitFor();
      let row = await oneRow(page);
      assert.equal(row.rows, 1);
      assert.ok(row.right <= row.width);
      assert.equal(row.page, width);
      assert.equal(await button(page).getAttribute('aria-expanded'), 'false');
      assert.equal(await list(page).isHidden(), true);
      // Every configured tab lands under More, in the hub's order.
      const inMore = width < 500 ? ['task history', 'boards', ...TABS] : TABS;
      assert.deepEqual(await list(page).locator('a').allTextContents(), inMore);
      for (const name of TABS) assert.equal(await page.locator(`nav.views > a[href="#/tab/${name}"]`).count(), 0);

      await page.goto(base + '#/tab/services');
      await page.locator('iframe.tab-frame').waitFor();
      assert.equal(await button(page).getAttribute('class'), 'nav-more-button on');
      assert.equal(await page.locator('.nav-more-current').textContent(), 'services');
      assert.equal(await button(page).getAttribute('aria-label'), 'More views, showing services');
      // The phone drops the word "more" so the view's name fits.
      assert.equal(await page.locator('.nav-more-word').isVisible(), width >= 500);
      assert.equal(await list(page).locator('a.on').getAttribute('aria-current'), 'page');
      row = await oneRow(page);
      assert.equal(row.rows, 1);
      assert.ok(row.right <= row.width);
      assert.equal(row.page, width);
      // The open list stays inside the window.
      await button(page).click();
      const box = await list(page).boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
      if (touch) await fit(page);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('on a phone task history and boards open from More and light it up', async () => {
  const { page, errors } = await setup(390, true, []);
  try {
    await page.goto(base + '#/');
    await button(page).click();
    await list(page).locator('a[href="#/tasks"]').click();
    await page.locator('.nav-more-current', { hasText: 'task history' }).waitFor();
    assert.equal(await list(page).isHidden(), true);
    assert.equal((await oneRow(page)).rows, 1);
    await button(page).click();
    await list(page).locator('a[href="#/board"]').click();
    await page.locator('.nav-more-current', { hasText: 'boards' }).waitFor();
    await page.goto(base + '#/chats');
    await page.locator('.nav-more-button:not(.on)').waitFor();
    assert.equal(await button(page).textContent(), 'more▾');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a wide screen with no extra tabs has no More button', async () => {
  const { page, errors } = await setup(1500, false, []);
  try {
    await page.goto(base + '#/');
    await page.locator('nav.views a[href="#/board"]').waitFor();
    assert.equal(await button(page).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('More closes on an outside tap, Escape, tabbing away and a page change', async () => {
  const { page, errors } = await setup(390, true);
  try {
    await page.goto(base + '#/');
    await button(page).waitFor();
    // An outside tap closes it.
    await button(page).tap();
    assert.equal(await list(page).isVisible(), true);
    assert.equal(await button(page).getAttribute('aria-expanded'), 'true');
    await page.locator('header.top h1').evaluate(e => e.scrollIntoView());
    await page.touchscreen.tap(5, 300);
    await list(page).waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => location.hash), '#/');
    // A tap inside the list but off a link keeps it open; the button toggles it.
    await button(page).tap();
    const box = await list(page).boundingBox();
    await page.touchscreen.tap(box.x + 2, box.y + 2);
    assert.equal(await list(page).isVisible(), true);
    await button(page).tap();
    await list(page).waitFor({ state: 'hidden' });
    // Escape closes it and puts focus back on the button.
    await button(page).focus();
    await page.keyboard.press('Enter');
    await list(page).waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#/tasks');
    await page.keyboard.press('Escape');
    await list(page).waitFor({ state: 'hidden' });
    assert.equal(await button(page).evaluate(e => e === document.activeElement), true);
    // Tabbing past the last entry closes it.
    await page.keyboard.press('Enter');
    await list(page).waitFor();
    for (let i = 0; i < 2 + 5; i++) await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#/tab/iris');
    await page.keyboard.press('Tab');
    await list(page).waitFor({ state: 'hidden' });
    // A shortcut that changes the page closes it too.
    await page.goto(base + '#/chats');
    await button(page).click();
    await list(page).waitFor();
    await page.keyboard.press('Alt+KeyH');
    await page.waitForFunction(() => location.hash === '#/');
    await list(page).waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('picking the open view from More closes it', async () => {
  const { page, errors } = await setup(390, true);
  try {
    await page.goto(base + '#/tab/services');
    await button(page).click();
    await list(page).locator('a[href="#/tab/services"]').click();
    await list(page).waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => location.hash), '#/tab/services');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a press inside a tab page closes More', async () => {
  const { page, errors } = await setup(1500, false);
  try {
    await page.goto(base + '#/tab/services');
    await button(page).click();
    await list(page).waitFor();
    await page.frameLocator('iframe.tab-frame').locator('#q').click();
    await list(page).waitFor({ state: 'hidden' });
    assert.equal(await button(page).getAttribute('aria-expanded'), 'false');
    // A press on the frame's empty page body closes it too.
    await button(page).click();
    await list(page).waitFor();
    const frame = await page.locator('iframe.tab-frame').boundingBox();
    await page.mouse.click(frame.x + frame.width - 20, frame.y + frame.height - 20);
    await list(page).waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('More stays closed when Back returns to the page it was opened on', async () => {
  const { page, errors } = await setup(390, true);
  try {
    await page.goto(base + '#/chats');
    await button(page).click();
    await list(page).waitFor();
    await page.keyboard.press('Alt+KeyH');
    await page.waitForFunction(() => location.hash === '#/');
    await page.goBack();
    await page.waitForFunction(() => location.hash === '#/chats');
    await page.locator('nav.views a.on[href="#/chats"]').waitFor();
    await page.waitForTimeout(200);
    assert.equal(await list(page).isHidden(), true);
    assert.equal(await button(page).getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('More stays closed after its entries leave and come back', async () => {
  const { page, errors } = await setup(390, true, []);
  try {
    await page.goto(base + '#/');
    await button(page).click();
    await list(page).waitFor();
    // Wide with no extra tabs: nothing is under More, so there is no button.
    await page.setViewportSize({ width: 1500, height: 844 });
    await button(page).waitFor({ state: 'detached' });
    await page.setViewportSize({ width: 390, height: 844 });
    await button(page).waitFor();
    await page.waitForTimeout(200);
    assert.equal(await list(page).isHidden(), true);
    assert.equal(await button(page).getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('More entries are real links: a modified click opens a new tab and leaves this page', async () => {
  const { page, errors } = await setup(1500, false);
  try {
    await page.goto(base + '#/');
    await button(page).click();
    const link = list(page).locator('a[href="#/tab/prs"]');
    assert.equal(await link.evaluate(e => e.tagName), 'A');
    const [opened] = await Promise.all([
      page.context().waitForEvent('page'),
      link.click({ modifiers: ['Control'] }),
    ]);
    await opened.waitForLoadState();
    assert.ok(opened.url().endsWith('#/tab/prs'), opened.url());
    await opened.close();
    assert.equal(await page.evaluate(() => location.hash), '#/');
    const [middle] = await Promise.all([
      page.context().waitForEvent('page'),
      link.click({ button: 'middle' }),
    ]);
    assert.ok(middle.url().endsWith('#/tab/prs'), middle.url());
    await middle.close();
    assert.equal(await page.evaluate(() => location.hash), '#/');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
