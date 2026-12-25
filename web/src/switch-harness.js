import { html } from "htm/preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api, errorText } from "./api.js";
import { Dialog } from "./dialogs.js";

const TARGETS = ["claude", "codex", "pi", "agy"];

async function switchRequest(user, { to, model, convert }, fingerprint, signal) {
  const dryRun = fingerprint === null;
  const res = await api(`/agents/${encodeURIComponent(user)}/switch`, {
    json: { to, ...(model && { model }), ...(convert && { convert }), dry_run: dryRun, ...(!dryRun && { fingerprint }) }, signal,
  });
  if (!res.status) throw new Error(dryRun ? "Could not get a switch plan." : "Switch not confirmed. Check the agent before retrying.");
  if (res.status < 200 || res.status >= 300) {
    const error = new Error(errorText(res.body) || res.body?.error || `The hub returned HTTP ${res.status}.`);
    // The agent is not as in the plan any more; this is the plan for it now.
    if (res.body?.detail?.changed) error.newPlan = res.body.detail.plan;
    throw error;
  }
  return res.body;
}

function SwitchHarnessDialog({ r, reason, onClose, onApplied }) {
  const dialog = useRef(null);
  const applying = useRef(false);
  const [switchModels, setSwitchModels] = useState({});
  const [optionsError, setOptionsError] = useState(false);
  const [choice, setChoice] = useState({ to: "", model: "" });
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [changed, setChanged] = useState("");
  const user = r.user_id;
  const targets = TARGETS.filter(target => target !== r.flavor);
  const models = switchModels[choice.to] ?? [];
  const available = !reason && targets.includes(choice.to);
  const currentPreview = available && preview?.choice === choice && preview.flavor === r.flavor ? preview : null;
  const plan = currentPreview?.plan;

  useEffect(() => {
    const controller = new AbortController();
    api("/api/spawn-options", { signal: controller.signal }).then(({ ok, body }) => {
      if (controller.signal.aborted) return;
      if (ok && body?.switch_models) setSwitchModels(body.switch_models);
      else setOptionsError(true);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!available) return;
    const controller = new AbortController();
    const save = result => {
      if (!controller.signal.aborted) setPreview({ choice, flavor: r.flavor, ...result });
    };
    switchRequest(user, choice, null, controller.signal).then(result => {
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
    setChanged("");
    setChoice(next);
  };

  const apply = async () => {
    if (!plan || error || applying.current) return;
    applying.current = true;
    setBusy(true);
    setError("");
    setChanged("");
    try {
      const result = await switchRequest(user, choice, plan.fingerprint);
      if (result?.applied !== true || result.plan?.to !== choice.to) {
        throw new Error("Switch not confirmed. Check the agent before retrying.");
      }
      dialog.current?.close();
      const waits = result.plan.review_note && `waits for you: ${result.plan.review_note}`;
      onApplied(choice.to, [result.warning, waits].filter(Boolean).join(" · "));
    } catch (error) {
      if (error.newPlan?.from_flavor === r.flavor) {
        // Shown instead of the old plan: the owner reads it and switches again.
        setPreview({ choice, flavor: r.flavor, plan: error.newPlan });
        setChanged(error.message);
      } else setError(error.message);
    } finally {
      applying.current = false;
      setBusy(false);
    }
  };

  return html`<${Dialog} dialogRef=${dialog} className="switch-harness-dialog" label=${`Switch harness for ${user}`}
      onClose=${onClose} locked=${busy} ownEnter>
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
    ${changed && html`<p class="switch-harness-warning" role="alert">${changed}.</p>`}
    ${(plan?.returns || choice.convert) && html`<label class="switch-harness-convert">
      <input type="checkbox" disabled=${busy} checked=${!!choice.convert}
        onChange=${event => changeChoice({ ...choice, convert: event.currentTarget.checked })} />
      Convert the conversation instead
    </label>`}
    ${plan?.returns && html`<p class="switch-harness-plan" aria-live="polite">
      ${user}: ${plan.return_note}.${plan.cwd && html` Folder: <code>${plan.cwd}</code>.`}
      ${plan.dropped > 0 && html`${" "}<span class="switch-harness-warning">${plan.dropped} of the turns since then dropped</span> to fit ${plan.max_chars} chars.`}
    </p>`}
    ${plan && !plan.returns && html`<p class="switch-harness-plan" aria-live="polite">
      Moves ${plan.turns} turns (${plan.chars} chars) from ${plan.from_flavor} to ${plan.to}
      ${plan.cwd && html` in <code>${plan.cwd}</code>`}.${" "}
      <span class=${plan.dropped > 0 ? "switch-harness-warning" : null}>${plan.dropped} older turns dropped</span>
      ${" "}to fit ${plan.max_chars} chars.
    </p>`}
    ${plan?.return_note && !plan.returns && html`<p>Note: ${plan.return_note}.</p>`}
    ${plan?.given_note && html`<p>Note: ${plan.given_note}.</p>`}
    ${plan?.copy_note && html`<p>Note: ${plan.copy_note}.</p>`}
    ${plan?.access_note && html`<p class="switch-harness-warning">${plan.access_note}.</p>`}
    ${plan?.model_note && html`<p class="switch-harness-warning">${plan.model_note}.</p>`}
    ${plan?.effort_note && html`<p>Note: ${plan.effort_note}.</p>`}
    ${plan?.startup_note && html`<p>Note: ${plan.startup_note}.</p>`}
    ${plan?.image_note && html`<p>Note: ${plan.image_note}.</p>`}
    ${plan?.budget_note && html`<p class="switch-harness-warning">${plan.budget_note}.</p>`}
    ${plan?.review_note && html`<p class="switch-harness-warning">
      ${user} will wait for you after the switch: ${plan.review_note}.
    </p>`}
    ${plan?.unchecked && html`<p class="switch-harness-warning">${plan.unchecked}.</p>`}
    ${plan && r.activity?.status === "working" && html`<p class="switch-harness-warning">
      This agent is working. Switching will interrupt its active turn.
    </p>`}
    ${available && !currentPreview && html`<p role="status">Checking switch plan…</p>`}
    ${busy && html`<p role="status">Switching to ${choice.to}…</p>`}
    <div class="page-dialog-actions">
      <button type="button" class="mini" disabled=${busy} onClick=${() => dialog.current.close()}>cancel</button>
      <button type="button" class="act" disabled=${busy || !plan || !!error} onClick=${apply}>switch</button>
    </div>
  </${Dialog}>`;
}

export function SwitchHarnessButton({ r, refresh, report }) {
  // Which dialog is open, or 0. A dialog's close event comes a moment after it
  // closed, so a click in between opens the next one, and the event of the
  // earlier dialog leaves that one open.
  const [open, setOpen] = useState(0);
  const opened = useRef(0);
  // Why the button is off, said beside it: a disabled button's tooltip never
  // shows on touch screens and is easy to miss with a mouse.
  const reason = r.no_switch ? `${r.no_switch}.` : !r.pane_alive ? "The agent is not running." : "";
  const why = `switch-why-${r.user_id}`;

  return html`
    <button type="button" class="mini" disabled=${!!reason} title=${reason || null}
      aria-describedby=${reason ? why : null} onClick=${event => {
      event.currentTarget.focus();
      report("");
      setOpen(opened.current += 1);
    }}>switch harness</button>
    ${reason && html`<span class="agent-action-why" id=${why}>${reason}</span>`}
    ${open > 0 && html`<${SwitchHarnessDialog} key=${open} r=${r} reason=${reason}
        onClose=${() => setOpen(now => now === open ? 0 : now)}
        onApplied=${(to, warning) => {
          report(warning ? `now ${to} · ${warning}` : `now ${to}`, !warning);
          refresh();
        }} />`}
  `;
}
