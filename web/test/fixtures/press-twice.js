// Press a form's button twice, 90 ms apart, as one gesture. Each takes the
// page, the button and the field whose Enter does the same.
const gap = () => new Promise(resolve => setTimeout(resolve, 90));

async function middle(button) {
  await button.scrollIntoViewIfNeeded(); // raw clicks and taps do not scroll
  const box = await button.boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
}

async function enterTwice(page, target) {
  await target.focus();
  await page.keyboard.press("Enter"); await gap(); await target.focus(); await page.keyboard.press("Enter");
}

export const TWICE = {
  "double-click": async (page, button) => {
    const at = await middle(button);
    await page.mouse.click(...at); await gap(); await page.mouse.click(...at, { clickCount: 2 });
  },
  "double tap": async (page, button) => { // needs a page with touch
    const at = await middle(button);
    await page.touchscreen.tap(...at); await gap(); await page.touchscreen.tap(...at);
  },
  "Enter twice in the field": (page, button, field) => enterTwice(page, field),
  "Enter twice on the button": (page, button) => enterTwice(page, button),
};
