"""One fence for all that starts, replaces, stops or removes an agent
(Hub.transition), and launches named by their token."""
import threading
import time
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from agent_swarm import db, nodes, occupant, tmux
from agent_swarm.routes import agents as agents_routes
from helpers import in_front, register

SHELL = {"label": "0:2.0", "command": "bash", "title": ""}


@pytest.fixture
def hub(client):
    return client.app.state.hub


@pytest.fixture
def stopped(client, hub, tmp_path):
    """An agent whose pane is back at a shell."""
    user = register(client, "0:2.0", flavor="claude", agent_id="sess-1")
    db.set_cwd(hub.conn, user, str(tmp_path))
    return user


@pytest.fixture
def windows(monkeypatch):
    """Windows made by a resume. Each shows as a running pane, unless `shown` is off."""
    made = []
    table = tmux.pane_table()
    monkeypatch.setattr(tmux, "pane_table", lambda: {**table, **{
        p: {"label": p, "command": "claude", "title": ""} for p in made}})

    def spawn(**kwargs):
        made.append(f"agents:{len(made) + 1}.0")
        return tmux.Created(made[-1], made[-1], "srv-1"), None

    monkeypatch.setattr(tmux, "spawn_window", spawn)
    return made


def begin(hub, user, kind="restart", pane=None, **more):
    row = db.get_recipient(hub.conn, user)
    return db.held.begin_launch(hub.conn, user, kind, node=row["node"], tmux_pane=pane or row["tmux_pane"],
                                tmux_server=row["tmux_server"], flavor=row["flavor"],
                                expected_session=row["agent_id"], **more)


def resume(client, user):
    r = client.post(f"/agents/{user}/resume")
    return r.status_code, r.json()["detail"]["error"] if r.status_code != 200 else None


def test_two_resumes_at_once_start_the_session_once(client, hub, stopped, windows, monkeypatch):
    inside, go, spawn = threading.Event(), threading.Event(), tmux.spawn_window

    def slow(**kwargs):
        inside.set()
        assert go.wait(5)
        return spawn(**kwargs)

    monkeypatch.setattr(tmux, "spawn_window", slow)
    first = []
    t = threading.Thread(target=lambda: first.append(resume(client, stopped)))
    t.start()
    assert inside.wait(5)
    status, why = resume(client, stopped)
    go.set()
    t.join(5)
    assert first == [(200, None)] and status == 409 and "already in progress" in why
    assert len(windows) == 1


def test_a_second_resume_waits_for_the_first_to_register_or_its_pane_to_go(client, hub, stopped, windows, monkeypatch):
    assert resume(client, stopped) == (200, None)
    # The harness has not started yet, or ended: its window is a shell. That proves nothing.
    table = tmux.pane_table()
    monkeypatch.setattr(tmux, "pane_table", lambda: {**table, windows[0]: SHELL})
    monkeypatch.setattr(occupant, "launch_ended", lambda *a: pytest.fail("a resume's pane says nothing"))
    status, why = resume(client, stopped)
    assert status == 409 and f"in pane {windows[0]}" in why and len(windows) == 1
    monkeypatch.setattr(tmux, "pane_table", lambda: {k: v for k, v in table.items() if k != windows[0]})
    assert resume(client, stopped) == (200, None) and len(windows) == 2


@pytest.mark.parametrize("outcome", ["no answer", "error"])
def test_a_resume_that_may_have_made_a_window_blocks_the_next(client, hub, stopped, monkeypatch, outcome):
    """No window is known, so none can be found missing."""
    def spawn(self, *args, **kwargs):
        if outcome == "error":
            raise RuntimeError("lost")
        return nodes.Spawned("unknown", None, "no result from node within 15s")

    monkeypatch.setattr(type(hub.fleet.local), "spawn", spawn)
    calm = TestClient(client.app, client=("127.0.0.1", 50000), raise_server_exceptions=False)
    assert calm.post(f"/agents/{stopped}/resume").status_code >= 500
    launch = db.held.launch(hub.conn, stopped)
    assert (launch["state"], launch["respawned"], launch["tmux_pane"]) == ("launching", 2, db.held.NEW_PANE)
    status, why = resume(client, stopped)
    assert status == 409 and "did not say whether it opened one" in why and "buzz restart" in why
    assert db.held.launch(hub.conn, stopped)["token"] == launch["token"]


