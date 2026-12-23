"""Restarting an agent on another machine: that machine looks for the typed
messages in its own transcripts, and no transcript text comes back."""

import json
import time

import pytest

from agent_swarm import db, handoff, node, nodes, protocol, transcript_check
from tests.test_remote import TABLE, answer, connect, in_thread, remote_hub  # noqa: F401 - a fixture

SESSION = "fake-session-1"
SECRET = "the owner's private words"
RESTART = {"force": True, "dry_run": False}
SEEN = "or mark them seen on the agent page"


def line(text, ts=None, session=SESSION):
    return json.dumps({"type": "user", "sessionId": session, "timestamp": ts or time.time() + 1,
                       "message": {"content": text}}) + "\n"


class Mac:
    """The other machine: the real node executor over its own Claude home,
    which the hub's process does not look in."""

    def __init__(self, tmp_path, monkeypatch):
        self.home, self.patch = tmp_path / "mac-home", monkeypatch
        self.path = self.home / "projects" / "-work" / f"{SESSION}.jsonl"
        self.path.parent.mkdir(parents=True)
        self.executor = node.Executor(nodes.LocalNode("macbook"), node.OpStore(tmp_path / "ops.sqlite"))

    def run(self, frame):
        with self.patch.context() as here:
            here.setenv("CLAUDE_CONFIG_DIR", str(self.home))
            return self.executor.run(frame, time.monotonic())

    def check(self, *messages, used=(), session=SESSION):
        return self.run(protocol.command("c1", "check_typed", 5, pane="%1", flavor="claude", session=session,
                                         messages=[{"typed_at": time.time(), "attachments": False, "typed_text": m}
                                                   for m in messages], used=list(used)))


@pytest.fixture()
def mac(tmp_path, monkeypatch):
    (tmp_path / "hub-home").mkdir()
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "hub-home"))
    return Mac(tmp_path, monkeypatch)


class Far:
    """The hub with the Mac connected and one agent on it, and messages typed into that agent."""

    def __init__(self, app, owner, ws, conn):
        self.app, self.owner, self.ws, self.conn = app, owner, ws, conn

    def typed(self, text):
        thread, out = in_thread(lambda: self.owner.post(
            "/owner/send", json={"recipient": "puffin", "content": text}).json())
        words = answer(self.ws, "deliver", status="ok")["args"]["text"]
        thread.join(5)
        assert out["value"]["status"] == "delivered", out
        return out["value"]["message_id"], words

    def restart(self):
        thread, out = in_thread(lambda: self.owner.post("/agents/puffin/restart", json=RESTART).json())
        answer(self.ws, "check_respawn", status="ok")
        self.out = out
        return thread, out

    def next_command(self):
        def read():
            while (frame := self.ws.receive_json()).get("type") != "command":
                pass
            return frame

        thread, out = in_thread(read)
        thread.join(10)
        assert "value" in out, f"no command came; the restart said {self.out}"
        return out["value"]

    def message(self, message_id):
        return db.get_message(self.conn, message_id)


@pytest.fixture()
def far(remote_hub, tmp_path, monkeypatch, request):  # noqa: F811
    app, owner, token = remote_hub
    monkeypatch.setattr("agent_swarm.routes.agents.RESTART_WAIT", 0.0)
    monkeypatch.setattr(nodes, "CHECK_TYPED_TTL", 1.0)
    conn = db.connect(tmp_path / "db.sqlite")
    db.register(conn, "puffin", "%1", SESSION, flavor="claude", tmux_server="mac-srv", node="macbook")
    features = getattr(request, "param", protocol.FEATURES)
    with connect(owner, token, hello=protocol.hello("macbook", "0.1.0", "mac-srv", ["claude"],
                                                    features=features)) as ws:
        ws.receive_json()
        ws.send_json(protocol.observe("mac-srv", {"%1": {**TABLE["%1"], "cwd": "/work"}}, {"%1": "❯ "}))
        remote = app.state.hub.fleet.get("macbook")
        for _ in range(200):
            if remote._last:
                break
            time.sleep(0.01)
        yield Far(app, owner, ws, conn)
    conn.close()


def refused(far, thread, out):
    """The restart said no: nothing was launched and the fence is down."""
    thread.join(10)
    r = out["value"]
    assert r["status"] == "skipped", r
    assert db.held.launch(far.conn, "puffin") is None and "puffin" not in far.app.state.hub.restarting
    return r["reason"]


