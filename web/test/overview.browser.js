// The start page: what waits, what finished, the small hive.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fit } from './fixtures/page.js';
import { mock, now } from './fixtures/mobile-state.js';
import { overview } from './fixtures/overview-state.js';
import { stubs } from './fixtures/voice-stubs.js';

let browser, base;
launch(started => ({ browser, base } = started));

// Pictures of a known size, so that a late one moves what is under it.
const picture = c => `${c.repeat(64)}.png`;
const pictures = page => page.route('**/attachments/**', async route => {
  await new Promise(done => setTimeout(done, 300));
  await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="170"><rect width="300" height="170" fill="#7a9"/></svg>' });
});

async function open(width = 1440, { touch = width < 1000, change = () => {}, hash = '#/' } = {}) {
  const { page, errors } = await openPage(browser, { viewport: { width, height: 844 }, hasTouch: touch, isMobile: touch });
  const state = overview();
  change(state);
  await mock(page, state);
  await pictures(page);
  const sent = [];
  await page.route('**/owner/send', route => {
    const body = route.request().postDataJSON();
    sent.push(body);
    const message = { id: 990 + sent.length, sender: 'owner', ts: now + sent.length, status: 'delivered', attachments: [], ...body };
    state.messages.push(message);
    state.waiting = state.waiting.filter(w => w.user_id !== body.recipient);
    return route.fulfill({ json: { ok: true, status: 'delivered', id: message.id, message } });
  });
  await page.addInitScript(stubs);
  await page.route('**/voice', r => r.fulfill({ json: { stt: true, tts: false, voices: ['eve'], default_voice: 'eve', max_text: 5000, max_audio_bytes: 1e7 } }));
  await page.route('**/voice/transcribe', r => r.fulfill({ json: { text: 'Yes, do it' } }));
  await page.goto(base + hash);
  if (hash === '#/') await page.locator('.comb-cell, #overview-agents').first().waitFor();
  return { page, errors, state, sent, card: name => page.locator('.need', { has: page.locator('.need-name', { hasText: name }) }) };
}

