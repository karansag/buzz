// The colour themes and the settings dialog. Run with `npm run test:browser`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { machineColor } from '../src/machines.js';
import { HARNESSES } from '../src/shared.js';
import { THEMES as LIST } from '../src/theme.js';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';
import { fit, setLowData } from './fixtures/page.js';
import { stubs } from './fixtures/voice-stubs.js';

let browser, base;
launch(started => ({ browser, base } = started));

const KEY = 'agent-swarm:theme';
const THEMES = LIST.map(t => t.key);

const MESSAGE = ['**Bold**, `code` and a [link](https://example.com).', '', '| a | b |', '|---|---|', '| 1 | 2 |', '',
  '```js', '// a comment', 'const n = 42; call("text", n);', '```', '```diff', '+ added', '- removed', '```', '', '$$x^2 + y$$'].join('\n');

async function open(theme, hash = '#/', { width = 1280, low = false, setup } = {}) {
  const phone = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height: 900 }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });
  // Only a first visit is given a theme: a reload keeps what the page saved.
  await page.addInitScript(({ KEY, theme, low }) => {
    if (sessionStorage.getItem('started')) return;
    sessionStorage.setItem('started', '1');
    if (theme) localStorage.setItem(KEY, theme);
    if (low) localStorage.setItem('agent-swarm:low-bandwidth', '1');
  }, { KEY, theme, low });
  const state = fixture();
  state.messages[0].content = MESSAGE;
  await mock(page, state);
  await setup?.(page);
  await page.route(/\/tasks$/, r => r.fulfill({ json: { tasks: state.tasks } }));
  await page.goto(base + hash);
  await page.locator('.settings-button').waitFor();
  await page.waitForFunction(() => !document.querySelector('.stage > .empty')?.textContent.includes('connecting'));
  return { page, errors, state };
}
const shown = page => page.evaluate(() => {
  const css = getComputedStyle(document.documentElement);
  return { theme: document.documentElement.dataset.theme, bg: css.getPropertyValue('--bg').trim(), scheme: css.colorScheme,
    bar: document.querySelector('meta[name="theme-color"]').content };
});

// Every text and placeholder on the page with its contrast against what is painted under it:
// colours and opacities up the tree; pictures and gradients do not count.
function texts() {
  for (const a of document.getAnimations()) { try { a.finish(); } catch { a.cancel(); } } // no fade-in half way
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  canvas.canvas.width = canvas.canvas.height = 1;
  const seen = new Map();
  const parse = color => {
    if (seen.has(color)) return seen.get(color);
    canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    seen.set(color, [r, g, b, a / 255]);
    return seen.get(color);
  };
  const over = ([r, g, b, a], under) => [r, g, b].map((c, i) => c * a + under[i] * (1 - a));
  const lum = rgb => rgb.map(c => (c /= 255) <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
  const out = [];
  const measure = (el, css, text, faint) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    // .hex holds an emoji, which has its own colours.
    if (el.closest('script, style, option, .sr-only, .hex, [aria-hidden="true"], :disabled, [aria-disabled="true"]')) return;
    const up = [];
    for (let e = el; e; e = e.parentElement) up.unshift(getComputedStyle(e));
    let under = [255, 255, 255], alpha = faint ? +css.opacity : 1;
    for (const c of up) { alpha *= +c.opacity; under = over(parse(c.backgroundColor), under); }
    const color = parse(css.color), ink = over([...color.slice(0, 3), color[3] * alpha], under);
    const [hi, lo] = [lum(ink), lum(under)].sort((a, b) => b - a);
    const size = parseFloat(css.fontSize), large = size >= 24 || (size >= 18.66 && +css.fontWeight >= 700);
    out.push({ what: `${el.tagName.toLowerCase()}.${el.className} "${text.slice(0, 24)}"`, ratio: (hi + .05) / (lo + .05), need: large ? 3 : 4.5, dimmed: faint || alpha < 1 });
  };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement, text = walk.currentNode.textContent.trim();
    if (text) measure(el, getComputedStyle(el), text, false);
  }
  for (const el of document.querySelectorAll(':placeholder-shown')) {
    if (el.placeholder.trim()) measure(el, getComputedStyle(el, '::placeholder'), `placeholder: ${el.placeholder}`, true);
  }
  return out;
}

