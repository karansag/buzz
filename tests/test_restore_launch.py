"""`buzz restore` asks the hub for a launch before it types one."""
# ruff: noqa: F811
import shutil
import subprocess
import threading
from contextlib import suppress

import pytest
from fastapi.testclient import TestClient

from agent_swarm import client as cli
from agent_swarm import config, db, names, occupant, restore, server, tmux
from agent_swarm.routes import agents as agents_routes
from helpers import register
from test_restore import isolated_tmux, pane_command, wait_until  # noqa: F401
from test_transition import begin, hub, mac, resume, send, stopped, windows  # noqa: F401

AGENT = {"handle": "otter", "flavor": "claude", "agent_id": "sess-1"}


def ask(client, pane="0:2.0", session="sess-1", **more):
    r = client.post("/recipients/restoring/launch", json={
        "agent_id": session, "flavor": "claude", "tmux_pane": pane, **more})
    return r.json()["launch"] if r.status_code == 200 else (r.status_code, r.json()["detail"]["error"])


def ended(client, token):
    r = client.post("/recipients/restoring/ended", json={"launch": token})
    assert r.status_code == 200, r.text
    return r.json()["ended"]


def shows(monkeypatch, pane, command):
    table = tmux.pane_table
    monkeypatch.setattr(tmux, "pane_table", lambda: {
        **table(), pane: {"label": pane, "command": command, "title": ""}})


@pytest.fixture
def through_hub(client, fake_hub):
    """The CLI talks to the test hub."""
    fake_hub.handler = lambda method, path, kw: (
        lambda r: (r.status_code, r.json()))(client.request(method, path, json=kw.get("json")))
    return fake_hub


# ---------- the hub's side ----------


@pytest.mark.parametrize("pane", ["0:2.0", "0:0.0"])
def test_messages_wait_for_the_restored_harness(client, hub, stopped, through_hub, monkeypatch, pane):
    """In its own pane or another one. The CLI registers it: codex does so only at its first turn."""
    token = ask(client, pane)
    record = db.held.launch(hub.conn, stopped)
    assert (record["token"], record["kind"], record["tmux_pane"]) == (token, "restore", pane)
    message, status = send(client, stopped, "first")
    why = db.get_message(hub.conn, message)["held_reason"]
    assert status == "held" and "register after its restore" in why
    assert f"if it runs in pane {pane}, type any prompt there, or run `buzz register` from inside it" in why
    shows(monkeypatch, pane, "claude")
    assert cli._restore_register([])(pane, AGENT, token) is None
    hub.drain(stopped)
    assert db.get_recipient(hub.conn, stopped)["tmux_pane"] == pane
    assert db.held.launch(hub.conn, stopped)["state"] == "registered"
    assert db.get_message(hub.conn, message)["status"] == "delivered"
    assert [c[0] for c in client._calls] == [pane]


def test_a_restore_follows_the_rules_of_a_resume(client, hub, stopped, windows, monkeypatch):
    shows(monkeypatch, "0:2.0", "claude")
    assert ask(client) == (409, f"{stopped} is already running")
    shows(monkeypatch, "0:2.0", "bash")
    assert resume(client, stopped) == (200, None)
    shows(monkeypatch, windows[0], "bash")  # its shell is slow
    status, why = ask(client)
    assert status == 409 and "may still run" in why
    db.held.drop_launch(hub.conn, db.held.launch(hub.conn, stopped)["token"])
    token = ask(client)
    assert db.held.launch(hub.conn, stopped)["token"] == token
    # And a resume waits for the restore in the same way.
    status, why = resume(client, stopped)
    assert status == 409 and "may still run" in why
    status, why = ask(client)
    assert status == 409 and "may still run" in why


def test_a_restore_is_refused_while_the_agent_is_being_stopped_or_started(client, hub, stopped):
    with hub.transition(stopped):
        status, _ = ask(client)
    assert status == 409 and db.held.launch(hub.conn, stopped) is None


def test_a_restore_does_not_go_into_a_pane_where_another_agent_may_start(client, hub, stopped):
    other = register(client, "0:1.0", flavor="claude", agent_id="sess-9")
    begin(hub, other)
    status, why = ask(client, "0:1.0")
    assert status == 409 and other in why and db.held.launch(hub.conn, stopped) is None


