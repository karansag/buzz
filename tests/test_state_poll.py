"""The dashboard poll: current tasks only, section stamps, 304, and snapshot reuse."""

import sqlite3
import time

import pytest
from fastapi.testclient import TestClient

from agent_swarm import server, tmux
from agent_swarm.routes import dashboard
from tests.helpers import register


@pytest.fixture()
def looks(monkeypatch):
    """Count reads of the tmux pane table (one per snapshot)."""
    count = {"n": 0}

    def table():
        count["n"] += 1
        return {"%1": {"label": "a:0.0", "command": "claude", "title": ""}}

    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    monkeypatch.setattr(tmux, "resolve_pane", lambda t: (t, t))
    monkeypatch.setattr(tmux, "pane_table", table)
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (True, None))
    monkeypatch.setattr(tmux, "tag_pane", lambda *a: (True, None))
    return count


def _client(tmp_path, monitor=False):
    # Not entered as a context manager, so no monitor loop runs even when the
    # app is built with one.
    return TestClient(server.create_app(tmp_path / "db.sqlite", monitor=monitor), client=("127.0.0.1", 50000))


def _done(c, title):
    tid = c.post("/tasks", json={"title": title}).json()["task"]["id"]
    assert c.patch(f"/tasks/{tid}", json={"status": "done", "note": "finished"}).status_code == 200
    return tid


def test_state_sends_current_tasks_and_counts_every_task(tmp_path, looks, monkeypatch):
    monkeypatch.setattr(dashboard, "STATE_MIN_DONE_TASKS", 2)
    c = _client(tmp_path)
    old = [_done(c, f"old {i}") for i in range(4)]
    blocker = old[0]
    waiting = c.post("/tasks", json={"title": "waits", "depends_on": [blocker]}).json()["task"]["id"]
    recent = _done(c, "recent")
    # Age the old ones past the window, oldest first.
    with sqlite3.connect(tmp_path / "db.sqlite") as db:
        for age, tid in enumerate(old):
            db.execute("UPDATE tasks SET updated_at=? WHERE id=?", (time.time() - 10 * 86400 - (10 - age), tid))

    state = c.get("/api/state").json()
    ids = {t["id"] for t in state["tasks"]}
    # Open, done in the last day, the newest two done, and a done dependency.
    assert ids == {waiting, recent, old[3], blocker}
    assert state["task_counts"] == {"open": 1, "done": 5}
    # GET /tasks still lists every task.
    assert len(c.get("/tasks").json()["tasks"]) == 6


def test_unchanged_state_answers_304_and_keeps_section_stamps(tmp_path, looks):
    c = _client(tmp_path)
    first = c.get("/api/state")
    etag = first.headers["etag"]
    assert c.get("/api/state", headers={"If-None-Match": etag}).status_code == 304

    c.post("/tasks", json={"title": "new"})
    second = c.get("/api/state", headers={"If-None-Match": etag})
    assert second.status_code == 200 and second.headers["etag"] != etag
    before, after = first.json()["stamps"], second.json()["stamps"]
    changed = {k for k in before if before[k] != after[k]}
    assert changed == {"tasks", "task_counts"}


def test_reads_reuse_a_recent_snapshot_and_writes_take_one(tmp_path, looks):
    c = _client(tmp_path, monitor=True)
    assert c.post("/register", json={"tmux_pane": "%1"}).status_code == 200
    # One look for the whole register, however many liveness checks it makes.
    assert looks["n"] == 1
    for path in ("/api/state", "/recipients", "/digest?user_id=owner"):
        assert c.get(path).status_code == 200
    # The reads used the snapshot the register took.
    assert looks["n"] == 1
    # A write looks again rather than trust it.
    assert c.post("/register", json={"tmux_pane": "%1"}).status_code == 200
    assert looks["n"] == 2


def test_reads_look_again_without_the_monitor(tmp_path, looks):
    c = _client(tmp_path)
    register(c, "%1")
    c.get("/recipients")
    c.get("/recipients")
    assert looks["n"] == 3
