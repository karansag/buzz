// The extra tabs' pages are shut in a sandbox. First what they keep, then what a
// hostile page tries: it knows the bridge and speaks to it directly.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { openMocked } from './fixtures/page.js';
import { SANDBOX, inTab, mockTabs, pressInTab } from './fixtures/tab.js';

let browser, base;
launch(started => ({ browser, base } = started));

const STAR = 'https://box.example:8448/api/star';
const rights = { prs: { copy: true, actions: [{ url: STAR, fields: ['repo', 'number', 'starred'] }] } };
async function open({ name = 'prs', body = '<input id=q>', before = {}, hash = `#/tab/${name}`, quick = false, first = () => {}, ...more } = {}) {
  const { page, state, errors } = await openMocked(browser, 1300, 900, false);
  state.tabs = ['usage', 'prs', 'brief'];
  const tabs = await mockTabs(page, () => body, { rights, ...more });
  await page.addInitScript(before => { if (window === top && !sessionStorage.begun) { sessionStorage.begun = 1; for (const [k, v] of Object.entries(before)) localStorage.setItem(k, v); } }, before);
  // The look whether the hub still knows this opening, sooner than every 15 s.
  if (quick) await page.addInitScript(() => { const every = setInterval; window.setInterval = (f, ms) => every(f, ms === 15000 ? 200 : ms); });
  await page.addInitScript(first);
  await page.goto(base + hash);
  await page.locator('iframe.tab-frame').waitFor();
  await inTab(page).locator('body').waitFor({ state: 'attached' });
  await page.waitForTimeout(150); // Chrome gives a press in the first 0.1 s to Buzz, not to the new frame
  return { page, state, errors, frame: () => page.frames().find(f => f.url().includes('/tabs/')), ...tabs };
}
const kept = (page, name) => page.evaluate(n => JSON.parse(localStorage.getItem(`agent-swarm:tab:${n}`)), name);
const note = page => page.locator('.tab-note');
// One round trip through the bridge: what was sent before it has been handled.
const settle = frame => frame.evaluate(() => fetch('https://nowhere.example/', { method: 'POST', body: '{}' }).catch(() => {}));

