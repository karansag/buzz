// A chat in full screen and the shell on a phone: alone on the page, and as high
// as the window, whatever an iPhone says about its keyboard.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { now } from './fixtures/mobile-state.js';
import { openMocked, openTasks } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));

const HIGH = 852, KEYBOARD = 338;
async function open({ width = 393, height = HIGH, touch = true, shell = false } = {}) {
  const opened = await openMocked(browser, width, height, touch), { page, state } = opened;
  for (let i = 0; i < 20; i++) {
    state.tasks.push({ id: 700 + i, title: `Plant row ${i + 1}`, status: 'picked_up', assignee: 'stoat', comment_count: 0, attachments: [], depends_on: [], created_at: now, updated_at: now });
    state.messages.push({ id: 900 + i, ts: now - 600 + i, sender: i % 2 ? 'owner' : 'stoat', recipient: i % 2 ? 'stoat' : 'owner',
      content: `Row ${i} of the beans is watered. The soil was dry, so it got twice as much.`, status: 'delivered', attachments: [] });
  }
  if (shell) {
    state.shell = true;
    await page.route('**/api/shell', r => r.fulfill({ json: { running: true, cwd: '/home/ana', screen: 'ana$ ls\nbeans.txt' } }));
  }
  // An iPhone's keyboard: the test says what the browser reports, and when.
  await page.addInitScript(() => {
    const seen = { height: null, offsetTop: 0, push: 0, stuck: false };
    const height = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height').get;
    Object.defineProperty(visualViewport, 'height', { get: () => seen.height ?? height.call(visualViewport) });
    Object.defineProperty(visualViewport, 'offsetTop', { get: () => seen.offsetTop });
    Object.defineProperty(visualViewport, 'pageTop', { get: () => Math.max(seen.offsetTop, scrollY) });
    // `push`: what iOS adds to scrollY. The page put back to 0 ends both, unless they are `stuck`.
    const y = Object.getOwnPropertyDescriptor(window, 'scrollY').get, to = window.scrollTo;
    Object.defineProperty(window, 'scrollY', { get: () => seen.push || y.call(window) });
    window.back = 0;
    window.scrollTo = (...a) => {
      if (a[0] === 0 && a[1] === 0 && (seen.push || seen.offsetTop)) {
        back++;
        if (!seen.stuck) { seen.push = seen.offsetTop = 0; setTimeout(() => visualViewport.dispatchEvent(new Event('scroll'))); }
      }
      to.apply(window, a);
    };
    window.report = (next, event = true) => {
      Object.assign(seen, next);
      if (event) for (const type of ['resize', 'scroll']) visualViewport.dispatchEvent(new Event(type));
    };
  });
  await page.goto(base + (shell ? '#/shell' : '#/agent/stoat'));
  await page.locator(shell ? '.shell' : '.thread .composer').first().waitFor();
  return opened;
}
// Pressed in the page: Playwright's own press would scroll it first.
const enter = page => page.getByRole('button', { name: 'Focus conversation', exact: true }).first().evaluate(b => b.click());
const leave = page => page.getByRole('button', { name: 'Close focused conversation' }).tap();
const box = async (page, selector) => {
  const b = await page.locator(selector).first().boundingBox();
  return b && [Math.round(b.y), Math.round(b.y + b.height)];
};
const fills = async (page, part, field, [top, bottom], why) => {
  await page.waitForFunction(([part, top, bottom]) => {
    const b = document.querySelector(part).getBoundingClientRect();
    return Math.abs(b.top - top) < 1 && Math.abs(b.bottom - bottom) < 1;
  }, [part, top, bottom]).catch(() => {});
  assert.deepEqual(await box(page, part), [top, bottom], why);
  const [from, to] = await box(page, field);
  assert.ok(from >= top && to <= bottom, `${why}: the text field at ${from}-${to}`);
};

