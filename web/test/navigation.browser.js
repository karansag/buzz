// Shortcuts, switchers, tabs and routes.
// Run with `npm run test:browser` (see fixtures/browser.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { names, now } from './fixtures/mobile-state.js';
import { openMocked } from './fixtures/page.js';

let browser, base;
launch(started => ({ browser, base } = started));
const setup = (width, height, touch = true) => openMocked(browser, width, height, touch);
// Opens the header's More menu and follows one of its links.
const fromMore = async (page, href) => {
  await page.locator('.nav-more-button').click();
  await page.locator(`.nav-more-list a[href="${href}"]`).click();
};

test('Alt+H goes back to the overview from any page, keeping the draft', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/agent/stoat');
    const box = page.locator('.thread .composer textarea').first();
    await box.fill('draft for stoat');
    await box.focus();
    await page.keyboard.press('Alt+KeyH');
    await page.waitForFunction(() => location.hash === '#/');
    await page.waitForSelector('.overview');
    await page.goto(base + '#/agent/stoat');
    await page.waitForFunction(() => document.querySelector('.thread .composer textarea')?.value === 'draft for stoat');
    await page.goto(base + '#/chats');
    await page.waitForSelector('nav.views a.on');
    await page.keyboard.press('Alt+KeyH');
    await page.waitForFunction(() => location.hash === '#/');
    // An open agent switcher keeps its keys.
    await page.goto(base + '#/agent/stoat');
    await page.waitForSelector('.thread .composer textarea');
    await page.keyboard.press('Control+KeyK');
    await page.waitForSelector('.quick-switch[open]');
    await page.keyboard.press('Alt+KeyH');
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
    assert.equal(await page.locator('nav.views a[href="#/"]').getAttribute('title'), 'Overview (Ctrl+1 or Alt+H)');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
const focusedTitle = page => page.evaluate(() => document.activeElement?.classList.contains('task-title')
  && document.activeElement.getBoundingClientRect().height > 0);
for (const [width, touch] of [[390, true], [1500, false]]) {
  test(`Alt+T opens the window for a new task from the overview, an agent page, chats and a tab at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, touch);
    state.tabs = ['usage'];
    await page.route('**/tabs/usage/', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>AI Usage</title><input id=q>' }));
    try {
      await page.goto(base + '#/');
      await page.waitForSelector('.overview');
      await page.keyboard.press('Alt+KeyT');
      await page.waitForFunction(() => document.activeElement?.classList.contains('task-title'));
      assert.ok(await focusedTitle(page));
      await page.keyboard.press('Escape');
      await page.locator('dialog.task-dialog').waitFor({ state: 'detached' });
      // From the reply box on an agent page: that agent's task popup opens.
      await page.goto(base + '#/agent/stoat');
      const reply = page.locator('.thread .composer textarea').first();
      await reply.fill('half-written reply');
      await reply.focus();
      await page.keyboard.press('Alt+KeyT');
      await page.waitForFunction(() => document.activeElement?.classList.contains('task-title'));
      assert.ok(await focusedTitle(page));
      assert.equal(await page.locator('dialog.task-dialog[open]').count(), 1);
      await page.keyboard.press('Escape');
      assert.equal(await reply.inputValue(), 'half-written reply');
      await page.locator('dialog.task-dialog').waitFor({ state: 'detached' });
      // The other pages stay where they are.
      await page.goto(base + '#/chats');
      await page.waitForSelector('nav.views a.on');
      await page.keyboard.press('Alt+KeyT');
      await page.waitForFunction(() => document.activeElement?.classList.contains('task-title'));
      assert.ok(await focusedTitle(page));
      assert.equal(await page.evaluate(() => location.hash), '#/chats');
      await page.keyboard.press('Escape');
      // From inside a tab's page.
      await page.goto(base + '#/tab/usage');
      await page.frameLocator('iframe.tab-frame').locator('#q').click();
      await page.keyboard.press('Alt+KeyT');
      await page.waitForFunction(() => document.activeElement?.classList.contains('task-title'));
      await page.keyboard.press('Escape');
      await page.locator('dialog.task-dialog').waitFor({ state: 'detached' });
      // An open agent switcher keeps its keys.
      await page.keyboard.press('Control+KeyK');
      await page.waitForSelector('.quick-switch[open]');
      await page.keyboard.press('Alt+KeyT');
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('task-title')), false);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('a tab from AGENT_SWARM_TABS shows its page and passes shortcuts up', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.tabs = ['usage'];
  await page.route('**/tabs/usage/', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>AI Usage</title><h1>AI usage</h1><input id=q>' }));
  try {
    await page.goto(base + '#/');
    await fromMore(page, '#/tab/usage');
    await page.waitForFunction(() => location.hash === '#/tab/usage');
    assert.equal(await page.locator('.nav-more-button.on').textContent(), 'more ·usage▾');
    const frame = page.frameLocator('iframe.tab-frame');
    assert.equal(await frame.locator('h1').innerText(), 'AI usage');
    assert.ok(await page.locator('iframe.tab-frame').evaluate(e => e.getBoundingClientRect().height >= 480));
    // Alt+H typed inside the page still goes home.
    await frame.locator('#q').click();
    await page.keyboard.press('Alt+KeyH');
    await page.waitForFunction(() => location.hash === '#/');
    // A tab the hub no longer lists explains where tabs come from.
    await page.goto(base + '#/tab/gone');
    await page.waitForSelector('text=AGENT_SWARM_TABS');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const width of [390, 1500]) {
  test(`configured Usage and PR tabs follow built-ins and load their own pages at ${width}px`, async () => {
    const { page, state, errors } = await setup(width, 900, width < 500);
    state.tabs = ['usage', 'prs'];
    const loads = [];
    await page.route('**/tabs/*/**', async route => {
      const path = new URL(route.request().url()).pathname;
      loads.push(path);
      const name = path.split('/')[2];
      if (path.endsWith('api/data')) return route.fulfill({json: {name}});
      if (path.endsWith('style.css')) return route.fulfill({contentType:'text/css',body:'h1 { color: rgb(1, 2, 3); }'});
      return route.fulfill({contentType:'text/html',body:`<!doctype html><link rel="stylesheet" href="style.css"><h1>${name}</h1><output></output><input id=q><script>fetch('api/data').then(r=>r.json()).then(d=>document.querySelector('output').textContent=d.name)</script>`});
    });
    try {
      await page.goto(base + '#/');
      // The first assertion reads the nav as soon as it exists; without this
      // wait a loaded machine can read it a beat before the tabs render.
      await page.waitForSelector('nav.views a[href="#/tab/usage"]', { state: 'attached' });
      // The agent tab (latest owner conversation) sits between overview and
      // chats. A phone keeps task history and boards under More too.
      const bar = width < 500 ? ['overview', 'chats'] : ['overview', 'chats', 'task history', 'boards'];
      const more = width < 500 ? ['task history', 'boards', 'usage', 'prs'] : ['usage', 'prs'];
      assert.deepEqual(await page.locator('nav.views > a:not(.agent-view-tab)').allTextContents(), bar);
      assert.deepEqual(await page.locator('.nav-more-list a').allTextContents(), more);
      assert.equal(await page.locator('nav.views a').nth(1).getAttribute('class'), 'agent-view-tab ');
      for (const name of ['usage', 'prs']) {
        await fromMore(page, `#/tab/${name}`);
        const frame = page.frameLocator('iframe.tab-frame');
        await frame.locator('output').filter({hasText:name}).waitFor();
        assert.equal(await frame.locator('h1').innerText(), name);
        assert.equal(await frame.locator('h1').evaluate(e=>getComputedStyle(e).color), 'rgb(1, 2, 3)');
        assert.equal(await page.locator('.tab-bar a').getAttribute('href'), `/tabs/${name}/`);
        assert.ok(loads.includes(`/tabs/${name}/api/data`));
        assert.ok(loads.includes(`/tabs/${name}/style.css`));
      }
      await page.reload();
      await page.frameLocator('iframe.tab-frame').getByRole('heading', {name:'prs',exact:true}).waitFor();
      assert.equal(await page.locator('.nav-more-current').textContent(), 'prs');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth), width);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
