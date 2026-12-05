import { html } from "htm/preact";
import { useRef, useState } from "preact/hooks";
import { tabHash } from "./views.js";
import { api } from "./api.js";
import { usePoll } from "./use-poll.js";

const REFRESH_MS = 120_000;
const resetFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function ProviderUsage({ provider }) {
  const { label, percent, resets_at, severity, error } = provider;
  const measured = Number.isInteger(percent) && percent >= 0 && percent <= 100;
  const reset = resets_at ? new Date(resets_at) : null;
  const resets = reset && Number.isFinite(reset.getTime()) ? ` · resets ${resetFormat.format(reset)}` : "";
  const detail = measured ? `${label} ${percent}% used${resets}`
    : `${label}: unavailable${error ? ` · ${error}` : ""}`;
  const tone = severity === "critical" || severity === "warning" ? severity : "normal";
  return html`<span class=${`usage-provider ${measured ? tone : "unavailable"}`}
    role="img" aria-label=${detail} title=${detail}>
    <span class="usage-provider-label">${label}</span>
    <span class="usage-percent">${measured ? `${percent}%` : "—"}</span>
    <span class="usage-track" aria-hidden="true">
      ${measured && html`<span class="usage-fill" style=${{ width: `${percent}%` }}></span>`}
    </span>
  </span>`;
}

export function UsageSummary({ tabs }) {
  const [summary, setSummary] = useState(null);

  const loading = useRef(false);
  usePoll(async signal => {
    if (loading.current) return;
    loading.current = true;
    const { ok, body: next } = await api("/api/usage-summary", { signal, cache: "no-store" });
    loading.current = false;
    if (signal.aborted) return;
    if (ok && Array.isArray(next?.providers)) setSummary(next);
    else setSummary(current => current && { ...current, stale: true });
  }, REFRESH_MS, [], { visible: true });

  const providers = summary?.providers.filter(p => typeof p?.label === "string" && p.label);
  if (!providers?.length) return null;

  const detailsTab = tabs.includes("usage");
  const content = html`
    <span class="usage-summary-caption">weekly${summary.stale && html`<span class="usage-stale">stale</span>`}</span>
    <span class="usage-providers">
      ${providers.map((p, i) => html`<${ProviderUsage} key=${p.id ?? i} provider=${p} />`)}
    </span>`;
  return detailsTab
    ? html`<a class="usage-summary" href=${tabHash("usage")} title="Open the usage tab">${content}</a>`
    : html`<div class="usage-summary" role="group" aria-label="Weekly usage">${content}</div>`;
}
