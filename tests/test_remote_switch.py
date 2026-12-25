"""Switching the harness of an agent on another machine: its node reads the
transcript, writes the new session and launches it, on its own files."""

import json
import threading
import time
from pathlib import Path

import pytest

from agent_swarm import codex_launch, config, db, first_delivery, handoff, node, nodes, occupant, protocol, restore, tmux
from tests.test_remote import connect, in_thread, remote_hub  # noqa: F401 - a fixture

SESSION = "fake-session-1"
SECRET = "remember 4417"
PROCESS = occupant.Occupant("100", "1", 0.0)
SERVER = "mac-srv"
STEPS = ["handoff_plan", "check_respawn", "handoff_write", "handoff_launch"]


def line(text, session=SESSION):
    return json.dumps({"type": "user", "sessionId": session, "message": {"role": "user", "content": text}}) + "\n"


class Mac:
    """The other machine: the real node executor over its own homes, which
    the hub's process does not look in."""

    def __init__(self, tmp_path, monkeypatch, recipients):
        self.patch, self.root = monkeypatch, tmp_path / "mac"
        self.work = str(tmp_path / "work")
        self.source = self.root / "claude" / "projects" / "-work" / f"{SESSION}.jsonl"
        self.source.parent.mkdir(parents=True)
        self.source.write_text(line(SECRET))
        self.executor = node.Executor(nodes.LocalNode("macbook"), node.OpStore(tmp_path / "ops.sqlite"),
                                      recipients=recipients)
        self.asked, self.replies, self.launched = [], [], []
        self.front, self.target = "claude", "pi"
        self.cwd, self.process, self.respawn, self.before = self.work, PROCESS, (True, None), lambda frame: None

    def table(self):
        return {"%1": {"label": "a:0.0", "command": self.front, "title": "", "cwd": self.cwd}}

    def files(self):
        return sorted(str(p.relative_to(self.root)) for p in self.root.rglob("*") if p.is_file())

    def run(self, frame):
        with self.patch.context() as here:
            for name, folder in (("CLAUDE_CONFIG_DIR", "claude"), ("PI_CODING_AGENT_DIR", "pi"),
                                 ("AGENT_SWARM_HANDOFF_DIR", "handoffs")):
                here.setenv(name, str(self.root / folder))
            here.setenv("AGENT_SWARM_PI_COMMAND", "NODE_KEY=node-secret pi")  # its own setting
            here.setattr(tmux, "server_id", lambda: SERVER)
            here.setattr(tmux, "pane_table", self.table)
            here.setattr(tmux, "respawn_pane", self.respawned)
            for name in ("tag_pane", "rename_window"):  # its pane ids are also those of live panes here
                here.setattr(tmux, name, lambda *a: (True, None))
            here.setattr(occupant, "read", lambda pane, flavor: (self.process, None))
            here.setattr(occupant, "not_idle", lambda *a: None)
            self.asked.append(frame)
            self.before(frame)
            self.replies.append(self.executor.run(frame, time.monotonic()))
            return self.replies[-1]

    def respawned(self, pane, cwd, launch):
        self.launched.append(launch)
        self.front = "claude" if "claude --" in launch else self.target
        return self.respawn

    def kinds(self):
        return [frame["kind"] for frame in self.asked]


class Far:
    def __init__(self, app, owner, ws, conn, mac):
        self.app, self.owner, self.ws, self.conn, self.mac = app, owner, ws, conn, mac
        self.lost = set()  # kinds of command whose answer never arrives
        threading.Thread(target=self.serve, daemon=True).start()

    def serve(self):
        try:
            while True:
                frame = self.ws.receive_json()
                if frame.get("type") == "command":
                    reply = self.mac.run(frame)
                    if frame["kind"] == "handoff_launch":  # the new harness is seen in the pane
                        self.ws.send_json(protocol.observe(SERVER, self.mac.table(), {"%1": "> "}))
                    if frame["kind"] not in self.lost:
                        self.ws.send_json(reply)
        except Exception:  # noqa: BLE001 - the socket closed: the test is over
            pass

    def ask(self, **body):
        thread, out = in_thread(lambda: self.owner.post("/agents/puffin/switch", json={"to": "pi", "force": True, **body}))
        thread.join(20)
        assert "value" in out, out
        return out["value"]

    def switch(self, **body):
        seen = self.ask(dry_run=True, **body)
        assert seen.status_code == 200, seen.text
        self.mac.asked.clear()
        return self.ask(fingerprint=seen.json()["plan"]["fingerprint"], **body)

    @property
    def row(self):
        return db.get_recipient(self.conn, "puffin")


