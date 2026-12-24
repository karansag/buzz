"""The owner and the queen hear about an agent that lost its pane with open work."""

import asyncio
import subprocess
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from agent_swarm import client as cli, db, nodes, restore, server, tmux
from agent_swarm import hub as hub_module
from agent_swarm.tmux import no_server  # the real one: conftest fakes tmux.no_server
from helpers import register

PANES = ("%1", "%2", "%3", "%4")


class Swarm:
    """A hub whose tmux, clock and restarts the test controls."""

    def __init__(self, client, monkeypatch, db_path):
        self.client, self.db_path = client, db_path
        self.panes = {p: "claude" for p in PANES}
        self.server = "srv-1"
        self.now = 1_000_000.0
        self.mono = 5_000.0
        monkeypatch.setattr(tmux, "server_id", lambda: self.server)
        monkeypatch.setattr(tmux, "pane_table", lambda: {
            p: {"label": p, "command": command, "title": "", "cwd": "/work"} for p, command in self.panes.items()})
        monkeypatch.setattr(tmux, "kill_pane", lambda pane: (self.panes.pop(pane), (True, None))[1])
        monkeypatch.setattr(hub_module.time, "time", lambda: self.now)
        monkeypatch.setattr(hub_module.time, "monotonic", lambda: self.mono)

    @property
    def hub(self):
        return self.client.app.state.hub

    def tick(self, n=1, seconds=5):
        for _ in range(n):
            self.now += seconds
            self.mono += seconds
            asyncio.run(self.hub.monitor_tick())

    def restart_hub(self):
        app = server.create_app(self.db_path, monitor=False)
        calls = self.client._calls
        self.client = TestClient(app, client=("127.0.0.1", 50000))
        self.client._calls = calls

    def agent(self, pane, name, **fields):
        return register(self.client, pane, name, flavor="claude", agent_id=f"session-{name}", **fields)

    def task(self, title, assignee, status="open"):
        task = self.client.post("/tasks", json={"title": title, "assignee": assignee}).json()["task"]
        if status != "open":
            self.client.patch(f"/tasks/{task['id']}", json={"status": status})
        return task["id"]

    def team(self, queen, *members):
        team = self.client.post("/teams", json={"name": f"team-{queen or 'none'}"}).json()["team"]
        for m in (queen, *members):
            if m:
                assert self.client.post(f"/agents/{m}/team", json={"team_id": team["id"]}).status_code == 200
        if queen:
            assert self.client.patch(f"/teams/{team['id']}", json={"queen": queen}).status_code == 200
        return team["id"]

    def reports(self, recipient):
        messages = self.client.get("/messages", params={"user": recipient, "limit": 200}).json()["messages"]
        return [m for m in reversed(messages) if m["recipient"] == recipient and m["context"] == "pane lost"]


@pytest.fixture
def swarm(client, monkeypatch, tmp_path):
    return Swarm(client, monkeypatch, tmp_path / "db.sqlite")


@pytest.fixture
def crew(swarm):
    """heron is the queen of otter and vole; both members hold a task."""
    for pane, name in zip(PANES, ("heron", "otter", "vole")):
        swarm.agent(pane, name)
    swarm.team("heron", "otter", "vole")
    swarm.otter_tasks = swarm.task("Fix the upload", "otter", "picked_up"), swarm.task("Write it up", "otter")
    swarm.vole_task = swarm.task("Count the bees", "vole")
    swarm.tick()
    return swarm


def test_the_owner_and_the_queen_get_one_message_with_what_they_need(crew):
    seen = crew.now
    del crew.panes["%2"]
    crew.tick(6)
    [to_owner], [to_queen] = crew.reports("owner"), crew.reports("heron")
    text = to_owner["content"]
    first, second = crew.otter_tasks
    assert "**otter lost its pane while it held an open task.**" in text
    assert f"on {crew.hub.fleet.local.name}" in text
    assert f"- #{first} Fix the upload (picked up)" in text and f"- #{second} Write it up (open)" in text
    assert hub_module.time.strftime("%Y-%m-%d %H:%M", hub_module.time.localtime(seen)) in text
    assert "`buzz restore otter --apply`" in text
    assert "vole" not in text
    # The owner reads it in the agent's own thread; the queen's comes from the hub.
    assert to_owner["sender"] == "otter" and to_queen["sender"] == "hub"
    assert to_queen["content"] == text and to_queen["status"] == "delivered"
    pasted = [c for c in crew.client._calls if "lost its pane" in c[1]]
    assert [c[0] for c in pasted] == ["%1"]