def refused(got):
    return isinstance(got, tuple) and got[0] == 409 and "may still run" in got[1]


@pytest.mark.parametrize("first, then", [("sess-1", "sess-2"), ("sess-1", "new"), ("new", "sess-1"), ("new", "new-2")])
def test_one_shell_gets_one_restore(client, hub, stopped, monkeypatch, first, then):
    """serval: both got a token for the same third shell. Known and unknown sessions alike."""
    register(client, "0:1.0", flavor="claude", agent_id="sess-2")
    shows(monkeypatch, "0:1.0", "bash")
    shows(monkeypatch, "0:9.0", "bash")
    token = ask(client, "0:9.0", session=first)
    assert isinstance(token, str)
    assert refused(ask(client, "0:9.0", session=then))
    ended(client, token)
    assert isinstance(ask(client, "0:9.0", session=then), str)


def test_restores_at_the_same_moment_take_one_shell_once(client, hub, stopped, monkeypatch):
    register(client, "0:1.0", flavor="claude", agent_id="sess-2")
    shows(monkeypatch, "0:1.0", "bash")
    pending, together, got = db.held.pending, threading.Barrier(2, timeout=0.5), []

    def slow(conn):
        rows = pending(conn)
        with suppress(threading.BrokenBarrierError):
            together.wait()  # both have read before either writes, unless a lock keeps them apart
        return rows

    monkeypatch.setattr(db.held, "pending", slow)
    threads = [threading.Thread(target=lambda s=s: got.append(ask(client, "0:0.0", session=s)))
               for s in ("sess-1", "sess-2")]
    [t.start() for t in threads], [t.join(20) for t in threads]
    assert sorted(refused(g) for g in got) == [False, True], got


def test_an_unknown_session_becomes_a_stopped_agent_that_takes_no_pane(client, hub, tmp_path):
    holder = register(client, "0:0.0", flavor="claude", agent_id="sess-9")
    before = {r["user_id"] for r in db.list_recipients(hub.conn)}
    token = ask(client, "0:0.0", session="new", model="opus", cwd=str(tmp_path))
    [added] = {r["user_id"] for r in db.list_recipients(hub.conn)} - before
    row = db.get_recipient(hub.conn, added)
    assert (row["agent_id"], row["flavor"], row["model"], row["cwd"]) == ("new", "claude", "opus", str(tmp_path))
    assert not hub.is_alive(added) and db.get_recipient(hub.conn, holder)["tmux_pane"] == "0:0.0"
    assert db.held.launch(hub.conn, added)["token"] == token
    message, status = send(client, added, "first")
    assert status == "held"
    r = client.post("/register", json={"tmux_pane": "0:0.0", "flavor": "claude", "agent_id": "new", "launch": token})
    assert r.json()["user_id"] == added and db.get_recipient(hub.conn, added)["tmux_pane"] == "0:0.0"
    hub.drain(added)
    assert db.get_message(hub.conn, message)["status"] == "delivered"


@pytest.mark.parametrize("late", [None, "0:9.0", "0:1.0"])
def test_an_unknown_session_starts_once(client, hub, monkeypatch, tmp_path, windows, late):
    """serval: a late registration without the token, in the launched shell or
    another one, freed the session for a second restore or a resume. A new
    hub on the same database forgot it."""
    shows(monkeypatch, "0:9.0", "bash")
    assert isinstance(ask(client, "0:9.0", session="new", cwd=str(tmp_path)), str)
    user = db.lookup_user_by_agent_id(hub.conn, "new")
    if late:
        r = client.post("/register", json={"tmux_pane": late, "flavor": "claude", "agent_id": "new"})
        assert r.status_code == 200 and (r.json()["user_id"] == user) == (late == "0:9.0")
    assert db.held.launch(hub.conn, user)["state"] == "launching"
    assert refused(ask(client, "0:2.0", session="new"))
    assert refused(resume(client, user)) and not windows
    again = TestClient(server.create_app(hub.db_path, monitor=False), client=("127.0.0.1", 50000))
    assert refused(ask(again, "0:2.0", session="new"))