@pytest.fixture()
def far(remote_hub, tmp_path, monkeypatch, request):  # noqa: F811
    app, owner, token = remote_hub
    monkeypatch.setattr("agent_swarm.routes.agents.RESTART_WAIT", 0.0)
    monkeypatch.setattr(nodes, "HANDOFF_TTL", 5.0)
    for name in ("CLAUDE_CONFIG_DIR", "PI_CODING_AGENT_DIR", "AGENT_SWARM_HANDOFF_DIR"):
        monkeypatch.setenv(name, str(tmp_path / "hub"))
    conn = db.connect(tmp_path / "db.sqlite")
    db.register(conn, "puffin", "%1", SESSION, flavor="claude", tmux_server=SERVER, node="macbook",
                harness_process=PROCESS.key)
    mac = Mac(tmp_path, monkeypatch, lambda: owner.get("/recipients").json()["recipients"])
    db.set_cwd(conn, "puffin", mac.work)
    with connect(owner, token, hello=protocol.hello("macbook", "0.1.0", SERVER, ["claude", "pi"], features=getattr(
            request, "param", protocol.FEATURES))) as ws:
        ws.receive_json()
        ws.send_json(protocol.observe(SERVER, mac.table(), {"%1": "❯ "}))
        remote = app.state.hub.fleet.get("macbook")
        for _ in range(200):
            if remote._last:
                break
            time.sleep(0.01)
        yield Far(app, owner, ws, conn, mac)
        assert not (tmp_path / "hub").exists()  # nothing on the hub's side
    conn.close()


def test_the_node_plans_writes_and_launches(far):
    before = far.mac.files()
    seen = far.ask(dry_run=True)
    assert seen.status_code == 200 and seen.json()["plan"]["turns"] == 1, seen.text
    assert far.mac.files() == before and far.mac.kinds() == ["handoff_plan", "check_respawn"]
    r = far.switch()
    assert r.status_code == 200 and r.json()["status"] == "registering", r.text
    assert far.mac.kinds() == STEPS
    plan = r.json()["plan"]
    session, *note = sorted(set(far.mac.files()) - set(before), reverse=True)
    assert session.startswith("pi/sessions/") and plan["session_id"] in session and str(far.mac.root / session) == plan["session_path"]
    assert len(note) == 1 and note[0].startswith("handoffs/")
    assert SECRET in (far.mac.root / session).read_text() and far.mac.source.read_text() == line(SECRET)
    launch = db.held.launch(far.conn, "puffin")
    assert plan["session_id"] in far.mac.launched[0] and launch["token"] in far.mac.launched[0]
    assert (far.row["flavor"], far.row["agent_id"]) == ("pi", plan["session_id"])


