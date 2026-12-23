"""After a switch whose harness never registered: `buzz resume NAME --source`."""
# ruff: noqa: F811
from types import SimpleNamespace

import pytest

from agent_swarm import client as cli
from agent_swarm import db, occupant, tmux
from agent_swarm.routes import agents as agents_routes
from helpers import register
from test_switch_outcome import agent  # noqa: F401

SOURCE = {"flavor": "claude", "agent_id": "switch-src", "model": "old-claude", "effort": "high", "effort_pinned": 1,
          "submit_key": "C-j"}


@pytest.fixture
def failed(agent, monkeypatch):
    """claude was switched to pi, and pi never came up: its pane is a shell."""
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 0.0)
    db.set_session(agent.hub.conn, agent.user, SOURCE)
    r = agent.switch(front="bash")
    assert r.status_code == 502 and f"`buzz resume {agent.user} --source` starts claude again" in r.text
    assert agent.row["flavor"] == "pi" and agent.row["agent_id"] != "switch-src"
    agent.over = True
    monkeypatch.setattr(occupant, "launch_ended", lambda pane, token: agent.over)
    agent.spawned, agent.answer = [], None

    def spawn(**kwargs):
        agent.spawned.append(kwargs["command"])
        # The fence is up, and the row already names the session that starts.
        agent.during = agent.row["flavor"], agent.launch["state"], agent.user in agent.hub.restarting
        if isinstance(agent.answer, Exception):
            raise agent.answer
        return agent.answer or (tmux.Created("0:0.0", "0:0.0", "srv-1"), None)

    monkeypatch.setattr(tmux, "spawn_window", spawn)
    return agent


def go_back(agent):
    r = agent.client.post(f"/agents/{agent.user}/resume", json={"source": True})
    return r.status_code, r.json()["detail"]["error"] if r.status_code != 200 else None


def session(agent):
    return {k: agent.row[k] for k in SOURCE}


def test_the_session_from_before_the_switch_starts_again_and_gets_the_messages(failed):
    first = failed.send()
    assert first["status"] == "held"
    why = db.get_message(failed.hub.conn, first["message_id"])["held_reason"]
    assert f"`buzz resume {failed.user} --source` starts claude again" in why
    token = failed.launch["token"]
    assert go_back(failed) == (200, None)
    assert "--resume switch-src" in failed.spawned[0] and "--effort high" in failed.spawned[0]
    assert failed.during == ("claude", "launching", True)
    assert session(failed) == SOURCE and failed.row["tmux_pane"] == "0:0.0"
    assert failed.launch["token"] != token and failed.launch["kind"] == "resume"
    # The harness that failed comes up after all: it is not this agent any more.
    late = failed.client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "pi", "launch": token})
    assert late.status_code != 200 or late.json()["user_id"] != failed.user
    assert db.get_message(failed.hub.conn, first["message_id"])["status"] == "held"
    r = failed.register(tmux_pane="0:0.0", flavor="claude", agent_id="switch-src", submit_key="C-j")
    assert r.status_code == 200 and r.json()["user_id"] == failed.user
    failed.hub.drain(failed.user)
    assert db.get_message(failed.hub.conn, first["message_id"])["status"] == "delivered"
    assert [c[0] for c in failed.client._calls] == ["0:0.0"]


def test_the_way_back_from_a_harness_without_a_session_id(failed):
    """agy has none until its first turn."""
    failed.hub.conn.execute("UPDATE recipients SET agent_id=NULL WHERE user_id=?", (failed.user,))
    failed.hub.conn.commit()
    assert failed.client.post(f"/agents/{failed.user}/resume").status_code == 409  # nothing of agy's to resume
    assert go_back(failed) == (200, None) and session(failed) == SOURCE


def test_going_back_needs_the_same_proof_as_a_resume(failed):
    failed.over = False
    status, why = go_back(failed)
    assert status == 409 and "may still run" in why
    assert not failed.spawned and failed.row["flavor"] == "pi"


def test_a_switch_that_tmux_did_not_confirm_is_no_proof(failed):
    db.held.mark_respawned(failed.hub.conn, failed.launch["token"], confirmed=False)
    assert go_back(failed)[0] == 409 and not failed.spawned