@pytest.mark.parametrize("respawned, ended, allowed", [(0, True, False), (2, True, False), (1, False, False), (1, True, True)])
def test_a_resume_after_a_failed_restart_needs_proof_that_it_is_over(
        client, hub, stopped, windows, monkeypatch, respawned, ended, allowed):
    started = begin(hub, stopped)
    if respawned:
        db.held.mark_respawned(hub.conn, started.token, confirmed=respawned == 1)
    monkeypatch.setattr(occupant, "launch_ended", lambda pane, token: ended and token == started.token)
    status, why = resume(client, stopped)
    assert (status == 200) == allowed and len(windows) == allowed
    assert allowed or "may still run in pane 0:2.0" in why


def may_run(hub, user):
    row = db.get_recipient(hub.conn, user)
    node = hub.node_of(row)
    return hub.launch_may_run(user, node, hub.snapshot_since(node, row))


def test_a_pane_that_cannot_be_observed_proves_nothing(client, hub, stopped, monkeypatch):
    begin(hub, stopped, pane="gone")
    assert may_run(hub, stopped) is None
    monkeypatch.setattr(type(hub.fleet.local), "snapshot",
                        lambda self: (_ for _ in ()).throw(nodes.Unavailable("tmux timed out")))
    assert "cannot be observed" in may_run(hub, stopped)


class Mac(nodes.RemoteNode):
    """A remote machine without a socket. Its reports come from `report`."""

    def __init__(self):
        super().__init__("mac", 1, None, None, None, interval=0.05)
        self.features = frozenset({"launch_token", "respawn_check", "input_guard"})
        self.panes, self.spawned, self.asked = {}, [], threading.Semaphore(0)

    def _call(self, kind, ttl, op_id=None, **args):
        if kind == "resolve":
            self.asked.release()
            return {"status": "ok", "data": {"pane": args["target"], "label": "a", "tmux_server": "mac-srv"}}
        if kind == "spawn":
            self.spawned.append(f"%{len(self.spawned) + 1}")
            self.panes[self.spawned[-1]] = "claude"
            return {"status": "ok", "data": {"pane": self.spawned[-1], "label": "a", "tmux_server": "mac-srv"}}
        return {"status": "ok", "data": {}}

    def set_watch(self, panes):
        pass

    def table(self):
        return {p: {"label": p, "command": c, "title": ""} for p, c in self.panes.items()}

    def report(self, table):
        self.observed({"type": "observe", "tmux_server": "mac-srv", "table": table,
                       "screens": dict.fromkeys(table, "> ")})

    def while_reporting(self, call, first):
        """`call`, with `first` arriving late: read from tmux before the
        call, it reaches the hub after it. Reports read since then follow."""
        out = []
        t = threading.Thread(target=lambda: out.append(call()))
        t.start()
        if self.asked.acquire(timeout=5):
            time.sleep(0.02)
            self.report(first)
            while t.is_alive():
                time.sleep(0.02)
                self.report(self.table())
        t.join(5)
        return out[0]


@pytest.fixture
def mac(client, hub, monkeypatch, tmp_path):
    mac, get = Mac(), hub.fleet.get
    monkeypatch.setattr(hub.fleet, "get", lambda name: mac if name == "mac" else get(name))
    db.register(hub.conn, "otter", "%0", "sess-1", flavor="claude", tmux_server="mac-srv", node="mac")
    db.set_cwd(hub.conn, "otter", str(tmp_path))
    mac.report({})
    return mac


@pytest.mark.parametrize("state", ["pending", "registered"])
def test_a_late_remote_report_from_before_the_resume_starts_no_second_copy(client, hub, mac, state):
    """serval: the pane table was read before the first resume and arrived
    after it, long after the launch began or just after it registered."""
    empty = mac.table()
    assert mac.while_reporting(lambda: resume(client, "otter"), empty) == (200, None)
    if state == "pending":
        hub.conn.execute("UPDATE launches SET started_at=started_at-32")
    else:
        token = db.held.launch(hub.conn, "otter")["token"]
        assert db.held.launch_registered(hub.conn, "otter", token=token, node="mac", tmux_pane="%1",
                                         tmux_server="mac-srv", flavor="claude", agent_id="sess-1")
        hub.conn.execute("UPDATE launches SET registered_at=registered_at-0.1")
    mac.report(empty)
    status, why = mac.while_reporting(lambda: resume(client, "otter"), empty)
    assert (status, why) == (409, "otter is already running") and mac.spawned == ["%1"]


def test_a_remote_resume_is_possible_again_once_its_pane_is_gone(client, hub, mac):
    assert mac.while_reporting(lambda: resume(client, "otter"), {}) == (200, None)
    old = mac.table()
    mac.panes.clear()
    assert mac.while_reporting(lambda: resume(client, "otter"), old) == (200, None)
    assert mac.spawned == ["%1", "%2"]


