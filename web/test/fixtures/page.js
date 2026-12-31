// Page helpers shared by the browser tests.
import assert from 'node:assert/strict';
import { openPage } from './browser.js';
import { mock } from './mobile-state.js';

// A page of the given size, with the hub's API answered from fixture state.
export async function openMocked(browser, width, height, touch = true) {
  const { page, errors } = await openPage(browser, { viewport: { width, height }, hasTouch: touch, isMobile: touch });
  const state = await mock(page);
  return { page, state, errors };
}
// Answers the page's own confirm or notice dialog and returns its message.
export async function answer(page, button = 'OK') {
  const dialog = page.locator('dialog.page-dialog[open]');
  await dialog.waitFor();
  const answered = await dialog.elementHandle(); // another may open as soon as it closes
  const message = await dialog.locator('.page-dialog-message').textContent();
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await answered.waitForElementState('hidden');
  return message;
}
// Brings something into view before a press that opens a message's menu. A
// scroll closes that menu, and the browser reports a scroll only in a later
// frame: a press at once can have its menu closed by the scroll before it.
export async function inSight(locator) {
  await locator.scrollIntoViewIfNeeded();
  await locator.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  return locator;
}
// The agents panel: open on a desktop, one tap away on a phone, in the page on
// a phone's overview. It is returned only when it has slid in. Just before the slide starts, a chip
// holds still outside the window, and Playwright takes it for settled.
export async function sidebar(page) {
  const toggle = page.locator('.roster-toggle');
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await page.locator('.agents-panel').waitFor();
  if (await toggle.getAttribute('aria-controls') === 'overview-agents') return page.locator('#overview-agents');
  const panel = page.locator('#agent-sidebar');
  await panel.and(page.locator('.is-open')).waitFor();
  await settled(panel);
  return panel;
}
// An agent's page has the tasks closed under the chat. This opens them.
export const openTasks = page => page.locator('.agent-tasks-toggle[aria-expanded="false"]').click();
// Team 1's board, with every task of the state on it.
export async function teamBoard(page, base, state) {
  for (const task of state.tasks) task.team_id ??= 1;
  await page.goto(base + '#/board?team=1');
}
// Asserts that nothing overflows the window and every control is big enough to touch.
export async function fit(page) {
  await page.locator('img').evaluateAll(images => Promise.all(images.map(img => {
    img.loading = 'eager';
    return img.complete ? Promise.resolve() : new Promise(resolve => {
      img.addEventListener('load', resolve, {once:true});
      img.addEventListener('error', resolve, {once:true});
    });
  })));
  const measured = await page.evaluate(() => {
    const stage = document.querySelector('.stage');
    const width = document.documentElement.clientWidth;
    return {
      width, page: document.documentElement.scrollWidth,
      stage: stage.scrollWidth, stageWidth: stage.clientWidth,
      overflow: [...document.querySelectorAll('.stage *')].filter(e => {
        const r = e.getBoundingClientRect();
        // The team strip scrolls sideways inside itself.
        return r.width && r.right > width + 1 && !e.closest('.sr-only') && !e.parentElement.closest('.team-strip');
      }).map(e => e.className),
      small: [...document.querySelectorAll('button, select, nav.views a, .bee-tile')].filter(e => {
        const r = e.getBoundingClientRect();
        return r.width && r.height && (r.height < 43.5 || r.width < 43.5) && !e.closest('[hidden]');
      }).map(e => e.className),
    };
  });
  assert.equal(measured.page, measured.width);
  assert.ok(measured.stage <= measured.stageWidth + 1);
  assert.deepEqual(measured.overflow, []);
  assert.deepEqual(measured.small, []);
}

// Stop the page's clock: timers, animation frames, Date and performance.now
// then move only when the test calls page.clock.runFor, however busy the
// host is. Call before page.goto. Preact runs effects on a frame or timer, so
// a page shown this way starts its polls and animations only once the clock
// moves: use advanceUntil.
export async function freezeClock(page) {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
}

// Move a frozen clock `step` ms at a time until `check()` (run in the test)
// is true; at most `limit` ms of page time.
export async function advanceUntil(page, check, { step = 100, limit = 10000 } = {}) {
  for (let t = 0; !(await check()); t += step) {
    if (t >= limit) throw new Error(`not ready after ${limit} ms of page time`);
    await page.clock.runFor(step);
  }
}

// Wait until the target, and what it sits in, has slid into place. While a
// card or a conversation slides in, a 44px box can measure 43.9998.
export const settled = target => target.evaluate(async el => {
  for (let box = el; box; box = box.parentElement)
    await Promise.all(box.getAnimations()
      .filter(slide => slide.effect.getTiming().iterations !== Infinity)
      .map(slide => slide.finished.catch(() => {})));
});

// The address of the new tab that `open` opens; the tab is closed again.
// Playwright sometimes reports a new tab before it has gone anywhere. Its
// address is then empty, and its empty page already counts as loaded.
export async function newTabAddress(page, open) {
  const [tab] = await Promise.all([page.context().waitForEvent('page'), open()]);
  await tab.waitForURL(url => url.protocol.startsWith('http'), { waitUntil: 'commit', timeout: 5000 });
  const address = tab.url();
  await tab.close();
  return address;
}

// Low data is switched in the settings dialog; the header's button says when it is on.
export const lowData = page => page.locator('header .settings-button.on').count().then(n => n === 1);
export async function setLowData(page, on) {
  await page.getByRole('button', { name: /^settings/ }).click();
  await page.getByRole('checkbox', { name: 'Use less data' }).setChecked(on);
  await page.getByRole('button', { name: 'done', exact: true }).click();
  await page.locator('dialog.settings').waitFor({ state: 'detached' });
}
