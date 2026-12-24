// Low-bandwidth mode: the header switch, slower polls, images and the
// terminal on tap. (Auto-read is in voice.browser.js.)
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { image, mock } from './fixtures/mobile-state.js';
import { fit, openMocked } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const KEY = 'agent-swarm:low-bandwidth';
const toggleOf = page => page.getByRole('button', { name: 'Low-bandwidth mode' });
const saveData = () => Object.defineProperty(navigator, 'connection', { configurable: true,
  value: { saveData: true, addEventListener() {}, removeEventListener() {} } });
const turnOn = page => page.addInitScript(key => { if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); localStorage.setItem(key, '1'); } }, KEY);
const counting = (page, pattern) => {
  const seen = [];
  page.on('request', r => { if (pattern.test(new URL(r.url()).pathname)) seen.push(Date.now()); });
  return seen;
};

test('off by default; on by default with Save-Data; the choice is kept across reloads', async () => {
  const plain = await openMocked(browser, 1280, 900, false);
  const data = await openMocked(browser, 1280, 900, false);
  await data.page.addInitScript(saveData);
  try {
    await plain.page.goto(base + '#/');
    assert.equal(await toggleOf(plain.page).getAttribute('aria-pressed'), 'false');
    await data.page.goto(base + '#/');
    assert.equal(await toggleOf(data.page).getAttribute('aria-pressed'), 'true');
    // An explicit "off" beats Save-Data, and survives a reload.
    await toggleOf(data.page).click();
    assert.equal(await toggleOf(data.page).getAttribute('aria-pressed'), 'false');
    assert.equal(await data.page.evaluate(k => localStorage.getItem(k), KEY), '0');
    await data.page.reload();
    assert.equal(await toggleOf(data.page).getAttribute('aria-pressed'), 'false');
    // And "on" without Save-Data.
    await toggleOf(plain.page).click();
    await plain.page.reload();
    assert.equal(await toggleOf(plain.page).getAttribute('aria-pressed'), 'true');
    assert.deepEqual([...plain.errors, ...data.errors], []);
  } finally { await plain.page.close(); await data.page.close(); }
});

