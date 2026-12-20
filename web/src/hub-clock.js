// How far the hub's clock runs ahead of this page's, measured from
// /api/state. The hub stamps "now" somewhere between the request leaving
// and the reply arriving, so (now - the moment it was sent) is the most it
// can be ahead: every reply gives such an upper bound, and the smallest
// recent one is the tightest. Only recent replies count, so a clock that
// was reset is followed; but the newest reply always counts, so a long run
// of 304s (which carry no time) keeps the last known offset. Using a bound
// never puts the hub's time too early.
const RECENT_MS = 10 * 60 * 1000;
const MAX_SAMPLES = 30;
let samples = []; // [{at: ms, ahead: s}]

export function noteHubClock(hubNow, sentAtMs) {
  if (typeof hubNow !== "number" || !Number.isFinite(hubNow)) return;
  const now = Date.now();
  samples = [...samples.filter(s => now - s.at < RECENT_MS), { at: now, ahead: hubNow - sentAtMs / 1000 }].slice(-MAX_SAMPLES);
}

// At most how many seconds the hub is ahead (0 until a reply is seen).
export function hubAheadAtMost() {
  if (!samples.length) return 0;
  const now = Date.now();
  const newest = samples[samples.length - 1];
  const recent = samples.filter(s => s === newest || now - s.at < RECENT_MS);
  return Math.min(...recent.map(s => s.ahead));
}