def test_no_transcript_text_and_no_command_with_keys_leaves_the_node(far, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_PI_COMMAND", "API_KEY=private-key pi")
    assert far.switch().status_code == 200
    said = json.dumps(far.mac.replies)
    assert "API_KEY=private-key pi" in far.mac.launched[0]
    assert "private-key" not in said and "node-secret" not in said and SECRET not in said
    # Nor does the hub name a file: only the agent's folder, which the node compares with its pane's.
    sent = json.dumps([{k: v for k, v in f["args"].items() if k != "agent"} for f in far.mac.asked])
    assert str(far.mac.root) not in sent


@pytest.mark.parametrize("command", [None, "HUB=1 pi --mine"])
def test_a_switch_and_a_later_restart_start_the_same_command(far, monkeypatch, command):
    """The switch used the node's setting, the restart the hub's."""
    if command:
        monkeypatch.setenv("AGENT_SWARM_PI_COMMAND", command)
    assert far.switch().status_code == 200
    restarted = restore.resume_launch(far.row).command
    assert f"&& {restarted} " in far.mac.launched[0] and restarted.startswith(command or "pi ")
    assert "node-secret" not in far.mac.launched[0]


def test_codex_is_looked_up_with_the_hub_s_command_each_time(far, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_CODEX_COMMAND", "codex --search")
    seen = []

    def resolve(pane, cwd):
        seen.append(config.harness_command("codex"))
        return codex_launch.Launch((0, 177, 4), "openai", seen[-1])

    monkeypatch.setattr(codex_launch, "resolve", resolve)
    plan = far.ask(dry_run=True, to="codex").json()["plan"]
    asked = far.mac.asked[0]
    keep = {**asked, "op_id": "p2", "args": {**asked["args"], "dry_run": False, "fingerprint": plan["fingerprint"]}}
    monkeypatch.setenv("AGENT_SWARM_CODEX_COMMAND", "codex --another")  # what the node itself would say
    kept = far.mac.run(keep)["data"]["plan"]["session_id"]
    r = far.mac.run(protocol.command("w1", "handoff_write", 5, pane="%1", plan_id=kept, force=True))
    assert r["status"] == "ok", r
    assert seen == ["codex --search"] * 3 and config.harness_command("codex") == "codex --another"


def test_the_same_write_again_makes_nothing_new(far):
    assert far.switch().status_code == 200
    files, replies = far.mac.files(), far.mac.replies[-2:]
    assert [far.mac.run(frame) for frame in far.mac.asked[2:4]] == replies
    assert far.mac.files() == files and len(far.mac.launched) == 1


@pytest.mark.parametrize("case, why", [
    ("another session", "is not registered on this machine"),
    ("another machine", "is not registered on this machine"),
    ("another pane", "is not registered on this machine"),
    ("nobody", "is not registered on this machine"),
    ("another folder", "the folder of puffin's pane is not"),
    ("another process", "is not the process that registered"),
    ("gone", "no longer runs in its pane"),
])
def test_a_transcript_is_read_only_for_an_agent_registered_and_running_there(far, monkeypatch, case, why):
    mac = far.mac
    rows = mac.executor.recipients()
    row = next(r for r in rows if r["user_id"] == "puffin")
    change = {"another session": {"agent_id": "fake-session-2"}, "another machine": {"node": "raspberrypi"},
              "another pane": {"tmux_pane": "%7"}}.get(case)
    if change:
        mac.executor.recipients = lambda: [{**row, **change}]
    elif case == "nobody":
        mac.executor.recipients = lambda: []
    elif case == "another folder":
        mac.cwd = "/elsewhere"
    elif case == "another process":
        mac.process = occupant.Occupant("200", "2", 0.0)
    else:
        mac.table = lambda: {}
    monkeypatch.setattr(handoff, "find_source", lambda *a: pytest.fail("the transcript was looked for"))
    r = far.ask(dry_run=True)
    assert r.status_code == 409 and why in r.json()["detail"]["error"], r.text
    assert mac.kinds() == ["handoff_plan"]


def test_a_transcript_behind_a_link_is_refused(far, tmp_path):
    far.mac.source.rename(tmp_path / "elsewhere.jsonl")
    far.mac.source.symlink_to(tmp_path / "elsewhere.jsonl")
    r = far.ask(dry_run=True)
    assert r.status_code == 409 and "behind a symbolic link" in r.json()["detail"]["error"]


def test_a_session_folder_behind_a_link_is_not_written(far, tmp_path):
    (tmp_path / "elsewhere").mkdir()
    (far.mac.root / "pi").mkdir()
    (far.mac.root / "pi" / "sessions").symlink_to(tmp_path / "elsewhere")
    r = far.switch()
    assert r.status_code == 502 and "behind a symbolic link" in r.json()["detail"]["error"], r.text
    assert not list((tmp_path / "elsewhere").rglob("*")) and far.mac.launched == [] and far.row["flavor"] == "claude"


def test_a_conversation_that_went_on_needs_a_new_plan(far):
    fingerprint = far.ask(dry_run=True, force=False).json()
    assert "plan" not in fingerprint  # not idle: the hub has no activity for it
    fingerprint = far.ask(dry_run=True).json()["plan"]["fingerprint"]
    before = far.mac.files()
    far.mac.source.write_text(line("something else"))
    r = far.ask(fingerprint=fingerprint)
    assert r.status_code == 409 and r.json()["detail"]["changed"], r.text
    assert far.mac.files() == before and "handoff_write" not in far.mac.kinds()


def test_the_launch_compares_the_screen_the_hub_knows_by_then(far):
    """A long write takes a while: the screen of the plan is old by then."""
    hub = far.app.state.hub

    def meanwhile(frame):
        hub.registry["puffin"] = {"status": "idle", "hash": f"during {frame['kind']}"}

    hub.registry["puffin"] = {"status": "idle", "hash": "first"}
    far.mac.before = meanwhile
    assert far.switch(force=False).status_code == 200
    assert far.mac.asked[-1]["args"]["expected"]["idle_hash"] == "during handoff_write"


@pytest.mark.parametrize("where", ["the hub refuses", "the node refuses", "the write is not answered", "the plan is gone"])
def test_the_files_go_when_nothing_was_launched(far, monkeypatch, where):
    before = far.mac.files()
    if where == "the hub refuses":  # the agent wrote a message while the session was written
        def meanwhile(frame):
            if frame["kind"] == "handoff_write":
                far.conn.execute("INSERT INTO messages(sender, recipient, content, ts, status) "
                                 "VALUES('puffin', 'owner', 'still here', ?, 'delivered')", (time.time(),))
                far.conn.commit()
        far.mac.before = meanwhile
    elif where == "the node refuses":
        far.mac.respawn = (False, "no such pane")
    elif where == "the write is not answered":
        monkeypatch.setattr(nodes, "HANDOFF_TTL", 1.0)
        far.lost = {"handoff_write"}
    else:
        def restarted(frame):
            if frame["kind"] == "handoff_write":
                far.mac.executor._switches.clear()
        far.mac.before = restarted
    r = far.switch()
    assert r.status_code == 502 and r.json()["detail"]["status"] == "failed", r.text
    assert far.mac.kinds()[-1] == "handoff_discard" and far.mac.files() == before
    assert far.row["flavor"] == "claude" and db.held.launch(far.conn, "puffin") is None


def test_an_unknown_launch_keeps_the_files_and_the_hold(far):
    far.lost = {"handoff_launch"}
    r = far.switch()
    assert r.status_code == 502 and r.json()["detail"]["status"] == "unknown", r.text
    assert len(far.mac.launched) == 1 and "handoff_discard" not in far.mac.kinds()
    assert any(f.startswith("pi/sessions/") for f in far.mac.files())
    assert db.held.launch(far.conn, "puffin")["state"] == "launching"


def test_files_of_a_switch_the_hub_left_are_removed_by_the_next_plan(far):
    before = far.mac.files()
    plan = far.ask(dry_run=True).json()["plan"]
    asked = far.mac.asked[0]
    again = {**asked, "op_id": "p2", "args": {**asked["args"], "dry_run": False, "fingerprint": plan["fingerprint"]}}
    kept = far.mac.run(again)["data"]["plan"]["session_id"]
    assert far.mac.run(protocol.command("w1", "handoff_write", 5, pane="%1", plan_id=kept, force=True))["status"] == "ok"
    assert far.mac.files() != before
    far.mac.run({**asked, "op_id": "p3"})  # a preview meanwhile changes nothing
    assert far.mac.files() != before
    far.mac.run({**again, "op_id": "p4"})
    assert far.mac.files() == before


@pytest.mark.parametrize("far", [tuple(f for f in protocol.FEATURES if f != gone) for gone in ("handoff", "hub_commands")],
                         indirect=True)
def test_an_older_node_is_not_asked_and_the_reason_says_to_update_it(far):
    r = far.ask(dry_run=True)
    assert r.status_code == 409 and "update Buzz on macbook" in r.json()["detail"]["error"]
    assert far.mac.asked == []
    [row] = [r for r in far.owner.get("/api/state").json()["recipients"] if r["user_id"] == "puffin"]
    assert "update Buzz on macbook" in row["no_switch"]


@pytest.mark.parametrize("far", [protocol.FEATURES, tuple(f for f in protocol.FEATURES if f != "handoff_return")],
                         indirect=True, ids=["new", "older"])
def test_an_older_node_that_always_converts_is_not_told_the_option(far, request):
    r = far.ask(dry_run=True, convert=True)
    assert r.status_code == 200, r.text
    asked = next(each for each in far.mac.asked if each["kind"] == "handoff_plan")
    assert ("convert" in asked["args"]["options"]) == ("new" in request.node.name)


def test_the_node_continues_the_earlier_session_there(far):
    source = json.dumps({**json.loads(line(SECRET)), "uuid": "u", "parentUuid": None}) + "\n"
    far.mac.source.write_text(source)
    there = far.switch().json()["plan"]
    db.register(far.conn, "puffin", "%1", there["session_id"], flavor="pi", tmux_server=SERVER, node="macbook",
                harness_process=PROCESS.key)
    seen = far.ask(to="claude", dry_run=True)
    assert seen.status_code == 200, seen.text
    seen = seen.json()["plan"]
    assert seen["returns"] and seen["return_note"].startswith("it was on claude before and continues a copy of that session")
    r = far.switch(to="claude")
    assert r.status_code == 200, r.text
    copy = Path(r.json()["plan"]["session_path"])
    assert SECRET in copy.read_text() and far.mac.source.read_text() == source and SECRET not in r.text
    assert (far.row["flavor"], far.row["agent_id"]) == ("claude", r.json()["plan"]["session_id"])


def test_the_dashboard_can_offer_the_switch_for_a_node_that_can(far):
    [row] = [r for r in far.owner.get("/api/state").json()["recipients"] if r["user_id"] == "puffin"]
    assert row["no_switch"] is None


def test_the_way_back_on_another_machine_needs_its_pane_closed(far):
    """The hub cannot see there whether a launch is over, unless its pane is gone."""
    assert far.switch().status_code == 200
    far.mac.front = "zsh"

    def report():
        far.ws.send_json(protocol.observe(SERVER, far.mac.table(), {}))

    def go_back():
        thread, out = in_thread(lambda: far.owner.post("/agents/puffin/resume", json={"source": True, "apply": True}))
        while thread.is_alive():
            report()
            thread.join(0.1)
        return out["value"]

    r = go_back()
    assert r.status_code == 409 and "Close that pane" in r.json()["detail"]["error"], r.text
    far.mac.table = lambda: {"%2": {"label": "a:0.1", "command": "zsh", "title": "", "cwd": far.mac.work}}
    spawned = []
    far.mac.patch.setattr(tmux, "spawn_window", lambda command, cwd: spawned.append((command, cwd)) or (
        tmux.Created("%3", "a:1.0", SERVER), None))
    r = go_back()
    assert r.status_code == 200, r.text
    assert SESSION in spawned[0][0] and spawned[0][1] == far.mac.work
    assert (far.row["flavor"], far.row["agent_id"], far.row["tmux_pane"]) == ("claude", SESSION, "%3")


def test_a_node_gives_agy_its_conversation_from_its_own_disk(far, monkeypatch, tmp_path):
    """The hub names the plan, and has none of the text."""
    typed = []
    monkeypatch.setenv("ANTIGRAVITY_APP_DATA_DIR", str(tmp_path / "mac" / "agy"))
    monkeypatch.setattr(first_delivery, "refusal", lambda pane, token: None if token == db.held.launch(
        far.conn, "puffin")["token"] else "another launch")
    monkeypatch.setattr(tmux, "deliver", lambda pane, text, **k: typed.append(text) or (True, None))
    hub = far.app.state.hub
    far.mac.target = "agy"
    r = far.switch(to="agy")
    assert r.status_code == 200 and "first message" in r.json()["plan"]["given_note"], r.text
    in_thread(lambda: hub.drain("puffin"))[0].join(10)
    assert len(typed) == 1 and SECRET in typed[0]
    assert far.mac.asked[-1]["kind"] == "first_give" and SECRET not in json.dumps(far.mac.asked + far.mac.replies)
    assert SECRET not in far.mac.launched[0] and SECRET not in json.dumps(db.held.launch(far.conn, "puffin"))


@pytest.mark.parametrize("far", [tuple(f for f in protocol.FEATURES if f != "first_message")], indirect=True)
def test_a_node_without_the_first_message_seeds_agy_with_files_as_before(far):
    far.mac.target = "agy"
    r = far.switch(to="agy")
    assert r.status_code == 200 and not r.json()["plan"]["given"], r.text
    assert "give_message" not in far.mac.asked[0]["args"]["options"]
    assert " -i " in far.mac.launched[0] and db.held.launch(far.conn, "puffin")["first"] is None
