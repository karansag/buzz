"""A switch or restart kills only the agent's own harness process, checked against
real processes in the test's own tmux server.

The pane runs tests/fixtures/fake_claude_tui.py under the name `claude`. No
switch or restart here reaches the respawn itself: it is recorded, so no real harness
is ever launched.
"""
import json
import os
import shlex
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from agent_swarm.routes import agents as agents_routes
from agent_swarm import activity, db, handoff, input_guard, occupant, server, tmux
from helpers import register, switch

FAKE = Path(__file__).parent / "fixtures" / "fake_claude_tui.py"


class Pane:
    """A registered, idle agent in a real pane, and a hub that can switch it."""

    def __init__(self, run, python, tmp_path):
        self.run, self.harness = run, f"{python} {FAKE} 'Fable 5.2'"
        self.id = self.tmux("new-session", "-d", "-P", "-F", "#{pane_id}", "-s", "t", "-x", "100", "-y", "24",
                            "-c", str(tmp_path), self.harness)
        self.wait("❯")
        app = server.create_app(tmp_path / "db.sqlite", monitor=False)
        self.client, self.hub = TestClient(app, client=("127.0.0.1", 50000)), app.state.hub
        self.user = None
        self.register()
        db.set_cwd(self.hub.conn, self.user, str(tmp_path))
        self.see_idle()

    def register(self, **fields):
        self.user = register(self.client, self.id, self.user, agent_id="switch-src", flavor="claude", **fields)

    def tmux(self, *args):
        return self.run(["tmux", *args], capture_output=True, text=True, check=True, timeout=10).stdout.strip()

    def wait(self, text):
        deadline = time.monotonic() + 5
        while text not in self.tmux("capture-pane", "-p", "-t", self.id):
            assert time.monotonic() < deadline, f"{text!r} never showed"
            time.sleep(0.05)

    def see_idle(self):
        """What the hub's monitor records for a screen that held still."""
        screen = activity.strip_colors(tmux.capture_pane(self.id, True)[0])
        self.hub.registry[self.user] = {"status": "idle", "hash": activity.snapshot_hash(screen)}

    def run_instead(self, command, showing=None):
        """Another program takes the pane: same id, server and folder."""
        self.tmux("respawn-pane", "-k", "-t", self.id, command)
        if showing:
            self.wait(showing)

    def type(self, text):
        self.tmux("send-keys", "-t", self.id, "-l", text)
        self.wait(text)

    def pid(self):
        return self.tmux("display-message", "-p", "-t", self.id, "#{pane_pid}")

    def key(self):
        """What a client in the pane sends as its harness process."""
        return occupant.process_key(int(self.pid()))

    def restart(self, **body):
        return self.client.post(f"/agents/{self.user}/restart", json={"dry_run": False, **body}).json()

    def switch(self, **body):
        return (self.client.post(f"/agents/{self.user}/switch", json={"to": "pi", **body}) if body.get("dry_run")
                else switch(self.client, self.user, **{"to": "pi", **body}))


@pytest.fixture
def pane(monkeypatch, tmp_path):
    if not shutil.which("tmux"):
        pytest.skip("tmux is not installed")
    monkeypatch.delenv("TMUX", raising=False)
    monkeypatch.delenv("TMUX_PANE", raising=False)
    sock = "occupant-test-" + uuid.uuid4().hex
    original = subprocess.run

    def run(argv, **kwargs):
        if argv[0] == "tmux":
            argv = ["tmux", "-L", sock, "-f", "/dev/null", *argv[1:]]
        return original(argv, **kwargs)

    monkeypatch.setattr(tmux.subprocess, "run", run)
    source = tmp_path / "claude-home" / "projects" / "work" / "switch-src.jsonl"
    source.parent.mkdir(parents=True)
    source.write_text('{"type":"user","message":{"role":"user","content":"remember 4417"}}\n')
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude-home"))
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "pi"))
    monkeypatch.setenv("AGENT_SWARM_HANDOFF_DIR", str(tmp_path / "handoffs"))
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 0.0)
    alias = tmp_path / "claude"
    alias.symlink_to(sys.executable)
    try:
        made = Pane(run, alias, tmp_path)
        made.killed = []

        def respawn(*args, **kwargs):
            """Recorded only. A switched-to harness registers at once, as the real one does."""
            made.killed.append(made.pid())
            launch = db.held.launch(made.hub.conn, made.user)
            if launch["kind"] == "switch":
                register(made.client, made.id, flavor=launch["flavor"], agent_id=launch["expected_session"],
                         launch=launch["token"])
            return True, None

        monkeypatch.setattr(tmux, "respawn_pane", respawn)
        yield made
    finally:
        run(["tmux", "kill-server"], capture_output=True)