def test_a_remote_machine_that_reports_nothing_new_proves_nothing(client, hub, mac, monkeypatch):
    mac.interval = 1.0
    began = time.monotonic()
    out = []
    t = threading.Thread(target=lambda: out.append(resume(client, "otter")))
    t.start()
    assert mac.asked.acquire(timeout=5)
    mac.report({})
    monkeypatch.setattr(mac, "_loop", type("Loop", (), {"call_soon_threadsafe": lambda *a: None})())
    mac.fence("connection lost")
    t.join(5)
    assert out[0][0] == 409 and "cannot be observed" in out[0][1] and mac.spawned == []
    assert time.monotonic() - began < 4  # it did not wait for a connection that is gone


def test_one_remote_look_serves_a_bulk_request_but_not_a_later_registration(client, hub, mac):
    db.register(hub.conn, "tapir", "%8", "sess-2", flavor="claude", tmux_server="mac-srv", node="mac")
    looks = []
    real = mac.snapshot_from_now
    mac.snapshot_from_now = lambda pane: looks.append(pane) or real(pane)
    r = mac.while_reporting(lambda: client.post("/recipients/retire", json={"user_ids": ["otter", "tapir"]}), {})
    assert r.json()["retired"] == ["otter", "tapir"] and len(looks) == 1
    db.register(hub.conn, "newt", "%7", "sess-3", flavor="claude", tmux_server="mac-srv", node="mac")
    mac.while_reporting(lambda: client.post("/recipients/retire", json={"user_ids": ["newt"]}), {})
    assert len(looks) == 2


@pytest.mark.parametrize("where", ["here", "mac"])
@pytest.mark.parametrize("act", ["stop", "retire", "bulk retire", "prune"])
def test_a_launch_that_may_still_start_is_not_called_stopped(client, hub, request, monkeypatch, where, act):
    """serval: the resumed pane shows bash while the shell starts up."""
    if where == "here":
        user, windows = request.getfixturevalue("stopped"), request.getfixturevalue("windows")
        assert resume(client, user) == (200, None)
        table = tmux.pane_table()
        monkeypatch.setattr(tmux, "pane_table", lambda: {**table, windows[0]: SHELL})
        run = lambda call: call()  # noqa: E731
    else:
        user, mac = "otter", request.getfixturevalue("mac")
        assert mac.while_reporting(lambda: resume(client, user), {}) == (200, None)
        mac.panes["%1"] = "bash"
        mac.report(mac.table())
        run = lambda call: mac.while_reporting(call, mac.table())  # noqa: E731
    r = run({"stop": lambda: client.post(f"/agents/{user}/stop"),
             "retire": lambda: client.post(f"/agents/{user}/retire"),
             "bulk retire": lambda: client.post("/recipients/retire", json={"user_ids": [user]}),
             "prune": lambda: client.post("/recipients/prune", json={"include_shells": True})}[act]).json()
    said = {"bulk retire": lambda: r["failures"][user], "prune": lambda: str(r["kept_offline"])}.get(
        act, lambda: r["detail"]["error"])()
    assert (user if act == "prune" else "may still run") in said, r
    assert db.get_recipient(hub.conn, user)["agent_id"] == "sess-1" and db.held.launch(hub.conn, user)


@pytest.fixture
def during_look(hub, monkeypatch):
    """during_look(act, snap): `act` runs after the second look was taken and before it is used."""
    def arrange(act=lambda: None, change=lambda snap: snap):
        look = hub.snapshot_since
        monkeypatch.setattr(hub, "snapshot_since", lambda *a: (change(look(*a)), act())[0])
    return arrange


@pytest.mark.parametrize("act", ["prune", "stop", "retire"])
def test_a_registration_during_the_second_look_is_kept(client, hub, stopped, during_look, act):
    """serval: it returned 200, and then prune removed it."""
    got = []
    during_look(lambda: got.append(client.post("/register", json={
        "tmux_pane": "0:2.0", "flavor": "claude", "agent_id": "sess-1"}).status_code))
    r = (client.post("/recipients/prune", json={"include_shells": True}) if act == "prune"
         else client.post(f"/agents/{stopped}/{act}"))
    assert got == [200] and db.get_recipient(hub.conn, stopped)["agent_id"] == "sess-1"
    if act == "prune":
        assert r.json()["removed"] == [] and stopped in r.json()["kept_offline"]
    else:
        assert r.status_code == 409 and "changed" in r.json()["detail"]["error"]