// Honey is kept as it always was; its text below 4.5:1 is listed here.
const HONEY = [
  /hljs-deletion/, // red on red, 4.2
  /error|walkie-note/, // --error and --alert on the lighter panels, 4.0
];
const PAGES = {
  overview: { hash: '#/' },
  agent: { hash: '#/agent/stoat', ready: async page => {
    for (const part of ['.msg .md pre', '.msg .md table', '.msg .katex']) await page.locator(part).first().waitFor();
  } },
  'the "more" panel': { hash: '#/agent/stoat', ready: async page => {
    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    await page.locator('#agent-more-controls').waitFor();
  } },
  'the open terminal': { hash: '#/agent/stoat', ready: async page => {
    await page.locator('.agent-controls').getByRole('button', { name: 'terminal', exact: true }).click();
    await page.locator('.terminal-input input').waitFor();
  } },
  'a failed and a waiting message': { hash: '#/agent/stoat', ready: async page => {
    await page.route('**/owner/send', r => r.fulfill({ status: 409, json: { detail: { error: 'recipient offline' } } }));
    const box = page.locator('.thread .composer textarea').first();
    for (const text of ['the first', 'the second']) { await box.fill(text); await box.press('Enter'); }
    await page.locator('.msg .outbox-state.failed').waitFor();
    await page.locator('.msg', { hasText: 'the second' }).locator('.outbox-state').waitFor();
  } },
  walkie: { hash: '#/agent/stoat', setup: async page => {
    await page.addInitScript(stubs);
    await page.route('**/voice', r => r.fulfill({ json: { voices: ['eve'], default_voice: 'eve', max_text: 5000, max_audio_bytes: 10485760, stt: true, tts: true } }));
  }, ready: async page => {
    await page.getByRole('button', { name: 'Walkie-talkie mode' }).click();
    await page.locator('.walkie').waitFor();
  } },
  history: { hash: '#/tasks', ready: page => page.locator('.h-team').first().waitFor() },
  'the agent list': { hash: '#/tasks', ready: async page => {
    await page.locator('.h-agentbutton').click();
    await page.locator('.h-agentrow').first().waitFor();
  } },
  'the agent switcher': { hash: '#/', ready: async page => {
    await page.keyboard.press('Control+KeyK');
    await page.locator('.quick-switch-option').first().waitFor();
  } },
  shortcuts: { hash: '#/', ready: page => page.locator('.shortcuts-button').click() },
  settings: { hash: '#/', low: true, ready: page => page.locator('.settings-button').click() },
  // Texts that take a fault or a full board to see, put on the page by hand.
  'errors and mentions': { hash: '#/', ready: page => page.evaluate(() => {
    const box = document.createElement('div');
    box.innerHTML = `<div class="tcard"><span class="board-mention">@stoat mention</span> <span class="task-action-error">task error</span>
      <span class="blocked-tag">blocked</span> <span class="agent-error">agent error</span></div>
      <p class="walkie-note">walkie error</p><p class="board-error">board error</p>`;
    document.querySelector('.stage').prepend(box);
  }) },
};
for (const [name, { hash, low, setup, ready }] of Object.entries(PAGES)) {
  test(`text is readable in every theme: ${name}`, async () => {
    const bad = await Promise.all(THEMES.map(async theme => {
      const { page, errors } = await open(theme, hash, { low, setup });
      try {
        await ready?.(page);
        const all = await page.evaluate(texts);
        assert.ok(all.length > 20, `${theme}: ${all.length} texts`);
        assert.deepEqual(errors, []);
        // Text dimmed on purpose (a done task, a zero, a placeholder) needs 3:1.
        return all.filter(t => t.ratio < (t.dimmed ? 3 : t.need))
          .filter(t => theme !== 'honey' || !(t.dimmed || HONEY.some(known => known.test(t.what))))
          .map(t => `${theme} ${t.ratio.toFixed(2)} ${t.dimmed ? '(dimmed) ' : ''}${t.what}`);
      } finally { await page.close(); }
    }));
    assert.deepEqual([...new Set(bad.flat())], []);
  });
}

