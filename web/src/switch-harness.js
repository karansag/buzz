import { html } from "htm/preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { errorText, jsonInit } from "./shared.js";

const TARGETS = ["claude", "codex", "pi", "agy"];

async function switchRequest(user, { to, model }, dryRun, signal) {
  const response = await fetch(`/agents/${encodeURIComponent(user)}/switch`, {
    ...jsonInit("POST", { to, ...(model && { model }), dry_run: dryRun }),
    signal,
  }).catch(() => {
    throw new Error(dryRun ? "Could not get a switch plan." : "Switch not confirmed. Check the agent before retrying.");
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(errorText(body) || body?.error || `The hub returned HTTP ${response.status}.`);
  }
  return body;
}

function SwitchHarnessDialog({ r, reason, onClose, onApplied }) {
  const dialog = useRef(null);
  const applying = useRef(false);
  const [harnesses, setHarnesses] = useState([]);
  const [optionsError, setOptionsError] = useState(false);
  const [choice, setChoice] = useState({ to: "", model: "" });
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const user = r.user_id;
  const targets = TARGETS.filter(target => target !== r.flavor);
  const models = harnesses.find(h => h.flavor === choice.to)?.models ?? [];
  const available = !reason && targets.includes(choice.to);
  const currentPreview = available && preview?.choice === choice && preview.flavor === r.flavor ? preview : null;
  const plan = currentPreview?.plan;

  useEffect(() => {
    dialog.current.showModal();
    const controller = new AbortController();
    fetch("/api/spawn-options", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Could not load model options.");
        const { harnesses } = await response.json();
        if (!Array.isArray(harnesses)) throw new Error("Model options are missing.");
        if (!controller.signal.aborted) setHarnesses(harnesses);
      })
      .catch(() => { if (!controller.signal.aborted) setOptionsError(true); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!available) return;
    const controller = new AbortController();
    const save = result => {
      if (!controller.signal.aborted) setPreview({ choice, flavor: r.flavor, ...result });
    };
    switchRequest(user, choice, true, controller.signal).then(result => {
      const plan = result?.plan;
      if (result?.applied !== false || plan?.from_flavor !== r.flavor || plan?.to !== choice.to) {
        save({ error: "The hub did not return a matching switch plan." });
      } else {
        save({ plan });
      }
    }).catch(error => save({ error: error.message }));
    return () => controller.abort();
  }, [user, r.flavor, choice, available]);

  const changeChoice = next => {
    setError("");
    setChoice(next);
  };

  const apply = async () => {
    if (!plan || error || applying.current) return;
    applying.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await switchRequest(user, choice, false);
      if (result?.applied !== true || result.plan?.to !== choice.to) {
        throw new Error("Switch not confirmed. Check the agent before retrying.");
      }
      dialog.current?.close();
      onApplied(choice.to, result.warning);
    } catch (error) {
      setError(error.message);
    } finally {
      applying.current = false;
      setBusy(false);
    }
  };

  return html`<dialog ref=${dialog} class="page-dialog switch-harness-dialog" aria-label=${`Switch harness for ${user}`}
      onClose=${onClose} onCancel=${event => { if (applying.current) event.preventDefault(); }}
      onKeyDown=${event => { if (event.key === "Escape" || event.key === "Enter") event.stopPropagation(); }}>
    <h2>Switch harness for ${user}</h2>
    <label>Target harness
      <select autofocus disabled=${busy} value=${targets.includes(choice.to) ? choice.to : ""}
          onChange=${event => changeChoice({ to: event.currentTarget.value, model: "" })}>
        <option value="">Choose a harness</option>
        ${targets.map(target => html`<option key=${target} value=${target}>${target}</option>`)}
      </select>
    </label>
    ${available && html`<label>Model
      <select disabled=${busy} value=${choice.model}
          onChange=${event => changeChoice({ ...choice, model: event.currentTarget.value })}>
        <option value="">Harness default</option>
        ${models.map(model => html`<option key=${model} value=${model}>${model}</option>`)}
      </select>
    </label>`}
    ${optionsError && html`<p>Model options are unavailable. You can use the harness default.</p>`}
    ${(error || reason || currentPreview?.error) && html`<p class="switch-harness-error" role="alert">
      ${error || reason || currentPreview?.error}
    </p>`}
    ${plan && html`<p class="switch-harness-plan" aria-live="polite">
      Moves ${plan.turns} turns (${plan.chars} chars) from ${plan.from_flavor} to ${plan.to}
      ${plan.cwd && html` in <code>${plan.cwd}</code>`}.${" "}
      <span class=${plan.dropped > 0 ? "switch-harness-warning" : null}>${plan.dropped} older turns dropped.</span>
    </p>`}
    ${plan && r.activity?.status === "working" && html`<p class="switch-harness-warning">
      This agent is working. Switching will interrupt its active turn.
    </p>`}
    ${available && !currentPreview && html`<p role="status">Checking switch plan…</p>`}
    ${busy && html`<p role="status">Switching to ${choice.to}…</p>`}
    <div class="page-dialog-actions">
      <button type="button" class="mini" disabled=${busy} onClick=${() => dialog.current.close()}>cancel</button>
      <button type="button" class="act" disabled=${busy || !plan || !!error} onClick=${apply}>switch</button>
    </div>
  </dialog>`;
}

export function SwitchHarnessButton({ r, hub, refresh }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState("");
  const reason = !hub ? "The hub machine is unknown."
    : r.node !== hub ? `The agent runs on ${r.node}. Switch harnesses on that machine.`
    : !r.pane_alive ? "The agent is not running." : "";

  return html`
    <button type="button" class="mini" disabled=${!!reason} title=${reason || null} onClick=${event => {
      event.currentTarget.focus();
      setResult("");
      setOpen(true);
    }}>switch harness</button>
    ${result && html`<span class="agent-action-result" role="status">${result}</span>`}
    ${open && html`<${SwitchHarnessDialog} r=${r} reason=${reason} onClose=${() => setOpen(false)}
        onApplied=${(to, warning) => {
          setResult(warning ? `now ${to} · ${warning}` : `now ${to}`);
          refresh();
        }} />`}
  `;
}
