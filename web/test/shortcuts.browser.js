// The keyboard button and its window, and every key of the table in
// web/src/shortcuts.js: each one is pressed, on a Mac and elsewhere.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHORTCUTS } from '../src/shortcuts.js';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';
import { stubs } from './fixtures/voice-stubs.js';

let browser, base;
launch(started => ({ browser, base } = started));

const ROWS = SHORTCUTS.flatMap(group => group.rows);
const CODES = { 1: 'Digit1', 9: 'Digit9', '[': 'BracketLeft', ']': 'BracketRight' };
const dialog = page => page.locator('dialog.shortcuts');
const button = page => page.getByRole('button', { name: 'Keyboard shortcuts' });
const box = page => page.getByRole('textbox', { name: 'Message stoat as owner' });
const hash = (page, want) => page.waitForFunction(h => location.hash === h, want, { timeout: 5000 });
const focused = page => page.locator('.thread.focused');
const search = page => page.getByRole('searchbox', { name: 'Search conversation history' });

async function open({ mac = false, width = 1280, height = 800, at = '#/agent/stoat', touch = false } = {}) {
  const { page, errors } = await openPage(browser, { viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
  const state = fixture();
  state.supervisor = { user_id: 'stoat', objective: '', since: state.now, cursor: 0 };
  await page.addInitScript(p => Object.defineProperty(navigator, 'platform', { value: p }), mac ? 'MacIntel' : 'Linux x86_64');
  await page.addInitScript(stubs);
  await mock(page, state);
  await page.route('**/voice', r => r.fulfill({ json: { voices: ['eve'], default_voice: 'eve', max_text: 5000, stt: true, tts: true } }));
  await page.route('**/voice/transcribe', r => r.fulfill({ json: { text: 'land it' } }));
  await page.route('**/api/agents/*/messages/search?*', r => r.fulfill({ json: { total: 2, matches: state.messages.slice(0, 2)
    .map(m => ({ id: m.id, ts: m.ts, sender: m.sender, snippet: m.content })) } }));
  await page.goto(base + at);
  await page.locator('.stage > *:not(.empty)').first().waitFor();
  return { page, errors, state };
}

async function searching(page, press) {
  await press('search');
  await search(page).fill('mobile');
  await page.getByRole('status').filter({ hasText: '2 of 2' }).waitFor();
}
const status = (page, text) => page.getByRole('status').filter({ hasText: text }).waitFor();

// What each key does. press(id, n) presses the n-th key of that row.
const DOES = {
  async agents({ page, press }) { await press('agents'); await page.getByRole('dialog', { name: 'Switch agent' }).waitFor(); },
  async teams({ page, press }) { await press('teams'); await page.getByRole('dialog', { name: 'Switch team' }).waitFor(); },
  async overview({ page, press }) { await press('overview'); await hash(page, '#/'); },
  async place({ page, press }) {
    await press('place', 0); await hash(page, '#/');
    await press('place', 1); // nothing is configured there
    assert.equal(await page.evaluate(() => location.hash), '#/');
  },
  async views({ page, press }) {
    await press('overview'); await hash(page, '#/');
    await press('views', 1); await hash(page, '#/agent/stoat'); // the open agent's tab
    await press('views', 1); await hash(page, '#/chats');
    await press('views', 0); await hash(page, '#/agent/stoat');
    await press('views', 0); await hash(page, '#/');
  },
  async supervisor({ page, press }) { await press('supervisor'); await page.locator('html.terminal-full').waitFor(); },
  async sidebar({ page, press }) {
    const shown = () => page.locator('.roster-toggle').getAttribute('aria-expanded');
    const was = await shown();
    await press('sidebar');
    assert.notEqual(await shown(), was);
  },
  async history({ page, press }) {
    await page.evaluate(() => { location.hash = '#/tasks'; });
    const field = page.locator('.h-search').first();
    await field.waitFor();
    await field.blur();
    await press('history');
    assert.equal(await field.evaluate(el => el === document.activeElement), true);
    assert.equal(await field.inputValue(), '');
  },
  async help({ page, press }) {
    await box(page).fill('half a message');
    await press('help', 0); await dialog(page).waitFor();
    await page.keyboard.press('Escape'); await dialog(page).waitFor({ state: 'detached' });
    assert.equal(await box(page).evaluate(el => el === document.activeElement && el.value), 'half a message');
    await box(page).blur();
    await press('help', 1); await dialog(page).waitFor();
  },
  async dictate({ page, press }) {
    await box(page).focus();
    await press('dictate', 0, 500);
    await page.waitForFunction(() => document.querySelector('.thread .composer textarea').value.includes('land it'), null, { timeout: 5000 });
  },
  async task({ page, press }) { await press('task'); await page.getByRole('textbox', { name: 'Task title' }).waitFor(); },
  async teammates({ page, press }) {
    await press('teammates', 1);
    await page.waitForFunction(() => location.hash.startsWith('#/agent/') && location.hash !== '#/agent/stoat', null, { timeout: 5000 });
    await press('teammates', 0); await hash(page, '#/agent/stoat');
  },
  async focus({ page, press }) {
    await press('focus'); await focused(page).waitFor();
    await press('focus'); await focused(page).waitFor({ state: 'detached' });
  },
  async terminal({ page, press }) {
    const shown = () => page.locator('.scope').evaluate(el => el.open);
    await press('terminal'); assert.equal(await shown(), true);
    await press('terminal'); assert.equal(await shown(), false);
  },
  async search({ page, press }) { await press('search'); await search(page).waitFor(); },
  async older({ page, press }) { await searching(page, press); await press('older'); await status(page, '1 of 2'); },
  async newer({ page, press }) { await searching(page, press); await press('older'); await status(page, '1 of 2'); await press('newer'); await status(page, '2 of 2'); },
  async leave({ page, press }) {
    await press('focus'); await focused(page).waitFor();
    await press('leave'); await focused(page).waitFor({ state: 'detached' });
    await press('search'); await search(page).waitFor();
    await press('leave'); await search(page).waitFor({ state: 'detached' });
    await press('supervisor'); await page.locator('html.terminal-full').waitFor();
    await press('leave'); await page.locator('html:not(.terminal-full)').waitFor();
    await page.evaluate(() => document.activeElement?.blur());
    assert.equal(await page.locator('.roster-toggle').getAttribute('aria-expanded'), 'true');
    await press('leave'); await page.locator('.roster-toggle[aria-expanded=false]').waitFor();
  },
  async send({ page, press }) {
    await box(page).fill('Land it please');
    await press('send');
    await page.locator('.msgs').getByText('Land it please').waitFor();
    assert.equal(await box(page).inputValue(), '');
  },
  async line({ page, press }) {
    await box(page).fill('one');
    await press('line');
    assert.equal(await box(page).inputValue(), 'one\n');
  },
  async unreply({ page, press }) {
    await page.locator('.msgs').getByRole('button', { name: /reply/i }).first().click();
    const quote = page.locator('.composer').getByRole('button', { name: /cancel reply/i });
    await quote.waitFor();
    await box(page).focus();
    await press('unreply');
    await quote.waitFor({ state: 'detached' });
  },
};

for (const mac of [false, true]) {
  test(`each key in the table does what it says: ${mac ? 'Mac' : 'Linux'}`, async t => {
    assert.deepEqual(Object.keys(DOES).sort(), ROWS.map(row => row.id).sort(), 'a check for every row');
    await Promise.all(ROWS.map(row => t.test(row.id, async () => {
      const { page, errors } = await open({ mac });
      const press = (id, n = 0, delay = 0) => page.keyboard.press(ROWS.find(r => r.id === id).keys[n]
        .replace('Mod', mac ? 'Meta' : 'Control').split('+')
        .map(part => CODES[part] || (/^[A-Z]$/.test(part) ? `Key${part}` : part)).join('+'), { delay });
      try {
        await DOES[row.id]({ page, press });
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    })));
  });

  test(`the window lists the whole table, in the signs of ${mac ? 'a Mac' : 'other machines'}`, async () => {
    const { page, errors } = await open({ mac });
    try {
      await button(page).click();
      assert.deepEqual(await dialog(page).locator('h3').allTextContents(), SHORTCUTS.map(group => group.title));
      assert.equal(await dialog(page).locator('dt').count(), ROWS.length);
      const row = text => dialog(page).locator('dl > div').filter({ hasText: text }).locator('kbd').allTextContents();
      assert.deepEqual(await row('Show or hide the terminal'), [mac ? '⌘⇧T' : 'Ctrl+Shift+T']);
      assert.equal(await dialog(page).getByText(/may reopen a closed tab/).count(), 1);
      assert.deepEqual(await row('Find a team'), [mac ? '⌘⇧K' : 'Ctrl+Shift+K']);
      assert.deepEqual(await row('Previous or next agent'), mac ? ['⌥[', '⌥]'] : ['Alt+[', 'Alt+]']);
      assert.deepEqual(await row('The view at that place'), mac ? ['⌘1', '⌘9'] : ['Ctrl+1', 'Ctrl+9']);
      await page.keyboard.press('Escape');
      await dialog(page).waitFor({ state: 'detached' });
      assert.equal(await button(page).evaluate(el => el === document.activeElement), true);
      const agents = page.getByRole('button', { name: 'agents', exact: true });
      assert.equal(await agents.getAttribute('title'), `Switch agents (${mac ? '⌘K' : 'Ctrl+K'})`);
      assert.equal(await agents.getAttribute('aria-keyshortcuts'), mac ? 'Meta+K' : 'Control+K');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('no shortcut is written on the page itself', async () => {
  const { page } = await open();
  try {
    await page.keyboard.press('Control+Shift+KeyT');
    await page.locator('.scope[open]').waitFor();
    for (const at of ['#/agent/stoat', '#/', '#/chats', '#/tasks']) {
      await page.evaluate(h => { location.hash = h; }, at);
      await page.locator('.stage > *:not(.empty)').first().waitFor();
      assert.equal(await page.locator('kbd').count(), 0, at);
      assert.doesNotMatch(await page.locator('header.top').innerText(), /Ctrl|Alt|⌘|⇧/, at);
    }
  } finally { await page.close(); }
});

test('Ctrl+/ opens the window from every view, focus mode and the full terminal, but not over a dialog', async () => {
  const { page, errors } = await open();
  const opens = async what => {
    await page.keyboard.press('Control+/');
    await dialog(page).waitFor({ timeout: 5000 }).catch(() => assert.fail(what));
    await page.keyboard.press('Escape');
    await dialog(page).waitFor({ state: 'detached' });
  };
  try {
    await page.keyboard.press('Control+Shift+KeyL');
    await focused(page).waitFor();
    await opens('focus mode');
    assert.equal(await focused(page).count(), 1, 'Esc closed the window only');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+Shift+KeyS');
    const line = page.locator('.terminal-input input');
    await line.fill('/model');
    await opens('full terminal');
    assert.equal(await line.inputValue(), '/model');
    assert.equal(await page.locator('html.terminal-full').count(), 1);
    await page.keyboard.press('Escape');
    for (const at of ['#/', '#/chats', '#/tasks', '#/board']) {
      await page.evaluate(h => { location.hash = h; }, at);
      await page.locator('.stage > *:not(.empty)').first().waitFor();
      await page.evaluate(() => document.activeElement?.blur());
      await opens(at);
    }
    await page.getByRole('button', { name: /^settings/ }).click();
    await page.keyboard.press('Control+/');
    assert.equal(await dialog(page).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('no key changes the page behind an open window', async () => {
  const { page, errors } = await open();
  try {
    await page.keyboard.press('Control+/');
    await dialog(page).waitFor();
    for (const key of ['Alt+KeyH', 'Alt+KeyT', 'Alt+BracketRight', 'Alt+BracketLeft', 'Control+Shift+BracketRight',
      'Control+KeyB', 'Control+Shift+KeyL', 'Control+Shift+KeyT', 'Control+Shift+KeyS', 'Control+KeyF', 'Control+Digit1', 'Control+Digit3']) {
      await page.keyboard.press(key);
      assert.deepEqual(await page.evaluate(() => [location.hash, document.querySelectorAll('dialog[open]').length,
        !!document.querySelector('.thread.focused, .scope[open], .conversation-search'),
        document.querySelector('.roster-toggle').getAttribute('aria-expanded')]), ['#/agent/stoat', 1, false, 'true'], key);
    }
    await page.keyboard.press('Escape');
    await dialog(page).waitFor({ state: 'detached' });
    await page.keyboard.press('Alt+KeyH');
    await hash(page, '#/');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('"?" is a character in a field, and does nothing in a terminal or over a dialog', async () => {
  const { page } = await open();
  try {
    await box(page).focus();
    await page.keyboard.press('?');
    assert.equal(await box(page).inputValue(), '?');
    await page.keyboard.press('Control+Shift+KeyT');
    await page.locator('.scope summary').focus();
    await page.keyboard.press('?');
    await page.getByRole('button', { name: /^settings/ }).click();
    await page.getByRole('button', { name: 'done', exact: true }).focus();
    await page.keyboard.press('?');
    assert.equal(await dialog(page).count(), 0);
  } finally { await page.close(); }
});

for (const [name, size, shown] of [['phone', { width: 390, height: 844, touch: true }, false],
  ['phone on its side', { width: 844, height: 390, touch: true }, false],
  ['tablet', { width: 820, height: 1180, touch: true }, true], ['desktop', { width: 1280 }, true]]) {
  test(`the button on a ${name}: ${shown ? 'there' : 'not there'}`, async () => {
    const { page } = await open(size);
    try {
      assert.equal(await button(page).isVisible(), shown);
      if (!shown) return;
      const { width, height } = await button(page).boundingBox();
      if (size.touch) assert.ok(width >= 43.5 && height >= 43.5, `${width} x ${height}`);
      await button(page).click();
      const across = await dialog(page).evaluate(el => [el.scrollWidth, el.clientWidth]);
      assert.ok(across[0] <= across[1], String(across));
    } finally { await page.close(); }
  });
}
