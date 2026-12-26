import json

import pytest

from agent_swarm import db, nodes, tmux, unblock, unblock_judge, unblock_monitor
from agent_swarm.db import unblock as store
from test_stuck import block, crew
from test_unblock import view

TEXT = "Give feedback?\n[y] Yes [n] Dismiss"
ANSWER = '{"rule":"survey","key":"n","why":"Decline feedback."}'


@pytest.fixture
def watch(crew, monkeypatch):
    monkeypatch.setattr(unblock, "idle", lambda *_: True)
    m = crew.hub.unblock
    crew.words, crew.keys = [], []
    monkeypatch.setattr(m, "_start", m._worker)
    monkeypatch.setattr(tmux, "look", lambda pane: (view(TEXT), None))
    monkeypatch.setattr(tmux, "press", lambda pane, key: crew.keys.append(key))
    monkeypatch.setattr(unblock_judge, "policy", lambda: "No feedback")
    monkeypatch.setattr(unblock_judge, "claude", lambda data: crew.words.append(data) or ANSWER)
    assert crew.client.get("/unblock").json() == {"enabled": False, "looks": []}
    assert crew.client.put("/unblock", json={"enabled": True}).json()["enabled"]
    block(crew)
    return crew


def test_one_look_then_progress(watch):
    watch.minutes(11)
    assert watch.lines() and not watch.told("owner") and not watch.words
    watch.minutes(9)
    watch.tick(4)
    assert watch.keys == ["n"], (store.history(watch.hub.conn), db.blockages(watch.hub.conn))
    assert len(watch.words) == 1
    watch.blocked.clear()
    watch.tick(10)
    assert not watch.told("owner")
    [event] = watch.client.get("/unblock").json()["looks"]
    assert event["key"] == "n" and event["result"] == "cleared"
    assert "No feedback" not in str(event)


def test_no_progress_push_once(watch):
    watch.minutes(23)
    assert watch.keys == ["n"] and len(watch.words) == 1
    assert len(watch.told("owner")) == len(watch.told("heron")) == 1
    assert "a feedback survey" in watch.told("owner")[0]["content"]


@pytest.mark.parametrize("case", ["login", "policy", "overlap"])
def test_no_candidate_notifies_at_ten(watch, monkeypatch, case):
    if case == "login":
        monkeypatch.setattr(tmux, "look", lambda _: (view("Sign in with code: SECRET"), None))
    elif case == "policy":
        monkeypatch.setattr(unblock_judge, "policy", lambda: None)
    else:
        watch.hub.unblock.owner_input(db.get_recipient(watch.hub.conn, "otter"))
    watch.minutes(11)
    assert not watch.keys and not watch.words
    [msg] = watch.told("owner")
    assert "SECRET" not in str(msg)


@pytest.mark.parametrize("case", ["screen", "policy", "owner", "epoch", "off", "lost", "bad", "wrong", "ask"])
def test_veto_under_lock(watch, monkeypatch, case):
    def decide(data):
        watch.words.append(data)
        if case == "screen":
            monkeypatch.setattr(tmux, "look", lambda _: (view(" " + TEXT), None))
        if case == "policy":
            monkeypatch.setattr(unblock_judge, "policy", lambda: "Changed")
        if case == "owner":
            watch.hub.unblock.owner_input(db.get_recipient(watch.hub.conn, "otter"))
        if case == "epoch":
            monkeypatch.setattr(tmux, "server_id", lambda: "other")
        if case == "off":
            watch.client.put("/unblock", json={"enabled": False})
        if case == "lost":
            raise TimeoutError
        if case == "bad":
            return ANSWER + "extra"
        if case == "wrong":
            return ANSWER.replace('"n"', '"y"')
        if case == "ask":
            return '{"rule":"ask","key":null,"why":"Unclear."}'
        return ANSWER
    monkeypatch.setattr(unblock_judge, "claude", decide)
    watch.minutes(23)
    assert not watch.keys and len(watch.words) == 1
    assert len(watch.told("owner")) == 1


def test_restart_never_repeats_attempt(watch):
    watch.minutes(11)
    conn = watch.hub.conn
    ident = db.blockages(conn)["otter"]["id"]
    assert store.reserve(conn, ident)
    assert not store.reserve(conn, ident)
    watch.hub.unblock = unblock_monitor.Monitor(watch.hub)
    watch.minutes(11)
    assert not watch.keys and not watch.words
    assert len(watch.told("owner")) == 1