// The hive is a canvas: its texts are not on the page. The same colours, as
// hive.js draws them on its background.
test('the text colours of the hive are readable in every theme', async () => {
  const { page } = await open('honey');
  try {
    const machines = Array.from({ length: 200 }, (_, i) => machineColor(`machine-${i}`));
    const bad = await page.evaluate(({ themes, own }) => {
      const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const parse = color => { canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = rgb => rgb.map(c => (c /= 255) <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
      const out = [];
      for (const theme of themes) {
        document.documentElement.dataset.theme = theme;
        const css = getComputedStyle(document.documentElement), get = name => css.getPropertyValue(`--${name}`).trim();
        const tint = parseFloat(get('tint')) / 100, text = parse(get('text')), under = lum(parse(get('bg-2')));
        const check = (what, rgb) => {
          const [hi, lo] = [lum(rgb), under].sort((a, b) => b - a), ratio = (hi + .05) / (lo + .05);
          if (ratio < 4.5) out.push(`${theme} ${what} ${ratio.toFixed(2)}`);
        };
        for (const name of ['accent', 'ok', 'alert', 'error', 'state-attention', 'text', 'text-dim']) check(name, parse(get(name)));
        for (const color of own) check(color, parse(color).map((c, i) => c + (text[i] - c) * tint));
        for (let hue = 0; hue < 360; hue += 10) check(`team ${hue}`, parse(`hsl(${hue} 45% ${get('team-light')})`));
      }
      return out;
    }, { themes: THEMES, own: [...new Set([...machines, ...Object.values(HARNESSES).map(h => h.color)])] });
    // Honey is kept as it always was: blue and red team names, and its error red.
    assert.deepEqual(bad.filter(b => !/^honey (team|error)/.test(b)), []);
  } finally { await page.close(); }
});

test('the state dots, and ok and errors in Green and Red, stand out, also for red-green colour blindness', async () => {
  const { page } = await open('honey');
  try {
    const bad = await page.evaluate(themes => {
      const MIX = { all: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], // Machado 2009, full protanopia and deuteranopia
        protan: [[.152286, 1.052583, -.204868], [.114503, .786281, .099216], [-.003882, -.048116, 1.051998]],
        deutan: [[.367322, .860646, -.227968], [.280085, .672501, .047413], [-.01182, .04294, .968881]] };
      const linear = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
      const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
      const lum = hex => dot(linear(hex), [.2126, .7152, .0722]);
      const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05); };
      const oklab = (hex, mix) => {
        const rgb = mix.map(row => Math.min(1, Math.max(0, dot(row, linear(hex)))));
        const lms = [[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]].map(row => Math.cbrt(dot(row, rgb)));
        return [[.2104542553, .793617785, -.0040720468], [1.9779984951, -2.428592205, .4505937099], [.0259040371, .7827717662, -.808675766]].map(row => dot(row, lms));
      };
      const near = (a, b, mix) => { const [x, y] = [oklab(a, mix), oklab(b, mix)]; return 100 * Math.hypot(...x.map((v, i) => v - y[i])); };
      const out = [], names = ['working', 'attention', 'idle', 'stopped'];
      for (const theme of themes) {
        document.documentElement.dataset.theme = theme;
        const css = getComputedStyle(document.documentElement), color = name => css.getPropertyValue(`--${name}`).trim();
        // In Green, "ok" is not the green of the buttons; in Red, an error is not their red.
        const own = { green: ['ok', 'state-attention'], red: ['alert', 'error', 'ok', 'state-attention'] }[theme] || [];
        for (const name of own) for (const [eyes, mix] of Object.entries(MIX)) {
          const apart = near(color('accent'), color(name), mix);
          if (apart < 10) out.push(`${theme}, ${eyes}: the accent and ${name} ${apart.toFixed(1)}`);
        }
        for (const a of names) {
          for (const under of ['bg', 'bg-2', 'panel']) if (contrast(color(`dot-${a}`), color(under)) < 3) out.push(`${theme}: ${a} on ${under}`);
          for (const b of names.slice(names.indexOf(a) + 1)) for (const [eyes, mix] of Object.entries(MIX)) {
            const apart = near(color(`dot-${a}`), color(`dot-${b}`), mix);
            // Honey is kept as it always was: 12 for all eyes, less for red-green blindness.
            if (apart < 10 && !(theme === 'honey' && eyes !== 'all')) out.push(`${theme}, ${eyes}: ${a} and ${b} ${apart.toFixed(1)}`);
          }
        }
      }
      return out;
    }, THEMES);
    assert.deepEqual(bad, []);
  } finally { await page.close(); }
});