test('the cards: what waits, in order, each with what the owner needs for it', async () => {
  const { page, errors, card } = await open();
  try {
    assert.deepEqual(await page.locator('.need-name').allTextContents(), ['alpha-2', 'owl', 'alpha-1', 'bravo-2', 'charlie-2']);
    assert.match(await page.locator('.overview-top').innerText(), /5 things wait for you/);
    // The header's own list of stuck agents would say it twice.
    assert.equal(await page.locator('.stuck').count(), 0);
    assert.equal(await card('alpha-2').locator('textarea').count(), 0);
    await card('alpha-2').getByRole('button', { name: "Show alpha-2's screen" }).click();
    await card('alpha-2').getByText('Reviewing mobile layouts').waitFor();
    // The end of a long message is in sight, where the question is.
    const long = card('alpha-1');
    const seen = await long.locator('.need-text').evaluate(el => {
      const last = el.querySelector('.md > :last-child').getBoundingClientRect(), box = el.getBoundingClientRect();
      return last.bottom <= box.bottom + 1 && last.top >= box.top;
    });
    assert.ok(seen);
    await long.getByRole('button', { name: 'show all of it' }).click();
    assert.ok(await long.locator('.need-text').evaluate(el => el.scrollHeight <= el.clientHeight + 1));
    assert.match(await card('charlie-2').innerText(), /#63 Tidy the store[\s\S]*stopped with an error[\s\S]*529 overloaded/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('an answer goes out as a reply to the question, and the card leaves', async () => {
  const { page, errors, sent, card } = await open();
  try {
    const box = card('owl').getByRole('textbox');
    await box.fill('Yes, send it');
    await box.press('Enter');
    await card('owl').waitFor({ state: 'detached' });
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0].recipient, sent[0].content, sent[0].reply_to], ['owl', 'Yes, send it', 903]);
    assert.match(await page.locator('.overview-top').innerText(), /4 things wait/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('an answer that cannot go out says so on its card', async () => {
  const { page, card } = await open();
  try {
    await page.route('**/owner/send', route => route.fulfill({ status: 422, json: { detail: { error: 'the hub said no' } } }));
    await card('owl').getByRole('textbox').fill('Yes');
    await card('owl').getByRole('button', { name: 'send', exact: true }).click();
    await card('owl').locator('.need-sent.failed').getByText('the hub said no').waitFor();
  } finally { await page.close(); }
});

test('what is put aside stays so after a reload, and can be put back', async () => {
  const { page, errors, card } = await open();
  try {
    await card('owl').getByRole('button', { name: 'no answer needed' }).click();
    await card('charlie-2').getByRole('button', { name: 'I know' }).click();
    assert.match(await page.locator('.overview-top').innerText(), /3 things wait/);
    await page.reload();
    await page.locator('.comb-cell').first().waitFor();
    assert.deepEqual(await page.locator('.need-name').allTextContents(), ['alpha-2', 'alpha-1', 'bravo-2']);
    await page.locator('.need-rest > summary').click();
    assert.match(await page.locator('.need-rest > summary').innerText(), /3 more chats/);
    await page.getByRole('button', { name: 'put back' }).click();
    await card('owl').waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the hive: a comb per team, a mark for what waits; mouse and keyboard show a bee and open its chat', async () => {
  const { page, errors } = await open();
  try {
    assert.deepEqual(await page.locator('.comb h3 > :first-child').allTextContents(), ['alpha', 'bravo', 'charlie', 'delta', 'no team']);
    assert.equal(await page.locator('.comb-cell').count(), 20);
    assert.equal(await page.locator('.comb-cell.works').count(), 8);
    assert.deepEqual(await page.locator('.comb-cell.asks').evaluateAll(all => all.map(a => a.getAttribute('aria-label').split(',')[0])), ['alpha-1', 'owl']);
    assert.equal(await page.locator('.comb-cell.trouble').count(), 3);
    const cell = name => page.locator(`.comb-cell[aria-label^="${name},"]`);
    await cell('bravo-1').hover();
    await page.getByRole('tooltip').getByText("Working on bravo-1's task").waitFor();
    await page.mouse.move(5, 5);
    await page.getByRole('tooltip').waitFor({ state: 'detached' });
    await cell('bravo-1').focus();
    await page.keyboard.press('Tab');
    await page.getByRole('tooltip').getByText('bravo-2', { exact: true }).waitFor();
    await page.keyboard.press('Enter');
    await page.waitForURL(/#\/agent\/bravo-2$/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const width of [1010, 1440]) test(`the queen of a team has a crown and stands first, ${width} px`, async () => {
  const { page, errors } = await open(width, { change: state => { state.teams[0].queen = 'alpha-5'; } });
  try {
    const crowned = await page.locator('.comb').evaluateAll(all => all.map(c => [...c.querySelectorAll('.comb-cell')].map((a, i) => a.querySelector('.crown')?.checkVisibility() && `${i} ${a.getAttribute('aria-label').split(',').slice(0, 2).join(',')}`).filter(Boolean)));
    assert.deepEqual(crowned, [['0 alpha-5, queen'], ['0 bravo-1, queen'], ['0 charlie-1, queen'], ['0 delta-1, queen'], []]);
    await page.locator('.comb-cell[aria-label^="alpha-5,"]').hover();
    assert.equal(await page.locator('.comb-tip .crown-word').innerText(), 'QUEEN');
    await page.locator('.comb-key > summary').click();
    assert.match(await page.locator('.comb-key').innerText(), /♛ the queen of the team/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a bee keeps its cell when it starts to work', async () => {
  const { page, state } = await open();
  try {
    const at = () => page.locator('.comb-cell[aria-label^="alpha-3,"]').evaluate(a => a.style.cssText);
    const before = await at();
    state.recipients.find(r => r.user_id === 'alpha-3').activity.status = 'working';
    await page.locator('.comb-cell.works[aria-label^="alpha-3,"]').waitFor();
    assert.equal(await at(), before);
  } finally { await page.close(); }
});

test('a tablet with the hive: a tap shows a bee, and its chat is two taps away', async () => {
  const { page, errors } = await open(1210, { touch: true });
  try {
    await page.locator('.comb-cell[aria-label^="alpha-3,"]').tap();
    const tip = page.getByRole('group', { name: 'alpha-3' });
    await tip.getByText("Working on alpha-3's task").waitFor();
    await tip.getByRole('link', { name: 'open chat' }).tap();
    await page.waitForURL(/#\/agent\/alpha-3$/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const width of [320, 390]) test(`on a phone, ${width} px, the sidebar's list is at the top in place of the hive, and the count leads to the cards`, async () => {
  const { page, errors } = await open(width);
  try {
    await fit(page);
    const list = page.locator('#overview-agents');
    assert.equal(await page.locator('.combs-box').count(), 0);
    assert.equal(await page.locator('.agents-panel').count(), 1);
    assert.deepEqual(await list.locator('.team-bees-group').first().locator('.team-mate-name').allTextContents(), Array.from({ length: 9 }, (_, i) => `alpha-${i + 1}`));
    assert.equal(await list.locator('.team-mate', { hasText: 'alpha-1' }).first().locator('.crown').count(), 1);
    assert.ok((await list.boundingBox()).y < (await page.locator('.needs').boundingBox()).y);
    await page.getByRole('button', { name: '5 things wait for you' }).tap();
    assert.ok(Math.abs((await page.locator('.needs').boundingBox()).y) < 40);
    assert.equal(await page.evaluate(() => document.activeElement.className), 'needs');
    await page.locator('#overview-agents .team-mate', { hasText: 'fox' }).tap();
    await page.waitForURL(/#\/agent\/fox$/);
    // On the other pages the button opens the list over the page, as before.
    await page.locator('#overview-agents').waitFor({ state: 'detached' });
    await page.locator('.roster-toggle').tap();
    await page.locator('#agent-sidebar.is-open').getByText('owl', { exact: true }).tap();
    await page.waitForURL(/#\/agent\/owl$/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('on a phone the sidebar button closes the list in the page, and it stays closed; Escape does not close it', async () => {
  const { page, errors } = await open(390);
  try {
    const toggle = page.locator('.roster-toggle'), list = page.locator('#overview-agents'), group = list.locator('.team-bees-group').first();
    assert.deepEqual([await toggle.getAttribute('aria-controls'), await toggle.getAttribute('aria-expanded')], ['overview-agents', 'true']);
    await page.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    // A closed team is the same one in the sidebar.
    await group.locator('.team-bees-name').tap();
    await page.goto(base + '#/chats');
    await toggle.tap();
    assert.equal(await page.locator('#agent-sidebar .team-bees-group').first().evaluate(d => d.open), false);
    await page.goto(base + '#/');
    await list.waitFor();
    await list.getByRole('button', { name: 'Hide agents' }).tap();
    await page.locator('.agents-panel').waitFor({ state: 'detached' });
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await page.locator('.overview-top h2').getByText('5 things wait for you').waitFor();
    assert.equal(await page.locator('.to-cards').count(), 0); // the cards are next
    await page.reload();
    await page.locator('.need').first().waitFor();
    assert.equal(await page.locator('.agents-panel').count(), 0);
    await toggle.tap();
    await group.waitFor();
    assert.equal(await page.locator('#agent-sidebar').isVisible(), false);
    assert.equal(await page.locator('.main-col').evaluate(e => e.inert), false);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [what, tall, wide] of [['phone', [390, 844], [844, 390]], ['large tablet, which has the hive sideways', [1024, 1366], [1366, 1024]]]) test(`turning a ${what}, and back, keeps the words, the open message and the closed team`, async () => {
  const { page, errors } = await open(tall[0], { touch: true, change: state => { list(state); } });
  try {
    await page.setViewportSize({ width: tall[0], height: tall[1] });
    const card = page.locator('.need', { has: page.locator('.need-asked', { hasText: 'run 5' }) }), group = page.locator('#overview-agents .team-bees-group').first();
    await group.locator('.team-bees-name').tap();
    await card.getByRole('button', { name: /^Show message/ }).tap();
    await card.getByRole('textbox').fill('Half a');
    for (const [width, height] of [wide, tall]) {
      await page.setViewportSize({ width, height });
      await page.locator(width > 1200 ? '.combs-box' : '#overview-agents .agents-panel').waitFor();
      assert.deepEqual([await page.locator('.combs-box').count(), await page.locator('#overview-agents').count()], width > 1200 ? [1, 0] : [0, 1]);
      assert.equal(await card.getByRole('textbox').inputValue(), 'Half a');
      assert.ok(await card.getByText('Run 5 has no use now.').isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.equal(await group.evaluate(d => d.open), false);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const anchoring of [true, false]) test(`the card in hand keeps its place and its words when the list above it grows, ${anchoring ? 'with' : 'without'} the browser's help`, async () => {
  const { page, errors, state } = await open(390);
  try {
    if (!anchoring) {
      // As Safari, which does not keep the place itself.
      await page.addInitScript(() => {
        const supports = CSS.supports.bind(CSS);
        CSS.supports = (...a) => a[0] !== 'overflow-anchor' && supports(...a);
        document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.overflowAnchor = 'none'; });
      });
      await page.reload();
      await page.locator('.team-mate').first().waitFor();
    }
    const box = page.locator('.need', { has: page.locator('.need-name', { hasText: 'owl' }) }).getByRole('textbox');
    await page.locator('.to-cards').tap();
    await box.fill('Half a');
    const before = (await box.boundingBox()).y, list = page.locator('#overview-agents'), height = (await list.boundingBox()).height;
    assert.ok((await list.boundingBox()).y + height < 0);
    const fox = state.recipients.find(r => r.user_id === 'fox');
    for (let i = 1; i < 9; i++) state.recipients.push({ ...fox, user_id: `new-fox-${i}` });
    await page.locator('.team-mate', { hasText: 'new-fox-8' }).waitFor({ state: 'attached' });
    await page.waitForTimeout(100);
    assert.ok((await list.boundingBox()).height > height + 80);
    assert.ok(Math.abs((await box.boundingBox()).y - before) < 2);
    assert.equal(await box.inputValue(), 'Half a');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('at 390px a long name leaves a finished task most of its row', async () => {
  const name = 'retired-20261229-smew-claude-opus-karanslinux';
  const { page, errors } = await open(390, { change: state => {
    for (const t of state.tasks) if (t.status === 'done') t.assignee = name;
  } });
  try {
    const row = page.locator('.finished summary').first();
    await row.waitFor();
    const [all, title] = [await row.boundingBox(), await row.locator('.finished-title').boundingBox()];
    assert.ok(title.width > all.width / 2, `${title.width} of ${all.width}px`);
    assert.match(await row.innerText(), / ago$/);
    const age = await row.locator('.finished-by').evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el.lastChild);
      return { end: range.getBoundingClientRect().right, room: el.getBoundingClientRect().right };
    });
    assert.ok(age.end <= age.room + 1, 'the time is not cut');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('at 390px the hint in an empty answer box is one line', async () => {
  const { page, errors } = await open(390);
  try {
    const boxes = page.locator('.need .composer textarea');
    await boxes.first().waitFor();
    for (const box of await boxes.all()) {
      const m = await box.evaluate(el => {
        const style = getComputedStyle(el), g = document.createElement('canvas').getContext('2d');
        g.font = style.font;
        return { hint: g.measureText(el.placeholder).width, room: el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
      });
      assert.ok(m.hint <= m.room, `${m.hint} in ${m.room}px`);
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('finished: since the last visit, with the note; "seen" starts the list again', async () => {
  const { page, errors } = await open();
  try {
    const titles = page.locator('.finished-title');
    assert.deepEqual(await titles.allTextContents(), ['Fix the tests that fail at night', 'Write the notes']);
    assert.match(await page.locator('.finished h2').innerText(), /in the last 24 hours/i);
    await titles.first().click();
    await page.locator('.finished').getByText('The clock was wrong.').waitFor();
    await page.locator('.finished').getByRole('button', { name: /open #60/ }).click();
    await page.locator('dialog[open]').getByText('Fix the tests that fail at night').first().waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'seen', exact: true }).click();
    await page.locator('.finished').getByText('nothing new; older ones').waitFor();
    // Another visit, after an hour away: since then.
    await page.evaluate(at => localStorage.setItem('agent-swarm:overview-visit', JSON.stringify({ since: at - 9000, seen: at - 1200 })), now);
    await page.reload();
    await titles.first().waitFor();
    assert.deepEqual(await titles.allTextContents(), ['Fix the tests that fail at night']);
    assert.match(await page.locator('.finished h2').innerText(), /since your last visit, 20m ago/i);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('nothing waits: the page says so, and machines that are fine take no room', async () => {
  const { page, errors } = await open(390, { change: state => {
    Object.assign(state, { waiting: [], stuck: [], nodes: state.nodes.filter(n => n.connected) });
    for (const r of state.recipients) Object.assign(r.activity, { status: 'idle', error: undefined });
  } });
  try {
    await page.getByRole('heading', { name: 'Nothing waits for you' }).waitFor();
    assert.equal(await page.locator('.to-cards').count(), 0);
    assert.equal(await page.locator('.need, .machine-lines, .need-rest').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a question that the hub does not list is no card and no line; it is in the chat', async () => {
  // What a worker writes that its queen gets to answer: the page does not look for question marks itself.
  const words = 'Run 6 is done. Shall I start run 7?';
  const { page, errors } = await open(390, { change: state => {
    state.waiting = state.waiting.filter(w => w.user_id !== 'bravo-3');
    state.messages.push({ id: 905, sender: 'bravo-3', recipient: 'owner', ts: now - 30, status: 'delivered', content: words, context: null, attachments: [] });
  } });
  try {
    assert.deepEqual(await page.locator('.need-name').allTextContents(), ['alpha-2', 'owl', 'alpha-1', 'bravo-2', 'charlie-2']);
    await page.locator('.need-rest summary').click();
    assert.match(await page.locator('.need-rest').innerText(), /2 more chats end[\s\S]*fox/);
    assert.ok(!(await page.locator('.need-rest').innerText()).includes('bravo-3'));
    assert.ok(!(await page.locator('body').innerText()).includes('Shall I start run 7?'));
    await page.goto(`${base}#/agent/bravo-3`);
    await page.getByText(words).first().waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a machine that is away has a line, also without agents', async () => {
  const { page } = await open();
  try { assert.deepEqual(await page.locator('.machine-lines li').allTextContents(), ['attic is away, last here 2h ago · 0 agents']); } finally { await page.close(); }
});

test('"+ task" and Alt+T open the window for a new task, for nobody yet', async () => {
  const { page, errors } = await open();
  try {
    const dialog = page.locator('dialog.task-dialog[open]');
    await page.locator('.overview-top').getByRole('button', { name: '+ task' }).click();
    await dialog.getByRole('heading', { name: 'New task', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    for (const at of ['#/', '#/chats']) {
      await page.goto(base + at);
      await page.locator('header.top, header').first().waitFor();
      await page.keyboard.press('Alt+t');
      await dialog.getByRole('heading', { name: 'New task', exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('what the old page kept in the browser is removed', async () => {
  const { page } = await open();
  try {
    await page.evaluate(() => { localStorage.setItem('agent-swarm-hive-team-pos', '{}'); localStorage.setItem('agent-swarm:mobile-agents-view', 'tiles'); });
    await page.reload();
    await page.locator('.comb-cell').first().waitFor();
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(k => /hive|mobile-agents/.test(k))), []);
  } finally { await page.close(); }
});

// Two questions of alpha-3 on the hub's list, and one of the owl that has no message.
const listed = (user_id, id, question, message, extra = {}) => ({ user_id, id, version: 2, why: 'asked', question, maybe_answered: false,
  message: { id: message ? id + 800 : null, ts: now - 600, content: message || question, context: null }, ...extra });
const list = state => { state.waiting = [listed('alpha-3', 1, 'May I start run 7?', 'Run 6 is done.\n\n**Question: May I start run 7?**'),
  listed('alpha-3', 2, 'Delete run 5?', 'Run 5 has no use now.'), listed('fox', 3, 'Which name?', null, { maybe_answered: true })]; };

test('questions of the list: each has a card and a draft of its own, and each answer names its question', async () => {
  const { page, errors, sent } = await open(1440, { change: list });
  try {
    const card = text => page.locator('.need', { hasText: text });
    assert.deepEqual(await page.locator('.need-asked').allTextContents(), ['May I start run 7?', 'Delete run 5?', 'Which name?']);
    assert.equal(await page.locator('div.need-text').count(), 0);
    assert.match(await card('Which name?').innerText(), /maybe answered/);
    await card('run 7').getByRole('textbox').fill('Yes');
    assert.equal(await card('run 5').getByRole('textbox').inputValue(), '');
    assert.equal(await card('run 7').getByRole('button', { name: 'no answer needed' }).isDisabled(), true);
    await card('run 5').getByRole('textbox').fill('No');
    await card('run 5').getByRole('textbox').press('Enter');
    await card('Which name?').getByRole('textbox').fill('Blue');
    await card('Which name?').getByRole('textbox').press('Enter');
    while (sent.length < 2) await page.waitForTimeout(50);
    assert.deepEqual(sent.map(s => [s.content, s.reply_to, s.seen_message_id]), [['No', 802, 802], ['> Which name?\n\nBlue', null, undefined]]);
    assert.equal(await card('run 7').getByRole('textbox').inputValue(), 'Yes');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a question of the list has its message behind a link; an open one stays so through a refresh', async () => {
  const { page, errors, state, sent } = await open(390, { change: list });
  try {
    const card = text => page.locator('.need', { has: page.locator('.need-asked', { hasText: text }) });
    const links = await card('run 7').locator('.need-actions > *').evaluateAll(all => all.map(a => a.getBoundingClientRect().top));
    assert.ok(links.length === 3 && Math.max(...links) - Math.min(...links) < 2, 'one row of links');
    // This one is no more than its question.
    assert.equal(await card('Which name?').getByRole('button', { name: /^(Show|Hide) message/ }).count(), 0);
    const box = card('run 5').getByRole('textbox'), inCard = async () => (await box.boundingBox()).y - (await card('run 5').boundingBox()).y, before = await inCard();
    await card('run 5').getByRole('button', { name: 'Show message from alpha-3' }).click();
    await card('run 5').getByText('Run 5 has no use now.').waitFor();
    assert.equal(await page.locator('div.need-text').count(), 1);
    assert.ok(Math.abs(await inCard() - before) < 1); // the box does not move
    await card('run 5').getByRole('textbox').fill('No');
    state.waiting = [listed('alpha-1', 9, 'A new one?', 'Something else.'), ...state.waiting];
    await card('A new one?').waitFor();
    assert.ok(await card('run 5').getByText('Run 5 has no use now.').isVisible());
    assert.equal(await card('run 5').getByRole('textbox').inputValue(), 'No');
    await card('run 5').getByRole('button', { name: 'Hide message' }).click();
    assert.equal(await page.locator('div.need-text').count(), 0);
    await card('run 5').getByRole('textbox').press('Enter');
    while (!sent.length) await page.waitForTimeout(50);
    assert.deepEqual([sent[0].content, sent[0].reply_to], ['No', 802]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

const ask = (user_id, id, content, why = 'question') => ({ user_id, why, message: { id, ts: now, content, context: null, notify: false } });

const background = state => {
  const shown = listed('alpha-3', 1, 'Which bee do you want?', 'Six bees, drawn at their real size.\n\n**Question: Which bee do you want?**');
  shown.message.attachments = [picture('a'), picture('b')];
  const only = listed('fox', 2, 'Is this the right blue?', 'Is this the right blue?');
  only.message.attachments = [picture('c')];
  const found = ask('owl', 903, 'Shall I send it to the reviewer now?');
  found.message.attachments = [picture('d')];
  const task = listed('charlie-1', 3, 'Which size?', null, { reason: 'The task has three sizes; the work stops until you choose.', tasks: [{ id: 63, title: 'Tidy the store' }] });
  state.waiting = [shown, only, task, found];
};

for (const width of [390, 1440]) test(`a question card leads to its background at ${width}px: the pictures of its message, its task, its reason`, async () => {
  const { page, errors } = await open(width, { change: background });
  try {
    const card = text => page.locator('.need', { hasText: text });
    const loaded = (at, n) => page.waitForFunction(([el, n]) => { const all = [...el.querySelectorAll('.attachment-list img')]; return all.length === n && all.every(i => i.complete && i.naturalWidth); }, [at, n]);
    const bee = card('Which bee');
    assert.equal(await bee.locator('img').count(), 0);
    await bee.getByRole('button', { name: 'Show message and 2 pictures from alpha-3' }).click();
    await loaded(await bee.elementHandle(), 2);
    assert.ok(await bee.getByText('Six bees, drawn').isVisible());
    assert.equal(await bee.locator('.image-link').first().getAttribute('href'), `/attachments/${picture('a')}`);
    assert.match(await bee.getByRole('link', { name: 'open chat' }).getAttribute('href'), /alpha-3\?m=801$/);
    // Its words say no more than the question.
    await card('right blue').getByRole('button', { name: 'Show 1 picture from fox' }).click();
    await loaded(await card('right blue').elementHandle(), 1);
    assert.equal(await card('right blue').locator('div.need-text').count(), 0);
    // A message that is on the card has its pictures there too.
    assert.equal(await card('to the reviewer').locator('.attachment-list img').count(), 1);
    // No message: the reason and the task, and no chat that holds nothing about it.
    const size = card('Which size');
    assert.ok(await size.getByText('The task has three sizes').isVisible());
    assert.equal(await size.getByRole('link', { name: 'open chat' }).count(), 0);
    assert.equal(await size.getByRole('button', { name: /^Show/ }).count(), 0);
    await size.getByRole('textbox').fill('Small');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/cards-${width}.png`, fullPage: true });
    await size.getByRole('link', { name: '#63 Tidy the store' }).click();
    await page.locator('dialog.task-details[open]').getByRole('heading', { name: 'Tidy the store' }).waitFor();
    await page.locator('dialog.task-details').getByRole('button', { name: 'close', exact: true }).click();
    assert.equal(await page.evaluate(() => location.hash), '#/');
    assert.equal(await size.getByRole('textbox').inputValue(), 'Small');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// `anchors` off: Safari, which the owner's Mac app and phone use, does not
// keep the place when a picture above it loads.
for (const anchors of [true, false]) test(`"open chat" goes to a message that is days old${anchors ? '' : ', without scroll anchoring'}`, async () => {
  const { page, errors } = await open(390, { change: state => {
    background(state);
    state.history = Array.from({ length: 700 }, (_, i) => ({ id: 700 + i, sender: i % 2 ? 'alpha-3' : 'owner', recipient: i % 2 ? 'owner' : 'alpha-3', content: `message ${700 + i}`,
      ts: now - 4 * 86400 + i * 60, status: 'delivered', attachments: i > 80 && i < 101 ? [picture('e')] : [] }));
  } });
  if (!anchors) await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
  try {
    await page.locator('.need', { hasText: 'Which bee' }).getByRole('link', { name: 'open chat' }).click();
    const target = page.locator('[data-message-id="801"]');
    await target.and(page.locator('.reply-highlight')).waitFor();
    await page.waitForTimeout(1500); // the pictures above it load
    const box = await target.boundingBox(), view = await page.locator('.msgs').first().boundingBox();
    assert.ok(box.y >= view.y && box.y + box.height <= view.y + view.height, JSON.stringify({ box, view }));
    // The reader moves on, and a picture that loads later does not pull them back.
    await page.locator('.msgs').first().evaluate((el, wheel) => { if (wheel) el.dispatchEvent(new WheelEvent('wheel')); el.scrollTop += 900; }, anchors);
    await page.waitForTimeout(100);
    const place = () => page.locator('.msgs').first().evaluate(el => el.scrollTop), left = await place();
    await page.locator('[data-message-id="830"]').evaluate(el => { el.style.minHeight = '200px'; });
    await page.waitForTimeout(200);
    assert.ok(Math.abs(await place() - left) < 210);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [what, next] of [['asks something else', ask('owl', 950, 'Shall I delete the old backup too?')], ['writes something else', ask('owl', 950, 'I go on with the tests.', 'last')], ['has its answer', null]]) {
  test(`a card in use stays when its agent ${what}: the words answer what the owner read, also after a reload`, async () => {
    const { page, errors, state, sent } = await open(390);
    const card = page.locator('.need', { hasText: 'to the reviewer now' }), box = card.getByRole('textbox');
    const change = async () => {
      state.waiting = [ask('alpha-3', 951, 'And which color?'), ...(next ? [next] : []), ...state.waiting.filter(w => w.user_id !== 'owl')];
      await page.locator('.need', { hasText: 'which color' }).waitFor();
    };
    try {
      await box.click();
      await page.keyboard.type('Yes, ');
      const before = await box.boundingBox();
      await change();
      await card.locator('.need-changed').filter({ hasText: next ? 'owl wrote again' : 'waits no longer' }).waitFor();
      await page.keyboard.type('do');
      assert.equal(await box.inputValue(), 'Yes, do');
      // Nothing above it came or went; only the line in the card itself is new.
      assert.ok(Math.abs((await box.boundingBox()).y - before.y) < 60);
      await page.reload();
      await box.waitFor();
      assert.equal(await box.inputValue(), 'Yes, do');
      if (next?.why === 'question') assert.equal(await page.locator('.need', { hasText: 'old backup' }).getByRole('textbox').inputValue(), '');
      await box.press('Enter');
      await card.waitFor({ state: 'detached' });
      assert.deepEqual(sent.map(s => [s.content, s.reply_to, s.seen_message_id]), [['Yes, do', 903, 903]]);
      await page.waitForFunction(() => localStorage.getItem('agent-swarm:overview-answers') === '[]'); // a moment after the card
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('an answer that cannot go out keeps its card, also when the question is gone', async () => {
  const { page, state, card } = await open();
  try {
    await page.route('**/owner/send', route => route.fulfill({ status: 422, json: { detail: { error: 'the hub said no' } } }));
    await card('owl').getByRole('textbox').fill('Yes');
    await card('owl').getByRole('textbox').press('Enter');
    await card('owl').locator('.need-sent.failed').waitFor();
    state.waiting = state.waiting.filter(w => w.user_id !== 'owl');
    await page.reload();
    await card('owl').locator('.need-sent.failed').getByText('the hub said no').waitFor();
  } finally { await page.close(); }
});

test('with many cards the first ten show, and the rest on a tap', async () => {
  const { page } = await open(390, { change: s => { s.waiting = Array.from({ length: 30 }, (_, i) => ask(`alpha-${i % 9 + 1}`, 900 + i, `Question ${i}?`)); } });
  try {
    assert.equal(await page.locator('.need').count(), 10);
    assert.match(await page.locator('.overview-top').innerText(), /33 things wait/);
    await page.getByRole('button', { name: 'show all 33' }).click();
    assert.equal(await page.locator('.need').count(), 33);
  } finally { await page.close(); }
});

test('"no answer needed" closes a question of the list on the hub; put back opens it; a change meanwhile is said', async () => {
  const { page, errors, state } = await open(390, { change: list });
  const calls = [];
  let status = 200;
  await page.route('**/waiting/*/*', route => {
    const [, id, step] = new URL(route.request().url()).pathname.match(/waiting\/(\d+)\/(\w+)$/);
    calls.push([+id, step, route.request().postDataJSON()]);
    const entry = state.waiting.find(e => e.id === +id);
    if (status === 200) { entry.closed = step === 'close'; entry.version += 1; }
    return route.fulfill({ status, json: status === 200 ? entry : { detail: 'entry changed, reload it' } });
  });
  const card = page.locator('.need', { hasText: 'run 7' });
  try {
    status = 409;
    await card.getByRole('button', { name: 'no answer needed' }).click();
    await card.getByText('It changed meanwhile').waitFor();
    status = 200;
    await card.getByRole('button', { name: 'no answer needed' }).click();
    await card.waitFor({ state: 'detached' });
    await page.locator('.need-rest > summary').click();
    await page.getByRole('button', { name: 'put back' }).click();
    await card.waitFor();
    assert.deepEqual(calls, [[1, 'close', { version: 2 }], [1, 'close', { version: 2 }], [1, 'reopen', { version: 3 }]]);
    assert.equal(await page.evaluate(() => localStorage.getItem('agent-swarm:overview-aside')), null);
    await fit(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('spoken words go to the question they were spoken for, though the agent asks another one meanwhile', async () => {
  const { page, errors, state, sent } = await open(390);
  const card = page.locator('.need', { hasText: 'to the reviewer now' });
  try {
    await card.getByRole('button', { name: 'Dictate a message' }).tap();
    await card.getByRole('button', { name: 'Stop dictation' }).waitFor();
    state.waiting = [ask('owl', 950, 'Shall I delete the old backup too?'), ...state.waiting.filter(w => w.user_id !== 'owl')];
    await page.locator('.need', { hasText: 'old backup' }).waitFor();
    await card.getByRole('button', { name: 'Stop dictation' }).tap();
    await page.waitForFunction(() => [...document.querySelectorAll('.need textarea')].filter(t => t.value === 'Yes, do it').length === 1);
    assert.equal(await card.getByRole('textbox').inputValue(), 'Yes, do it');
    await card.getByRole('button', { name: 'send', exact: true }).tap();
    await card.waitFor({ state: 'detached' });
    assert.deepEqual(sent.map(m => [m.content, m.reply_to, m.seen_message_id]), [['Yes, do it', 903, 903]]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const wait of [0, 40, 300]) test(`a typed answer goes out while an older recording gets its words, ${wait} ms before the hub's answer: the card stays, with the words`, async () => {
  const { page, errors, sent } = await open(390);
  const card = page.locator('.need', { hasText: 'to the reviewer now' });
  let release, sound = { status: 400, json: { detail: { error: 'bad sound' } } };
  const go = new Promise(resolve => { release = resolve; });
  await page.route('**/voice/transcribe', async r => { if (!sound.status) setTimeout(release, wait); await r.fulfill(sound); });
  await page.route('**/owner/send', async r => { await go; await r.fallback(); });
  try {
    await card.getByRole('button', { name: 'Dictate a message' }).tap();
    await card.getByRole('button', { name: 'Stop dictation' }).tap();
    const again = card.getByRole('button', { name: 'try again' });
    await again.waitFor();
    await card.getByRole('textbox').fill('Typed');
    await page.waitForTimeout(900); // the pause after a failed recording
    sound = { json: { text: 'Yes, do it' } };
    await card.getByRole('button', { name: 'send', exact: true }).tap();
    await again.tap();
    await page.waitForFunction(() => [...document.querySelectorAll('.need textarea')].some(t => t.value === 'Yes, do it'));
    while (!sent.length) await page.waitForTimeout(50);
    await page.waitForTimeout(1500); // longer than a card is held after the last touch
    assert.equal(await card.getByRole('textbox').inputValue(), 'Yes, do it');
    assert.deepEqual(sent.map(m => m.content), ['Typed']);
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('agent-swarm:recording:')).length), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a message from the chat, typed or by walkie-talkie, says what was in sight; not when scrolled up', async () => {
  const chat = s => { s.messages = Array.from({ length: 40 }, (_, i) => ({ id: 800 + i, sender: i % 2 ? 'owl' : 'owner', recipient: i % 2 ? 'owner' : 'owl', content: `Message ${i} `.repeat(12), ts: now - 4000 + i, status: 'delivered', attachments: [], context: null })); };
  const { page, errors, sent } = await open(1440, { change: chat, hash: '#/agent/owl' });
  const say = async text => { const n = sent.length, box = page.locator('.composer textarea'); await box.fill(text); await box.press('Enter'); while (sent.length === n) await page.waitForTimeout(40); };
  try {
    await page.getByText('Message 39').first().waitFor();
    await page.waitForTimeout(300);
    await say('one');
    assert.equal(sent[0].seen_message_id, 839);
    const log = page.locator('.msgs');
    await log.evaluate(el => { el.scrollTop = 0; });
    await page.locator('.jump-bottom').waitFor();
    await say('two');
    assert.equal('seen_message_id' in sent[1], false);
    if (await page.locator('.jump-bottom').count()) await page.locator('.jump-bottom').click();
    await page.locator('.jump-bottom').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Walkie-talkie mode' }).click();
    await page.locator('.walkie-talk').click();
    await page.locator('.walkie-talk[aria-pressed=true]').waitFor();
    await page.waitForTimeout(500);
    await page.locator('.walkie-talk').click();
    while (sent.length < 3) await page.waitForTimeout(40);
    assert.deepEqual([sent[2].content, sent[2].seen_message_id], ['Yes, do it', 839]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('after a hub restart the hive does not say that agents work, or that none does', async () => {
  const unknown = (s, n) => s.recipients.slice(0, n).forEach(r => { r.activity = { status: 'unknown', since: now }; });
  const { page, state } = await open(1440, { change: s => unknown(s, 99) });
  try {
    const count = page.locator('.combs-box h2 .count');
    assert.equal(await count.textContent(), '· 20, not known yet if they work');
    assert.equal(await page.locator('.comb-cell.works, .comb-busy').count(), 0);
    state.recipients.slice(3).forEach((r, i) => { r.activity = { status: i ? 'idle' : 'working', since: now }; });
    await count.filter({ hasText: '1 of 20 work, 3 not known yet' }).waitFor();
  } finally { await page.close(); }
});

for (const width of [390, 1440]) test(`the brief's closed list links to the evidence and can put the question back at ${width}px`, async () => {
  const closed = { id: 41, version: 3, why: 'asked', user_id: 'owl', closed: true,
    message: { id: 90541, ts: now - 800, content: 'May I remove the old lock file?' },
    resolution: { sender: 'alpha-1', id: 90547, ts: now - 300 } };
  const { page, errors, state } = await open(width, { change: s => { s.waiting = [closed]; } });
  const calls = [];
  await page.route('**/waiting/41/reopen', route => {
    calls.push(route.request().postDataJSON());
    state.waiting = [{ ...closed, version: 4, closed: false, resolution: undefined }];
    return route.fulfill({ json: { ok: true } });
  });
  try {
    const panel = page.locator('.brief-closed');
    const question = page.locator('.need', { hasText: 'old lock file' });
    assert.equal(await question.count(), 0);
    await panel.getByText('Closed by the brief', { exact: false }).click();
    const source = panel.getByRole('link', { name: /old lock file/ });
    assert.equal(await source.getAttribute('href'), '#/agent/owl?m=90541');
    const evidence = panel.getByRole('link', { name: /Settled by alpha-1/ });
    assert.equal(await evidence.getAttribute('href'), '#/agent/alpha-1?m=90547');
    if (width === 390) await fit(page);
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
    await panel.getByRole('button', { name: 'put back' }).click();
    await question.waitFor();
    assert.deepEqual(calls, [{ version: 3 }]);
    assert.equal(await panel.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// One question asked three times in other words, and another decision of the same agent.
const ago = (minutes, w) => ({ ...w, message: { ...w.message, ts: now - minutes * 60 } });
const three = state => { state.waiting = [ago(1, listed('alpha-3', 34, 'Merge the seven pull requests?', 'All seven are green.')), ago(50, listed('alpha-3', 20, 'Delete run 5?', 'Run 5 has no use now.')),
  ago(23, listed('alpha-3', 30, 'May I merge the seven?', 'Six are green.', { maybe_answered: true })), ago(11, listed('alpha-3', 32, 'Shall I also merge the fix requests?', 'The last one is green.', { maybe_answered: true })),
  ago(5, listed('fox', 40, 'Which name?', 'Two names are free.', { maybe_answered: true })), ago(9, listed('fox', 39, 'Which color?', 'Two colors are free.', { maybe_answered: true }))]; };
const asks = page => page.locator('.need-asked').allTextContents();

for (const width of [390, 1440]) {
  test(`questions that may have an answer fold under the agent's newest card, at ${width}px`, async () => {
    const { page, errors, sent } = await open(width, { change: three });
    try {
      assert.deepEqual(await asks(page), ['Merge the seven pull requests?', 'Delete run 5?', 'Which name?']);
      assert.match(await page.locator('.overview-top h2').innerText(), /^6 things wait for you/);
      assert.equal(await page.locator('.need').count(), 6); // with a screen, a stuck agent and an error
      const fold = page.getByRole('button', { name: '2 earlier questions, maybe answered' });
      assert.equal(await page.getByRole('button', { name: '1 earlier question, maybe answered' }).count(), 1);
      assert.equal(await fold.getAttribute('aria-expanded'), 'false');
      if (width === 390) assert.ok((await fold.boundingBox()).height >= 44);
      await fold.click();
      assert.deepEqual(await asks(page), ['Merge the seven pull requests?', 'Shall I also merge the fix requests?', 'May I merge the seven?', 'Delete run 5?', 'Which name?']);
      assert.match(await page.locator('.overview-top h2').innerText(), /^6 things/);
      // With all that a card has.
      const old = page.locator('.need', { hasText: 'May I merge the seven?' });
      await old.getByRole('button', { name: 'Show message' }).click();
      await old.getByText('Six are green.').waitFor();
      assert.match(await old.getByRole('link', { name: 'open chat' }).getAttribute('href'), /m=830$/);
      assert.equal(await old.getByRole('button', { name: 'no answer needed' }).isEnabled(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await old.getByRole('textbox').fill('Yes, all seven');
      await old.getByRole('textbox').press('Enter');
      while (!sent.length) await page.waitForTimeout(50);
      assert.deepEqual(sent.map(s => [s.recipient, s.content, s.reply_to]), [['alpha-3', 'Yes, all seven', 830]]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  test(`words in a card are safe when it would fold, in a fold and after a reload, at ${width}px`, async () => {
    const { page, errors, state, sent } = await open(width, { change: three });
    const need = text => page.locator('.need', { hasText: text });
    try {
      // In the fold: a new question comes, and the box stays where it is, with the cursor.
      await page.getByRole('button', { name: '2 earlier questions' }).click();
      const box = need('May I merge the seven?').getByRole('textbox');
      await box.click();
      await page.keyboard.type('Yes, ');
      const y = (await box.boundingBox()).y;
      state.waiting = [ago(0, listed('alpha-3', 36, 'Close the old issue?', 'It is fixed.')), ...state.waiting];
      state.waiting.find(w => w.id === 34).maybe_answered = true;
      await need('Close the old issue?').waitFor();
      await page.keyboard.type('all');
      assert.equal(await box.inputValue(), 'Yes, all');
      assert.ok(Math.abs((await box.boundingBox()).y - y) < 60);
      // Later the others fold; the one with words shows, also in a closed fold and after a reload.
      await page.evaluate(() => document.activeElement.blur());
      await need('Merge the seven pull requests?').and(page.locator('.need-under')).waitFor();
      await page.getByRole('button', { name: '3 earlier questions' }).click();
      await page.reload();
      await need('Close the old issue?').waitFor();
      assert.deepEqual((await asks(page)).filter(t => t !== 'Which name?'), ['Close the old issue?', 'May I merge the seven?', 'Delete run 5?']);
      assert.equal(await box.inputValue(), 'Yes, all');
      await box.press('Enter');
      while (!sent.length) await page.waitForTimeout(50);
      assert.deepEqual(sent.map(s => [s.content, s.reply_to]), [['Yes, all', 830]]);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const width of [390, 1440]) for (const place of ['alone', 'in a fold']) for (const [how, text] of [['with the same text', 'mark the PRs ready'], ['in other words', 'Mark the PRs ready and merge them?']])
  test(`"yes" in the box stays an answer to what the owner read when the question comes again ${how}, ${place}, at ${width}px`, async () => {
  const old = listed('alpha-3', 30, 'Mark the PRs ready?', 'All are green.', { maybe_answered: place !== 'alone' });
  const { page, errors, state, sent } = await open(width, { change: s => { s.waiting = [...(place === 'alone' ? [] : [ago(1, listed('alpha-3', 31, 'Delete run 5?', 'No use.'))]), ago(9, old)]; } });
  const need = text => page.locator('.need', { hasText: text }), card = need('Mark the PRs ready?');
  const next = page.locator('.need', { has: page.locator('.need-asked', { hasText: new RegExp(`^${text.replace('?', '\\?')}$`) }) });
  try {
    if (place !== 'alone') await page.getByRole('button', { name: '1 earlier question' }).click();
    await card.getByRole('textbox').click();
    await page.keyboard.type('yes');
    state.waiting = [ago(0, listed('alpha-3', 34, text, 'And one more.')), ...state.waiting.filter(w => w.id !== 30)];
    await next.waitFor();
    // Two cards: the old one with "yes", and the new one with an empty box.
    assert.equal(await page.locator('.need-asked', { hasText: /mark the PRs ready/i }).count(), 2);
    assert.equal(await card.getByRole('textbox').inputValue(), 'yes');
    assert.equal(await next.getByRole('textbox').inputValue(), '');
    await card.locator('.need-changed').getByText('This box still answers the question above.').waitFor();
    await card.getByRole('button', { name: 'Show message' }).click();
    await card.getByText('All are green.').waitFor();
    await card.getByRole('textbox').press('Enter');
    while (!sent.length) await page.waitForTimeout(50);
    assert.deepEqual(sent.map(s => [s.content, s.reply_to]), [['yes', 830]]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// An animated shadow or colour is painted again in every frame, also in an idle page.
for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`the pulsing dots ${reducedMotion === 'reduce' ? 'are still with reduced motion' : 'only scale and fade'}`, async () => {
    const { page, errors } = await open(1440);
    try {
      await page.emulateMedia({ reducedMotion });
      await page.locator('.status.attention').first().waitFor();
      const endless = await page.evaluate(() => document.getAnimations()
        .filter(a => a.effect.getTiming().iterations === Infinity && a.effect.target.matches('.beacon, .status'))
        .map(a => Object.keys(Object.assign({}, ...a.effect.getKeyframes())).filter(k => !['offset', 'computedOffset', 'easing', 'composite'].includes(k)).sort().join()));
      if (reducedMotion === 'reduce') assert.deepEqual(endless, []);
      else {
        assert.ok(endless.length >= 2, 'the header and an agent pulse');
        assert.deepEqual([...new Set(endless)], ['opacity,transform']);
      }
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('the team groups store what is folded only when that changes', async () => {
  const { page, errors } = await open(1440);
  try {
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem;
      window.folds = [];
      Storage.prototype.setItem = function (key, value) {
        if (key === 'agent-swarm:collapsed-teams') window.folds.push(value);
        return set.call(this, key, value);
      };
    });
    await page.reload();
    const group = page.locator('.team-bees-group').first();
    await group.waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => window.folds), [], 'nothing on the first drawing');
    for (const count of [1, 2]) {
      await group.locator('.team-bees-name').click();
      await page.waitForFunction(n => window.folds.length === n, count);
    }
    assert.equal(await page.evaluate(() => window.folds[1]), '[]');
    assert.ok(await group.evaluate(el => el.open));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