def test_cap(watch, monkeypatch):
    monkeypatch.setattr(store, "LIMIT", 1)
    block(watch, "%3", "vole")
    watch.minutes(23)
    assert len(watch.words) == len(watch.keys) == 1


def test_older_node_never_gets_a_command():
    node = object.__new__(nodes.RemoteNode)
    node.features = frozenset()
    assert not node.unblock_offer("%1", "server", "claude", None, None).key
    assert not node.unblock_choose("%1", "server", "claude", None, None, "stamp", "survey", "n")


def test_node_round_trip_dedup_and_screen_mismatch(tmp_path, monkeypatch):
    import time
    from agent_swarm import node, protocol
    monkeypatch.setattr(unblock, "idle", lambda *_: True)
    monkeypatch.setattr(tmux, "server_id", lambda: "epoch")
    monkeypatch.setattr(tmux, "look", lambda pane: (view(TEXT), None))
    sent = []
    monkeypatch.setattr(tmux, "press", lambda pane, key: sent.append(key))
    ex = node.Executor(nodes.LocalNode("far"), node.OpStore(tmp_path / "ops.sqlite"))
    remote = object.__new__(nodes.RemoteNode)
    remote.features = {"unblock"}
    def call(kind, ttl, **args):
        frame = protocol.command(nodes.new_op_id(), kind, ttl, **args)
        result = ex.run(frame, time.monotonic())
        assert ex.run(frame, time.monotonic()) == result
        return result
    remote._call = call
    target = ("%3", "epoch", "claude", "test", "Opus")
    offer = remote.unblock_offer(*target)
    assert offer.key == "n"
    assert remote.unblock_choose(*target, offer.stamp, offer.rule, offer.key)
    monkeypatch.setattr(tmux, "look", lambda pane: (view(TEXT + " "), None))
    assert not remote.unblock_choose(*target, offer.stamp, offer.rule, offer.key)
    assert sent == ["n"]


def test_settings_are_owner_only(client):
    remote = client.__class__(client.app, client=("10.0.0.9", 5000))
    assert remote.put("/unblock", json={"enabled": True}).status_code in (401, 403)
    assert remote.get("/unblock").status_code in (401, 403)
    assert client.put("/unblock", json={"enabled": "true"}).status_code == 422


@pytest.mark.parametrize("first,expected", [(unblock_judge.Failure("timeout"), True), ("", False), (ANSWER, False),
                                            ('{"rule":"ask","key":null,"why":"No."}', False)])
def test_only_provider_failure_falls_back(watch, monkeypatch, first, expected):
    tried = []
    monkeypatch.setattr(unblock_judge, "claude", lambda data: first)
    monkeypatch.setattr(unblock_judge, "pi", lambda data: tried.append(data) or ANSWER)
    watch.minutes(21)
    assert len(tried) == int(expected)
    assert watch.keys == (["n"] if expected or first == ANSWER else [])


def test_wait_at_usage_limit_always_notifies(watch, monkeypatch):
    monkeypatch.setattr(tmux, "look", lambda _: (view("Usage limit reached\n[1] Stop and wait"), None))
    monkeypatch.setattr(unblock_judge, "claude", lambda _: '{"rule":"wait","key":"1","why":"Limit."}')
    watch.minutes(21)
    assert watch.keys == ["1"]
    watch.blocked.clear()
    watch.tick(5)
    [notice] = watch.told("owner")
    assert "Stop and wait" in notice["content"]


def test_changed_screen_no_fallback(watch, monkeypatch):
    def lost(_):
        monkeypatch.setattr(tmux, "look", lambda _: (view("Sign in with this code"), None))
        return unblock_judge.Failure("timeout")
    monkeypatch.setattr(unblock_judge, "claude", lost)
    monkeypatch.setattr(unblock_judge, "pi", lambda _: pytest.fail("called fallback"))
    watch.minutes(22)
    assert not watch.keys and len(watch.told("owner")) == 1


def test_both_providers_down_one_push(watch, monkeypatch, caplog):
    caplog.set_level("INFO", logger="agent_swarm.unblock")
    calls = []
    def down(name, label):
        return lambda data: calls.append(name) or unblock_judge.Failure(label)
    monkeypatch.setattr(unblock_judge, "claude", down("Claude", "timeout"))
    monkeypatch.setattr(unblock_judge, "pi", down("Pi", "login"))
    watch.minutes(30)
    assert calls == ["Claude", "Pi"] and not watch.keys
    assert len(watch.told("owner")) == 1
    [event] = watch.client.get("/unblock").json()["looks"]
    for label in ("Claude: timeout", "Pi: login"):
        assert label in caplog.text and label in event["result"]