def test_a_remote_restart_goes_on_when_the_node_finds_every_message(far, mac):
    far.typed("a first one")  # the owner's first message carries a reminder
    db.held.mark_in_history(far.conn, [(m["id"], "earlier") for m in db.held.unconfirmed(far.conn, "puffin")])
    first, second = far.typed("hello"), far.typed("hello")
    assert first[1] == second[1]
    mac.path.write_text(line(SECRET) + line(first[1]) + line(SECRET) + line(second[1], time.time() + 2))
    thread, out = far.restart()
    asked = far.next_command()
    assert asked["kind"] == "check_typed" and asked["args"]["session"] == SESSION and asked["args"]["pane"] == "%1"
    assert [m["typed_text"] for m in asked["args"]["messages"]] == [first[1], second[1]]
    reply = mac.run(asked)
    far.ws.send_json(reply)
    respawn = far.next_command()
    assert respawn["kind"] == "respawn"
    far.ws.send_json(protocol.result(respawn["op_id"], "ok"))
    thread.join(10)
    assert out["value"]["status"] == "unknown", out  # respawned; nothing registers in this test
    assert [far.message(m)["in_history"] for m, _ in (first, second)] == [1, 1]
    assert len(set(reply["data"]["keys"])) == 2  # each its own turn


def test_a_remote_message_not_in_the_transcript_yet_stops_the_restart(far, mac):
    first, second = far.typed("hello"), far.typed("and this")
    mac.path.write_text(line(first[1]))
    thread, out = far.restart()
    far.ws.send_json(mac.run(far.next_command()))
    assert f"message {second[0]} is not in puffin's transcript yet" in refused(far, thread, out)
    assert (far.message(first[0])["in_history"], far.message(second[0])["history_wait"]) == (1, 1)
    # The turn is used: the next check sends its key, and asks only for the other message.
    thread, out = far.restart()
    asked = far.next_command()
    assert [m["typed_text"] for m in asked["args"]["messages"]] == [second[1]] and len(asked["args"]["used"]) == 1
    far.ws.send_json(mac.run(asked))
    refused(far, thread, out)


def test_a_transcript_missing_on_the_node_is_said_with_the_node_s_name(far, mac):
    message, _ = far.typed("hello")
    thread, out = far.restart()
    far.ws.send_json(mac.run(far.next_command()))
    reason = refused(far, thread, out)
    assert "cannot be checked: node macbook: its transcript was not found" in reason and SEEN in reason
    assert far.message(message)["history_wait"] == 1


@pytest.mark.parametrize("far", [tuple(f for f in protocol.FEATURES if f != "check_typed")], indirect=True)
def test_an_older_node_is_not_asked_and_the_reason_says_to_update_it(far):
    far.typed("hello")
    thread, out = far.restart()  # a check_typed that is never answered would say so instead
    assert "update Buzz on macbook" in refused(far, thread, out)


def test_a_node_that_does_not_answer_in_time_stops_only_this_restart(far, monkeypatch):
    far.typed("hello")
    monkeypatch.setattr(nodes, "CHECK_TYPED_TTL", -3.0)  # the hub waits 5 s more than this
    thread, out = far.restart()
    asked = far.next_command()
    # The hub serves other requests meanwhile.
    began = time.monotonic()
    assert far.owner.get("/recipients").status_code == 200 and time.monotonic() - began < 1.5
    assert thread.is_alive()
    assert "no result from node macbook" in refused(far, thread, out)
    # Its late answer changes nothing.
    far.ws.send_json(protocol.result(asked["op_id"], "ok", keys=["1.000:late"]))
    assert far.owner.get("/recipients").status_code == 200
    assert db.held.unconfirmed(far.conn, "puffin")


def test_a_node_that_drops_out_during_the_check_stops_the_restart(far):
    far.typed("hello")
    thread, out = far.restart()
    far.next_command()
    far.app.state.hub.fleet.get("macbook").fence("disconnected")
    assert "cannot be checked: disconnected" in refused(far, thread, out)


def test_a_node_that_is_offline_stops_the_restart(remote_hub, tmp_path):  # noqa: F811
    app, owner, _ = remote_hub
    conn = db.connect(tmp_path / "db.sqlite")
    db.register(conn, "puffin", "%1", SESSION, flavor="claude", tmux_server="mac-srv", node="macbook")
    r = owner.post("/agents/puffin/restart", json=RESTART).json()
    assert r["status"] == "skipped" and "macbook" in r["reason"]
    conn.close()