def test_the_restore_command_in_the_message_is_one_buzz_takes(crew, monkeypatch):
    del crew.panes["%2"]
    crew.tick(3)
    command = crew.reports("owner")[0]["content"].rsplit("`", 2)[1].split()
    ran = []
    monkeypatch.setattr(cli, "cmd_restore", lambda args: ran.append((args.handle, args.apply)) or 0)
    assert command[0] == "buzz" and cli.main(command[1:]) == 0
    assert ran == [("otter", True)]


def test_a_death_is_reported_once_across_a_hub_restart(crew):
    del crew.panes["%2"]
    crew.tick(3)
    crew.restart_hub()
    crew.tick(3)
    assert len(crew.reports("owner")) == len(crew.reports("heron")) == 1


def test_a_death_while_the_hub_is_down_is_reported_when_it_is_back(crew):
    del crew.panes["%2"]
    crew.restart_hub()
    crew.tick(3)
    assert len(crew.reports("owner")) == 1


def test_a_restored_agent_that_dies_again_is_reported_again(crew):
    del crew.panes["%2"]
    crew.tick(3)
    crew.panes["%9"] = "claude"
    crew.agent("%9", "otter")
    crew.tick(2)
    del crew.panes["%9"]
    crew.tick(3)
    assert len(crew.reports("owner")) == 2


def test_an_agent_without_open_tasks_dies_quietly(crew):
    for task in crew.otter_tasks:
        crew.client.patch(f"/tasks/{task}", json={"status": "done", "note": "see the page"})
    del crew.panes["%2"]
    crew.tick(3)
    # Nor is it reported for work it is given after its pane was gone.
    crew.task("Too late", "otter")
    crew.tick(3)
    assert crew.reports("owner") == []


def test_agents_already_dead_when_this_hub_first_looks_are_not_reported(swarm):
    swarm.agent("%2", "otter")
    swarm.task("Old work", "otter")
    del swarm.panes["%2"]
    swarm.tick(3)
    assert swarm.reports("owner") == []


def test_a_bare_shell_is_not_a_lost_pane(crew):
    crew.panes["%2"] = "bash"
    crew.tick(3)
    assert crew.reports("owner") == []


@pytest.mark.parametrize("end", ["stop", "retire", "unregister"])
def test_a_deliberate_end_is_not_reported(crew, end):
    if end == "unregister":
        assert crew.client.delete("/recipients/otter").status_code == 200
        del crew.panes["%2"]
    else:
        r = crew.client.post(f"/agents/otter/{end}")
        assert r.status_code == 200 and not r.json()["already_stopped"]
        assert "%2" not in crew.panes
    crew.tick(2)
    crew.restart_hub()
    crew.tick(20)
    assert crew.reports("owner") == [] and crew.reports("heron") == []


def test_a_tick_during_a_stop_does_not_report_it(crew, monkeypatch):
    kill = tmux.kill_pane

    def slow_kill(pane):
        crew.tick()  # still alive
        result = kill(pane)
        crew.tick(3)  # gone, and the stop has not returned yet
        return result

    monkeypatch.setattr(tmux, "kill_pane", slow_kill)
    crew.client.post("/agents/otter/stop")
    crew.tick(20)
    assert crew.reports("owner") == []


def test_an_old_look_at_a_stopped_remote_agent_does_not_count_as_a_death(crew):
    """A remote node's snapshot can still show the pane seconds after the kill."""
    crew.client.post("/agents/otter/stop")
    crew.panes["%2"] = "claude"
    crew.tick(2)
    del crew.panes["%2"]
    crew.tick(20)
    assert crew.reports("owner") == []


def settle_history(crew, user_id):
    """Mark the messages typed into the agent as seen in its conversation,
    as the owner can: a restart or switch otherwise waits for its transcript."""
    hub = crew.client.app.state.hub
    for m in db.held.unconfirmed(hub.conn, user_id):
        assert crew.client.post(f"/api/messages/{m['id']}/seen").status_code == 200


@pytest.mark.parametrize("ok", [True, False])
def test_a_restart_is_not_reported(crew, monkeypatch, ok):
    monkeypatch.setattr("agent_swarm.routes.agents.RESTART_WAIT", 0.0)

    def respawn(pane, *args, **kwargs):
        del crew.panes[pane]  # the pane is gone for a moment, or for good
        crew.tick(3)
        return (True, None) if ok else (False, "no")

    monkeypatch.setattr(tmux, "respawn_pane", respawn)
    settle_history(crew, "otter")
    r = crew.client.post("/agents/otter/restart", json={"force": True, "dry_run": False})
    assert r.json()["status"] == ("unknown" if ok else "failed"), r.json()
    crew.tick(20)
    assert crew.reports("owner") == []


