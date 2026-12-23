"""The swarm supervisor's admin commands on other teams' agents: model and
effort, harness switch and resume. Each is logged and the agent's queen is
told; the owner-only routes stay owner-only."""

import logging

import pytest

from agent_swarm import db, handoff, tmux
from agent_swarm import model_switch as ms
from tests.helpers import in_front, register

PANES = {
    "0:0.0": {"label": "0:0.0", "command": "claude", "title": ""},  # heron, the supervisor
    "0:1.0": {"label": "0:1.0", "command": "codex", "title": ""},  # vole, a worker on team hive
    "0:2.0": {"label": "0:2.0", "command": "bash", "title": ""},  # newt, stopped, on team hive
    "0:3.0": {"label": "0:3.0", "command": "claude", "title": ""},  # galago, queen of hive
    "0:4.0": {"label": "0:4.0", "command": "claude", "title": ""},  # mole, a plain agent
}


def acting(pane):
    return {"tmux_pane": pane, "pane_verified": True, "pane_in_tree": True}


HERON, MOLE, GALAGO = acting("0:0.0"), acting("0:4.0"), acting("0:3.0")


@pytest.fixture()
def swarm(client, monkeypatch, tmp_path):
    monkeypatch.setattr(tmux, "pane_table", lambda: PANES)
    register(client, "0:0.0", "heron", flavor="claude", agent_id="sess-heron")
    register(client, "0:1.0", "vole", flavor="codex")
    register(client, "0:2.0", "newt", flavor="claude", agent_id="sess-newt")
    register(client, "0:3.0", "galago", flavor="claude")
    register(client, "0:4.0", "mole", flavor="claude")
    folder = tmp_path / "work"
    folder.mkdir()
    db.set_cwd(db.connect(tmp_path / "db.sqlite"), "newt", str(folder))
    team = client.post("/teams", json={"name": "hive"}).json()["team"]
    for user in ("vole", "newt", "galago"):
        client.post(f"/agents/{user}/team", json={"team_id": team["id"]})
    client.patch(f"/teams/{team['id']}", json={"queen": "galago"})
    assert client.put("/supervisor", json={"user_id": "heron"}).status_code == 200
    return client


@pytest.fixture()
def switched(monkeypatch):
    calls = []

    def fake_change(pane, wanted, effort=None, sleep=None):
        calls.append((pane.pane, wanted, effort))
        return ms.Changed(wanted, effort)

    monkeypatch.setattr(ms, "change", fake_change)
    return calls


def notices(client, pane="0:3.0"):
    return [text for p, text, *_ in client._calls if p == pane and "supervisor-admin" in text]


def test_the_supervisor_switches_a_model_on_another_team_and_the_queen_is_told(swarm, switched, caplog):
    with caplog.at_level(logging.INFO, logger="agent_swarm"):
        r = swarm.post("/agents/vole/switch-model", json={"model": "gpt-6-luna", "effort": "low", **HERON})
    assert r.status_code == 200, r.text
    assert switched == [("0:1.0", "gpt-6-luna", "low")]
    assert notices(swarm) == [
        "[agent-msg from hub · supervisor-admin] Supervisor heron switched vole to model gpt-6-luna, effort low."]
    assert "supervisor heron switched vole to model gpt-6-luna, effort low" in caplog.text


def test_the_supervisor_resumes_a_stopped_agent_and_the_queen_is_told(swarm):
    r = swarm.post("/agents/newt/resume", json=HERON)
    assert r.status_code == 200, r.text
    assert notices(swarm) == ["[agent-msg from hub · supervisor-admin] Supervisor heron resumed newt."]


def claude_vole(swarm, monkeypatch, tmp_path):
    """vole as a Claude agent with a transcript, ready for a harness switch."""
    folder = tmp_path / "vole-work"
    folder.mkdir()
    conn = db.connect(tmp_path / "db.sqlite")
    register(swarm, "0:1.0", "vole", flavor="claude", agent_id="switch-src")
    db.set_cwd(conn, "vole", str(folder))
    home = tmp_path / "home"
    source = home / ".claude" / "projects" / handoff.claude_project_dir(str(folder)) / "switch-src.jsonl"
    source.parent.mkdir(parents=True)
    source.write_text('{"type":"user","message":{"role":"user","content":"remember 4417"}}\n')
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.delenv("CLAUDE_CONFIG_DIR", raising=False)
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "pi"))
    swarm.app.state.hub.registry["vole"] = {"status": "idle"}
    return conn


