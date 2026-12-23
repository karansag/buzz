"""A harness switch kills only the process it planned for, checked against
real processes in the test's own tmux server.

The pane runs tests/fixtures/fake_claude_tui.py under the name `claude`. No
switch here reaches the respawn itself: it is recorded, so no real harness
is ever launched.
"""
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from agent_swarm import activity, db, handoff, input_guard, occupant, server, tmux
from helpers import register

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

    def switch(self, **body):
        return self.client.post(f"/agents/{self.user}/switch", json={"to": "pi", **body})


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
    monkeypatch.setattr(handoff.restore, "startup", lambda *a, **k: ("ok", None))
    alias = tmp_path / "claude"
    alias.symlink_to(sys.executable)
    try:
        made = Pane(run, alias, tmp_path)
        made.killed = []
        monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: made.killed.append(made.pid()) or (True, None))
        yield made
    finally:
        run(["tmux", "kill-server"], capture_output=True)


def while_prepared(monkeypatch, change):
    """Run `change` after the plan and before the pane is replaced."""
    real = handoff.apply
    monkeypatch.setattr(handoff, "apply", lambda item, respawn: (change(), real(item, respawn))[1])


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
        pane.register(harness_pid=int(pane.pid()))
        assert db.get_recipient(pane.hub.conn, pane.user)["harness_process"].startswith(f"{pane.pid()}:")
    pane.run_instead(pane.harness + args, "❯")
    pane.see_idle()
    r = pane.switch(force=force)
    assert r.status_code == 409 and "wrong conversation" in r.json()["detail"]["error"]
    assert pane.killed == []


def test_the_registered_process_keeps_its_pane_when_its_session_changed(pane):
    # Started with --resume old, then /clear: a new session, the same process.
    pane.run_instead(pane.harness + " --resume old-session", "❯")
    pane.see_idle()
    assert pane.switch().status_code == 409
    pane.register(harness_pid=int(pane.pid()))
    assert pane.switch().status_code == 200


def test_a_late_registration_from_a_process_that_is_gone_does_not_vouch_for_the_next(pane):
    gone = int(pane.pid())
    pane.run_instead(pane.harness, "❯")
    pane.see_idle()
    pane.register(harness_pid=gone)  # arrives after the replacement started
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
    row = {"flavor": "agy", "agent_id": "sess-1", "registered_at": 1000.0, "harness_process": bound}
    assert (occupant.unregistered(occupant.Occupant("5", "7", 9000.0, argv), row) is None) is ours


def test_an_older_process_that_resumes_another_session_is_refused():
    row = {"flavor": "claude", "agent_id": "sess-1", "registered_at": 1000.0, "harness_process": None}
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
        assert abs(occupant._start(str(process.pid))[1] - exact[1]) < 3
    finally:
        process.kill()
        process.wait()
    assert occupant._start(str(process.pid)) is None
