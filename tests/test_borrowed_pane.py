"""A TMUX_PANE that this process does not run in (inherited, or of a pane that is
gone) must not make a command the owner's. The real command, in a real tmux of
the test's own, against a real hub that takes every local request as the owner's."""

import shutil
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

import pytest
import uvicorn

from agent_swarm import client, db, server

REPO = Path(server.__file__).parents[1]
GRANT = ["service-grant", "review", "--team", "system"]
TOKEN = ["service-token", "watch", "--register-hash", "b" * 64]
TASK = ["task-create", "from-the-command-line"]


@pytest.fixture
def world(tmp_path, monkeypatch):
    if not shutil.which("tmux"):
        pytest.skip("needs tmux")
    tmux = ["tmux", "-L", "borrowed-" + uuid.uuid4().hex, "-f", "/dev/null"]
    run = subprocess.run  # the hub's tmux is the test's own as well
    monkeypatch.setattr(subprocess, "run", lambda argv, **kwargs: run(
        [*tmux, *argv[1:]] if argv[0] == "tmux" else argv, **kwargs))
    app = server.create_app(tmp_path / "db.sqlite", monitor=False)
    hub = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning"))
    thread = threading.Thread(target=hub.run)
    thread.start()
    out = lambda *args: subprocess.run(["tmux", *args], capture_output=True, text=True, timeout=5).stdout.strip()  # noqa: E731
    try:
        while not hub.started:
            time.sleep(0.02)
        (tmp_path / "bin").mkdir()
        wrapper = tmp_path / "bin/tmux"
        wrapper.write_text(f'#!/bin/sh\nexec {" ".join([shutil.which("tmux"), *tmux[1:]])} "$@"\n')
        wrapper.chmod(0o755)
        env = {"HOME": str(tmp_path), "PATH": f"{tmp_path}/bin:/usr/bin:/bin", "PYTHONPATH": str(REPO),
               "AGENT_SWARM_URL": f"http://127.0.0.1:{hub.servers[0].sockets[0].getsockname()[1]}"}
        pane = out("new-session", "-d", "-P", "-F", "#{pane_id}", "cat")
        yield World(app, env, tmp_path, pane, out)
    finally:
        out("kill-server")
        hub.should_exit = True
        thread.join()


class World:
    def __init__(self, app, env, home, pane, tmux):
        self.app, self.env, self.home, self.pane, self.tmux = app, env, home, pane, tmux

    def buzz(self, *args, **env):
        # Through env: the tests' wall takes TMUX_PANE out of what a test starts.
        done = subprocess.run(["env", *(f"{k}={v}" for k, v in {**self.env, **env}.items()),
                               sys.executable, "-m", "agent_swarm.client", *args], cwd=self.home, capture_output=True, text=True, timeout=20)
        return done.returncode, done.stdout + done.stderr


@pytest.mark.parametrize("pane", ["another", "gone"])
def test_a_borrowed_pane_is_not_the_owner(world, pane):
    borrowed = world.pane if pane == "another" else "%99"
    for command in (GRANT, TOKEN):
        code, said = world.buzz(*command, TMUX_PANE=borrowed)
        assert code == 1 and f"inside pane {borrowed}" in said and "add --as-owner" in said, said
    for command in (TASK, ["task-update", "1", "--status", "done", "--note", "x"], ["task-comment", "1", "--message", "x"],
                    ["board", "--team", "1"]):
        code, said = world.buzz(*command, TMUX_PANE=borrowed)
        assert code == 1 and f"inside pane {borrowed}" in said and "If you are the owner, do this in the dashboard" in said, said
    assert db.list_tasks(world.app.state.hub.conn) == []
    # A session id says who it is, wherever it runs: an unknown one is no owner either.
    for command in (GRANT, TOKEN, TASK):
        code, said = world.buzz(*command, TMUX_PANE=borrowed, CLAUDE_CODE_SESSION_ID="s-1")
        assert code == 1 and "add --as-owner" not in said, said


def test_the_owner_goes_on_as_before(world):
    # A plain terminal beside a running tmux, and one that says so in a borrowed pane.
    assert world.buzz(*TOKEN)[0] == 0
    assert world.buzz("service-token", "other", "--register-hash", "c" * 64, "--as-owner", TMUX_PANE="%99")[0] == 0
    code, said = world.buzz(*GRANT)
    assert code == 1 and "not clear who asks" not in said and "--as-owner" not in said, said  # no such service: the hub's own answer
    # No tmux at all, as a service or a Mac's terminal has it.
    world.tmux("kill-server")
    assert world.buzz("service-token", "third", "--register-hash", "d" * 64)[0] == 0
    assert world.buzz(*TASK)[0] == 0
    # And without tmux a pane in the environment is still no proof.
    assert world.buzz("service-token", "fourth", "--register-hash", "e" * 64, TMUX_PANE="%1")[0] == 1
    assert world.buzz("task-create", "no", TMUX_PANE="%1")[0] == 1


def test_the_team_view_shows_the_owners_unread_posts_only_to_the_owner(monkeypatch):
    monkeypatch.setattr(client, "current_pane", lambda: "%98")
    monkeypatch.setattr(client.tmux, "process_in_pane", lambda pane, pid=None: False)
    assert client._board_scope_params() == {}
    monkeypatch.setenv("TMUX_PANE", "%98")
    assert client._board_scope_params()["pane_verified"] is False  # the hub leaves the board out
