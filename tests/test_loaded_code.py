"""Which machines run other Buzz code than the hub (#1188)."""

import json
import subprocess
import sys

import pytest

from agent_swarm import db, loaded_code, protocol
from test_remote import connect, remote_hub  # noqa: F401 - a fixture


@pytest.fixture(scope="module")
def node_code():
    """What a real node process says it runs, in its hello."""
    script = ("import json; from types import SimpleNamespace as N; from agent_swarm import config, node; "
              "local = N(server_id=lambda: None, spawn_dirs=[]); "
              "d = node.Daemon(config.Settings(hub='http://hub', token='t', node='macbook'), N(local=local)); "
              "print(json.dumps(d.hello()['code']))")
    done = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def hello(code):
    return protocol.hello("macbook", "0.1.0", "mac-srv", ["claude"], code=code)


def outdated(owner):
    """What the page and `buzz nodes` say, which must agree. The hashes stay in the hub."""
    page = next(n for n in owner.get("/api/state").json()["nodes"] if n["name"] == "macbook")
    listed = owner.get("/nodes").json()["nodes"][0]
    assert "code" not in page and "code" not in listed
    assert page["outdated"] == listed["outdated"]
    return page["outdated"]


def test_a_node_reports_the_files_it_uses_and_no_others(node_code):
    assert {"node.py", "nodes.py", "input_guard.py", "tmux.py", "protocol.py", "model_switch.py"} <= set(node_code)
    # A change to the CLI, the hub's routes or its database is not the node's.
    assert not [f for f in node_code if f in ("client.py", "server.py", "hub.py") or f.startswith(("routes/", "db/"))]


def test_a_node_with_the_hubs_code_is_current_and_an_older_one_is_not(remote_hub, node_code):  # noqa: F811
    _, owner, token = remote_hub
    assert not outdated(owner)  # enrolled, never connected: nothing is known
    with connect(owner, token, hello=hello(node_code)) as ws:
        ws.receive_json()
        assert not outdated(owner)
    with connect(owner, token, hello=hello({**node_code, "input_guard.py": "0" * 16})) as ws:
        ws.receive_json()
        assert outdated(owner)
    # A file that the hub does not have any more.
    with connect(owner, token, hello=hello({**node_code, "gone.py": "0" * 16})) as ws:
        ws.receive_json()
        assert outdated(owner)


def test_an_offline_node_keeps_its_last_known_answer(remote_hub, node_code):  # noqa: F811
    app, owner, token = remote_hub
    for code, expected in (({**node_code, "tmux.py": "0" * 16}, True), (node_code, False)):
        with connect(owner, token, hello=hello(code)) as ws:
            ws.receive_json()
        app.state.hub.fleet.remove("macbook")
        assert outdated(owner) is expected


@pytest.mark.parametrize("silent", [None, {}, "x", ["node.py"], {"node.py": 1}])
def test_a_node_that_does_not_say_is_out_of_date(remote_hub, node_code, silent):  # noqa: F811
    _, owner, token = remote_hub
    with connect(owner, token, hello=hello(node_code)) as ws:
        ws.receive_json()
        assert not outdated(owner)
    old = hello(silent)
    if silent is None:
        del old["code"]  # as a node from before this change
    with connect(owner, token, hello=old) as ws:
        ws.receive_json()
        assert outdated(owner)  # and not what it said before


def test_a_node_updated_before_the_hub_restarts_is_not_behind(tmp_path, monkeypatch):
    monkeypatch.setattr(loaded_code, "PACKAGE", tmp_path)
    (tmp_path / "node.py").write_text("old")
    (tmp_path / "hub.py").write_text("old")
    hub = loaded_code.HubCode()
    hub.LOOK_S = 0
    old = loaded_code._hashes([tmp_path / "node.py"])
    (tmp_path / "node.py").write_text("new")
    new = loaded_code._hashes([tmp_path / "node.py"])
    assert not hub.outdated(new)
    assert not hub.outdated(old)  # as old as the running hub: the hub's own line tells of the update
    after = loaded_code.HubCode()
    assert after.outdated(old) and not after.outdated(new)


def test_a_database_from_before_gets_the_column(tmp_path):
    path = tmp_path / "db.sqlite"
    conn = db.connect(path)
    db.set_node_token(conn, "macbook", "t")
    conn.execute("ALTER TABLE nodes DROP COLUMN code")
    conn.commit()
    conn.close()
    assert db.list_nodes(db.connect(path))[0]["code"] is None
