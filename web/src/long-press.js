// Right-click, or a long press on a touch screen, runs `onPress` in place of
// the browser's menu (Shift + right-click keeps the browser's menu). A long
// press lasts HOLD_MS; lifting the finger earlier, or moving it more than
// SLOP_PX, cancels it. A press that fired swallows the tap that ends it, so
// the link under the finger does not also open.
const HOLD_MS = 500;
const SLOP_PX = 8;

// One finger at a time across the page.
let press = null;
const cancel = () => {
  if (press) clearTimeout(press.timer);
  press = null;
};

export function longPressProps(onPress) {
  return {
    onContextMenu: e => {
      if (e.shiftKey) return;
      e.preventDefault();
      // A phone's own long-press menu event, after the timer already fired.
      if (press?.fired) return;
      cancel();
      onPress();
    },
    onTouchStart: e => {
      cancel();
      if (e.touches.length !== 1) return;
      const { clientX, clientY } = e.touches[0];
      const p = { x: clientX, y: clientY, fired: false };
      p.timer = setTimeout(() => { p.fired = true; onPress(); }, HOLD_MS);
      press = p;
    },
    onTouchMove: e => {
      if (!press || press.fired) return;
      const t = e.touches[0];
      if (!t || Math.hypot(t.clientX - press.x, t.clientY - press.y) > SLOP_PX) cancel();
    },
    onTouchEnd: e => {
      const fired = press?.fired;
      cancel();
      // Stops the click the browser would make from this touch.
      if (fired && e.cancelable) e.preventDefault();
    },
    onTouchCancel: cancel,
  };
}