def test_prune_keeps_a_rex_agent_when_rex_stops_answering(client, hub, during_look, monkeypatch):
    """serval: gone on the first look, unknown on the second."""
    block = "rex:0b8f1a52-9c1e-4c55-8d5a-2f0c8d1f7a11"
    monkeypatch.setattr(nodes.rex, "is_block", lambda pane: str(pane).startswith("rex:"))
    db.register(hub.conn, "otter", block, "sess-1", flavor="claude", tmux_server="rex-srv",
                node=hub.fleet.local.name)
    during_look(change=lambda snap: replace(snap, rex_unavailable="Rex does not answer"))
    r = client.post("/recipients/prune", json={"include_shells": True}).json()
    assert r["removed"] == [] and "otter" in r["kept_offline"]


@pytest.mark.parametrize("force", [False, True])
def test_unregister_while_a_launch_may_run_needs_force(client, hub, stopped, windows, monkeypatch, force):
    assert resume(client, stopped) == (200, None)
    token = db.held.launch(hub.conn, stopped)["token"]
    table = tmux.pane_table()
    monkeypatch.setattr(tmux, "pane_table", lambda: {**table, windows[0]: SHELL})
    r = client.delete(f"/recipients/{stopped}", params={"force": force})
    if not force:
        assert r.status_code == 409 and "may still run" in r.json()["detail"]["error"]
        assert "--force" in r.json()["detail"]["error"] and db.get_recipient(hub.conn, stopped)
        return
    assert r.status_code == 200 and "new handle" in r.json()["warning"]
    # The late harness is another agent, and the next one with this handle is not held for it.
    late = client.post("/register", json={"tmux_pane": windows[0], "flavor": "claude", "agent_id": "sess-1",
                                          "launch": token}).json()["user_id"]
    assert late != stopped and db.held.launch(hub.conn, stopped) is None
    register(client, "0:0.0", name=stopped, flavor="claude", agent_id="sess-2")
    assert client.post("/owner/send", json={"recipient": stopped, "content": "hi"}).json()["status"] == "delivered"


def test_unregister_keeps_a_harness_that_registers_while_it_looks(client, hub, stopped, windows, during_look):
    """serval: the launch registered with its token during the wait, and was then removed."""
    assert resume(client, stopped) == (200, None)
    token, got = db.held.launch(hub.conn, stopped)["token"], []
    during_look(lambda: got.append(client.post("/register", json={
        "tmux_pane": windows[0], "flavor": "claude", "agent_id": "sess-1", "launch": token}).json()["user_id"]))
    r = client.delete(f"/recipients/{stopped}")
    assert got == [stopped] and r.status_code == 409 and "changed meanwhile" in r.json()["detail"]["error"]
    assert db.get_recipient(hub.conn, stopped) and db.held.launch(hub.conn, stopped)["state"] == "registered"
    # Without a change meanwhile, a registered agent can be removed as before.
    assert client.delete(f"/recipients/{stopped}").json() == {"ok": True, "user_id": stopped}


def test_a_forced_unregister_warns_whatever_the_last_report_shows(client, hub, mac):
    """serval: a late report without the new pane took the warning away."""
    assert mac.while_reporting(lambda: resume(client, "otter"), {}) == (200, None)
    mac.report({})
    r = client.delete("/recipients/otter", params={"force": True})  # nothing reports: it must not wait
    assert r.status_code == 200 and "may still run" in r.json()["warning"] and mac.panes == {"%1": "claude"}


CLAIMS = pytest.mark.parametrize("how", ["asks for the handle", "names its session"])


def claim(client, user, how, pane="0:0.0", **more):
    """Another pane's registration, for the handle or with the agent's session."""
    return client.post("/register", json={"tmux_pane": pane, "flavor": "claude", **more, **(
        {"requested_user": user, "agent_id": "sess-2"} if how == "asks for the handle" else {"agent_id": "sess-1"})})


def assert_not_taken(hub, user, how, got, pane):
    row = db.get_recipient(hub.conn, user)
    assert (row["tmux_pane"], row["agent_id"]) == (pane, "sess-1"), got.text
    if how == "asks for the handle":
        assert got.status_code == 409 and not got.json()["detail"].get("retry"), got.text
    else:  # a copy of a live agent's session is its own agent
        assert got.status_code == 200 and got.json()["user_id"] != user