test('choosing a theme colours the page at once, and a reload and other tabs follow', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }), errors = [];
  const tab = async () => {
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await mock(page);
    await page.goto(base + '#/');
    await page.locator('.settings-button').waitFor();
    return page;
  };
  try {
    const page = await tab(), other = await tab();
    assert.deepEqual(await shown(page), { theme: 'honey', bg: '#16120c', scheme: 'dark', bar: '#16120c' });
    await page.locator('.settings-button').click();
    for (const { key, label, bar } of [...LIST].reverse()) {
      await page.getByRole('radio', { name: label }).check();
      const now = { theme: key, bg: bar, scheme: key === 'solarized-light' ? 'light' : 'dark', bar };
      assert.deepEqual(await shown(page), now);
      await other.waitForFunction(t => document.documentElement.dataset.theme === t, key);
      assert.deepEqual(await shown(other), now);
    }
    await page.getByRole('radio', { name: 'Blue' }).check();
    await page.keyboard.press('Escape');
    await page.locator('dialog.settings').waitFor({ state: 'detached' });
    await page.reload();
    await page.locator('.settings-button').click();
    assert.equal(await page.getByRole('radio', { name: 'Blue' }).isChecked(), true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('the theme is there before the page\'s script runs', async () => {
  for (const { key, bar } of LIST) {
    const { page } = await openPage(browser);
    try {
      await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, key]);
      await page.route(/\.js(\?.*)?$/, r => r.abort()); // only the inline script
      await page.goto(base, { waitUntil: 'commit' });
      await page.waitForFunction(b => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() === b, bar);
      assert.equal((await shown(page)).bar, bar);
    } finally { await page.close(); }
  }
});

test('an unknown name gives Honey, and blocked storage still colours this tab', async () => {
  const unknown = await open('honeydew'), blocked = await openPage(browser);
  try {
    assert.equal((await shown(unknown.page)).theme, 'honey');
    await blocked.page.addInitScript(() => {
      Storage.prototype.setItem = Storage.prototype.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
    });
    await mock(blocked.page);
    await blocked.page.goto(base + '#/');
    await blocked.page.locator('.settings-button').click();
    await blocked.page.getByRole('radio', { name: 'Graphite' }).check();
    assert.equal((await shown(blocked.page)).theme, 'graphite');
    assert.deepEqual([...unknown.errors, ...blocked.errors], []);
  } finally { await unknown.page.close(); await blocked.page.close(); }
});

test('on a phone the settings take no extra header row and the dialog fits', async () => {
  const { page, errors } = await open(null, '#/', { width: 390 });
  try {
    const rows = () => page.evaluate(() => new Set([...document.querySelectorAll('header.top .right > *')]
      .filter(e => e.getBoundingClientRect().width).map(e => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2 / 20); })).size);
    const height = () => page.locator('header.top').evaluate(e => e.getBoundingClientRect().height);
    const before = [await height(), await rows()];
    await page.locator('.settings-button').click();
    const box = await page.locator('dialog.settings').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 900, JSON.stringify(box));
    const small = await page.locator('dialog.settings label').evaluateAll(all => all.map(e => e.getBoundingClientRect().height).filter(h => h < 44));
    assert.deepEqual(small, []);
    await page.getByRole('button', { name: 'done', exact: true }).click();
    await setLowData(page, true);
    assert.match(await page.locator('.settings-button').innerText(), /low data/);
    assert.deepEqual([await height(), await rows()], before, 'the longer label adds no row');
    await fit(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