def test_a_harness_switch_is_not_reported(crew, monkeypatch):
    from agent_swarm import handoff

    plan = SimpleNamespace(skip=None, route="seed", pane="%2", session_path="/handoffs/otter-1", session_id=None, fingerprint="a",
                           describe=lambda: {"fingerprint": "a", "skip": None, "route": "seed", "session_id": None})
    monkeypatch.setattr(nodes.LocalNode, "respawn", lambda *a: nodes.Result("ok"))
    monkeypatch.setattr(handoff, "plan", lambda *a, **k: plan)

    def apply(item, respawn, **options):
        respawn("/w", "codex")
        del crew.panes["%2"]
        crew.tick(3)
        crew.panes["%2"] = "codex"
        return "ok", None

    monkeypatch.setattr(handoff, "apply", apply)
    settle_history(crew, "otter")
    r = crew.client.post("/agents/otter/switch", json={"to": "codex", "force": True, "fingerprint": "a"})
    assert r.status_code == 200, r.text
    crew.tick(20)
    assert crew.reports("owner") == []


def test_a_running_restore_holds_the_report_and_a_failed_one_releases_it(crew):
    del crew.panes["%2"], crew.panes["%3"]
    body = {"user_ids": ["otter", "vole"], "seconds": 600}
    assert crew.client.post("/recipients/restoring", json=body).status_code == 200
    crew.tick(3)
    assert crew.reports("owner") == []
    # otter came back; vole did not.
    crew.panes["%9"] = "claude"
    crew.agent("%9", "otter")
    crew.client.post("/recipients/restoring", json={**body, "seconds": 0})
    crew.tick(3)
    [report] = crew.reports("owner")
    assert "vole" in report["content"] and "otter" not in report["content"]


def test_a_restore_that_never_finishes_holds_the_report_only_so_long(crew):
    del crew.panes["%2"]
    crew.client.post("/recipients/restoring", json={"user_ids": ["otter"], "seconds": 60})
    crew.tick(10)
    assert crew.reports("owner") == []
    crew.tick(5)
    assert len(crew.reports("owner")) == 1


def test_the_restore_command_tells_the_hub_before_and_after(fake_hub, monkeypatch):
    step = restore.Step("resume otter", target="%1", launch="claude", agent={"handle": "otter"})
    during = []
    monkeypatch.setattr(restore, "apply", lambda *a, **k: during.extend(fake_hub.calls) or restore.Outcome(0))
    args = SimpleNamespace(apply=True, stagger=2)
    assert cli._run_restore([step], args, []) == 0
    sent = [(path, kw["json"]) for _, path, kw in fake_hub.calls]
    assert sent[0][0] == sent[1][0] == "/recipients/restoring" and len(during) == 1
    assert sent[0][1]["user_ids"] == ["otter"] and sent[0][1]["seconds"] > 60
    assert sent[1][1] == {"user_ids": ["otter"], "seconds": 0}
    # A hub that does not know the request does not stop the restore.
    fake_hub.handler = lambda *a: (404, {"detail": "not found"})
    assert cli._run_restore([step], args, []) == 0