test('another tab turning it on changes this one', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const [page, other] = [await context.newPage(), await context.newPage()];
  const errors = [];
  for (const p of [page, other]) { p.on('pageerror', e => errors.push(e.message)); await mock(p); }
  try {
    await page.goto(base + '#/');
    await other.goto(base + '#/');
    await toggleOf(other).click();
    await page.waitForFunction(() => document.querySelector('header .low-bandwidth')?.getAttribute('aria-pressed') === 'true');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

for (const low of [false, true]) {
  test(`the dashboard and an open thread poll every ${low ? 10 : 2} s`, async () => {
    const { page, errors } = await openMocked(browser, 1280, 900, false);
    if (low) await turnOn(page);
    const states = counting(page, /^\/api\/state$/);
    const threads = counting(page, /^\/api\/agents\/stoat\/messages$/);
    try {
      await page.goto(base + '#/agent/stoat');
      await page.locator('.thread .composer textarea').waitFor();
      await page.waitForTimeout(1000);
      const [s0, t0] = [states.length, threads.length];
      await page.waitForTimeout(5000);
      const [s, t] = [states.length - s0, threads.length - t0];
      if (low) {
        assert.ok(s <= 1 && t <= 1, `polled ${s} state / ${t} thread times in 5 s`);
      } else {
        assert.ok(s >= 2 && t >= 2, `polled only ${s} state / ${t} thread times in 5 s`);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('images wait for a tap, then show their preview', async () => {
  const { page, errors } = await openMocked(browser, 390, 844);
  await turnOn(page);
  const thumbs = counting(page, /\/attachments\/.*\/thumb$/);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.route('**/attachments/*/thumb', r => r.fulfill({ body: png, contentType: 'image/png' }));
  try {
    await page.goto(base + '#/agent/stoat');
    const message = page.locator('.thread .msg', { hasText: 'Please review mobile layouts' });
    const load = message.getByRole('button', { name: 'load image' });
    await load.waitFor();
    assert.equal(await message.locator('.image-deferred a').getAttribute('href'), `/attachments/${image}`);
    await page.waitForTimeout(1500);
    assert.equal(thumbs.length, 0);
    await load.click();
    const img = message.locator('.msg-images img');
    await img.waitFor();
    assert.equal(await img.getAttribute('src'), `/attachments/${image}/thumb`);
    assert.equal(await img.evaluate(i => i.complete && i.naturalWidth), 1);
    assert.ok(thumbs.length >= 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const low of [false, true]) {
  test(`the terminal ${low ? 'takes a snapshot on tap' : 'captures every 2 s'}`, async () => {
    const { page, errors } = await openMocked(browser, 1280, 900, false);
    if (low) await turnOn(page);
    const peeks = counting(page, /^\/api\/peek\//);
    try {
      await page.goto(base + '#/agent/stoat');
      await page.locator('.agent-controls').getByRole('button', { name: 'terminal', exact: true }).click();
      await page.locator('.scope pre', { hasText: 'Reviewing mobile layouts' }).waitFor();
      await page.waitForTimeout(3000);
      if (!low) {
        assert.ok(peeks.length >= 2, `captured ${peeks.length} times`);
        assert.equal(await page.locator('.scope-refresh').count(), 0);
      } else {
        assert.equal(peeks.length, 1);
        assert.match(await page.locator('.scope summary').innerText(), /snapshot/);
        await page.getByRole('button', { name: 'Refresh the terminal snapshot' }).click();
        await page.waitForFunction(() => true);
        await page.waitForTimeout(300);
        assert.equal(peeks.length, 2);
        assert.ok(await page.locator('.scope').evaluate(d => d.open), 'refresh does not close the terminal');
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const [width, touch] of [[390, true], [1280, false]]) {
  test(`the switch fits the header at ${width}px`, async () => {
    const { page, errors } = await openMocked(browser, width, 844, touch);
    try {
      await page.goto(base + '#/agent/stoat');
      const toggle = toggleOf(page);
      await toggle.waitFor();
      const boxes = await page.evaluate(() => {
        const box = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
        const toggle = document.querySelector('header .low-bandwidth');
        const others = [...document.querySelectorAll('header.top .right > *')].filter(e => e !== toggle && e.getBoundingClientRect().width);
        return { toggle: box(toggle), others: others.map(e => [e.className, box(e)]), width: document.documentElement.clientWidth };
      });
      const t = boxes.toggle;
      assert.ok(t.x >= 0 && t.r <= boxes.width, 'inside the window');
      if (touch) assert.ok(t.h >= 44, `touch height ${t.h}`);
      for (const [name, o] of boxes.others) {
        const overlap = t.x < o.r - 0.5 && o.x < t.r - 0.5 && t.y < o.b - 0.5 && o.y < t.b - 0.5;
        assert.ok(!overlap, `overlaps ${name}`);
      }
      if (touch) await fit(page);
      else assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), boxes.width);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the switch still works in this tab when storage is full', async () => {
  const { page, errors } = await openMocked(browser, 1280, 900, false);
  await page.addInitScript(key => {
    const set = Storage.prototype.setItem;
    window.__realSet = (k, v) => set.call(localStorage, k, v);
    Storage.prototype.setItem = function (k, v) {
      if (k === key) throw new DOMException('full', 'QuotaExceededError');
      return set.call(this, k, v);
    };
  }, KEY);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.route('**/attachments/*/thumb', r => r.fulfill({ body: png, contentType: 'image/png' }));
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.thread .msg-images img').first().waitFor();
    await toggleOf(page).click();
    assert.equal(await toggleOf(page).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(k => localStorage.getItem(k), KEY), null);
    await page.locator('.image-deferred').first().waitFor();
    await toggleOf(page).click();
    assert.equal(await toggleOf(page).getAttribute('aria-pressed'), 'false');
    await toggleOf(page).click();
    // Another tab that could save its choice wins.
    await page.evaluate(k => {
      window.__realSet(k, '0');
      dispatchEvent(new StorageEvent('storage', { key: k, newValue: '0' }));
    }, KEY);
    await page.waitForFunction(() => document.querySelector('header .low-bandwidth').getAttribute('aria-pressed') === 'false');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