@CLAIMS
def test_a_registration_that_waited_is_refused_when_the_agent_came_back(client, hub, stopped, windows, monkeypatch, how):
    """serval: the resume made a pane that was not in the request's pane table."""
    paused, did = hub.input_paused, []

    def first_resume(*handles):
        if not did:
            did.append(True)
            did.append(resume(client, stopped))
        return paused(*handles)

    monkeypatch.setattr(hub, "input_paused", first_resume)
    got = claim(client, stopped, how)
    assert did == [True, (200, None)] and got.status_code == 409 and got.json()["detail"]["retry"] is True
    assert db.get_recipient(hub.conn, stopped)["tmux_pane"] == windows[0]
    # The new request that the client makes then sees the new pane.
    assert_not_taken(hub, stopped, how, claim(client, stopped, how), windows[0])


@CLAIMS
def test_a_registration_that_waited_is_refused_when_a_launch_began(client, hub, stopped, monkeypatch, how):
    """A restart leaves the row as it was: only its launch record is new."""
    paused = hub.input_paused
    monkeypatch.setattr(hub, "input_paused", lambda *h: (
        begin(hub, stopped) if not db.held.launch(hub.conn, stopped) else None, paused(*h))[1])
    got = claim(client, stopped, how)
    assert got.status_code == 409 and got.json()["detail"]["retry"] is True
    assert db.get_recipient(hub.conn, stopped)["tmux_pane"] == "0:2.0"


@CLAIMS
def test_a_launch_behind_a_slow_shell_keeps_its_agent(client, hub, stopped, windows, monkeypatch, how):
    """serval: the new pane still shows a shell, so the agent looks offline."""
    assert resume(client, stopped) == (200, None)
    table = tmux.pane_table()
    table[windows[0]]["command"] = "bash"
    monkeypatch.setattr(tmux, "pane_table", lambda: table)
    assert not hub.is_alive(stopped)
    assert_not_taken(hub, stopped, how, claim(client, stopped, how), windows[0])
    # The launched harness itself still registers.
    token = db.held.launch(hub.conn, stopped)["token"]
    r = client.post("/register", json={"tmux_pane": windows[0], "flavor": "claude", "agent_id": "sess-1", "launch": token})
    assert r.json()["user_id"] == stopped and db.held.launch(hub.conn, stopped)["state"] == "registered"


@CLAIMS
def test_a_remote_report_older_than_the_launch_does_not_free_the_handle(client, hub, mac, how):
    empty = mac.table()
    assert mac.while_reporting(lambda: resume(client, "otter"), empty) == (200, None)
    mac.report(empty)
    assert not hub.is_alive("otter")
    got = mac.while_reporting(lambda: claim(client, "otter", how, "%9", node="mac"), empty)
    assert_not_taken(hub, "otter", how, got, "%1")


def send(client, user, text):
    r = client.post("/owner/send", json={"recipient": user, "content": text})
    return r.json()["message_id"], r.json()["status"]


@CLAIMS
@pytest.mark.parametrize("over", ["its window is gone", "its pane is a shell again", "its remote window is gone"])
def test_the_handle_is_free_again_once_the_launch_is_over(client, hub, request, monkeypatch, how, over):
    """serval: the old launch still held every message to the new agent."""
    where, pane = {}, "0:0.0"
    if over == "its remote window is gone":
        user, mac = "otter", request.getfixturevalue("mac")
        assert mac.while_reporting(lambda: resume(client, user), {}) == (200, None)
        mac.panes = {"%9": "claude"}
        mac.report(mac.table())
        where, pane = {"node": "mac"}, "%9"
    else:
        user, windows = request.getfixturevalue("stopped"), request.getfixturevalue("windows")
        if over == "its window is gone":
            assert resume(client, user) == (200, None)
            windows.clear()
        else:
            db.held.mark_respawned(hub.conn, begin(hub, user).token, confirmed=True)
            monkeypatch.setattr(occupant, "launch_ended", lambda *a: True)
    earlier, status = send(client, user, "for the earlier agent")
    assert status == "held"
    if where:
        got = mac.while_reporting(lambda: claim(client, user, how, pane, **where), mac.table())
    else:
        got = claim(client, user, how, pane)
    assert got.status_code == 200 and got.json()["user_id"] == user
    assert db.get_recipient(hub.conn, user)["tmux_pane"] == pane and db.held.launch(hub.conn, user) is None
    if where:
        mac.report(mac.table())  # it is online
    new, status = send(client, user, "for the new agent")
    assert status != "held", db.get_message(hub.conn, new)["held_reason"]
    assert db.get_message(hub.conn, new)["typed_at"]
    kept = db.get_message(hub.conn, earlier)
    assert kept["status"] == "failed" and not kept["typed_at"], kept
    assert "another agent" in kept["delivery_error"], kept["delivery_error"]


