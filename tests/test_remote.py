"""The hub end of a node's socket: auth on the handshake, commands as futures,
observations as snapshots, fencing when a connection is replaced or dropped."""

import threading
import time
from contextlib import contextmanager
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from agent_swarm import client as cli
from agent_swarm import db, nodes, occupant, protocol, server, tmux


@pytest.fixture()
def remote_hub(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_MONITOR_INTERVAL", "0.2")
    monkeypatch.setattr(tmux, "server_id", lambda: "hub-srv")
    monkeypatch.setattr(tmux, "resolve_pane", lambda t: (t, t))
    monkeypatch.setattr(tmux, "pane_table", lambda: {})
    monkeypatch.setattr(nodes, "DELIVER_TTL", 1.0)
    monkeypatch.setattr(nodes, "COMMAND_TTL", 1.0)
    app = server.create_app(tmp_path / "db.sqlite", monitor=False)
    owner = TestClient(app, client=("127.0.0.1", 40000))
    token = owner.post("/nodes/macbook/token").json()["token"]
    return app, owner, token


TABLE = {"%1": {"label": "a:0.0", "command": "claude", "title": "✳ working"}}


@contextmanager
def connect(owner, token, name="macbook", hello=None):
    """An accepted node socket that has said hello; the welcome is left to read."""
    with owner.websocket_connect("/nodes/ws", headers={"Authorization": f"Bearer {token}"}) as ws:
        ws.send_json(hello or protocol.hello(name, "0.1.0", "mac-srv", ["claude"]))
        yield ws


def in_thread(fn):
    """Run an HTTP call that will block on the socket in another thread."""
    out = {}

    def run():
        try:
            out["value"] = fn()
        except Exception as e:  # noqa: BLE001 - surfaced by the test
            out["error"] = e

    t = threading.Thread(target=run, daemon=True)
    t.start()
    return t, out


def answer(ws, kind, **result):
    """Wait for the next command of `kind` on the socket and reply."""
    for _ in range(50):
        frame = ws.receive_json()
        if frame.get("type") == "command" and frame["kind"] == kind:
            ws.send_json(protocol.result(frame["op_id"], **result))
            return frame
    raise AssertionError(f"no {kind} command arrived")


def test_the_handshake_needs_the_nodes_token_and_a_matching_hello(remote_hub):
    app, owner, token = remote_hub
    with pytest.raises(WebSocketDisconnect):
        with owner.websocket_connect("/nodes/ws"):
            pass
    with pytest.raises(WebSocketDisconnect):
        with owner.websocket_connect("/nodes/ws", headers={"Authorization": "Bearer nope"}):
            pass
    with pytest.raises(WebSocketDisconnect):
        with connect(owner, token, hello=protocol.hello("laptop", "0.1.0", None, [])) as ws:
            ws.receive_json()
    assert app.state.hub.fleet.get("macbook") is None


def test_a_connected_node_is_welcomed_observed_and_listed(remote_hub):
    app, owner, token = remote_hub
    with connect(owner, token) as ws:
        welcome = ws.receive_json()
        assert welcome["type"] == "welcome" and welcome["watch"] == []
        assert welcome["interval"] == pytest.approx(0.2)
        node = app.state.hub.fleet.get("macbook")
        assert isinstance(node, nodes.RemoteNode) and node.harnesses == ["claude"]
        listed = owner.get("/nodes").json()["nodes"][0]
        assert listed["connected"] is True and listed["version"] == "0.1.0"
        assert [n["name"] for n in owner.get("/api/state").json()["nodes"]] == [tmux.local_node(), "macbook"]
        with pytest.raises(nodes.Unavailable, match="not reported"):
            node.snapshot()
        ws.send_json(protocol.observe("mac-srv", TABLE, {"%1": "the screen"}))
        for _ in range(50):
            time.sleep(0.01)
            if node._last:
                break
        snap = node.snapshot()
        assert snap.server == "mac-srv" and snap.live == {"%1"} and snap.title("%1") == "✳ working"
        assert node.capture("%1", "mac-srv") == ("the screen", None)
    for _ in range(50):
        time.sleep(0.01)
        if app.state.hub.fleet.get("macbook") is None:
            break
    assert app.state.hub.fleet.get("macbook") is None
    assert owner.get("/nodes").json()["nodes"][0]["connected"] is False


def test_registering_and_messaging_an_agent_on_a_node_goes_over_the_socket(remote_hub):
    app, owner, token = remote_hub
    remote = TestClient(app, client=("100.64.0.9", 1), headers={"Authorization": f"Bearer {token}"})
    with connect(owner, token) as ws:
        ws.receive_json()  # welcome
        ws.send_json(protocol.observe("mac-srv", TABLE, {"%1": "❯ "}))
        # Registering resolves the pane on the node, then tags it there.
        t, out = in_thread(lambda: remote.post(
            "/register", json={"tmux_pane": "a:0.0", "node": "macbook", "requested_user": "puffin"}
        ).json())
        resolve = answer(ws, "resolve", status="ok", pane="%1", label="a:0.0", tmux_server="mac-srv")
        assert resolve["args"] == {"target": "a:0.0"}
        tag = answer(ws, "tag_pane", status="ok")
        assert tag["args"]["pane"] == "%1" and tag["args"]["tmux_server"] == "mac-srv"
        t.join(5)
        assert out["value"]["user_id"] == "puffin" and out["value"]["tmux_pane"] == "%1"
        # The node is told to watch its new agent's pane.
        watch = ws.receive_json()
        assert watch == protocol.watch([{"pane": "%1", "tmux_server": "mac-srv"}])
        row = next(r for r in owner.get("/recipients").json()["recipients"] if r["user_id"] == "puffin")
        assert row["alive"] is True and row["node"] == "macbook"

        # A message from the owner becomes a deliver command carrying the message id.
        t, out = in_thread(lambda: owner.post("/owner/send", json={"recipient": "puffin", "content": "hello there"}).json())
        cmd = answer(ws, "deliver", status="ok")
        assert cmd["args"]["pane"] == "%1" and cmd["args"]["tmux_server"] == "mac-srv"
        assert cmd["args"]["text"].startswith("[agent-msg from owner] ")
        assert "hello there" in cmd["args"]["text"]
        assert cmd["ttl"] == 1.0
        t.join(5)
        assert out["value"]["status"] == "delivered"
        # Each attempt has its own operation id, under the message's id.
        assert cmd["op_id"].split(".")[0] == str(out["value"]["message_id"])

        # The node's own uncertainty is kept as such.
        t, out = in_thread(lambda: owner.post("/owner/send", json={"recipient": "puffin", "content": "again"}).json())
        answer(ws, "deliver", status="unknown", error="submit key timed out")
        t.join(5)
        assert out["value"]["status"] == "unknown" and "submit key" in out["value"]["delivery_error"]

        # No answer within the ttl is unknown too, and nothing is resent.
        t, out = in_thread(lambda: owner.post("/owner/send", json={"recipient": "puffin", "content": "silence"}).json())
        cmd = ws.receive_json()
        assert cmd["kind"] == "deliver"
        t.join(10)
        assert out["value"]["status"] == "unknown" and "within" in out["value"]["delivery_error"]
        msgs = owner.get("/messages").json()["messages"]
        assert [m["status"] for m in msgs[:3]] == ["unknown", "unknown", "delivered"]


def test_a_dropped_connection_leaves_in_flight_deliveries_unknown_and_agents_offline(remote_hub):
    app, owner, token = remote_hub
    with connect(owner, token) as ws:
        ws.receive_json()
        ws.send_json(protocol.observe("mac-srv", TABLE, {"%1": "❯ "}))
        t, out = in_thread(lambda: owner.post("/register", json={"tmux_pane": "%1", "node": "macbook", "requested_user": "puffin"}).json())
        answer(ws, "resolve", status="ok", pane="%1", label="a:0.0", tmux_server="mac-srv")
        answer(ws, "tag_pane", status="ok")
        t.join(5)
        ws.receive_json()  # watch
        t, out = in_thread(lambda: owner.post("/owner/send", json={"recipient": "puffin", "content": "x"}).json())
        assert ws.receive_json()["kind"] == "deliver"
        # The socket closes before the node answers.
    t.join(5)
    assert out["value"]["status"] == "unknown" and "disconnected" in out["value"]["delivery_error"]
    for _ in range(50):
        time.sleep(0.01)
        if app.state.hub.fleet.get("macbook") is None:
            break
    row = next(r for r in owner.get("/recipients").json()["recipients"] if r["user_id"] == "puffin")
    assert row["alive"] is False and "not connected" in row["offline_reason"]
    held = owner.post("/owner/send", json={"recipient": "puffin", "content": "y"}).json()
    assert held["status"] == "held" and "not connected" in held["delivery_error"]


def test_a_silent_node_reads_as_unobservable(remote_hub):
    app, owner, token = remote_hub
    with connect(owner, token) as ws:
        ws.receive_json()
        ws.send_json(protocol.observe("mac-srv", TABLE, {"%1": "❯ "}))
        t, out = in_thread(lambda: owner.post("/register", json={"tmux_pane": "%1", "node": "macbook", "requested_user": "puffin"}).json())
        answer(ws, "resolve", status="ok", pane="%1", label="a:0.0", tmux_server="mac-srv")
        answer(ws, "tag_pane", status="ok")
        t.join(5)
        assert next(r for r in owner.get("/recipients").json()["recipients"] if r["user_id"] == "puffin")["alive"]
        time.sleep(0.2 * protocol.STALE_AFTER + 0.3)
        row = next(r for r in owner.get("/recipients").json()["recipients"] if r["user_id"] == "puffin")
        assert row["alive"] is False and "cannot observe" in row["offline_reason"]
        ws.send_json(protocol.observe("mac-srv", None, {}, unavailable="tmux restarting"))
        time.sleep(0.05)
        assert not next(r for r in owner.get("/recipients").json()["recipients"] if r["user_id"] == "puffin")["alive"]


def test_a_newer_connection_replaces_and_fences_the_older(remote_hub):
    app, owner, token = remote_hub
    with connect(owner, token) as first:
        first.receive_json()
        older = app.state.hub.fleet.get("macbook")
        with connect(owner, token) as second:
            second.receive_json()
            newer = app.state.hub.fleet.get("macbook")
            assert newer is not older and newer.generation > older.generation
            assert older.fenced == "replaced by a newer connection"
            assert older.deliver("m", "%1", "mac-srv", "x", purpose="message").status == "unknown"
            # The hub closed the older socket.
            with pytest.raises(WebSocketDisconnect):
                first.receive_json()


def test_rotating_or_revoking_a_token_closes_its_connection(remote_hub):
    app, owner, token = remote_hub
    with connect(owner, token) as ws:
        ws.receive_json()
        node = app.state.hub.fleet.get("macbook")
        owner.post("/nodes/macbook/token")
        assert node.fenced == "token rotated"
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()
        assert app.state.hub.fleet.get("macbook") is None
    with pytest.raises(WebSocketDisconnect):
        with connect(owner, token) as ws:
            ws.receive_json()


def test_fencing_from_another_thread_settles_futures_on_the_loop_and_stops_late_sends():
    import asyncio

    sent = []
    hold = asyncio.Event()

    async def run():
        loop = asyncio.get_running_loop()

        async def send(frame):
            await hold.wait()  # the first send blocks, the rest queue behind the lock
            sent.append(frame)

        async def close():
            sent.append("closed")

        node = nodes.RemoteNode("macbook", 1, loop, send, close, interval=1.0)
        first = loop.create_task(node._submit(protocol.command("a", "capture", 1, pane="%1")))
        second = loop.create_task(node._submit(protocol.command("b", "capture", 1, pane="%1")))
        await asyncio.sleep(0.01)
        assert set(node._pending) == {"a", "b"}
        # Fence from a worker thread, as a token rotation does.
        await asyncio.to_thread(node.fence, "token rotated")
        assert node.fenced == "token rotated"
        await asyncio.sleep(0.01)  # the loop-side part runs
        assert node._pending == {}
        hold.set()
        results = await asyncio.gather(first, second)
        # "a" was mid-send; "b" never went out.
        assert [r["status"] for r in results] == ["unknown", "unknown"]
        assert [f for f in sent if f != "closed"] == [protocol.command("a", "capture", 1, pane="%1")]
        assert "closed" in sent
        # A watch push after the fence is dropped too.
        await node.push_watch([{"pane": "%1"}])
        assert not any(isinstance(f, dict) and f.get("type") == "watch" for f in sent)

    asyncio.run(run())


def test_a_call_that_gave_up_waiting_is_not_sent_late():
    import asyncio

    sent = []

    async def run():
        loop = asyncio.get_running_loop()
        hold = asyncio.Event()

        async def send(frame):
            await hold.wait()
            sent.append(frame)

        node = nodes.RemoteNode("macbook", 1, loop, send, lambda: asyncio.sleep(0), interval=1.0)
        blocker = loop.create_task(node._submit(protocol.command("x", "capture", 1, pane="%1")))
        await asyncio.sleep(0.01)
        # A caller times out and abandons "y" while "y" still waits for the lock.
        waiting = loop.create_task(node._submit(protocol.command("y", "capture", 1, pane="%1")))
        await asyncio.sleep(0.01)
        node._pending.pop("y")  # what _call does on timeout
        hold.set()
        node.resolved(protocol.result("x", "ok"))
        assert (await blocker)["status"] == "ok"
        assert (await waiting)["error"] == "abandoned before it was sent"
        assert [f["op_id"] for f in sent] == ["x"]

    asyncio.run(run())


def test_a_token_revoked_or_rotated_during_the_hello_window_is_refused(remote_hub):
    app, owner, token = remote_hub
    with owner.websocket_connect("/nodes/ws", headers={"Authorization": f"Bearer {token}"}) as ws:
        # Accepted on the old token; the hello has not been sent yet.
        assert owner.delete("/nodes/macbook").status_code == 200
        ws.send_json(protocol.hello("macbook", "0.1.0", "mac-srv", []))
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()
    assert app.state.hub.fleet.get("macbook") is None
    token = owner.post("/nodes/macbook/token").json()["token"]
    with owner.websocket_connect("/nodes/ws", headers={"Authorization": f"Bearer {token}"}) as ws:
        owner.post("/nodes/macbook/token")  # rotated while the hello is pending
        ws.send_json(protocol.hello("macbook", "0.1.0", "mac-srv", []))
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()
    assert app.state.hub.fleet.get("macbook") is None


def test_a_pane_is_paired_with_the_server_that_resolved_it_not_a_cached_one(remote_hub):
    app, owner, token = remote_hub
    remote = TestClient(app, client=("100.64.0.9", 1), headers={"Authorization": f"Bearer {token}"})
    with connect(owner, token) as ws:
        ws.receive_json()
        ws.send_json(protocol.observe("mac-srv", TABLE, {"%1": "❯ "}))
        t, out = in_thread(lambda: remote.post("/register", json={"tmux_pane": "%1", "node": "macbook", "requested_user": "puffin"}).json())
        answer(ws, "resolve", status="ok", pane="%1", label="a:0.0", tmux_server="mac-srv")
        answer(ws, "tag_pane", status="ok")
        t.join(5)
        ws.receive_json()  # watch
        # tmux restarts on the node. The next resolve reports the new server
        # while the hub's last observation still names the old one.
        t, out = in_thread(lambda: remote.get("/whoami", params={"tmux_pane": "%1", "node": "macbook"}).json())
        answer(ws, "resolve", status="ok", pane="%1", label="a:0.0", tmux_server="mac-srv-2")
        t.join(5)
        assert out["value"]["user_id"] is None  # the new %1 is not puffin
        t, out = in_thread(lambda: remote.post("/send", json={"tmux_pane": "%1", "node": "macbook", "recipient": "owner", "content": "x"}))
        answer(ws, "resolve", status="ok", pane="%1", label="a:0.0", tmux_server="mac-srv-2")
        t.join(5)
        assert out["value"].status_code == 404  # not registered under the new server
        # A resolve the node could not do coherently is a retryable 503.
        t, out = in_thread(lambda: remote.get("/whoami", params={"tmux_pane": "%1", "node": "macbook"}))
        answer(ws, "resolve", status="failed", error="tmux restarted while resolving the pane")
        t.join(5)
        assert out["value"].status_code == 503


def test_timed_out_calls_do_not_leak_and_late_results_are_dropped():
    import asyncio

    async def run():
        loop = asyncio.get_running_loop()
        sent = []

        async def send(frame):
            sent.append(frame)

        node = nodes.RemoteNode("macbook", 1, loop, send, lambda: asyncio.sleep(0), interval=1.0)
        before = len(asyncio.all_tasks())
        for i in range(5):
            r = await asyncio.to_thread(node._call, "capture", 0.05, None, pane="%1")
            assert r["status"] == "unknown" and "within" in r["error"]
        await asyncio.sleep(0.05)
        assert node._pending == {}
        assert len(asyncio.all_tasks()) == before
        # A result arriving after the caller gave up finds nothing waiting.
        node.resolved(protocol.result(sent[-1]["op_id"], "ok"))
        assert node._pending == {}
        node.fence("done")
        await asyncio.sleep(0.01)

    asyncio.run(run())


def test_a_node_reports_its_start_folders_and_a_spawn_names_one(remote_hub):
    app, owner, token = remote_hub
    hello = protocol.hello("macbook", "0.1.0", "mac-srv", ["claude"], ["~/agents", "~/orchard"])
    with connect(owner, token, hello=hello) as ws:
        ws.receive_json()
        listed = next(n for n in owner.get("/api/state").json()["nodes"] if n["name"] == "macbook")
        assert listed["spawn_dirs"] == ["~/agents", "~/orchard"]
        r = owner.post("/agents/spawn", json={"flavor": "claude", "node": "macbook", "cwd": "~/work/orchard"})
        assert r.status_code == 422  # the hub's own folders are not the Mac's
        t, out = in_thread(lambda: owner.post(
            "/agents/spawn", json={"flavor": "claude", "node": "macbook", "cwd": "~/orchard"}))
        frame = answer(ws, "spawn", status="ok", pane="%4", label="agents:1.0", tmux_server="mac-srv")
        assert frame["args"]["cwd"] == "~/orchard"
        t.join(5)
        # The window is tagged and renamed afterwards; answer those too if asked.
        assert out.get("error") is None



def test_a_node_reports_whether_rex_can_take_a_spawn_and_a_spawn_names_its_terminal(remote_hub):
    app, owner, token = remote_hub
    rex_on_mac = lambda: next(t for t in owner.get("/api/spawn-options").json()["terminals"]["macbook"]
                              if t["name"] == "rex")
    with connect(owner, token) as ws:
        ws.receive_json()
        assert "has not reported yet" in rex_on_mac()["reason"]
        # A node that sends no terminals runs an older Buzz: it would start Rex agents in tmux.
        ws.send_json(protocol.observe("mac-srv", TABLE, {"%1": "❯ "}))
        for _ in range(100):
            if "has not reported" not in rex_on_mac()["reason"]:
                break
            time.sleep(.01)
        assert rex_on_mac() == {"name": "rex", "available": False,
                                "reason": "node macbook runs a Buzz that cannot start agents in Rex"}
        r = owner.post("/agents/spawn", json={"flavor": "claude", "node": "macbook", "terminal": "rex"})
        assert r.status_code == 422 and "cannot start agents in Rex" in r.json()["detail"]["error"]
        ws.send_json(protocol.observe("mac-srv", TABLE, {}, terminals={"tmux": None, "rex": None}))
        for _ in range(100):
            if rex_on_mac()["available"]:
                break
            time.sleep(.01)
        assert rex_on_mac() == {"name": "rex", "available": True, "reason": None}
        t, out = in_thread(lambda: owner.post(
            "/agents/spawn", json={"flavor": "claude", "node": "macbook", "terminal": "rex"}))
        frame = answer(ws, "spawn", status="ok", pane="block:01a27a90-0000-7000-8000-0000000000ff",
                       label="agents:000000ff", tmux_server="rex:mac")
        assert frame["args"]["terminal"] == "rex"
        t.join(5)
        assert out.get("error") is None



def test_a_tmux_spawn_that_comes_back_as_a_block_is_closed_and_refused(remote_hub):
    # A node on older code ignores "terminal" and may follow AGENT_SWARM_SPAWN_TERMINAL=rex.
    app, owner, token = remote_hub
    block = "block:01a27a90-0000-7000-8000-0000000000ff"
    with connect(owner, token) as ws:
        ws.receive_json()
        ws.send_json(protocol.observe("mac-srv", TABLE, {"%1": "❯ "}))
        t, out = in_thread(lambda: owner.post("/agents/spawn", json={"flavor": "claude", "node": "macbook"}))
        answer(ws, "spawn", status="ok", pane=block, label="agents:000000ff", tmux_server="rex:mac")
        kill = answer(ws, "kill", status="ok")
        assert kill["args"]["pane"] == block
        t.join(5)
        r = out["value"]
        assert r.status_code == 502
        detail = r.json()["detail"]
        assert detail["status"] == "failed"
        assert f"made a rex window ({block}) when asked for tmux" in detail["detail"]
        assert "AGENT_SWARM_SPAWN_TERMINAL" in detail["detail"] and detail["detail"].endswith("it was closed")
        # A close that does not report back leaves the outcome unknown.
        t, out = in_thread(lambda: owner.post("/agents/spawn", json={"flavor": "claude", "node": "macbook"}))
        answer(ws, "spawn", status="ok", pane=block, label="agents:000000ff", tmux_server="rex:mac")
        answer(ws, "kill", status="unknown", error="no report")
        t.join(5)
        detail = out["value"].json()["detail"]
        assert detail["status"] == "unknown" and "closing it was not confirmed (no report)" in detail["detail"]
        # Without the server that made it there is nothing to check a close against: no close.
        t, out = in_thread(lambda: owner.post("/agents/spawn", json={"flavor": "claude", "node": "macbook"}))
        answer(ws, "spawn", status="ok", pane=block, label="agents:000000ff", tmux_server=None)
        t.join(5)
        detail = out["value"].json()["detail"]
        assert detail["status"] == "unknown" and "it was not closed" in detail["detail"]
        assert all(x["tmux_pane"] != block for x in owner.get("/recipients").json()["recipients"])


def test_restart_remote_agent_from_its_node_and_wait_for_registration(remote_hub, tmp_path):
    app, owner, token = remote_hub
    remote = TestClient(app, client=("100.64.0.9", 1), headers={"Authorization": f"Bearer {token}"})
    conn = db.connect(tmp_path / "db.sqlite")
    db.register(conn, "puffin", "%1", "fake-pi-session", flavor="pi",
                tmux_server="mac-srv", node="macbook")
    db.register(conn, "local-bird", "%1", "fake-local-session", flavor="pi",
                tmux_server="hub-srv", node=app.state.hub.fleet.local.name)

    with connect(owner, token) as ws:
        ws.receive_json()
        ws.send_json(protocol.observe("mac-srv",
                                       {"%1": {**TABLE["%1"], "cwd": "/remote folder"}}, {}))
        node = app.state.hub.fleet.get("macbook")
        for _ in range(100):
            try:
                node.snapshot()
            except nodes.Unavailable:
                time.sleep(.01)
            else:
                break
        route = "/agents/puffin/restart"
        assert remote.post("/agents/local-bird/restart", json={"force": True}).status_code == 403
        assert remote.post("/agents/unknown/restart", json={}).status_code == 404
        app.state.hub.registry["puffin"] = {"status": "working"}
        t, out = in_thread(lambda: owner.post(route, json={"dry_run": False}))
        answer(ws, "check_respawn", status="ok")
        t.join(5)
        skipped = out["value"].json()
        assert skipped["status"] == "skipped" and "working" in skipped["reason"]

        # The node looks at what runs in the pane, for a dry run too.
        t, out = in_thread(lambda: remote.post(route, json={"force": True}))
        asked = answer(ws, "check_respawn", status="failed", error="sleep is in front", data={"forceable": False})
        t.join(5)
        assert asked["args"]["expected"]["agent_id"] == "fake-pi-session" and asked["args"]["expected"]["force"]
        refused = out["value"].json()
        assert (refused["status"], refused["reason"]) == ("skipped", "sleep is in front") and "forceable" not in refused
        t, out = in_thread(lambda: remote.post(route, json={"force": True}))
        answer(ws, "check_respawn", status="ok")
        t.join(5)
        planned = out["value"].json()
        assert planned["status"] == "planned"
        assert planned["launch"] == "cd '/remote folder' && pi --session fake-pi-session"
        assert "puffin" in app.state.hub.registry

        thread, out = in_thread(lambda: remote.post(route, json={"force": True, "dry_run": False}))
        answer(ws, "check_respawn", status="ok")
        command = ws.receive_json()
        assert command["kind"] == "respawn"
        # Until the node answers, nothing else may replace or stop the agent.
        t, second = in_thread(lambda: owner.post(route, json={"force": True, "dry_run": False}))
        answer(ws, "check_respawn", status="ok")
        t.join(5)
        blocked = second["value"].json()
        assert blocked["status"] == "skipped" and "already in progress" in blocked["reason"]
        ws.send_json(protocol.result(command["op_id"], status="ok"))
        expected = command["args"].pop("expected")
        assert expected == {"flavor": "pi", "agent_id": "fake-pi-session", "registered_at": None, "harness_process": None,
                            "idle_hash": None, "force": True, "planned": None}
        token = db.held.launch(conn, "puffin")["token"]
        assert command["args"] == {"pane": "%1", "tmux_server": "mac-srv", "cwd": "/remote folder",
                                   "command": f"(export AGENT_SWARM_LAUNCH={token} && pi --session fake-pi-session)"}
        assert thread.is_alive()
        # Only the launched harness's own registration, with its token, ends the restart.
        t, _ = in_thread(lambda: owner.post("/register", json={
            "tmux_pane": "%1", "node": "macbook", "requested_user": "puffin",
            "agent_id": "fake-pi-session", "flavor": "pi", "launch": token}))
        answer(ws, "resolve", status="ok", pane="%1", label="a:0.0", tmux_server="mac-srv")
        answer(ws, "tag_pane", status="ok")
        t.join(5)
        thread.join(5)
        assert out["value"].json() == {"ok": True, "status": "restarted", "user_id": "puffin",
                                      "node": "macbook", "pane": "%1"}
    conn.close()


@pytest.mark.parametrize("features", [("key_chords", "input_guard"), ("key_chords", "input_guard", "launch_token")])
def test_a_node_that_cannot_restart_safely_is_not_asked_to(remote_hub, tmp_path, features):
    """Without launch tokens its agents could never prove they are the
    launched harness; without respawn_check it would kill whatever runs in
    the pane. Nothing is sent to the node."""
    app, owner, token = remote_hub
    conn = db.connect(tmp_path / "db.sqlite")
    db.register(conn, "puffin", "%1", "fake-pi-session", flavor="pi", tmux_server="mac-srv", node="macbook")
    old = protocol.hello("macbook", "0.1.0", "mac-srv", ["claude"], features=features)
    with connect(owner, token, hello=old) as ws:
        ws.receive_json()
        ws.send_json(protocol.observe("mac-srv", {"%1": {**TABLE["%1"], "cwd": "/remote folder"}}, {}))
        node = app.state.hub.fleet.get("macbook")
        for _ in range(100):
            try:
                node.snapshot()
            except nodes.Unavailable:
                time.sleep(.01)
            else:
                break
        r = owner.post("/agents/puffin/restart", json={"force": True, "dry_run": False}).json()
        assert r["status"] == "skipped" and "update Buzz on that machine" in r["reason"], r
        assert db.held.launch(conn, "puffin") is None
        sent = []
        node._submit = lambda frame: sent.append(frame)  # noqa: E731 - nothing may reach the node
        if "launch_token" not in features:
            assert node.spawn("op", "pi --session s", "/remote folder", resume=True).error.endswith("machine first")
        expected = occupant.Expected("pi", "fake-pi-session", 1.0, None, None, True)
        assert node.respawn("op", "%1", "mac-srv", "/remote folder", "pi", expected).status == "failed"
        assert sent == []
    conn.close()


def test_a_remote_resume_skips_the_report_that_may_be_older_than_the_request(remote_hub):
    """Over the real socket: the answer to a command, then two reports."""
    app, owner, token = remote_hub
    conn = app.state.hub.conn
    with connect(owner, token) as ws:
        ws.receive_json()
        ws.send_json(protocol.observe("mac-srv", {}, {}))
        db.register(conn, "puffin", "%1", "s1", flavor="claude", tmux_server="mac-srv", node="macbook")
        db.set_cwd(conn, "puffin", "/w")
        for late, now, status in (({}, TABLE, 409), (TABLE, {}, 200)):
            t, out = in_thread(lambda: owner.post("/agents/puffin/resume"))
            answer(ws, "resolve", status="ok", pane="%1", label="a:0.0", tmux_server="mac-srv")
            time.sleep(0.05)
            ws.send_json(protocol.observe("mac-srv", late, {}))
            time.sleep(0.05)
            assert t.is_alive()
            ws.send_json(protocol.observe("mac-srv", now, {}))
            if status == 200:
                answer(ws, "spawn", status="ok", pane="%2", label="a:1.0", tmux_server="mac-srv")
                answer(ws, "tag_pane", status="ok")
                answer(ws, "rename_window", status="ok")
            t.join(5)
            assert out["value"].status_code == status, out["value"].text
        assert db.get_recipient(conn, "puffin")["tmux_pane"] == "%2"


def test_disconnected_sender_is_refused_before_any_write_and_rechecked_on_return(remote_hub):
    app, owner, token = remote_hub
    remote = TestClient(app, client=("100.64.0.9", 1), headers={"Authorization": f"Bearer {token}"})
    conn = app.state.hub.conn
    with connect(owner, token) as ws:
        ws.receive_json()
        db.register(conn, "puffin", "%1", node="macbook", tmux_server="mac-srv")
    who = {"node": "macbook", "tmux_pane": "%1", "pane_verified": True}
    task = db.create_task(conn, "existing")
    send = {**who, "recipient": "owner", "content": "my report"}
    headers = {"X-Buzz-Client-Id": "one-send"}
    for method, path, fields in [
        ("POST", "/send", send),
        ("POST", "/tasks", {**who, "title": "new"}),
        ("PATCH", f"/tasks/{task['id']}", {**who, "status": "picked_up"}),
        ("POST", f"/tasks/{task['id']}/comments", {**who, "body": "news"}),
    ]:
        r = remote.request(method, path, json=fields, headers=headers)
        assert r.status_code == 503 and r.headers["Retry-After"] == "3"
        assert r.json()["detail"]["code"] == "node_disconnected"
        assert r.json()["detail"]["error"] == "macbook is not connected at the moment"
    assert not conn.execute("SELECT 1 FROM messages").fetchone()
    assert db.list_tasks(conn) == [task] and not db.task_thread(conn, task["id"])["comments"]
    wrong = {**send, "node": "elsewhere"}
    assert remote.post("/send", json=wrong).status_code == 403
    assert owner.post("/send", json=wrong).status_code == 422

    with connect(owner, token) as ws:
        ws.receive_json()
        assert remote.post("/send", json={**send, "pane_verified": False}).status_code == 404
        for server_id, expected in [("other-server", 404), ("mac-srv", 200), ("mac-srv", 200)]:
            t, out = in_thread(lambda: remote.post("/send", json=send, headers=headers))
            resolve = answer(ws, "resolve", status="ok", pane="%1", label="a:0.0", tmux_server=server_id)
            assert resolve["args"] == {"target": "%1"}
            t.join(5)
            assert out["value"].status_code == expected
            assert conn.execute("SELECT count(*) FROM messages").fetchone()[0] == int(expected == 200)
        assert db.message_by_client_id(conn, "puffin", "one-send")["content"] == "my report"


@pytest.mark.parametrize("recovers", [True, False])
@pytest.mark.parametrize("failure", ["timeout", "disconnect"])
def test_send_through_a_silent_node(remote_hub, monkeypatch, capsys, recovers, failure):
    """CLI through the real routes. The only transport is the in-process test app."""
    app, owner, token = remote_hub
    remote = TestClient(app, client=("100.64.0.9", 1), headers={"Authorization": f"Bearer {token}"})
    hub = app.state.hub
    db.register(hub.conn, "puffin", "%1", node="macbook", tmux_server="mac-srv")
    now, requests = [0], []
    monkeypatch.setattr(cli, "time", SimpleNamespace(
        monotonic=lambda: now[0], sleep=lambda s: now.__setitem__(0, now[0] + s)))
    monkeypatch.setattr(cli, "local_node", lambda: "macbook")
    monkeypatch.setattr(cli, "base_url", lambda: "http://127.0.0.1:8765")
    monkeypatch.setattr(cli, "caller", lambda pane: {
        "pane": "%1", "agent_id": None, "pane_verified": True, "pane_in_tree": True})

    def silent():
        return not recovers or now[0] < 35

    def resolve(kind, ttl, **args):
        assert kind == "resolve" and args == {"target": "%1"}
        if silent():
            return protocol.result("fake", "unknown", "node disconnected")
        return protocol.result("fake", "ok", pane="%1", label="a:0.0", tmux_server="mac-srv")

    def request(method, url, **kw):
        path = url.removeprefix("http://127.0.0.1:8765")
        requests.append(path)
        if silent() and failure == "timeout":
            assert path == "/whoami"
            now[0] += kw["timeout"]
            raise httpx.ReadTimeout("no answer")
        kw.pop("timeout")
        response = remote.request(method, path, **kw)
        if silent():
            assert response.status_code == 503 and response.json()["detail"]["code"] == "node_disconnected"
        return response

    monkeypatch.setattr(cli.httpx, "request", request)
    with connect(owner, token) as ws:
        ws.receive_json()
        monkeypatch.setattr(hub.fleet.get("macbook"), "_call", resolve)
        assert cli.main(["send", "--to", "owner", "--message", "report"]) == (0 if recovers else 1)
    assert requests.count("/whoami") > 1 and requests.count("/send") == int(recovers)
    assert len(db.fetch_messages(hub.conn)) == int(recovers)
    assert ("NOT sent" in capsys.readouterr().err) == (not recovers)
    assert 35 <= now[0] <= 65


@pytest.mark.parametrize("previous", [None, "old-session"])
def test_lost_whoami_after_adoption_preserves_the_caller(remote_hub, monkeypatch, previous):
    app, owner, token = remote_hub
    remote = TestClient(app, client=("100.64.0.9", 1), headers={"Authorization": f"Bearer {token}"})
    hub = app.state.hub
    db.register(hub.conn, "puffin", "%1", previous, flavor="claude", node="macbook", tmux_server="mac-srv")
    db.register(hub.conn, "otter", "%2", "unrelated", node="macbook", tmux_server="mac-srv")
    monkeypatch.setattr(cli, "time", SimpleNamespace(monotonic=lambda: 0, sleep=lambda s: None))
    monkeypatch.setattr(cli, "local_node", lambda: "macbook")
    monkeypatch.setattr(cli, "base_url", lambda: "http://127.0.0.1:8765")
    monkeypatch.setattr(cli, "caller", lambda pane: {
        "pane": "%1", "agent_id": "current", "harness": "claude", "pane_verified": True, "pane_in_tree": True})
    lookups = []

    def request(method, url, **kw):
        kw.pop("timeout")
        response = remote.request(method, url, **kw)
        if method == "GET":
            lookups.append((kw["params"].copy(), response.json()["user_id"], db.list_recipients(hub.conn)))
            if len(lookups) == 1:
                assert db.lookup_user_by_agent_id(hub.conn, "current") == "puffin"
                raise httpx.ReadTimeout("the lookup completed but the answer was lost")
        return response

    monkeypatch.setattr(cli.httpx, "request", request)
    with connect(owner, token) as ws:
        ws.receive_json()
        monkeypatch.setattr(hub.fleet.get("macbook"), "_call", lambda *a, **kw: protocol.result(
            "fake", "ok", pane="%1", label="a:0.0", tmux_server="mac-srv"))
        assert cli.main(["send", "--to", "owner", "--message", "report"]) == 0
    assert len(lookups) == 2 and lookups[0] == lookups[1] and lookups[0][1] == "puffin"
    assert db.list_recipients(hub.conn) == lookups[0][2]
    assert [m["sender"] for m in db.fetch_messages(hub.conn)] == ["puffin"]


def test_only_an_interrupted_caller_lookup_allows_retrying_the_write(remote_hub, monkeypatch):
    app, owner, token = remote_hub
    remote = TestClient(app, client=("100.64.0.9", 1), headers={"Authorization": f"Bearer {token}"})
    hub = app.state.hub
    db.register(hub.conn, "puffin", "%1", node="macbook", tmux_server="mac-srv")
    who = {"node": "macbook", "tmux_pane": "%1", "pane_verified": True}
    with connect(owner, token) as ws:
        ws.receive_json()
        node = hub.fleet.get("macbook")
        for status in ("unknown", "failed"):
            monkeypatch.setattr(node, "_call", lambda *a, **kw: protocol.result("op", status, "no answer"))
            for path, body in (("/send", {"recipient": "owner", "content": "hi"}), ("/tasks", {"title": "report"})):
                response = remote.post(path, json={**who, **body})
                assert response.status_code == 503
                assert (response.json()["detail"].get("code") == "node_disconnected") == (status == "unknown")
            # An unrelated resolution, even on the same node, keeps its ordinary 503.
            with pytest.raises(HTTPException) as error:
                hub.pane_ref("%1", node)
            assert error.value.status_code == 503 and "code" not in error.value.detail
    assert not db.fetch_messages(hub.conn) and not db.list_tasks(hub.conn)