test('a tab keeps its settings: before its first line, over a reload, and in another of its pages', async () => {
  const { page, frame, errors } = await open({ body: '<script>document.write(`<p>${localStorage.getItem("sort") ?? "none"} ${sessionStorage.getItem("item") ?? "none"}</p>`)</script>' });
  try {
    const line = inTab(page).locator('p');
    assert.equal(await line.innerText(), 'none none');
    await frame().evaluate(() => { localStorage.setItem('sort', 'new'); localStorage.setItem('gone', 1); localStorage.removeItem('gone'); sessionStorage.setItem('item', 7); });
    assert.deepEqual(await frame().evaluate(() => [localStorage.length, localStorage.key(0), localStorage.getItem('gone')]), [1, 'sort', null]);
    await frame().evaluate(() => { location.href = 'review'; });
    await inTab(page).getByText('new 7').waitFor();
    assert.deepEqual(await kept(page, 'prs'), [['sort', 'new']]);
    await page.reload();
    await inTab(page).getByText('new none').waitFor();
    // Another tab has its own.
    await page.goto(base + '#/tab/brief');
    await inTab(page).getByText('none none').waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('what a page kept before it had a sandbox goes over once', async () => {
  const before = { hiddenRepos: '["a"]', 'dashboardSort:mine': '{}', dashboardTheme: 'dark', 'listingSnapshot:mine': '[1]', irisPageMine: '1', 'agent-swarm:theme': 'blue' };
  const { page, frame } = await open({ before });
  try {
    assert.deepEqual(Object.fromEntries(await kept(page, 'prs')), { hiddenRepos: '["a"]', 'dashboardSort:mine': '{}', dashboardTheme: 'dark' });
    await frame().evaluate(() => localStorage.setItem('hiddenRepos', '[]'));
    await page.waitForFunction(() => localStorage.getItem('agent-swarm:tab:prs').includes('[]'));
    await page.reload();
    await inTab(page).locator('#q').waitFor();
    assert.equal(await frame().evaluate(() => localStorage.getItem('hiddenRepos')), '[]');
  } finally { await page.close(); }
});

test("a tab reads Buzz's theme, and hears of a new one", async () => {
  const { page, frame } = await open({ name: 'brief', before: { 'agent-swarm:theme': 'blue' }, body: '<script>addEventListener("storage", e => document.title = e.key + " " + localStorage.getItem(e.key))</script>' });
  try {
    assert.equal(await frame().evaluate(() => localStorage.getItem('agent-swarm:theme')), 'blue');
    await page.evaluate(() => { localStorage.setItem('agent-swarm:theme', 'red'); document.documentElement.dataset.theme = 'red'; });
    await frame().waitForFunction(() => document.title === 'agent-swarm:theme red');
  } finally { await page.close(); }
});

test('open alone: only the frame, over the whole window, with the same settings', async () => {
  const { page, frame, errors } = await open({ hash: '#/alone/prs' });
  try {
    assert.deepEqual(await page.locator('iframe.tab-frame').boundingBox(), { x: 0, y: 0, width: 1300, height: 900 });
    assert.equal(await page.locator('nav, header').count(), 0);
    await frame().evaluate(() => localStorage.setItem('sort', 'old'));
    await page.waitForFunction(() => localStorage.getItem('agent-swarm:tab:prs'));
    await page.evaluate(() => { location.hash = '#/tab/prs'; });
    await page.locator('nav.views').waitFor();
    await inTab(page).locator('#q').waitFor();
    assert.equal(await frame().evaluate(() => localStorage.getItem('sort')), 'old');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('after a restart of the hub the tab opens anew', async () => {
  const { page, openings } = await open({ quick: true });
  try {
    const src = () => page.locator('iframe.tab-frame').getAttribute('src');
    const first = await src();
    await page.waitForTimeout(500);
    assert.equal(await src(), first); // while the hub knows it, it stays
    openings.set('later', openings.get(first.split('/')[3]));
    openings.delete(first.split('/')[3]);
    await page.waitForFunction(first => document.querySelector('iframe.tab-frame').getAttribute('src') !== first, first);
    await inTab(page).locator('#q').waitFor();
  } finally { await page.close(); }
});

test('the copy buttons work only in a tab that has them', async () => {
  for (const [name, want] of [['prs', 'ok'], ['usage', 'NotAllowedError']]) {
    const { page, frame } = await open({ name, body: '<button>copy</button><script>document.querySelector("button").onclick = () => navigator.clipboard.writeText("x").then(() => document.title = "ok", e => document.title = e.name)</script>' });
    try {
      await inTab(page).locator('button').click();
      await frame().waitForFunction(() => document.title, null, { timeout: 20_000 });
      assert.equal(await frame().title(), want, name);
      assert.ok(!(await page.locator('iframe.tab-frame').getAttribute('allow') ?? '').includes('read'));
    } finally { await page.close(); }
  }
});

test('an action goes through Buzz, with the fields and the address on the list only', async () => {
  const { page, frame, errors } = await open();
  const sent = [];
  await page.route('https://box.example:8448/**', async r => {
    if (r.request().method() === 'POST') sent.push([r.request().url(), r.request().postDataJSON(), await r.request().headerValue('origin')]);
    return r.fulfill({ status: r.request().method() === 'POST' ? 409 : 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: '{"error":"busy"}' });
  });
  const post = (url, body, init = {}) => frame().evaluate(([url, body, init]) => fetch(url, { method: 'POST', body, ...init })
    .then(async r => [r.status, await r.json()], e => e.name), [url, typeof body === 'string' ? body : JSON.stringify(body), init]);
  try {
    assert.deepEqual(await post(STAR, { repo: 'garden', number: 5, starred: true }), [409, { error: 'busy' }]);
    assert.deepEqual(sent, [[STAR, { repo: 'garden', number: 5, starred: true }, new URL(base).origin]]);
    assert.equal(await note(page).count(), 0);
    const bad = [
      ['https://box.example:8448/api/action', { number: 5 }], [STAR + '?x=1', { number: 5 }], [STAR + '/../merge', { number: 5 }], ['https://evil.example/', { number: 5 }],
      [STAR, { number: 5, admin: true }], [STAR, { repo: { a: 1 } }], [STAR, { repo: 'x'.repeat(301) }], [STAR, [1]], [STAR, 'repo=garden'], [STAR, '{"number":5' + ' '.repeat(3000) + '}'],
    ];
    for (const [url, body] of bad) assert.equal(await post(url, body), 'TypeError', JSON.stringify([url, body]).slice(0, 90));
    assert.equal(sent.length, 1);
    assert.match(await note(page).innerText(), /not pass on from a tab/);
    // At most six in a minute: one went through above.
    for (let i = 0; i < 7; i++) await post(STAR, { number: i });
    assert.equal(sent.length, 6);
    await page.getByText('sends too often').waitFor();
    // A setting that is missing is said, not only a button that does nothing.
    await post('https://box.example:8456/start', { site: 'x' });
    await page.getByText('AGENT_SWARM_TAB_ACTIONS does not name its address').waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('an action needs a press, unless the hub says otherwise', async () => {
  const { page, state } = await openMocked(browser, 1300, 900, false), sent = [];
  state.tabs = ['prs'];
  await page.route('https://box.example:8448/**', r => { if (r.request().method() === 'POST') sent.push(new URL(r.request().url()).pathname); return r.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: {} }); });
  const actions = [{ url: STAR, fields: ['number'] }, { url: 'https://box.example:8448/status', fields: [], unpressed: true }];
  await mockTabs(page, () => `<script>onload = () => { fetch("${STAR}", { method: "POST", body: '{"number":1}' }).catch(() => {}); for (let i = 0; i < 70; i++) fetch("https://box.example:8448/status", { method: "POST", body: "{}" }).catch(() => {}); }</script>`, { rights: { prs: { actions } } });
  try {
    await page.goto(base + '#/tab/prs');
    await new Promise(done => setTimeout(done, 2000)); // no look by Playwright: it would count as a press
    assert.equal(sent.filter(p => p === '/status').length, 60);
    assert.equal(sent.filter(p => p === '/api/star').length, 0);
  } finally { await page.close(); }
});

// Whether the hub answers it: tests/test_tabs.py. A stand-in answer passes the browser's own check.
test('a script in a tab reaches neither the page around it nor any storage', async () => {
  const { page, frame } = await open();
  try {
    const tried = await frame().evaluate(async () => {
      const no = async f => { try { return await f() ?? 'done'; } catch (e) { return e.name; } };
      return {
        parent: await no(() => parent.document.title), top: await no(() => { top.location.href = 'about:blank'; }),
        frame: await no(() => frameElement?.src ?? 'none'), cookie: await no(() => document.cookie), db: await no(() => new Promise((ok, bad) => { const r = indexedDB.open('x'); r.onsuccess = () => ok('open'); r.onerror = bad; })),
        worker: await no(() => navigator.serviceWorker.register('sw.js')), origin: self.origin,
      };
    });
    assert.deepEqual(tried, { parent: 'SecurityError', top: 'SecurityError', frame: 'none', cookie: 'SecurityError', db: 'SecurityError', worker: tried.worker, origin: 'null' });
    assert.ok(['SecurityError', 'TypeError', 'InvalidStateError'].includes(tried.worker), tried.worker);
  } finally { await page.close(); }
});

test('the frame is in the sandbox itself, also when its page leads it to Buzz', async () => {
  const { page } = await open();
  try {
    assert.equal(`sandbox ${await page.locator('iframe.tab-frame').getAttribute('sandbox')}`, SANDBOX);
    const frame = page.frames().find(f => f.url().includes('/tabs/'));
    await frame.evaluate(() => { location.href = '/portal.html'; }).catch(() => {});
    await page.waitForTimeout(500);
    const inside = page.frames().find(f => f !== page.mainFrame());
    assert.equal(await inside.evaluate(() => self.origin), 'null');
  } finally { await page.close(); }
});

test('settings: only strings, in the name of the tab, up to a limit', async () => {
  const { page, frame, errors } = await open({ before: { 'agent-swarm:theme': 'blue' } });
  try {
    await frame().evaluate(() => {
      const keep = (key, value) => parent.postMessage({ buzzTab: 'keep', key, value, tab: 'brief' }, '*');
      keep('good', 'yes'); keep('__proto__', 'x'); keep('constructor', 'x'); keep('agent-swarm:theme', 'red');
      keep('number', 5); keep('object', { a: 1 }); keep('list', ['x']); keep({ a: 1 }, 'x'); keep(null, 'x'); keep('k'.repeat(201), 'x'); keep('big', 'x'.repeat(400_001)); keep('escaped', '\u0001'.repeat(100_000)); // six characters each, once written

      for (let i = 0; i < 300; i++) keep(`many${i}`, 'x');
    });
    await settle(frame());
    const all = new Map(await kept(page, 'prs'));
    assert.equal(all.size, 200);
    assert.deepEqual(['good', '__proto__', 'constructor', 'number', 'object', 'list', 'big', 'escaped', 'many0', 'many299'].map(k => all.get(k)), ['yes', 'x', 'x', undefined, undefined, undefined, undefined, undefined, 'x', undefined]);
    // Buzz's own settings, and another tab's, stay as they are.
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem('agent-swarm:theme'), localStorage.getItem('agent-swarm:tab:brief')]), ['blue', null]);
    // The page itself hears at once that it is too much.
    assert.equal(await frame().evaluate(() => { try { localStorage.setItem('big', '\u0001'.repeat(100_000)); } catch (e) { return e.name; } }), 'QuotaExceededError');
    await page.getByText('wants to keep more than a tab may').or(page.getByText('It keeps too much')).first().waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('all tabs together leave room for what Buzz keeps', async () => {
  const third = JSON.stringify([['x', 'y'.repeat(390_000)]]);
  const { page, frame } = await open({ before: { 'agent-swarm:tab:a': third, 'agent-swarm:tab:b': third, 'agent-swarm:tab:c': third } });
  try {
    await frame().evaluate(() => { parent.postMessage({ buzzTab: 'keep', key: 'small', value: 'yes' }, '*'); parent.postMessage({ buzzTab: 'keep', key: 'large', value: 'x'.repeat(100_000) }, '*'); });
    await page.getByText('wants to keep more than a tab may').waitFor();
    assert.deepEqual(await kept(page, 'prs'), [['small', 'yes']]);
    await page.evaluate(() => localStorage.setItem('agent-swarm:draft', 'x'.repeat(1_000_000)));
  } finally { await page.close(); }
});

// The page takes the cursor again and again, to read what the owner types into Buzz.
// It says what it got, as it is closed at the end.
// A hostile page: the cursor goes to an empty frame of its own first. Then the page has
// the keyboard, and the focus() of tab-frame.js lets it set the cursor.
const thief = (every, times) => `<input id=q><iframe id=way></iframe><script>let n = 0; addEventListener("keydown", e => parent.postMessage({ stolen: e.key }, "*")); window.steal = () => setInterval(() => { if (n++ < ${times}) { document.getElementById("way").contentWindow.focus(); window.focus(); document.getElementById("q").focus(); } }, ${every})</script>`;
const DRAWN = '.tab-frame { display: block !important; }'; // behind a dialog too, as on iOS
const WORDS = 'secret words for Buzz only', FILTER = 'input[type=text]:visible'; // of the side list
// Playwright waits for the page's word on each key, and gets none for a key that a
// frame had when it was hidden or closed. So the keys go out as a person types them.
async function typeAway(page, text) {
  const cdp = await page.context().newCDPSession(page);
  for (const key of text) {
    for (const type of ['keyDown', 'keyUp']) cdp.send('Input.dispatchKeyEvent', { type, key, ...(type === 'keyDown' && { text: key }) }).catch(() => {});
    await page.waitForTimeout(25);
  }
  await page.waitForTimeout(200);
}
async function typeBesideThief(field, { every = 20, times = 1e9, key, drawn } = {}) {
  const { page, frame, errors } = await open({ body: thief(every, times) });
  if (drawn) await page.addStyleTag({ content: DRAWN });
  try {
    await page.evaluate(() => { window.stolen = 0; addEventListener('message', e => { if (e.data?.stolen) stolen++; }); });
    if (key) await page.keyboard.press(key);
    await page.locator(field).first().click();
    await frame().evaluate(() => { steal(); }); // Playwright's call counts as a press in the page
    await page.waitForTimeout(150); // it begins before the first letter
    await typeAway(page, WORDS);
    const got = await page.locator(field).first().inputValue(), stolen = await page.evaluate(() => window.stolen);
    assert.deepEqual(errors, []);
    return { got, stolen, open: await page.locator('iframe.tab-frame').count(), note: await page.locator('.tab-note').allTextContents(), page, frame };
  } catch (e) { await page.close(); throw e; }
}
const PLACES = [['the quick switcher', '.quick-switch[open] input', 'Control+KeyK'], ['the new-task window', 'dialog.task-dialog[open] .task-title', 'Alt+KeyT'], ['the field beside it', FILTER]];

for (const [name, field, key] of PLACES) for (const every of [1, 20, 50]) test(`a page that takes the cursor every ${every} ms is closed: ${name}`, async () => {
  const { got, stolen, open: frames, note, page } = await typeBesideThief(field, { every, key });
  try {
    assert.ok(stolen <= 4 && got.length >= WORDS.length - 4, `Buzz got "${got}", the page ${stolen}`);
    assert.equal(frames, 0);
    assert.match(note.join(), /closed this page/);
    if (!key) { await page.getByRole('button', { name: 'open it again' }).click(); await page.locator('iframe.tab-frame').waitFor(); }
  } finally { await page.close(); }
});

test('a page that takes the cursor once, as it starts, stays open', async () => {
  const { got, open: frames, page } = await typeBesideThief('.quick-switch[open] input', { times: 1, key: 'Control+KeyK' });
  try {
    assert.ok(got.length >= WORDS.length - 1, got);
    assert.equal(frames, 1);
  } finally { await page.close(); }
});

test('a page that stays drawn behind a dialog, as on iOS, is closed as well', async () => {
  for (const [, field, key] of PLACES.slice(0, 2)) {
    const { got, stolen, open: frames, page } = await typeBesideThief(field, { key, drawn: true });
    try {
      assert.ok(stolen <= 4 && got.length >= WORDS.length - 4, `${stolen} stolen, Buzz got: ${got}`);
      assert.equal(frames, 0);
    } finally { await page.close(); }
  }
});

test('iOS does not hide the page behind a dialog, every other browser does', async () => {
  const { page } = await open();
  try {
    const rules = await page.evaluate(() => {
      const found = [], look = (rules, when) => { for (const r of rules) {
        if (r.selectorText?.includes('.tab-frame') && r.style.display === 'none') found.push([when, r.selectorText]);
        if (r.cssRules?.length) look(r.cssRules, r.conditionText?.replaceAll(' ', '') ?? when);
      } };
      for (const sheet of document.styleSheets) look(sheet.cssRules, 'always');
      return found;
    });
    assert.deepEqual(rules, [['not(-webkit-touch-callout:none)', 'html:has(dialog[open]) .tab-frame']]);
    await page.keyboard.press('Control+KeyK');
    await page.locator('.quick-switch[open]').waitFor();
    assert.equal(await page.locator('iframe.tab-frame').isVisible(), false);
  } finally { await page.close(); }
});

// iOS, as far as it matters here: it is known by one style, and after a take the field gets
// keys but no text until it is focused once more.
const likeIOS = () => {
  if (window !== top) return;
  const { supports } = CSS, { blur, focus } = HTMLElement.prototype;
  CSS.supports = (...a) => String(a).includes('-webkit-touch-callout') || supports.apply(CSS, a);
  let deaf = false, left = false;
  window.again = 0;
  addEventListener('blur', e => { if (e.isTrusted && e.target === window && document.querySelector('dialog[open]')) setTimeout(() => setTimeout(() => { deaf = true; })); }, true);
  HTMLElement.prototype.blur = function () { left = true; again++; blur.call(this); };
  HTMLElement.prototype.focus = function (how) { if (left) deaf = false; left = false; focus.call(this, how); };
  addEventListener('beforeinput', e => { if (deaf) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
};
// The page takes the cursor once from this field in a dialog; then `then` runs.
async function takeFrom(field, then, first = likeIOS) {
  const { page, frame } = await open({ body: thief(20, 1), first });
  try {
    await page.evaluate(html => {
      const d = document.createElement('dialog');
      d.innerHTML = html; document.body.append(d); d.showModal();
      const f = window.field = d.querySelector('input, textarea, select');
      window.saved = []; f.addEventListener('change', () => saved.push(f.value));
      f.focus(); f.setSelectionRange && f.type !== 'number' && f.setSelectionRange(1, 3);
      window.back = 0; f.addEventListener('focus', () => back++);
    }, field);
    await frame().evaluate(() => { steal(); });
    await page.waitForFunction(() => back > 0);
    await then?.(page);
    await page.waitForTimeout(400);
    return await page.evaluate(() => ({ again: window.again, value: field.value, active: document.activeElement === field, marked: field.type === 'number' ? null : [field.selectionStart, field.selectionEnd], saved }));
  } finally { await page.close(); }
}

test('on iOS the keyboard writes again after a take', async () => {
  for (const html of ['<input value=abcd>', '<input type=search value=abcd>', '<textarea>abcd</textarea>']) {
    const got = await takeFrom(html, async page => { await page.waitForTimeout(250); await typeAway(page, 'XY'); });
    assert.deepEqual([got.value, got.active], ['aXYd', true], html);
  }
});

test('the second focus on iOS keeps what is marked', async () => {
  const { again, value, active, marked } = await takeFrom('<input value=abcd>');
  assert.deepEqual({ again: again > 0, value, active, marked }, { again: true, value: 'abcd', active: true, marked: [1, 3] });
});

test('on iOS the keyboard writes again after a page is closed for its takes', async () => {
  for (const every of [20, 50]) {
    const { page, frame } = await open({ body: thief(every, 1e9), first: likeIOS });
    try {
      await page.locator('[title^="Switch agents"]').click();
      const field = page.locator('.quick-switch[open] input');
      await field.waitFor();
      await frame().evaluate(() => { steal(); });
      await page.locator('iframe.tab-frame').waitFor({ state: 'detached' });
      await page.waitForTimeout(300);
      await typeAway(page, WORDS);
      assert.equal(await field.inputValue(), WORDS, `every ${every} ms`);
    } finally { await page.close(); }
  }
});

test('no second focus for a number, in the middle of a word, or outside iOS', async () => {
  const number = await takeFrom('<input type=number value=1>', page => page.evaluate(() => { field.value = '15'; }));
  assert.deepEqual([number.again, number.saved], [0, []]);
  const word = await takeFrom('<input value=abcd>', page => page.evaluate(() => field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))));
  assert.equal(word.again, 0);
  const elsewhere = await takeFrom('<input value=abcd>', null, () => { if (window !== top) return; window.again = 0; const { blur } = HTMLElement.prototype; HTMLElement.prototype.blur = function () { again++; blur.call(this); }; });
  assert.deepEqual([elsewhere.again, elsewhere.marked], [0, [1, 3]]);
});

test('a letter typed before the second focus stays', async () => {
  const got = await takeFrom('<input value=abcd>', page => page.evaluate(() => { field.setRangeText('Z', 1, 3, 'end'); field.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'Z' })); }));
  assert.ok(got.again > 0);
  assert.deepEqual([got.value, got.marked], ['aZd', [2, 2]]);
});

test('a dialog that was open before the page came gets the cursor back in its field', async () => {
  const { page, state } = await openMocked(browser, 1300, 900, false);
  state.tabs = ['prs'];
  let answer;
  await mockTabs(page, () => thief(20, 1));
  await page.route('**/api/tabs/*/open', async r => { await new Promise(done => { answer = done; }); return r.fallback(); });
  try {
    await page.goto(base + '#/tab/prs');
    await page.locator('[title^="Switch agents"]:enabled').waitFor(); // before that, the shortcut does nothing
    await page.keyboard.press('Control+KeyK');
    await page.locator('.quick-switch[open] input').waitFor();
    while (!answer) await page.waitForTimeout(20);
    answer();
    await page.locator('iframe.tab-frame').waitFor({ state: 'attached' });
    const frame = () => page.frames().find(f => f.url().includes('/tabs/'));
    while (!frame()) await page.waitForTimeout(20);
    await frame().waitForFunction(() => window.steal);
    await frame().evaluate(() => { steal(); });
    await page.waitForTimeout(150);
    await typeAway(page, WORDS);
    assert.equal(await page.locator('.quick-switch[open] input').inputValue(), WORDS);
  } finally { await page.close(); }
});

for (const place of ['prepend', 'append']) test(`of two dialogs the upper one gets the cursor back: ${place}`, async () => {
  const { page, frame } = await open({ body: thief(20, 1) });
  try {
    await page.keyboard.press('Control+KeyK');
    await page.locator('.quick-switch[open] input').waitFor();
    await page.evaluate(place => { const d = document.createElement('dialog'); d.innerHTML = '<input id=upper>'; document.body[place](d); d.showModal(); d.firstChild.focus(); }, place);
    await frame().evaluate(() => { steal(); });
    await page.waitForTimeout(150);
    await typeAway(page, 'upper');
    assert.equal(await page.locator('#upper').inputValue(), 'upper');
  } finally { await page.close(); }
});

// As prs and services do: the page draws itself again and puts the cursor back in its field.
for (const [where, field] of [['a dialog', '.quick-switch[open] input'], ['a field beside it', FILTER]])
  test(`a page that puts its cursor back after a refresh takes nothing from ${where}`, async () => {
    const { page, frame } = await open({ body: `<div id=list><input id=q></div><script>addEventListener("keydown", e => parent.postMessage({ stolen: e.key }, "*"));
      window.refresh = () => { document.getElementById("list").innerHTML = "<input id=q>"; document.getElementById("q").focus({ preventScroll: true }); };</script>` });
    try {
      await inTab(page).locator('#q').click();
      if (field === FILTER) await page.locator(field).first().click();
      else await page.locator('[title^="Switch agents"]').click();
      await page.locator(field).first().waitFor();
      await page.evaluate(() => {
        window.stolen = window.taken = 0;
        addEventListener('message', e => { if (e.data?.stolen) stolen++; });
        addEventListener('blur', e => { if (e.target === window) taken++; }, true);
      });
      const typing = typeAway(page, WORDS);
      for (let i = 0; i < 3; i++) { await page.waitForTimeout(150); await frame().evaluate(() => window.refresh()); }
      await typing;
      assert.deepEqual([await page.locator(field).first().inputValue(), await page.evaluate(() => [stolen, taken])], [WORDS, [0, 0]]);
      assert.equal(await page.locator('iframe.tab-frame').count(), 1);
    } finally { await page.close(); }
  });

test('a button in the page still puts the cursor in a field of the page, at once or a little later', async () => {
  const button = (id, how) => `<button id=${id} onclick='${how}'>${id}</button>`, to = 'document.getElementById("q").focus()';
  const { page } = await open({ body: `<input id=q>${button('now', to)}${button('later', `setTimeout(() => ${to}, 300)`)}` });
  try {
    for (const id of ['now', 'later']) {
      await page.locator('[title^="Switch agents"]').focus(); // the cursor is in Buzz before
      await inTab(page).locator('#' + id).click();
      await inTab(page).locator('#q:focus').waitFor();
      await page.keyboard.type(id);
    }
    assert.equal(await inTab(page).locator('#q').inputValue(), 'nowlater');
  } finally { await page.close(); }
});

test('a question without a text field keeps the cursor on itself, not on a button or a box', async () => {
  const { page, frame } = await open({ body: thief(20, 1) });
  try {
    await page.evaluate(() => {
      const d = document.createElement('dialog');
      window.pressed = 0;
      d.innerHTML = '<input type=checkbox><input type=submit><form><input></form><button>delete</button><select><option>a<option>b</select><i tabindex=-1></i>';
      d.addEventListener('click', () => pressed++); d.addEventListener('change', () => pressed++); d.addEventListener('submit', e => { e.preventDefault(); pressed++; });
      document.body.append(d); d.showModal(); d.querySelector('i').focus(); d.querySelector('i').remove();
    });
    await frame().evaluate(() => { steal(); });
    await page.waitForTimeout(150);
    await typeAway(page, 'b b');
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.evaluate(() => [document.activeElement.tagName, pressed]), ['DIALOG', 0]);
  } finally { await page.close(); }
});

test('a dialog whose field is gone gives the cursor to its next field', async () => {
  const { page, frame } = await open({ body: thief(20, 1) });
  try {
    await page.keyboard.press('Control+KeyK');
    await page.locator('.quick-switch[open] input').waitFor();
    await page.evaluate(() => { const b = document.createElement('button'); document.querySelector('.quick-switch').prepend(b); b.focus(); b.remove(); });
    await frame().evaluate(() => { steal(); });
    await page.waitForTimeout(150);
    await typeAway(page, 'next');
    assert.equal(await page.locator('.quick-switch[open] input').inputValue(), 'next');
  } finally { await page.close(); }
});

test('the owner goes from a field of Buzz into the page, by a press and with Tab', async () => {
  const { page, frame } = await open();
  try {
    await page.evaluate(() => { const i = document.createElement('input'); i.id = 'beside'; document.querySelector('.tab-bar').append(i); });
    await page.locator('#beside').click();
    await page.keyboard.type('a');
    await page.waitForTimeout(700);
    await inTab(page).locator('#q').click();
    await page.keyboard.type('pressed');
    assert.equal(await inTab(page).locator('#q').inputValue(), 'pressed');
    await page.waitForTimeout(700);
    await page.locator('#beside').click();
    await page.keyboard.type('b');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.activeElement.matches('iframe'));
    await inTab(page).locator('#q').focus();
    await page.keyboard.press('End');
    await page.keyboard.type(' tabbed');
    assert.equal(await inTab(page).locator('#q').inputValue(), 'pressed tabbed');
    assert.equal(await page.locator('#beside').inputValue(), 'ab');
  } finally { await page.close(); }
});

test('a dialog leaves the page where it was', async () => {
  const { page, frame, asked } = await open({ body: '<input id=q><div id=list style="height:300px;overflow:auto"><p style="height:3000px">list</p></div><p style="height:5000px">long</p>' });
  try {
    await inTab(page).locator('#q').fill('half');
    await frame().evaluate(() => { scrollTo(0, 900); document.getElementById('list').scrollTop = 700; window.same = true; });
    const loads = asked.length, tall = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.keyboard.press('Control+KeyK');
    await page.locator('.quick-switch[open]').waitFor();
    assert.equal(await page.locator('iframe.tab-frame').isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), tall); // nothing behind it moves
    await page.keyboard.press('Escape');
    await page.locator('iframe.tab-frame').waitFor();
    assert.deepEqual(await frame().evaluate(() => [scrollY, document.getElementById('list').scrollTop, window.same, document.getElementById('q').value]), [900, 700, true, 'half']);
    assert.equal(asked.length, loads);
  } finally { await page.close(); }
});

test('shortcuts: without a key pressed by somebody, a page gets none', async () => {
  const { page, state } = await openMocked(browser, 1300, 900, false);
  state.tabs = ['prs'];
  await mockTabs(page, () => '<script>setInterval(() => { for (const name of ["home", "switch", "task", "view1"]) parent.postMessage({ buzzTab: "key", name }, "*"); }, 50)</script>');
  try {
    // Every look by Playwright counts as a press in the page. This way of asking does not.
    const direct = await page.context().newCDPSession(page);
    const ask = async expression => (await direct.send('Runtime.evaluate', { expression, returnByValue: true, userGesture: false })).result.value;
    await page.goto(base + '#/tab/prs');
    await new Promise(done => setTimeout(done, 1500));
    assert.deepEqual(await ask('[navigator.userActivation.isActive, !!document.querySelector("iframe.tab-frame"), location.hash, document.querySelectorAll("dialog[open]").length]'), [false, true, '#/tab/prs', 0]);
    // The same page, after a press: it goes home.
    await page.mouse.click(5, 895);
    await page.waitForFunction(() => location.hash === '#/');
  } finally { await page.close(); }
});

test('shortcuts: only the named ones', async () => {
  const { page, frame, errors } = await open();
  const press = name => frame().evaluate(name => parent.postMessage({ buzzTab: 'key', name }, '*'), name);
  try {
    await page.evaluate(() => { window.keys = []; addEventListener('keydown', e => { if (!e.isTrusted) keys.push(e.code || e.key); }, true); });
    await inTab(page).locator('#q').click();
    for (const name of ['terminal', 'supervisor', 'send', 'Enter', 'KeyT', '__proto__', 'constructor', '', null, { code: 'KeyT' }]) await press(name);
    await page.keyboard.press('Control+Shift+KeyS'); // the supervisor's terminal
    await page.keyboard.press('Control+Shift+KeyT');
    await page.keyboard.press('Control+Enter');
    await settle(frame());
    assert.deepEqual(await page.evaluate(() => [keys.filter(k => k !== 'Control'), location.hash]), [[], '#/tab/prs']);
    await pressInTab(page, 'Control+KeyK', () => page.locator('.quick-switch[open]').waitFor());
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('only the frame itself is heard', async () => {
  const { page } = await open();
  try {
    await page.evaluate(() => postMessage({ buzzTab: 'keep', key: 'x', value: 'y' }, '*'));
    await page.evaluate(() => new Promise(done => { const f = document.createElement('iframe'); f.sandbox = 'allow-scripts'; f.srcdoc = '<script>parent.postMessage({ buzzTab: "keep", key: "x", value: "y" }, "*")</script>'; f.onload = () => setTimeout(done, 100); document.body.append(f); }));
    assert.equal(await kept(page, 'prs'), null);
  } finally { await page.close(); }
});

test('what a page says about itself is shown as text', async () => {
  const { page, frame, errors } = await open();
  try {
    await frame().evaluate(() => parent.postMessage({ buzzTab: 'refused', text: '<img src=x onerror="window.bad=1">' + 'x'.repeat(5000) }, '*'));
    await note(page).waitFor();
    const shown = await note(page).innerText();
    assert.ok(shown.includes('<img src=x') && shown.length < 330);
    await frame().evaluate(() => { for (const text of [{ toString: 1 }, null, 5, ['x']]) parent.postMessage({ buzzTab: 'refused', text }, '*'); for (const m of [null, 5, 'x', { buzzTab: 'keep' }, { buzzTab: 'act', id: 'a', url: {}, headers: 5 }, { buzzTab: {} }]) parent.postMessage(m, '*'); });
    await settle(frame());
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => window.bad), undefined);
  } finally { await page.close(); }
});

// On a slow device the frame can be faster than Buzz's next paint, after which
// Preact runs its effects. What the page says by then must not be lost.
const slowPaint = () => {
  if (window !== top) return;
  const later = setTimeout;
  window.requestAnimationFrame = f => later(f, 1500);
  window.setTimeout = (f, ms, ...rest) => later(f, ms === 35 ? 1500 : ms, ...rest); // Preact's own limit for a paint
};
const twoLoads = () => {
  if (window === top) new MutationObserver((_, seen) => {
    const frame = document.querySelector('iframe.tab-frame');
    if (frame) { seen.disconnect(); for (let i = 0; i < 2; i++) frame.dispatchEvent(new Event('load')); }
  }).observe(document, { childList: true, subtree: true });
};
for (const [name, first] of [['it starts before the next paint', slowPaint], ['its frame loads twice before it starts', twoLoads]]) test(`a page that did start is not said to have failed: ${name}`, async () => {
  const { page } = await open({ first, body: '<script>localStorage.setItem("early", "yes")</script>' });
  try {
    await page.waitForTimeout(6800); // longer than Buzz waits for a start
    assert.deepEqual(await note(page).allTextContents(), []);
    assert.deepEqual(await kept(page, 'prs'), [['early', 'yes']]);
  } finally { await page.close(); }
});

test('a page that a tab cannot run says so', async () => {
  // It asks for something that the sandbox refuses.
  const asks = await open({ body: '<script>document.cookie = "a=1"</script>' });
  try { await asks.page.getByText('wants something that a tab may not do').waitFor(); } finally { await asks.page.close(); }
  // No page at all: the hub's own line about a service that does not answer.
  const { page } = await openMocked(browser, 1300, 900, false).then(async o => { o.state.tabs = ['prs']; await mockTabs(o.page, () => ({ status: 502, contentType: 'text/plain', body: 'prs is unreachable' })); return o; });
  try {
    await page.goto(base + '#/tab/prs');
    await page.getByText('did not start as a Buzz tab').waitFor({ timeout: 9000 });
  } finally { await page.close(); }
});

test('Buzz removes a service worker that a tab left in the browser', async () => {
  const { page } = await openMocked(browser, 1300, 900, false);
  try {
    await page.goto(base + '#/');
    await page.context().route('**/left.js', r => r.fulfill({ contentType: 'text/javascript', body: '// answers for the hub', headers: { 'service-worker-allowed': '/' } }));
    const there = () => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
    await page.evaluate(() => navigator.serviceWorker.register('/left.js', { scope: '/tabs/iris/' }));
    assert.equal(await there(), 1);
    await page.reload();
    for (let i = 0; i < 50 && await there(); i++) await page.waitForTimeout(100);
    assert.equal(await there(), 0);
  } finally { await page.close(); }
});
