// No imports, so `node --test web/test` can exercise it without a browser.

// The agent filter's rows: the agents that are alive now, busiest first. The
// selected agent keeps its row even when dead, so the filter (set from a
// tile's "only" button or a URL) can still be seen in the list.
export function agentCounts(agentCount, recipients, selected) {
  const live = new Set(recipients.filter(r => r.pane_alive).map(r => r.user_id));
  const counts = new Map([...agentCount].filter(([a]) => live.has(a) || a === selected));
  if (selected && !counts.has(selected)) counts.set(selected, 0);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
