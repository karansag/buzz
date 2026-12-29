// State polling, notifications and the Mac app.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names, now } from './fixtures/mobile-state.js';
import { advanceUntil, freezeClock, openMocked } from './fixtures/page.js';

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
      await page.locator('.agent-more').click();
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
    await page.locator('.agent-more').click();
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
      await page.getByRole('button', {name: 'settings', exact: true}).click();
      await page.getByRole('button', {name: 'enable notifications', exact: true}).click();
      await page.getByRole('button', {name: 'enable notifications', exact: true}).waitFor({state:'detached'});
      await page.getByRole('button', {name: 'done', exact: true}).click();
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

// What the hub sends for the fixture: every section stamped, activity on its own.
function hubState(state, boot = 'b1') {
  const activity = Object.fromEntries(state.recipients.map(r => [r.user_id, r.activity]));
  const recipients = state.recipients.map(({ activity: _, ...r }) => r);
  const messages = state.messages.map((m, i) => ({ ...m, rev: i + 1 }));
  const sections = { recipients, activity, nodes: state.nodes, teams: state.teams, tasks: state.tasks, messages };
  return { now: state.now, boot, stamps: Object.fromEntries(Object.keys(sections).map(k => [k, `${k}-1`])), ...sections };
}

test('the page names what it holds, rebuilds deltas, and starts over when one does not fit', async () => {
  const {page,state,errors} = await setup(1440,900,false);
  const full = hubState(state);
  const have = [];
  const replies = [
    // Activity changes alone: stoat now needs attention.
    () => ({ now: full.now, boot: 'b1', stamps: { ...full.stamps, activity: 'activity-2' },
             activity: { ...full.activity, stoat: { status: 'needs_attention', detail: 'Proceed?' } } }),
    // One message changed status and one is new; the rest come from the copy held.
    () => ({ now: full.now, boot: 'b1', stamps: { ...full.stamps, activity: 'activity-2', messages: 'messages-2' },
             messages_delta: { window: [[1, 1], [2, 5], [3, 6]], items: [
               { ...full.messages[1], rev: 5, status: 'delivered' },
               { id: 3, rev: 6, sender: 'stoat', recipient: 'owner', content: 'Delta row arrived.', ts: full.now, status: 'delivered', attachments: [] }] } }),
    // A window naming a row the page never saw: it must ask for everything.
    () => ({ now: full.now, boot: 'b1', stamps: { ...full.stamps, messages: 'messages-3' },
             messages_delta: { window: [[99, 9]], items: [] } }),
  ];
  await page.route('**/api/state', route => {
    have.push(route.request().headers()['x-state-have'] || null);
    const next = have.length > 1 && replies.shift();
    return route.fulfill({ json: next ? next() : full });
  });
  try {
    await page.goto(base+'#/agent/stoat');
    await page.locator('.fhead .meta').filter({hasText:'needs attention'}).waitFor();
    await page.getByText('Delta row arrived.').first().waitFor();
    await page.waitForTimeout(2500);
    assert.equal(have[0], null);
    assert.match(have[1], /^boot:b1,rev:2,recipients:recipients-1,activity:activity-1,/);
    assert.match(have[2], /rev:2,.*activity:activity-2.*messages:messages-1/);
    assert.match(have[3], /rev:6,.*messages:messages-2/);
    // The delta did not fit: the next request names nothing.
    assert.equal(have[4], null, JSON.stringify(have));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a hidden tab stops polling and polls at once when shown again', async () => {
  const {page,errors} = await setup(1440,900,false);
  // Count state polls in the page, as each fetch starts.
  await page.addInitScript(() => {
    window.__polls = 0;
    const fetch = window.fetch;
    window.fetch = (url, init) => {
      if (new URL(url, location.href).pathname === '/api/state') window.__polls++;
      return fetch(url, init);
    };
  });
  const polls = () => page.evaluate(() => window.__polls);
  const visibility = hidden => page.evaluate(h => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  try {
    // The page's timers run only when the test moves its clock, so a timer
    // poll cannot land in the window the test counts, however slow the host.
    await freezeClock(page);
    await page.goto(base+'#/');
    await advanceUntil(page, () => page.locator('.hive, .roster').first().isVisible());
    // Find the timer's beat: step until it polls. Its next ticks come every
    // POLL_MS (2 s) after this one, give or take the 50 ms step.
    const start = await polls();
    await advanceUntil(page, async () => (await polls()) > start, { step: 50, limit: 2100 });
    await visibility(true);
    const before = await polls();
    await page.clock.runFor(10000);
    assert.equal(await polls(), before, 'a hidden tab without notifications polled');
    // 10 s on, a timer tick has just passed and the next is about 2 s away.
    // Shown again: one poll at once, with no time passing on the page...
    const answered = page.waitForResponse(r => new URL(r.url()).pathname === '/api/state');
    await visibility(false);
    assert.equal(await polls(), before + 1, 'showing the tab did not poll at once');
    // ...and no second one soon after, in half a second clear of the timer.
    // Let that poll finish first: one asked for while it is in flight joins
    // it and sends nothing, which would hide a second poll.
    await (await answered).finished();
    await page.evaluate(() => new Promise(resolve => {
      const channel = new MessageChannel(); // a real task, not a frozen timer
      channel.port1.onmessage = () => resolve();
      channel.port2.postMessage(0);
    }));
    await page.clock.runFor(500);
    assert.equal(await polls(), before + 1, 'showing the tab polled more than once');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a reply the page cannot use costs one immediate refetch, then waits for the next poll', async () => {
  const {page,state,errors} = await setup(1440,900,false);
  const full = hubState(state);
  let n = 0;
  await page.route('**/api/state', route => {
    n++;
    // After the first snapshot every reply leans on a section the page lacks.
    return route.fulfill({ json: n === 1 ? full : { now: full.now, boot: 'b1', stamps: { ...full.stamps, pins: 'pins-1' } } });
  });
  try {
    await page.goto(base+'#/');
    await page.locator('.hive, .roster').first().waitFor();
    const start = n;
    await page.waitForTimeout(4200);
    // Two or three timer polls, each with at most one retry: not a storm.
    assert.ok(n - start <= 6, `requests in 4.2 s: ${n - start}`);
    assert.ok(n - start >= 2, `requests in 4.2 s: ${n - start}`);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('earlier updates catch up with lines that arrive later, and say so when the fetch fails', async () => {
  const {page,state,errors} = await setup(1440,900,false);
  const stoat = state.recipients.find(r => r.user_id === 'stoat');
  // The hub keeps lines 1..n; the poll carries the newest three and the count.
  let kept = [];
  const grow = n => {
    kept = Array.from({ length: n }, (_, i) => ({ text: `line ${n - i}`, ts: state.now - 100 + (n - i), source: 'agent' }));
    stoat.summaries = kept.slice(0, 3);
    stoat.summary_total = n;
  };
  let failing = false;
  await page.route('**/api/summaries?*', route => failing
    ? route.fulfill({ status: 500, json: { detail: { error: 'boom' } } })
    : route.fulfill({ json: { summaries: { stoat: kept } } }));
  const items = () => page.locator('.status-history li:not(.loading-older)').allInnerTexts();
  try {
    grow(4);
    await page.goto(base+'#/agent/stoat');
    await page.locator('.status-history summary').click();
    await page.waitForFunction(() => document.querySelectorAll('.status-history li:not(.loading-older)').length === 3);
    assert.deepEqual((await items()).map(t => t.split(' ·')[0].replace(/^\S+ /, '')), ['line 3', 'line 2', 'line 1']);
    // Five more lines arrive; the list refetches instead of leaving 4..6 out.
    grow(9);
    await page.locator('.status-history summary').filter({ hasText: '8 earlier' }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.status-history li:not(.loading-older)').length === 8);
    assert.deepEqual((await items()).map(t => t.split(' ·')[0].replace(/^\S+ /, '')),
      ['line 8', 'line 7', 'line 6', 'line 5', 'line 4', 'line 3', 'line 2', 'line 1']);
    // A failed fetch says so and offers a retry, instead of loading forever.
    failing = true;
    grow(12);
    await page.locator('.status-history .loading-older').filter({ hasText: 'Could not load older updates' }).waitFor();
    failing = false;
    await page.locator('.status-history .loading-older button').click();
    await page.waitForFunction(() => document.querySelectorAll('.status-history li:not(.loading-older)').length === 11);
    assert.equal(await page.locator('.status-history .loading-older').count(), 0);
    assert.deepEqual(errors.filter(e => !/500/.test(e)), []);
  } finally { await page.close(); }
});

test('quiet history skips the thread and activity elsewhere skips unchanged bubbles', async () => {
  const { page, state, errors } = await setup(390, 844);
  state.history = [{ id: 42, sender: 'owner', recipient: 'stoat', content: 'A quiet row',
    ts: state.now, status: 'delivered', attachments: [] }];
  state.messages = [];
  const full = hubState(state);
  let change = false, started = false;
  await page.route('**/api/state', route => {
    if (!started) {
      started = true;
      return route.fulfill({ json: full });
    }
    if (!change) return route.fulfill({ status: 304 });
    return route.fulfill({ json: { now: full.now, boot: full.boot,
      stamps: { ...full.stamps, activity: 'activity-2' },
      activity: { ...full.activity, ferret: { status: 'working' } } } });
  });
  await page.addInitScript(() => {
    // Step both pollers ourselves. Counting reads catches redraws even
    // when the resulting markup is identical and no DOM node changes.
    const interval = window.setInterval;
    window.ticks = [];
    window.setInterval = (fn, ms, ...args) => {
      if (ms === 2000) window.ticks.push(fn);
      return interval(fn, ms === 2000 ? 1e8 : ms, ...args);
    };
    const json = Response.prototype.json;
    window.reads = { id: 0, content: 0 };
    window.responses = 0;
    Response.prototype.json = async function () {
      const body = await json.call(this);
      if (this.url.includes('/api/agents/stoat/messages?')) {
        for (const m of body.messages) for (const k of Object.keys(window.reads)) {
          const value = m[k];
          Object.defineProperty(m, k, { get() { window.reads[k]++; return value; } });
        }
        window.responses++;
      }
      return body;
    };
  });
  const tick = async () => {
    const stateReply = page.waitForResponse(r => r.url().endsWith('/api/state'));
    const previous = await page.evaluate(() => {
      window.reads = { id: 0, content: 0 };
      window.ticks.forEach(fn => fn());
      return window.responses;
    });
    await (await stateReply).finished();
    await page.waitForFunction(n => window.responses > n, previous);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    return page.evaluate(() => window.reads);
  };
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByText('A quiet row', { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => window.reads.content > 0));
    assert.deepEqual(await tick(), { id: 0, content: 0 });
    change = true;
    const changed = await tick();
    assert.ok(changed.id > 0);
    assert.equal(changed.content, 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
