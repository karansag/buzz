// An agent's page: status, terminal, stop, restart, model, notes, spawning.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names, now } from './fixtures/mobile-state.js';
import { openMocked, openTasks, answer, fit, sidebar } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
// The page has finished sliding in.
const settled = page => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity));
const setup = (width, height, touch = true) => openMocked(browser, width, height, touch);

test('agent page: sections have headings; status history starts folded', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread');
    const headings = await page.locator('.stage h2').evaluateAll(hs => hs.map(h => h.textContent.trim().split(/\s/)[0].toLowerCase()));
    assert.deepEqual(headings.slice(0, 3), ['status', 'conversations', 'tasks']);
    // Only the newest status shows until the history is opened.
    assert.ok(await page.locator('.doing-box .now').isVisible());
    const past = page.locator('.status-history .past');
    assert.equal(await past.isVisible(), false);
    assert.equal(await page.locator('.status-history .earlier').innerText(), '1 earlier');
    await page.locator('.status-history > summary').click();
    assert.equal(await past.isVisible(), true);
    assert.equal(await page.locator('details.task-compose-fold').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const [width, touch] of [[390, true], [1500, false]]) {
  test(`the agent page shows the harness's context figure, escalating when full, at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, touch);
    const stoat = state.recipients.find(r => r.user_id === 'stoat');
    const chip = page.locator('.fhead .ctx-use');
    try {
      assert.ok(stoat.pane_alive);
      await page.goto(base + '#/agent/stoat');
      await page.waitForSelector('.fhead');
      assert.equal(await chip.count(), 0);  // the harness shows no figure: say nothing
      const read = async context => {
        stoat.activity.context = context;
        await page.reload();
        await page.waitForSelector('.fhead');
      };
      const color = () => chip.evaluate(e => getComputedStyle(e).color);
      await read({ percent: 55, window: null });
      await chip.waitFor();
      assert.equal((await chip.innerText()).trim(), 'context 55%');
      assert.match(await chip.getAttribute('title'), /55% full/);
      const normal = await color();
      await read({ percent: 13.1, window: '1.0M' });
      assert.equal((await chip.innerText()).trim(), 'context 13.1%');
      assert.match(await chip.getAttribute('title'), /1\.0M-token window/);
      await read({ percent: 78, window: null });
      const warn = await color();
      await read({ percent: 95, window: null });
      const critical = await color();
      assert.equal(new Set([normal, warn, critical]).size, 3);
      assert.ok(await chip.evaluate(e => e.classList.contains('critical')));
      await read({ percent: null, window: '131K' });
      assert.equal((await chip.innerText()).trim(), 'context ?');
      // A stopped agent keeps no figure.
      const gone = state.recipients.find(r => r.pane_alive === false);
      gone.activity = { status: 'stopped', context: { percent: 40, window: null } };
      await page.goto(base + `#/agent/${gone.user_id}`);
      await page.waitForSelector('.fhead');
      assert.equal(await chip.count(), 0);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('offline agents show per team and can be retired, there or from their page', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const ghost = { user_id: 'old-ghost', node: 'willow-linux', flavor: 'claude', pane_alive: false, team_id: 1, registered_at: state.now - 9000, summaries: [] };
  state.recipients.push(ghost);
  const asked = [];
  await page.route('**/recipients/retire', async r => {
    const ids = r.request().postDataJSON().user_ids;
    asked.push(ids);
    state.recipients = state.recipients.filter(x => !ids.includes(x.user_id));
    await r.fulfill({ json: { ok: true, retired: ids, kept_live: [], unknown: [] } });
  });
  await page.route('**/agents/stopped-agent/retire', async r => {
    asked.push(['stopped-agent']);
    state.recipients = state.recipients.filter(x => x.user_id !== 'stopped-agent');
    state.retired_agents = [{ original_id: 'stopped-agent', archive_id: 'archive-id',
      retired_at: Date.UTC(2026, 10, 22) / 1000 }];
    await r.fulfill({ json: { ok: true, archive_id: 'archive-id', reopened_tasks: [] } });
  });
  try {
    await page.goto(base + '#/');
    const team = page.locator('#agent-sidebar .team-bees-group', { hasText: 'agent-swarm' });
    await team.locator('.team-bees-offline', { hasText: '1 offline: old-ghost' }).waitFor();
    await team.locator('button.retire').click();
    const question = await answer(page);
    await page.locator('#agent-sidebar .team-bees-offline', { hasText: 'old-ghost' }).waitFor({ state: 'detached' });
    assert.deepEqual(asked, [['old-ghost']]);
    assert.match(question, /Retire old-ghost\? It leaves the dashboard and its team\. History is archived, unfinished tasks are reopened, and the names can be used again\./);
    // A stopped agent's own page offers retire instead of stop.
    await page.goto(base + '#/agent/stopped-agent');
    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    await page.locator('.fhead').getByRole('button', { name: 'retire agent', exact: true }).click();
    await answer(page);
    await page.getByRole('heading', { name: 'stopped-agent (retired Nov 22)' }).waitFor();
    assert.equal(await page.locator('.stage .composer').count(), 0);
    await page.reload();
    await page.getByRole('heading', { name: 'stopped-agent (retired Nov 22)' }).waitFor();
    assert.deepEqual(asked[1], ['stopped-agent']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('after a failed switch the page offers the harness from before it', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const asked = [], stopped = state.recipients.find(x => x.user_id === 'stopped-agent');
  Object.assign(stopped, { switched_from: 'claude', since_switch: 2, flavor: 'agy',
    conversation_note: 'the conversation is not handed over yet: waiting at a trust prompt' });
  await page.route('**/agents/*/resume', async r => {
    asked.push(r.request().postDataJSON());
    if (asked.length === 1) return r.fulfill({ status: 409, json: { detail: { error: "pi still runs in stopped-agent's pane" } } });
    Object.assign(stopped, { pane_alive: true, switched_from: null });
    await r.fulfill({ json: { ok: true, user_id: 'stopped-agent', pane_label: 'agents:7.0', cwd: '/home/k/agents', launch: 'ok' } });
  });
  try {
    await page.goto(base + '#/agent/stopped-agent');
    await page.locator('.fhead').getByRole('button', { name: 'resume agent', exact: true }).waitFor();
    const back = page.locator('.fhead').getByRole('button', { name: 'go back to claude', exact: true });
    await page.locator('.fhead').getByText('the conversation is not handed over yet: waiting at a trust prompt').waitFor();
    await back.click();
    assert.match(await page.locator('.page-dialog-message').textContent(), /does not have what agy received and did since: 2 messages\./);
    await page.locator('.page-dialog').getByRole('button', { name: 'Cancel' }).click();
    assert.equal(asked.length, 0);
    await back.click();
    await answer(page);
    await page.getByText("Could not resume: pi still runs in stopped-agent's pane", { exact: true }).waitFor();
    await back.click();
    await answer(page);
    await back.waitFor({ state: 'detached' });
    assert.deepEqual(asked, [{ source: true, apply: true }, { source: true, apply: true }]);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a stopped agent can be resumed from its page', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const asked = [];
  await page.route('**/agents/*/resume', async r => {
    asked.push(r.request().url());
    if (asked.length === 1) return r.fulfill({ status: 409, json: { detail: { error: 'the hub does not know which folder stopped-agent ran in' } } });
    state.recipients.find(x => x.user_id === 'stopped-agent').pane_alive = true;
    await r.fulfill({ json: { ok: true, user_id: 'stopped-agent', pane_label: 'agents:7.0', cwd: '/home/k/agents', launch: 'ok' } });
  });
  try {
    await page.goto(base + '#/agent/stopped-agent');
    const resume = page.locator('.fhead').getByRole('button', { name: 'resume agent', exact: true });
    await resume.click();
    await page.getByText('Could not resume: the hub does not know which folder stopped-agent ran in', { exact: true }).waitFor();
    await resume.click();
    // Running again: the page says where, and offers stop, not resume.
    await page.getByText('Resuming in agents:7.0 (/home/k/agents).', { exact: true }).waitFor();
    await resume.waitFor({ state: 'detached' });
    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    await page.locator('.fhead .stop-agent').waitFor();
    assert.equal(asked.length, 2);
    assert.match(asked[0], /\/agents\/stopped-agent\/resume$/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('detail stop confirms, handles failure, retries, and keeps history on the page', async () => {
  const { page, state, errors } = await setup(390, 844);
  let calls = 0;
  await page.route('**/agents/stoat/stop', async route => {
    calls++;
    assert.equal(route.request().method(), 'POST');
    if (calls === 1) return route.abort();
    state.recipients.find(r => r.user_id === 'stoat').pane_alive = false;
    await route.fulfill({ json: { ok: true, already_stopped: false } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    const stop = page.locator('.fhead').getByRole('button', { name: 'stop agent', exact: true });
    await stop.click();
    await answer(page, 'cancel');
    assert.equal(calls, 0);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'stop agent');
    await stop.click();
    assert.match(await answer(page), /stoat on willow-linux/);
    await page.getByText('Stop not confirmed. Check the agent\'s status before retrying.', { exact: true }).waitFor();
    assert.equal(await stop.isEnabled(), true);
    await stop.click();
    await answer(page);
    await page.getByText('Agent stopped. Messages and tasks are kept.', { exact: true }).waitFor();
    await stop.waitFor({ state: 'detached' });
    assert.equal(calls, 2);
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
    assert.ok(await page.locator('.thread .msg').count() > 0);
    assert.ok(await page.locator('.agent-task-row, .team-task-button').count() > 0);
    await page.goto(base + '#/agent/stopped-agent');
    await page.waitForSelector('.fhead');
    assert.equal(await page.locator('.fhead .stop-agent').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('compact and stop ask in the page: Esc cancels, Enter confirms, errors show a notice', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.recipients.find(r => r.user_id === 'stoat').compact_command = '/compact';
  const typed = [];
  await page.route('**/agents/stoat/terminal', async route => {
    typed.push(route.request().postDataJSON());
    if (typed.length === 1) return route.fulfill({ status: 409, json: { detail: { error: 'pane is busy' } } });
    await route.fulfill({ json: { ok: true } });
  });
  const stops = [];
  await page.route('**/agents/stoat/stop', async route => {
    stops.push(route.request().method());
    state.recipients.find(r => r.user_id === 'stoat').pane_alive = false;
    await route.fulfill({ json: { ok: true, already_stopped: false } });
  });
  const focused = () => page.evaluate(() => document.activeElement?.textContent.trim());
  try {
    await page.goto(base + '#/agent/stoat');
    const compact = page.getByRole('button', { name: 'compact', exact: true });
    const dialog = page.locator('dialog.page-dialog[open]');
    await compact.click();
    await dialog.waitFor();
    assert.equal(await dialog.locator('.page-dialog-message').textContent(),
      "Compact stoat's context? This types /compact into its pane.");
    assert.equal(await focused(), 'OK');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual(typed, []);
    assert.equal(await focused(), 'compact');

    await compact.click();
    await dialog.waitFor();
    await page.keyboard.press('Enter');
    assert.equal(await answer(page), 'Could not compact stoat: pane is busy');
    assert.deepEqual(typed, [{ text: '/compact' }]);

    const sent = page.waitForResponse(r => r.url().endsWith('/agents/stoat/terminal'));
    await compact.click();
    await answer(page);
    await sent;
    await page.getByRole('button', { name: 'compact', exact: true }).waitFor();
    assert.equal(typed.length, 2);
    assert.equal(await dialog.count(), 0);

    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    const stop = page.locator('.fhead').getByRole('button', { name: 'stop agent', exact: true });
    await stop.click();
    await dialog.waitFor();
    assert.match(await dialog.locator('.page-dialog-message').textContent(), /^Stop stoat on willow-linux\? /);
    await page.keyboard.press('Enter');
    await page.getByText('Agent stopped. Messages and tasks are kept.', { exact: true }).waitFor();
    assert.deepEqual(stops, ['POST']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('the terminal view shows pane colors and chat colors code, diffs and Markdown', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const E = '\x1b';
  await page.route('**/api/peek/**', r => r.fulfill({ json: { pane_label: 'agent-swarm:0.1', error: null,
    text: `plain ${E}[31mred${E}[0m ${E}[1;38;5;174mpink${E}[0m <b>not bold</b>\n${E}[39m\n` } }));
  state.messages.push({ id: 61, sender: 'stoat', recipient: 'owner', ts: state.now, status: 'delivered', attachments: [],
    content: 'Patch:\n```\n--- a/x.py\n+++ b/x.py\n@@ -1 +1 @@\n-old\n+new\n```\n```python\ndef f(): pass\n```\n\nRun `buzz tasks` **now**:\n\n- one\n\n| a | b |\n|---|---|\n| 1 | 2 |' });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.agent-controls').getByRole('button', { name: 'terminal', exact: true }).click();
    const pre = page.locator('.scope pre');
    await pre.getByText('red', { exact: true }).waitFor();
    const color = text => pre.locator('.rows > span', { hasText: text }).evaluate(e => {
      const s = getComputedStyle(e); return [s.color, s.fontWeight];
    });
    assert.deepEqual(await color('red'), ['rgb(224, 108, 85)', '400']);
    assert.deepEqual(await color('pink'), ['rgb(215, 135, 135)', '700']);
    assert.equal(await pre.locator('b').count(), 0);
    assert.match(await pre.innerText(), /^plain red pink <b>not bold<\/b>$/);
    const bubble = page.locator('.thread .msg .md').last();
    const tint = sel => bubble.locator(sel).first().evaluate(e => getComputedStyle(e).color);
    assert.equal(await tint('.hljs-addition'), 'rgb(143, 191, 111)');
    assert.equal(await tint('.hljs-deletion'), 'rgb(224, 108, 85)');
    assert.equal(await bubble.locator('.hljs-keyword').first().innerText(), 'def');
    // Inline code, bold and table headers are off honey (rgb(242, 169, 59)),
    // which marks the dashboard's own controls; fenced code keeps its colors.
    assert.equal(await tint('p > code'), 'rgb(166, 227, 161)');
    assert.equal(await tint('strong'), 'rgb(255, 135, 175)');
    assert.equal(await tint('th'), 'rgb(255, 247, 230)');
    assert.equal(await bubble.locator('li').first().evaluate(e => getComputedStyle(e, '::marker').color), 'rgb(168, 152, 120)');
    assert.notEqual(await tint('pre code'), 'rgb(166, 227, 161)');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('an image an agent attaches shows under its message, like the owner\'s', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const name = 'a'.repeat(64) + '.png';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const fetched = [];
  await page.route(/\/attachments\//, r => {
    fetched.push(new URL(r.request().url()).pathname);
    return r.fulfill({ body: png, contentType: 'image/png' });
  });
  state.messages.push({ id: 62, sender: 'stoat', recipient: 'owner', ts: state.now, status: 'delivered',
    content: 'the litter box', attachments: [name] });
  try {
    await page.goto(base + '#/agent/stoat');
    const image = page.locator('.thread .msg', { hasText: 'the litter box' }).locator('.msg-images img');
    await image.waitFor();
    // The thread loads the small preview only; the full file waits for a tap.
    assert.equal(await image.getAttribute('src'), `/attachments/${name}/thumb`);
    assert.equal(await image.getAttribute('loading'), 'lazy');
    assert.equal(await image.getAttribute('decoding'), 'async');
    assert.equal(await image.evaluate(img => img.complete && img.naturalWidth), 1);
    assert.deepEqual(fetched.filter(path => path.includes(name)), [`/attachments/${name}/thumb`]);
    assert.ok(fetched.every(path => path.endsWith('/thumb')), fetched.join());
    const link = page.locator('.thread .msg', { hasText: 'the litter box' }).locator('a.image-link');
    assert.equal(await link.getAttribute('href'), `/attachments/${name}`);
    assert.equal(await link.getAttribute('target'), '_blank');
    // A new tab is outside the page's routes: serve the full file for it.
    await page.context().route(`**/attachments/${name}`, r => {
      fetched.push(new URL(r.request().url()).pathname);
      return r.fulfill({ body: png, contentType: 'image/png' });
    });
    const [full] = await Promise.all([page.waitForEvent('popup'), image.click()]);
    await full.waitForURL(url => url.pathname === `/attachments/${name}`);
    assert.equal(fetched.at(-1), `/attachments/${name}`);
    await full.close();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('a preview that fails to load still links to the full image', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const name = 'c'.repeat(64) + '.png';
  await page.route(`**/attachments/${name}/thumb`, r => r.fulfill({ status: 500, body: 'boom' }));
  state.messages.push({ id: 63, sender: 'stoat', recipient: 'owner', ts: state.now, status: 'delivered',
    content: 'the broken preview', attachments: [name] });
  try {
    await page.goto(base + '#/agent/stoat');
    const link = page.locator('.thread .msg', { hasText: 'the broken preview' }).locator('a.image-link');
    await link.filter({ hasText: 'Preview unavailable' }).waitFor();
    assert.equal(await link.getAttribute('href'), `/attachments/${name}`);
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [390, 1500]) {
  test(`interrupt controls at ${width}px send control keys with terminal closed and guard rapid Ctrl+C`, async () => {
    const {page, state, errors} = await setup(width, 900, width < 500);
    const sent=[];
    let outcome='ok';
    await page.route('**/agents/stoat/terminal', async route => {
      sent.push(route.request().postDataJSON());
      if(outcome==='failed') return route.fulfill({status:409,json:{detail:{error:'recipient offline'}}});
      if(outcome==='unknown') return route.fulfill({status:502,json:{detail:{status:'unknown',error:'could not type into the pane',detail:'connection lost'}}});
      return route.fulfill({json:{ok:true,user_id:'stoat'}});
    });
    state.recipients.find(r=>r.user_id==='stoat').control_keys=[
      {key:'C-c',label:'Ctrl+C',title:'Interrupt'},{key:'C-b',label:'Ctrl+B',title:'Background'}];
    try {
      await page.goto(base+'#/agent/stoat');
      await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
      const group=page.getByRole('group',{name:'Keys for stoat',exact:true});
      const ctrlC=group.getByRole('button',{name:'Send Ctrl+C to stoat',exact:true});
      const ctrlB=group.getByRole('button',{name:'Send Ctrl+B to stoat',exact:true});
      await ctrlC.waitFor();
      assert.equal(await page.locator('details.scope').getAttribute('open'),null);
      await ctrlC.click();
      await page.locator('.agent-controls').getByRole('status').filter({hasText:'Ctrl+C sent.'}).waitFor();
      assert.equal(await ctrlC.isDisabled(),true);
      // Even a synthetic extra click cannot bypass the synchronous guard.
      await ctrlC.evaluate(b=>b.dispatchEvent(new MouseEvent('click',{bubbles:true})));
      assert.deepEqual(sent,[{key:'C-c'}]);
      await ctrlB.click();
      await page.locator('.agent-controls').getByRole('status').filter({hasText:'Ctrl+B sent.'}).waitFor();
      assert.deepEqual(sent,[{key:'C-c'},{key:'C-b'}]);
      await page.waitForFunction(()=>!document.querySelector('.agent-interrupt button').disabled);
      outcome='unknown';
      await ctrlC.click();
      await page.locator('.agent-controls').getByRole('status').filter({hasText:'not confirmed'}).waitFor();
      assert.equal(sent.length,3);
      outcome='failed';
      await ctrlB.click();
      await page.locator('.agent-controls').getByRole('status').filter({hasText:'recipient offline'}).waitFor();
      assert.equal(await ctrlB.isEnabled(),true);
      assert.equal(await page.locator('details.scope').getAttribute('open'),null);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      state.recipients.find(r=>r.user_id==='stoat').pane_alive=false;
      await group.waitFor({state:'detached'}); // a stopped agent takes no keys
      assert.deepEqual(errors,[]);
    } finally {await page.close();}
  });
}
test('key buttons follow the harness: labels, tooltips, chords, and none when the harness lists none', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const stoat = state.recipients.find(r => r.user_id === 'stoat');
  stoat.control_keys = [
    { key: 'Escape', label: 'Esc', title: 'Interrupt the running turn' },
    { key: 'M-m', label: 'Alt+M', title: 'Send the queued message now instead of after the turn' },
    { key: 'C-x C-s', label: 'Ctrl+X Ctrl+S', title: 'Send queued messages now' },
  ];
  const sent = [];
  await page.route('**/agents/stoat/terminal', async route => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, user_id: 'stoat' } });
  });
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.agent-primary-controls').getByRole('button', { name: 'more', exact: true }).click();
    const group = page.getByRole('group', { name: 'Keys for stoat', exact: true });
    await group.waitFor();
    assert.deepEqual(await group.getByRole('button').allTextContents(), ['Esc', 'Alt+M', 'Ctrl+X Ctrl+S']);
    const altM = group.getByRole('button', { name: 'Send Alt+M to stoat', exact: true });
    assert.equal(await altM.getAttribute('title'), 'Alt+M: Send the queued message now instead of after the turn');
    await altM.click();
    await page.locator('.agent-controls').getByRole('status').filter({ hasText: 'Alt+M sent.' }).waitFor();
    await group.getByRole('button', { name: 'Send Ctrl+X Ctrl+S to stoat', exact: true }).click();
    await page.locator('.agent-controls').getByRole('status').filter({ hasText: 'Ctrl+X Ctrl+S sent.' }).waitFor();
    assert.deepEqual(sent, [{ key: 'M-m' }, { key: 'C-x C-s' }]);
    stoat.control_keys = [];
    await group.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('owner notes edit on the agent detail page, persist beside live status, and clear', async () => {
  const { page, state, errors } = await setup(390,844);
  let fail = false;
  await page.route('**/agents/stoat/owner-note', async route => {
    if (fail) return route.fulfill({status:403,json:{detail:{error:'owner only'}}});
    const text = route.request().postDataJSON().text;
    state.recipients[0].owner_note = text || null;
    state.recipients[0].summaries.unshift({source:'owner',text,ts:state.now});
    await route.fulfill({json:{ok:true,owner_note:text || null}});
  });
  try {
    await page.goto(base+'#/agent/stoat');
    const note = page.locator('.stage .owner-note');
    await page.locator('.agent-more').click();
    await note.waitFor();
    assert.equal(await note.count(),1);
    assert.equal(await page.locator('#agent-sidebar .owner-note').count(),0);
    await note.getByRole('button', {name:'Add owner note for stoat'}).click();
    await note.getByRole('textbox').fill('rhizome integration plan');
    await note.getByRole('button', {name:'save note'}).click();
    await note.getByText('📌 you: rhizome integration plan').waitFor();
    assert.match(await page.locator('.doing-box .now').textContent(), /Reviewing mobile/);
    await page.keyboard.press('Escape'); // the panel lies over the status on a phone
    await page.locator('.status-history summary').click();
    await page.getByText('you noted: rhizome integration plan').waitFor();
    await note.getByRole('button', {name:'Edit owner note for stoat'}).click();
    await note.getByRole('textbox').fill('review design');
    fail = true;
    await note.getByRole('button', {name:'save note'}).click();
    await note.getByRole('alert').filter({hasText:'owner only'}).waitFor();
    assert.equal(state.recipients[0].owner_note,'rhizome integration plan');
    fail = false;
    await page.waitForTimeout(1100); // past the pause after a failure (one-press.js)
    await note.getByRole('button', {name:'save note'}).click();
    await note.getByText('📌 you: review design').waitFor();
    await page.reload();
    await note.getByText('📌 you: review design').waitFor();
    await note.getByRole('button', {name:'Edit owner note for stoat'}).click();
    await note.getByRole('button', {name:'clear note'}).click();
    await note.waitFor({state:'hidden'});
    await page.locator('.agent-more').click();
    await note.getByRole('button', {name:'Add owner note for stoat'}).waitFor();
    assert.equal(state.recipients[0].owner_note,null);
    await page.goto(base+'#/');
    await (await sidebar(page)).locator('.agents-panel').waitFor();
    assert.equal(await page.locator('.owner-note').count(),0);
    await fit(page);
    assert.deepEqual(errors,[]);
  } finally { await page.close(); }
});
for (const platform of ['MacIntel','Linux x86_64']) {
  test(`terminal shortcut toggles the detail pane without losing drafts: ${platform}`, async () => {
    const {page, errors} = await setup(1440,1000,false);
    await page.addInitScript(platform => Object.defineProperty(navigator,'platform',{value:platform}),platform);
    const modifier = platform === 'MacIntel' ? 'Meta' : 'Control';
    try {
      await page.goto(base+'#/agent/stoat');
      const scope = page.locator('.scope');
      assert.equal(await scope.getAttribute('open'),null);
      const composer = page.locator('.thread .composer textarea').first();
      await composer.fill('keep this chat draft');
      const shortcut = platform === 'MacIntel' ? '⌘⇧T' : 'Ctrl+Shift+T';
      const toggle = page.locator('.agent-controls').getByRole('button', { name: 'terminal', exact: true });
      assert.equal(await toggle.getAttribute('title'), `Show the terminal (${shortcut})`);
      assert.equal(await toggle.getAttribute('aria-keyshortcuts'), `${modifier}+Shift+T`);
      await composer.press(`${modifier}+Shift+y`);
      assert.equal(await scope.evaluate(e => e.open), false);
      await composer.press(`${modifier}+Shift+t`);
      await page.waitForFunction(() => document.querySelector('.scope').open);
      await scope.locator('pre').filter({hasText:'Reviewing mobile layouts'}).waitFor();
      assert.equal(await composer.inputValue(),'keep this chat draft');
      const input = scope.getByRole('textbox');
      assert.equal(await scope.locator('summary').getAttribute('title'), `Hide the terminal (${shortcut})`);
      assert.equal(await page.getByRole('textbox', { name: 'Task title' }).count(), 0);
      await input.fill('/model');
      await input.press(`${modifier}+Shift+t`);
      await page.waitForFunction(() => !document.querySelector('.scope').open);
      assert.equal(await page.evaluate(() => document.activeElement.textContent),'terminal▾');
      await page.keyboard.press(`${modifier}+Shift+t`);
      assert.equal(await input.inputValue(),'/model');
      // Bare typing, wrong modifiers, and key repeat never toggle it.
      await page.keyboard.press('t');
      await page.keyboard.press(`${modifier}+t`);
      await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyT',shiftKey:true,repeat:true,ctrlKey:navigator.platform!=='MacIntel',metaKey:navigator.platform==='MacIntel'})));
      assert.equal(await scope.evaluate(e => e.open),true);
      await page.keyboard.press(`${modifier}+k`);
      await page.keyboard.press(`${modifier}+Shift+t`);
      assert.equal(await scope.evaluate(e => e.open),true);
      await page.keyboard.press('Escape');
      await page.keyboard.press(`${modifier}+Shift+t`);
      await page.waitForFunction(() => !document.querySelector('.scope').open);
      await page.locator('.agent-controls').getByRole('button', { name: 'terminal', exact: true }).click();
      await page.keyboard.press(`${modifier}+Shift+t`);
      await page.waitForFunction(() => !document.querySelector('.scope').open);
      assert.deepEqual(errors,[]);
    } finally { await page.close(); }
  });
}
test('the spawn form offers each machine its own start folders and sends the pick', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.nodes[0].spawn_dirs = ['~/agents', '~/work/orchard'];
  state.nodes[1].spawn_dirs = ['~/agents', '~/orchard'];
  await page.route('**/api/spawn-options', r => r.fulfill({ json: { harnesses: [
    { flavor: 'claude', models: [] }, { flavor: 'codex', models: [] }] } }));
  const sent = [];
  await page.route('**/agents/spawn', r => { sent.push(r.request().postDataJSON());
    r.fulfill({ json: { ok: true, user_id: 'newbie', tmux_pane: '%9', launch: 'ok' } }); });
  try {
    await page.goto(base + '#/agent/stoat');
    const form = page.locator('#agent-sidebar form.spawn');
    const folder = form.locator('select[title="start folder"]');
    await folder.waitFor();
    assert.deepEqual(await folder.locator('option').allTextContents(), ['~/agents', '~/work/orchard']);
    await folder.selectOption('~/work/orchard');
    await form.locator('button[type=submit]').click();
    for (let i = 0; i < 20 && sent.length < 1; i++) await page.waitForTimeout(50);
    await form.locator('select[title="machine"]').selectOption('willow-mbp');
    // ~/work/orchard is not a Mac folder, so the pick falls back to the Mac's first.
    assert.deepEqual(await folder.locator('option').allTextContents(), ['~/agents', '~/orchard']);
    assert.equal(await folder.inputValue(), '~/agents');
    await form.locator('button[type=submit]').click();
    await form.locator('button[type=submit]', { hasText: 'spawn agent' }).waitFor();
    for (let i = 0; i < 20 && sent.length < 2; i++) await page.waitForTimeout(50);
    assert.equal(sent[0].cwd, '~/work/orchard');
    // The default model sends no model, and there is no permission choice to send.
    assert.equal(sent[0].model, null);
    assert.ok(!('permissions' in sent[0]));
    assert.equal(sent[0].node, undefined);
    assert.deepEqual([sent[1].node, sent[1].cwd], ['willow-mbp', '~/agents']);
    // A machine that lists none shows no folder choice and sends none.
    state.nodes[1].spawn_dirs = [];
    await page.reload();
    await form.locator('select[title="machine"]').selectOption('willow-mbp');
    assert.equal(await folder.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('the spawn form offers Rex where a Rex server answers and says why not elsewhere', async () => {
  const { page, errors } = await setup(1500, 900, false);
  await page.route('**/api/spawn-options', r => r.fulfill({ json: {
    harnesses: [{ flavor: 'claude', models: [] }],
    terminals: {
      'willow-linux': [{ name: 'tmux', available: true, reason: null },
        { name: 'rex', available: false, reason: 'no Rex server answers' }],
      'willow-mbp': [{ name: 'tmux', available: true, reason: null },
        { name: 'rex', available: true, reason: null }],
    } } }));
  const sent = [];
  await page.route('**/agents/spawn', r => { sent.push(r.request().postDataJSON());
    r.fulfill({ json: { ok: true, user_id: 'newbie', tmux_pane: '%9', launch: 'ok' } }); });
  try {
    await page.goto(base + '#/agent/stoat');
    const form = page.locator('#agent-sidebar form.spawn');
    const term = form.locator('select[title="terminal"]');
    await term.waitFor();
    const rex = term.locator('option[value="rex"]');
    assert.equal(await rex.textContent(), 'Rex (no Rex server answers)');
    assert.equal(await rex.isDisabled(), true);
    assert.equal(await term.inputValue(), 'tmux');
    await form.locator('button[type=submit]').click();
    for (let i = 0; i < 20 && sent.length < 1; i++) await page.waitForTimeout(50);
    // tmux, the default, sends no terminal.
    assert.ok(!('terminal' in sent[0]));
    await form.locator('select[title="machine"]').selectOption('willow-mbp');
    assert.equal(await rex.isDisabled(), false);
    assert.equal(await rex.textContent(), 'Rex');
    await term.selectOption('rex');
    await form.locator('button[type=submit]', { hasText: 'spawn agent' }).waitFor();
    await form.locator('button[type=submit]').click();
    for (let i = 0; i < 20 && sent.length < 2; i++) await page.waitForTimeout(50);
    assert.deepEqual([sent[1].node, sent[1].terminal], ['willow-mbp', 'rex']);
    // Back on a machine where Rex cannot start one, the pick falls back to tmux.
    await form.locator('select[title="machine"]').selectOption('');
    assert.equal(await term.inputValue(), 'tmux');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a Rex pick survives Rex going away on the same machine and blocks the spawn until tmux is picked', async () => {
  const { page, errors } = await setup(1500, 900, false);
  let rexHere = { name: 'rex', available: true, reason: null };
  await page.route('**/api/spawn-options', r => r.fulfill({ json: {
    harnesses: [{ flavor: 'claude', models: [] }],
    terminals: { 'willow-linux': [{ name: 'tmux', available: true, reason: null }, rexHere] } } }));
  const sent = [];
  await page.route('**/agents/spawn', r => { sent.push(r.request().postDataJSON());
    r.fulfill({ json: { ok: true, user_id: 'newbie', tmux_pane: '%9', launch: 'ok' } }); });
  try {
    await page.goto(base + '#/agent/stoat');
    const form = page.locator('#agent-sidebar form.spawn');
    const term = form.locator('select[title="terminal"]');
    const submit = form.locator('button[type=submit]');
    await term.waitFor();
    await term.selectOption('rex');
    // The tab is hidden, the Rex server stops, the tab comes back.
    rexHere = { name: 'rex', available: false, reason: 'no Rex server answers' };
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await form.locator('.spawn-note', { hasText: 'no Rex server answers' }).waitFor();
    assert.equal(await term.inputValue(), 'rex');
    assert.equal(await submit.isDisabled(), true);
    assert.equal(sent.length, 0);
    // Picking tmux is the user's choice, and spawns.
    await term.selectOption('tmux');
    assert.equal(await submit.isDisabled(), false);
    assert.equal(await form.locator('.spawn-note').count(), 0);
    await submit.click();
    for (let i = 0; i < 20 && sent.length < 1; i++) await page.waitForTimeout(50);
    assert.ok(!('terminal' in sent[0]));
    // Rex back: a Rex pick spawns in Rex.
    rexHere = { name: 'rex', available: true, reason: null };
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await term.locator('option[value="rex"]:not([disabled])').waitFor({ state: 'attached' });
    await term.selectOption('rex');
    await submit.click();
    for (let i = 0; i < 20 && sent.length < 2; i++) await page.waitForTimeout(50);
    assert.equal(sent[1].terminal, 'rex');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('the spawn form offers the reasoning levels of the picked harness and model', async () => {
  const { page, errors } = await setup(1500, 900, false);
  await page.route('**/api/spawn-options', r => r.fulfill({ json: { harnesses: [
    { flavor: 'claude', models: ['opus'], efforts: ['low', 'high', 'max'], model_efforts: {} },
    { flavor: 'codex', models: ['sol', 'luna'], efforts: ['low', 'high', 'ultra'], model_efforts: { luna: ['low', 'high'] } },
    { flavor: 'hermes', models: [], efforts: [], model_efforts: {} },
    // A hub that sends no levels at all.
    { flavor: 'pi', models: [] }] } }));
  const sent = [];
  await page.route('**/agents/spawn', r => { sent.push(r.request().postDataJSON());
    r.fulfill({ json: { ok: true, user_id: 'newbie', tmux_pane: '%9', launch: 'ok' } }); });
  try {
    await page.goto(base + '#/agent/stoat');
    const form = page.locator('#agent-sidebar form.spawn');
    const harness = form.locator('select[title="harness"]');
    const model = form.locator('select[title="model"]');
    const effort = form.locator('select[title="reasoning effort"]');
    const texts = () => effort.locator('option').allTextContents();
    const spawn = async () => {
      const n = sent.length;
      await form.locator('button[type=submit]').click();
      for (let i = 0; i < 40 && sent.length === n; i++) await page.waitForTimeout(50);
      await form.locator('button[type=submit]', { hasText: 'spawn agent' }).waitFor();
      return sent[n];
    };
    await effort.locator('option[value="max"]').waitFor({ state: 'attached' });
    assert.deepEqual(await texts(), ['default effort', 'low effort', 'high effort', 'max effort']);
    assert.equal(await effort.inputValue(), '');
    // No pick sends no level.
    assert.ok(!('effort' in await spawn()));
    await effort.selectOption('max');
    assert.equal((await spawn()).effort, 'max');
    // A new harness starts on its default again, with its own levels.
    await harness.selectOption('codex');
    assert.equal(await effort.inputValue(), '');
    assert.deepEqual(await texts(), ['default effort', 'low effort', 'high effort', 'ultra effort']);
    await effort.selectOption('ultra');
    await model.selectOption('sol');
    assert.equal(await effort.inputValue(), 'ultra');
    assert.deepEqual(await spawn(), { flavor: 'codex', model: 'sol', effort: 'ultra' });
    // A model with fewer levels: the pick it lacks falls back to the default.
    await model.selectOption('luna');
    assert.deepEqual(await texts(), ['default effort', 'low effort', 'high effort']);
    assert.equal(await effort.inputValue(), '');
    assert.deepEqual(await spawn(), { flavor: 'codex', model: 'luna' });
    await effort.selectOption('high');
    await model.selectOption('sol');
    assert.equal(await effort.inputValue(), 'high');
    // A harness with no levels has nothing to pick and sends none.
    for (const flavor of ['hermes', 'pi']) {
      await harness.selectOption(flavor);
      assert.ok(await effort.isDisabled());
      assert.deepEqual(await texts(), ['default effort']);
      assert.deepEqual(await spawn(), { flavor, model: null });
    }
    await harness.selectOption('claude');
    assert.ok(await effort.isEnabled());
    assert.equal(await effort.inputValue(), '');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('the spawn form reloads its model lists when the tab comes back into view', async () => {
  const { page, errors } = await setup(1500, 900, false);
  let pi = ['openrouter/old/model'];
  await page.route('**/api/spawn-options', r => r.fulfill({ json: { harnesses: [
    { flavor: 'claude', models: [] }, { flavor: 'pi', models: pi }] } }));
  try {
    await page.goto(base + '#/agent/stoat');
    const form = page.locator('#agent-sidebar form.spawn');
    await form.locator('select[title="harness"] option[value="pi"]').waitFor({ state: 'attached' });
    await form.locator('select[title="harness"]').selectOption('pi');
    const model = form.locator('select[title="model"]');
    assert.deepEqual(await model.locator('option').allTextContents(), ['default model', 'openrouter/old/model']);
    pi = ['openrouter/new/one', 'local/new-two'];
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await model.locator('option', { hasText: 'local/new-two' }).waitFor({ state: 'attached' });
    assert.deepEqual(await model.locator('option').allTextContents(),
      ['default model', 'openrouter/new/one', 'local/new-two']);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('sidebar chip and tile tooltips prefer owner note and fall back to current status', async () => {
  const {page,state,errors}=await setup(1440,900,false);
  state.recipients[0].owner_note='Pinned integration plan';
  state.recipients[0].summaries=[{source:'owner',text:'old owner history'}, {source:'agent',text:'Current runtime fallback'}];
  state.recipients[1].summaries=[{source:'owner',text:'old owner history'}, {source:'title',text:'Current status from title'}, {source:'agent',text:'older status'}];
  try {
    await page.goto(base+'#/');
    const sidebar=page.locator('#agent-sidebar');
    const chip=sidebar.locator('.team-mate[href="#/agent/stoat"]');
    await chip.waitFor();
    await chip.hover();
    const title=await chip.getAttribute('title');
    assert.match(title,/stoat · willow-linux · Codex · working/);
    assert.match(title,/📌 note: Pinned integration plan/);
    assert.doesNotMatch(title,/Current runtime fallback|old owner history/);
    const other=sidebar.locator(`.team-mate[href="#/agent/${names[1]}"]`);
    assert.match(await other.getAttribute('title'),/Current status from title/);
    assert.doesNotMatch(await other.getAttribute('title'),/old owner history|older status/);
    assert.doesNotMatch(await sidebar.innerText(),/Pinned integration plan|Current runtime fallback/);
    await sidebar.getByRole('button',{name:'tiles',exact:true}).click();
    const tile=sidebar.locator('.bee-tile[href="#/agent/stoat"]');
    await tile.waitFor();
    await tile.hover();
    assert.equal(await tile.getAttribute('title'),title);
    assert.match(await sidebar.locator(`.bee-tile[href="#/agent/${names[1]}"]`).getAttribute('title'),/Current status from title/);
    assert.doesNotMatch(await sidebar.innerText(),/Pinned integration plan|Current runtime fallback/);
    state.recipients[0].owner_note=null;
    await page.waitForFunction(()=>document.querySelector('#agent-sidebar .bee-tile[href="#/agent/stoat"]')?.title.includes('Current runtime fallback'));
    assert.doesNotMatch(await tile.getAttribute('title'),/📌 note:|old owner history|Pinned integration plan/);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});
test('the model label switches a Codex agent and shows why a switch failed', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  await page.route('**/api/spawn-options', r => r.fulfill({ json: { harnesses: [
    { flavor: 'codex', models: ['gpt-6.1-sol', 'gpt-6-luna'] }] } }));
  const sent = [];
  let fail = false;
  await page.route('**/agents/stoat/switch-model', r => {
    sent.push(r.request().postDataJSON());
    if (fail) return r.fulfill({ status: 502, json: { detail: {
      error: 'timed out waiting for the /model picker', screen: '› Ask Codex\n  GPT-6-Luna medium · ~/x' } } });
    state.recipients[0].model = 'gpt-6-luna';
    return r.fulfill({ json: { ok: true, user_id: 'stoat', model: 'gpt-6-luna' } });
  });
  await page.route('**/agents/stoat/model', r => { throw new Error('a switchable agent must not just be relabelled'); });
  try {
    await page.goto(base + '#/agent/stoat');
    const label = page.locator('button.model-label').first();
    assert.match(await label.getAttribute('title'), /^Switch this agent's model/);
    await label.click();
    // A real dropdown lists every known model, not just ones matching the box.
    const pick = page.getByRole('combobox', { name: 'Model for stoat' });
    assert.equal(await pick.evaluate(el => el.tagName), 'SELECT');
    assert.deepEqual(await pick.locator('option').allTextContents(), ['gpt-6.1-sol', 'gpt-6-luna', 'other…']);
    await pick.selectOption('gpt-6-luna');
    await page.getByRole('button', { name: 'switch', exact: true }).click();
    await page.locator('button.model-label', { hasText: 'gpt-6-luna' }).first().waitFor();
    assert.deepEqual(sent, [{ model: 'gpt-6-luna' }]);

    fail = true;
    await page.locator('button.model-label').first().click();
    await pick.selectOption({ label: 'other…' });
    const input = page.getByRole('textbox', { name: 'Model for stoat' });
    await input.fill('gpt-6.1-sol');
    await input.press('Enter');
    const message = await answer(page);
    assert.match(message, /^Could not switch stoat to gpt-6\.1-sol: timed out waiting for the \/model picker/);
    assert.match(message, /Last screen:\n› Ask Codex\n {2}GPT-6-Luna medium/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('the model label is off, with the reason, only for agy in a Rex block', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const block = 'block:01a27a90-0000-7000-8000-000000000001';
  Object.assign(state.recipients[0], { flavor: 'agy', model: 'gemini-4-neon-high', tmux_pane: block });
  try {
    await page.goto(base + '#/agent/stoat');
    const off = page.locator('button.model-label:disabled').first();
    await off.waitFor();
    assert.match(await off.innerText(), /gemini-4-neon-high/);
    await page.getByText('Not for agy in a Rex block: the change needs a restart.').first().waitFor();
    // A tmux session named "block" is not Rex, and Codex changes in place.
    for (const change of [{ tmux_pane: 'block:0.0' }, { tmux_pane: block, flavor: 'codex' }]) {
      Object.assign(state.recipients[0], { flavor: 'agy' }, change);
      await page.locator('button.model-label:enabled').first().waitFor();
      assert.equal(await page.getByText('Not for agy in a Rex block').count(), 0);
      Object.assign(state.recipients[0], { flavor: 'agy', tmux_pane: block });
      await off.waitFor();
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('an agent stopped by an error shows a red ! on its bee, with the error on hover', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const line = '■ You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at 1:32 PM.';
  const sick = state.recipients[2];
  sick.activity = { status: 'idle', detail: null, error: line, since: state.now };
  try {
    await page.goto(base + '#/');
    const row = page.locator('#agent-sidebar .team-mate', { hasText: sick.user_id });
    const badge = row.locator('svg.agent-bee .bee-error');
    await badge.waitFor();
    assert.equal(await badge.locator('title').textContent(), line);
    assert.match(await row.locator('svg.agent-bee').getAttribute('aria-label'), /error: ■ You’ve hit your usage limit/);
    // The small sidebar bee also gets a readable mark beside the name.
    assert.equal(await row.locator('.agent-error-mark').getAttribute('title'), line);
    // Only the agent with the error is marked.
    assert.equal(await page.locator('#agent-sidebar .bee-error').count(), 1);
    assert.equal(await page.locator('#agent-sidebar .agent-error-mark').count(), 1);
    await page.goto(base + `#/agent/${encodeURIComponent(sick.user_id)}`);
    await page.locator('.fhead svg.agent-bee .bee-error').waitFor();
    assert.equal(await page.locator('.fhead .agent-error').textContent(), `! ${line}`);
    // It clears when the hub stops reporting it.
    sick.activity = { status: 'working', detail: null, error: null, since: state.now };
    await page.locator('.fhead .bee-error').waitFor({ state: 'detached', timeout: 15000 });
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [390, 1280]) {
  test(`agent page disclosure and restart at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 800, width === 390);
    const agent = state.recipients.find(r => r.user_id === 'stoat');
    agent.compact_command = '/compact';
    // Exercise a remote agent through the same hub endpoint.
    agent.node = 'willow-mbp';
    const requests = [];
    let activity = 'idle';
    let forcedError = false;
    const launch = "cd '/Users/fake/project with spaces' && codex resume fake-session";
    await page.route('**/agents/stoat/restart', async route => {
      assert.equal(route.request().method(), 'POST');
      const payload = route.request().postDataJSON();
      requests.push(payload);
      if (activity === 'offline') {
        return route.fulfill({ json: { ok: true, status: 'skipped', reason: 'cannot observe tmux on node willow-mbp' } });
      }
      if (activity === 'draft') {
        return route.fulfill({ json: { ok: true, status: 'skipped',
          reason: 'its input box already holds text', forceable: true, activity: 'idle' } });
      }
      if (activity === 'working' && !payload.force) {
        return route.fulfill({ json: { ok: true, status: 'skipped',
          reason: 'Wait for a quieter moment', forceable: true, activity: 'working' } });
      }
      if (payload.dry_run && payload.force && forcedError) {
        return route.fulfill({ json: { ok: true, status: 'skipped', reason: 'its pane is not verified' } });
      }
      if (payload.dry_run) return route.fulfill({ json: { ok: true, status: 'planned', node: agent.node, pane: '%100', launch } });
      if (payload.force) return route.fulfill({ json: { ok: false, status: 'blocked', reason: 'a confirmation prompt blocked the harness' } });
      return route.fulfill({ json: { ok: true, status: 'restarted', node: agent.node, pane: '%100' } });
    });

    try {
      await page.goto(base + '#/agent/stoat');
      const controls = page.locator('.agent-controls');
      const more = controls.getByRole('button', { name: 'more', exact: true });
      const restart = controls.getByRole('button', { name: 'restart agent', exact: true });
      const stop = controls.getByRole('button', { name: 'stop agent', exact: true });
      await more.waitFor();
      assert.deepEqual(await controls.getByRole('button').allTextContents(), ['copy pane', 'compact', 'terminal▾', 'more▾']);
      assert.equal(await more.getAttribute('aria-expanded'), 'false');
      assert.equal(await restart.count(), 0);
      await more.focus();
      await page.keyboard.press('Enter');
      assert.equal(await more.getAttribute('aria-expanded'), 'true');
      assert.equal(await restart.isVisible(), true);
      assert.equal(await stop.isVisible(), true);

      const dialog = page.getByRole('dialog', { name: 'Restart stoat' });
      const apply = dialog.getByRole('button', { name: 'restart', exact: true });
      const force = dialog.getByRole('checkbox', { name: 'Force restart' });
      await restart.click();
      assert.equal(await dialog.locator('pre').textContent(), launch);
      assert.deepEqual(requests, [{ force: false, dry_run: true }]);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.equal(requests.length, 1);
      assert.equal(await restart.evaluate(el => el === document.activeElement), true);

      await restart.click();
      await apply.click();
      await controls.getByRole('status').getByText('Restarted on willow-mbp in pane %100.').waitFor();
      assert.deepEqual(requests.slice(1), [{ force: false, dry_run: true }, { force: false, dry_run: false }]);

      activity = 'draft';
      await restart.click();
      await dialog.getByText('Agent is idle but not ready: its input box already holds text. Restarting may interrupt an active turn.', { exact: true }).waitFor();
      assert.equal(await apply.isDisabled(), true);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      requests.splice(3);

      activity = 'working';
      forcedError = true;
      await restart.click();
      await dialog.getByText('Agent is currently working. Restarting may interrupt an active turn.', { exact: true }).waitFor();
      assert.equal(await force.isChecked(), false);
      assert.equal(await apply.isDisabled(), true);
      await force.check();
      await dialog.getByRole('alert').getByText('its pane is not verified').waitFor();
      assert.equal(await apply.isDisabled(), true);
      await force.uncheck();
      forcedError = false;
      await force.check();
      assert.equal(await dialog.locator('pre').textContent(), launch);
      assert.deepEqual(requests.slice(3), [
        { force: false, dry_run: true }, { force: true, dry_run: true }, { force: true, dry_run: true },
      ]);
      await force.uncheck();
      assert.equal(await dialog.locator('pre').textContent(), launch);
      assert.equal(await apply.isDisabled(), true);
      await force.check();
      await apply.click();
      await controls.getByRole('status').getByText(/Could not restart agent: a confirmation prompt blocked/).waitFor();
      assert.deepEqual(requests.at(-1), { force: true, dry_run: false });

      activity = 'offline';
      await restart.click();
      await controls.getByRole('status').getByText(/Could not plan restart: cannot observe tmux/).waitFor();
      assert.equal(await dialog.count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

test('"more" starts closed on a reload and on every visit, and a page update leaves it open', async () => {
  const { page, state, errors } = await setup(1280, 900, false);
  try {
    // What an older page saved is not read.
    await page.addInitScript(() => localStorage.setItem('agent-swarm:agent-controls-open', 'true'));
    await page.goto(base + '#/agent/stoat');
    const more = page.locator('.agent-controls').getByRole('button', { name: 'more', exact: true });
    const open = () => more.getAttribute('aria-expanded');
    await more.waitFor();
    assert.equal(await open(), 'false');
    await more.click();
    // An update of the page, seen in the agent's own row.
    state.recipients.find(r => r.user_id === 'stoat').pane_label = 'moved:3.1';
    await page.locator('.fhead').getByText('moved:3.1').waitFor();
    assert.equal(await open(), 'true');
    assert.equal(await page.locator('.agent-more-controls').isVisible(), true);
    for (const leave of [() => page.reload(),
      async () => { await page.goto(base + '#/'); await more.waitFor({ state: 'detached' }); await page.goto(base + '#/agent/stoat'); },
      () => page.evaluate(() => { location.hash = '#/agent/ferret'; })]) {
      if (await open() === 'false') await more.click();
      await leave();
      await page.waitForFunction(() => document.querySelector('.agent-more')?.getAttribute('aria-expanded') === 'false');
      assert.equal(await page.locator('.agent-more-controls').isVisible(), false);
    }
    assert.equal(await page.locator('.fhead .nm').innerText().then(t => t.startsWith('ferret')), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [390, 1280]) {
  test(`the panel lines up, and a result moves nothing and goes away; an error stays: ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 844, width < 500);
    state.recipients.find(r => r.user_id === 'stoat').control_keys = [['Escape', 'Esc'], ['C-c', 'Ctrl+C'], ['M-m', 'Alt+M'], ['C-b', 'Ctrl+B']]
      .map(([key, label]) => ({ key, label, title: label }));
    let refuse = false;
    await page.route('**/agents/stoat/terminal', r => refuse ? r.fulfill({ status: 409, json: { detail: { error: 'recipient offline' } } }) : r.fulfill({ json: { ok: true } }));
    try {
      await page.clock.install();
      await page.goto(base + '#/agent/stoat');
      const controls = page.locator('.agent-controls'), status = controls.getByRole('status');
      const more = controls.getByRole('button', { name: 'more', exact: true });
      await more.click();
      const boxes = () => page.locator('.thread, .agent-more-controls, .agent-more-controls button').evaluateAll(all =>
        all.map(e => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round); }));
      await settled(page);
      const before = await boxes(), buttons = before.slice(1, -1);
      assert.equal(buttons.length, 9); // restart, switch · four keys · note · stop, retire
      assert.equal(new Set(buttons.map(b => b[3])).size, 1, 'one height');
      assert.equal(new Set(buttons.map(b => b[1])).size, 4, 'four rows');
      assert.equal(new Set([0, 2, 6, 7].map(i => buttons[i][0])).size, 1, 'one left edge');
      if (width < 500) assert.ok(buttons.every(b => b[2] >= 44 && b[3] >= 44), JSON.stringify(buttons));
      const press = controls.getByRole('button', { name: 'Send Alt+M to stoat', exact: true });
      await press.click();
      await status.filter({ hasText: 'Alt+M sent.' }).waitFor();
      assert.deepEqual(await boxes(), before);
      await page.clock.runFor(6000);
      assert.equal(await status.textContent(), '');
      refuse = true;
      await press.click();
      await status.filter({ hasText: 'Could not send Alt+M: recipient offline' }).waitFor();
      await page.clock.runFor(20000);
      assert.match(await status.textContent(), /recipient offline/);
      // Closing the panel keeps the error in sight.
      await more.click();
      assert.equal(await status.isVisible(), true);
      assert.match(await status.textContent(), /recipient offline/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}

for (const [width, height, limit] of [[1280, 800, 300], [1440, 1000, 300], [390, 844, 620]]) {
  test(`the chat starts high on the page, also under a long status and a big team: ${width}x${height}`, async () => {
    const { page, state, errors } = await setup(width, height, width < 500);
    state.supervisor = { user_id: 'ferret', objective: '', since: state.now, cursor: 0 };
    const stoat = state.recipients.find(r => r.user_id === 'stoat');
    stoat.summaries.unshift({ source: 'agent', ts: state.now, text: 'a long status that goes on and on '.repeat(12) });
    for (let i = 0; i < 14; i++) state.recipients.push({ ...stoat, user_id: `teammate-number-${i}` });
    const box = s => page.locator(s).first().boundingBox();
    try {
      await page.goto(base + '#/agent/stoat');
      await page.locator('.thread .composer textarea').waitFor();
      await settled(page);
      const top = (await box('.thread')).y;
      assert.ok(top <= limit, `the chat starts at ${top}px`);
      if (width < 500) await fit(page);
      else assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      // This agent shows in the team's one row.
      const here = await box('.team-mate.here'), strip = await box('.team-strip');
      assert.ok(here.x >= strip.x - 1 && here.x + here.width <= strip.x + strip.width + 1, JSON.stringify({ here, strip }));
      if (width > 500) {
        const inWindow = async () => { const c = await box('.thread .composer'); return c.y + c.height; };
        assert.ok(await inWindow() <= height && await inWindow() > height - 40, `the reply box ends at ${await inWindow()}`);
        // A new window size fits again; a height the viewer dragged stays.
        await page.setViewportSize({ width, height: height + 150 });
        await page.waitForFunction(h => document.querySelector('.thread .composer').getBoundingClientRect().bottom > h, height);
        assert.ok(await inWindow() <= height + 150);
        const handle = page.getByRole('separator', { name: 'Resize conversation history' });
        await handle.focus();
        await page.keyboard.press('ArrowUp');
        const dragged = (await box('.msgs')).height;
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(100);
        assert.equal((await box('.msgs')).height, dragged);
      }
      // The whole status shows when its line is opened.
      const now = page.locator('.doing-box .now');
      const low = (await now.boundingBox()).height;
      await page.locator('.status-history summary').click();
      assert.ok((await now.boundingBox()).height > low * 1.5);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('the "more" panel lies over the page and closes on its button, Escape or a press outside, and only then', async () => {
  const { page, state, errors } = await setup(1280, 800, false);
  state.recipients.find(r => r.user_id === 'stoat').control_keys = [{ key: 'Escape', label: 'Esc', title: 'Interrupt' }];
  const sent = [];
  await page.route('**/agents/stoat/terminal', r => { sent.push(r.request().postDataJSON().key); return r.fulfill({ json: { ok: true } }); });
  try {
    await page.goto(base + '#/agent/stoat');
    const more = page.locator('.agent-more'), panel = page.locator('.agent-more-controls');
    const draft = page.locator('.thread .composer textarea');
    await draft.fill('a draft');
    await settled(page);
    const chat = async () => JSON.stringify(await page.locator('.thread').boundingBox());
    const before = await chat();
    await more.click();
    assert.equal(await panel.isVisible(), true);
    assert.equal(await chat(), before);
    const esc = panel.getByRole('button', { name: 'Send Esc to stoat' });
    for (let i = 1; i <= 3; i++) { await esc.click(); await page.waitForFunction(() => document.querySelector('.agent-note').textContent === 'Esc sent.'); }
    assert.equal(await panel.isVisible(), true);
    // A question asked from the panel: its Escape and its buttons leave the panel open.
    for (const answerIt of [() => page.keyboard.press('Escape'), () => page.locator('.page-dialog').getByRole('button', { name: 'cancel' }).click()]) {
      await panel.getByRole('button', { name: 'stop agent' }).click();
      await page.locator('.page-dialog').waitFor();
      await answerIt();
      await page.locator('.page-dialog').waitFor({ state: 'detached' });
      assert.equal(await panel.isVisible(), true);
    }
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('agent-more')), true);
    // The agents panel, which Escape also closes, is still there.
    assert.equal(await page.locator('#agent-sidebar.is-open').count(), 1);
    await more.click(); await more.click();
    assert.equal(await panel.isVisible(), false);
    await more.click();
    await draft.click();
    assert.equal(await panel.isVisible(), false);
    // In focus mode, which covers the panel, Escape leaves focus mode first.
    await more.click();
    await page.keyboard.press('Control+Shift+KeyL');
    await page.locator('.thread.focused').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.thread.focused').waitFor({ state: 'detached' });
    assert.equal(await panel.isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), false);
    assert.equal(await draft.inputValue(), 'a draft');
    assert.equal(sent.length, 3);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('the terminal button opens the panel, and closing it gives the button the focus back', async () => {
  const { page, errors } = await setup(1280, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    const button = page.locator('.agent-controls').getByRole('button', { name: 'terminal', exact: true });
    await button.waitFor();
    const scope = page.locator('.scope');
    assert.equal(await scope.isVisible(), false);
    for (const close of [() => button.click(), () => scope.locator('summary').click()]) {
      await button.click();
      await scope.locator('pre', { hasText: 'Reviewing mobile layouts' }).waitFor();
      assert.equal(await button.getAttribute('aria-expanded'), 'true');
      await close();
      await scope.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement.textContent === 'terminal▾');
      assert.equal(await button.getAttribute('aria-expanded'), 'false');
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('the reply box stays in the window when the usage arrives late and the header grows', async () => {
  const { page, errors } = await setup(1050, 900, false); // here the usage needs a row of its own
  let answerUsage;
  await page.route('**/api/usage-summary', async route => {
    await new Promise(resolve => { answerUsage = resolve; });
    await route.fulfill({ json: { stale: false, providers: ['Anthropic', 'OpenAI', 'Google'].map(label => ({ id: label, label, percent: 40 })) } });
  });
  const sizes = () => page.evaluate(() => ({
    header: document.querySelector('header.top').offsetHeight,
    history: document.querySelector('.thread .msgs').offsetHeight,
    end: Math.round(document.querySelector('.thread .composer').getBoundingClientRect().bottom),
  }));
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.thread .composer textarea').waitFor();
    await settled(page);
    const before = await sizes();
    // The terminal, opened by the viewer, still takes nothing from the history.
    const terminal = page.locator('.agent-controls').getByRole('button', { name: 'terminal', exact: true });
    await terminal.click();
    await page.locator('.scope pre').waitFor();
    answerUsage();
    await page.locator('.usage-summary').waitFor();
    await page.waitForFunction(h => document.querySelector('.thread .msgs').offsetHeight !== h, before.history);
    await terminal.click();
    await page.locator('.scope').waitFor({ state: 'hidden' });
    const after = await sizes();
    assert.ok(after.header > before.header, 'the usage makes the header taller');
    assert.equal(after.history, before.history - (after.header - before.header));
    assert.equal(after.end, before.end);
    assert.ok(after.end <= 900, `the reply box ends at ${after.end}`);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

for (const [width, touch] of [[390, true], [1440, false]]) test(`the tasks under the chat are closed until a press, and again on the next visit, at ${width}px`, async () => {
  const { page, state, errors } = await setup(width, 844, touch);
  for (let i = 0; i < 41; i++) state.tasks.push({ id: 700 + i, title: `Plant row ${i}`, status: i < 3 ? 'open' : 'done', assignee: 'stoat', created_at: now, updated_at: now, depends_on: [], attachments: [] });
  const line = page.locator('.agent-tasks-toggle'), rows = page.locator('.trow'), history = page.getByRole('link', { name: "search stoat's history" });
  const hers = state.tasks.filter(t => t.assignee === 'stoat'), count = { all: hers.length, open: hers.filter(t => t.status !== 'done').length };
  const text = `tasks · ${count.open} open · ${count.all} in all`;
  try {
    await page.goto(base + '#/agent/stoat');
    await line.waitFor();
    assert.equal((await line.innerText()).trim(), text);
    assert.deepEqual([await line.getAttribute('aria-expanded'), await rows.count(), await history.count()], ['false', 0, 0]);
    await openTasks(page);
    assert.deepEqual([await line.getAttribute('aria-expanded'), await rows.count(), await history.count()], ['true', count.all, 1]);
    // Another agent starts closed; Back finds the first one open; a link closed.
    const go = hash => page.evaluate(h => { location.hash = h; }, hash);
    await go('#/agent/hoopoe-codex-gpt5-willowlinux');
    await page.locator('.nm', { hasText: 'hoopoe' }).waitFor();
    assert.equal(await rows.count(), 0);
    await page.goBack();
    await rows.first().waitFor();
    assert.equal(await rows.count(), count.all);
    await go('#/chats');
    await page.locator('.agent-page').waitFor({ state: 'detached' });
    await go('#/agent/stoat');
    await line.waitFor();
    assert.equal(await rows.count(), 0);
    await line.click(); await line.click();
    assert.equal(await rows.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const height of [844, 664, 480]) test(`on a phone the chat with its text box ends with the window, at 390x${height}`, async () => {
  const { page, state } = await setup(390, height);
  for (let i = 0; i < 20; i++) state.messages.push({ id: 900 + i, ts: now + i, sender: i % 2 ? 'owner' : 'stoat', recipient: i % 2 ? 'stoat' : 'owner', content: `Row ${i} of the beans is watered.`, status: 'delivered', attachments: [] });
  state.messages.push({ id: 899, ts: now - 5, sender: 'stoat', recipient: 'smew', content: 'Do you have the hose?', status: 'delivered', attachments: [] });
  try {
    await page.goto(base + '#/chats');
    await page.locator('.chat-row').first().waitFor();
    await page.evaluate(() => { location.hash = '#/agent/stoat'; }); // as a press on a link
    await page.locator('.agent-chats-toggle').waitFor();
    await settled(page);
    const look = () => page.evaluate(() => {
      const box = s => document.querySelector(s).getBoundingClientRect(), last = [...document.querySelectorAll('.msgs .msg')].at(-1).getBoundingClientRect();
      return { left: document.documentElement.scrollHeight - innerHeight - scrollY, chat: box('.thread').top, head: box('.thread-head').bottom,
        field: box('.thread .composer textarea').bottom, folds: box('.agent-folds').height, last: last.bottom, messages: box('.msgs').height };
    });
    const first = await look();
    if (height === 844) assert.ok(first.left < 2, `nothing is left to drag: ${JSON.stringify(first)}`);
    await page.evaluate(() => scrollTo(0, 1e6));
    const end = await look();
    assert.ok(end.chat >= 0, `the whole chat is in the window: ${JSON.stringify(end)}`);
    assert.ok(end.folds <= 46, `one closed line: ${JSON.stringify(end)}`);
    assert.ok(end.messages >= 240 && height - end.field < 75, JSON.stringify(end));
    // The keyboard of a phone takes the lower part; the page keeps its layout.
    await page.locator('.thread .composer textarea').tap();
    await page.setViewportSize({ width: 390, height: Math.min(height, 480) });
    // A phone brings the text box into sight by itself; this is the least that it moves.
    await page.locator('.thread .composer textarea').evaluate(e => e.scrollIntoView({ block: 'nearest' }));
    await page.waitForTimeout(300);
    const typing = await look();
    assert.equal(typing.messages, end.messages, 'the chat does not jump');
    assert.ok(typing.field <= 480 && typing.last > typing.head && typing.last < typing.field, `box and last message in sight: ${JSON.stringify(typing)}`);
  } finally { await page.close(); }
});