def test_the_supervisor_switches_a_harness_and_the_queen_is_told(swarm, monkeypatch, tmp_path):
    conn = claude_vole(swarm, monkeypatch, tmp_path)
    in_front(monkeypatch, "0:1.0", "pi")
    r = swarm.post("/agents/vole/switch", json={"to": "pi", **HERON})
    assert r.status_code == 200, r.text
    assert db.get_recipient(conn, "vole")["flavor"] == "pi"
    assert notices(swarm) == ["[agent-msg from hub · supervisor-admin] Supervisor heron switched vole to pi."]


def test_a_queen_acting_on_its_own_team_sends_no_notice(swarm, switched):
    assert swarm.post("/agents/vole/switch-model", json={"model": "gpt-6-luna", **GALAGO}).status_code == 200
    assert swarm.post("/agents/newt/resume", json=GALAGO).status_code == 200
    assert notices(swarm) == []


def test_no_notice_goes_to_a_queen_the_supervisor_acted_on(swarm, switched):
    r = swarm.post("/agents/galago/switch-model", json={"model": "opus", **HERON})
    assert r.status_code == 200, r.text
    assert notices(swarm) == []


def test_a_plain_agent_is_refused_and_nothing_happens(swarm, switched):
    for path, body in [("/agents/vole/switch-model", {"model": "opus"}),
                       ("/agents/vole/switch", {"to": "pi", "dry_run": True}),
                       ("/agents/newt/resume", {})]:
        r = swarm.post(path, json={**body, **MOLE})
        assert r.status_code == 403, (path, r.text)
        assert "mole may not" in r.json()["detail"]["error"]
    assert switched == [] and swarm._spawn_cwds == [] and notices(swarm) == []


def test_a_former_supervisor_is_refused_at_once(swarm, switched):
    assert swarm.delete("/supervisor").status_code == 200
    assert swarm.post("/agents/vole/switch-model", json={"model": "opus", **HERON}).status_code == 403
    assert swarm.post("/agents/newt/resume", json=HERON).status_code == 403
    assert swarm.post("/agents/vole/switch", json={"to": "pi", "dry_run": True, **HERON}).status_code == 403
    assert switched == [] and swarm._spawn_cwds == []


def test_nobody_targets_itself_through_switch_model(swarm, switched):
    r = swarm.post("/agents/heron/switch-model", json={"model": "opus", **HERON})
    assert r.status_code == 403 and "its own model" in r.json()["detail"]["error"]


def test_an_agent_may_still_plan_a_switch_of_itself(swarm):
    # Not refused for permission: the dry run gets as far as the transcript.
    swarm.app.state.hub.registry["mole"] = {"status": "idle"}
    r = swarm.post("/agents/mole/switch", json={"to": "pi", "dry_run": True, **MOLE})
    assert r.status_code == 409, r.text
    assert "may not" not in r.json()["detail"]["error"]


def test_the_dashboard_still_switches_and_resumes_without_an_actor(swarm, switched):
    assert swarm.post("/agents/vole/switch-model", json={"model": "gpt-6-luna"}).status_code == 200
    assert swarm.post("/agents/newt/resume").status_code == 200
    assert notices(swarm) == []


def test_a_node_token_must_say_who_acts(swarm):
    token = swarm.post("/nodes/laptop/token").json()["token"]
    auth = {"Authorization": f"Bearer {token}"}
    r = swarm.post("/agents/newt/resume", headers=auth)
    assert r.status_code == 403 and "which agent" in r.json()["detail"]["error"]
    r = swarm.post("/agents/vole/switch", json={"to": "pi", "dry_run": True}, headers=auth)
    assert r.status_code == 403 and "which agent" in r.json()["detail"]["error"]


