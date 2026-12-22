// Run with `npm run test:browser` (see fixtures/browser.js).
// "#N" task references in a message link to existing tasks only. A plain
// click opens the task's details popup; Ctrl+click and a middle click
// follow the href to a new tab.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { fixture, mock, now } from './fixtures/mobile-state.js';

let browser, base;
launch(started => ({ browser, base } = started));

const OLD = { id: 500, title: 'An old closed task', description: 'Closed long ago.', status: 'done',
  assignee: 'ferret', created_at: now - 90000, updated_at: now - 80000, depends_on: [], attachments: [] };

for (const width of [390, 1280]) {
  test(`task references open the task popup at ${width}px`, async () => {
    const { page, errors } = await openPage(browser, { viewport: { width, height: 900 } });
    const state = fixture();
    state.messages.push({ id: 3, sender: 'stoat', recipient: 'owner', ts: now, status: 'delivered', attachments: [],
      content: 'Done with task #73, see `#500`. Not PR #74, marin#73 or #999.' });
    await mock(page, state);
    await page.route('**/tasks/ids', r => r.fulfill({ json: { ids: [72, 73, 74, 500] } }));
    const fetched = [];
    await page.route(/\/tasks\/\d+$/, r => {
      const id = Number(new URL(r.request().url()).pathname.split('/')[2]);
      fetched.push(id);
      return id === OLD.id ? r.fulfill({ json: { task: OLD } }) : r.fulfill({ status: 404, json: { detail: { error: 'unknown task' } } });
    });
    try {
      await page.goto(base + '#/agent/stoat');
      const body = page.locator('.md', { hasText: 'Done with task' }).last();
      await body.locator('a.task-ref[data-task-id="500"]').waitFor();
      assert.deepEqual(await body.locator('a.task-ref').evaluateAll(as => as.map(a => [a.textContent, a.getAttribute('href'), a.target])),
        [['#73', '#/tasks?q=%2373', ''], ['#500', '#/tasks?q=%23500', '']]);
      assert.equal(await body.locator('a').count(), 2, 'PR #74, marin#73 and the unknown #999 stay text');

      // A current task opens from the polled state, with no fetch.
      await body.getByRole('link', { name: '#73' }).click();
      const live = page.getByRole('dialog', { name: 'Make the dashboard mobile friendly' });
      await live.waitFor();
      assert.match(page.url(), /#\/agent\/stoat$/, 'the click stays on the page');
      await live.getByRole('button', { name: 'close' }).click();
      await live.waitFor({ state: 'detached' });

      // An older task is fetched; the code-span link opens it too.
      await body.getByRole('link', { name: '#500' }).click();
      const old = page.getByRole('dialog', { name: 'An old closed task' });
      await old.waitFor();
      assert.deepEqual(fetched, [500]);
      await page.keyboard.press('Escape');
      await old.waitFor({ state: 'detached' });

      // Ctrl+click and a middle click open the task route in a new tab.
      if (width > 600) {
        for (const how of [{ modifiers: ['Control'] }, { button: 'middle' }]) {
          const [tab] = await Promise.all([page.context().waitForEvent('page'),
            body.getByRole('link', { name: '#73' }).click(how)]);
          await tab.waitForLoadState('domcontentloaded');
          assert.match(tab.url(), /#\/tasks\?q=%2373$/);
          await tab.close();
          assert.equal(await page.getByRole('dialog').count(), 0, `${JSON.stringify(how)} opens no popup`);
        }
      }
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
}
