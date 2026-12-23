"""What Buzz shows of a launch command the owner configured, which can hold keys."""

import subprocess

import pytest

from agent_swarm import config, handoff, harnesses, restart, restore, tmux


@pytest.mark.parametrize("command,shown", [
    ("claude --settings '{\"env\": {\"KEY\": \"SECRET\"}}' --model=SECRET", "claude --settings … --model=…"),
    ("env KEY=SECRET claude SECRET", "env … … …"),
    ("sh -c 'KEY=SECRET claude'", "sh -c …"),
    ("codex -cSECRET -c U0VDUkVU== 'A=SECRET'", "codex -c… -c … …"),
    ("'x SECRET' --yolo", "… --yolo"),
    # Shell syntax is not taken apart.
    ("export KEY=SECRET && claude", "(configured command)"),
    ("KEY=$(cat SECRET) pi", "(configured command)"),
    ("KEY='SECRET", "(configured command)"),
    ("", "(configured command)"),
])
def test_only_names_are_shown(command, shown):
    assert config.shown_command(command) == shown


@pytest.mark.parametrize("error,says", [
    (lambda argv: subprocess.TimeoutExpired(argv, 5), "within 5 s"),
    (lambda argv: subprocess.CalledProcessError(1, argv, stderr=""), "status 1"),
])
def test_a_failed_tmux_launch_does_not_repeat_the_command(monkeypatch, error, says):
    def run(argv, **kwargs):
        if argv[1] in ("respawn-pane", "send-keys"):
            raise error(argv)
        out = "/bin/sh\n" if argv[1] == "display-message" else "%1\tagents:0.0\t1:2\n"
        return subprocess.CompletedProcess(argv, 0, out, "")
    monkeypatch.setattr(tmux.subprocess, "run", run)
    said = []
    try:
        said.append(tmux.respawn_pane("%1", "/", launch="KEY=SECRET codex")[1])
    except tmux.Uncertain as e:
        said.append(str(e))
    with pytest.raises(tmux.Uncertain) as raised:
        tmux.spawn_window("agents", "KEY=SECRET codex", "/")
    said.append(str(raised.value))
    assert all(says in text and "SECRET" not in text for text in said)


AGENT = {"handle": "otter", "user_id": "otter", "flavor": "claude", "agent_id": "sid-1", "model": None, "cwd": "/w",
         "node": "n", "tmux_server": "s", "tmux_pane": "%1", "activity": {"status": "idle"}}
SHOWN = "cd /w && KEY=… claude --settings … --resume sid-1"


@pytest.fixture
def configured(monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_CLAUDE_COMMAND", "KEY=SECRET claude --settings SECRET")


def test_a_restart_plan_shows_only_names(configured):
    item = restart.plan(AGENT, {"command": "claude", "cwd": "/w"}, "n", "s")
    assert item.launch == SHOWN and "SECRET" in item.command and "SECRET" not in repr(item)


def _restore_steps(tmp_path, live):
    steps, why = restore.plan_one(AGENT, live, "n", "s", set(), tmp_path)
    assert why is None
    return steps


@pytest.mark.parametrize("live", [[], [{"pane_id": "%1", "session": "a", "window": 0, "pane": 0, "command": "bash", "cwd": "/w"}]])
def test_a_restore_dry_run_shows_only_names(configured, tmp_path, capsys, live):
    from types import SimpleNamespace

    from agent_swarm import client
    steps = _restore_steps(tmp_path, live)
    assert client._run_restore(steps, SimpleNamespace(apply=False), []) == 0
    out = capsys.readouterr().out
    assert f"$ {SHOWN}" in out and "SECRET" not in out + repr(steps) and "SECRET" in steps[-1].launch


def test_a_snapshot_restore_shows_only_names(configured):
    pane = {"index": 0, "cwd": "/w", "agent": AGENT}
    snap = {"sessions": [{"name": "a", "windows": [{"index": 0, "name": "w", "layout": "", "panes": [pane]}]}]}
    step = restore.plan(snap, [])[-1]
    assert step.shown == SHOWN and "SECRET" in step.launch


@pytest.mark.parametrize("error", [
    lambda argv: subprocess.TimeoutExpired(argv, 10), lambda argv: subprocess.CalledProcessError(1, argv, stderr="")])
def test_a_failed_restore_does_not_repeat_the_command(configured, tmp_path, monkeypatch, error):
    def run(argv, **kwargs):
        if argv[1] == "send-keys":
            raise error(argv)
        return subprocess.CompletedProcess(argv, 0, "%1\tbash\n", "")
    live = [{"pane_id": "%1", "session": "a", "window": 0, "pane": 0, "command": "bash", "cwd": "/w"}]
    steps = _restore_steps(tmp_path, live)
    monkeypatch.setattr(restore.subprocess, "run", run)
    said = []
    assert restore.apply(steps, 0, log=said.append).failed == 1
    assert said[0].startswith("FAILED resume otter") and "SECRET" not in "".join(said)


@pytest.mark.parametrize("around", [None, "claude --settings old"])
@pytest.mark.parametrize("build", ["restart", "restore", "spawn", "switch", "seed"])
def test_an_edit_to_the_setting_while_a_launch_is_built_shows_no_value(monkeypatch, tmp_path, build, around):
    """serval: other reads of the setting agree, but one gives a command with a key."""
    for first in (False, True):
        reads = iter(["KEY=SECRET claude", around] if first else [around, "KEY=SECRET claude", around])
        monkeypatch.setattr(config, "harness_command", lambda flavor: next(reads, around))
        if build == "restart":
            item = restart.plan(AGENT, {"command": "claude", "cwd": "/w"}, "n", "s")
            command, shown = item.command, item.launch
        elif build == "restore":
            step = _restore_steps(tmp_path, [])[-1]
            command, shown = step.launch, step.shown
        elif build == "spawn":
            launch = harnesses.spawn_launch("claude")
            command, shown = launch.command, launch.shown
        else:
            item = handoff.Switch(handle="otter", to="claude", model=None, from_flavor="pi", from_agent_id="s",
                                  session_id="sid-1", session_path=tmp_path / "x", parts=[tmp_path / "p"])
            command = handoff.seed_command(item, None) if build == "seed" else handoff.resume_command(item)
            shown = item.shown
        assert "SECRET" not in shown
        assert ("SECRET" in command) == ("KEY=…" in shown) == first
