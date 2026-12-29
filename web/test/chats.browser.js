// The Chats tab and an agent's peer conversations.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names, now } from './fixtures/mobile-state.js';
import { openMocked } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const setup = (width, height, touch = true) => openMocked(browser, width, height, touch);

test('service messages open a read-only thread from Chats', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push({
    id: 79, sender: 'svc:litter-watch', recipient: 'owner',
    content: 'Litter box needs attention', ts: state.now, status: 'delivered',
  });
  try {
    await page.goto(base + '#/chats');
    await page.locator('.chat-row').filter({ hasText: 'svc:litter-watch' }).click();
    await page.getByRole('heading', { name: 'svc:litter-watch' }).waitFor();
    await page.locator('.thread .md').getByText('Litter box needs attention').waitFor();
    assert.equal(await page.locator('.thread .composer').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Create task for svc:litter-watch' }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const width of [390, 1500]) {
  test(`agent detail at ${width}px reveals peer chats only on request and keeps the owner draft`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    state.messages.push(
      {id:70,sender:'stoat',recipient:'ferret',content:'peer conversation',ts:state.now,status:'delivered'},
      {id:71,sender:'stoat',recipient:'stoat',content:'private reminder',ts:state.now,status:'delivered'});
    try {
      await page.goto(base + '#/agent/stoat');
      const show = page.getByRole('button', {name:'Show agent chats',exact:true});
      await show.waitFor();
      assert.equal(await show.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('.thread').count(), 1);
      assert.equal(await page.locator('.thread-goto').count(), 0);
      const draft = page.locator('.thread .composer textarea');
      await draft.fill('keep my draft');
      const owner = await page.locator('.thread').evaluate(e => { e.dataset.ownerLifetime='kept'; return true; });
      assert.ok(owner);
      await show.click();
      const hide = page.getByRole('button', {name:'Hide agent chats',exact:true});
      assert.equal(await hide.getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('.thread').count(), 3);
      assert.equal(await page.locator('.thread-goto').count(), 1);
      assert.equal(await draft.inputValue(), 'keep my draft');
      assert.equal(await page.locator('.thread').first().getAttribute('data-owner-lifetime'), 'kept');
      await hide.click();
      assert.equal(await page.locator('.thread').count(), 1);
      assert.equal(await draft.inputValue(), 'keep my draft');
      // Polling in more peer traffic must not reopen it.
      state.messages.push({id:72,sender:'tapir',recipient:'stoat',content:'new peer',ts:state.now+1,status:'delivered'});
      await page.waitForFunction(() => document.querySelector('.agent-chats-toggle').textContent.includes('3'));
      assert.equal(await page.locator('.thread').count(), 1);
      assert.equal(await show.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth), width);
      // Reload and another agent's page both start hidden again.
      await page.reload();
      await page.getByRole('button', {name:'Show agent chats',exact:true}).waitFor();
      assert.equal(await page.locator('.thread').count(), 1);
      await page.getByRole('button', {name:'Show agent chats',exact:true}).click();
      await page.goto(base + '#/agent/ferret');
      await page.getByRole('button', {name:'Show agent chats',exact:true}).waitFor();
      assert.equal(await page.locator('.thread').count(), 1);
      assert.equal(await page.locator('.composer textarea').count(), 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('agent detail orders peer threads by latest timestamp and id, then promotes new activity', async () => {
  const { page, state, errors } = await setup(390, 900);
  const now = Math.floor(state.now);
  state.messages.push(
    {id:73, sender:'stoat', recipient:'ferret', content:'older timestamp', ts:now-120, status:'delivered'},
    {id:71, sender:'stoat', recipient:'tapir', content:'lower tie id', ts:now-60, status:'delivered'},
    {id:72, sender:'jerboa', recipient:'stoat', content:'higher tie id', ts:now-60, status:'delivered'});
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByRole('button', {name:'Show agent chats', exact:true}).click();
    const headers = page.locator('#agent-chats-stoat .thread-toggle');
    const order = () => headers.locator('.thread-participants').allTextContents()
      .then(names => names.map(name => name.replace('stoat', '').replace('⇄', '').trim()));
    assert.deepEqual(await order(), ['jerboa', 'tapir', 'ferret']);
    assert.equal(await headers.first().locator('time').getAttribute('datetime'), new Date((now-60)*1000).toISOString());
    assert.match(await headers.first().locator('.n').innerText(), /1 msg · .+/);
    const ferret = headers.filter({hasText:'ferret'});
    await ferret.click();
    state.messages.push({id:74, sender:'ferret', recipient:'stoat', content:'newest now', ts:now, status:'delivered'});
    await headers.first().filter({hasText:'ferret'}).waitFor();
    assert.deepEqual(await order(), ['ferret', 'jerboa', 'tapir']);
    assert.equal(await ferret.getAttribute('aria-expanded'), 'true');
    assert.equal(await ferret.locator('time').getAttribute('datetime'), new Date(now*1000).toISOString());
    assert.match(await ferret.locator('.n').innerText(), /2 msgs · .+/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test("between two agents, the page's agent sits on the right", async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const peer = 'numbat-claude-opus-karansmbp';
  state.messages.push(
    { id: 70, sender: 'stoat', recipient: peer, content: 'from stoat', ts: state.now, status: 'delivered', attachments: [] },
    { id: 71, sender: peer, recipient: 'stoat', content: 'from numbat', ts: state.now, status: 'delivered', attachments: [] },
    { id: 72, sender: 'stoat', recipient: 'stoat', content: 'note to self', ts: state.now, status: 'delivered', attachments: [] },
    { id: 73, sender: 'hub', recipient: 'stoat', context: 'digest', content: 'Since your last digest: 1 new message(s).', ts: state.now, status: 'delivered', attachments: [] });
  const sides = () => page.locator('.thread .msg').evaluateAll(els => Object.fromEntries(
    els.map(e => [e.querySelector('.md')?.textContent.trim(), e.classList.contains('right')])));
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByRole('button', {name:'Show agent chats', exact:true}).click();
    await page.locator('.thread').filter({ has: page.locator('.thread-goto') }).locator('.thread-toggle').click();
    await page.locator('.thread .msg .md').getByText('from stoat', { exact: true }).waitFor();
    let s = await sides();
    assert.equal(s['from stoat'], true);
    assert.equal(s['from numbat'], false);
    // A thread with itself, or with the hub (supervisor nudges), has no agent page to open.
    assert.equal(await page.locator('.thread-goto').count(), 1);
    await page.goto(base + '#/agent/' + peer);
    await page.getByRole('button', {name:'Show agent chats', exact:true}).click();
    await page.locator('.thread').filter({ has: page.locator('.thread-goto') }).locator('.thread-toggle').click();
    await page.locator('.thread .msg .md').getByText('from stoat', { exact: true }).waitFor();
    s = await sides();
    assert.equal(s['from numbat'], true);
    assert.equal(s['from stoat'], false);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('chats tab lists owner conversations newest first and searches them', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push(
    { id: 80, sender: 'owner', recipient: 'tapir', content: 'what about the zephyr reducers?', ts: state.now + 5, status: 'delivered', attachments: [] },
    { id: 81, sender: 'tapir', recipient: 'stoat', content: 'peer only', ts: state.now + 6, status: 'delivered', attachments: [] });
  try {
    await page.goto(base + '#/chats');
    await page.waitForSelector('.chat-row');
    const who = () => page.locator('.chat-who').evaluateAll(els => els.map(e => e.childNodes[0].textContent.trim()));
    assert.deepEqual(await who(), ['tapir', 'stoat']);
    await page.locator('.chats-search').fill('Zephyr');
    await page.waitForFunction(() => document.querySelectorAll('.chat-row').length === 1);
    assert.deepEqual(await who(), ['tapir']);
    assert.equal(await page.evaluate(() => location.hash), '#/chats?q=Zephyr');
    // A search match opens the conversation at that message; the plain row
    // opens the end of it.
    await page.locator('.chat-row').click();
    await page.waitForFunction(() => location.hash === '#/agent/tapir?m=80');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [320, 1500]) {
  test(`queen chats at ${width}px filter current leads, search history, and survive reload`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    state.teams.push(
      { id: 2, name: 'research', queen: 'tapir', members: ['tapir'] },
      { id: 3, name: 'another team', queen: 'stoat', members: ['stoat'] },
      { id: 4, name: 'leaderless', queen: null, members: ['ferret'] });
    state.recipients.find(a => a.user_id === 'tapir').pane_alive = false;
    state.messages.push({ id: 80, sender: 'owner', recipient: 'ferret', content: 'member conversation', ts: state.now + 10, status: 'delivered', attachments: [] });
    const history = { id: 81, sender: 'tapir', recipient: 'owner', content: 'Zephyr research report', ts: state.now - 100, status: 'delivered', attachments: [] };
    state.ownerHistory = [history];
    const who = () => page.locator('.chat-who').evaluateAll(els => els.map(e => e.childNodes[0].textContent.trim()));
    try {
      await page.goto(base + '#/chats');
      const switches = page.getByRole('group', { name: 'Which chats' });
      // Read the switch buttons only once they exist: a loaded machine can
      // otherwise snapshot the page mid-render.
      await switches.getByRole('button').first().waitFor();
      assert.deepEqual(await switches.getByRole('button').allTextContents(), ['with you', 'you and queens', 'between agents']);
      const buttons = await switches.getByRole('button').evaluateAll(bs => bs.map(b => {
        const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, height: r.height };
      }));
      assert.ok(buttons.every(b => b.y === buttons[0].y));
      assert.ok(buttons[0].x < buttons[1].x && buttons[1].x < buttons[2].x);
      if (width < 500) assert.ok(buttons.every(b => b.height >= 44));
      await switches.getByRole('button', { name: 'you and queens', exact: true }).click();
      await page.waitForFunction(() => document.querySelectorAll('.chat-row').length === 2);
      assert.deepEqual(await who(), ['stoat', 'tapir']);
      assert.equal(await page.locator('.chat-row').nth(1).getAttribute('href'), '#/agent/tapir');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await page.getByRole('textbox', { name: 'Search your conversations with queens', exact: true }).fill('Zephyr');
      await page.waitForFunction(() => document.querySelectorAll('.chat-row').length === 1);
      assert.deepEqual(await who(), ['tapir']);
      assert.equal(await page.evaluate(() => location.hash), '#/chats?view=queens&q=Zephyr');
      await page.reload();
      await page.waitForSelector('.chat-row');
      assert.deepEqual(await who(), ['tapir']);
      assert.equal(await page.getByRole('button', { name: 'you and queens', exact: true }).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('.chats-search').inputValue(), 'Zephyr');
      await page.locator('.chats-search').press('Escape');
      assert.equal(await page.evaluate(() => location.hash), '#/chats?view=queens');
      // A new queen replaces the old one on the ordinary state poll, even with history loaded.
      state.teams[1].queen = 'ferret';
      await page.waitForFunction(() => [...document.querySelectorAll('.chat-who')].some(e => e.textContent.includes('ferret')));
      assert.deepEqual(await who(), ['ferret', 'stoat']);
      await switches.getByRole('button', { name: 'with you', exact: true }).click();
      await page.waitForFunction(() => document.querySelectorAll('.chat-row').length === 3);
      assert.deepEqual(await who(), ['ferret', 'stoat', 'tapir']);
      assert.equal(await page.evaluate(() => location.hash), '#/chats');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('queen chats show an empty state when no team has a queen', async () => {
  const { page, state, errors } = await setup(390, 844);
  state.teams[0].queen = null;
  try {
    await page.goto(base + '#/chats?view=queens');
    await page.getByText('No conversations with current team queens yet.', { exact: true }).waitFor();
    assert.equal(await page.locator('.chat-row').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'you and queens', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'with you', exact: true }).click();
    await page.waitForSelector('.chat-row');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('chats tab: between agents groups talk into bursts and broadcasts, filters by team', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const t = state.now;
  const talk = [
    { id: 90, sender: 'tapir', recipient: 'jerboa', content: 'can you review **#12**?', ts: t - 7200 },
    { id: 91, sender: 'jerboa', recipient: 'tapir', content: 'on it', ts: t - 7100 },
    { id: 92, sender: 'stoat', recipient: 'ferret', content: 'lock busy', ts: t - 60 },
    { id: 93, sender: 'stoat', recipient: 'hedgehog', content: 'lock busy', ts: t - 59 },
    { id: 94, sender: 'stoat', recipient: 'stoat', content: 'wake up', ts: t - 30 },
  ].map(m => ({ ...m, status: 'delivered', attachments: [] }));
  await page.route('**/messages?limit=*', route => route.fulfill({ json: { messages: [...talk].reverse() } }));
  try {
    await page.goto(base + '#/chats');
    await page.getByRole('button', { name: 'between agents' }).click();
    await page.waitForSelector('.agent-talk-thread');
    assert.equal(await page.evaluate(() => location.hash), '#/chats?view=agents');
    const rows = () => page.locator('.agent-talk-thread > summary .chat-who').evaluateAll(els => els.map(e => e.childNodes.length && e.textContent.split(/\d{1,2}:\d{2}/)[0].replace(/\s+/g, ' ').trim()));
    assert.deepEqual(await rows(), ['stoat → ferret, hedgehog', 'jerboa ↔ tapir']);
    assert.match(await page.locator('.agent-talk-note').innerText(), /1 notes agents left themselves are hidden/);
    const pair = page.locator('.agent-talk-thread').nth(1);
    await pair.locator('summary').click();
    // Messages render on the toggle event, after the click returns.
    await pair.locator('.agent-talk-msg').nth(1).waitFor();
    assert.equal(await pair.locator('.agent-talk-msg').count(), 2);
    assert.equal(await pair.locator('.agent-talk-msg strong').first().innerText(), '#12');
    // Team agent-swarm is stoat, numbat and hoopoe: only stoat's broadcast stays.
    await page.getByRole('combobox', { name: 'Team' }).selectOption('1');
    await page.waitForFunction(() => document.querySelectorAll('.agent-talk-thread').length === 1);
    await page.getByRole('combobox', { name: 'Team' }).selectOption('');
    await page.locator('.chats-search').fill('review');
    await page.waitForFunction(() => document.querySelectorAll('.agent-talk-thread').length === 1);
    assert.deepEqual(await rows(), ['jerboa ↔ tapir']);
    await page.reload();
    await page.waitForSelector('.agent-talk-thread');
    assert.equal(await page.locator('.chats-search').inputValue(), 'review');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('only a new message from an agent to the owner marks its chat unread', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const message = (id, sender, recipient) => ({ id, sender, recipient, content: `message ${id}`,
    ts: state.now + id, status: 'delivered', attachments: [] });
  state.messages.push(message(80, 'tapir', 'owner'), message(81, 'ferret', 'owner'));
  try {
    await page.goto(base + '#/chats');
    const row = name => page.locator('.chat-row', { has: page.locator('.chat-who', { hasText: name }) });
    await row('tapir').waitFor();
    // What was there when the page opened counts as seen.
    assert.equal(await page.locator('.chat-row .team-mate-unread').count(), 0);
    state.messages.push(message(90, 'tapir', 'owner'), message(91, 'owner', 'ferret'), message(92, 'ferret', 'stoat'));
    await row('tapir').locator('.team-mate-unread').waitFor({ timeout: 15000 });
    await row('ferret').getByText('message 91').waitFor({ timeout: 15000 });
    assert.equal(await row('ferret').locator('.team-mate-unread').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [total, newer] of [[475, 500], [14, 500], [34, 500], [58, 297], [262, 297]]) {
  test(`owner history opens independently with ${total} owner and ${newer} newer peer messages`, async () => {
    const { page, state, errors } = await setup(390, 844);
    state.history = Array.from({ length: total + newer }, (_, i) => ({
      id: i + 1, sender: 'stoat', recipient: i < total ? 'owner' : 'ferret',
      content: 'Report ' + (i + 1), status: 'delivered', ts: now - total - newer + i, attachments: [],
    }));
    // Even the latest peer conversation has disappeared from the feed.
    state.messages = [];
    const requests = [];
    page.on('request', r => {
      const url = new URL(r.url());
      if (url.pathname === '/api/agents/stoat/messages') requests.push(url.searchParams);
    });
    try {
      await page.goto(base + '#/agent/stoat');
      const rows = page.locator('.msgs [data-message-id]');
      await page.locator(`[data-message-id="${total}"]`).waitFor();
      const ids = () => rows.evaluateAll(els => els.map(el => Number(el.dataset.messageId)));
      const expected = state.history.slice(Math.max(0, total - 60), total).map(m => m.id);
      assert.deepEqual(await ids(), expected);
      assert.deepEqual(requests.filter(q => !q.has('after')).map(q => q.get('scope')), ['owner']);
      const draft = page.getByRole('textbox', { name: 'Message stoat as owner' });
      await draft.fill('keep this');
      await page.getByRole('button', { name: 'Show agent chats' }).click();
      await page.locator('#agent-chats-stoat .thread-toggle').waitFor();
      assert.deepEqual(requests.filter(q => !q.has('after')).map(q => q.get('scope')), ['owner', 'peers']);
      assert.deepEqual(await ids(), expected);
      assert.equal(await draft.inputValue(), 'keep this');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('paging peers does not move the owner cursor, and Back restores both conversations', async () => {
  const { page, state, errors } = await setup(390, 844);
  state.messages = [];
  state.history = Array.from({ length: 420 }, (_, i) => ({
    id: i + 1, sender: 'stoat', recipient: i < 100 ? 'owner' : 'ferret',
    content: 'Report ' + (i + 1), status: 'delivered', ts: now - 420 + i, attachments: [],
  }));
  try {
    await page.goto(base + '#/agent/stoat');
    await page.getByRole('button', { name: 'Show agent chats' }).click();
    await page.getByRole('button', { name: 'Load older agent chats' }).click();
    const peers = page.locator('#agent-chats-stoat');
    await peers.locator('.thread-toggle').click();
    await page.locator('[data-message-id="101"]').waitFor({ state: 'attached' });
    const owner = page.locator('.thread .msgs').first();
    assert.equal(await owner.locator('[data-message-id]').count(), 60);
    await owner.locator('.older-history').evaluate(el => el.click());
    await page.locator('[data-message-id="1"]').waitFor({ state: 'attached' });
    await page.evaluate(() => { location.hash = '#/tasks'; });
    await page.locator('.h-search').waitFor();
    await page.goBack();
    await peers.locator('[data-message-id="101"]').waitFor({ state: 'attached' });
    assert.equal(await owner.locator('[data-message-id]').count(), 100);
    assert.equal(await peers.locator('[data-message-id]').count(), 320);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the first peer chat stays reachable after leaving the feed and going Back', async () => {
  const { page, state, errors } = await setup(390, 844);
  const message = (id, recipient) => ({ id, sender: 'stoat', recipient,
    content: 'Report ' + id, status: 'delivered', ts: now + id, attachments: [] });
  state.history = state.messages = [message(101, 'owner')];
  try {
    await page.goto(base + '#/agent/stoat');
    const show = page.getByRole('button', { name: 'Show agent chats' });
    await page.locator('[data-message-id="101"]').waitFor();
    assert.equal(await show.count(), 0);
    state.history.push(message(102, 'ferret'));
    await show.locator('.count').waitFor();
    state.history.push(message(103, 'owner'));
    state.messages = state.history.slice(-1);
    await page.locator('[data-message-id="103"]').waitFor();
    await show.locator('.count').waitFor({ state: 'detached' });
    assert.equal(await show.count(), 1);
    await page.evaluate(() => { location.hash = '#/tasks'; });
    await page.locator('.h-search').waitFor();
    await page.goBack();
    await show.click();
    await page.locator('#agent-chats-stoat .thread-toggle').click();
    await page.locator('[data-message-id="102"]').waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