def while_prepared(monkeypatch, change):
    """Run `change` after the plan and before the pane is replaced."""
    real = handoff.apply
    monkeypatch.setattr(handoff, "apply", lambda item, respawn, **options: (change(), real(item, respawn, **options))[1])


def test_an_idle_agent_switches_and_the_plan_says_what_buzz_cannot_check(pane):
    r = pane.switch(dry_run=True)
    assert r.status_code == 200, r.text
    assert "background jobs" in r.json()["plan"]["unchecked"]
    r = pane.switch()
    assert r.status_code == 200, r.text
    assert pane.killed == [pane.pid()]


@pytest.mark.parametrize("force", [False, True])
@pytest.mark.parametrize("other", ["another program", "another claude"])
def test_a_program_that_took_the_pane_is_not_killed(pane, monkeypatch, other, force):
    """serval: a sleep took the pane before the node's check, and was killed."""
    def swap():
        if other == "another program":
            pane.run_instead("sleep 60")
        else:
            pane.run_instead(pane.harness, "❯")

    before = pane.pid()
    while_prepared(monkeypatch, swap)
    r = pane.switch(force=force)
    assert r.status_code == 502 and pane.killed == [] and pane.pid() != before
    error = r.json()["detail"]["error"]
    # An idle look-alike gets past the screen checks: only its process tells.
    assert ("sleep is in front" if other == "another program" else "another claude process") in error
    row = db.get_recipient(pane.hub.conn, pane.user)
    assert row["flavor"] == "claude" and db.held.launch(pane.hub.conn, pane.user) is None


@pytest.mark.parametrize("body", [{"dry_run": True}, {}, {"force": True}])
def test_the_wrong_program_is_refused_before_anything_is_written(pane, tmp_path, body):
    pane.run_instead("sleep 60")
    r = pane.switch(**body)
    assert r.status_code == 409 and "sleep is in front" in r.json()["detail"]["error"]
    assert pane.killed == [] and not (tmp_path / "pi").exists()


@pytest.mark.parametrize("force", [False, True])
@pytest.mark.parametrize("bound", [False, True])
@pytest.mark.parametrize("args", ["", " --resume different-session"])
def test_a_harness_that_replaced_the_registered_one_is_refused(pane, args, bound, force):
    """serval: another session took the pane 0.35 s after the registration,
    before the plan, and was accepted."""
    if bound:
        pane.register(harness_process=pane.key())
        assert db.get_recipient(pane.hub.conn, pane.user)["harness_process"].startswith(f"{pane.pid()}:")
    pane.run_instead(pane.harness + args, "❯")
    pane.see_idle()
    r = pane.switch(force=force)
    assert r.status_code == 409 and "may be another conversation" in r.json()["detail"]["error"]
    assert pane.killed == []


def test_the_registered_process_keeps_its_pane_when_its_session_changed(pane):
    # Started with --resume old, then /clear: a new session, the same process.
    pane.run_instead(pane.harness + " --resume old-session", "❯")
    pane.see_idle()
    assert pane.switch().status_code == 409
    pane.register(harness_process=pane.key())
    assert pane.switch().status_code == 200


def test_a_late_registration_from_a_process_that_is_gone_does_not_vouch_for_the_next(pane):
    gone = pane.key()
    pane.run_instead(pane.harness, "❯")
    pane.see_idle()
    pane.register(harness_process=gone)  # arrives after the replacement started
    r = pane.switch(force=True)
    assert r.status_code == 409 and "not the process that registered" in r.json()["detail"]["error"]
    pane.register()  # a client that does not say its process clears the record
    assert db.get_recipient(pane.hub.conn, pane.user)["harness_process"] is None