def test_an_unknown_session_is_free_again_when_its_pane_is_gone(client, hub, monkeypatch):
    table = tmux.pane_table()
    shows(monkeypatch, "0:9.0", "bash")
    assert isinstance(ask(client, "0:9.0", session="new"), str)
    monkeypatch.setattr(tmux, "pane_table", lambda: table)
    assert isinstance(ask(client, "0:1.0", session="new"), str)


@pytest.mark.parametrize("ended_first", [False, True])
def test_nothing_reads_types_into_or_prunes_a_pane_that_is_not_there_yet(client, hub, monkeypatch, ended_first):
    token = ask(client, session="new")
    if ended_first:
        ended(client, token)
    user = db.lookup_user_by_agent_id(hub.conn, "new")
    pane = db.get_recipient(hub.conn, user)["tmux_pane"]
    assert pane not in tmux.pane_table()
    for name in ("capture_pane", "deliver", "send_key", "kill_pane", "respawn_pane"):
        monkeypatch.setattr(tmux, name, lambda *a, **k: pytest.fail(f"tmux was used: {a}"))
    assert send(client, user, "first")[1] != "delivered"
    for body in ({"text": "hello"}, {"key": "Enter"}):
        assert client.post(f"/agents/{user}/terminal", json=body).status_code == 409
    client.post(f"/agents/{user}/stop")
    client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False})
    hub.drain(user)
    client.post("/recipients/prune", json={})
    assert db.get_recipient(hub.conn, user)
    client.post("/recipients/prune", json={"include_shells": True})
    assert bool(db.get_recipient(hub.conn, user)) == (not ended_first)  # its launch may still run


def test_tmux_never_takes_the_placeholder_for_another_pane(client, hub, isolated_tmux):
    ask(client, session="new")
    user = db.lookup_user_by_agent_id(hub.conn, "new")
    pane = db.get_recipient(hub.conn, user)["tmux_pane"]
    for session in ("restored", "%restored", pane):
        isolated_tmux("new-session", "-d", "-s", session, "-n", user)
    with pytest.raises(subprocess.CalledProcessError):
        isolated_tmux("capture-pane", "-p", "-t", pane)


def test_a_retired_session_is_refused(client, hub):
    other = register(client, "0:1.0", flavor="claude", agent_id="new")
    assert client.post(f"/agents/{other}/retire").status_code == 200
    status, why = ask(client, "0:1.0", session="new")
    assert status == 409 and "retired" in why and db.lookup_user_by_agent_id(hub.conn, "new") is None


def test_a_refused_unknown_session_keeps_its_agent_for_the_next_try(client, hub):
    begin(hub, register(client, "0:1.0", flavor="claude", agent_id="sess-9"))
    assert refused(ask(client, "0:1.0", session="new"))
    user, rows = db.lookup_user_by_agent_id(hub.conn, "new"), len(db.list_recipients(hub.conn))
    assert not hub.is_alive(user) and db.held.launch(hub.conn, user) is None
    assert isinstance(ask(client, "0:2.0", session="new"), str)
    assert db.lookup_user_by_agent_id(hub.conn, "new") == user and len(db.list_recipients(hub.conn)) == rows


def test_a_refused_restore_leaves_the_launch_of_the_one_that_won(client, hub, monkeypatch):
    """serval: A added the agent, B restored it, and A's refusal deleted B's launch."""
    transition, won = hub.transition, []

    def b_first(user_id):
        if not won:
            won.append(None)
            won[0] = ask(client, "0:2.0", session="new")
        return transition(user_id)

    monkeypatch.setattr(hub, "transition", b_first)
    assert refused(ask(client, "0:0.0", session="new"))
    user = db.lookup_user_by_agent_id(hub.conn, "new")
    assert db.held.launch(hub.conn, user)["token"] == won[0]
    assert refused(ask(client, "0:0.0", session="new"))