def test_a_harness_that_still_runs_is_stopped_first(failed, monkeypatch):
    table = tmux.pane_table()
    monkeypatch.setattr(tmux, "pane_table", lambda: {**table, "0:1.0": {**table["0:1.0"], "command": "pi"}})
    status, why = go_back(failed)
    assert status == 409 and why == f"pi still runs in {failed.user}'s pane; `buzz stop {failed.user}` ends it"

    def kill(pane, *a, **k):
        table.pop(pane)
        monkeypatch.setattr(tmux, "pane_table", lambda: table)
        return True, None

    monkeypatch.setattr(tmux, "kill_pane", kill)
    r = failed.client.post(f"/agents/{failed.user}/stop")
    assert r.status_code == 200, r.text
    failed.over = False  # the pane is gone, and that is the proof
    assert go_back(failed) == (200, None)


@pytest.mark.parametrize("answer, status", [
    ((None, "no space for a new window"), 500), (tmux.Uncertain("timed out"), 502)])
def test_a_window_that_was_not_made_leaves_all_as_it_was(failed, answer, status):
    before = session(failed)
    token = failed.launch["token"]
    failed.answer = answer
    assert go_back(failed)[0] >= 500
    if status == 500:
        assert session(failed) == before and failed.launch["token"] == token
        failed.answer = None
        assert go_back(failed) == (200, None)
    else:  # it may run: then it is this session
        assert session(failed) == SOURCE and failed.launch["tmux_pane"] == db.held.NEW_PANE
        assert go_back(failed)[0] == 409


@pytest.mark.parametrize("meanwhile", ["registers", "is retired", "the switch ends", "the agent changes"])
def test_what_changes_during_the_look_stops_the_way_back(failed, monkeypatch, meanwhile):
    """serval: the old session registered in another live pane, or was retired
    there, after the first check, and started a second time."""
    look, done = failed.hub.snapshot_since, []

    def slow(*a, **k):
        snap = look(*a, **k)
        if not done:
            done.append(None)
            if meanwhile == "the switch ends":
                failed.hub.conn.execute("UPDATE launches SET state='registered' WHERE user_id=?", (failed.user,))
            elif meanwhile == "the agent changes":
                failed.hub.conn.execute("UPDATE recipients SET agent_id='pi-2' WHERE user_id=?", (failed.user,))
            else:
                done[0] = register(failed.client, "0:0.0", flavor="claude", agent_id="switch-src")
            failed.hub.conn.commit()
            if meanwhile == "is retired":
                assert failed.client.post(f"/agents/{done[0]}/retire").status_code == 200
        return snap

    monkeypatch.setattr(failed.hub, "snapshot_since", slow)
    status, why = go_back(failed)
    assert status == 409 and not failed.spawned and failed.row["flavor"] == "pi", why
    assert {"registers": f"{done[0]} has", "is retired": "has been retired", "the switch ends": "no failed switch",
            "the agent changes": "changed meanwhile"}[meanwhile] in why
    if meanwhile == "registers":
        assert failed.hub.is_alive(done[0])


def test_the_session_it_leaves_is_kept_until_the_window_is_there(failed, monkeypatch):
    """serval: it registered in another pane while the window was made; the undo then gave it to two agents."""
    before, token, other = session(failed), failed.launch["token"], []
    spawn = tmux.spawn_window

    def slow(**kwargs):
        spawn(**kwargs)
        other.append(register(failed.client, "0:2.0", flavor="pi", agent_id=before["agent_id"]))
        assert not db.add_stopped(failed.hub.conn, "heron", agent_id=before["agent_id"], flavor="pi", model=None,
                                  submit_key="C-m", cwd=None, node=failed.row["node"])
        row = db.get_recipient(failed.hub.conn, other[0])
        assert not db.adopt_agent_id(failed.hub.conn, other[0], before["agent_id"], node=row["node"],
                                     tmux_pane=row["tmux_pane"], tmux_server=row["tmux_server"])
        return None, "no space for a new window"

    monkeypatch.setattr(tmux, "spawn_window", slow)
    assert go_back(failed)[0] == 500
    assert session(failed) == before and failed.launch["token"] == token
    assert other[0] != failed.user and not db.get_recipient(failed.hub.conn, other[0])["agent_id"]


def test_the_session_it_leaves_is_free_once_the_outcome_is_known(failed):
    left = failed.row["agent_id"]
    assert go_back(failed) == (200, None)
    assert db.displaced(failed.hub.conn, left) is None
    other = register(failed.client, "0:2.0", flavor="pi", agent_id=left)
    assert db.get_recipient(failed.hub.conn, other)["agent_id"] == left


def begin_return(failed):
    return db.held.begin_return(
        failed.hub.conn, failed.row, failed.launch, "resume", node=failed.row["node"], tmux_pane=db.held.NEW_PANE,
        tmux_server=None, flavor="claude", expected_session="switch-src")