test('Ctrl+Shift+[ / ] step through the header views, including extra tabs', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.tabs = ['usage'];
  await page.route('**/tabs/usage/', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><input id=q>' }));
  try {
    await page.goto(base + '#/agent/stoat');
    const box = page.locator('.thread .composer textarea').first();
    await box.focus();
    const go = async (key, hash) => {
      await page.keyboard.press(key);
      await page.waitForFunction(h => location.hash === h, hash);
    };
    await go('Control+Shift+BracketRight', '#/chats');
    await go('Control+Shift+BracketRight', '#/tasks');
    await go('Control+Shift+BracketRight', '#/board');
    await go('Control+Shift+BracketRight', '#/tab/usage');
    // From inside the tab's page too.
    await page.frameLocator('iframe.tab-frame').locator('#q').click();
    await go('Control+Shift+BracketRight', '#/');
    await go('Control+Shift+BracketRight', '#/agent/stoat');
    await go('Control+Shift+BracketLeft', '#/');
    await go('Control+Shift+BracketLeft', '#/tab/usage');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('agent tab returns to the conversation with its draft and scroll, and survives reload', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.messages.push(...Array.from({length: 45}, (_, i) => ({
    id: i + 3, sender: 'stoat', recipient: 'owner', ts: now + i + 1,
    status: 'delivered', content: `Sample reply ${i + 1}`,
  })));
  const tab = page.locator('nav.views .agent-view-tab');
  const draft = page.locator('.thread .composer textarea').first();
  const messages = page.locator('.thread .msgs').first();
  const tasks = page.locator('nav.views a[href="#/tasks"]');
  try {
    await page.goto(base + '#/agent/stoat?m=15');
    await draft.fill('unsent draft');
    await messages.evaluate(el => { el.scrollTop = 500; });
    await page.waitForFunction(() => document.querySelector('.thread .msgs')?.scrollTop === 500);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await tab.getAttribute('href'), '#/agent/stoat');
    assert.equal(await tab.getAttribute('aria-current'), 'page');
    await tasks.click();
    await tab.click();
    assert.equal(await draft.inputValue(), 'unsent draft');
    assert.ok(Math.abs(await messages.evaluate(el => el.scrollTop) - 500) <= 2);
    await tasks.click();
    state.history = [...state.messages, { id: 48, sender: 'stoat', recipient: 'owner', ts: now + 60,
      status: 'delivered', content: 'A reply arrived while you were away.' }];
    await tab.click();
    await page.getByText('A reply arrived while you were away.').waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector('.thread .msgs');
      return el && el.scrollHeight - el.clientHeight - el.scrollTop < 8;
    });
    assert.equal(await draft.inputValue(), 'unsent draft');
    await tasks.click();
    await page.reload();
    await tab.click();
    assert.equal(await draft.inputValue(), 'unsent draft');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('before any agent page is opened, the agent tab offers the latest owner conversation', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  const tab = page.locator('nav.views .agent-view-tab');
  const top = Math.max(...state.messages.map(m => m.id)) + 1;
  state.messages.push({ id: top, sender: 'owner', recipient: 'stoat', ts: now + 500,
    status: 'delivered', content: 'latest owner message' });
  try {
    await page.goto(base + '#/');
    await page.evaluate(() => localStorage.removeItem('swarm-last-agent'));
    await page.reload();
    await tab.waitFor();
    assert.equal(await tab.getAttribute('href'), '#/agent/stoat');
    assert.equal(await tab.getAttribute('aria-current'), null);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('390px agent tab fits and never points at a retired or unknown saved handle', async () => {
  const { page, state, errors } = await setup(390, 844);
  const user = names[1];
  const tab = page.locator('nav.views .agent-view-tab');
  try {
    await page.goto(base + '#/agent/' + user);
    await tab.waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.ok(await tab.locator('.agent-view-label').evaluate(el => el.scrollWidth > el.clientWidth));
    await fromMore(page, '#/tasks');
    state.retired_agents = [{ original_id: user, archive_id: 'archive-id', retired_at: now }];
    // Even if the same handle was reclaimed before the next poll, it is a new conversation.
    await page.reload();
    await page.locator('.history').waitFor();
    // It may fall back to the latest conversation, but never to the retired agent.
    const href = async () => (await tab.count()) ? tab.getAttribute('href') : null;
    assert.notEqual(await href(), '#/agent/' + user);
    await page.evaluate(() => localStorage.setItem('swarm-last-agent',
      JSON.stringify({ user: 'unknown-agent', retirement: '' })));
    await page.reload();
    await page.locator('.history').waitFor();
    assert.notEqual(await href(), '#/agent/unknown-agent');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('opening the page on a gone agent falls back to the overview', async () => {
  const { page, errors } = await setup(1280, 800, false);
  try {
    await page.goto(base + '#/agent/long-gone');
    await page.waitForFunction(() => location.hash === '#/');
    // Only the first load redirects: following a link to a gone agent later
    // still says so.
    await page.evaluate(() => { location.hash = '#/agent/long-gone'; });
    await page.waitForSelector('text=No agent named');
    assert.equal(await page.evaluate(() => location.hash), '#/agent/long-gone');
    // An agent that still exists stays where it was opened.
    await page.evaluate(() => { location.hash = '#/agent/stoat'; });
    await page.reload();
    await page.waitForSelector('.stage');
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('keyboard switchers search across teams and preserve focused chat on Escape', async () => {
  const { page, state, errors } = await setup(1500, 900, false);
  state.teams.push({ id:2, name:'Research lab', queen:'ferret', members:['ferret','hedgehog'] }, {id:3,name:'Empty team',members:[]});
  state.recipients.find(a => a.user_id === 'ferret').team_id = 2;
  state.recipients.find(a => a.user_id === 'hedgehog').team_id = 2;
  try {
    await page.goto(base + '#/agent/stoat');
    await page.locator('.thread-focus-toggle').first().click();
    const composer = page.locator('.thread.focused textarea').first();
    await composer.fill('keep this draft');
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', {name:'Switch agent'});
    await dialog.waitFor();
    await page.locator('dialog[open]').getByRole('combobox').fill('research ferret');
    assert.equal(await dialog.getByRole('option').count(), 1);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal(await page.locator('.thread.focused').count(), 1);
    assert.equal(await composer.inputValue(), 'keep this draft');
    assert.equal(await composer.evaluate(e => e === document.activeElement), true);
    await page.keyboard.press('Control+Shift+k');
    await page.getByRole('dialog', {name:'Switch team'}).waitFor();
    await page.locator('dialog[open]').getByRole('combobox').fill('research');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#/agent/ferret');
    // Offline agents are searchable too.
    await page.keyboard.press('Control+k');
    await page.locator('dialog[open]').getByRole('combobox').fill('stopped-agent');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#/agent/stopped-agent');
    await page.keyboard.press('Control+k');
    await page.locator('dialog[open]').getByRole('combobox').fill('no such agent');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stopped-agent');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+Shift+k');
    await page.locator('dialog[open]').getByRole('combobox').fill('empty team');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => location.hash), '#/agent/stopped-agent');
    assert.equal(await page.locator('dialog[open]').getByRole('option').getAttribute('aria-disabled'), 'true');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
test('switchers support arrows, touch, team fallback, and small viewports', async () => {
  const { page, state, errors } = await setup(390, 844);
  state.recipients.find(a => a.user_id === 'stoat').pane_alive = false;
  try {
    await page.goto(base + '#/');
    await page.locator('.quick-switch-launchers').getByRole('button', {name:'teams'}).click();
    const dialog = page.getByRole('dialog', {name:'Switch team'});
    await dialog.waitFor();
    await dialog.getByRole('option').first().click();
    await page.waitForFunction(() => location.hash.startsWith('#/agent/'));
    assert.notEqual(await page.evaluate(() => location.hash), '#/agent/stoat');
    await page.keyboard.press('Control+k');
    const active = () => page.locator('dialog[open]').getByRole('combobox').getAttribute('aria-activedescendant');
    const first = await active();
    await page.keyboard.press('ArrowDown');
    assert.notEqual(await active(), first);
    await page.keyboard.press('ArrowUp');
    assert.equal(await active(), first);
    const rect = await page.locator('dialog[open]').boundingBox();
    assert.ok(rect.x >= 0 && rect.x+rect.width <= 390);
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
for (const platform of ['MacIntel', 'Linux x86_64']) {
  test(`switcher uses the platform modifier without stealing editing keys: ${platform}`, async () => {
    const { page, errors } = await setup(1500, 900, false);
    const mac = platform === 'MacIntel';
    await page.addInitScript(platform => Object.defineProperty(navigator, 'platform', {value:platform}), platform);
    try {
      await page.goto(base + '#/agent/stoat');
      const composer = page.locator('.thread textarea').first();
      await composer.fill('text to edit');
      // Record whether the page consumed these keys; Chromium on Linux cannot
      // reproduce AppKit's actual Emacs editing bindings.
      await page.evaluate(() => {
        window.keyChecks = [];
        document.addEventListener('keydown', e => window.keyChecks.push({code:e.code, prevented:e.defaultPrevented}));
      });
      const editingModifier = mac ? 'Control' : 'Meta';
      for (const key of ['a', 'e', 'k']) await composer.press(`${editingModifier}+${key}`);
      assert.equal(await page.locator('dialog[open]').count(), 0);
      const keys = await page.evaluate(() => window.keyChecks.filter(e => ['KeyA','KeyE','KeyK'].includes(e.code)));
      assert.equal(keys.length, 3);
      assert.ok(keys.every(e => !e.prevented));
      const shortcutModifier = mac ? 'Meta' : 'Control';
      await composer.press(`${shortcutModifier}+k`);
      await page.getByRole('dialog', {name:'Switch agent'}).waitFor();
      await page.keyboard.press('Escape');
      await composer.press(`${shortcutModifier}+Shift+k`);
      await page.getByRole('dialog', {name:'Switch team'}).waitFor();
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
for (const platform of ['MacIntel', 'Linux x86_64']) {
  test(`sidebar shortcut toggles and persists without stealing Mac editing keys: ${platform}`, async () => {
    const { page, errors } = await setup(1500, 900, false);
    const modifier = platform === 'MacIntel' ? 'Meta' : 'Control';
    await page.addInitScript(platform => Object.defineProperty(navigator, 'platform', {value:platform}), platform);
    try {
      await page.goto(base + '#/agent/stoat');
      const composer = page.locator('.thread textarea').first();
      await composer.fill('keep typing here');
      const toggle = page.locator('.roster-toggle');
      await composer.press(`${modifier}+b`);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await composer.evaluate(e => e === document.activeElement), true);
      assert.equal(await composer.inputValue(), 'keep typing here');
      if (platform === 'MacIntel') {
        await composer.press('Control+b');
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      }
      await composer.press(`${modifier}+b`);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      await page.getByRole('button', {name:'Hide agents'}).focus();
      await page.keyboard.press(`${modifier}+b`);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await page.waitForFunction(() => document.activeElement === document.querySelector('.roster-toggle'));
      assert.equal(await page.evaluate(() => location.hash), '#/agent/stoat');
      await page.reload();
      await page.waitForSelector('.roster-toggle');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await page.setViewportSize({width:390,height:844});
      // At phone width the shortcut opens the slide-over and leaves the desktop choice alone.
      // The page is in that layout when the closed list is not drawn at all, and
      // its effects have run two frames later.
      await page.locator('.agents-panel').waitFor({ state: 'detached' });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await page.keyboard.press(`${modifier}+b`);
      await page.waitForSelector('.roster-toggle[aria-expanded="true"]');
      assert.equal(await page.evaluate(() => localStorage.getItem('swarm-roster-open')), 'false');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
for (const platform of ['MacIntel', 'Linux x86_64']) {
  test(`focus modifier shortcut preserves drafts and leaves Vimium f alone: ${platform}`, async () => {
    const {page, errors} = await setup(1500,900,false);
    await page.addInitScript(platform => Object.defineProperty(navigator,'platform',{value:platform}),platform);
    try {
      await page.goto(base+'#/agent/stoat');
      const box = page.locator('.thread textarea').first();
      await box.fill('unsent draft');
      const chord = platform === 'MacIntel' ? 'Meta+Shift+L' : 'Control+Shift+L';
      await box.press(chord);
      assert.equal(await page.locator('.thread.focused').count(),1);
      await box.press(chord);
      assert.equal(await page.locator('.thread.focused').count(),0);
      assert.equal(await box.inputValue(),'unsent draft');
      await page.evaluate(() => {
        document.activeElement.blur();
        window.fConsumed = null;
        document.addEventListener('keydown', e => { if(e.key === 'f') window.fConsumed=e.defaultPrevented; });
      });
      await page.keyboard.press('f');
      assert.equal(await page.evaluate(() => window.fConsumed),false);
      assert.equal(await page.locator('.thread.focused').count(),0);
      assert.equal(await page.evaluate(() => location.hash),'#/agent/stoat');
      assert.deepEqual(errors,[]);
    } finally { await page.close(); }
  });
}
for (const width of [390,1440]) {
  test(`agent switcher previews and searches note before latest status: ${width}`, async () => {
    const {page,state,errors}=await setup(width,900,width<1000);
    const note='Rhizome integration plan '+('long preview '.repeat(24))+'needle-at-end';
    state.recipients[0].owner_note=note;
    state.recipients[0].summaries=[{source:'owner',text:'ignored owner history'}, {source:'agent',text:'overridden runtime update'}];
    state.recipients[1].summaries=[{source:'owner',text:'ignored owner history'}, {source:'title',text:'Investigating query latency'}, {source:'agent',text:'outdated runtime update'}];
    try {
      await page.goto(base+'#/');
      await page.locator('.quick-switch-launchers > button').last().click();
      const dialog=page.getByRole('dialog',{name:'Switch agent'});
      await dialog.waitFor();
      const stoat=dialog.locator('#switch-agent-stoat');
      const preview=stoat.locator('.quick-switch-summary');
      assert.equal(await preview.innerText(),'📌 note: '+note);
      assert.equal(await preview.getAttribute('title'),'📌 note: '+note);
      assert.match(await stoat.locator('small').first().innerText(),/agent-swarm · karans-linux · working/);
      const clipped=await preview.evaluate(el=>{
        const s=getComputedStyle(el);
        return{whiteSpace:s.whiteSpace,overflow:s.overflow,textOverflow:s.textOverflow,clipped:el.scrollWidth>el.clientWidth};
      });
      assert.deepEqual(clipped,{whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',clipped:true});
      const rect=await dialog.boundingBox();
      assert.ok(rect.x>=0 && rect.x+rect.width<=width+1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      const input=dialog.getByRole('combobox');
      await input.fill('rhizome needle-at-end');
      assert.equal(await dialog.getByRole('option').count(),1);
      assert.equal(await dialog.getByRole('option').locator('b').innerText(),'stoat');
      await input.fill('overridden runtime update');
      assert.equal(await dialog.getByRole('option').count(),0);
      await input.fill('query latency');
      assert.equal(await dialog.getByRole('option').count(),1);
      assert.equal(await dialog.getByRole('option').locator('.quick-switch-summary').innerText(),'Investigating query latency');
      await input.fill('ignored owner history');
      assert.equal(await dialog.getByRole('option').count(),0);
      await input.fill('outdated runtime update');
      assert.equal(await dialog.getByRole('option').count(),0);
      assert.deepEqual(errors,[]);
    } finally {await page.close();}
  });
}
test('agent switcher lists recently opened agents first and works without storage', async () => {
  const {page,state,errors}=await setup(1440,900,false);
  const names=async()=>page.locator('dialog[open] [role=option] b').allInnerTexts();
  // The visit is saved after the agent view renders, not when the hash changes.
  const seen=u=>u in JSON.parse(localStorage.getItem('agent-swarm:agent-opened')||'{}');
  const openSwitcher=async()=>{
    await page.locator('.quick-switch-launchers > button:not([disabled])').last().waitFor();
    await page.keyboard.press('Control+k');
    await page.getByRole('dialog',{name:'Switch agent'}).waitFor();
  };
  try {
    await page.goto(base+'#/');
    await openSwitcher();
    const before=await names();
    await page.keyboard.press('Escape');
    const [first,second,third]=[before.at(-1),before.at(-2),before[0]];
    for (const user of [first,second]) {
      await page.goto(base+'#/agent/'+encodeURIComponent(user));
      await page.waitForFunction(seen,user);
    }
    await openSwitcher();
    let order=await names();
    assert.deepEqual(order.slice(0,2),[second,first]);
    // Agents never opened keep the old order after the opened ones.
    assert.deepEqual(order.slice(2),before.filter(u=>u!==first&&u!==second));
    // Opening from the switcher counts too, and the order survives a reload.
    await page.locator('dialog[open]').getByRole('combobox').fill(third);
    await page.keyboard.press('Enter');
    await page.waitForFunction(seen,third);
    await page.reload();
    await openSwitcher();
    order=await names();
    assert.deepEqual(order.slice(0,3),[third,second,first]);
    await page.keyboard.press('Escape');
    // Broken or blocked storage falls back to the plain order.
    await page.evaluate(()=>localStorage.setItem('agent-swarm:agent-opened','not json'));
    await page.reload();
    await openSwitcher();
    assert.deepEqual(await names(),before);
    await page.keyboard.press('Escape');
    await page.addInitScript(()=>{
      Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked');}});
    });
    await page.reload();
    await openSwitcher();
    assert.deepEqual(await names(),before);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

test('Alt+T passes over a task popup that is closed but still in the page', async () => {
  const { page, errors } = await setup(1500, 900, false);
  try {
    await page.goto(base + '#/chats');
    await page.waitForSelector('nav.views a.on');
    await page.evaluate(() => {
      const closed = document.createElement('dialog');
      closed.className = 'task-dialog';
      closed.innerHTML = '<input class="task-title">';
      document.body.prepend(closed);
    });
    await page.keyboard.press('Alt+KeyT');
    await page.waitForFunction(() => document.activeElement?.matches('.task-composer .task-title'));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
// The address can change between the first drawing and the page's listener for it.
for (const [to, shown] of [['#/agent/ferret', '.composer textarea'], ['#/tasks?q=%2373&comment=1', 'dialog.task-details[open]']]) {
  test(`an address that changes while the page starts is the page that shows: ${to}`, async () => {
    const { page, errors } = await setup(1500, 900, false);
    try {
      await page.addInitScript(to => {
        new MutationObserver((_, me) => {
          if (!document.getElementById('app')?.childElementCount) return;
          me.disconnect();
          location.hash = to;
        }).observe(document, { childList: true, subtree: true });
      }, to);
      await page.goto(base + '#/chats');
      await page.locator(shown).first().waitFor({ timeout: 5000 });
      assert.equal(await page.evaluate(() => location.hash), to);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });
}
