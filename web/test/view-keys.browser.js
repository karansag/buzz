// Cmd/Ctrl+number opens the view at that place in the header, and the header
// shows the numbers while the key is held. A real browser's own use of these
// keys cannot be tested here: Playwright's keys go to the page only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

const TABS = ['usage', 'prs', 'system', 'services', 'iris'];
const PLACES = ['#/', '#/agent/stoat', '#/chats', '#/tasks', '#/board', '#/tab/usage', '#/tab/prs', '#/tab/system', '#/tab/services'];
const at = page => page.evaluate(() => location.hash);
const hash = (page, want) => page.waitForFunction(h => location.hash === h, want);
const badges = page => page.locator('nav.views > a .view-place, .nav-more-button .view-place');

async function open({ mac = false, width = 1500, where = '#/', agent = true, tabs = TABS } = {}) {
  const { page, errors } = await openPage(browser, { viewport: { width, height: 844 } });
  const state = fixture();
  state.tabs = tabs;
  if (!agent) state.messages = [];
  const posts = [];
  page.on('request', r => { if (r.method() !== 'GET') posts.push(r.url()); });
  await page.addInitScript(p => {
    Object.defineProperty(navigator, 'platform', { value: p });
    addEventListener('keydown', e => { window.last = e; });
  }, mac ? 'MacIntel' : 'Linux x86_64');
  await mock(page, state);
  await page.route('**/tabs/*/', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><input id=q>' }));
  await page.goto(base + where);
  await page.locator('.stage > *:not(.empty)').first().waitFor();
  return { page, errors, posts, mod: mac ? 'Meta' : 'Control' };
}

for (const [name, options] of [['Linux', {}], ['Mac', { mac: true }], ['a narrow page', { width: 700 }]]) {
  test(`each number opens its view: ${name}`, async () => {
    const { page, errors, mod } = await open(options);
    try {
      await page.evaluate(() => { location.hash = '#/agent/stoat'; });
      await page.locator('.agent-view-tab.on').waitFor();
      for (const n of [3, 1, 2, 9, 4, 8, 5, 7, 6, 1]) {
        await page.keyboard.press(`${mod}+Digit${n}`);
        await hash(page, PLACES[n - 1]);
        assert.equal(await page.evaluate(() => window.last.defaultPrevented), true, `the browser does not get ${n}`);
      }
      // Two at once: the second starts from where the first went.
      await page.keyboard.down(mod);
      await page.keyboard.press('Digit3'); await page.keyboard.press('Digit1');
      await page.keyboard.up(mod);
      assert.equal(await at(page), '#/');
      // Not these keys.
      for (const key of [`${mod}+Shift+Digit3`, `${mod}+Alt+Digit3`, 'Digit3', `${mod}+Digit0`, `${mod === 'Meta' ? 'Control' : 'Meta'}+Digit3`]) {
        await page.keyboard.press(key);
        assert.equal(await at(page), '#/', key);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('without an agent, 2 does nothing and the others keep their numbers', async () => {
  const { page, errors } = await open({ agent: false });
  try {
    assert.equal(await page.locator('.agent-view-tab').count(), 0);
    await page.keyboard.press('Control+Digit2');
    assert.equal(await at(page), '#/');
    assert.equal(await page.evaluate(() => window.last.defaultPrevented), true);
    await page.keyboard.press('Control+Digit3'); await hash(page, '#/chats');
    await page.keyboard.press('Control+Digit6'); await hash(page, '#/tab/usage');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the number of the open view leaves it as it is', async () => {
  const { page } = await open({ where: '#/tasks?q=deploy' });
  try {
    await page.keyboard.press('Control+Digit4');
    assert.equal(await at(page), '#/tasks?q=deploy');
  } finally { await page.close(); }
});

test('while typing: the draft stays, and a terminal line is not sent', async () => {
  const { page, errors, posts } = await open({ where: '#/agent/stoat' });
  try {
    const box = page.getByRole('textbox', { name: 'Message stoat as owner' });
    await box.fill('half a message');
    await page.keyboard.press('Control+Digit3'); await hash(page, '#/chats');
    await page.keyboard.press('Control+Digit2'); await hash(page, '#/agent/stoat');
    assert.equal(await box.inputValue(), 'half a message');
    await page.keyboard.press('Control+Shift+KeyY');
    const line = page.locator('.terminal-input input');
    await line.fill('/model');
    posts.length = 0;
    await page.keyboard.press('Control+Digit2');
    assert.equal(await line.inputValue(), '/model');
    await page.keyboard.press('Control+Digit1'); await hash(page, '#/');
    assert.deepEqual(posts.filter(url => /keys|terminal|send|input/.test(url)), []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the number pad works while it types digits', async () => {
  const { page } = await open();
  const press = key => page.evaluate(k => dispatchEvent(new KeyboardEvent('keydown', { code: 'Numpad3', key: k, ctrlKey: true, cancelable: true })), key);
  try {
    assert.equal(await press('PageDown'), true, 'left to the browser');
    assert.equal(await at(page), '#/');
    assert.equal(await press('3'), false);
    await hash(page, '#/chats');
  } finally { await page.close(); }
});

test('the numbers show while the key is held, and move nothing', async () => {
  const { page, errors } = await open();
  const places = () => page.locator('nav.views > a, .nav-more-button, header .right').evaluateAll(all => all.map(e => JSON.stringify(e.getBoundingClientRect())));
  try {
    const before = await places();
    await page.keyboard.down('Control');
    assert.equal(await badges(page).count(), 0, 'not at once');
    await badges(page).first().waitFor();
    assert.deepEqual(await badges(page).allTextContents(), ['1', '2', '3', '4', '5', '6–9']);
    assert.deepEqual(await places(), before);
    assert.ok(await badges(page).evaluateAll(all => all.every(e => {
      const r = e.getBoundingClientRect();
      return r.top >= 0 && r.right <= innerWidth && e.getAttribute('aria-hidden') === 'true';
    })));
    await page.keyboard.up('Control');
    await badges(page).first().waitFor({ state: 'detached' });

    // Under "more" each view has its own; the tenth has none.
    await page.locator('.nav-more-button').click();
    await page.keyboard.down('Control');
    await page.locator('.nav-more-list .view-place').first().waitFor();
    assert.deepEqual(await page.locator('.nav-more-list a').allTextContents(), ['usage6', 'prs7', 'system8', 'services9', 'iris']);
    // Another key ends it, also while the first is still down.
    await page.keyboard.press('Digit3'); await hash(page, '#/chats');
    await badges(page).first().waitFor({ state: 'detached' });
    await page.waitForTimeout(700);
    assert.equal(await badges(page).count(), 0);
    await page.keyboard.up('Control');

    await page.keyboard.down('Control');
    await badges(page).first().waitFor();
    await page.evaluate(() => dispatchEvent(new Event('blur')));
    await badges(page).first().waitFor({ state: 'detached' });
    await page.keyboard.up('Control');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('from inside a tab: the numbers work, show, and go away with the key', async () => {
  const { page, errors } = await open({ where: '#/tab/usage' });
  try {
    const field = page.frameLocator('iframe.tab-frame').locator('#q');
    await field.click();
    await page.keyboard.down('Control');
    await badges(page).first().waitFor();
    await page.keyboard.up('Control');
    await badges(page).first().waitFor({ state: 'detached' });
    await page.keyboard.down('Control');
    await badges(page).first().waitFor();
    await page.frames()[1].evaluate(() => dispatchEvent(new Event('blur')));
    await badges(page).first().waitFor({ state: 'detached' });
    await page.keyboard.up('Control');
    await page.keyboard.press('Control+Digit7'); await hash(page, '#/tab/prs');
    await page.frameLocator('iframe.tab-frame[title=prs]').locator('#q').click();
    await page.keyboard.press('Control+Digit1'); await hash(page, '#/');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('over a dialog the numbers neither show nor work', async () => {
  const { page } = await open();
  try {
    await page.getByRole('button', { name: /^settings/ }).click();
    await page.keyboard.down('Control');
    await page.waitForTimeout(700);
    assert.equal(await badges(page).count(), 0);
    await page.keyboard.press('Digit3');
    await page.keyboard.up('Control');
    assert.equal(await at(page), '#/');
  } finally { await page.close(); }
});

test('each link names its key', async () => {
  const { page } = await open();
  try {
    const links = await page.locator('nav.views a').evaluateAll(all => all.map(a => [a.title, a.getAttribute('aria-keyshortcuts')]));
    assert.deepEqual(links[0], ['Overview (Ctrl+1 or Alt+H)', 'Control+1 Alt+H']);
    assert.deepEqual(links.slice(1, 9).map(l => l[1]), [2, 3, 4, 5, 6, 7, 8, 9].map(n => `Control+${n}`));
    assert.equal(links[2][0], 'Chats (Ctrl+3)');
    assert.deepEqual(links[9], ['', null]);
  } finally { await page.close(); }
});