def test_the_undo_is_one_write(failed, monkeypatch):
    """serval: a crash between two writes left pi's launch with claude's row."""
    before, first = session(failed), failed.launch["token"]
    token = begin_return(failed).token
    with monkeypatch.context() as m:
        m.setattr(db.held, "set_session", lambda *a: 1 / 0)
        with pytest.raises(ZeroDivisionError):
            db.held.drop_launch(failed.hub.conn, token)
    assert failed.launch["token"] == token and session(failed) == SOURCE  # both, or neither
    db.held.drop_launch(failed.hub.conn, token)
    assert failed.launch["token"] == first and session(failed) == before


def test_the_undo_leaves_a_row_that_changed(failed):
    token = begin_return(failed).token
    failed.hub.conn.execute("UPDATE recipients SET agent_id='newer' WHERE user_id=?", (failed.user,))
    db.held.drop_launch(failed.hub.conn, token)
    assert failed.row["agent_id"] == "newer"


def test_a_switch_is_not_recorded_over_a_registration_that_changed(failed):
    old, launch = dict(failed.row), failed.launch
    failed.hub.conn.execute("UPDATE recipients SET agent_id='newer' WHERE user_id=?", (failed.user,))
    assert db.held.begin_switch(failed.hub.conn, old, node=old["node"], tmux_pane=old["tmux_pane"],
                                tmux_server=old["tmux_server"], flavor="claude") is None
    assert failed.launch == launch


def test_a_failed_try_of_the_new_harness_keeps_the_way_back(failed):
    assert failed.client.post(f"/agents/{failed.user}/resume").status_code == 200
    assert failed.launch["kind"] == "resume" and failed.launch["source"] == SOURCE
    assert go_back(failed)[0] == 409  # that try may still run
    failed.hub.conn.execute("UPDATE launches SET tmux_pane='gone:1.0'")
    db.register(failed.hub.conn, failed.user, "gone:1.0", tmux_server="srv-1")
    assert go_back(failed) == (200, None) and session(failed) == SOURCE


def test_there_is_no_way_back_once_the_new_harness_registered(failed):
    assert failed.register().status_code == 200
    status, why = go_back(failed)
    assert (status, why) == (409, f"{failed.user} has no failed switch to go back from")
    assert failed.launch["source"] is not None and not failed.spawned


def test_no_second_copy_when_another_agent_has_the_old_session(failed):
    other = register(failed.client, "0:0.0", flavor="claude", agent_id="switch-src")
    assert other != failed.user
    status, why = go_back(failed)
    assert status == 409 and other in why and not failed.spawned


def test_a_restore_of_the_old_session_points_to_the_way_back(failed):
    """An old snapshot still has the session from before the switch."""
    before = db.list_recipients(failed.hub.conn)
    r = failed.client.post("/recipients/restoring/launch", json={
        "agent_id": "switch-src", "flavor": "claude", "tmux_pane": "0:2.0"})
    assert r.status_code == 409 and f"`buzz resume {failed.user} --source`" in r.json()["detail"]["error"]
    # The switch may be recorded just after that look, so the write checks it too.
    assert not db.add_stopped(failed.hub.conn, "heron", agent_id="switch-src", flavor="claude", model=None,
                              submit_key="C-m", cwd=None, node="n")
    assert db.list_recipients(failed.hub.conn) == before
    assert go_back(failed) == (200, None)


def test_only_an_agent_on_the_hubs_machine_can_go_back(failed, monkeypatch):
    monkeypatch.setattr(failed.hub, "node_of", lambda row: SimpleNamespace(name="mac"))
    status, why = go_back(failed)
    assert status == 409 and "only an agent on the hub's machine" in why


def test_the_dashboard_knows_the_way_back_but_not_the_token(failed):
    def listed():
        return next(r for r in failed.hub.recipients_with_activity() if r["user_id"] == failed.user)

    assert listed()["switched_from"] == "claude" and failed.launch["token"] not in str(listed())
    failed.register()
    assert listed()["switched_from"] is None


def test_the_cli_asks_for_the_source_only_when_told(fake_hub, capsys):
    fake_hub.handler = lambda *a: (200, {"node": "n", "pane_label": "agents:1.0", "cwd": "/w", "launch": "ok"})
    for source in (False, True):
        assert cli.cmd_resume(SimpleNamespace(handle="otter", source=source)) == 0
    assert [kw["json"].get("source") for _, _, kw in fake_hub.calls] == [None, True]
