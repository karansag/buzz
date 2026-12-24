// On an iPhone or iPad, Buzz opened from its Home Screen icon shows every
// outside link in a small browser inside the app, and nothing in the link can
// change that. The x-safari-https: scheme opens Safari itself. Apple does not
// document it, so the link keeps its normal address: a long press works as
// before, and if the page is still in front a moment after the tap, the
// normal address opens.
const FALLBACK_MS = 1500;

// Only iOS has navigator.standalone; an iPad calls itself a Mac, but has touch.
export const fromHomeScreen = nav => nav.standalone === true && nav.maxTouchPoints > 0;

export function openLinksInSafari() {
  if (!fromHomeScreen(navigator)) return;
  addEventListener("click", e => {
    const link = e.target.closest?.("a[href]");
    if (e.defaultPrevented || !link || link.protocol !== "https:" || link.origin === location.origin) return;
    e.preventDefault();
    const { href } = link;
    const settle = () => {
      clearTimeout(timer);
      removeEventListener("blur", settle);
      removeEventListener("pagehide", settle);
      document.removeEventListener("visibilitychange", settle);
    };
    // Safari came to the front, or iOS asks first.
    addEventListener("blur", settle);
    addEventListener("pagehide", settle);
    document.addEventListener("visibilitychange", settle);
    const timer = setTimeout(() => { settle(); location.assign(href); }, FALLBACK_MS);
    location.assign(`x-safari-${href}`);
  });
}
