// iOS zooms the page into a text field below 16px, and does not zoom back. This
// opens each view and each form on touch screens and measures every field.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { openMocked, sidebar } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

const FIELDS = 'input:not([type=checkbox], [type=radio], [type=file]), select, textarea, [contenteditable]';
const sizes = page => page.evaluate(FIELDS => [...document.querySelectorAll(FIELDS)].map(e =>
  [e.getAttribute('aria-label') || e.title || e.placeholder || e.name || e.className, parseFloat(getComputedStyle(e).fontSize)]), FIELDS);
const press = name => page => page.locator(`:is(button, summary):is([title^="${name}"], [aria-label^="${name}"], :text-is("${name}"))`).first().click();
// The view, what to press there, and a field that must be there then.
const PLACES = [
  ['#/', sidebar, /^harness$/],
  ['#/', press('Create task for agent-swarm'), /^Task assignee$/],
  ['#/', press('Manage team agent-swarm'), /^Queen of agent-swarm$/],
  ['#/', press('Switch agents'), /^Find agent$/],
  ['#/', press('Switch teams'), /^Find team$/],
  ['#/', press('Theme, bees'), null],
  ['#/', press("Open smew's terminal"), null],
  ['#/chats', null, /^Search your conversations$/],
  ['#/chats', press('between agents'), /./],
  ['#/tasks', null, /^Find an agent$/],
  ['#/tasks', press('Open task #73'), /^Who gets this comment$/],
  ['#/board?team=1', null, /^Assign task #73$/],
  ['#/board?team=1', press('complete task'), /^Verification note/],
  ['#/agent/stoat', null, /^Type into stoat's terminal$/],
  ['#/agent/stoat', press('Search conversation'), /^Search conversation history$/],
  ['#/agent/stoat', press("Switch this agent's model"), /^Model for stoat$/],
  ['#/agent/stoat', press('Reply to message 2'), /^Message stoat/],
];
// Forms that need more from the hub to show: the same classes, with a field inside.
const FORMS = ['idle-compact-settings', 'owner-note', 'shell', 'switch-harness-dialog', 'text-form', 'text-field', 'composer', 'voice-pick', 'terminal-input', 'fhead'];

for (const [width, height] of [[393, 852], [820, 1180], [1366, 1024]]) {
  test(`every text field has at least 16px on a touch screen: ${width}`, async () => {
    const seen = new Map();
    await Promise.all(PLACES.map(async ([hash, act, field]) => {
      const { page, state } = await openMocked(browser, width, height);
      state.tasks[0].team_id = 1;
      try {
        await page.goto(base + hash);
        await page.locator('nav.views').waitFor();
        await act?.(page);
        const names = async () => (await sizes(page)).map(([name]) => name);
        if (field) for (let i = 0; !(await names()).some(n => field.test(n)); i++) {
          assert.ok(i < 50, `${hash}: no field ${field}; there are ${await names()}`);
          await page.waitForTimeout(100);
        }
        if (!act && hash === '#/chats') await page.evaluate(FORMS => FORMS.forEach(form => {
          const box = document.createElement('div');
          box.className = form;
          for (const field of ['input type=text', 'input type=number', 'textarea', 'select']) box.innerHTML += `<${field} name="${form} ${field}"></${field.split(' ')[0]}>`;
          document.querySelector('.stage').append(box);
        }), FORMS);
        // Larger text makes no card wider than its column.
        assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.col .tcard')].filter(e =>
          e.getBoundingClientRect().right > e.closest('.col').getBoundingClientRect().right).map(e => `${e.offsetWidth} in ${e.closest('.col').offsetWidth}`)), [], hash);
        for (const [name, size] of await sizes(page)) seen.set(name, Math.min(size, seen.get(name) ?? size));
      } finally { await page.close(); }
    }));
    assert.deepEqual([...seen].filter(([, size]) => size < 16), []);
    assert.ok(seen.size > 60, [...seen.keys()].join(', '));
  });
}

test('with a mouse and a wide window the fields keep their own size, and zooming stays allowed', async () => {
  const { page } = await openMocked(browser, 1366, 1024, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.thread .composer textarea').waitFor();
    const all = Object.fromEntries(await sizes(page));
    assert.equal(all['Find agent'], 14);
    assert.equal(all['Message stoat as owner'], 14);
    assert.doesNotMatch(await page.locator('meta[name=viewport]').getAttribute('content'), /maximum-scale|user-scalable/);
  } finally { await page.close(); }
});