@CLAIMS
def test_the_handle_is_free_after_a_launch_that_is_known_to_have_failed(client, hub, stopped, monkeypatch, how):
    monkeypatch.setattr(tmux, "spawn_window", lambda **k: (None, "no space for a new window"))
    assert resume(client, stopped)[0] == 500 and db.held.launch(hub.conn, stopped) is None
    assert claim(client, stopped, how).json()["user_id"] == stopped


def test_an_agent_can_rename_itself_from_its_own_pane_while_its_launch_is_pending(client, hub, stopped, windows):
    assert resume(client, stopped) == (200, None)
    r = client.post("/register", json={
        "tmux_pane": windows[0], "flavor": "claude", "agent_id": "sess-1", "requested_user": "newname"})
    assert r.status_code == 200 and r.json()["user_id"] == "newname" and db.get_recipient(hub.conn, stopped) is None


@pytest.mark.parametrize("session, status", [("sess-1", 200), ("sess-2", 409)])
def test_a_launch_in_an_unknown_window_leaves_the_agent_to_its_own_session(client, hub, stopped, session, status):
    """Its hint says to start the session by hand. Another session, even in the old pane, is not it."""
    begin(hub, stopped, "resume", pane=db.held.NEW_PANE)
    r = client.post("/register", json={"tmux_pane": "0:2.0", "flavor": "claude", "agent_id": session})
    assert r.status_code == status and db.get_recipient(hub.conn, stopped)["agent_id"] == "sess-1"
    if status == 200:
        elsewhere = client.post("/register", json={"tmux_pane": "0:0.0", "flavor": "claude", "agent_id": session})
        assert elsewhere.json()["user_id"] == stopped
        assert send(client, stopped, "hello")[1] == "held"  # nothing proves that the launch is over


@pytest.mark.parametrize("asks", [True, False])
def test_a_launch_in_an_unknown_window_is_not_given_to_a_claim_that_names_no_session(client, hub, stopped, asks):
    begin(hub, stopped, "resume", pane=db.held.NEW_PANE)
    body = {"tmux_pane": "0:0.0", "requested_user": stopped} if asks else {"tmux_pane": "0:2.0", "flavor": "claude"}
    r = client.post("/register", json={"flavor": "claude", **body})
    row = db.get_recipient(hub.conn, stopped)
    assert (row["tmux_pane"], row["agent_id"]) == ("0:2.0", "sess-1"), r.text
    assert r.status_code == (409 if asks else 200)  # from its own pane it is the agent as registered


@pytest.mark.parametrize("kind", ["restart", "resume"])
@pytest.mark.parametrize("other", [{"agent_id": "sess-2"}, {"flavor": "pi", "agent_id": "pi-1"}, {"flavor": "pi"}])
def test_another_harness_in_the_launched_pane_does_not_take_a_pending_agent(
        client, hub, stopped, windows, monkeypatch, kind, other):
    """serval, for a switch: a late hook of the old harness made the held messages fail."""
    if kind == "resume":
        assert resume(client, stopped) == (200, None)
    else:
        db.held.mark_respawned(hub.conn, begin(hub, stopped).token)
    launch = db.held.launch(hub.conn, stopped)
    held, status = send(client, stopped, "keep me")
    r = client.post("/register", json={"tmux_pane": launch["tmux_pane"], "flavor": "claude", **other})
    assert status == "held" and r.status_code == 409 and "may still run" in r.json()["detail"]["error"]
    r = client.post("/register", json={"tmux_pane": launch["tmux_pane"], "flavor": "claude", "agent_id": "sess-1",
                                       "launch": launch["token"]})
    assert r.json()["user_id"] == stopped
    if kind == "restart":
        in_front(monkeypatch, "0:2.0", "claude")
        tmux.respawn_pane("0:2.0")
    hub.drain(stopped)
    assert db.get_message(hub.conn, held)["status"] == "delivered", db.get_message(hub.conn, held)["held_reason"]


def test_unregister_needs_no_force_when_nothing_is_pending(client, hub, stopped):
    r = client.delete(f"/recipients/{stopped}")
    assert r.json() == {"ok": True, "user_id": stopped}
    assert client.delete(f"/recipients/{stopped}").status_code == 404


