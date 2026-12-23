"""What Buzz shows of a launch command the owner configured, which can hold keys."""

import subprocess

import pytest

from agent_swarm import config, tmux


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
