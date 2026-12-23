"""A switch records its target once, together with its launch, and says what
really became of it."""
import pytest
from fastapi.testclient import TestClient

from agent_swarm import db, handoff, occupant, tmux
from agent_swarm.routes import agents as agents_routes
from helpers import in_front, register, switch


class Switching:
    def __init__(self, client, monkeypatch, tmp_path):
        self.client, self.hub, self.patch = client, client.app.state.hub, monkeypatch
        self.user = register(client, "0:1.0", flavor="claude", agent_id="switch-src", model="old-claude")
        db.set_cwd(self.hub.conn, self.user, str(tmp_path))
        self.hub.registry[self.user] = {"status": "idle"}

    @property
    def row(self):
        return db.get_recipient(self.hub.conn, self.user)

    @property
    def launch(self):
        return db.held.launch(self.hub.conn, self.user)

    def register(self, **said):
        """The launched harness registers from its pane."""
        return self.client.post("/register", json={k: v for k, v in {
            "tmux_pane": "0:1.0", "flavor": "pi", "agent_id": self.launch["expected_session"],
            "launch": self.launch["token"], **said}.items() if v is not None})

    def switch(self, during=None, front="pi", **body):
        in_front(self.patch, "0:1.0", front)
        replace = tmux.respawn_pane
        self.patch.setattr(tmux, "respawn_pane", lambda *a, **k: ((during() if during else None), replace(*a))[1])
        return switch(self.client, self.user, **{"to": "pi", **body})

    def send(self):
        return self.client.post("/owner/send", json={"recipient": self.user, "content": "hello"}).json()


@pytest.fixture
def agent(client, monkeypatch, tmp_path):
    source = tmp_path / "claude" / "projects" / "work" / "switch-src.jsonl"
    source.parent.mkdir(parents=True)
    source.write_text('{"type":"user","message":{"role":"user","content":"remember 4417"}}\n')
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude"))
    monkeypatch.setenv("AGENT_SWARM_HANDOFF_DIR", str(tmp_path / "handoffs"))
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "pi"))
    return Switching(client, monkeypatch, tmp_path)


def test_a_switch_is_done_when_its_harness_registers(agent):
    r = agent.switch(lambda: agent.register(), model="openrouter/z-ai/glm-5.3")
    assert r.status_code == 200, r.text
    assert (r.json()["status"], r.json().get("warning")) == ("switched", None)
    # What the harness left out of its early registration is filled in.
    assert (agent.row["flavor"], agent.row["agent_id"], agent.row["model"]) == (
        "pi", r.json()["plan"]["session_id"], "openrouter/z-ai/glm-5.3")
    assert agent.send()["status"] == "delivered"


def test_a_harness_that_registers_without_its_session_does_not_get_the_old_one(agent):
    """Pi with the Claude id, and applied=true. Its messages also failed as another agent's."""
    lineage = agent.row["lineage"]
    seen = []

    def early():
        seen.append(agent.send())
        assert agent.register(agent_id=None, launch=None).status_code == 200
        seen.append(agent.row["agent_id"])

    r = agent.switch(early)
    assert r.status_code == 200 and r.json()["status"] == "registering", r.text
    assert seen[1] is None  # not switch-src
    session = r.json()["plan"]["session_id"]
    assert (agent.row["flavor"], agent.row["agent_id"], agent.row["lineage"]) == ("pi", session, lineage)
    # Nothing is typed until it names its session and brings its token.
    agent.hub.drain(agent.user)
    assert db.get_message(agent.hub.conn, seen[0]["message_id"])["status"] == "held"
    assert agent.register().status_code == 200
    agent.hub.drain(agent.user)
    assert db.get_message(agent.hub.conn, seen[0]["message_id"])["status"] == "delivered"


def test_a_row_that_is_no_longer_the_agents_is_not_reported_as_switched(agent):
    def change():
        agent.hub.conn.execute("UPDATE recipients SET agent_id='someone-else' WHERE user_id=?", (agent.user,))
        agent.hub.conn.commit()

    r = agent.switch(change)
    assert r.status_code == 502 and r.json()["detail"]["status"] == "unknown"
    assert "registration changed meanwhile" in r.json()["detail"]["error"]
    assert (agent.row["flavor"], agent.row["agent_id"]) == ("claude", "someone-else")
    assert (agent.launch["state"], agent.launch["respawned"]) == ("launching", 1)
    assert agent.send()["status"] == "held"


