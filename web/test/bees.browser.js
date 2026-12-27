import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, openPage } from './fixtures/browser.js';
import { mock } from './fixtures/mobile-state.js';
import { overview } from './fixtures/overview-state.js';
import { THEMES } from '../src/theme.js';

let browser, base;
launch(started => ({ browser, base } = started));
const choices = [1, 2, 4, 8, 11, 12, 15, 16, 17, 18, 20];
const key = 'agent-swarm:bee';

for (const width of [390, 1440]) test(`the bee choice follows every agent, including filters, at ${width}px`, async () => {
  const { page, errors } = await openPage(browser, {
    viewport: { width, height: 844 }, isMobile: width < 500, hasTouch: width < 500, reducedMotion: 'reduce',
  });
  try {
    const state = overview();
    state.recipients.forEach((r, i) => { r.flavor = ['claude', 'codex', 'pi', 'agy', 'hermes'][i % 5]; });
    state.recipients.at(-1).flavor = 'unknown';
    await mock(page, state);
    await page.goto(base);
    await page.locator('.overview .agent-bee[data-bee="1"]').first().waitFor();
    await page.locator('.settings-button').click();
    const options = page.locator('input[name=bee]');
    assert.deepEqual(await options.evaluateAll(all => all.map(e => +e.value)), choices);
    const labels = await page.locator('.settings-bees .bee-key div:last-child span').allInnerTexts();
    assert.deepEqual(labels.map(s => s.trim()).sort(), state.nodes.map(n => n.name).sort());
    for (const n of choices) {
      await page.locator(`input[name=bee][value="${n}"]`).check();
      await page.locator(`.overview [data-bee="${n}"]`).first().waitFor({ state: 'attached' });
      assert.equal(await page.evaluate(k => localStorage.getItem(k) ?? '1', key), String(n));
      const ids = await page.locator('.agent-bee[id], .agent-bee [id]').evaluateAll(all => all.map(e => e.id));
      assert.equal(new Set(ids).size, ids.length);
      if (n === 1 || n === 8) {
        assert.ok(await page.locator(`.overview [data-bee="${n}"]`).evaluateAll(all => all.every(svg => {
          const body = svg.querySelector('clipPath');
          return body && svg.querySelector('[clip-path]').getAttribute('clip-path') === `url(#${body.id})`
            && body.querySelector('ellipse').cx.baseVal.value === 25;
        })));
      }
      assert.equal(await page.locator(`main .agent-bee:not([data-bee="${n}"]):not(.bee-sample *)`).count(), 0);
      assert.ok(await page.locator('dialog.settings').evaluate(el => el.scrollWidth <= el.clientWidth));
      if (width > 500) {
        const named = page.locator('.comb-cell:is(.works, .asks, .trouble)');
        assert.ok(await named.evaluateAll(cells => cells.every(cell => {
          const label = cell.querySelector('.comb-name');
          const bee = cell.querySelector('.agent-bee').getBoundingClientRect();
          return label?.textContent === cell.getAttribute('aria-label').split(',')[0]
            && label.getBoundingClientRect().top >= bee.bottom - bee.height * .22;
        })));
        for (const name of ['alpha-1', 'owl']) {
          assert.ok(await page.locator(`.comb-cell[aria-label^="${name},"] .comb-name`).evaluate(e => e.scrollWidth <= e.clientWidth));
        }
        for (const name of ['charlie-1', 'charlie-2']) {
          const label = page.locator(`.comb-cell[aria-label^="${name},"] .comb-name`);
          assert.ok(await label.evaluate(e => e.firstChild.scrollWidth > e.firstChild.clientWidth
            && e.scrollWidth <= e.clientWidth && e.lastChild.textContent === e.textContent.slice(-2)));
        }
        const codex = page.locator('#agent-sidebar .harness-swatch[aria-label="Only Codex agents"]');
        assert.equal(await codex.evaluate(e => e.style.getPropertyValue('--harness')), n === 8 ? '#f4f4f0' : '#56b4e9');
        const bee = page.locator('.comb-cell.works .agent-bee').first();
        assert.equal(await bee.locator('.bee-working-halo').count(), n === 8 ? 0 : 1);
        if (n === 8) assert.equal(await bee.locator('ellipse[fill="#9be879"]').count(), 2);
        assert.ok(await page.locator('.comb-cell:has(.comb-queen, .comb-mark)').evaluateAll(cells => cells.length && cells.every(cell => {
          const bee = cell.querySelector('.agent-bee').getBoundingClientRect();
          // Marks can touch a wing tip. Keep the body free and the
          // drawing as large as before the choice of bees.
          const w = cell.getBoundingClientRect().width;
          const name = cell.querySelector('.comb-name');
          const ratio = !name ? .51 : name.textContent.length * 6 <= w * .8 ? .58 : .76;
          return bee.width >= w * ratio - .1 && bee.height >= w * ratio * .75 - .1
            && [...cell.querySelectorAll('.comb-queen,.comb-mark')].every(el => el.getBoundingClientRect().bottom <= bee.top + bee.height * .32);
        })));
      }
      for (const { key } of THEMES) {
        assert.equal(await page.evaluate(theme => {
          document.documentElement.dataset.theme = theme;
          const bees = [...document.querySelectorAll('.settings-bees .on .agent-bee')];
          return bees.length === 3 && bees.every(e => e.getBBox().width > 20 && e.getBBox().height > 15)
            && document.documentElement.scrollWidth <= innerWidth;
        }, key), true, `${n} on ${key}`);
      }
    }
    await page.keyboard.press('Escape');
    await page.reload();
    await page.locator('.overview .agent-bee[data-bee="20"]').first().waitFor();
    await page.evaluate(k => {
      localStorage.setItem(k, '19');
      dispatchEvent(new StorageEvent('storage', { key: k }));
    }, key);
    await page.locator('.overview .agent-bee[data-bee="1"]').first().waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("the choice survives blocked storage for this tab and never inserts untrusted text into SVG", async () => {
  const { page, errors } = await openPage(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const state = overview();
    const text = '<image href="bad" onerror="alert(1)" />';
    Object.assign(state.recipients[0], { flavor: text, node: text });
    state.recipients[0].activity.error = text;
    await mock(page, state);
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
    });
    await page.goto(base);
    await page.locator('.team-mate .agent-bee[data-bee="1"]').first().waitFor();
    await page.locator('.settings-button').click();
    await page.locator('input[name=bee][value="17"]').check();
    await page.keyboard.press("Escape");
    const bee = page.locator('.team-mate .agent-bee[data-bee="17"]').first();
    await bee.waitFor();
    assert.ok((await bee.getAttribute("aria-label")).includes(text));
    assert.equal(await page.locator(".agent-bee image").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