@pytest.mark.parametrize("argv,ours", [
    (("agy", "--conversation", "sess-1", "--model", "m"), True),
    (("agy", "--conversation=sess-1"), True),
    (("agy", "--conversation", "sess-2"), False),
    (("agy", "-i", "continue --conversation sess-1"), False),
    ((), False),  # ps alone cannot tell arguments apart
])
@pytest.mark.parametrize("bound", [None, "1:1"])
def test_a_resumed_harness_is_known_by_the_session_on_its_command_line(argv, ours, bound):
    row = occupant.Expected("agy", "sess-1", 1000.0, bound, None, True)
    assert (occupant.unregistered(occupant.Occupant("5", "7", 9000.0, argv), row) is None) is ours


def test_an_older_process_that_resumes_another_session_is_refused():
    row = occupant.Expected("claude", "sess-1", 1000.0, None, None, True)
    found = occupant.Occupant("5", "7", 900.0, ("claude", "--resume", "sess-2"))
    assert "resumed session sess-2" in occupant.unregistered(found, row)


@pytest.mark.parametrize("when", ["before the plan", "while it is prepared"])
def test_a_visible_turn_is_refused_on_a_still_screen_unless_forced(pane, monkeypatch, when):
    """serval: a working screen that held still for 10 s read as idle."""
    from test_input_guard import WORKING_CLAUDE

    colored = "\n".join(["● done"] * 6 + [c for _, c in WORKING_CLAUDE])
    rows = ["● done"] * 6 + [r for r, _ in WORKING_CLAUDE]
    working = input_guard.View("claude", "1", ["claude"], rows, colored.split("\n"), (2, 9))

    def work():
        monkeypatch.setattr(tmux, "look", lambda pane: (working, None))
        monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False, **k: (colored, None))
        seen = {}
        for tick in range(6):
            activity.step(seen, [activity.Observation(pane.user, "claude", True, "\n".join(rows))], tick * 2.0, 2.0, 60)
        assert seen[pane.user]["status"] == "idle"
        pane.hub.registry[pane.user] = seen[pane.user]

    work() if when == "before the plan" else while_prepared(monkeypatch, work)
    r = pane.switch()
    assert r.status_code == (409 if when == "before the plan" else 502)
    assert "it is working (" in r.json()["detail"]["error"] and pane.killed == []
    assert pane.switch(force=True).status_code == 200


@pytest.mark.parametrize("when", ["before the plan", "while it is prepared"])
def test_a_draft_is_refused_unless_forced(pane, monkeypatch, when):
    if when == "before the plan":
        pane.type("half a thought")
        pane.see_idle()  # a draft holds still too
    else:
        while_prepared(monkeypatch, lambda: "half" in pane.tmux("capture-pane", "-p", "-t", pane.id)
                       or pane.type("half a thought"))
    r = pane.switch()
    assert r.status_code == (409 if when == "before the plan" else 502)
    assert "already holds text (--force overrides)" in r.json()["detail"]["error"]
    assert pane.killed == []
    assert pane.switch(force=True).status_code == 200
    assert pane.killed == [pane.pid()]


@pytest.mark.parametrize("known", [True, False])
def test_a_screen_the_hub_did_not_judge_idle_is_refused(pane, known):
    if known:  # a turn ran since the last poll, which still says idle
        pane.type("go")
        pane.tmux("send-keys", "-t", pane.id, "Enter")
        pane.wait("❯ go\n")
    else:
        pane.hub.registry[pane.user] = {"status": "idle"}
    r = pane.switch()
    assert r.status_code == 409 and "changed since the hub last saw it idle" in r.json()["detail"]["error"]
    assert pane.killed == []


def test_a_script_under_node_is_a_harness_only_when_it_names_one(monkeypatch):
    monkeypatch.setattr(tmux, "_pane_info", lambda pane: ["1", "node"])
    monkeypatch.setattr(occupant, "_start", lambda pid: ("7", 1.0))
    for argv, ours in ((["node", "/usr/bin/codex"], True), (["node", "server.js"], False)):
        monkeypatch.setattr(tmux, "_foreground", lambda pid: ("5", argv, True))
        found, why = occupant.read("%1", "codex")
        assert (found is not None) is ours and (why is None) is ours