def test_a_database_error_after_the_launch_keeps_the_hold_and_says_so(agent, monkeypatch):
    def fail(*args):
        raise RuntimeError("disk full")

    monkeypatch.setattr(db.held, "record_harness_switch", fail)
    calm = TestClient(agent.client.app, client=("127.0.0.1", 50000), raise_server_exceptions=False)
    agent.client = calm
    r = agent.switch()
    detail = r.json()["detail"]
    assert r.status_code == 500 and "pi was launched" in detail["error"] and "disk full" in detail["error"]
    # Both or neither: the launch does not say respawned while the row says claude.
    assert agent.row["flavor"] == "claude"
    assert (agent.launch["state"], agent.launch["respawned"]) == ("launching", 0)
    assert agent.user not in agent.hub.restarting
    assert agent.send()["status"] == "held"
    assert agent.register().status_code == 200
    assert agent.row["flavor"] == "pi" and agent.launch["state"] == "registered"


def test_a_switch_refused_after_its_session_was_written_removes_it(agent, monkeypatch, tmp_path):
    write = handoff.write

    def busy_meanwhile(item):
        path = write(item)
        assert path.is_file()
        agent.hub.registry[agent.user] = {"status": "working"}
        return path

    monkeypatch.setattr(handoff, "write", busy_meanwhile)
    r = agent.switch()
    assert r.status_code == 502 and r.json()["detail"]["status"] == "failed" and "became working" in r.text
    assert not list((tmp_path / "pi").rglob("*.jsonl")) and not list((tmp_path / "handoffs").rglob("*.json"))


def test_a_respawn_without_an_answer_is_not_called_a_failure(agent):
    def lost():
        raise tmux.Uncertain("timed out")

    r = agent.switch(lost)
    detail = r.json()["detail"]
    assert r.status_code == 502 and detail["status"] == "unknown"
    assert "not known whether the pane was respawned" in detail["error"] and "timed out" in detail["error"]
    assert agent.row["flavor"] == "claude" and agent.launch["respawned"] == 2
    assert agent.send()["status"] == "held"


def test_a_harness_that_ends_at_once_is_a_failure_that_keeps_the_hold(agent, monkeypatch):
    monkeypatch.setattr(occupant, "launch_ended", lambda pane, token: token == agent.launch["token"])
    r = agent.switch(front="bash")
    detail = r.json()["detail"]
    assert r.status_code == 502 and detail["status"] == "failed" and "started and ended" in detail["error"]
    assert agent.send()["status"] == "held"


@pytest.mark.parametrize("front, code, status, said", [
    ("pi", 200, "registering", "has not registered yet"),
    ("bash", 502, "unknown", "bash is in front in its pane; it may still start"),
    ("agy", 502, "unknown", "agy is in front in its pane"),
])
def test_a_harness_that_did_not_register_in_time(agent, front, code, status, said):
    r = agent.switch(front=front)
    body = r.json() if code == 200 else r.json()["detail"]
    assert (r.status_code, body["status"]) == (code, status) and said in (body.get("warning") or body["error"])
    assert agent.row["flavor"] == "pi" and agent.send()["status"] == "held"


def test_a_prompt_in_the_new_pane_is_named_at_once(agent, monkeypatch):
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 20.0)
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False, **k: (
        "Trust this folder?\n1. Trust and continue\n2. Open restricted", None))
    r = agent.switch(force=True, front="codex", to="codex")
    assert r.status_code == 200, r.text
    assert r.json()["applied"] is True and r.json()["status"] == "blocked"
    assert "workspace trust prompt" in r.json()["warning"] and "messages are held" in r.json()["warning"]


