// Requests to the hub. Every request goes through api(), which never throws
// and always answers in one shape:
//   ok       the hub accepted it: HTTP 2xx, and the body does not say ok: false
//   status   the HTTP status, or 0 when the hub did not answer (network
//            error or an aborted request)
//   body     the parsed JSON answer, or null
//   error    why it failed, ready to show: the hub's error text, else the
//            HTTP status. "" when ok, and "" when the hub did not answer:
//            then the action may or may not have happened, and each caller
//            says so in its own words.
//   headers  the response headers, or null when the hub did not answer
// `json` sends that value as a JSON body (POST unless `method` says
// otherwise). Every other option goes to fetch unchanged.
export async function api(url, { json, ...init } = {}) {
  if (json !== undefined) {
    init = { method: "POST", ...init, headers: { "content-type": "application/json", ...init.headers }, body: JSON.stringify(json) };
  }
  let response;
  try {
    response = await fetch(url, init);
  } catch {
    return { ok: false, status: 0, body: null, error: "", headers: null };
  }
  const body = response.status === 304 ? null : await response.json().catch(() => null);
  const ok = response.ok && body?.ok !== false;
  return { ok, status: response.status, body, headers: response.headers, error: ok ? "" : errorText(body) || `HTTP ${response.status}` };
}

// "error — detail" from a hub error answer, or "" when it has neither.
export const errorText = (body) => [body?.detail?.error, body?.detail?.detail].filter(Boolean).join(" — ");

// Send a control action to an agent. `error` is null when the hub gave no
// clear answer, so the action may or may not have happened.
export async function controlRequest(url, init = { method: "POST" }) {
  const res = await api(url, init);
  if (res.ok && res.body?.ok === true) return { ok: true, body: res.body };
  const unclear = res.body?.detail?.status === "unknown" || !res.body?.detail?.error;
  return { ok: false, error: unclear ? null : errorText(res.body) };
}

// Stop an agent's pane. On failure `error` is the sentence to show.
export async function stopRequest(user) {
  const result = await controlRequest(`/agents/${encodeURIComponent(user)}/stop`);
  if (result.ok) return result;
  return { ok: false, error: result.error === null
    ? "Stop not confirmed. Check the agent's status before retrying."
    : `Could not stop agent: ${result.error}` };
}

// Move an agent to a team, or out of every team with null. Resolves to
// whether the hub accepted it.
export async function setAgentTeam(user, teamId) {
  return (await api(`/agents/${encodeURIComponent(user)}/team`, { json: { team_id: teamId } })).ok;
}

export async function patchTask(id, patch) {
  const res = await api(`/tasks/${id}`, { method: "PATCH", json: patch });
  if (res.ok) return { ok: true };
  return { ok: false, error: res.status ? res.error : "Update not confirmed. Refresh the page before retrying." };
}

// A task's team is the team it belongs to; its assignee is who works it.
// Picking a member keeps the team. Picking a team hands the task to the team
// (its queen parcels it out). Picking nothing clears both.
export function assignTask(id, target) {
  if (target.startsWith("t:")) return patchTask(id, { team_id: Number(target.slice(2)), assignee: null });
  return patchTask(id, target ? { assignee: target } : { assignee: null, team_id: null });
}

// The selector value for a task: its assignee, else its team, else nothing.
export function taskTarget(t) {
  return t.assignee || (t.team_id ? `t:${t.team_id}` : "");
}