def test_an_agent_that_registers_again_during_the_check_is_not_restarted(far, mac):
    _, words = far.typed("hello")
    mac.path.write_text(line(words))
    thread, out = far.restart()
    asked = far.next_command()
    db.register(far.conn, "puffin", "%1", "fake-session-2", flavor="claude", tmux_server="mac-srv", node="macbook")
    far.ws.send_json(mac.run(asked))
    assert "registration changed while its messages were checked" in refused(far, thread, out)


@pytest.mark.parametrize("data", [
    {}, {"keys": None}, {"keys": "ab"}, {"keys": [1]}, {"keys": [""]}, {"keys": ["a", "b"]}, {"keys": ["used"]}])
def test_an_answer_that_does_not_fit_the_question_confirms_nothing(data):
    remote = nodes.RemoteNode.__new__(nodes.RemoteNode)
    remote.name, remote.features = "macbook", frozenset(protocol.FEATURES)
    remote._call = lambda *a, **k: protocol.result("c", "ok", **data)
    with pytest.raises(nodes.Unavailable, match="cannot use"):
        remote.check_typed("%1", "claude", SESSION, [{"typed_text": "hello"}], ["used"])


# ---- the node's reply never carries transcript text ----


def test_the_reply_holds_only_a_time_and_a_digest_per_message(mac):
    mac.path.write_text(line(SECRET) + line("hello") + line(SECRET))
    reply = mac.check("hello", "not there")
    assert set(reply) == {"type", "op_id", "status", "error", "data"} and reply["error"] is None
    assert list(reply["data"]) == ["keys"]
    (key,) = reply["data"]["keys"]
    stamp, digest = key.split(":")
    assert float(stamp) and len(digest) == 16 and int(digest, 16) >= 0
    # A turn that no message matched leaves no trace, not even its digest.
    assert mac.check("not there")["data"] == {"keys": []}


@pytest.mark.parametrize("case, why", [
    ("other session", "does not name that session inside"),
    ("two files", "there are 2 claude transcripts"),
    ("link", "is behind a symbolic link"),
    ("long line", "has a line over 200 characters"),
    ("too much", "holds over 100 characters of conversation"),
    ("no access", "could not be read: Permission denied"),
    ("a fault that quotes it", "could not be read (ValueError)"),
])
def test_a_reason_never_quotes_the_transcript(mac, tmp_path, monkeypatch, case, why):
    mac.path.write_text(line(SECRET) + line("hello"))
    if case == "other session":
        mac.path.write_text(line(SECRET, session="fake-session-9"))
    elif case == "two files":
        (mac.home / "projects" / "-other").mkdir()
        (mac.home / "projects" / "-other" / mac.path.name).write_text(line(SECRET))
    elif case == "link":
        mac.path.rename(tmp_path / "elsewhere.jsonl")
        mac.path.symlink_to(tmp_path / "elsewhere.jsonl")
    elif case == "long line":
        mac.path.write_text(line("hello") + line(SECRET * 20))
        monkeypatch.setattr(handoff, "MAX_LINE_CHARS", 200)
    elif case == "too much":
        mac.path.write_text(line(SECRET * 5))
        monkeypatch.setattr(handoff, "MAX_READ_CHARS", 100)
    elif case == "no access":
        def closed(*a):
            raise PermissionError(13, "Permission denied", f"/{SECRET}")
        monkeypatch.setattr(handoff, "received_turns", closed)
    else:
        monkeypatch.setattr(handoff, "received_turns", lambda *a: [int(SECRET)])
    reply = mac.check("hello")
    assert reply["status"] == "failed" and why in reply["error"], reply
    assert SECRET not in json.dumps(reply) and "keys" not in reply["data"]


def test_the_hub_s_own_machine_uses_the_same_matcher(mac, monkeypatch):
    asked = []
    monkeypatch.setattr(transcript_check, "turn_keys", lambda *a: asked.append(a) or ["k"])
    assert nodes.LocalNode("hub").check_typed("%1", "claude", SESSION, [{}], []) == ["k"]
    assert mac.check("hello")["data"] == {"keys": ["k"]}
    assert len(asked) == 2