def test_no_other_session_takes_the_agent_while_it_is_resumed(client, hub, stopped, windows, monkeypatch):
    """serval: another session registers from the old shell pane, with no
    handle asked for. The new pane ran sess-1, but the row named the other."""
    spawn, got = tmux.spawn_window, {}

    def during(**kwargs):
        made = spawn(**kwargs)
        token = db.held.launch(hub.conn, stopped)["token"]
        for what, body in {
            "another session": {"tmux_pane": "0:2.0", "agent_id": "other-session"},
            "another harness": {"tmux_pane": "0:2.0", "flavor": "pi"},
            "its session elsewhere": {"tmux_pane": "0:0.0", "agent_id": "sess-1"},
            "a wrong token": {"tmux_pane": windows[0], "agent_id": "sess-1", "launch": "0" * 32},
            "the same": {"tmux_pane": "0:2.0", "agent_id": "sess-1"},
            "the launched harness": {"tmux_pane": windows[0], "agent_id": "sess-1", "launch": token},
        }.items():
            got[what] = client.post("/register", json={"flavor": "claude", **body})
        return made

    monkeypatch.setattr(tmux, "spawn_window", during)
    assert resume(client, stopped) == (200, None)
    assert {k: r.status_code for k, r in got.items()} == {
        "another session": 409, "another harness": 409, "its session elsewhere": 409, "a wrong token": 409,
        "the same": 200, "the launched harness": 200}
    row = db.get_recipient(hub.conn, stopped)
    assert (row["agent_id"], row["tmux_pane"]) == ("sess-1", windows[0])
    assert db.held.launch(hub.conn, stopped)["state"] == "registered"


def test_another_agent_does_not_take_the_pane_of_one_being_replaced(client, hub, restarting, monkeypatch):
    other, got = register(client, "0:2.0", flavor="claude", agent_id="sess-2"), []
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 0.0)
    restarting(lambda: got.append(client.post("/register", json={
        "tmux_pane": "0:1.0", "flavor": "claude", "agent_id": "sess-2"})))
    assert got[0].status_code == 409 and db.get_recipient(hub.conn, other)["tmux_pane"] == "0:2.0"
    assert db.get_recipient(hub.conn, restarting.user) is not None


def test_a_token_names_one_row_in_one_read(hub, stopped):
    """serval: a replacement between two reads gave the old token's reader the new launch."""
    old = begin(hub, stopped)
    reads = []

    class Conn:
        def execute(self, sql, *args):
            rows = hub.conn.execute(sql, *args)
            if not reads:
                begin(hub, stopped)
            reads.append(sql)
            return rows

    found = db.held.launch_with(Conn(), old.token)
    assert len(reads) == 1 and (found is None or found["token"] == old.token)


@pytest.fixture
def restarting(client, hub, monkeypatch, tmp_path):
    """restart(during=None, wait=...) of a live agent; `during` runs in the respawn."""
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    db.set_cwd(hub.conn, user, str(tmp_path))
    table = tmux.pane_table()
    panes = {**table, "0:1.0": {**table["0:1.0"], "cwd": str(tmp_path)}}
    monkeypatch.setattr(tmux, "pane_table", lambda: panes)
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 5.0)

    def restart(during=None):
        monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: ((during() if during else None), (True, None))[1])
        return client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False}).json()

    restart.user, restart.panes = user, panes
    return restart


def test_nothing_else_replaces_stops_or_renames_an_agent_while_its_pane_is_replaced(client, hub, restarting, monkeypatch):
    user, got = restarting.user, {}
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 0.0)

    def during():
        for what in ("stop", "retire", "resume"):
            got[what] = client.post(f"/agents/{user}/{what}")
        got["unregister"] = client.delete(f"/recipients/{user}")
        got["rename"] = client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "claude", "agent_id": "sess-1",
                                                       "requested_user": "newname"})
        got["claim"] = client.post("/register", json={"tmux_pane": "0:0.0", "flavor": "claude",
                                                      "requested_user": user})
        # The launched harness must still be able to register.
        got["plain"] = client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "claude", "agent_id": "sess-1"})

    restarting(during)
    assert got.pop("plain").status_code == 200
    # An alive handle is refused before the fence is asked.
    assert "already taken" in got.pop("claim").json()["detail"]["error"]
    assert {k: r.status_code for k, r in got.items()} == dict.fromkeys(got, 409)
    assert all("already in progress" in r.json()["detail"]["error"] for r in got.values())
    assert client._kills == [] and db.get_recipient(hub.conn, user)["agent_id"] == "sess-1"
    assert user not in hub.restarting