def test_start_times_agree_with_and_without_proc(monkeypatch):
    process = subprocess.Popen(["sleep", "30"])
    try:
        exact = occupant._start(str(process.pid))
        assert exact[0] == occupant._start(str(process.pid))[0]
        assert abs(exact[1] - time.time()) < 3
        monkeypatch.setattr(occupant.Path, "read_text", lambda *a, **k: (_ for _ in ()).throw(OSError()))
        # The harness's client and the hub or node may run with other time zones.
        monkeypatch.setenv("TZ", "Asia/Tokyo")
        named = occupant.process_key(process.pid)
        monkeypatch.setenv("TZ", "America/New_York")
        assert occupant.process_key(process.pid) == named
        assert abs(occupant._start(str(process.pid))[1] - exact[1]) < 3
    finally:
        process.kill()
        process.wait()
    assert occupant._start(str(process.pid)) is None


# ---- restart ----

def test_an_idle_agent_restarts(pane):
    assert pane.restart(dry_run=True)["status"] == "planned" and pane.killed == []
    pane.restart()
    assert pane.killed == [pane.pid()]


@pytest.mark.parametrize("bound", [False, True])
@pytest.mark.parametrize("body", [{"dry_run": True}, {}, {"force": True}])
@pytest.mark.parametrize("other", ["another program", "another claude", "another session"])
def test_a_restart_refuses_a_program_that_took_the_pane(pane, other, body, bound):
    if bound:
        pane.register(harness_process=pane.key())
    if other == "another program":
        pane.run_instead("sleep 60")
    else:
        pane.run_instead(pane.harness + (" --resume other-session" if other == "another session" else ""), "❯")
    pane.see_idle()
    r = pane.restart(**body)
    assert r["status"] == "skipped" and "forceable" not in r, r
    assert ("sleep is in front" if other == "another program" else "may be another conversation") in r["reason"]
    assert pane.killed == [] and db.held.launch(pane.hub.conn, pane.user) is None


@pytest.mark.parametrize("force", [False, True])
def test_a_program_that_takes_the_pane_after_the_plan_is_not_killed_by_a_restart(pane, monkeypatch, force):
    real = db.held.begin_launch
    monkeypatch.setattr(db.held, "begin_launch", lambda *a, **k: (pane.run_instead("sleep 60"), real(*a, **k))[1])
    r = pane.restart(force=force)
    assert r["status"] == "failed" and "sleep is in front" in r["reason"], r
    assert pane.killed == [] and db.held.launch(pane.hub.conn, pane.user) is None


def test_a_draft_is_lost_to_a_restart_only_with_force(pane):
    pane.type("half a thought")
    pane.see_idle()
    r = pane.restart(dry_run=True)
    assert (r["status"], r["forceable"], r["activity"]) == ("skipped", True, "idle")
    assert "already holds text" in r["reason"]
    assert pane.restart()["status"] == "skipped" and pane.killed == []
    pane.restart(force=True)
    assert pane.killed == [pane.pid()]


def test_an_agent_that_resumed_its_own_session_restarts(pane):
    pane.run_instead(pane.harness + " --resume switch-src", "❯")
    pane.see_idle()
    pane.restart()
    assert pane.killed == [pane.pid()]


@pytest.mark.parametrize("delay", [0, 0.5])
@pytest.mark.parametrize("proof", ["none", "process", "resume"])
def test_a_remote_node_needs_proof_and_no_delay_replaces_it(pane, proof, delay):
    """serval: a Claude started 0.28 s after the registration passed a remote
    check that arrived 0.5 s late. A start time proves nothing there."""
    def remote_check():
        row = db.get_recipient(pane.hub.conn, pane.user)
        wire = json.loads(json.dumps(occupant.Expected.of(row, None, True).to_wire()))
        time.sleep(delay)
        return pane.hub.fleet.local.check_respawn(pane.id, row["tmux_server"], occupant.Expected(**wire))

    if proof == "process":
        pane.register(harness_process=pane.key())
    elif proof == "resume":
        pane.run_instead(pane.harness + " --resume switch-src", "❯")
    refused = remote_check()
    if proof == "none":
        assert not refused.forceable and "did not name its process" in refused.reason
        assert "run `buzz register`" in refused.reason
    else:
        assert refused is None
    pane.run_instead(pane.harness, "❯")  # another conversation takes the pane
    assert remote_check() is not None