for (const [name, part, field, shell] of [['chat', '.thread.focused', '.thread.focused textarea', false], ['shell', '.shell', '.shell textarea', true]]) {
  const start = async () => { const opened = await open({ shell }); if (!shell) await enter(opened.page); return opened; };
  const type = async page => {
    await page.locator(field).tap();
    await page.evaluate(k => report({ height: innerHeight - k, offsetTop: 24 }), KEYBOARD);
    await fills(page, part, field, [0, HIGH - KEYBOARD], 'over the keyboard');
  };

  test(`${name}: only it is on the page, and nothing under it scrolls`, async () => {
    const { page, errors } = await start();
    try {
      await fills(page, part, field, [0, HIGH], 'full screen');
      const seen = await page.evaluate(part => {
        const el = document.querySelector(part);
        const others = [...document.body.querySelectorAll('*')].filter(e => e.id !== 'app' && !el.contains(e) && e.getClientRects().length);
        scrollTo(0, 5000);
        return { others: others.map(e => e.className || e.tagName), y: scrollY, more: document.documentElement.scrollHeight - innerHeight };
      }, part);
      assert.deepEqual(seen, { others: [], y: 0, more: 0 });
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
  test(`${name}: the whole window again when no event says that the keyboard closed`, async () => {
    const { page } = await start();
    try {
      await type(page);
      // The report stays small for good.
      await page.evaluate(() => document.activeElement.blur());
      await fills(page, part, field, [0, HIGH], 'the field has lost the cursor');
      await page.evaluate(() => report({ offsetTop: 60 }));
      await fills(page, part, field, [0, HIGH], 'an offset that stays');
    } finally { await page.close(); }
  });
  test(`${name}: a late report of the keyboard, or one without an event, is noticed`, async () => {
    const { page } = await start();
    try {
      await page.locator(field).tap();
      await page.waitForTimeout(150);
      await page.evaluate(k => report({ height: innerHeight - k }, false), KEYBOARD);
      await fills(page, part, field, [0, HIGH - KEYBOARD], 'no event when it opened');
      await page.evaluate(() => { document.activeElement.blur(); setTimeout(() => report({ height: null }), 500); });
      await fills(page, part, field, [0, HIGH], 'closed, late event');
    } finally { await page.close(); }
  });
  test(`${name}: measured anew when the phone turns or the page is shown again`, async () => {
    const { page } = await start();
    try {
      await type(page);
      await page.waitForTimeout(1100); // the last look after the press is over
      await page.evaluate(() => { report({ height: null, offsetTop: 0 }, false); dispatchEvent(new Event('pageshow')); });
      await fills(page, part, field, [0, HIGH], 'shown again');
      await page.setViewportSize({ width: 852, height: 393 });
      await fills(page, part, field, [0, 393], 'turned');
    } finally { await page.close(); }
  });
  test(`${name}: a small difference is no keyboard`, async () => {
    const { page } = await start();
    try {
      await page.locator(field).tap();
      await page.evaluate(() => report({ height: innerHeight - 30 }));
      await fills(page, part, field, [0, HIGH], 'a bar of the browser');
    } finally { await page.close(); }
  });
}

// iOS pushes the page up for the keyboard and says so in one number, in the
// other or in both. Each time: the head at the top, the text box on the keyboard.
for (const [name, part, field, shell] of [['chat', '.thread.focused', '.thread.focused .composer', false], ['shell', '.shell', '.shell form', true]])
  for (const [width, height, keys] of [[393, 852, 338], [834, 1194, 340], [1194, 834, 420], [1366, 1024, 450]])
    test(`${name}: the keyboard's push moves it nowhere, at ${width}x${height}`, async () => {
      const { page, errors } = await open({ width, height, shell });
      const over = async why => {
        await fills(page, part, field, [0, height - keys], why);
        if (!shell) assert.equal((await box(page, field))[1], height - keys, `${why}: directly on the keyboard`);
      };
      const shut = async why => {
        await page.evaluate(() => { document.activeElement.blur(); });
        await fills(page, part, field, [0, height], `${why}, closed`);
        await page.evaluate(() => report({ height: null, offsetTop: 0, push: 0, stuck: false }));
      };
      try {
        if (!shell) await enter(page);
        // First the owner's iPad (#1363): one push, in every number.
        for (const [why, pushed] of [['both', { offsetTop: keys, push: keys }], ['only offsetTop', { offsetTop: keys }], ['only scrollY', { push: keys }]]) {
          for (const stuck of [false, true]) {
            await page.locator(field).locator('textarea').tap();
            await page.evaluate(next => { back = 0; report(next); }, { height: height - keys, stuck, ...pushed });
            await over(why);
            assert.ok(await page.evaluate(() => back) > 0, `${why}: the page is put back`);
            // Stuck: the numbers stay as they are, also after the keyboard closed.
            await shut(`${why}${stuck ? ', stuck' : ''}`);
          }
          await page.locator(field).locator('textarea').tap();
          await page.waitForTimeout(120);
          await page.evaluate(next => { back = 0; report(next, false); }, { height: height - keys, ...pushed });
          await over(`${why}, late and without an event`);
          assert.ok(await page.evaluate(() => back) > 0);
          await shut(`${why}, late`);
        }
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });

test('chat: leaving full screen returns to the same place in the page', async () => {
  const { page, errors } = await open();
  try {
    await openTasks(page); // a long page
    await page.evaluate(() => scrollTo(0, 430));
    await page.waitForFunction(() => scrollY === 430);
    for (let i = 0; i < 2; i++) {
      await enter(page);
      await page.waitForFunction(() => scrollY === 0);
      await page.waitForTimeout(100); // the scroll that this made is reported
      await leave(page);
      await page.waitForFunction(() => scrollY === 430);
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('chat: a page that opens in full screen shows the agent when it is left', async () => {
  const { page } = await open();
  try {
    await enter(page);
    await page.reload();
    await page.locator('.thread.focused textarea').waitFor();
    await fills(page, '.thread.focused', '.thread.focused textarea', [0, HIGH], 'opened so');
    await leave(page);
    await page.waitForFunction(() => Math.abs(document.querySelector('.stage').getBoundingClientRect().top) <= 12);
  } finally { await page.close(); }
});
test('chat: a swipe at the end of the messages moves nothing else', async () => {
  const { page } = await open();
  try {
    await enter(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.synthesizeScrollGesture', { x: 190, y: 400, yDistance: -700, speed: 3000 });
    assert.equal(await page.evaluate(() => scrollY + visualViewport.pageTop), 0);
    await fills(page, '.thread.focused', '.thread.focused textarea', [0, HIGH], 'after the swipe');
    assert.equal(await page.locator('.thread.focused .msgs').evaluate(e => getComputedStyle(e).overscrollBehaviorY), 'contain');
  } finally { await page.close(); }
});
test('chat: a window for a new task opens over full screen, and closes to it', async () => {
  const { page, errors } = await open();
  try {
    await enter(page);
    await page.getByRole('button', { name: 'Create task for stoat' }).tap();
    const dialog = page.locator('dialog[open]');
    await dialog.waitFor();
    assert.ok((await dialog.boundingBox()).height > 100);
    // The phone moves the window up to the dialog's field: that stays so.
    const title = dialog.locator('input[type="text"], input:not([type]), textarea').first();
    await title.tap();
    await page.evaluate(() => {
      window.moved = [];
      window.scrollTo = (...to) => moved.push(to);
      report({ height: 514, offsetTop: 120 });
    });
    await page.waitForTimeout(1100);
    assert.ok(await title.evaluate(e => e === document.activeElement));
    assert.deepEqual(await page.evaluate(() => moved), []);
    await title.evaluate(e => e.blur());
    await page.evaluate(() => report({ height: null }));
    assert.deepEqual(await page.evaluate(() => moved[0]), [0, 0]);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await fills(page, '.thread.focused', '.thread.focused textarea', [0, HIGH], 'after the window');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('on a desktop the page stays behind the full chat, and in its place', async () => {
  const { page } = await open({ width: 1440, height: 900, touch: false });
  try {
    await openTasks(page);
    await page.evaluate(() => scrollTo(0, 120));
    await enter(page);
    assert.deepEqual(await box(page, '.thread.focused'), [24, 876]);
    assert.ok(await page.locator('.fhead').isVisible());
    assert.equal(await page.evaluate(() => scrollY), 120);
  } finally { await page.close(); }
});
