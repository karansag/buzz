// The strip of pinned messages above a chat: readable pins, and a sideways
// scroll that shows there is more.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './fixtures/browser.js';
import { fixture, mock } from './fixtures/mobile-state.js';

let browser, base;
launch(s => ({ browser, base } = s));

const TEXTS = ['The plan for the week: first the tests, then the page', 'Results of the second run, with the table', 'Which of the two do you want?', 'Done'];
const SIZES = { phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, desktop: { viewport: { width: 1280, height: 800 } } };

for (const [size, options] of Object.entries(SIZES)) {
  for (const count of [1, 2, 7, 15]) {
    test(`${count} pins on a ${size}`, async t => {
      const page = await browser.newPage(options);
      t.after(() => page.close());
      const state = fixture();
      const text = i => TEXTS[i % TEXTS.length];
      // The last one is the owner's own message; the others are the agent's.
      state.pins = Array.from({ length: count }, (_, i) => ({
        id: 900 + i, sender: count > 1 && i === count - 1 ? 'owner' : 'stoat', recipient: count > 1 && i === count - 1 ? 'stoat' : 'owner',
        content: text(i), ts: state.now - 60, pinned_at: state.now, status: 'delivered', attachments: [] }));
      await mock(page, state);
      await page.goto(`${base}#/agent/stoat`);
      await page.locator('.pin-chip').first().waitFor();
      const seen = () => page.locator('.pin-row').evaluate(row => ({
        classes: row.className, over: row.scrollWidth - row.clientWidth, left: row.getBoundingClientRect().left, right: row.getBoundingClientRect().right,
        chips: [...row.querySelectorAll('.pin-chip')].map(chip => {
          const box = chip.getBoundingClientRect(), words = chip.querySelector('.pin-text').getBoundingClientRect();
          return { left: box.left, right: box.right, height: box.height, words: words.width, inside: words.left >= box.left && words.right <= box.right,
            off: Math.abs((box.top + box.bottom) / 2 - (words.top + words.bottom) / 2), name: chip.querySelector('b')?.textContent };
        }) }));
      let now = await seen();
      assert.equal(now.chips.length, count);
      now.chips.forEach((chip, i) => {
        assert.ok(chip.inside && chip.off <= 1.5, `pin ${i}: ${JSON.stringify(chip)}`);
        assert.ok(chip.words >= (text(i) === 'Done' ? 20 : 150), `pin ${i} is readable: ${chip.words}`);
        if (i) assert.ok(chip.left >= now.chips[i - 1].right, `pin ${i} lies over the one before`);
        if (size === 'phone') assert.ok(chip.height >= 44);
        assert.equal(chip.name, count > 1 && i === count - 1 ? 'owner' : undefined);
      });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(now.classes.includes('more-right'), now.over > 1);
      assert.ok(!now.classes.includes('more-left'));
      if (count >= 7) assert.ok(now.over > 1);
      if (size === 'phone' && count > 1) assert.ok(now.chips[1].left < now.right - 28, 'the next pin shows');
      if (now.over <= 1) return;
      await page.locator('.pin-row').evaluate(row => { row.scrollLeft = row.scrollWidth; });
      await page.locator('.pin-row.more-left:not(.more-right)').waitFor();
      now = await seen();
      assert.ok(now.chips.at(-1).right <= now.right + 1);
      await page.locator('.pin-chip').last().click();
      await page.locator('dialog.pin-dialog[open]').waitFor();
    });
  }
}
