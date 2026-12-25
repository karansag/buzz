"""Exercise both walls against a disposable second server, never the user's."""

import json
import os
import subprocess
import sys

import pytest
from fastapi.testclient import TestClient

from agent_swarm import server
from tests import tmux_guard


def test_hub_and_its_children_inherit_the_private_socket_directory(tmp_path):
    app = server.create_app(tmp_path / "db.sqlite", monitor=False)

    @app.get("/test-environment")
    def inspect():
        out = subprocess.check_output([sys.executable, "-c",
            "import json, os; print(json.dumps([os.getenv(k) for k in ('TMUX','TMUX_PANE','TMUX_TMPDIR')]))"])
        return json.loads(out)

    root = os.environ["TMUX_TMPDIR"]
    assert not os.listdir(root)
    assert TestClient(app, client=("127.0.0.1", 40000)).get("/test-environment").json() == [None, None, root]


@pytest.fixture
def control_server():
    def control(*args):
        return subprocess.check_output(["tmux", "-L", "control", "-f", "/dev/null", *args],
                                       text=True, timeout=5).strip()

    try:
        control("new-session", "-d", "-s", "trial", "sleep 120")
        yield control
    finally:
        control("kill-server")


@pytest.mark.skipif(not tmux_guard.REAL_TMUX, reason="needs tmux")
def test_accidental_calls_cannot_touch_an_inherited_server(_private_tmux, control_server):
    def decoy(*args):
        return subprocess.check_output(["tmux", "-L", "decoy", "-f", "/dev/null", *args],
                                       text=True, timeout=5).strip()

    assert "TMUX" not in os.environ and "TMUX_PANE" not in os.environ
    decoy("new-session", "-d", "-s", "keep", "-n", "base", "sleep 120")
    try:
        assert decoy("new-window", "-dP", "-F", "#{pane_id}", "-t", "keep:", "-n", "safe", "sleep 120") == "%1"
        address = decoy("display-message", "-p", "-t", "%1", "#{socket_path},#{pid},0")
        assert address.startswith(os.environ["TMUX_TMPDIR"] + "/")
        assert control_server("list-sessions", "-F", "#{session_name}") == "trial"
        # Even a child given the equivalent of an inherited live TMUX cannot
        # get to it through PATH. The only target here is the private decoy.
        env = dict(os.environ, TMUX=address, TMUX_PANE="%1")

        def state():
            fields = "#{pane_id} #{pane_pid} #{window_name} #{automatic-rename} #{@agent_swarm}"
            return (decoy("list-panes", "-a", "-F", fields), decoy("capture-pane", "-p", "-t", "%1"))

        before = state()
        commands = [
            ["send-keys", "-t", "%1", "hi", "Enter"],
            ["respawn-pane", "-k", "-t", "%1", "sleep 120"],
            ["kill-pane", "-t", "%1"],
            ["new-window", "-d", "-t", "%1", "sleep 120"],
            ["set-option", "-p", "-t", "%1", "@agent_swarm", "puffin"],
            ["set-window-option", "-t", "%1", "automatic-rename", "on"],
            ["rename-window", "-t", "%1", "puffin"],
        ]
        for command in commands:
            call = subprocess.run(["sh", "-c", 'exec tmux "$@"', "probe", *command],
                                  env=env, capture_output=True, text=True, timeout=5)
            assert call.returncode == 97 and command[0] in call.stderr
            assert state() == before
        # Also cover an absolute executable and a stripped PATH.
        for prefix in ([tmux_guard.REAL_TMUX], ["sh", "-c", 'exec tmux "$@"', "probe"]):
            call = subprocess.run([*prefix, "list-panes"], env={"PATH": os.defpath, "TMUX": address},
                                  capture_output=True, timeout=5)
            assert call.returncode == 97
        with pytest.raises(pytest.fail.Exception, match="unexpected tmux call"):
            tmux_guard.check(_private_tmux)
        verbs = [cmd[0] for cmd in commands] + ["list-panes", "list-panes"]
        assert _private_tmux.read_text().splitlines() == [f"blocked test tmux: {v}" for v in verbs]
        _private_tmux.unlink()  # Only these expected violations.
    finally:
        decoy("kill-server")


@pytest.mark.parametrize("own_env", [False, True])
def test_late_child_after_teardown(tmp_path, own_env):
    # Put a harmless stand-in in place of the real binary. Release the
    # child only after *all* temporary wrappers on its PATH are gone.
    fake = tmp_path / "tmux"
    fake.write_text("#!/bin/sh\necho reached\nexit 1\n")
    fake.chmod(0o700)
    path = str(tmp_path)
    with tmux_guard.short_root() as dirs, pytest.MonkeyPatch.context() as patch:
        patch.setenv("PATH", path)
        patch.setattr(tmux_guard, "REAL_TMUX", str(fake))
        tmux_guard.isolate(dirs, patch)
        env = {"PATH": path, "TMUX": "outside", "TMUX_PANE": "%1"} if own_env else None
        child = subprocess.Popen(
            ["/bin/sh", "-c", 'read go; test -d "$TMUX_TMPDIR" && test -z "$TMUX$TMUX_PANE" '
             '&& exec tmux send-keys -t %1 hi'],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)
    with child:
        out, err = child.communicate("go\n", timeout=5)
    assert not out and "blocked late test tmux" in err and child.returncode == 97
