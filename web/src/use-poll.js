import { useEffect, useRef } from "preact/hooks";

// Run `tick` now, then every `ms` while the component is mounted. A change
// in `deps` starts over: the old run's signal aborts and `tick` runs at once.
// `ms` null pauses polling. With `visible`, ticks are skipped while the tab
// is hidden, and one runs as soon as the tab is shown again.
// `tick` gets an AbortSignal that aborts when this run ends; pass it to api()
// and check it before setting state.
export function usePoll(tick, ms, deps = [], { visible = false } = {}) {
  const latest = useRef(tick);
  latest.current = tick;
  useEffect(() => {
    if (ms === null) return;
    const controller = new AbortController();
    const run = () => {
      if (visible && document.hidden) return;
      latest.current(controller.signal);
    };
    run();
    const timer = setInterval(run, ms);
    if (visible) document.addEventListener("visibilitychange", run);
    return () => {
      controller.abort();
      clearInterval(timer);
      if (visible) document.removeEventListener("visibilitychange", run);
    };
  }, [ms, visible, ...deps]);
}
