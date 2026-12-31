// Phone and tablet layout, touch, and the desktop frame around it.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names, file, image } from './fixtures/mobile-state.js';
import { openMocked, fit } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const setup = (width, height, touch = true) => openMocked(browser, width, height, touch);

for (const [width, height] of [[320,568],[390,844],[430,932],[768,1024],[820,1180],[1024,768]]) {
  test(`phone/tablet ${width}x${height}: overview, chat, long names, history fit`, async () => {
    const { page, errors } = await setup(width, height);
    try {
      for (const hash of ['#/', '#/agent/stoat', `#/agent/${names[1]}`, '#/tasks']) {
        await page.goto(base + hash);
        await page.waitForSelector('.stage');
        await fit(page);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('mobile attachments, message actions, and conversation controls stay usable', async () => {
  const { page, errors } = await setup(390,844);
  const sent = [];
  await page.route('**/attachments', r => r.fulfill({json:{name:r.request().headers()['x-attachment-filename']?.endsWith('.png') ? image : file}}));
  await page.route('**/send', async r => {
    sent.push(r.request().postDataJSON());
    await r.fulfill({json:{ok:true,status:'delivered',message_id:3}});
  });
  try {
    await page.goto(base+'#/agent/stoat');
    const composer = page.locator('.thread .composer').first();
    await composer.locator('input[type=file]').setInputFiles({name:'review.txt',mimeType:'text/plain',buffer:Buffer.from('mobile review')});
    await composer.getByRole('button',{name:/Remove/}).waitFor();
    await fit(page);
    await composer.getByRole('button',{name:/Remove/}).tap();
    assert.equal(await composer.locator('.compose-image').count(),0);
    await composer.locator('input[type=file]').setInputFiles({name:'review.txt',mimeType:'text/plain',buffer:Buffer.from('mobile review')});
    await composer.getByRole('button',{name:/Remove/}).waitFor();
    await composer.locator('textarea').fill('Verified the mobile dashboard.');
    await composer.getByRole('button',{name:'send',exact:true}).tap();
    await page.waitForTimeout(100);
    assert.equal(sent.length,1); assert.deepEqual(sent[0].attachments,[file]);
    assert.equal(sent[0].recipient,'stoat');
    const toggle=page.locator('.thread-toggle').first();
    await toggle.tap(); assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.tap(); assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    await fit(page);
    await page.goto(base);
    await page.getByRole('button',{name:'+ task',exact:true}).tap();
    const taskComposer = page.locator('.task-composer');
    await taskComposer.locator('input[type=file]').setInputFiles({name:'layout.png',mimeType:'image/png',buffer:Buffer.from('mock image bytes')});
    await taskComposer.getByRole('button',{name:'Remove Image'}).waitFor();
    await fit(page);
    await taskComposer.getByRole('button',{name:'Remove Image'}).tap();
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});
test('turning the screen keeps the overview and the sidebar in order', async () => {
  const {page, errors} = await setup(1001,900,false);
  try {
    await page.goto(base);
    await page.waitForSelector('.comb-cell');
    await page.getByRole('button',{name:'Hide agents'}).click();
    for (const [width, height] of [[390,844],[1440,900]]) {
      await page.setViewportSize({width,height});
      await page.locator('#agent-sidebar').waitFor({state:'hidden'});
      assert.equal(await page.locator('.roster-toggle').isVisible(),true);
      // On the phone the overview has the sidebar's list in place of the hive.
      await page.locator('#overview-agents').waitFor({state:width<1000?'visible':'detached'});
      assert.equal(await page.locator('.comb').count()>0,width>1000);
      if (width<1000) continue;
      // The cells follow the room there is.
      await page.waitForFunction(() => { const comb=document.querySelector('.comb-cells').getBoundingClientRect(); return [...document.querySelectorAll('.comb-cells')[0].children].every(c=>c.getBoundingClientRect().right<=comb.right+1); });
    }
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});
test('home-screen app gets a reload button; a browser tab does not', async () => {
  const { page, errors } = await setup(390, 844);
  try {
    await page.goto(base);
    await page.waitForSelector('.stage');
    assert.equal(await page.locator('header.top .reload').count(), 0);
    // iOS marks a page opened from the home screen with navigator.standalone.
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.reload();
    await page.waitForSelector('.stage');
    await fit(page);
    await page.evaluate(() => { window.beforeReload = true; });
    await page.locator('header.top .reload').click();
    await page.waitForSelector('.stage');
    assert.equal(await page.evaluate(() => window.beforeReload), undefined);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const [width, height] of [[320,568], [390,844], [430,932], [844,390]]) {
  test(`mobile focused chat gives messages most of the screen at ${width}x${height}`, async () => {
    const { page, state, errors } = await setup(width, height);
    state.messages.push({ id: 3, sender: names[1], recipient: 'owner', content: 'A long agent handle should leave room for messages.', ts: state.now, status: 'delivered' });
    try {
      await page.goto(base + `#/agent/${names[1]}`);
      await page.getByRole('button', { name: 'Focus conversation', exact: true }).first().tap();
      const chat = page.locator('.thread.focused');
      const history = await chat.locator('.msgs').boundingBox();
      const header = await chat.locator('.thread-head').boundingBox();
      const composer = await chat.locator('.composer').boundingBox();
      assert.ok(history.height > height * (width > height ? .7 : .75), `history only ${history.height}/${height}px`);
      assert.ok(header.height <= 56, `header takes ${header.height}px`);
      assert.ok(composer.height <= 80, `empty composer takes ${composer.height}px`);
      assert.ok(Math.abs(composer.y + composer.height - height) <= 1);
      assert.equal(await chat.locator('.composer .context').count(), 0);
      assert.equal(await chat.getByRole('button', {name:'+ attach files', exact:true}).isVisible(), false);
      assert.equal(await chat.locator('.focus-key-hint').isVisible(), false);
      assert.equal(await chat.locator('.composer textarea').evaluate(e => document.activeElement === e), false);
      const overflow = await chat.evaluate(e => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight);
      assert.equal(overflow, false);
      for (let i = 0; i < 5; i++) await chat.getByRole('button', {name:'Larger text'}).tap();
      await chat.locator('textarea').fill('Hi');
      const input = await chat.locator('textarea').evaluate(e => ({
        font: getComputedStyle(e).fontSize, height: e.clientHeight, content: e.scrollHeight,
      }));
      assert.equal(input.font, '26px');
      assert.ok(input.content <= input.height + 1, 'large text is clipped inside the composer');
      await chat.getByRole('button', { name: 'Close focused conversation' }).tap();
      assert.equal(await page.locator('.thread.focused').count(), 0);
      assert.equal(await page.locator('.thread .composer .context').count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('focused mobile chat keeps attachments, drafts and send accessible', async () => {
  const { page, errors } = await setup(390,844);
  const sent = [];
  await page.route('**/attachments', r => r.fulfill({json:{name:file}}));
  await page.route('**/owner/send', async r => {
    sent.push(r.request().postDataJSON());
    await r.fulfill({json:{ok:true,status:'delivered',message_id:3}});
  });
  try {
    await page.goto(base + '#/agent/stoat');
    const draft = page.locator('.thread .composer textarea').first();
    await draft.fill('Keep this draft when focusing.');
    await page.getByRole('button', {name:'Focus conversation', exact:true}).first().tap();
    const chat = page.locator('.thread.focused');
    const composer = chat.locator('.composer');
    assert.equal(await composer.locator('textarea').inputValue(), 'Keep this draft when focusing.');
    const options = composer.getByRole('button', {name:'Message options'});
    await options.tap();
    assert.equal(await options.getAttribute('aria-expanded'), 'true');
    assert.equal(await composer.getByRole('button', {name:'+ attach files', exact:true}).isVisible(), true);
    assert.equal(await composer.getByRole('textbox', {name:'Optional context tag'}).count(), 0);
    await composer.locator('input[type=file]').setInputFiles({name:'review.txt',mimeType:'text/plain',buffer:Buffer.from('chat layout')});
    await composer.getByRole('button', {name:/Remove/}).waitFor();
    await options.tap();
    assert.equal(await composer.getByRole('button', {name:/Remove/}).isVisible(), true);
    await composer.getByRole('button', {name:'send', exact:true}).tap();
    await composer.getByRole('status').filter({hasText:'delivered'}).waitFor();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].content, 'Keep this draft when focusing.');
    assert.equal('context' in sent[0], false);
    assert.deepEqual(sent[0].attachments, [file]);
    assert.equal(await composer.locator('textarea').inputValue(), '');
    assert.equal(await options.getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('mobile focused composer follows a resized and panned visual viewport', async () => {
  const { page, errors } = await setup(390,844);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByRole('button', {name:'Focus conversation', exact:true}).first().tap();
    await page.locator('.thread.focused textarea').fill('Typing with the keyboard open');
    // Model the viewport events iOS emits when its software keyboard opens.
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, 'height', {configurable:true, value:420});
      Object.defineProperty(visualViewport, 'offsetTop', {configurable:true, value:24});
      visualViewport.dispatchEvent(new Event('resize'));
      visualViewport.dispatchEvent(new Event('scroll'));
    });
    const chat = await page.locator('.thread.focused').boundingBox();
    const composer = await page.locator('.thread.focused .composer').boundingBox();
    assert.equal(chat.y, 0); // it does not follow the push (whole-window.js)
    assert.equal(chat.height, 420);
    assert.ok(Math.abs(composer.y + composer.height - 420) <= 1);
    assert.ok((await page.locator('.thread.focused .msgs').boundingBox()).height > 250);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('desktop: the roster runs to the top and the header stops at its edge', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.roster-drawer.is-open');
    const roster = await page.locator('.roster-drawer').boundingBox();
    const header = await page.locator('header.top').boundingBox();
    assert.ok(roster.y <= 1);
    assert.ok(header.x + header.width <= roster.x + 1);
    // Keep the sidebar control in the header while the drawer is open and closed.
    const toggle = page.locator('.roster-toggle');
    assert.equal(await toggle.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Hide agents' }).click();
    await page.waitForSelector('.roster-toggle[aria-expanded="false"]');
    assert.equal(await toggle.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await toggle.click();
    await page.waitForSelector('.roster-drawer.is-open');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('desktop: the header sidebar toggle does not overlap conversation controls', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread-focus-toggle');
    const toggle = page.locator('.roster-toggle');
    const controls = page.locator('.thread-focus-toggle, .thread-focus[aria-label="Search conversation"]');
    const toggleBox = await toggle.boundingBox();
    const controlBoxes = await controls.evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()));
    for (const control of controlBoxes) {
      const overlaps = !(toggleBox.x + toggleBox.width <= control.x || control.x + control.width <= toggleBox.x
        || toggleBox.y + toggleBox.height <= control.y || control.y + control.height <= toggleBox.y);
      assert.equal(overlaps, false, '.roster-toggle overlaps a conversation control');
    }
    // The header button is in flow, not fixed, so it stays left of the sidebar.
    const header = await page.locator('header.top').boundingBox();
    assert.ok(toggleBox.x >= header.x && toggleBox.x + toggleBox.width <= header.x + header.width);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('phone: the sidebar slides over the page and closes by tap, swipe, link and Escape', async () => {
  const { page, errors } = await setup(390, 844);
  // The desktop choice to keep the sidebar open must not open it on a phone.
  await page.addInitScript(() => localStorage.setItem('swarm-roster-open', 'true'));
  try {
    await page.goto(base + '#/agent/stoat');
    const toggle = page.locator('.roster-toggle');
    const drawer = page.locator('#agent-sidebar');
    await toggle.waitFor();
    const open = () => page.waitForFunction(() => {
      const d = document.querySelector('#agent-sidebar.is-open');
      return d && Math.round(d.getBoundingClientRect().right) === innerWidth;
    });
    const closed = () => page.waitForFunction(() =>
      document.querySelector('#agent-sidebar').getBoundingClientRect().left >= innerWidth);
    assert.equal(await drawer.isVisible(), false);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.ok((await toggle.boundingBox()).height >= 44);

    await toggle.tap();
    await open();
    // It lies over the page: the page keeps its width and cannot be used.
    const box = await drawer.boundingBox();
    assert.ok(box.x > 0 && box.width <= 400 && box.y === 0 && box.height === 844);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.equal(await page.locator('.main-col').evaluate(e => e.inert), true);
    assert.equal(await drawer.evaluate(e => e.inert), false);
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Hide agents');
    const hide = await page.getByRole('button', { name: 'Hide agents' }).boundingBox();
    assert.ok(hide.x + hide.width <= 390 && hide.height >= 44);

    // A tap beside the drawer closes it and returns to the button.
    await page.touchscreen.tap(box.x / 2, 400);
    await closed();
    assert.equal(await page.locator('.main-col').evaluate(e => e.inert), false);
    assert.equal(await drawer.evaluate(e => e.inert), true);
    assert.equal(await page.locator('.roster-backdrop').count(), 0);
    await page.waitForFunction(() => document.activeElement === document.querySelector('.roster-toggle'));

    // A swipe to the right closes it; a swipe down only scrolls.
    const swipe = (dx, dy) => drawer.evaluate((el, [dx, dy]) => {
      const at = (type, x, y) => {
        const touch = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
        el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true,
          touches: type === 'touchend' ? [] : [touch], changedTouches: [touch] }));
      };
      at('touchstart', 150, 300); at('touchend', 150 + dx, 300 + dy);
    }, [dx, dy]);
    await toggle.tap();
    await open();
    await swipe(10, 200);
    await page.waitForTimeout(300);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await swipe(120, 10);
    await closed();

    // A link in the drawer opens that page and closes the drawer.
    await toggle.tap();
    await open();
    await drawer.locator('.team-mate[href="#/agent/ferret"]').tap();
    await page.waitForFunction(() => location.hash === '#/agent/ferret');
    await closed();

    // So does a link to the page already open. The contents stay while it slides out.
    await toggle.tap();
    await open();
    assert.equal(await drawer.locator('.team-bees-queen').first().evaluate(e => e.scrollWidth <= e.clientWidth), true);
    assert.equal(await drawer.locator('.team-bees-name').first().evaluate(e => e.scrollWidth <= e.clientWidth), true);
    await drawer.locator('.team-mate[href="#/agent/ferret"]').tap();
    assert.equal(await drawer.locator('.agents-panel').count(), 1);
    await closed();
    await drawer.locator('.agents-panel').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => location.hash), '#/agent/ferret');

    // A swipe to the right that starts beside the drawer closes it too.
    await toggle.tap();
    await open();
    await page.locator('.roster-backdrop').evaluate(el => {
      const at = (type, x) => {
        const touch = new Touch({ identifier: 4, target: el, clientX: x, clientY: 300 });
        el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true,
          touches: type === 'touchend' ? [] : [touch], changedTouches: [touch] }));
      };
      at('touchstart', 20); at('touchend', 110);
    });
    await closed();

    // Escape closes it, and it stays closed after a reload.
    await toggle.tap();
    await open();
    await page.keyboard.press('Escape');
    await closed();
    await toggle.tap();
    await open();
    await page.reload();
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => localStorage.getItem('swarm-roster-open')), 'true');
    await fit(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('phone agent header uses the full width and keeps its details whole', async () => {
  const { page, state, errors } = await setup(390, 844);
  state.supervisor = { user_id: 'stoat', objective: '', since: state.now, cursor: 0 };
  state.recipients[0].activity = { status: 'working', context: { percent: 58.8, window: null } };
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.fhead .meta');
    const layout = await page.evaluate(() => {
      const box = s => document.querySelector(s).getBoundingClientRect();
      const bee = box('.fhead .agent-bee'), meta = box('.fhead .meta'), head = box('.fhead');
      const items = [...document.querySelectorAll('.fhead .meta-item')].map(e => {
        // An item that wraps is taller than its tallest part on one line.
        const line = parseFloat(getComputedStyle(e).lineHeight) || 20;
        const part = Math.max(line, ...[...e.children].map(c => c.getBoundingClientRect().height));
        return { text: e.textContent.trim(), tall: e.getBoundingClientRect().height > part * 1.4 };
      });
      const top = s => box(s).top, mid = s => { const r = box(s); return r.top + r.height / 2; };
      return {
        metaLeft: meta.left - head.left, metaBelowBee: meta.top >= bee.bottom - 1,
        items, metaText: document.querySelector('.fhead .meta').textContent,
        reloadRow: Math.abs(mid('header.top .reload') - mid('header.top .live')) < 12,
        pinLine: box('.supervisor-pin-line').left, pinLabel: box('.supervisor-pin-label').left,
        pinLineTop: top('.supervisor-pin-line'), pinLabelTop: top('.supervisor-pin-label'),
      };
    });
    assert.ok(layout.metaLeft <= 1, `details start ${layout.metaLeft}px in from the header`);
    assert.ok(layout.metaBelowBee, 'details sit beside the bee instead of under it');
    assert.deepEqual(layout.items.filter(i => i.tall).map(i => i.text), [], 'a detail broke across lines');
    assert.doesNotMatch(layout.metaText, /✎\s*·/, 'a separator trails the model pencil');
    assert.ok(layout.reloadRow, 'reload is not on the watching row');
    assert.ok(Math.abs(layout.pinLine - layout.pinLabel) <= 1 && layout.pinLineTop > layout.pinLabelTop,
      'the supervisor status line is not under its label');
    await fit(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