@pytest.mark.parametrize("method,path,body", [
    ("post", "/agents/vole/stop", None),
    ("post", "/agents/vole/retire", None),
    ("post", "/agents/vole/model", {"model": "opus"}),
    ("post", "/agents/spawn", {"flavor": "claude"}),
    ("put", "/supervisor", {"user_id": "mole"}),
    ("delete", "/supervisor", None),
])
def test_owner_only_routes_still_refuse_a_node_token(swarm, method, path, body):
    # A supervisor on another machine reaches the hub with a node token,
    # which these routes refuse whatever agent it names.
    token = swarm.post("/nodes/laptop/token").json()["token"]
    kwargs = {"headers": {"Authorization": f"Bearer {token}"}}
    if body is not None:
        kwargs["json"] = body
    r = getattr(swarm, method)(path, **kwargs)
    assert r.status_code == 403, r.text
    assert swarm.get("/supervisor").json()["supervisor"]["user_id"] == "heron"
    assert swarm._kills == []


@pytest.mark.parametrize("claim", [
    {"agent_id": "sess-heron", "pane_verified": False},  # a background host with the public session id
    {"agent_id": "sess-heron"},  # no pane at all
    {"tmux_pane": "0:0.0", "pane_verified": True},  # --pane 0:0.0, not run from inside it
])
def test_naming_the_supervisor_is_not_enough(swarm, switched, claim):
    for path, body in [("/agents/vole/switch-model", {"model": "opus"}),
                       ("/agents/vole/switch", {"to": "pi", "dry_run": True}),
                       ("/agents/newt/resume", {})]:
        r = swarm.post(path, json={**body, **claim})
        assert r.status_code == 403, (path, r.text)
        assert "heron must run this from its own pane" in r.json()["detail"]["error"]
    assert switched == [] and swarm._spawn_cwds == [] and notices(swarm) == []


def revoke(swarm, how):
    conn = swarm.app.state.hub.conn
    if how == "cleared":
        db.clear_supervisor(conn)
    else:
        db.set_supervisor(conn, "mole", "", 0)


@pytest.mark.parametrize("how", ["cleared", "replaced"])
def test_a_supervisor_revoked_while_the_hub_looks_at_the_pane_resumes_nothing(swarm, monkeypatch, how):
    hub = swarm.app.state.hub
    look = hub.try_snapshot

    def snapshot_then_revoke(*args, **kwargs):
        snap = look(*args, **kwargs)
        revoke(swarm, how)
        return snap

    monkeypatch.setattr(hub, "try_snapshot", snapshot_then_revoke)
    r = swarm.post("/agents/newt/resume", json=HERON)
    assert r.status_code == 403 and "no longer the swarm supervisor" in r.json()["detail"]["error"]
    assert swarm._spawn_cwds == [] and notices(swarm) == []
    assert db.held.launch(hub.conn, "newt") is None  # its messages are not held for a launch that never comes


@pytest.mark.parametrize("how", ["cleared", "replaced"])
def test_a_supervisor_revoked_while_the_switch_is_planned_respawns_nothing(swarm, monkeypatch, tmp_path, how):
    conn = claude_vole(swarm, monkeypatch, tmp_path)
    respawned = []
    monkeypatch.setattr(swarm.app.state.hub.fleet.local, "respawn", lambda *a: respawned.append(a))

    def apply(item, respawn):
        revoke(swarm, how)  # while the transcript is read and written
        result = respawn(item.cwd, item.command)
        return ("ok", None) if result.ok else ("failed", result.error)

    monkeypatch.setattr(handoff, "apply", apply)
    r = swarm.post("/agents/vole/switch", json={"to": "pi", **HERON})
    assert r.status_code == 502 and "no longer the swarm supervisor" in r.json()["detail"]["error"]
    assert respawned == [] and db.get_recipient(conn, "vole")["flavor"] == "claude"
    assert db.held.launch(conn, "vole") is None
    assert notices(swarm) == []


@pytest.mark.parametrize("how", ["cleared", "replaced"])
def test_a_supervisor_revoked_while_waiting_for_the_pane_switches_no_model(swarm, switched, monkeypatch, how):
    hub = swarm.app.state.hub
    real = hub.pane_lock("vole")

    class RevokingLock:
        def acquire(self, timeout=-1):
            revoke(swarm, how)  # while a message was still being delivered
            return real.acquire(timeout=timeout)

        def release(self):
            real.release()

    monkeypatch.setattr(hub, "pane_lock", lambda user_id: RevokingLock())
    r = swarm.post("/agents/vole/switch-model", json={"model": "gpt-6-luna", **HERON})
    assert r.status_code == 403 and "no longer the swarm supervisor" in r.json()["detail"]["error"]
    assert switched == [] and not real.locked()