@pytest.mark.parametrize("body", [{"dry_run": True}, {}])
def test_force_is_not_offered_for_a_busy_agent_when_it_would_be_refused(pane, body):
    pane.hub.registry[pane.user]["status"] = "working"
    r = pane.restart(**body)
    assert r["status"] == "skipped" and r["forceable"] and r["activity"] == "working"
    pane.run_instead("sleep 60")
    r = pane.restart(**body)
    assert r["status"] == "skipped" and "forceable" not in r and "sleep is in front" in r["reason"]
    r = pane.switch(**body)
    assert r.status_code == 409
    assert "sleep is in front" in r.json()["detail"]["error"] and "--force" not in r.json()["detail"]["error"]
    assert pane.killed == []


@pytest.mark.parametrize("force", [False, True])
def test_an_agent_switching_itself_is_checked_like_any_other(pane, force):
    itself = {"tmux_pane": pane.id, "pane_verified": True, "pane_in_tree": True, "force": force}
    pane.run_instead("sleep 60")
    r = pane.switch(**itself)
    assert r.status_code == 409 and "sleep is in front" in r.json()["detail"]["error"], r.text
    assert pane.killed == [] and db.held.launch(pane.hub.conn, pane.user) is None
    pane.run_instead(pane.harness, "❯")
    pane.register()
    pane.see_idle()
    pane.switch(**itself)
    assert pane.killed == [pane.pid()]


@pytest.mark.skipif(not shutil.which("tmux") or not os.path.exists("/proc/self/environ"), reason="needs tmux and /proc")
def test_a_launch_has_ended_only_when_its_pane_is_a_plain_shell_again(monkeypatch, tmp_path):
    sock = "ended-" + uuid.uuid4().hex
    real = subprocess.run
    env = {**{k: v for k, v in os.environ.items() if k not in ("TMUX", "TMUX_PANE")}, "HOME": str(tmp_path)}

    def run(args, **kw):
        if args[0] == "tmux":
            args = ["tmux", "-L", sock, "-f", "/dev/null", *args[1:]]
            kw.setdefault("env", env)
        return real(args, **kw)

    monkeypatch.setattr(subprocess, "run", run)
    out = lambda *a: run(["tmux", *a], capture_output=True, text=True, check=True).stdout.strip()  # noqa: E731
    token = "ab" * 16

    def until(want):
        deadline = time.monotonic() + 15
        while occupant.launch_ended(pane, token) != want:
            assert time.monotonic() < deadline
            time.sleep(0.05)

    pane = out("new-session", "-d", "-P", "-F", "#{pane_id}", "-x", "80", "-y", "24", "bash --norc")
    try:
        out("set-option", "-g", "default-shell", shutil.which("bash"))
        gate = tmp_path / "gate"
        launch = db.held.Launch(1, token)
        wait = f"until [ -e {shlex.quote(str(gate))} ]; do sleep 0.1; done"
        assert tmux.respawn_pane(pane, str(tmp_path), launch=db.held.launch_command(wait, launch)) == (True, None)
        time.sleep(0.5)
        assert not occupant.launch_ended(pane, token)
        gate.touch()
        until(True)
        # What the launch left running in the background is still there, behind a plain shell.
        assert tmux.respawn_pane(pane, str(tmp_path), launch=db.held.launch_command("sleep 60 &", launch)) == (
            True, None)
        deadline = time.monotonic() + 15
        while token in " ".join(occupant.input_guard.argv_of(out("display-message", "-p", "-t", pane, "#{pane_pid}"))[0]):
            assert time.monotonic() < deadline
            time.sleep(0.05)
        assert not occupant.launch_ended(pane, token)
        # An unreadable command line proves nothing.
        monkeypatch.setattr(occupant.input_guard, "argv_of", lambda pid: ([], False))
        assert not occupant.launch_ended(pane, token)
    finally:
        run(["tmux", "kill-server"], capture_output=True)
