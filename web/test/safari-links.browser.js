// Outside links in Buzz opened from an iPhone's Home Screen icon (#1028).
// Whether iOS then shows Safari can only be tried on a phone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

const NEWS = 'https://example.com/news?a=1&b=%20x#part';
// `standalone` as iOS sets it: true from the icon, false in Safari, absent elsewhere.
async function open(standalone, touch = true) {
  const { page, errors } = await openPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: touch, isMobile: touch });
  await page.addInitScript(v => { if (v !== null) Object.defineProperty(navigator, 'standalone', { value: v }); }, standalone);
  const state = fixture();
  state.messages[0].content = `[news](${NEWS}) and [plain](http://example.com/plain) and task #73`;
  await mock(page, state);
  // Every address the page itself goes to, without going there.
  const went = [];
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Page.enable');
  devtools.on('Page.frameRequestedNavigation', e => went.push(e.url));
  await page.context().route('**://example.com/**', r => r.fulfill({ status: 204 }));
  await page.goto(`${base}#/agent/stoat`);
  await page.getByRole('link', { name: 'news' }).waitFor();
  return { page, errors, went };
}
const tap = (page, name) => page.getByRole('link', { name, exact: true }).click();

test('from the Home Screen icon an outside link asks for Safari, and opens as before if nothing happens', async () => {
  const { page, errors, went } = await open(true);
  try {
    await tap(page, 'news');
    await page.waitForTimeout(500);
    assert.deepEqual(went, [`x-safari-${NEWS}`]);
    assert.equal(await page.getByRole('link', { name: 'news' }).getAttribute('href'), NEWS); // for a long press
    await page.waitForTimeout(1500);
    assert.deepEqual(went, [`x-safari-${NEWS}`, NEWS]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('once Safari comes to the front the normal address does not open too', async () => {
  for (const sign of ['blur', 'pagehide']) {
    const { page, went } = await open(true);
    try {
      await tap(page, 'news');
      await page.evaluate(name => dispatchEvent(new Event(name)), sign);
      await page.waitForTimeout(2000);
      assert.deepEqual(went, [`x-safari-${NEWS}`], sign);
    } finally { await page.close(); }
  }
});
test('links stay as they are elsewhere, and for http and Buzz\'s own pages', async () => {
  for (const [standalone, touch, name] of [[false, true, 'news'], [null, true, 'news'], [null, false, 'news'], [true, false, 'news'], [true, true, 'plain']]) {
    const { page, went } = await open(standalone, touch);
    try {
      const popup = page.waitForEvent('popup');
      await tap(page, name);
      await popup;
      assert.deepEqual(went.filter(url => url.startsWith('x-')), [], `${standalone} ${touch} ${name}`);
    } finally { await page.close(); }
  }
  const { page, went } = await open(true);
  try {
    await tap(page, '#73');
    await page.locator('dialog[open]').waitFor();
    assert.deepEqual(went.filter(url => url.startsWith('x-')), []);
  } finally { await page.close(); }
});