def test_a_supervisor_revoked_during_the_last_look_at_the_pane_switches_no_model(swarm, switched, monkeypatch):
    hub = swarm.app.state.hub
    look = hub.blocking_prompt_error

    def look_then_revoke(*args):
        if hub.pane_lock("vole").locked():
            revoke(swarm, "cleared")
        return look(*args)

    monkeypatch.setattr(hub, "blocking_prompt_error", look_then_revoke)
    r = swarm.post("/agents/vole/switch-model", json={"model": "gpt-6-luna", **HERON})
    assert r.status_code == 403 and "no longer the swarm supervisor" in r.json()["detail"]["error"]
    assert switched == [] and not hub.pane_lock("vole").locked()


def test_a_model_change_whose_effort_fails_is_still_reported(swarm, monkeypatch, caplog):
    def model_then_fail(pane, wanted, effort=None, sleep=None):
        failure = ms.SwitchFailed("the effort menu did not open", "screen")
        failure.model = "seen-gpt-6-luna"
        raise failure

    monkeypatch.setattr(ms, "change", model_then_fail)
    with caplog.at_level(logging.INFO, logger="agent_swarm"):
        r = swarm.post("/agents/vole/switch-model", json={"model": "gpt-6-luna", "effort": "low", **HERON})
    assert r.status_code == 502 and r.json()["detail"]["model"] == "seen-gpt-6-luna"
    text = "switched vole to model seen-gpt-6-luna; effort low failed"
    assert notices(swarm) == [f"[agent-msg from hub · supervisor-admin] Supervisor heron {text}."]
    assert f"supervisor heron {text}" in caplog.text
    assert not swarm.app.state.hub.pane_lock("vole").locked()


def transfer(swarm, user_id):
    """Move `user_id` to team burrow, whose queen is mole, behind the hub's back."""
    conn = swarm.app.state.hub.conn
    team = db.create_team(conn, "burrow")
    db.set_agent_team(conn, "mole", team["id"])
    db.update_team(conn, team["id"], queen="mole")
    db.set_agent_team(conn, user_id, team["id"])


def test_after_a_transfer_during_resume_the_new_queen_is_told(swarm, monkeypatch):
    hub = swarm.app.state.hub
    look = hub.try_snapshot

    def snapshot_then_move(*args, **kwargs):
        snap = look(*args, **kwargs)
        if db.get_recipient(hub.conn, "newt")["team_id"] == db.get_recipient(hub.conn, "galago")["team_id"]:
            transfer(swarm, "newt")
        return snap

    monkeypatch.setattr(hub, "try_snapshot", snapshot_then_move)
    assert swarm.post("/agents/newt/resume", json=HERON).status_code == 200
    assert notices(swarm) == []
    assert notices(swarm, "0:4.0") == ["[agent-msg from hub · supervisor-admin] Supervisor heron resumed newt."]


def test_after_a_transfer_during_a_harness_switch_the_new_queen_is_told(swarm, monkeypatch, tmp_path):
    claude_vole(swarm, monkeypatch, tmp_path)

    in_front(monkeypatch, "0:1.0", "pi")
    real = handoff.apply

    def apply(item, respawn):
        done = real(item, respawn)
        transfer(swarm, "vole")
        return done

    monkeypatch.setattr(handoff, "apply", apply)
    assert swarm.post("/agents/vole/switch", json={"to": "pi", **HERON}).status_code == 200
    assert notices(swarm) == []
    assert notices(swarm, "0:4.0") == ["[agent-msg from hub · supervisor-admin] Supervisor heron switched vole to pi."]


def test_after_a_transfer_during_a_partial_model_change_the_new_queen_is_told(swarm, monkeypatch):
    def move_then_fail(pane, wanted, effort=None, sleep=None):
        transfer(swarm, "vole")
        failure = ms.SwitchFailed("the effort menu did not open", "screen")
        failure.model = "seen-gpt-6-luna"
        raise failure

    monkeypatch.setattr(ms, "change", move_then_fail)
    r = swarm.post("/agents/vole/switch-model", json={"model": "gpt-6-luna", "effort": "low", **HERON})
    assert r.status_code == 502
    assert notices(swarm) == []
    assert notices(swarm, "0:4.0") == [
        "[agent-msg from hub · supervisor-admin] Supervisor heron switched vole to model seen-gpt-6-luna; "
        "effort low failed."]