@pytest.mark.parametrize("meanwhile", ["registers", "is retired", "is a switch's target", "handle is taken"])
def test_what_happens_while_a_handle_is_picked_is_seen(client, hub, stopped, monkeypatch, meanwhile):
    """serval: a live agent registered with the session, and the placeholder removed it."""
    pick, live = names.pick_unused, []

    def slow(conn):
        name = pick(conn)
        if not live:
            live.append(None)
            if meanwhile == "is a switch's target":
                begin(hub, stopped, "switch")
                hub.conn.execute("UPDATE launches SET expected_session='new'")
                hub.conn.commit()
            else:
                more = {"requested_user": name} if meanwhile == "handle is taken" else {"agent_id": "new"}
                live[0] = register(client, "0:0.0", flavor="claude", **more)
            if meanwhile == "is retired":
                assert client.post(f"/agents/{live[0]}/retire").status_code == 200
        return name

    monkeypatch.setattr(names, "pick_unused", slow)
    got = ask(client, "0:2.0", session="new")
    if meanwhile == "handle is taken":
        assert isinstance(got, str) and db.lookup_user_by_agent_id(hub.conn, "new") != live[0]
    else:
        assert got[0] == 409
    if meanwhile in ("registers", "handle is taken"):
        assert db.get_recipient(hub.conn, live[0])["tmux_pane"] == "0:0.0" and hub.is_alive(live[0])


def test_the_target_session_of_a_switch_is_taken_before_the_row_names_it(client, hub, stopped):
    other = register(client, "0:1.0", flavor="claude", agent_id="sess-9")
    row = db.get_recipient(hub.conn, other)
    db.held.begin_launch(hub.conn, other, "switch", node=row["node"], tmux_pane="0:1.0", tmux_server=row["tmux_server"],
                         flavor="pi", expected_session="pi-1")
    got = ask(client, "0:0.0", session="pi-1")
    assert refused(got) and other in got[1]


@pytest.mark.parametrize("kind", ["switch", "restart", "resume"])
def test_only_a_restore_can_be_ended(client, hub, stopped, kind):
    """serval: the token of a switch dropped the switch."""
    token = begin(hub, stopped, kind).token
    assert ended(client, token) is False and db.held.launch(hub.conn, stopped)["token"] == token


def test_a_registration_just_before_the_drop_is_kept(client, hub, stopped, monkeypatch):
    token, drop = ask(client), db.held.drop_restore

    def late(*args):
        assert client.post("/register", json={"tmux_pane": "0:2.0", "flavor": "claude", "agent_id": "sess-1",
                                              "launch": token}).status_code == 200
        return drop(*args)

    monkeypatch.setattr(db.held, "drop_restore", late)
    assert ended(client, token) is False and db.held.launch(hub.conn, stopped)["state"] == "registered"


def test_a_launch_that_was_never_run_is_dropped_but_a_registered_one_is_kept(client, hub, stopped):
    token = ask(client)
    assert ended(client, token) is True
    assert db.held.launch(hub.conn, stopped) is None
    token = ask(client)
    assert client.post("/register", json={"tmux_pane": "0:2.0", "flavor": "claude", "agent_id": "sess-1",
                                          "launch": token}).status_code == 200
    assert ended(client, token) is False
    assert db.held.launch(hub.conn, stopped)["state"] == "registered"


def test_a_machine_restores_only_its_own_agents(client, hub, request):
    token = client.post("/nodes/mac/token").json()["token"]
    request.getfixturevalue("mac")
    here = register(client, "0:2.0", flavor="claude", agent_id="sess-here")
    db.register(hub.conn, "vole", "%5", "sess-v", flavor="claude", tmux_server="mac-srv", node="mac")
    node = TestClient(client.app, headers={"Authorization": f"Bearer {token}"})
    r = node.post("/recipients/restoring/launch", json={
        "agent_id": "sess-here", "flavor": "claude", "tmux_pane": "%9", "node": "mac"})
    assert r.status_code == 403, r.text
    assert ask(client, session="sess-v")[0] == 409  # restored here, but it is mac's
    mine = ask(client, session="sess-here")
    assert node.post("/recipients/restoring/ended", json={"launch": mine}).status_code == 403
    r = node.post("/recipients/restoring/ended", json={"launch": mine, "node": "mac"})
    assert r.json()["ended"] is False
    assert db.held.launch(hub.conn, here)["token"] == mine


def test_a_remote_restore_needs_a_look_from_after_the_last_launch(client, hub, mac):
    assert mac.while_reporting(lambda: resume(client, "otter"), {}) == (200, None)
    old = {}  # read before the resume made its window
    status, why = mac.while_reporting(lambda: ask(client, "%9", node="mac"), old)
    assert status == 409 and why == "otter is already running"
    mac.panes.clear()
    token = mac.while_reporting(lambda: ask(client, "%9", node="mac"), {"%1": {"label": "a", "command": "claude",
                                                                              "title": ""}})
    assert db.held.launch(hub.conn, "otter")["token"] == token