def test_an_offline_handle_cannot_be_claimed_while_it_is_resumed(client, hub, stopped, windows, monkeypatch):
    spawn, got = tmux.spawn_window, []
    monkeypatch.setattr(tmux, "spawn_window", lambda **k: (got.append(client.post("/register", json={
        "tmux_pane": "0:0.0", "flavor": "claude", "requested_user": stopped})), spawn(**k))[1])
    assert resume(client, stopped) == (200, None)
    assert got[0].status_code == 409 and "already in progress" in got[0].json()["detail"]["error"]


def test_prune_keeps_an_agent_that_is_being_resumed(client, hub, windows, monkeypatch, tmp_path):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    db.set_cwd(hub.conn, user, str(tmp_path))
    table = {k: v for k, v in tmux.pane_table().items() if k != "0:1.0"}
    monkeypatch.setattr(tmux, "pane_table", lambda: table)
    spawn, got = tmux.spawn_window, []
    monkeypatch.setattr(tmux, "spawn_window",
                        lambda **k: (got.append(client.post("/recipients/prune", json={}).json()), spawn(**k))[1])
    assert resume(client, user) == (200, None)
    assert user in got[0]["kept_offline"] and user not in got[0]["removed"]


def _later(act):
    t = threading.Timer(0.6, act)
    t.start()
    return t


def test_a_restart_replaced_during_its_wait_says_superseded(client, hub, restarting, windows):
    """Stop, then resume, while the restart waits: the fence is already
    down. The new launch registers, and the old waiter must not claim it."""
    user, seen = restarting.user, {}

    def stop_and_resume():
        seen["stop"] = client.post(f"/agents/{user}/stop").status_code
        del restarting.panes["0:1.0"]
        seen["resume"] = resume(client, user)
        token = db.held.launch(hub.conn, user)["token"]
        register(client, windows[0], flavor="claude", agent_id="sess-1", launch=token)
        seen["state"] = db.held.launch(hub.conn, user)["state"]

    t = _later(stop_and_resume)
    result = restarting()
    t.join(5)
    assert seen == {"stop": 200, "resume": (200, None), "state": "registered"}
    assert (result["ok"], result["status"]) == (False, "superseded")


def test_a_restart_whose_record_was_deleted_and_made_again_says_superseded(client, hub, restarting):
    """The generation starts at 1 again; the token does not come back."""
    user, seen = restarting.user, []

    def remake():
        old = db.held.launch(hub.conn, user)
        db.held.drop_launch(hub.conn, old["token"])
        new = begin(hub, user)
        seen.append((old["generation"], new.generation))
        register(client, "0:1.0", flavor="claude", agent_id="sess-1", launch=new.token)
        # What the old operation knows no longer changes anything.
        db.held.mark_respawned(hub.conn, old["token"], confirmed=False, tmux_pane="elsewhere")
        db.held.drop_launch(hub.conn, old["token"])
        now = db.held.launch(hub.conn, user)
        assert (now["token"], now["respawned"], now["tmux_pane"]) == (new.token, 1, "0:1.0")
        seen.append("unchanged")

    t = _later(remake)
    result = restarting()
    t.join(5)
    assert seen == [(1, 1), "unchanged"] and result["status"] == "superseded"


def test_a_launch_replaced_during_the_last_look_at_the_screen_is_not_reported(client, hub, restarting, monkeypatch):
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 0.0)
    monkeypatch.setattr(hub, "blocking_prompt_error", lambda node, row: begin(hub, row["user_id"]) and "a login screen")
    assert restarting()["status"] == "superseded"


def test_a_restart_still_reports_success_after_a_rename(client, hub, restarting):
    def rename():
        register(client, "0:1.0", name="newname", flavor="claude", agent_id="sess-1",
                 launch=db.held.launch(hub.conn, restarting.user)["token"])

    t = _later(rename)
    result = restarting()
    t.join(5)
    assert result["status"] == "restarted" and db.held.launch(hub.conn, "newname")["state"] == "registered"


@pytest.mark.parametrize("fail, status", [(RuntimeError("lost"), None), (tmux.Uncertain("timed out"), "unknown")])
def test_a_respawn_without_an_answer_keeps_its_record(client, hub, restarting, fail, status):
    def during():
        raise fail

    if status:
        assert restarting(during)["status"] == status
    else:
        with pytest.raises(RuntimeError):
            restarting(during)
    launch = db.held.launch(hub.conn, restarting.user)
    assert (launch["state"], launch["respawned"]) == ("launching", 2) and restarting.user not in hub.restarting
