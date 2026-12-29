// The page's text forms (text-form.js): a comment, a board post and reply, the
// note that completes a task, the owner's note and the edit of a task. The new
// task form has its own tests (task-voice, task-hold).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { THEMES } from '../src/theme.js';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';
import { fit } from './fixtures/page.js';
import { stubs } from './fixtures/voice-stubs.js';

let browser, base;
launch(started => ({ browser, base } = started));

const later = ms => new Promise(resolve => setTimeout(resolve, ms));
const WORDS = 'spoken words';

const card = page => page.locator('.tcard').filter({ has: page.locator('.tid', { hasText: '#73' }) });
const openTask = async page => {
  await card(page).locator('.task-open').first().click();
  await page.locator('.task-details .task-thread-form').waitFor();
};
// Where each form is, the request it makes and the text in it.
const FORMS = {
  comment: { hash: '#/board?team=1', open: openTask, form: '.task-thread-form', box: 'Comment on task #73',
    sent: ['POST', /\/tasks\/73\/comments$/, b => b.body] },
  'board post': { hash: '#/board?team=1&view=forum', form: '.board-composer', box: 'New post', sent: ['POST', /\/teams\/1\/board$/, b => b.body] },
  'board reply': { hash: '#/board?team=1&post=7', form: '.board-composer', box: 'Reply', sent: ['POST', /\/teams\/1\/board$/, b => b.body] },
  'verification note': { hash: '#/board?team=1', open: page => card(page).getByRole('button', { name: 'complete task' }).click(),
    form: '.task-verification', box: 'Verification note for task #73', sent: ['PATCH', /\/tasks\/73$/, b => b.note] },
  'your note': { hash: '#/agent/stoat', open: async page => {
    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    await page.getByRole('button', { name: /owner note for stoat/ }).click();
  }, form: '.owner-note form', box: 'Your note for stoat', sent: ['PUT', /\/agents\/stoat\/owner-note$/, b => b.text] },
  'task edit': { hash: '#/tasks', open: async page => {
    await page.getByRole('button', { name: 'Edit task #73' }).click();
  }, form: '.h-edit', box: 'Description', sent: ['PATCH', /\/tasks\/73$/, b => b.description] },
};

async function open(name, { width = 1280, theme, note } = {}) {
  const { hash, open: show, form: selector, box: label, sent: [method, path, textOf] } = FORMS[name];
  const phone = width < 500;
  const { page, errors } = await openPage(browser, { viewport: { width, height: 900 }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });
  await page.addInitScript(stubs);
  await page.addInitScript(() => localStorage.setItem('agent-swarm.history.groupByTeam', '0'));
  if (theme) await page.addInitScript(t => localStorage.setItem('agent-swarm:theme', t), theme);
  const state = fixture();
  for (const task of state.tasks) task.team_id ??= 1;
  if (note) state.recipients.find(r => r.user_id === 'stoat').owner_note = note;
  const sent = [], control = { reply: null, words: async () => WORDS, spoken: 0 };
  const post = { id: 7, team_id: 1, body: 'A post', author: 'stoat', created_at: state.now, subject: null, reply_to: null, preview: 'A post', mentions_me: false, replies: 0 };
  await mock(page, state);
  await page.route(/\/voice$/, r => r.fulfill({ json: { voices: ['eve'], default_voice: 'eve', max_text: 5000, max_audio_bytes: 10485760, stt: true, tts: true } }));
  await page.route('**/voice/transcribe', async r => { control.spoken++; const words = await control.words(); await r.fulfill(typeof words === 'string' ? { json: { text: words } } : words).catch(() => {}); });
  await page.route(/\/tasks\?compact=true$/, r => r.fulfill({ json: { tasks: state.tasks } }));
  await page.route(/\/teams\/1\/board(\/7)?(\?.*)?$/, r => r.fulfill({ json: r.request().url().includes('/board/7') ? { post, replies: [] }
    : { team_id: 1, name: 'agent-swarm', archived: false, posts: [post], has_older: false, has_newer: false, unread: 0 } }));
  await page.route(path, async r => {
    if (r.request().method() !== method) return r.fallback();
    sent.push(textOf(r.request().postDataJSON()));
    const reply = await control.reply?.();
    if (reply) return r.fulfill(reply);
    return r.fulfill({ status: method === 'POST' ? 201 : 200, json: { ok: true, id: 50 + sent.length, task: state.tasks[0],
      comment: {}, deliveries: [{ ok: true, status: 'delivered', recipient: 'stoat', message_id: 5 }] } });
  });
  await page.goto(base + hash);
  await show?.(page);
  const form = page.locator(selector).first(), box = form.getByRole('textbox', { name: label, exact: true });
  await box.waitFor();
  const until = async (check, what) => { for (let i = 0; i < 200; i++) { if (await check()) return; await later(25); } assert.fail(`timed out: ${what}`); };
  const mic = () => box.locator('xpath=..').getByRole('button', { name: /^Dictate/ });
  const stop = () => form.getByRole('button', { name: 'Stop dictation' });
  return { page, errors, state, sent, control, form, box, until, mic, stop, keys: {
    hold: async () => { for (const key of ['Control', 'Shift', 'KeyD']) await page.keyboard.down(key); },
    letGo: async () => { for (const key of ['KeyD', 'Shift', 'Control']) await page.keyboard.up(key); },
  } };
}

