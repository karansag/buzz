import { html } from "htm/preact";
import { useEffect, useState } from "preact/hooks";
import { tabHash } from "./views.js";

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

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let loading = false;
    const refresh = async () => {
      if (document.hidden || loading || signal.aborted) return;
      loading = true;
      try {
        const response = await fetch("/api/usage-summary", { signal, cache: "no-store" });
        if (!response.ok) throw Error("Usage summary unavailable");
        const next = await response.json();
        if (!Array.isArray(next?.providers)) throw Error("Invalid usage summary");
        if (!signal.aborted) setSummary(next);
      } catch {
        if (!signal.aborted) setSummary(current => current && { ...current, stale: true });
      } finally {
        loading = false;
      }
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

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