def test_after_a_restore_that_died_the_hinted_restart_releases_the_messages(client, hub, stopped, monkeypatch):
    """`buzz restore` got its launch and died before it typed. The owner
    starts the session by hand, and its own registration has no token."""
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 0.0)
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: (True, None))
    ask(client)
    message, status = send(client, stopped, "first")
    assert status == "held" and f"buzz restart {stopped} --apply" in db.get_message(hub.conn, message)["held_reason"]
    shows(monkeypatch, "0:2.0", "claude")
    by_hand = {"tmux_pane": "0:2.0", "flavor": "claude", "agent_id": "sess-1"}
    assert client.post("/register", json=by_hand).json()["user_id"] == stopped
    hub.drain(stopped)
    assert db.get_message(hub.conn, message)["status"] == "held"
    r = client.post(f"/agents/{stopped}/restart", json={"force": True, "dry_run": False})
    assert r.status_code == 200 and r.json()["status"] != "skipped", r.text
    record = db.held.launch(hub.conn, stopped)
    assert record["kind"] == "restart"
    assert client.post("/register", json={**by_hand, "launch": record["token"]}).status_code == 200
    hub.drain(stopped)
    assert db.get_message(hub.conn, message)["status"] == "delivered"


# ---------- the CLI's side, in a real tmux ----------


class Told:
    """What restore asks of the hub, and what was in the pane then."""

    def __init__(self, t, pane, answer="f" * 32):
        self.t, self.pane, self.answer, self.log = t, pane, answer, []

    def screen(self):
        return self.t("capture-pane", "-p", "-J", "-t", self.pane)

    def begin(self, pane, step):
        self.log.append(("begin", pane, "claude" in self.screen() or "LAUNCH" in self.screen()))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer

    def ended(self, token):
        self.log.append(("ended", token))

    def register(self, pane, agent, token, process):
        self.log.append(("register", pane, token))
        self.process = process

    def apply(self, step, **more):
        self.lines = []
        return restore.apply([step], 0, register=self.register, begin=self.begin, ended=self.ended,
                             log=self.lines.append, **{"settle": 1, **more})


@pytest.fixture
def told(isolated_tmux):
    t = isolated_tmux
    pane = t("new-session", "-d", "-P", "-F", "#{pane_id}", "-s", "work").strip()
    wait_until(lambda: pane_command(t, pane) == "sh", "the pane's shell")
    return Told(t, pane)


@pytest.fixture
def claude(tmp_path):
    """A program that shows as claude in its pane, and only sleeps."""
    return shutil.copy(shutil.which("sleep"), tmp_path / "claude")


def test_only_the_harness_gets_the_token_and_the_shell_stays_in_its_folder(told, tmp_path, claude):
    seen, after = tmp_path / "seen", tmp_path / "after"
    step = restore.Step("resume otter", target=told.pane, cwd=str(tmp_path), agent=AGENT,
                        launch=f"sh -c 'echo ${config.LAUNCH_ENV} > {seen}; exec {claude} 60'")
    assert told.apply(step).failed == 0, told.lines
    assert told.log == [("begin", told.pane, False), ("register", told.pane, "f" * 32)]
    assert told.process == occupant.read(told.pane, "claude")[0].key
    assert seen.read_text().strip() == "f" * 32
    told.t("send-keys", "-t", told.pane, "C-c")
    wait_until(lambda: pane_command(told.t, told.pane) == "sh", "the shell again")
    told.t("send-keys", "-t", told.pane, f'echo "$PWD [${config.LAUNCH_ENV}]" > {after}', "C-m")
    wait_until(lambda: after.exists() and after.read_text(), "the shell's answer")
    assert after.read_text().strip() == f"{tmp_path} []"
    assert "f" * 32 not in "".join(told.lines)