for (const name of Object.keys(FORMS)) {
  test(`${name}: Enter submits once, Shift + Enter makes a line, a composition's Enter does nothing`, async () => {
    const { page, errors, sent, box, until, control } = await open(name);
    let answer;
    control.reply = () => new Promise(resolve => { answer = resolve; });
    try {
      await box.fill('One');
      await box.press('Shift+Enter');
      await page.keyboard.type('Two');
      assert.equal(await box.inputValue(), 'One\nTwo');
      await box.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
      await later(100);
      assert.deepEqual(sent, []);
      // Held, and pressed again while the first is on its way.
      for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      await until(() => answer, 'the request');
      await page.keyboard.press('Enter');
      await later(100);
      assert.deepEqual(sent, ['One\nTwo']);
      assert.equal(await box.inputValue(), 'One\nTwo', 'no line was added');
      answer({ status: 422, json: { detail: { error: 'refused here' } } });
      await page.getByText(/refused here/).first().waitFor();
      assert.equal(await box.inputValue(), 'One\nTwo', 'kept after a refusal');
      assert.equal(await box.evaluate(el => el === document.activeElement), true, 'the cursor stays in the box');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  test(`${name}: words go in at the cursor, and Enter during a dictation waits for them`, async () => {
    const { page, errors, sent, control, box, mic, stop, keys, until } = await open(name);
    try {
      await box.fill('Now today');
      await box.evaluate(el => { el.focus(); el.setSelectionRange(3, 3); });
      await keys.hold(); await stop().waitFor(); await later(400); await keys.letGo();
      await until(async () => await box.inputValue() === `Now ${WORDS} today`, 'the words');
      await later(200);
      assert.deepEqual(sent, [], 'letting the keys go submits nothing');
      let answer;
      control.words = () => new Promise(resolve => { answer = resolve; });
      await mic().click(); await stop().waitFor();
      await box.focus(); await page.keyboard.press('Enter');
      await until(() => answer, 'the recording');
      await page.keyboard.press('Enter');
      await later(100);
      assert.deepEqual(sent, [], 'nothing goes before the words are in');
      answer('and more');
      await until(() => sent.length, 'the request');
      assert.deepEqual(sent, [`Now ${WORDS} and more today`]);
      assert.equal(control.spoken, 2);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  test(`${name}: fits a phone, and Enter submits there as in the chat`, async () => {
    const { page, errors, sent, box, mic, until } = await open(name, { width: 390 });
    try {
      assert.equal(await box.evaluate(el => getComputedStyle(el).fontSize), '16px', 'no zoom on iOS');
      const [field, button] = [await box.boundingBox(), await mic().boundingBox()];
      assert.ok(field.width > 180 && button.x + button.width <= 390, JSON.stringify([field, button]));
      await fit(page);
      await box.fill('From the phone');
      await box.press('Enter');
      await until(() => sent.length, 'the request');
      assert.deepEqual(sent, ['From the phone']);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

// Away from the form and back to it, on a phone.
const elsewhere = async page => {
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
  await page.evaluate(() => { location.hash = '#/chats'; });
};
const backTo = async (page, name) => {
  await page.evaluate(hash => { location.hash = hash; }, FORMS[name].hash);
  await FORMS[name].open?.(page);
};
const keptItems = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('agent-swarm:recording:')).length);

for (const name of Object.keys(FORMS)) test(`${name}: leaving while it records keeps the words for this form, and sends nothing`, async () => {
  const { page, errors, sent, control, form, box, mic, stop, until } = await open(name, { width: 390 });
  try {
    await mic().click(); await stop().waitFor();
    await elsewhere(page);
    await form.waitFor({ state: 'detached' });
    await until(() => control.spoken === 1, 'the upload');
    await backTo(page, name);
    await until(async () => (await box.inputValue()).includes(WORDS), 'the words in the form');
    await until(async () => await keptItems(page) === 0, 'nothing left on the device');
    assert.equal(await page.evaluate(() => window.__micStops), 1);
    assert.deepEqual(sent, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const name of ['verification note', 'your note', 'task edit']) for (const phase of ['recording', 'transcribing']) test(`${name}: Cancel while it is ${phase} drops the recording`, async () => {
  const { page, errors, sent, control, form, box, mic, stop, until } = await open(name, { width: 390 });
  let answer;
  control.words = () => new Promise(resolve => { answer = () => resolve(WORDS); });
  try {
    await mic().click(); await stop().waitFor();
    if (phase === 'transcribing') { await stop().click(); await until(() => answer, 'the upload'); }
    await form.getByRole('button', { name: 'cancel' }).click();
    await form.waitFor({ state: 'detached' });
    await until(async () => await keptItems(page) === 0, 'nothing left on the device');
    answer?.();
    await later(300);
    assert.equal(control.spoken, phase === 'transcribing' ? 1 : 0);
    if (name === 'your note') await page.getByRole('button', { name: /owner note for stoat/ }).click(); else await FORMS[name].open(page);
    await later(300);
    assert.equal((await box.inputValue()).includes(WORDS), false);
    assert.equal(await page.evaluate(() => window.__micStops), 1);
    assert.deepEqual(sent, []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// The mic button loses the focus when it is switched off, so nothing on the
// page has it when the words come. The form takes the hold keys only if the
// focus is put back into it.
for (const words of [WORDS, '']) test(`the hold keys work after the mic button was clicked, ${words ? 'and the words follow each other' : 'also when nothing was said'}`, async () => {
  const { page, errors, control, box, until, mic, stop, keys } = await open('board post');
  control.words = async () => words;
  try {
    await box.fill('Now please');
    await box.evaluate(el => el.setSelectionRange(3, 3));
    await mic().click(); await stop().click();
    await until(async () => control.spoken === 1 && await box.evaluate(el => el === document.activeElement), 'the cursor back in the box');
    if (words) assert.equal(await box.inputValue(), `Now ${WORDS} please`);
    await keys.hold(); await stop().waitFor(); await later(400); await keys.letGo();
    await until(() => control.spoken === 2, 'the second dictation');
    await until(async () => await box.inputValue() === (words ? `Now ${WORDS} ${WORDS} please` : 'Now please'), 'the words');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// The words of an older recording come while the form is on its way to the hub.
const REFUSED = { status: 400, json: { detail: { error: 'bad sound' } } };
const again = page => page.locator('.kept-recording').getByRole('button', { name: 'try again' });
async function sendWithWordsOnTheWay(name, wait, answer) {
  const it = await open(name, { width: 390 });
  const { page, control, form, box, mic, stop, until, sent } = it;
  let release;
  const go = new Promise(resolve => { release = resolve; });
  control.words = async () => REFUSED;
  await mic().click(); await stop().click();
  await again(page).waitFor();
  await box.fill('Typed'); await later(900); // the pause after a failed recording
  control.words = async () => { setTimeout(release, wait); return WORDS; };
  control.reply = async () => { await go; return answer; };
  await box.press('Enter');
  await until(() => sent.length === 1, 'the request');
  await again(page).click();
  if (wait === 300) await page.locator('.kept-recording').filter({ hasText: 'waits until this is sent' }).waitFor();
  await until(async () => await keptItems(page) === 0 || !await form.isVisible(), 'the words placed, or the form closed');
  await later(300);
  assert.deepEqual(sent, ['Typed']);
  return it;
}
const CLOSES = ['verification note', 'your note', 'task edit'];
for (const name of Object.keys(FORMS)) for (const wait of [0, 40, 300]) test(`${name}: words that come ${wait} ms before the hub's answer wait, and are in the form after it`, async () => {
  const { page, errors, box, form, until } = await sendWithWordsOnTheWay(name, wait);
  try {
    if (CLOSES.includes(name)) {
      await form.waitFor({ state: 'detached' });
      if (name === 'your note') await page.getByRole('button', { name: /owner note for stoat/ }).click(); else await FORMS[name].open(page);
    }
    await until(async () => (await box.inputValue()).includes(WORDS), 'the words in the form');
    await until(async () => await keptItems(page) === 0, 'nothing left on the device');
    await later(200);
    const text = await box.inputValue();
    assert.equal(text.split(WORDS).length, 2, text);
    assert.equal(text.includes('Typed'), false, text);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const name of Object.keys(FORMS)) test(`${name}: refused while words are on their way, it keeps the text and gets the words`, async () => {
  const { page, errors, box, until } = await sendWithWordsOnTheWay(name, 40, { status: 400, json: { detail: { error: 'no' } } });
  try {
    await until(async () => (await box.inputValue()) === `Typed ${WORDS}`, 'typed text and words');
    await until(async () => await keptItems(page) === 0, 'nothing left on the device');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('your note: words that come while it is cleared are in the next one', async () => {
  const it = await open('your note', { note: 'An old note' });
  const { page, errors, sent, control, form, box, mic, stop, until } = it;
  let release;
  const go = new Promise(resolve => { release = resolve; });
  try {
    control.words = async () => REFUSED;
    await mic().click(); await stop().click();
    await again(page).waitFor();
    control.words = async () => { setTimeout(release, 200); return WORDS; };
    control.reply = async () => { await go; };
    await form.getByRole('button', { name: 'clear note' }).click();
    await until(() => sent.length === 1, 'the request');
    await again(page).click();
    await form.waitFor({ state: 'detached' });
    await later(200);
    await page.getByRole('button', { name: /owner note for stoat/ }).click();
    await until(async () => (await box.inputValue()).includes(WORDS), 'the words in the form');
    assert.deepEqual(sent, ['']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a form on an agent page takes the keys from the chat while it has the focus', async () => {
  const { page, errors, control, box, stop, keys, until } = await open('your note');
  try {
    const chat = page.locator('.thread .composer textarea').first();
    await box.focus();
    await keys.hold(); await stop().waitFor(); await later(400); await keys.letGo();
    await until(async () => await box.inputValue() === WORDS, 'the words in the note');
    assert.equal(await chat.inputValue(), '');
    await chat.focus();
    await keys.hold(); await page.locator('.composer .mic.recording').waitFor(); await later(400); await keys.letGo();
    await until(async () => await chat.inputValue() === WORDS, 'the words in the chat');
    assert.equal(await box.inputValue(), WORDS);
    assert.equal(control.spoken, 2);
    assert.equal(await page.evaluate(() => window.__recStarts), 2);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('in focus mode the chat has the keys, also with the cursor left in the note under it', async () => {
  const { page, errors, control, box, keys, until } = await open('your note');
  try {
    await box.focus();
    await page.keyboard.press('Control+Shift+KeyL');
    await page.locator('.thread.focused').waitFor();
    assert.equal(await box.evaluate(el => el === document.activeElement), true, 'the case this is about');
    await keys.hold(); await page.locator('.composer .mic.recording').waitFor(); await later(400); await keys.letGo();
    await until(async () => await page.locator('.thread.focused .composer textarea').inputValue() === WORDS, 'the words in the chat');
    assert.equal(await box.inputValue(), '');
    assert.equal(control.spoken, 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('your note: dictated past the limit, it says so and saves nothing until it is shorter', async () => {
  const { page, errors, sent, control, form, box, mic, stop, until } = await open('your note');
  try {
    await box.fill('a'.repeat(995));
    control.words = async () => 'ten letters more';
    await mic().click(); await stop().waitFor(); await later(400);
    await box.focus(); await page.keyboard.press('Enter');
    await form.getByRole('alert').filter({ hasText: /The note is too long: 1012 characters, the limit is 1000/ }).waitFor();
    assert.equal(await form.getByRole('button', { name: 'save note' }).isDisabled(), true);
    assert.deepEqual(sent, []);
    await box.fill('Short');
    await later(1100); // past the pause after a failure (one-press.js)
    await box.press('Enter');
    await until(() => sent.length, 'the request');
    assert.deepEqual(sent, ['Short']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a comment: the draft survives page updates, and the message after posting moves nothing', async () => {
  const { page, errors, state, sent, form, box } = await open('comment');
  try {
    const button = form.getByRole('button', { name: 'post', exact: true });
    await box.fill('Half a thought');
    const task = state.tasks.find(t => t.id === 73);
    for (let i = 1; i <= 2; i++) {
      Object.assign(task, { comment_count: i, last_comment_at: state.now + i, updated_at: state.now + i });
      state.version = `next-${i}`;
      await page.waitForResponse(r => r.url().includes('/tasks/73/comments'));
    }
    assert.equal(await box.inputValue(), 'Half a thought');
    const tops = () => page.evaluate(() => ['.task-thread-form textarea', '.task-thread-form .act', '.task-thread-form .text-form-status'].map(s => {
      const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }));
    const before = await tops();
    await button.click();
    await form.getByRole('status').filter({ hasText: 'Posted and sent to stoat.' }).waitFor();
    assert.deepEqual(sent, ['Half a thought']);
    assert.equal(await box.inputValue(), '');
    const after = await tops();
    assert.deepEqual([after[1][0], after[2][1] - after[1][1]], [before[1][0], before[2][1] - before[1][1]]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the chat box on a phone: Enter sends, as in these forms', async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const sent = [];
  await mock(page, fixture());
  await page.route('**/owner/send', r => { sent.push(r.request().postDataJSON().content); return r.fulfill({ json: { ok: true, status: 'delivered', message_id: 9 } }); });
  try {
    await page.goto(base + '#/agent/stoat');
    const box = page.locator('form.composer textarea').first();
    await box.fill('One');
    await box.press('Shift+Enter');
    await page.keyboard.type('Two');
    await box.press('Enter');
    await page.waitForFunction(() => document.querySelector('form.composer textarea').value === '');
    await page.locator('form.composer [role=status]').filter({ hasText: 'delivered' }).waitFor();
    assert.deepEqual(sent, ['One\nTwo']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

// What nobody styled shows the browser's own colours: a grey field on a dark
// page, a blue or purple link.
test('no text field or link on the page has the browser\'s own colours, in any theme', async () => {
  const plain = page => page.evaluate(() => {
    const look = (selector, property) => [...document.querySelectorAll(selector)].filter(el => el.checkVisibility()).map(el => {
      const own = getComputedStyle(el)[property], was = el.style[property];
      el.style[property] = 'revert';
      const browsers = getComputedStyle(el)[property];
      el.style[property] = was;
      return { name: el.getAttribute('aria-label') || el.placeholder || el.textContent || el.className, plain: own === browsers };
    });
    return [...look('input:not([type]), input[type=text], input[type=search], input[type=number], textarea', 'backgroundColor'), ...look('a[href]', 'color')];
  });
  const seen = new Set(), bad = new Set();
  await Promise.all(THEMES.map(async ({ key }) => {
    for (const name of Object.keys(FORMS)) {
      const { page, errors } = await open(name, { theme: key });
      if (name === 'comment') await page.locator('.task-details').getByText('Preview unavailable').waitFor();
      for (const f of await plain(page)) { seen.add(f.name); if (f.plain) bad.add(`${key}: ${f.name}`); }
      assert.deepEqual(errors, []);
      await page.close();
    }
  }));
  assert.ok(seen.size >= 10, [...seen].join(' | '));
  assert.deepEqual([...bad], []);
});