def test_the_fence_is_down_while_the_harness_starts(agent, monkeypatch):
    """A stop then goes to the new pane, and the switch does not say it succeeded."""
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 1.5)
    real, seen = agent.hub.blocking_prompt_error, []

    def look(node, row):
        if not seen:
            assert agent.user not in agent.hub.restarting
            seen.append(agent.client.post(f"/agents/{agent.user}/stop").status_code)
        return real(node, row)

    monkeypatch.setattr(agent.hub, "blocking_prompt_error", look)
    def kill(pane):
        in_front(monkeypatch, pane, "bash")
        return tmux.respawn_pane(pane)

    monkeypatch.setattr(tmux, "kill_pane", kill)
    r = agent.switch()
    assert seen == [200]
    assert r.status_code == 502 and r.json()["detail"]["status"] == "unknown"


def test_a_late_registration_of_the_old_harness_does_not_undo_a_switch(agent):
    """serval: it overwrote pi, and the held message failed as another agent's."""
    sent = []
    r = agent.switch(lambda: sent.append(agent.send()))
    assert r.json()["status"] == "registering" and sent[0]["status"] == "held"
    late = agent.register(flavor="claude", agent_id="switch-src", launch=None)
    assert late.status_code == 409 and "may still run" in late.json()["detail"]["error"]
    assert agent.row["flavor"] == "pi" and agent.launch["state"] == "launching"
    # The launched harness may still leave its session out at first, and take a name.
    assert agent.register(agent_id=None, launch=None).status_code == 200
    r = agent.register(requested_user="newname")
    assert r.status_code == 200 and r.json()["renamed_from"] == agent.user
    agent.hub.drain("newname")
    assert db.get_message(agent.hub.conn, sent[0]["message_id"])["status"] == "delivered"


@pytest.mark.parametrize("meanwhile", ["it registers", "another launch begins"])
def test_what_happens_during_the_last_look_at_the_pane_is_reported(agent, monkeypatch, meanwhile):
    still = agent.hub.try_snapshot

    def look(node, fresh=False):
        snap = still(node, fresh=fresh)
        launch = agent.launch
        if fresh and launch and launch["respawned"] == 1 and launch["state"] == "launching" and not did:
            did.append(True)
            if meanwhile == "it registers":
                assert agent.register().status_code == 200
            else:
                db.held.begin_launch(agent.hub.conn, agent.user, "restart", node=launch["node"], tmux_pane="0:1.0",
                                     tmux_server=launch["tmux_server"], flavor="pi")
        return snap

    did = []
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 0.0)
    monkeypatch.setattr(agent.hub, "blocking_prompt_error", lambda *a: None)
    monkeypatch.setattr(agent.hub, "try_snapshot", look)
    r = agent.switch()
    assert did == [True]
    if meanwhile == "it registers":
        assert r.status_code == 200 and r.json()["status"] == "switched" and "warning" not in r.json()
    else:
        detail = r.json()["detail"]
        assert r.status_code == 502 and detail["status"] == "superseded" and "held until" not in detail["error"]


def test_a_switch_whose_launch_was_replaced_writes_nothing(agent):
    source = agent.row
    begin = lambda to: db.held.begin_launch(  # noqa: E731
        agent.hub.conn, agent.user, "switch", node=source["node"], tmux_pane=source["tmux_pane"],
        tmux_server=source["tmux_server"], flavor=to).token
    first, second = begin("pi"), begin("codex")
    assert db.held.record_switch(agent.hub.conn, first, source, "pi", "pi-1", None, "C-m") is False
    assert agent.row == source and agent.launch["token"] == second and agent.launch["respawned"] == 0
    # A token of another agent's launch is no better.
    other = {**source, "user_id": register(agent.client, "0:2.0", flavor="claude", agent_id="other")}
    assert db.held.record_switch(agent.hub.conn, second, other, "codex", None, None, "C-m") is False
    assert agent.launch["respawned"] == 0 and db.get_recipient(agent.hub.conn, other["user_id"])["flavor"] == "claude"


@pytest.mark.parametrize("column", ["node", "tmux_pane", "tmux_server"])
def test_an_agent_that_moved_during_the_switch_is_not_rewritten(agent, column):
    def move():
        agent.hub.conn.execute(f"UPDATE recipients SET {column}='elsewhere' WHERE user_id=?", (agent.user,))
        agent.hub.conn.commit()

    r = agent.switch(move)
    assert r.status_code == 502 and r.json()["detail"]["status"] == "unknown", r.text
    assert (agent.row["flavor"], agent.row[column]) == ("claude", "elsewhere")