def test_another_claude_in_the_pane_is_not_vouched_for(told, claude):
    """serval: the launch ended, and another claude took the pane before the
    first look. It was registered with the launch's token and session."""
    launch = restore._type_launch

    def then_another(pane, *args):
        typed = launch(pane, *args)
        told.t("send-keys", "-t", pane, f"exec {claude} 60", "C-m")
        wait_until(lambda: pane_command(told.t, pane) == "claude", "another claude")
        return typed

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(restore, "_type_launch", then_another)
        outcome = told.apply(restore.Step("resume otter", target=told.pane, launch="true", agent=AGENT))
    assert outcome.unconfirmed == 1 and "1 not confirmed" in outcome.summary()
    assert told.log == [("begin", told.pane, False)]
    assert "not the one that was launched" in told.lines[-1] and "stay held" in told.lines[-1]
    assert "type any prompt in that pane, or run `buzz register` from inside it" in told.lines[-1]


def test_a_command_line_is_no_proof(monkeypatch):
    """macOS shows no environment, and joins the arguments: serval's prompt quoted the option."""
    argv = 'claude --append-system-prompt discuss --resume sess-1 here --resume sess-2'.split()
    # No process has pid 0, so nothing is read from /proc.
    monkeypatch.setattr(occupant, "read", lambda *a: (occupant.Occupant("0", "x", 1.0), None))
    monkeypatch.setattr(occupant.input_guard, "argv_of", lambda pid: (argv, False))
    process, why = occupant.of_launch("%1", "claude", "f" * 32)
    assert process is None and "cannot be read" in why


def test_nothing_is_typed_when_the_hub_refuses_the_launch(told):
    told.answer = ValueError("nothing was typed: it is already running")
    before = told.screen()
    outcome = told.apply(restore.Step("resume otter", target=told.pane, launch="echo claude", agent=AGENT))
    assert outcome.failed == 1 and "already running" in told.lines[0]
    assert told.screen() == before and told.log == [("begin", told.pane, False)]


@pytest.mark.parametrize("fails, over", [("-l", True), ("C-m", False)])
def test_a_launch_is_over_when_it_failed_before_enter_but_not_after(told, monkeypatch, fails, over):
    run = restore.subprocess.run

    def broken(argv, **kwargs):
        if argv[:2] == ["tmux", "send-keys"] and fails in argv:
            raise subprocess.TimeoutExpired(argv, 10)
        return run(argv, **kwargs)

    monkeypatch.setattr(restore.subprocess, "run", broken)
    outcome = told.apply(restore.Step("resume otter", target=told.pane, launch="echo claude", agent=AGENT))
    assert outcome.failed == 1 and (("ended", "f" * 32) in told.log) == over
    assert "f" * 32 not in "".join(told.lines)


def test_the_pane_is_looked_at_again_after_the_hub_answered(told):
    begin_ = told.begin

    def slow(pane, step):
        told.t("send-keys", "-t", told.pane, "exec sleep 60", "C-m")
        wait_until(lambda: pane_command(told.t, told.pane) == "sleep", "another program")
        return begin_(pane, step)

    told.begin = slow
    outcome = told.apply(restore.Step("resume otter", target=told.pane, launch="echo TYPED", agent=AGENT))
    assert outcome.failed == 1 and told.log[-1] == ("ended", "f" * 32) and "TYPED" not in told.screen()


@pytest.mark.parametrize("left_behind", [False, True])
def test_a_harness_that_ran_and_left_its_shell_ends_the_launch(told, claude, left_behind):
    """So the next try is not refused, unless a process of it still runs."""
    if not occupant.Path("/proc/self/environ").exists():
        pytest.skip("needs /proc")
    background = "sleep 60 & " if left_behind else ""
    step = restore.Step("resume otter", target=told.pane, agent=AGENT,
                        launch=f"sh -c '{background}exec {claude} 1.5'")
    assert told.apply(step, settle=20).failed == 1 and "started and exited" in told.lines[-1]
    assert (("ended", "f" * 32) in told.log) == (not left_behind)


def test_the_cli_types_nothing_when_it_cannot_ask_the_hub(told, fake_hub):
    fake_hub.handler = lambda *a: (409, {"detail": {"error": "otter is already running"}})
    told.begin = cli._restore_begin
    outcome = told.apply(restore.Step("resume otter", target=told.pane, launch="echo TYPED", agent=AGENT))
    assert outcome.failed == 1 and "otter is already running" in told.lines[0] and "TYPED" not in told.screen()