def test_a_node_may_only_hold_its_own_agents(crew):
    token = crew.client.post("/nodes/macbook/token").json()["token"]
    r = crew.client.post("/recipients/restoring", json={"user_ids": ["otter"], "seconds": 60},
                         headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403


def test_an_unreachable_node_is_not_a_dead_pane(crew, monkeypatch):
    mac = nodes.LocalNode("macbook")
    crew.hub.fleet.add(mac)
    crew.agent("%4", "stoat", node="macbook")
    crew.task("Mac work", "stoat")
    crew.tick()

    def asleep():
        raise nodes.Unavailable("node macbook has not reported for 60s")

    monkeypatch.setattr(mac, "snapshot", asleep)
    crew.tick(5)
    crew.hub.fleet.remove("macbook")  # disconnected
    crew.tick(5)
    assert crew.reports("owner") == []
    # Back, and now it says the pane is gone.
    crew.hub.fleet.add(nodes.LocalNode("macbook"))
    del crew.panes["%4"]
    crew.tick(3)
    [report] = crew.reports("owner")
    assert "run on macbook: `buzz restore stoat --apply`" in report["content"]


@pytest.mark.parametrize("server_after", [None, "srv-2"])
def test_a_lost_tmux_server_gives_one_summary(crew, server_after):
    crew.server = server_after
    # A new server hands out the same pane ids again, to other panes.
    crew.panes = {"%2": "claude"} if server_after else {}
    crew.tick(6)
    [report] = crew.reports("owner")
    assert "**2 agents lost their panes while they held open tasks.**" in report["content"]
    assert "**otter**" in report["content"] and "**vole**" in report["content"]
    # The queen went with them: nothing is pasted or recorded as failed.
    assert crew.reports("heron") == []


def test_panes_that_end_on_both_sides_of_a_look_share_one_message(crew):
    del crew.panes["%2"]
    crew.tick()
    del crew.panes["%3"]
    crew.tick(5)
    assert len(crew.reports("owner")) == len(crew.reports("heron")) == 1


def test_each_queen_hears_only_about_its_own_team(swarm):
    for pane, name in zip(PANES, ("heron", "otter", "crane", "vole")):
        swarm.agent(pane, name)
    swarm.team("heron", "otter")
    swarm.team("crane", "vole")
    swarm.task("a", "otter"), swarm.task("b", "vole")
    swarm.tick()
    del swarm.panes["%2"], swarm.panes["%4"]
    swarm.tick(3)
    [to_heron], [to_crane], [to_owner] = (swarm.reports(u) for u in ("heron", "crane", "owner"))
    assert "otter" in to_heron["content"] and "vole" not in to_heron["content"]
    assert "vole" in to_crane["content"] and "otter" not in to_crane["content"]
    assert "otter" in to_owner["content"] and "vole" in to_owner["content"]


def test_a_dead_queen_is_reported_to_the_owner_only(crew):
    crew.task("Queen's work", "heron")
    del crew.panes["%1"]
    pasted = len(crew.client._calls)
    crew.tick(3)
    assert "**heron lost its pane" in crew.reports("owner")[0]["content"]
    assert crew.reports("heron") == [] and len(crew.client._calls) == pasted


@pytest.mark.parametrize("queen", ["shell", "none"])
def test_without_a_running_queen_only_the_owner_is_told(crew, queen):
    if queen == "shell":
        crew.panes["%1"] = "bash"
    else:
        crew.client.patch(f"/teams/{crew.client.get('/teams').json()['teams'][0]['id']}", json={"queen": None})
    pasted = len(crew.client._calls)
    del crew.panes["%2"]
    crew.tick(3)
    assert len(crew.reports("owner")) == 1 and crew.reports("heron") == []
    assert len(crew.client._calls) == pasted


def test_nothing_is_restored(crew):
    del crew.panes["%2"]
    crew.tick(3)
    assert crew.client._spawns == []


def test_an_agent_without_a_session_is_not_given_a_restore_command(swarm):
    register(swarm.client, "%2", "otter")
    swarm.task("a", "otter")
    swarm.tick()
    del swarm.panes["%2"]
    swarm.tick(3)
    [report] = swarm.reports("owner")
    assert "no saved session" in report["content"] and "--apply" not in report["content"]


def test_a_renamed_agent_keeps_its_sighting(crew):
    crew.agent("%2", "badger")
    del crew.panes["%2"]
    crew.tick(3)
    assert "**badger lost its pane" in crew.reports("owner")[0]["content"]


# ---- a tmux that does not answer ---------------------------------------------


def test_a_tmux_too_slow_to_answer_is_not_a_dead_pane(crew, monkeypatch):
    monkeypatch.setattr(tmux, "no_server", lambda: False)
    panes, crew.panes = crew.panes, {}
    crew.tick(3)  # the pane list timed out, the server id did not
    crew.server = None
    crew.tick(3)  # both did
    crew.panes, crew.server = panes, "srv-1"
    crew.tick(3)
    assert crew.reports("owner") == []


def test_no_server_tells_an_absent_tmux_from_a_silent_one(monkeypatch, tmp_path):
    def answer(result):
        def run(*args, **kwargs):
            if isinstance(result, BaseException):
                raise result
            return result
        monkeypatch.setattr(tmux.subprocess, "run", run)
        return no_server()

    failed = lambda err: subprocess.CalledProcessError(1, "tmux", stderr=err)  # noqa: E731
    assert answer(FileNotFoundError())
    assert answer(failed("no server running on /tmp/tmux-1000/default"))
    assert answer(failed("error connecting to /tmp/tmux-1000/default (No such file or directory)"))
    assert not answer(subprocess.TimeoutExpired("tmux", 2))
    assert not answer(failed("server exited unexpectedly"))
    assert not answer(subprocess.CompletedProcess("tmux", 0, "", ""))
