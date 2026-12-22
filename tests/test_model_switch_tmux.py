"""The Claude Code model switch against a real tmux pane.

The pane runs tests/fixtures/fake_claude_tui.py, which draws what Claude
Code draws at each pane size. The tmux server is the test's own.
"""
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path

import pytest

from agent_swarm import model_switch as ms, nodes, tmux

FAKE = Path(__file__).parent / "fixtures" / "fake_claude_tui.py"


@pytest.fixture
def server(monkeypatch, tmp_path):
    if not shutil.which("tmux"):
        pytest.skip("tmux is not installed")
    monkeypatch.delenv("TMUX", raising=False)
    monkeypatch.delenv("TMUX_PANE", raising=False)
    sock = "switch-test-" + uuid.uuid4().hex
    original = subprocess.run

    def run(argv, **kwargs):
        if argv[0] == "tmux":
            argv = ["tmux", "-L", sock, "-f", "/dev/null", *argv[1:]]
        return original(argv, **kwargs)

    monkeypatch.setattr(tmux.subprocess, "run", run)
    monkeypatch.setattr(ms, "STEP_TIMEOUT", 4.0)
    monkeypatch.setattr(ms, "POLL", 0.05)

    def out(*args):
        return run(["tmux", *args], capture_output=True, text=True, check=True, timeout=10).stdout.strip()

    # The fake runs under the name `claude`, as Claude Code does: the input
    # check types only into the agent's own harness.
    alias = tmp_path / "claude"
    alias.symlink_to(sys.executable)
    out.python = str(alias)

    try:
        yield out
    finally:
        run(["tmux", "kill-server"], capture_output=True)


def start(out, *flags, model="Fable 5.2", width=56, height=16, neighbour=9):
    """A fake Claude Code in the top pane of a window; returns its Pane.

    With `neighbour`, a second pane takes that many rows under it, which
    leaves the agent `height - neighbour - 1` rows.
    """
    command = " ".join([out.python, str(FAKE), f"'{model}'", *flags])
    out("new-session", "-d", "-s", "t", "-x", str(width), "-y", str(height), command)
    pane = out("display-message", "-p", "-t", "t", "#{pane_id}")
    if neighbour:
        out("split-window", "-d", "-v", "-t", pane, "-l", str(neighbour), "sleep 60")
    wait(out, pane, lambda screen: "❯" in screen)
    return ms.Pane(nodes.LocalNode("local"), pane, None, "Enter", "claude")


def wait(out, pane, check):
    deadline = time.monotonic() + 5
    while True:
        screen = out("capture-pane", "-p", "-t", pane)
        if check(screen) or time.monotonic() > deadline:
            return screen
        time.sleep(0.05)


def size(out, pane):
    return out("display-message", "-p", "-t", pane, "#{pane_width}x#{pane_height}")


def test_a_56x6_pane_is_grown_for_the_switch_and_put_back(server):
    pane = start(server)
    layout = server("display-message", "-p", "-t", pane.pane, "#{window_layout}")
    assert size(server, pane.pane) == "56x6"
    assert ms.switch(pane, "claude-opus-5-5") == "claude-opus-5-5"
    assert server("display-message", "-p", "-t", pane.pane, "#{window_layout}") == layout
    screen = wait(server, pane.pane, lambda s: "Set model to" in s)
    # In the fake's last rows: the pick applied to this session, never saved.
    assert "Set model to Opus 5.5 for this session only" in " ".join(screen.split())
    assert "saved as your default" not in screen and "INTERRUPTED" not in screen


def test_one_visible_row_is_walked_past_more_models_to_a_row_above(server):
    # 14 rows show one picker row. The walk goes down to "▸ More models",
    # alone under "↑ 5 more", then up to Opus, which was above the start.
    pane = start(server, model="Haiku 5.5")
    assert ms.switch(pane, "claude-opus-5-5") == "claude-opus-5-5"
    screen = wait(server, pane.pane, lambda s: "Set model to" in s)
    assert "saved as your default" not in screen and "INTERRUPTED" not in screen


def test_a_56x6_pane_alone_in_its_window_fails_clearly_and_types_nothing(server):
    pane = start(server, height=6, neighbour=0)
    with pytest.raises(ms.SwitchFailed, match="6 rows high.*need 12.*Make the window taller"):
        ms.switch(pane, "claude-opus-5-5")
    screen = server("capture-pane", "-p", "-t", pane.pane)
    assert "Select model" not in screen and "/model" not in screen and "INTERRUPTED" not in screen


@pytest.mark.parametrize("width", [56, 200])
def test_the_confirmation_is_accepted_wrapped_or_on_one_line(server, width):
    # At 200 columns "Switching to Opus 5.5 means the full history gets
    # re-read." is one line; at 56 it wraps inside the sentence.
    pane = start(server, "--tokens", width=width, height=30)
    assert ms.switch(pane, "claude-opus-5-5") == "claude-opus-5-5"
    screen = wait(server, pane.pane, lambda s: "Set model to" in s)
    assert "Set model to Opus 5.5 for this session only" in screen
    assert "Switch model?" not in screen and "saved as your default" not in screen


def test_a_failed_switch_closes_the_dialog_it_opened(server):
    pane = start(server, "--tokens")
    assert size(server, pane.pane) == "56x6"
    layout = server("display-message", "-p", "-t", pane.pane, "#{window_layout}")
    with pytest.raises(ms.SwitchFailed, match="nonsense is not in the picker") as failed:
        ms.switch(pane, "nonsense")
    assert "still open" not in str(failed.value)
    screen = wait(server, pane.pane, lambda s: "Kept model" in s)
    assert ms.open_dialog("claude", screen) is None
    # One Escape closed the picker; none reached the prompt behind it.
    assert screen.count("Kept model as Fable 5.2") == 1 and "INTERRUPTED" not in screen
    assert server("display-message", "-p", "-t", pane.pane, "#{window_layout}") == layout


def test_a_retry_closes_a_picker_or_confirmation_left_open(server):
    pane = start(server, "--tokens")
    # An earlier switch died at the confirmation, in a pane too short to show a row.
    for key in ("/", "m", "o", "d", "e", "l", "Enter", "Up", "s"):
        server("send-keys", "-t", pane.pane, key)
    screen = wait(server, pane.pane, lambda s: "Switch model?" in s)
    assert ms.open_dialog("claude", screen) == "Switch model?" and "Yes, switch" not in screen
    assert ms.switch(pane, "claude-sonnet-5-5") == "claude-sonnet-5-5"
    screen = wait(server, pane.pane, lambda s: "Set model to" in s)
    assert "INTERRUPTED" not in screen and "saved as your default" not in screen
