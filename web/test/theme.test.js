// The names in styles.css. An unknown var() gives no error: the colour is just gone.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { THEMES } from '../src/theme.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../styles.css');
const names = text => new Set([...text.matchAll(/(--[\w-]+)["'`]?\s*:/g)].map(m => m[1]));

test('every variable the page uses is defined', () => {
  const scripts = readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => read(`../src/${f}`)).join('\n');
  // Some are set by a script, in a style attribute or with setProperty.
  const defined = new Set([...names(css), ...names(scripts), ...[...scripts.matchAll(/setProperty\(\s*["'`](--[\w-]+)/g)].map(m => m[1])]);
  const used = [...(css + scripts).matchAll(/var\((--[\w-]+)/g)].map(m => m[1]);
  assert.ok(used.length > 500, `${used.length} uses`);
  assert.deepEqual([...new Set(used)].filter(name => !defined.has(name)), []);
});

test('portal.html sets the same themes and bar colours as theme.js', () => {
  const bars = Object.fromEntries([...read('../portal.html').match(/const bars = \{(.*?)\}/s)[1].matchAll(/"?([\w-]+)"?: "(#\w+)"/g)].map(m => [m[1], m[2]]));
  assert.deepEqual(bars, Object.fromEntries(THEMES.slice(1).map(t => [t.key, t.bar])));
  for (const { key, bar } of THEMES) {
    const block = css.match(new RegExp(`\\[data-theme="${key}"\\](?:,[^{]*)? \\{([^}]*)\\}`))[1];
    assert.equal(block.match(/--bg: (#\w+);/)[1], bar, key);
  }
});
