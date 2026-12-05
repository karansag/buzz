// State polling, notifications and the Mac app.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names, now } from './fixtures/mobile-state.js';
import { openMocked } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const setup = (width, height, touch = true) => openMocked(browser, width, height, touch);

test('inside the Mac app the page reports who needs attention', async () => {
  const { page, state, errors } = await setup(1280, 800, false);
  await page.addInitScript(() => {
    window.__calls = [];
    window.__TAURI__ = { core: { invoke: async (cmd, args) => { window.__calls.push([cmd, args.agents]); } } };
  });
  const waiting = () => state.recipients
    .filter(r => r.pane_alive && r.activity?.status === 'needs_attention').map(r => r.user_id).sort();
  try {
    await page.goto(base + '#/');
    await page.waitForFunction(() => window.__calls.length === 1);
    assert.ok(waiting().length > 0);
    assert.deepEqual(await page.evaluate(() => window.__calls), [['attention', waiting()]]);
    // Same list on the next poll: nothing new is sent.
    await page.waitForTimeout(2500);
    assert.equal(await page.evaluate(() => window.__calls.length), 1);
    state.recipients.find(r => r.activity?.status === 'working').activity.status = 'needs_attention';
    await page.waitForFunction(() => window.__calls.length === 2);
    assert.deepEqual((await page.evaluate(() => window.__calls))[1], ['attention', waiting()]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const stale of ['success', 'error']) {
  test(`dashboard polls skip overlap and ignore superseded ${stale} completions`, async () => {
    const {page,state,errors} = await setup(1440,900,false);
    let calls = 0, releaseOld, releaseNew, oldStarted, newStarted;
    const oldReady = new Promise(resolve => oldStarted = resolve);
    const newReady = new Promise(resolve => newStarted = resolve);
    const oldGate = new Promise(resolve => releaseOld = resolve);
    const newGate = new Promise(resolve => releaseNew = resolve);
    await page.route('**/agents/stoat/owner-note', async route => {
      state.recipients[0].owner_note = route.request().postDataJSON().text;
      await route.fulfill({json:{ok:true}});
    });
    await page.route('**/api/state', async route => {
      const number = ++calls;
      const snapshot = structuredClone(state);
      if (number === 2) {
        snapshot.recipients[0].summaries[0].text = 'STALE SNAPSHOT';
        oldStarted(); await oldGate;
        return route.fulfill({status:stale === 'error' ? 503 : 200,json:snapshot});
      }
      if (number === 3) {
        newStarted(); await newGate;
        snapshot.recipients[0].summaries[0].text = 'CURRENT SNAPSHOT';
        snapshot.messages.push({id:3,sender:'stoat',recipient:'owner',content:'fresh after queued refresh',ts:state.now,status:'delivered',attachments:[]});
      }
      if (stale === 'error' && number === 4)
        return route.fulfill({status:503,json:snapshot});
      if (stale === 'error' && number >= 5)
        snapshot.recipients[0].summaries[0].text = 'RECOVERED SNAPSHOT';
      await route.fulfill({json:snapshot});
    });
    try {
      await page.goto(base+'#/agent/stoat');
      await page.locator('.doing-box .now').filter({hasText:'Reviewing mobile'}).waitFor();
      await oldReady;
      // At least one more periodic tick occurs while request 2 is held.
      await page.waitForTimeout(2200);
      assert.equal(calls,2);
      await page.locator('.stage').getByRole('button',{name:'Add owner note for stoat'}).click();
      await page.locator('.stage .owner-note textarea').fill('refresh after mutation');
      await page.locator('.stage .owner-note').getByRole('button',{name:'save note'}).click();
      await page.locator('.stage .owner-note').getByRole('button',{name:'Add owner note for stoat'}).waitFor();
      assert.equal(calls,2); // mutation refresh coalesces, rather than overlaps
      releaseOld(); await newReady;
      assert.match(await page.locator('.doing-box .now').innerText(),/Reviewing mobile/);
      assert.equal(await page.locator('header.top .beacon.down').count(),0);
      releaseNew();
      await page.locator('.doing-box .now').filter({hasText:'CURRENT SNAPSHOT'}).waitFor();
      await page.locator('.msg.fresh[data-message-id="3"]').waitFor();
      assert.equal(calls,3);
      if (stale === 'error') {
        await page.locator('header.top .beacon.down').waitFor();
        await page.locator('.doing-box .now').filter({hasText:'RECOVERED SNAPSHOT'}).waitFor();
        assert.equal(await page.locator('header.top .beacon.down').count(),0);
      }
      assert.deepEqual(errors,[]);
    } finally { releaseOld(); releaseNew(); await page.close(); }
  });
}
test('a refresh queued at poll completion gets its own fresh snapshot', async () => {
  const {page,state,errors} = await setup(1440,900,false);
  let calls=0, noteRequested;
  const noteReady=new Promise(resolve => noteRequested=resolve);
  await page.exposeFunction('noteRequested',()=>noteRequested());
  await page.addInitScript(() => {
    const originalFetch=window.fetch.bind(window);
    window.fetch=(input,options)=> {
      if (String(input).endsWith('/agents/stoat/owner-note')) {
        return new Promise(resolve => {
          window.releaseNote=()=>resolve(new Response('{}',{status:200}));
          window.noteRequested();
        });
      }
      return originalFetch(input,options);
    };
    window.__TAURI__={core:{invoke:()=>{
      window.releaseNote?.();
      return Promise.resolve();
    }}};
  });
  await page.route('**/api/state',async route=>{
    const number=++calls;
    const snapshot=structuredClone(state);
    snapshot.recipients[0].summaries[0].text=`snapshot ${number}`;
    if(number===2) {
      await noteReady;
      // Changed attention invokes the bridge during snapshot application.
      // This settles the mutation before the poll's promise finalizer runs.
      snapshot.recipients[1].activity.status='idle';
    }
    if(number>=3) snapshot.recipients[0].owner_note='saved note';
    await route.fulfill({json:snapshot});
  });
  try {
    await page.goto(base+'#/agent/stoat');
    await page.locator('.doing-box .now').filter({hasText:'snapshot 1'}).waitFor();
    await page.locator('.stage').getByRole('button',{name:'Add owner note for stoat'}).click();
    await page.locator('.stage .owner-note textarea').fill('saved note');
    await page.locator('.stage .owner-note').getByRole('button',{name:'save note'}).click();
    await page.locator('.stage .owner-note textarea').waitFor({state:'detached'});
    // A queued refresh must complete now, without waiting for the next 2s tick.
    await page.locator('.stage .owner-note').getByText('📌 you: saved note').waitFor({timeout:1000});
    assert.equal(calls,3);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});
for (const width of [390, 1500]) {
  test(`explicit notifications at ${width}px: permission needs a click, bells in thread and Chats, hidden alerts open agent`, async () => {
    const {page, state, errors} = await setup(width, 900, width < 500);
    try {
      await page.addInitScript(() => {
        window.notificationRequests = 0;
        window.notices = [];
        window.testHidden = false;
        Object.defineProperty(document, 'hidden', {get: () => window.testHidden});
        window.Notification = class {
          static permission = 'default';
          static async requestPermission() { window.notificationRequests++; this.permission = 'granted'; return 'granted'; }
          constructor(title, options) { this.title = title; this.options = options; window.notices.push(this); }
          close() { this.closed = true; }
        };
      });
      // The hub sends notify: 0 on ordinary messages; that must not render as "0".
      for (const m of state.messages) m.notify = 0;
      state.messages[1].notify = 1; // Existing history: draw the bell, no system alert.
      state.messages[1].ts += 1;
      await page.goto(`${base}#/agent/${names[0]}`);
      await page.locator('.thread .notification-mark').waitFor();
      assert.deepEqual((await page.locator('.thread .tag').allInnerTexts()).filter(t => /^0/.test(t.trim())), []);
      assert.equal(await page.evaluate(() => window.notificationRequests), 0);
      assert.equal(await page.evaluate(() => window.notices.length), 0);
      await page.getByRole('button', {name: 'enable notifications', exact: true}).click();
      await page.getByRole('button', {name: 'enable notifications', exact: true}).waitFor({state:'detached'});
      assert.equal(await page.evaluate(() => window.notificationRequests), 1);
      await page.goto(`${base}#/chats`);
      await page.locator('.chat-line .notification-mark').waitFor();
      assert.deepEqual((await page.locator('.chat-line').allInnerTexts()).filter(t => /^0/.test(t.trim())), []);
      // Wait for the initial snapshot before adding a new notification.
      await page.evaluate(() => { window.testHidden = true; });
      state.messages.push({id: 9001, sender: names[0], recipient: 'owner', content: 'Fake long job finished',
        ts: Date.now() / 1000, status: 'delivered', notify: 1});
      await page.waitForFunction(() => window.notices.length === 1);
      assert.deepEqual(await page.evaluate(() => [window.notices[0].title, window.notices[0].options.body]),
        [names[0], 'Fake long job finished']);
      await page.evaluate(() => window.notices[0].onclick());
      await page.waitForFunction(agent => location.hash === `#/agent/${agent}`, names[0]);
      await page.locator('[data-message-id="9001"] .notification-mark').waitFor();
      assert.equal(await page.evaluate(() => window.notices[0].closed), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('an unchanged state answers 304 and the page keeps what it shows', async () => {
  const {page,state,errors} = await setup(1440,900,false);
  const sent = [];
  await page.route('**/api/state', async route => {
    const tag = route.request().headers()['if-none-match'] || null;
    sent.push(tag);
    if (tag === '"e1"') return route.fulfill({status:304,headers:{ETag:'"e1"'}});
    await route.fulfill({json:{...state,stamps:{tasks:'t1'}},headers:{ETag:'"e1"'}});
  });
  try {
    await page.goto(base+'#/agent/stoat');
    await page.locator('.doing-box .now').filter({hasText:'Reviewing mobile'}).waitFor();
    await page.waitForTimeout(4500);
    assert.ok(sent.length >= 3, `polls: ${sent.length}`);
    assert.equal(sent[0], null);
    assert.ok(sent.slice(1).every(tag => tag === '"e1"'), JSON.stringify(sent));
    assert.match(await page.locator('.doing-box .now').innerText(), /Reviewing mobile/);
    assert.equal(await page.locator('header.top .beacon.down').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
