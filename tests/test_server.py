"""HTTP-layer tests against an in-memory app + FastAPI TestClient.

Delivery is monkeypatched to avoid touching real tmux.
"""

import asyncio
import sqlite3
import threading
import time
from contextlib import closing
from pathlib import Path

import anyio
import httpx
import pytest
from fastapi.testclient import TestClient

from agent_swarm import activity, db, handoff, hub, input_guard, nodes, server, tmux
from agent_swarm.routes import agents as agents_routes
from tests.helpers import in_front, register, switch


WEB_ROOT = Path(__file__).parents[1] / "web"


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["ok"] is True


def test_unregister_preserves_history_and_tasks_and_frees_handle(client):
    register(client, "0:0.0", "marten")
    register(client, "0:1.0", "ibis")
    assert client.post("/tasks", json={"title": "Keep working", "assignee": "marten"}).status_code == 200
    client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "ibis", "content": "hello"})
    messages = client.get("/messages").json()
    tasks = client.get("/tasks").json()
    response = client.delete("/recipients/marten")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "user_id": "marten"}
    assert [entry["user_id"] for entry in client.get("/recipients").json()["recipients"]] == ["ibis"]
    assert client.get("/messages").json() == messages
    assert client.get("/tasks").json() == tasks
    assert client._kills == []
    assert client.delete("/recipients/marten").status_code == 404
    response = client.post("/register", json={"tmux_pane": "0:2.0", "requested_user": "marten"})
    assert response.status_code == 200
    assert response.json()["user_id"] == "marten"


def test_register_without_user_id_assigns_cute_name(client):
    from agent_swarm import names

    r = client.post(
        "/register",
        json={
            "tmux_pane": "0:0.0",
            "agent_id": "00000000-0000-4000-8000-000000000001",
            "model": "claude-opus-4-7",
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["assigned"] is True
    # A bare pool name: what the agent is and where it runs are columns.
    assert body["user_id"] in names.POOL
    assert body["node"] == tmux.local_node()
    assert body["agent_id"] == "00000000-0000-4000-8000-000000000001"
    assert body["model"] == "claude-opus-4-7"
    assert body["flavor"] == "claude"
    assert body["submit_key"] == "C-m"
    # The handle goes in a pane option; the title stays the harness's own.
    assert "status_title" not in body
    assert client._pane_tags[-1] == ("0:0.0", body["user_id"])


def test_register_rejects_explicit_user_id(client):
    r = client.post("/register", json={"tmux_pane": "0:0.0", "user_id": "explicit"})
    assert r.status_code == 422


def test_register_reuses_name_for_same_agent_id(client):
    # The session left its old pane (now a bare shell) and resumed in a new one.
    first = client.post(
        "/register",
        json={"tmux_pane": "0:2.0", "agent_id": "agent-1"},
    ).json()
    second = client.post(
        "/register",
        json={"tmux_pane": "0:1.0", "agent_id": "agent-1"},
    ).json()
    assert second["user_id"] == first["user_id"]
    assert second["tmux_pane"] == "0:1.0"


def test_a_copy_of_a_live_agents_session_in_another_pane_gets_its_own_handle(client):
    # 2026-11-14: the owner resumed grison's session in coyote's pane, then
    # started a fresh one there. Each startup hook registered the pane.
    grison = client.post("/register", json={
        "tmux_pane": "0:0.0", "agent_id": "sess-grison", "requested_user": "grison"}).json()
    copy = client.post("/register", json={"tmux_pane": "0:1.0", "agent_id": "sess-grison"}).json()
    assert copy["user_id"] != "grison" and copy["agent_id"] is None
    fresh = client.post("/register", json={"tmux_pane": "0:1.0", "agent_id": "sess-new"}).json()
    assert fresh["user_id"] == copy["user_id"] and fresh["agent_id"] == "sess-new"
    # grison keeps its pane and session throughout.
    row = next(r for r in client.get("/recipients").json()["recipients"] if r["user_id"] == "grison")
    assert (row["tmux_pane"], row["agent_id"]) == ("0:0.0", "sess-grison")
    assert grison["user_id"] == "grison"


def test_register_keeps_contact_preferences(client):
    r = client.post(
        "/register",
        json={
            "tmux_pane": "0:0.0",
            "flavor": "codex",
            "instructions": "use /queue before each message so my message doesn't interrupt",
            "message_prefix": "/queue ",
        },
    )
    body = r.json()
    assert body["flavor"] == "codex"
    assert body["instructions"].startswith("use /queue")
    assert body["message_prefix"] == "/queue "
    assert body["submit_key"] == "Enter"


@pytest.mark.parametrize(
    ("flavor", "submit_key"),
    [
        ("hermes", "C-m"),
        ("pi", "Enter"),
    ],
)
def test_register_known_harness_flavor_defaults(client, flavor, submit_key):
    r = client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "flavor": flavor},
    )
    body = r.json()
    assert body["flavor"] == flavor
    assert body["submit_key"] == submit_key


def test_register_allows_submit_key_override_over_flavor_default(client):
    r = client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "flavor": "codex", "submit_key": "C-m"},
    )
    body = r.json()
    assert body["flavor"] == "codex"
    assert body["submit_key"] == "C-m"


@pytest.mark.parametrize(
    ("model", "expected_flavor", "expected_submit_key"),
    [
        ("hermes-agent", "hermes", "C-m"),
        ("pi-coding-agent", "pi", "Enter"),
    ],
)
def test_register_infers_harness_flavor_from_model(
    client, model, expected_flavor, expected_submit_key
):
    r = client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "model": model},
    )
    body = r.json()
    assert body["flavor"] == expected_flavor
    assert body["submit_key"] == expected_submit_key


def test_register_includes_protocol_brief(client):
    first = client.post(
        "/register",
        json={
            "tmux_pane": "0:1.0",
            "agent_id": "uuid-a",
            "model": "claude-x",
            "instructions": "use /queue before each message so my message doesn't interrupt",
        },
    ).json()
    r = client.post("/register", json={"tmux_pane": "0:2.0"})
    brief = r.json()["protocol_brief"]
    assert r.json()["user_id"] in brief
    assert "[agent-msg from" in brief
    assert first["user_id"] in brief
    # peer metadata appears for context
    assert "claude-x" in brief
    # ...but not what a peer has no use for: session ids and submit keys.
    assert "uuid-a" not in brief and "submit=" not in brief
    assert "use /queue before each message" in brief
    assert "flavor=claude" in brief


def test_register_then_send_delivers_and_records(client):
    sender = register(client, "0:0.0")
    recipient = client.post(
        "/register",
        json={
            "tmux_pane": "0:1.0",
            "flavor": "codex",
            "message_prefix": "/queue ",
        },
    ).json()["user_id"]

    r = client.post(
        "/send",
        json={
            "tmux_pane": "0:0.0",
            "recipient": recipient,
            "context": "mathy",
            "content": "hello",
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True
    assert body["delivered_to_pane"] == "0:1.0"

    pane, text, message_prefix, submit_key, flavor = client._calls[-1]
    assert pane == "0:1.0"
    assert message_prefix == "/queue "
    assert submit_key == "Enter"
    assert flavor == "codex"
    assert sender in text and "mathy" in text and "hello" in text


@pytest.mark.parametrize(
    ("flavor", "expected_submit_key"),
    [
        ("hermes", "C-m"),
        ("pi", "Enter"),
    ],
)
def test_send_passes_harness_flavor_delivery_preferences(
    client, flavor, expected_submit_key
):
    sender = register(client, "0:0.0")
    recipient = client.post(
        "/register",
        json={"tmux_pane": "0:1.0", "flavor": flavor},
    ).json()["user_id"]

    r = client.post(
        "/send",
        json={
            "tmux_pane": "0:0.0",
            "recipient": recipient,
            "context": "smoke",
            "content": "hello",
        },
    )

    assert r.status_code == 200
    pane, text, message_prefix, submit_key, delivered_flavor = client._calls[-1]
    assert pane == "0:1.0"
    assert message_prefix is None
    assert submit_key == expected_submit_key
    assert delivered_flavor == flavor
    assert sender in text and "smoke" in text and "hello" in text


def test_send_rejects_unregistered_sender_pane(client):
    recipient = register(client, "0:1.0")
    r = client.post(
        "/send",
        json={"tmux_pane": "0:9.0", "recipient": recipient, "content": "hello"},
    )
    assert r.status_code == 404
    assert r.json()["detail"]["error"] == "sender not registered"


def test_send_unknown_recipient_404_but_still_recorded(client):
    sender = register(client, "0:0.0")
    r = client.post(
        "/send",
        json={"tmux_pane": "0:0.0", "recipient": "ghost", "content": "??"},
    )
    assert r.status_code == 404
    mid = r.json()["detail"]["message_id"]
    assert mid > 0

    msgs = client.get("/messages", params={"user": "ghost"}).json()["messages"]
    assert len(msgs) == 1
    assert msgs[0]["sender"] == sender
    assert msgs[0]["status"] != "delivered"
    assert msgs[0]["delivery_error"] == "recipient not registered"


def test_messages_history(client):
    recipient = register(client, "0:1.0")
    sender = register(client, "0:0.0")
    for i in range(3):
        client.post(
            "/send",
            json={"tmux_pane": "0:0.0", "recipient": recipient, "content": f"m{i}"},
        )
    msgs = client.get("/messages", params={"user": recipient}).json()["messages"]
    assert [m["content"] for m in msgs] == ["m2", "m1", "m0"]
    assert all(m["sender"] == sender for m in msgs)
    one = client.get("/messages", params={"id": msgs[1]["id"]}).json()["messages"]
    assert [m["content"] for m in one] == ["m1"]
    assert client.get("/messages", params={"id": 999999}).status_code == 404


def test_portal_page_served_at_root(client):
    r = client.get("/")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    assert "<title>Buzz</title>" in r.text
    assert '/static/portal.js' in r.text
    assert '/static/portal.css' in r.text
    assert client.get("/static/portal.js").headers["content-type"].startswith(
        "text/javascript"
    )
    assert client.get("/static/portal.css").headers["content-type"].startswith(
        "text/css"
    )


def test_the_math_bundle_and_its_fonts_are_served_and_packaged(client):
    """KaTeX comes from the hub itself: every font its styles name is there."""
    import re
    import tomllib
    from pathlib import Path

    from agent_swarm.routes.dashboard import PORTAL_STATIC_PATH

    assert client.get("/static/katex.js").headers["content-type"].startswith("text/javascript")
    fonts = set(re.findall(r"url\(([^)]*)\)", client.get("/static/katex.css").text))
    assert len(fonts) == 20
    for font in fonts:
        assert font.startswith("/static/fonts/")
        assert client.get(font).content[:4] == b"wOF2"
    package = tomllib.loads((Path(__file__).parent.parent / "pyproject.toml").read_text())
    patterns = package["tool"]["setuptools"]["package-data"]["agent_swarm"]
    packaged = {p for pattern in patterns for p in PORTAL_STATIC_PATH.parent.glob(pattern)}
    assert {p for p in PORTAL_STATIC_PATH.rglob("*") if p.is_file()} <= packaged


def test_portal_versions_assets_by_content_and_does_not_cache_html(client, tmp_path, monkeypatch):
    import re
    from agent_swarm.routes import dashboard

    assets = tmp_path / "assets"
    assets.mkdir()
    (assets / "portal.js").write_text("first build")
    (assets / "portal.css").write_text("styles")
    monkeypatch.setattr(dashboard, "PORTAL_STATIC_PATH", assets)
    def versions(response):
        return dict(re.findall(r'/static/(portal\.(?:js|css))\?v=([0-9a-f]+)', response.text))
    first = client.get("/")
    assert first.headers["cache-control"] == "no-store"
    before = versions(first)
    assert set(before) == {"portal.js", "portal.css"}
    assert versions(client.get("/")) == before
    (assets / "portal.js").write_text("other build")
    after = versions(client.get("/"))
    assert after["portal.js"] != before["portal.js"]
    assert after["portal.css"] == before["portal.css"]


def test_state_reports_agents_liveness_and_ordered_messages(client, monkeypatch):
    a = register(client, "0:0.0")
    monkeypatch.setattr(tmux, "resolve_pane", lambda target: (target, target))
    b = register(client, "0:9.0")
    for i in range(2):
        client.post(
            "/send",
            json={"tmux_pane": "0:0.0", "recipient": b, "content": f"m{i}"},
        )

    state = client.get("/api/state").json()
    alive = {r["user_id"]: r["pane_alive"] for r in state["recipients"]}
    assert alive[a] is True
    assert alive[b] is False  # pane 0:9.0 is not in the fake live-pane set
    assert [m["content"] for m in state["messages"]] == ["m0", "m1"]
    assert state["now"] >= state["messages"][-1]["ts"]


def test_restart_only_advertises_force_for_activity_skips(client, tmp_path):
    local = client.app.state.hub.fleet.local.name
    with closing(db.connect(tmp_path / "db.sqlite")) as conn:
        db.register(conn, "busy", "0:0.0", "busy-session", flavor="pi", tmux_server="srv-1", node=local)
        db.set_cwd(conn, "busy", "/work")
        db.register(conn, "stale", "0:1.0", "stale-session", flavor="pi", tmux_server="previous-server", node=local)
    for user in ("busy", "stale"):
        client.app.state.hub.registry[user] = {"status": "working"}

    busy = client.post("/agents/busy/restart", json={"force": False, "dry_run": True})
    assert busy.status_code == 200
    assert busy.json()["status"] == "skipped"
    assert busy.json()["forceable"] is True
    assert busy.json()["activity"] == "working"

    stale = client.post("/agents/stale/restart", json={"force": False, "dry_run": True})
    assert stale.status_code == 200
    assert stale.json()["status"] == "skipped"
    assert "forceable" not in stale.json()
    assert "activity" not in stale.json()


def test_restart_wait_does_not_hold_a_worker_thread(client, tmp_path, monkeypatch):
    # With one worker in the pool, another request must still be served while
    # a restart waits for its agent to register again.
    local = client.app.state.hub.fleet.local.name
    with closing(db.connect(tmp_path / "db.sqlite")) as conn:
        db.register(conn, "sleepy", "0:0.0", "sleepy-session", flavor="pi", tmux_server="srv-1", node=local)
        db.set_cwd(conn, "sleepy", "/work")
    respawned = threading.Event()
    monkeypatch.setattr(tmux, "respawn_pane", lambda pane, cwd, *, launch: respawned.set() or (True, None))
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 1.5)

    async def exercise():
        limiter = anyio.to_thread.current_default_thread_limiter()
        original = limiter.total_tokens
        limiter.total_tokens = 1
        transport = httpx.ASGITransport(app=client.app, client=("127.0.0.1", 50000))
        try:
            async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:8765") as http:
                restarting = asyncio.create_task(http.post("/agents/sleepy/restart", json={"force": True, "dry_run": False}))
                with anyio.fail_after(3):
                    while not respawned.is_set():
                        assert not restarting.done(), restarting.result().text
                        await asyncio.sleep(0.001)
                other = await http.get("/recipients")
                assert other.status_code == 200
                assert not restarting.done(), "the restart ended before the other request was served"
                result = (await restarting).json()
                assert result["status"] == "unknown" and "did not re-register" in result["reason"]
                # The guard is released: the same agent can be planned again.
                again = await http.post("/agents/sleepy/restart", json={"force": True, "dry_run": True})
                assert again.json()["status"] == "planned"
        finally:
            limiter.total_tokens = original

    asyncio.run(exercise())


@pytest.mark.parametrize("call,body", [
    ("spawn", {"flavor": "pi"}), ("otter/restart", {"force": True, "dry_run": True}), ("otter/resume", {})])
def test_launch_replies_do_not_show_a_configured_commands_values(client, monkeypatch, tmp_path, call, body):
    monkeypatch.setenv("AGENT_SWARM_PI_COMMAND", "KEY=SECRET pi --api-key SECRET")
    conn = db.connect(tmp_path / "db.sqlite")
    stopped = call.endswith("resume")
    db.register(conn, "otter", "0:2.0" if stopped else "0:0.0", "sid-1", flavor="pi", tmux_server="srv-1",
                node=client.app.state.hub.fleet.local.name)
    db.set_cwd(conn, "otter", str(tmp_path))
    r = client.post(f"/agents/{call}", json=body)
    assert r.status_code == 200 and "SECRET" not in r.text, r.text
    if call.endswith("restart"):
        assert r.json()["launch"].endswith(" && KEY=… pi --api-key … --session sid-1")
    else:
        assert "KEY=SECRET pi --api-key SECRET" in client._spawns[-1][1]


def test_state_defaults_activity_to_unknown_without_monitor_data(client):
    user = register(client, "0:0.0")
    state = client.get("/api/state").json()
    act = state["activity"][user]
    assert act == {"status": "unknown", "detail": None, "error": None, "since": None, "context": None, "queued": False}


def test_state_carries_seeded_activity(client):
    user = register(client, "0:0.0")
    client.app.state.hub.registry[user] = {
        "hash": "abc", "changed_at": 1.0, "status": "needs_attention",
        "detail": "Do you want to proceed?", "error": "API Error: 402", "since": 2.0,
        "notified": True, "context": {"percent": 55.0, "window": None}, "queued": True,
    }
    state = client.get("/api/state").json()
    act = state["activity"][user]
    assert act == {
        "status": "needs_attention",
        "detail": "Do you want to proceed?",
        "error": "API Error: 402",
        "since": 2.0,
        "context": {"percent": 55.0, "window": None},
        "queued": True,
    }


def test_peek_returns_pane_capture(client, monkeypatch):
    asked = []
    monkeypatch.setattr(
        tmux, "capture_pane", lambda pane, colors=False: asked.append(colors) or (f"screen of {pane}\n$ ", None)
    )
    user = register(client, "0:1.0")
    def unexpected_snapshot():
        pytest.fail("peek should use the registered label without listing panes")

    monkeypatch.setattr(client.app.state.hub.fleet.local, "snapshot", unexpected_snapshot)
    r = client.get(f"/api/peek/{user}")
    assert asked == [True]  # the terminal view shows the pane's colors
    assert r.status_code == 200
    body = r.json()
    assert body["tmux_pane"] == "0:1.0"
    assert body["pane_label"] == "0:1.0"
    assert body["text"].startswith("screen of 0:1.0")
    assert body["error"] is None


def test_peek_does_not_wait_for_default_workers(client):
    user = register(client, "0:1.0")
    entered = threading.Event()
    release = threading.Event()

    @client.app.get("/test/hold-worker")
    def hold_worker():
        entered.set()
        release.wait()
        return {}

    async def exercise():
        limiter = anyio.to_thread.current_default_thread_limiter()
        original = limiter.total_tokens
        limiter.total_tokens = 1
        transport = httpx.ASGITransport(app=client.app, client=("127.0.0.1", 50000))
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:8765") as http:
            held = asyncio.create_task(http.get("/test/hold-worker"))
            try:
                with anyio.fail_after(3):
                    while not entered.is_set():
                        await asyncio.sleep(0.001)
                # Release the holder even if the regression blocks peek. With
                # the old endpoint bail out after the worker is freed, rather
                # than rely on canceling a synchronous AnyIO worker await.
                watchdog = threading.Timer(3, release.set)
                watchdog.start()
                try:
                    response = await http.get(f"/api/peek/{user}")
                    assert not release.is_set(), "peek queued behind the default worker"
                    assert response.json()["text"].startswith("screen of 0:1.0")
                finally:
                    watchdog.cancel()
            finally:
                release.set()
                await held
                limiter.total_tokens = original

    asyncio.run(exercise())


def test_peek_unknown_agent_404(client):
    r = client.get("/api/peek/ghost")
    assert r.status_code == 404


def test_a_message_is_never_pasted_into_a_workspace_trust_prompt(client, monkeypatch):
    # Claude's trust prompt defaults to "No, exit": a pasted message's Enter would end the agent.
    screen = "Accessing workspace:\n/home/k\n❯ No, exit\n  Yes, I trust this folder\n"
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (screen, None))
    user = register(client, "0:1.0")
    before = len(client._calls)
    r = client.post("/owner/send", json={"recipient": user, "content": "hello"})
    body = r.json()
    assert body["ok"] is False and body["status"] == "held"
    assert "waiting at Claude's workspace trust prompt for /home/k" in body["delivery_error"]
    assert len(client._calls) == before  # nothing reached the pane
    msgs = client.get("/messages", params={"user": user}).json()["messages"]
    assert msgs[0]["status"] == "held"


def test_claude_home_trust_prompt_blocks_messages_and_spawn_options_reads_models_config(client, monkeypatch, tmp_path):
    screen = (
        " Trust this folder?\n\n"
        " /home/user\n\n"
        " This is your home folder, so Yes lasts for this session only.\n"
        " ❯ No, exit\n"
        "   Yes, I trust this folder\n"
    )
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (screen, None))
    user = register(client, "0:1.0")
    before = len(client._calls)
    body = client.post("/owner/send", json={"recipient": user, "content": "hello"}).json()
    assert body["ok"] is False and body["status"] == "held"
    assert "waiting at Claude's workspace trust prompt for /home/user" in body["delivery_error"]
    assert len(client._calls) == before

    cfg = tmp_path / "node.toml"
    cfg.write_text('hub = "http://127.0.0.1:8765"\nnode = "box"\n[models]\nclaude = ["claude-opus-5-6", "opus"]\n')
    monkeypatch.setenv("AGENT_SWARM_CONFIG", str(cfg))
    monkeypatch.delenv("AGENT_SWARM_CLAUDE_MODELS", raising=False)
    opts = client.get("/api/spawn-options").json()
    claude = next(h for h in opts["harnesses"] if h["flavor"] == "claude")
    assert claude["models"] == ["opus", "sonnet", "haiku", "fable", "claude-opus-5-6"]

    monkeypatch.setenv("AGENT_SWARM_CLAUDE_MODELS", "claude-sonnet-5-6, claude-opus-5-6")
    opts = client.get("/api/spawn-options").json()
    claude = next(h for h in opts["harnesses"] if h["flavor"] == "claude")
    assert claude["models"] == ["opus", "sonnet", "haiku", "fable", "claude-sonnet-5-6", "claude-opus-5-6"]

    # config.write() preserves [models].
    from agent_swarm import config as swarm_config
    swarm_config.write("http://127.0.0.1:8765", None, "box")
    assert '"claude" = ["claude-opus-5-6", "opus"]' in cfg.read_text()


def test_delivery_waits_while_restarting_or_at_a_bare_shell(client, monkeypatch):
    from agent_swarm import nodes
    user = register(client, "0:1.0")
    before = len(client._calls)
    hub = client.app.state.hub

    with hub.restart_lock:
        hub.restarting.add(user)
    try:
        body = client.post("/owner/send", json={"recipient": user, "content": "during restart"}).json()
    finally:
        with hub.restart_lock:
            hub.restarting.discard(user)
    assert body["ok"] is False and body["status"] == "held"
    assert "is being started, replaced or stopped" in body["delivery_error"]
    assert len(client._calls) == before

    # Bare shell between sessions: pane exists, but is not in live.
    snap = nodes.PaneSnapshot(
        server=hub.fleet.local.snapshot().server,
        existing=frozenset({"0:1.0"}),
        live=frozenset(),
        table={"0:1.0": {"label": "0:1.0", "command": "bash", "title": ""}},
    )
    monkeypatch.setattr(hub, "try_snapshot", lambda node, fresh=False: snap)
    body = client.post("/owner/send", json={"recipient": user, "content": "into shell"}).json()
    assert body["status"] == "held" and "offline" in body["delivery_error"]
    assert len(client._calls) == before


@pytest.mark.parametrize("screen,expected_label", [
    (
        "Approaching rate limits\nSwitch to gpt-6-luna for lower credit usage?\n"
        "› 1. Switch to gpt-6-luna\n  2. Keep current model\n",
        "Codex's low-quota model switch prompt",
    ),
    (
        "Your included usage is exhausted. Choose an option below to continue.\n"
        "› 1. Continue with Luna Reserve\n  2. Switch to API key\n",
        "Codex's Luna Reserve recovery prompt",
    ),
])
def test_a_message_is_never_pasted_into_a_codex_downgrade_prompt(client, monkeypatch, screen, expected_label):
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (screen, None))
    user = register(client, "0:1.0")
    before = len(client._calls)
    r = client.post("/owner/send", json={"recipient": user, "content": "hello"})
    body = r.json()
    assert body["ok"] is False and body["status"] == "held"
    assert expected_label in body["delivery_error"]
    assert "model downgrade" in body["delivery_error"]
    assert len(client._calls) == before


def test_a_trust_prompt_quoted_in_the_conversation_holds_nothing(client, monkeypatch):
    rule = "─" * 60
    quote = " Trust this folder?\n ❯ No, exit\n   Yes, I trust this folder\n\n"
    monkeypatch.setattr(tmux, "capture_pane",
                        lambda pane, colors=False: (f"{quote}{rule}\n❯\xa0\n{rule}\n  ? for shortcuts\n", None))
    user = register(client, "0:1.0", flavor="claude")
    assert client.post("/owner/send", json={"recipient": user, "content": "hello"}).json()["ok"] is True


def test_a_message_is_never_pasted_into_codex_update_prompt(client, monkeypatch):
    # "Update now" is selected: a pasted message's Enter would reinstall the global Codex.
    screen = (Path(__file__).parent / "fixtures" / "screens" / "codex-update-available.txt").read_text()
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (screen, None))
    user = register(client, "0:1.0")
    before = len(client._calls)
    body = client.post("/owner/send", json={"recipient": user, "content": "hello"}).json()
    assert body["ok"] is False and body["status"] == "held"
    assert "waiting at Codex's update prompt" in body["delivery_error"]
    assert "Choose Skip" in body["delivery_error"]
    assert len(client._calls) == before


def test_owner_send_delivers_to_pane_and_records(client):
    user = register(client, "0:1.0")
    r = client.post("/owner/send", json={"recipient": user, "content": "status update please"})
    assert r.status_code == 200
    assert r.json()["ok"] is True

    pane, text, *_ = client._calls[-1]
    assert pane == "0:1.0"
    assert "[agent-msg from owner]" in text and "status update please" in text
    assert 'buzz send --to owner --message "..."' in text

    msgs = client.get("/messages", params={"user": user}).json()["messages"]
    assert msgs[0]["sender"] == "owner"
    assert msgs[0]["content"] == "status update please"


def test_owner_pins_and_unpins_messages(client):
    user = register(client, "0:1.0")
    first = client.post("/owner/send", json={"recipient": user, "content": "keep this"}).json()["message_id"]
    second = client.post("/owner/send", json={"recipient": user, "content": "and this"}).json()["message_id"]
    assert client.get("/api/state").json()["pins"] == []
    assert client.post(f"/api/messages/{first}/pin", json={"pinned": True}).status_code == 200
    r = client.post(f"/api/messages/{second}/pin", json={"pinned": True})
    assert [m["id"] for m in r.json()["pins"]] == [second, first]  # newest pin first
    # Pinning twice keeps one pin.
    client.post(f"/api/messages/{first}/pin", json={"pinned": True})
    pins = client.get("/api/state").json()["pins"]
    assert [(m["id"], m["content"], m["recipient"]) for m in pins] == [
        (second, "and this", user), (first, "keep this", user)]
    assert all(m["pinned_at"] for m in pins)
    client.post(f"/api/messages/{second}/pin", json={"pinned": False})
    assert [m["id"] for m in client.get("/api/state").json()["pins"]] == [first]
    assert client.post("/api/messages/99999/pin", json={"pinned": True}).status_code == 404


def test_pruning_old_messages_keeps_pinned_ones(tmp_path):
    conn = db.connect(tmp_path / "pins.db")
    old = [db.record_message(conn, "owner", "jax", None, f"old {i}", "delivered") for i in range(2)]
    db.set_pinned(conn, old[0], True)
    assert db.delete_messages_before(conn, time.time() + 60) == 1
    assert [m["id"] for m in db.list_pins(conn)] == [old[0]]


def test_owner_send_preserves_multiline_content_and_context(client):
    user = register(client, "0:1.0")
    content = "First, inspect the failure.\nThen run the focused test."
    r = client.post(
        "/owner/send",
        json={"recipient": user, "content": content, "context": "investigation"},
    )
    assert r.status_code == 200

    _, delivered, *_ = client._calls[-1]
    assert "[agent-msg from owner · investigation]" in delivered
    assert 'buzz send --to owner --message' in delivered
    assert content in delivered

    msgs = client.get("/messages", params={"user": user}).json()["messages"]
    assert msgs[0]["content"] == content
    assert msgs[0]["context"] == "investigation"


def test_owner_send_retry_with_same_client_id_delivers_once(client):
    user = register(client, "0:1.0")
    body = {"recipient": user, "content": "deploy it", "client_id": "c-1"}
    first = client.post("/owner/send", json=body).json()
    # The answer was lost on the way back; the dashboard sends it again.
    again = client.post("/owner/send", json=body).json()
    assert first["status"] == again["status"] == "delivered"
    assert again["message_id"] == first["message_id"]
    assert len(client._calls) == 1
    msgs = client.get("/messages", params={"user": user}).json()["messages"]
    assert [m["content"] for m in msgs] == ["deploy it"]
    # A new message gets a new id and is delivered.
    client.post("/owner/send", json={**body, "client_id": "c-2"})
    assert len(client._calls) == 2


def test_owner_send_retry_after_nothing_was_typed_delivers(client, monkeypatch):
    user = register(client, "0:1.0")
    body = {"recipient": user, "content": "deploy it", "client_id": "c-1"}
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "no such pane"))
    assert client.post("/owner/send", json=body).json()["status"] == "held"
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (True, None))
    assert client.post("/owner/send", json=body).json()["status"] == "delivered"


def _owner_rows(client, user):
    return [m for m in client.get("/messages", params={"user": user}).json()["messages"] if m["sender"] == "owner"]


def test_owner_send_retry_while_held_reuses_the_held_row(client, monkeypatch):
    user = register(client, "0:1.0")
    body = {"recipient": user, "content": "deploy it", "client_id": "c-1"}
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "no such pane"))
    first = client.post("/owner/send", json=body).json()
    again = client.post("/owner/send", json=body).json()
    assert first["status"] == again["status"] == "held"
    assert again["message_id"] == first["message_id"]
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (True, None))
    done = client.post("/owner/send", json=body).json()
    assert done["status"] == "delivered" and done["message_id"] == first["message_id"]
    rows = _owner_rows(client, user)
    assert [(m["id"], m["status"], m["delivery_error"]) for m in rows] == [(first["message_id"], "delivered", None)]
    # Delivered now: another retry is reported, not pasted.
    calls = []
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: calls.append(a) or (True, None))
    assert client.post("/owner/send", json=body).json()["status"] == "delivered"
    assert calls == []


def test_owner_send_retry_to_an_offline_agent_keeps_one_row_until_it_is_back(client, monkeypatch):
    shell = register(client, "0:2.0")  # a bare shell: offline
    original = client.post("/send", json={"tmux_pane": "0:2.0", "recipient": "owner", "content": "q"})
    body = {"recipient": shell, "content": "the answer", "client_id": "c-9"}
    first = client.post("/owner/send", json=body).json()
    assert first["status"] == "held"
    mid = first["message_id"]
    again = client.post("/owner/send", json=body).json()
    assert again["status"] == "held" and again["message_id"] == mid
    assert client._calls == []
    table = dict(tmux.pane_table())
    table["0:2.0"] = {"label": "0:2.0", "command": "claude", "title": ""}
    monkeypatch.setattr(tmux, "pane_table", lambda: table)
    back = client.post("/owner/send", json=body).json()
    assert back["status"] == "delivered" and back["message_id"] == mid
    assert [c[0] for c in client._calls] == ["0:2.0"]
    assert [(m["id"], m["status"]) for m in _owner_rows(client, shell)] == [(mid, "delivered")]
    assert original.status_code == 200


def test_owner_send_retry_to_a_missing_agent_keeps_one_row(client):
    body = {"recipient": "ghost-agent", "content": "hello", "client_id": "c-g"}
    first = client.post("/owner/send", json=body)
    again = client.post("/owner/send", json=body)
    assert first.status_code == again.status_code == 404
    assert first.json()["detail"]["message_id"] == again.json()["detail"]["message_id"]
    assert len(_owner_rows(client, "ghost-agent")) == 1


def test_concurrent_retries_of_a_held_message_paste_once(client, monkeypatch):
    import threading
    user = register(client, "0:1.0")
    body = {"recipient": user, "content": "deploy it", "client_id": "c-r"}
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "no such pane"))
    mid = client.post("/owner/send", json=body).json()["message_id"]
    entered, release, pasted = threading.Event(), threading.Event(), []

    def slow(*a, **k):
        pasted.append(a)
        entered.set()
        release.wait(5)
        return True, None

    monkeypatch.setattr(tmux, "deliver", slow)
    results = []
    first = threading.Thread(target=lambda: results.append(client.post("/owner/send", json=body).json()))
    first.start()
    assert entered.wait(5)
    second = client.post("/owner/send", json=body).json()
    release.set()
    first.join(5)
    assert second["status"] == "pending" and second["message_id"] == mid
    assert results[0]["status"] == "delivered" and results[0]["message_id"] == mid
    assert len(pasted) == 1


def test_only_one_drain_claims_a_held_message(tmp_path):
    from agent_swarm import db
    conn = db.connect(tmp_path / "claim.sqlite")
    mid = db.record_message(conn, "owner", "x", None, "hi", status="held", delivery_error="held: x", client_id="c")
    assert db.message_by_client_id(conn, "owner", "c")["id"] == mid  # a held message keeps its client id
    db.register(conn, "x", "%1")
    db.register(conn, "y", "%2")
    x, y = db.get_recipient(conn, "x"), db.get_recipient(conn, "y")
    conn.execute("UPDATE messages SET lineage=? WHERE id=?", (x["lineage"], mid))
    assert db.held.claim_head(conn, "y", mid, y, None) is None  # another agent's queue
    assert db.held.claim_head(conn, "x", mid, y, None) is None  # checked for another registration
    assert db.held.claim_head(conn, "x", mid, x, {"token": "t", "generation": 1, "state": "launching"}) is None
    assert db.held.claim_head(conn, "x", mid, x, None)["id"] == mid
    assert db.held.claim_head(conn, "x", mid, x, None) is None
    assert db.get_message(conn, mid)["status"] == "pending"


def test_a_failed_message_is_queued_again_once(tmp_path):
    from agent_swarm import db
    conn = db.connect(tmp_path / "claim.sqlite")
    mid = db.record_message(conn, "owner", "x", None, "hi", status="failed", delivery_error="offline")
    assert db.held.hold_failed(conn, mid, "held: again", None)
    assert not db.held.hold_failed(conn, mid, "held: again", None)
    assert db.get_message(conn, mid)["status"] == "held"


def test_owner_send_retry_while_first_attempt_in_flight_does_not_paste(client, tmp_path):
    from agent_swarm import db
    user = register(client, "0:1.0")
    other = db.connect(tmp_path / "db.sqlite")
    mid = db.record_message(other, "owner", user, None, "deploy it", status="pending", client_id="c-1")
    r = client.post("/owner/send", json={"recipient": user, "content": "deploy it", "client_id": "c-1"}).json()
    assert r["status"] == "pending" and r["message_id"] == mid
    assert client._calls == []


def test_a_save_error_after_a_retry_paste_never_makes_it_retryable(client, monkeypatch):
    from agent_swarm import db as dbm
    user = register(client, "0:1.0")
    body = {"recipient": user, "content": "deploy it", "client_id": "c-s"}
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "no such pane"))
    mid = client.post("/owner/send", json=body).json()["message_id"]
    pasted = []
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: pasted.append(a) or (True, None))
    real = dbm.set_message_status

    def broken(conn, message_id, status, error=None):
        if status == "delivered":
            raise sqlite3.OperationalError("disk I/O error")
        return real(conn, message_id, status, error)

    monkeypatch.setattr(dbm, "set_message_status", broken)
    with pytest.raises(sqlite3.OperationalError):
        client.post("/owner/send", json=body)
    monkeypatch.setattr(dbm, "set_message_status", real)
    assert len(pasted) == 1
    # Pasted but not saved: pending (unknown after a restart), never failed.
    assert dbm.get_message(client.app.state.hub.conn, mid)["status"] == "pending"
    again = client.post("/owner/send", json=body).json()
    assert again["status"] == "pending" and again["message_id"] == mid
    assert len(pasted) == 1


@pytest.mark.parametrize("change", [
    {"recipient": "other"}, {"content": "something else"}, {"context": "tag"},
    {"attachments": ["x.png"]}, {"reply_to": 1},
])
@pytest.mark.parametrize("first", ["failed", "delivered"])
def test_a_client_id_reused_for_a_different_message_is_refused(client, monkeypatch, change, first):
    from agent_swarm import attachments as att
    user = register(client, "0:1.0")
    other = register(client, "0:0.0")
    question = client.post("/send", json={"tmux_pane": "0:1.0", "recipient": "owner", "content": "q"}).json()["message_id"]
    monkeypatch.setattr(att, "resolve", lambda root, name: root / name)
    body = {"recipient": user, "content": "original", "client_id": "c-m"}
    if first == "failed":
        monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "no such pane"))
    mid = client.post("/owner/send", json=body).json()["message_id"]
    pasted = []
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: pasted.append(a) or (True, None))
    changed = {**body, **change}
    if changed.get("recipient") == "other":
        changed["recipient"] = other
    if changed.get("reply_to") == 1:
        changed["reply_to"] = question
    r = client.post("/owner/send", json=changed)
    assert r.status_code == 422, r.text
    assert r.json()["detail"]["message_id"] == mid
    assert pasted == []
    # The real message is still retried as itself.
    assert client.post("/owner/send", json=body).json()["status"] == "delivered"


def test_a_renamed_agent_still_matches_its_messages_client_id(client):
    user = register(client, "0:1.0")
    body = {"recipient": user, "content": "hello", "client_id": "c-n"}
    first = client.post("/owner/send", json=body).json()
    renamed = client.post("/register", json={"tmux_pane": "0:1.0", "requested_user": "renamed-agent"}).json()["user_id"]
    assert renamed == "renamed-agent"
    again = client.post("/owner/send", json=body).json()
    assert again["status"] == "delivered" and again["message_id"] == first["message_id"]


def test_a_handle_swap_never_sends_a_held_message_to_the_new_owner_of_the_name(client, monkeypatch):
    from agent_swarm import db as dbm
    a = register(client, "0:1.0")
    b = register(client, "0:0.0")
    body = {"recipient": a, "content": "for a only", "client_id": "c-w"}
    monkeypatch.setattr(tmux, "deliver", lambda *x, **k: (False, "no such pane"))
    mid = client.post("/owner/send", json=body).json()["message_id"]
    pasted = []
    monkeypatch.setattr(tmux, "deliver", lambda pane, *x, **k: pasted.append(pane) or (True, None))
    # a takes a new handle and b takes a's: the held message follows a.
    hub = client.app.state.hub
    dbm.rename_recipient(hub.conn, a, "new-name")
    dbm.rename_recipient(hub.conn, b, a)
    assert dbm.get_message(hub.conn, mid)["recipient"] == "new-name"
    hub.drain(a)
    assert pasted == []
    hub.drain("new-name")
    assert pasted == ["0:1.0"]


def test_an_unknown_name_is_not_taken_for_a_rename(client, monkeypatch):
    user = register(client, "0:1.0")
    body = {"recipient": user, "content": "hello", "client_id": "c-a"}
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "no such pane"))
    mid = client.post("/owner/send", json=body).json()["message_id"]
    pasted = []
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: pasted.append(a) or (True, None))
    r = client.post("/owner/send", json={**body, "recipient": "absentname"})
    assert r.status_code == 422 and r.json()["detail"]["message_id"] == mid
    assert pasted == []


def test_a_retry_names_the_handle_the_message_was_sent_to_not_its_history(client, monkeypatch):
    a = register(client, "0:1.0")
    b = register(client, "0:0.0")
    client.post("/register", json={"tmux_pane": "0:1.0", "requested_user": "moved"})
    client.post("/register", json={"tmux_pane": "0:0.0", "requested_user": a})
    assert {r["user_id"] for r in client.get("/recipients").json()["recipients"]} >= {"moved", a}
    body = {"recipient": "moved", "content": "for moved", "client_id": "c-h"}
    monkeypatch.setattr(tmux, "deliver", lambda *x, **k: (False, "no such pane"))
    mid = client.post("/owner/send", json=body).json()["message_id"]
    pasted = []
    monkeypatch.setattr(tmux, "deliver", lambda pane, *x, **k: pasted.append(pane) or (True, None))
    r = client.post("/owner/send", json={**body, "recipient": a})
    assert r.status_code == 422 and r.json()["detail"]["message_id"] == mid
    assert pasted == []
    assert b != a


def test_a_claim_waits_for_another_process_write_and_sees_it(tmp_path):
    import sqlite3 as sq
    from agent_swarm import db
    path = tmp_path / "claim.sqlite"
    conn = db.connect(path)
    db.register(conn, "x", "%1")
    x = db.get_recipient(conn, "x")
    mid = db.record_message(conn, "owner", "x", None, "hi", status="held", lineage=x["lineage"])
    other = sq.connect(str(path), timeout=30, isolation_level=None)
    other.execute("BEGIN IMMEDIATE")
    other.execute("UPDATE messages SET status='pending' WHERE id=?", (mid,))
    result = []
    t = threading.Thread(target=lambda: result.append(db.held.claim_head(conn, "x", mid, x, None)))
    t.start()
    time.sleep(0.3)  # the claim is now waiting on the other connection's write lock
    other.execute("COMMIT")
    t.join(10)
    assert result == [None]


def test_each_attempt_at_a_message_gets_its_own_operation_id(client, monkeypatch):
    from agent_swarm import nodes as nodes_mod
    user = register(client, "0:1.0")
    body = {"recipient": user, "content": "deploy it", "client_id": "c-o"}
    ops = []
    real = nodes_mod.LocalNode.deliver

    def spy(self, op_id, *a, **k):
        ops.append(op_id)
        return real(self, op_id, *a, **k)

    monkeypatch.setattr(nodes_mod.LocalNode, "deliver", spy)
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "no such pane"))
    mid = client.post("/owner/send", json=body).json()["message_id"]
    client.post("/owner/send", json=body)
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (True, None))
    assert client.post("/owner/send", json=body).json()["status"] == "delivered"
    # A node answers a repeated id with its old result, so each try is new.
    assert len(ops) == 3 and len(set(ops)) == 3
    assert all(op.startswith(f"{mid}.") for op in ops)


def test_owner_send_unknown_recipient_404(client):
    r = client.post("/owner/send", json={"recipient": "ghost", "content": "hi"})
    assert r.status_code == 404


@pytest.mark.parametrize("path", ["/send", "/owner/send"])
def test_a_reply_held_for_an_offline_agent_keeps_its_reply_link(client, path):
    sender = register(client, "0:0.0")
    shell = register(client, "0:2.0")  # not running
    original = client.post(
        "/send", json={"tmux_pane": "0:0.0", "recipient": "owner", "content": "a question"}
    ).json()["message_id"]
    payload = {"recipient": shell, "content": "the answer", "reply_to": original}
    if path == "/send":
        payload["tmux_pane"] = "0:0.0"
    response = client.post(path, json=payload)
    assert response.status_code == 200
    held = client.get("/messages", params={"id": response.json()["message_id"]}).json()["messages"][0]
    assert held["status"] == "held" and held["sender"] in (sender, "owner")
    assert held["reply_to"] == original


def test_agent_can_reply_to_owner_without_tmux_delivery(client):
    user = register(client, "0:0.0")
    n_calls = len(client._calls)
    r = client.post(
        "/send",
        json={"tmux_pane": "0:0.0", "recipient": "owner", "content": "done with the refactor"},
    )
    assert r.status_code == 200
    assert r.json()["ok"] is True
    assert r.json()["delivered_to_pane"] is None
    assert len(client._calls) == n_calls  # nothing injected anywhere

    msgs = client.get("/messages", params={"user": "owner"}).json()["messages"]
    assert msgs[0]["sender"] == user
    assert msgs[0]["status"] == "delivered"


def test_protocol_brief_mentions_owner_and_tasks(client):
    brief = client.post("/register", json={"tmux_pane": "0:0.0"}).json()["protocol_brief"]
    assert "'owner' is the human operator" in brief
    assert "Terminal output does not reach the sender" in brief
    assert "as Markdown" in brief
    assert "`buzz task-update N --status picked_up`, adding `--worktree <path>` where relevant" in brief
    assert "task-create" in brief


def test_brief_leaves_out_teams_and_the_board_for_an_agent_on_no_team(client):
    brief = client.post("/register", json={"tmux_pane": "0:0.0"}).json()["protocol_brief"]
    assert "group agents into teams" not in brief
    assert "buzz board" not in brief
    # The supervisor is not a team thing, so that sentence stays.
    assert "`buzz supervisor`" in brief
    assert "`buzz team [name]`" not in brief


def test_brief_tells_a_team_member_about_teams_and_the_board(client):
    member = register(client, "0:0.0")
    team = client.post("/teams", json={"name": "crew"}).json()["team"]
    client.post(f"/agents/{member}/team", json={"team_id": team["id"]})
    brief = client.post("/register", json={"tmux_pane": "0:0.0"}).json()["protocol_brief"]
    assert "group agents into teams" in brief
    assert "`buzz team [name]`" in brief
    assert "`buzz board`" in brief and "`buzz board post`" in brief
    assert "`buzz supervisor`" in brief


def test_leaving_a_team_takes_the_board_out_of_the_next_brief(client):
    member = register(client, "0:0.0")
    team = client.post("/teams", json={"name": "crew"}).json()["team"]
    client.post(f"/agents/{member}/team", json={"team_id": team["id"]})
    assert "buzz board" in client.post("/register", json={"tmux_pane": "0:0.0"}).json()["protocol_brief"]
    client.post(f"/agents/{member}/team", json={"team_id": None})
    brief = client.post("/register", json={"tmux_pane": "0:0.0"}).json()["protocol_brief"]
    assert "buzz board" not in brief


def test_create_task_notifies_assignee(client):
    user = register(client, "0:1.0")
    r = client.post("/tasks", json={"title": "fix the build", "assignee": user})
    assert r.status_code == 200
    task = r.json()["task"]
    assert task["status"] == "open"
    assert task["assignee"] == user
    assert task["worktree"] is None

    pane, text, *_ = client._calls[-1]
    assert pane == "0:1.0"
    assert f"task #{task['id']}" in text and "fix the build" in text
    assert "task/" in text and "--worktree" in text
    assert "picked_up" in text and "done" in text  # tells the agent how to update

    state = client.get("/api/state").json()
    assert state["tasks"][0]["id"] == task["id"]


def test_create_task_unregistered_assignee_404(client):
    r = client.post("/tasks", json={"title": "x", "assignee": "ghost"})
    assert r.status_code == 404


def test_task_status_flow_open_picked_up_done(client):
    tid = client.post("/tasks", json={"title": "ship it"}).json()["task"]["id"]
    r = client.patch(
        f"/tasks/{tid}",
        json={"status": "picked_up", "worktree": "/tmp/repo-task-1"},
    )
    assert r.json()["task"]["status"] == "picked_up"
    assert r.json()["task"]["worktree"] == "/tmp/repo-task-1"
    r = client.patch(f"/tasks/{tid}", json={"status": "done", "note": "ran the suite"})
    assert r.json()["task"]["status"] == "done"
    assert client.patch(f"/tasks/{tid}", json={"worktree": ""}).status_code == 422
    assert client.patch(f"/tasks/{tid}", json={"status": "bogus"}).status_code == 422
    assert client.patch("/tasks/999", json={"status": "done"}).status_code == 404


def test_spawn_creates_window_and_registers_agent(client):
    r = client.post("/agents/spawn", json={"flavor": "claude"})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True
    assert body["tmux_pane"] == "agents:1.0"
    assert client._spawns[-1] == (tmux.AGENTS_SESSION, "claude --permission-mode auto")

    recipients = client.get("/recipients").json()["recipients"]
    spawned = next(x for x in recipients if x["user_id"] == body["user_id"])
    assert spawned["flavor"] == "claude"
    assert spawned["submit_key"] == "C-m"
    assert client._window_names[-1] == ("agents:1.0", body["user_id"])
    assert client._pane_tags[-1] == ("agents:1.0", body["user_id"])


def test_spawn_starts_in_the_machines_start_folders(client, monkeypatch):
    # Unset: the home folder, as before, and the dashboard offers no choice.
    assert client.post("/agents/spawn", json={"flavor": "claude"}).json()["cwd"] is None
    assert client._spawn_cwds[-1] is None
    assert client.get("/api/state").json()["nodes"][0]["spawn_dirs"] == []

    monkeypatch.setenv("AGENT_SWARM_SPAWN_DIRS", "~/agents,~/work/orchard")
    assert client.get("/api/state").json()["nodes"][0]["spawn_dirs"] == ["~/agents", "~/work/orchard"]
    # The first is the default; another listed one can be picked.
    assert client.post("/agents/spawn", json={"flavor": "claude"}).json()["cwd"] == "~/agents"
    assert client.post("/agents/spawn", json={"flavor": "claude", "cwd": "~/work/orchard"}).json()["cwd"] == "~/work/orchard"
    assert client._spawn_cwds[-2:] == ["~/agents", "~/work/orchard"]
    # Any other folder is refused before a window is made.
    r = client.post("/agents/spawn", json={"flavor": "claude", "cwd": "/"})
    assert r.status_code == 422 and "not a start folder" in r.json()["detail"]["error"]
    assert len(client._spawn_cwds) == 3


def test_spawn_pi_launches_pi_binary(client):
    r = client.post("/agents/spawn", json={"flavor": "pi"})
    assert r.status_code == 200
    assert client._spawns[-1] == (tmux.AGENTS_SESSION, "pi")
    assert r.json()["model"] is None


def test_spawn_uses_configured_command_and_records_selected_model(client, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_CLAUDE_COMMAND", 'env ACCOUNT=work "/custom path/claude"')
    r = client.post("/agents/spawn", json={"flavor": "claude", "model": "opus"})
    assert r.status_code == 200
    command = 'env ACCOUNT=work "/custom path/claude" --model opus'
    assert "ACCOUNT" not in r.text  # a configured command can hold keys
    assert r.json()["model"] == "opus"
    assert client._spawns[-1] == (tmux.AGENTS_SESSION, command)


def test_spawn_codex_runs_yolo_and_permission_choice_is_gone(client, codex_catalog):
    r = client.post("/agents/spawn", json={"flavor": "codex", "model": "gpt-5.6-luna"})
    assert r.status_code == 200
    assert client._spawns[-1] == (
        tmux.AGENTS_SESSION,
        "codex -c check_for_update_on_startup=false -c notice.hide_rate_limit_model_nudge=true --model gpt-5.6-luna --yolo",
    )
    # The old permission field is refused, not silently ignored.
    assert client.post(
        "/agents/spawn", json={"flavor": "claude", "autonomy": "supervised"}
    ).status_code == 422


def test_spawn_with_model_passes_cli_flag_and_records_model(client):
    r = client.post("/agents/spawn", json={"flavor": "claude", "model": "opus"})
    assert r.status_code == 200
    assert client._spawns[-1] == (
        tmux.AGENTS_SESSION,
        "claude --model opus --permission-mode auto",
    )
    body = r.json()
    assert body["model"] == "opus"
    spawned = next(
        x for x in client.get("/recipients").json()["recipients"]
        if x["user_id"] == body["user_id"]
    )
    assert spawned["model"] == "opus"


def test_spawn_ignores_unknown_model(client):
    r = client.post("/agents/spawn", json={"flavor": "claude", "model": "totally-made-up"})
    assert r.status_code == 200
    # Falls back to the default command; nothing bogus is recorded or launched.
    assert client._spawns[-1] == (
        tmux.AGENTS_SESSION, "claude --permission-mode auto"
    )
    assert r.json()["model"] is None


def test_spawn_rejects_unknown_and_unspawnable_flavors(client):
    assert client.post("/agents/spawn", json={"flavor": "skynet"}).status_code == 422
    # generic is no longer spawnable (a bare shell is not a working agent).
    assert client.post("/agents/spawn", json={"flavor": "generic"}).status_code == 422


def test_spawn_options_lists_harnesses_and_models(client):
    r = client.get("/api/spawn-options")
    assert r.status_code == 200
    harnesses = {h["flavor"]: h["models"] for h in r.json()["harnesses"]}
    assert set(harnesses) == {"claude", "codex", "pi", "agy", "hermes"}
    assert "opus" in harnesses["claude"]
    assert harnesses["hermes"] == []


def test_stop_kills_live_agent_pane(client):
    user = register(client, "0:0.0")
    r = client.post(f"/agents/{user}/stop")
    assert r.status_code == 200
    assert r.json()["already_stopped"] is False
    assert client._kills == ["0:0.0"]


def test_stop_is_idempotent_for_stopped_agent(client):
    user = register(client, "0:2.0")
    r = client.post(f"/agents/{user}/stop")
    assert r.status_code == 200
    assert r.json()["already_stopped"] is True
    assert client._kills == []


def test_stop_rejects_unknown_agent(client):
    assert client.post("/agents/ghost/stop").status_code == 404


def test_switch_rejects_unknown_agent_and_non_owner(client):
    assert client.post("/agents/ghost/switch", json={"to": "pi"}).status_code == 404
    r = client.post("/agents/ghost/switch", json={"to": "pi"}, headers={"X-Forwarded-For": "100.1.2.3"})
    assert r.status_code == 401
    # Only the harnesses this module can read are accepted.
    user = register(client, "0:0.0")
    assert client.post(f"/agents/{user}/switch", json={"to": "hermes"}).status_code == 422


def test_switch_says_why_it_cannot_before_touching_the_pane(client):
    user = register(client, "0:0.0", agent_id="no-session", flavor="claude")
    client.app.state.hub.registry[user] = {"status": "idle"}
    r = client.post(f"/agents/{user}/switch", json={"to": "pi", "dry_run": True})
    assert r.status_code == 409
    detail = r.json()["detail"]
    # No transcript is on disk for this fake agent: the plan says so and the
    # pane is left alone.
    assert "transcript" in detail["error"] or "folder" in detail["error"]
    assert detail["plan"]["to"] == "pi" and detail["plan"]["handle"] == user
    assert client._kills == []


def test_switch_dry_run_reports_the_plan_and_writes_nothing(client, monkeypatch, tmp_path):
    folder = tmp_path / "work"
    folder.mkdir()
    user = register(client, "0:0.0", agent_id="switch-src", flavor="claude")
    conn = db.connect(tmp_path / "db.sqlite")
    db.set_cwd(conn, user, str(folder))
    home = tmp_path / "home"
    source = home / ".claude" / "projects" / handoff.claude_project_dir(str(folder)) / "switch-src.jsonl"
    source.parent.mkdir(parents=True)
    source.write_text('{"type":"user","message":{"role":"user","content":"remember 4417"}}\n')
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.delenv("CLAUDE_CONFIG_DIR", raising=False)
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "pi"))
    client.app.state.hub.registry[user] = {"status": "idle"}
    r = client.post(f"/agents/{user}/switch", json={"to": "pi", "dry_run": True})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["applied"] is False
    plan = body["plan"]
    assert (plan["from_flavor"], plan["to"], plan["turns"]) == ("claude", "pi", 1)
    assert "pi --session" in plan["command"]
    assert not (tmp_path / "pi").exists()
    # The default budget is the target's; an explicit one and over_window reach the plan.
    assert (plan["max_chars"], plan["window"]) == (400_000, handoff.PI_WINDOW)
    seen = []
    real_plan = handoff.plan
    monkeypatch.setattr(handoff, "plan", lambda *a, **k: seen.append(k) or real_plan(*a, **k))
    r = client.post(f"/agents/{user}/switch", json={"to": "pi", "dry_run": True, "max_chars": 5000, "over_window": True})
    assert r.status_code == 200, r.text
    assert r.json()["plan"]["max_chars"] == 5000
    assert (seen[-1]["max_chars"], seen[-1]["force"], seen[-1]["over_window"]) == (5000, False, True)
    assert client._kills == []


@pytest.mark.parametrize("to,seeded,model,codex", [
    ("agy", True, None, "0.177.3"), ("codex", False, "custom-codex", "0.177.3"),
    ("codex", True, "custom-codex", "0.170.0"), ("pi", False, None, "0.177.3")])
def test_applied_switch_records_only_a_session_id_that_exists(client, monkeypatch, tmp_path, to, seeded, model, codex):
    # A seeded harness names its own session when it starts; the made-up id
    # in the plan, or the old harness's id, would resume the wrong conversation.
    # Codex is seeded only below the release that resumes a written rollout.
    release = tuple(map(int, codex.split(".")))
    monkeypatch.setattr(handoff.codex_launch, "resolve",
                        lambda pane, cwd: handoff.codex_launch.Launch(release, "openai"))
    folder = tmp_path / "work"
    folder.mkdir()
    user = register(client, "0:0.0", agent_id="switch-src", flavor="claude", model="old-claude")
    conn = db.connect(tmp_path / "db.sqlite")
    db.set_cwd(conn, user, str(folder))
    home = tmp_path / "home"
    source = home / ".claude" / "projects" / handoff.claude_project_dir(str(folder)) / "switch-src.jsonl"
    source.parent.mkdir(parents=True)
    source.write_text('{"type":"user","message":{"role":"user","content":"remember 4417"}}\n')
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.delenv("CLAUDE_CONFIG_DIR", raising=False)
    monkeypatch.delenv("CODEX_HOME", raising=False)
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "pi"))
    monkeypatch.setenv("AGENT_SWARM_HANDOFF_DIR", str(tmp_path / "handoffs"))
    in_front(monkeypatch, "0:0.0", to)
    old = db.get_recipient(conn, user)
    client.app.state.hub.registry[user] = {"status": "idle", "context": {"percent": 90}}
    r = switch(client, user, to=to, model=model)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "registering"
    assert ("not handed over yet" if to == "agy" else "has not registered yet") in r.json()["warning"]
    row = db.get_recipient(conn, user)
    assert row["model"] == model
    assert user not in client.app.state.hub.registry
    if model:
        assert model in r.json()["plan"]["command"]
    assert row["flavor"] == to
    assert row["agent_id"] == (None if seeded else r.json()["plan"]["session_id"])
    db.record_observed_model(conn, old, "stale-screen-model")
    assert db.get_recipient(conn, user)["model"] == model
    if seeded:
        response = client.post("/register", json={"tmux_pane": "0:0.0", "agent_id": "new-session",
                                                  "flavor": to, "model": "reported-at-startup"})
        assert response.json()["user_id"] == user
        assert db.get_recipient(conn, user)["model"] == "reported-at-startup"


def _switchable(client, monkeypatch, tmp_path):
    user = register(client, "0:0.0", agent_id="switch-src", flavor="claude")
    conn = db.connect(tmp_path / "db.sqlite")
    db.set_cwd(conn, user, str(tmp_path))
    source = tmp_path / "claude" / "projects" / "work" / "switch-src.jsonl"
    source.parent.mkdir(parents=True)
    source.write_text('{"type":"user","message":{"role":"user","content":"remember 4417"}}\n')
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude"))
    monkeypatch.setenv("AGENT_SWARM_HANDOFF_DIR", str(tmp_path / "handoffs"))
    client.app.state.hub.registry[user] = {"status": "idle"}
    return user, conn


def _switch_while(client, monkeypatch, user, change, **body):
    """Switch `user`, running `change` after the plan and before the respawn."""
    respawned = []
    in_front(monkeypatch, "0:0.0", body.get("to", "pi"))
    replace = tmux.respawn_pane
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, launch: respawned.append(launch) or replace(*a))
    real = handoff.apply
    monkeypatch.setattr(handoff, "apply", lambda item, respawn, **options: (change(), real(item, respawn, **options))[1])
    return switch(client, user, to="pi", **body), respawned


def test_switch_refuses_when_the_agent_sends_while_it_is_prepared(client, monkeypatch, tmp_path):
    # The agent is still at work: its turn would not be in the handoff.
    user, conn = _switchable(client, monkeypatch, tmp_path)
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "pi"))
    before = db.get_recipient(conn, user)
    r, respawned = _switch_while(client, monkeypatch, user,
                                 lambda: db.record_message(conn, user, "owner", None, "still here", "delivered"))
    assert r.status_code == 502 and respawned == []
    assert "sent a message while the switch was prepared" in r.json()["detail"]["error"]
    assert db.get_recipient(conn, user) == before


def test_switch_refuses_when_the_agent_becomes_busy_unless_forced(client, monkeypatch, tmp_path):
    user, conn = _switchable(client, monkeypatch, tmp_path)
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "pi"))
    busy = lambda: client.app.state.hub.registry.__setitem__(user, {"status": "working"})
    r, respawned = _switch_while(client, monkeypatch, user, busy)
    assert r.status_code == 502 and respawned == []
    assert "became working" in r.json()["detail"]["error"]
    r, respawned = _switch_while(client, monkeypatch, user, busy, force=True)
    assert r.status_code == 200, r.text
    assert len(respawned) == 1 and "&& pi --session" in respawned[0]


def test_switch_refuses_when_another_switch_finished_first(client, monkeypatch, tmp_path):
    user, conn = _switchable(client, monkeypatch, tmp_path)
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "pi"))
    other = lambda: db.record_harness_switch(conn, db.get_recipient(conn, user), "codex", None, None, "Enter")
    r, respawned = _switch_while(client, monkeypatch, user, other)
    assert r.status_code == 502 and respawned == []
    assert "registration changed" in r.json()["detail"]["error"]
    assert db.get_recipient(conn, user)["flavor"] == "codex"


def test_switch_reports_a_tmux_timeout_and_keeps_the_registration(client, monkeypatch, tmp_path):
    # The respawn goes through the node, which turns a tmux timeout into a
    # result. Calling tmux directly let the exception out as a bare 500.
    user, conn = _switchable(client, monkeypatch, tmp_path)

    def timed_out(pane, cwd, *, launch):
        raise tmux.Uncertain("tmux did not answer")

    monkeypatch.setattr(tmux, "respawn_pane", timed_out)
    before = db.get_recipient(conn, user)
    response = switch(client, user, to="codex")
    assert response.status_code == 502
    assert "tmux did not answer" in response.json()["detail"]["error"]
    assert db.get_recipient(conn, user) == before


def test_switch_refuses_while_another_switch_of_the_agent_runs(client, monkeypatch, tmp_path):
    user, conn = _switchable(client, monkeypatch, tmp_path)
    second = []

    in_front(monkeypatch, "0:0.0", "codex")
    real = handoff.apply

    def apply(item, respawn, **options):
        second.append(switch(client, user, to="codex"))
        return real(item, respawn, **options)

    monkeypatch.setattr(handoff, "apply", apply)
    assert switch(client, user, to="codex").status_code == 200
    assert second[0].status_code == 409
    assert "already in progress" in second[0].json()["detail"]["error"]
    # The guard is released afterwards.
    later = switch(client, user, to="pi")
    assert "already in progress" not in later.text


def test_stop_reports_tmux_failure(client, monkeypatch):
    user = register(client, "0:0.0")
    monkeypatch.setattr(tmux, "kill_pane", lambda pane: (False, "permission denied"))
    r = client.post(f"/agents/{user}/stop")
    assert r.status_code == 500
    assert r.json()["detail"]["detail"] == "permission denied"


def test_terminal_text_is_typed_bare(client):
    user = client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "flavor": "claude", "message_prefix": "@@ "},
    ).json()["user_id"]
    r = client.post(f"/agents/{user}/terminal", json={"text": "/fast"})
    assert r.status_code == 200
    # No message envelope and no prefix: the harness must see a slash command.
    assert client._calls[-1][:3] == ("0:0.0", "/fast", None)
    # A second Enter would pick from a menu the command opened.
    assert client._purposes[-1] == "owner"
    assert all(m["content"] != "/fast" for m in client.get("/api/state").json()["messages"])


@pytest.mark.parametrize("flavor, key", [
    ("claude", "Escape"), ("claude", "C-c"), ("claude", "C-b"), ("claude", "C-x C-s"),
    ("codex", "Escape"), ("codex", "C-c"), ("agy", "M-m"), ("agy", "C-b"), ("pi", "Escape"),
    ("pi", "Up"), (None, "C-c"), ("hermes", "C-c"),
])
def test_terminal_key_is_pressed(client, monkeypatch, flavor, key):
    pressed = []
    monkeypatch.setattr(tmux, "send_key", lambda pane, key: pressed.append((pane, key)) or (True, None))
    user = register(client, "0:0.0", **({"flavor": flavor} if flavor else {}))
    assert client.post(f"/agents/{user}/terminal", json={"key": key}).status_code == 200
    assert pressed == [("0:0.0", key)]
    assert client._calls == []


@pytest.mark.parametrize("flavor, key", [
    # A harness's keys are refused for the others: Alt+M is agy's, and Pi's
    # Ctrl+C only clears its editor (a second press exits).
    ("claude", "M-m"), ("codex", "C-b"), ("codex", "M-m"), ("pi", "C-c"), ("pi", "C-b"),
    ("agy", "C-x C-s"), (None, "M-m"), (None, "C-b"), ("hermes", "C-b"),
])
def test_terminal_refuses_keys_the_harness_does_not_list(client, monkeypatch, flavor, key):
    monkeypatch.setattr(tmux, "send_key", lambda *a: pytest.fail("pressed a refused key"))
    user = register(client, "0:0.0", **({"flavor": flavor} if flavor else {}))
    r = client.post(f"/agents/{user}/terminal", json={"key": key})
    assert r.status_code == 422
    assert key not in r.json()["detail"]["keys"] and "Escape" in r.json()["detail"]["keys"]


def test_a_harness_switch_while_the_node_is_observed_stops_the_old_harness_key(client, monkeypatch):
    monkeypatch.setattr(tmux, "send_key", lambda *a: pytest.fail("a Claude chord reached the Pi pane"))
    user = register(client, "0:0.0", flavor="claude")
    the_hub = client.app.state.hub
    observe = the_hub.try_snapshot

    def switch_meanwhile(node, fresh=False):
        db.record_harness_switch(the_hub.conn, db.get_recipient(the_hub.conn, user), "pi", None, None, "Enter")
        return observe(node, fresh)

    monkeypatch.setattr(the_hub, "try_snapshot", switch_meanwhile)
    r = client.post(f"/agents/{user}/terminal", json={"key": "C-x C-s"})
    assert r.status_code == 409 and "registration changed" in r.json()["detail"]["error"]


@pytest.mark.parametrize("body", [{"key": "C-x C-s"}, {"text": "/fast"}])
def test_terminal_input_rechecks_the_agent_after_waiting_for_its_pane(client, monkeypatch, body):
    """While a message holds the pane, the same pane re-registers as Pi."""
    monkeypatch.setattr(tmux, "send_key", lambda *a: pytest.fail("typed into the re-registered pane"))
    user = register(client, "0:0.0", name="otter", flavor="claude")
    pane_lock = client.app.state.hub.pane_lock(user)
    pane_lock.acquire()

    def reregister():
        # A registration through the API waits for the pane; this one is
        # written while the pane is taken, as if it had come just before.
        time.sleep(0.3)
        db.register(client.app.state.hub.conn, "otter", "0:0.0", flavor="pi", tmux_server="srv-1",
                    node=client.app.state.hub.fleet.local.name)
        pane_lock.release()

    threading.Thread(target=reregister).start()
    r = client.post(f"/agents/{user}/terminal", json=body)
    assert r.status_code == 409 and "registration changed" in r.json()["detail"]["error"]
    assert client._calls == []


@pytest.mark.parametrize("body", [{"text": "/model"}, {"key": "Escape"}])
def test_terminal_input_rechecks_the_pane_after_waiting_for_it(client, monkeypatch, body):
    """While a message holds the pane, the harness exits to its shell; the
    registration does not change."""
    monkeypatch.setattr(tmux, "send_key", lambda *a: pytest.fail("pressed a key in a bare shell"))
    user = register(client, "0:0.0", flavor="claude")
    pane_lock = client.app.state.hub.pane_lock(user)
    pane_lock.acquire()
    table = dict(tmux.pane_table())
    monkeypatch.setattr(tmux, "pane_table", lambda: table)

    def harness_exits():
        time.sleep(0.3)
        table["0:0.0"] = {"label": "0:0.0", "command": "bash", "title": ""}
        pane_lock.release()

    threading.Thread(target=harness_exits).start()
    r = client.post(f"/agents/{user}/terminal", json=body)
    assert r.status_code == 409
    assert client._calls == []


def test_terminal_input_waits_for_the_pane_lock_then_gives_up(client, monkeypatch):
    from agent_swarm import model_switch
    monkeypatch.setattr(model_switch, "PANE_HOLD_SECONDS", 0.1)
    monkeypatch.setattr(tmux, "send_key", lambda *a: pytest.fail("pressed while a message held the pane"))
    user = register(client, "0:0.0", flavor="claude")
    with client.app.state.hub.pane_lock(user):
        r = client.post(f"/agents/{user}/terminal", json={"key": "Escape"})
    assert r.status_code == 409 and "typing into" in r.json()["detail"]["error"]


@pytest.mark.parametrize("flavor", [" codex", "Pi ", "PI"])
def test_a_padded_flavor_is_trimmed_and_gets_only_its_own_keys(client, monkeypatch, flavor):
    monkeypatch.setattr(tmux, "send_key", lambda *a: pytest.fail("pressed a refused key"))
    user = register(client, "0:0.0", flavor=flavor)
    row = db.get_recipient(client.app.state.hub.conn, user)
    assert row["flavor"] == flavor.strip().lower()
    assert client.post(f"/agents/{user}/terminal", json={"key": "C-b"}).status_code == 422


def test_a_stored_padded_flavor_still_finds_its_harness_keys(client):
    user = register(client, "0:0.0", flavor="pi")
    the_hub = client.app.state.hub
    the_hub.conn.execute("UPDATE recipients SET flavor = ' pi' WHERE user_id = ?", (user,))
    the_hub.conn.commit()
    assert client.post(f"/agents/{user}/terminal", json={"key": "C-c"}).status_code == 422
    row = next(r for r in client.get("/api/state").json()["recipients"] if r["user_id"] == user)
    assert [k["key"] for k in row["control_keys"]] == ["Escape"]


def test_an_unknown_harness_gets_only_ctrl_c(client, monkeypatch):
    pressed = []
    monkeypatch.setattr(tmux, "send_key", lambda pane, key: pressed.append(key) or (True, None))
    user = register(client, "0:0.0", flavor="zsh")
    assert client.post(f"/agents/{user}/terminal", json={"key": "C-b"}).status_code == 422
    assert client.post(f"/agents/{user}/terminal", json={"key": "C-c"}).status_code == 200
    assert pressed == ["C-c"]


def test_a_chord_is_refused_on_a_node_without_key_chords(client, monkeypatch):
    from agent_swarm import protocol
    remote = nodes.RemoteNode("old-mac", 1, None, None, None, 1.0)
    remote.hello(protocol.hello("old-mac", "0.1", "srv-1", ["claude"], features=()))
    monkeypatch.setattr(remote, "_call", lambda *a, **k: pytest.fail("sent the chord to an old node"))
    r = remote.send_key("op", "%1", "srv-1", "C-x C-s", purpose="owner")
    assert r.status == "failed" and "older Buzz" in r.error
    calls = []
    monkeypatch.setattr(remote, "_call", lambda kind, ttl, **a: calls.append(a["key"]) or {"status": "ok"})
    assert remote.send_key("op", "%1", "srv-1", "Escape", purpose="owner").status == "ok"
    remote.hello(protocol.hello("old-mac", "0.2", "srv-1", ["claude"]))
    assert remote.send_key("op", "%1", "srv-1", "C-x C-s", purpose="owner").status == "ok"
    assert calls == ["Escape", "C-x C-s"]


def test_state_reports_control_keys_by_flavor(client):
    register(client, "0:0.0", flavor="agy")
    register(client, "0:1.0", flavor="pi")
    rows = {r["flavor"]: r["control_keys"] for r in client.get("/api/state").json()["recipients"]}
    assert [k["key"] for k in rows["agy"]] == ["Escape", "C-c", "M-m", "C-b"]
    assert rows["agy"][2] == {"key": "M-m", "label": "Alt+M",
                              "title": "Send the queued message now instead of after the turn"}
    assert [k["key"] for k in rows["pi"]] == ["Escape"]


def test_send_queued_presses_the_harness_key_with_the_screen_check(client, monkeypatch):
    user = register(client, "0:0.0", flavor="claude")
    asked = []
    answer = nodes.Result("ok")
    monkeypatch.setattr(nodes.LocalNode, "send_key", lambda self, op, pane, server, key, literal=False, **kw:
                        asked.append((key, kw)) or answer)
    url = f"/agents/{user}/terminal"
    assert client.post(url, json={"send_queued": True}).status_code == 200
    assert asked == [("C-x C-s", {"purpose": "send_now", "flavor": "claude"})]
    # A refusal says why, for the page to show; an unclear end is told apart.
    answer = nodes.Result("failed", "nothing is queued on its screen")
    r = client.post(url, json={"send_queued": True})
    assert r.status_code == 409 and r.json()["detail"] == {"error": answer.error}
    client.app.state.hub.registry[user] = {"status": "working", "detail": None, "since": 1.0, "queued": True}
    answer = nodes.Result("failed", input_guard.NOTHING_QUEUED)
    r = client.post(url, json={"send_queued": True})
    assert r.status_code == 200 and r.json() == {"ok": True, "user_id": user, "queued": False}
    assert client.get("/api/state").json()["activity"][user]["queued"] is False
    answer = nodes.Result("unknown", "the node did not answer")
    r = client.post(url, json={"send_queued": True})
    assert r.status_code == 502 and r.json()["detail"]["status"] == "unknown"


def test_send_queued_is_only_for_a_harness_with_such_a_key(client):
    for pane, flavor, has in (("0:0.0", "claude", True), ("0:1.0", "codex", False)):
        user = register(client, pane, flavor=flavor)
        if not has:
            assert client.post(f"/agents/{user}/terminal", json={"send_queued": True}).status_code == 422
        assert client.post(f"/agents/{user}/terminal", json={"send_queued": True, "key": "Up"}).status_code == 422


def test_an_older_node_is_not_asked_to_send_now(monkeypatch):
    from agent_swarm import protocol
    remote = nodes.RemoteNode("old-mac", 1, None, None, None, 1.0)
    remote.hello(protocol.hello("old-mac", "0.1", "srv-1", ["codex"], features=("key_chords", "input_guard")))
    monkeypatch.setattr(remote, "_call", lambda *a, **k: pytest.fail("asked an old node"))
    r = remote.send_key("op", "%1", "srv-1", "M-m", purpose="send_now", flavor="agy")
    assert r.status == "failed" and "update Buzz" in r.error


def test_terminal_rejects_bad_requests_and_dead_panes(client):
    user = register(client, "0:0.0")
    for body in ({}, {"text": "x", "key": "Up"}, {"text": "  "}, {"key": "C-z"}):
        assert client.post(f"/agents/{user}/terminal", json=body).status_code == 422
    shell = register(client, "0:2.0")
    assert client.post(f"/agents/{shell}/terminal", json={"text": "/fast"}).status_code == 409
    assert client.post("/agents/ghost/terminal", json={"text": "/fast"}).status_code == 404
    assert client._calls == []


@pytest.mark.parametrize("key", ["C-c", "C-b"])
def test_control_key_routes_to_the_agents_node(client, monkeypatch, key):
    remote = _connect_node(client, "macbook")
    user = register(client, "0:1.0", node="macbook", flavor="claude")
    pressed = []
    monkeypatch.setattr(remote, "send_key", lambda op, pane, server_id, key, **kw: pressed.append(
        (pane, server_id, key)) or nodes.Result("ok"))
    monkeypatch.setattr(tmux, "send_key", lambda *args: pytest.fail("used the local pane"))
    assert client.post(f"/agents/{user}/terminal", json={"key": key}).status_code == 200
    assert pressed == [("0:1.0", "srv-1", key)]
    assert client._calls == []


def test_state_reports_compact_command_by_flavor(client):
    register(client, "0:0.0", flavor="hermes")
    register(client, "0:1.0")
    commands = sorted(
        str(r["compact_command"]) for r in client.get("/api/state").json()["recipients"]
    )
    assert commands == ["/compress", "None"]


def test_reassigning_task_notifies_new_assignee(client):
    a = register(client, "0:0.0")
    b = register(client, "0:1.0")
    tid = client.post("/tasks", json={"title": "review PR", "assignee": a}).json()["task"]["id"]
    n_calls = len(client._calls)

    r = client.patch(f"/tasks/{tid}", json={"assignee": b})
    assert r.json()["task"]["assignee"] == b
    assert len(client._calls) == n_calls + 1
    pane, text, *_ = client._calls[-1]
    assert pane == "0:1.0"

    # status-only updates don't re-notify
    client.patch(f"/tasks/{tid}", json={"status": "picked_up"})
    assert len(client._calls) == n_calls + 1


def test_register_grants_a_free_requested_name(client):
    r = client.post(
        "/register",
        json={
            "tmux_pane": "0:0.0",
            "agent_id": "agent-jax",
            "model": "claude-opus-4-7",
            "requested_user": "jax",
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["user_id"] == "jax"
    assert body["requested_user"] == "jax"
    assert body["renamed_from"] is None
    # `assigned` means "the server chose this handle", not "a handle was given".
    assert body["assigned"] is False


def test_register_normalizes_requested_name(client):
    body = client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "requested_user": "  JAX  "},
    ).json()
    assert body["user_id"] == "jax"


def test_register_rejects_malformed_requested_name(client):
    for bad in ("has space", "-leading", "Ünicode", "", "x" * 49):
        r = client.post(
            "/register", json={"tmux_pane": "0:0.0", "requested_user": bad}
        )
        assert r.status_code == 400, bad


def test_register_rejects_reserved_requested_name(client):
    r = client.post("/register", json={"tmux_pane": "0:0.0", "requested_user": "owner"})
    assert r.status_code == 400
    assert "reserved" in r.json()["detail"]["error"]


def test_register_conflicts_when_another_agent_holds_the_name(client):
    register(client, "0:0.0", "jax", agent_id="a1")
    r = client.post(
        "/register",
        json={"tmux_pane": "0:1.0", "agent_id": "a2", "requested_user": "jax"},
    )
    assert r.status_code == 409
    assert r.json()["detail"]["requested_user"] == "jax"


def test_register_is_idempotent_for_the_same_agent_and_name(client):
    first = client.post(
        "/register", json={"tmux_pane": "0:0.0", "agent_id": "a1", "requested_user": "jax"}
    ).json()
    second = client.post(
        "/register", json={"tmux_pane": "0:0.0", "agent_id": "a1", "requested_user": "jax"}
    ).json()
    assert first["user_id"] == second["user_id"] == "jax"
    assert second["renamed_from"] is None


def test_requesting_a_name_renames_an_existing_agent(client):
    first = client.post(
        "/register", json={"tmux_pane": "0:0.0", "agent_id": "a1"}
    ).json()
    assert first["assigned"] is True
    second = client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "agent_id": "a1", "requested_user": "jax"},
    ).json()
    assert second["user_id"] == "jax"
    assert second["renamed_from"] == first["user_id"]
    handles = [r["user_id"] for r in client.get("/recipients").json()["recipients"]]
    assert "jax" in handles
    assert first["user_id"] not in handles


def test_rename_carries_message_history(client):
    old = client.post("/register", json={"tmux_pane": "0:0.0", "agent_id": "a1"}).json()
    register(client, "0:1.0", agent_id="a2")
    peer = [
        r["user_id"]
        for r in client.get("/recipients").json()["recipients"]
        if r["user_id"] != old["user_id"]
    ][0]
    client.post(
        "/send",
        json={"tmux_pane": "0:0.0", "recipient": peer, "content": "before rename"},
    )
    client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "agent_id": "a1", "requested_user": "jax"},
    )
    messages = client.get("/messages").json()["messages"]
    senders = {m["sender"] for m in messages}
    assert "jax" in senders
    assert old["user_id"] not in senders


def test_reregister_without_model_keeps_stored_flavor_in_pane_title(client):
    client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "agent_id": "a1", "model": "claude-opus-4-7"},
    )
    body = client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "agent_id": "a1", "requested_user": "jax"},
    ).json()
    assert body["flavor"] == "claude"


def test_recipients_report_liveness(client, monkeypatch):
    # Registration sees the pane; the subsequent snapshot no longer contains it.
    monkeypatch.setattr(tmux, "resolve_pane", lambda target: (target, target))
    live = register(client, "0:1.0")
    shell = register(client, "0:2.0")
    gone = register(client, "9:9.9")
    rows = {r["user_id"]: r for r in client.get("/recipients").json()["recipients"]}
    assert rows[live]["alive"] and rows[live]["offline_reason"] is None
    assert not rows[shell]["alive"] and "bare shell" in rows[shell]["offline_reason"]
    assert not rows[gone]["alive"] and "no longer exists" in rows[gone]["offline_reason"]


def test_send_to_bare_shell_pane_is_held_and_recorded(client):
    register(client, "0:0.0")
    shell = register(client, "0:2.0")
    before = len(client._calls)
    r = client.post(
        "/send",
        json={"tmux_pane": "0:0.0", "recipient": shell, "content": "hello"},
    )
    assert r.status_code == 200 and r.json()["status"] == "held"
    assert "bare shell" in r.json()["delivery_error"]
    assert len(client._calls) == before  # nothing typed into the shell
    msg = client.get("/messages", params={"limit": 1}).json()["messages"][0]
    assert msg["recipient"] == shell and msg["status"] == "held"
    assert "bare shell" in msg["delivery_error"]


def test_owner_send_to_gone_pane_is_held(client, monkeypatch):
    # Registration sees the pane; the subsequent snapshot no longer contains it.
    monkeypatch.setattr(tmux, "resolve_pane", lambda target: (target, target))
    gone = register(client, "9:9.9")
    r = client.post("/owner/send", json={"recipient": gone, "content": "hi"}).json()
    assert r["status"] == "held" and "no longer exists" in r["delivery_error"]


def test_register_brief_tags_offline_peers(client):
    shell = register(client, "0:2.0")
    brief = client.post("/register", json={"tmux_pane": "0:0.0"}).json()["protocol_brief"]
    assert f"- {shell} (" in brief and "OFFLINE" in brief
    assert "refused until they restart" in brief


def test_prune_keeps_shell_panes_unless_asked(client, monkeypatch):
    # Registration sees the pane; the subsequent snapshot no longer contains it.
    monkeypatch.setattr(tmux, "resolve_pane", lambda target: (target, target))
    live = register(client, "0:1.0")
    shell = register(client, "0:2.0")
    gone = register(client, "9:9.9")

    r = client.post("/recipients/prune", json={}).json()
    assert r["removed"] == [gone] and r["kept_offline"] == [shell]
    ids = {x["user_id"] for x in client.get("/recipients").json()["recipients"]}
    assert ids == {live, shell}

    r = client.post("/recipients/prune", json={"include_shells": True}).json()
    assert r["removed"] == [shell] and r["kept_offline"] == []
    ids = {x["user_id"] for x in client.get("/recipients").json()["recipients"]}
    assert ids == {live}


def test_closing_a_task_requires_a_verification_note(client):
    register(client, "0:0.0", "marten")
    tid = client.post("/tasks", json={"title": "Ship it", "assignee": "marten"}).json()["task"]["id"]

    r = client.patch(f"/tasks/{tid}", json={"status": "done"})
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert "note" in detail["error"]
    # The refusal carries the note guidance, in one sentence.
    assert detail["note"] == hub.NOTE_GUIDANCE
    assert "how to use the feature" in detail["note"]
    assert client.get("/tasks").json()["tasks"][0]["status"] == "open"

    # A note supplied with the close is enough, and it is kept on the task.
    r = client.patch(
        f"/tasks/{tid}",
        json={"status": "done", "note": "Run `buzz tasks`; note shows on the card."},
    )
    assert r.status_code == 200
    task = r.json()["task"]
    assert task["status"] == "done"
    assert task["note"].startswith("Run `buzz tasks`")


def test_a_note_left_earlier_satisfies_the_close(client):
    tid = client.post("/tasks", json={"title": "Two steps"}).json()["task"]["id"]
    client.patch(f"/tasks/{tid}", json={"note": "Open the dashboard and expand the task."})
    assert client.patch(f"/tasks/{tid}", json={"status": "done"}).status_code == 200


def test_blank_note_does_not_count_as_a_note(client):
    tid = client.post("/tasks", json={"title": "Whitespace"}).json()["task"]["id"]
    r = client.patch(f"/tasks/{tid}", json={"status": "done", "note": "   "})
    assert r.status_code == 422


def test_reopening_and_other_updates_never_need_a_note(client):
    tid = client.post("/tasks", json={"title": "Reopen me"}).json()["task"]["id"]
    client.patch(f"/tasks/{tid}", json={"status": "done", "note": "verified by hand"})
    assert client.patch(f"/tasks/{tid}", json={"status": "open"}).status_code == 200
    assert client.patch(f"/tasks/{tid}", json={"status": "picked_up"}).status_code == 200


def test_assignment_message_and_brief_tell_agents_to_leave_a_note(client):
    register(client, "0:1.0", "ibis")
    brief = client.post("/register", json={"tmux_pane": "0:0.0"}).json()["protocol_brief"]
    assert "--note" in brief and "a close without a note is refused" in brief
    # The brief points at the refusal instead of repeating NOTE_GUIDANCE.
    assert "how to use the feature" not in brief

    client.post("/tasks", json={"title": "Do a thing", "assignee": "ibis"})
    delivered = client._calls[-1][1]
    assert "--note" in delivered
    # The long "how to verify" wording is what the refusal carries, not
    # something repeated in every task message.
    assert "how to use the feature" not in delivered
    refusal = client.patch("/tasks/1", json={"status": "done"})
    assert refusal.json()["detail"]["note"] == hub.NOTE_GUIDANCE
    assert "how to use the feature" in hub.NOTE_GUIDANCE


def test_set_model_label_is_display_only(client):
    user = register(client, "0:0.0", model="claude-sonnet-4-6")

    r = client.post(f"/agents/{user}/model", json={"model": "  claude-opus-4-7 "})
    assert r.status_code == 200
    assert r.json()["recipient"]["model"] == "claude-opus-4-7"
    state = client.get("/api/state").json()
    assert next(x for x in state["recipients"] if x["user_id"] == user)["model"] == "claude-opus-4-7"

    r = client.post(f"/agents/{user}/model", json={"model": ""})
    assert r.status_code == 200 and r.json()["recipient"]["model"] is None

    assert client.post("/agents/nobody/model", json={"model": "x"}).status_code == 404


def test_status_is_shown_on_the_dashboard_state(client):
    jax = client.post("/register", json={"tmux_pane": "0:0.0", "requested_user": "jax"}).json()
    r = client.post("/status", json={"tmux_pane": "0:0.0", "text": "  working on\n#12:  pane ids "})
    assert r.status_code == 200
    assert r.json()["status"] == "working on #12: pane ids"
    client.post("/status", json={"tmux_pane": "0:0.0", "text": "done: pane ids"})
    # Repeating the current status adds nothing.
    client.post("/status", json={"tmux_pane": "0:0.0", "text": "done: pane ids"})
    agent = next(
        x for x in client.get("/api/state").json()["recipients"]
        if x["user_id"] == jax["user_id"]
    )
    assert [s["text"] for s in agent["summaries"]] == ["done: pane ids", "working on #12: pane ids"]
    assert {s["source"] for s in agent["summaries"]} == {"agent"}


def test_status_from_unregistered_pane_is_refused(client):
    r = client.post("/status", json={"tmux_pane": "0:1.0", "text": "hi"})
    assert r.status_code == 404
    r = client.post("/status", json={"tmux_pane": "0:1.0", "text": ""})
    assert r.status_code == 422


def test_monitor_records_harness_pane_titles_as_summaries(client, monkeypatch):
    register(client, "0:0.0", "jax")
    title = {"t": "⠂ Fix the flaky upload test"}
    monkeypatch.setattr(
        tmux, "pane_table",
        lambda: {"0:0.0": {"label": "0:0.0", "command": "claude", "title": title["t"]}},
    )
    tick = client.app.state.hub.monitor_tick
    asyncio.run(tick())
    # The spinner turning into Claude's idle mark is not a new topic.
    title["t"] = "✳ Fix the flaky upload test"
    asyncio.run(tick())
    client.post("/status", json={"tmux_pane": "0:0.0", "text": "working on #7"})
    asyncio.run(tick())  # unchanged title stays behind the agent's own line
    title["t"] = "Summarize open PRs | marin"
    asyncio.run(tick())
    summaries = client.get("/api/state").json()["recipients"][0]["summaries"]
    assert [(s["text"], s["source"]) for s in summaries] == [
        ("Summarize open PRs", "title"),
        ("working on #7", "agent"),
        ("Fix the flaky upload test", "title"),
    ]


def test_unregister_forgets_summaries(client):
    register(client, "0:0.0", "jax")
    client.post("/status", json={"tmux_pane": "0:0.0", "text": "working"})
    assert client.delete("/recipients/jax").status_code == 200
    register(client, "0:0.0", "jax")
    assert client.get("/api/state").json()["recipients"][0]["summaries"] == []


def _connect_node(client, name):
    """A second reachable machine whose tmux is the same fake as the local one."""
    from agent_swarm import nodes

    node = nodes.LocalNode(name)
    client.app.state.hub.fleet.add(node)
    return node


def test_register_records_the_node_it_came_from(client):
    _connect_node(client, "macbook")
    r = client.post(
        "/register",
        json={"tmux_pane": "0:0.0", "agent_id": "a-node", "node": "macbook"},
    )
    assert r.status_code == 200
    assert r.json()["node"] == "macbook"
    user = r.json()["user_id"]
    # Registering again from the same node keeps the row where it is; the
    # node is never derived from the handle.
    r = client.post("/register", json={"tmux_pane": "0:0.0", "agent_id": "a-node", "node": "macbook"})
    assert r.json()["user_id"] == user
    assert r.json()["node"] == "macbook"
    row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == user)
    assert row["node"] == "macbook"
    brief = client.post("/register", json={"tmux_pane": "0:1.0"}).json()["protocol_brief"]
    assert f"{user} (" in brief and "node=macbook" in brief


def test_agent_reregistering_from_another_node_moves_with_its_handle(client):
    _connect_node(client, "macbook")
    # Its MacBook pane is back to a bare shell: the agent left it.
    user = register(client, "0:2.0", agent_id="a-move", node="macbook")
    r = client.post("/register", json={"tmux_pane": "0:1.0", "agent_id": "a-move"})
    assert r.json()["user_id"] == user
    assert r.json()["node"] == tmux.local_node()


def test_register_and_send_refuse_an_unknown_node(client):
    r = client.post("/register", json={"tmux_pane": "0:0.0", "node": "nowhere"})
    assert r.status_code == 422
    assert r.json()["detail"]["error"] == "unknown node"
    assert tmux.local_node() in r.json()["detail"]["known"]
    register(client, "0:0.0", "jax")
    r = client.post(
        "/send", json={"tmux_pane": "0:0.0", "node": "nowhere", "recipient": "jax", "content": "x"}
    )
    assert r.status_code == 422


def test_same_pane_id_on_two_nodes_is_two_agents(client):
    _connect_node(client, "macbook")
    a = register(client, "0:0.0")
    b = register(client, "0:0.0", node="macbook")
    assert a != b
    rows = {r["user_id"]: r for r in client.get("/recipients").json()["recipients"]}
    assert rows[a]["node"] == tmux.local_node() and rows[b]["node"] == "macbook"
    # The sender is resolved on its own node, so a message from the MacBook
    # pane comes from b, not a.
    client.post("/send", json={"tmux_pane": "0:0.0", "node": "macbook", "recipient": a, "content": "hi"})
    assert client.get("/messages").json()["messages"][0]["sender"] == b


def test_agents_on_a_disconnected_node_read_offline_and_are_never_pruned(client):
    _connect_node(client, "macbook")
    user = register(client, "0:0.0", "puffin", node="macbook")
    client.app.state.hub.fleet.remove("macbook")
    row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == user)
    assert row["alive"] is False
    assert row["offline_reason"] == "recipient offline: node macbook is not connected"
    register(client, "0:1.0", "otter")
    r = client.post("/send", json={"tmux_pane": "0:1.0", "recipient": "puffin", "content": "hi"}).json()
    assert r["status"] == "held" and "node macbook is not connected" in r["delivery_error"]
    assert client._calls == []
    # Unreachable is not confirmed gone: prune must leave the registration.
    assert client.post("/recipients/prune", json={"include_shells": True}).json()["removed"] == []
    assert client.post("/agents/puffin/stop").status_code == 409
    peek = client.get("/api/peek/puffin").json()
    assert peek["text"] is None and "not connected" in peek["error"]


def test_spawn_on_a_named_node_registers_the_agent_there(client):
    _connect_node(client, "macbook")
    r = client.post("/agents/spawn", json={"flavor": "claude", "node": "macbook"})
    assert r.status_code == 200
    assert r.json()["node"] == "macbook"
    row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == r.json()["user_id"])
    assert row["node"] == "macbook"
    assert client.post("/agents/spawn", json={"flavor": "claude", "node": "nowhere"}).status_code == 422


def test_register_without_a_node_records_this_machine(client):
    r = client.post("/register", json={"tmux_pane": "0:0.0"})
    assert r.json()["node"] == tmux.local_node()


def test_spawn_assigns_a_bare_name_on_this_machine(client, codex_catalog):
    from agent_swarm import names

    r = client.post("/agents/spawn", json={"flavor": "codex", "model": "gpt-6-astra"})
    assert r.status_code == 200
    user = r.json()["user_id"]
    assert user in names.POOL
    row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == user)
    assert row["node"] == tmux.local_node()
    assert row["model"] == "gpt-6-astra"


def test_legacy_suffixed_handles_reserve_their_bare_name_over_http(client, monkeypatch):
    from agent_swarm import names

    # Every pool name but two is taken; one of the two survives only as a
    # legacy suffixed handle, so the other must be the one handed out.
    monkeypatch.setattr(names, "POOL", ["otter", "ferret"])
    register(client, "0:0.0", "otter-codex-gpt5-workstation")
    assert register(client, "0:1.0") == "ferret"
    # Both bases are taken now, so exhaustion suffixes whichever base the
    # RNG picks; either is correct as long as neither bare name is reused.
    r = client.post("/agents/spawn", json={"flavor": "claude"})
    assert r.status_code == 200
    assert r.json()["user_id"] in {"otter-2", "ferret-2"}


def test_registering_again_without_agent_id_keeps_the_handle(client):
    # Identity falls back to the pane on its node; a second register from the
    # same pane must find the row rather than allocate and evict.
    first = register(client, "0:0.0")
    again = register(client, "0:0.0")
    assert again == first
    _connect_node(client, "macbook")
    remote = register(client, "0:0.0", node="macbook")
    assert remote != first
    assert register(client, "0:0.0", node="macbook") == remote
    handles = {r["user_id"] for r in client.get("/recipients").json()["recipients"]}
    assert handles == {first, remote}


def test_whoami_resolves_the_pane_on_its_own_node(client):
    _connect_node(client, "macbook")
    local = register(client, "0:0.0")
    remote = register(client, "0:0.0", node="macbook")
    assert client.get("/whoami", params={"tmux_pane": "0:0.0"}).json()["user_id"] == local
    r = client.get("/whoami", params={"tmux_pane": "0:0.0", "node": "macbook"}).json()
    assert r["user_id"] == remote and r["node"] == "macbook"
    assert client.get("/whoami", params={"tmux_pane": "0:1.0"}).json()["user_id"] is None
    assert client.get("/whoami", params={"tmux_pane": "0:0.0", "node": "nowhere"}).status_code == 422


def test_whoami_ignores_a_pane_from_an_earlier_tmux(client, monkeypatch):
    register(client, "0:0.0", "jax")
    monkeypatch.setattr(tmux, "server_id", lambda: "srv-2")
    assert client.get("/whoami", params={"tmux_pane": "0:0.0"}).json()["user_id"] is None


class _AnsweringNode(nodes.LocalNode):
    """A reachable node whose deliveries end however the test says."""

    def __init__(self, name, result, db_path):
        super().__init__(name)
        self.result, self.db_path, self.seen = result, db_path, []

    def deliver(self, op_id, pane, tmux_server, text, **kw):
        import sqlite3

        # The message row must already exist, pending, under this op id.
        with sqlite3.connect(self.db_path) as c:
            row = c.execute("SELECT status FROM messages WHERE id=?", (int(op_id.split(".")[0]),)).fetchone()
        self.seen.append((op_id, pane, tmux_server, row[0] if row else None))
        return self.result


def test_delivery_is_recorded_before_dispatch_and_an_unknown_result_is_kept(client, tmp_path):
    node = _AnsweringNode("macbook", nodes.Result("unknown", "socket closed"), tmp_path / "db.sqlite")
    client.app.state.hub.fleet.add(node)
    register(client, "0:0.0", "puffin", node="macbook")
    register(client, "0:1.0", "otter")
    r = client.post("/send", json={"tmux_pane": "0:1.0", "recipient": "puffin", "content": "hi"})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is False and body["status"] == "unknown"
    assert body["delivery_error"] == "socket closed"
    # The node saw the pending row, keyed by the message id, before pasting.
    assert [(op.split(".")[0], *rest) for op, *rest in node.seen] == [
        (str(body["message_id"]), "0:0.0", "srv-1", "pending")]
    msg = client.get("/messages").json()["messages"][0]
    assert msg["status"] == "unknown"
    assert msg["delivery_error"] == "socket closed"
    # The owner path records the same way.
    r = client.post("/owner/send", json={"recipient": "puffin", "content": "hello"})
    assert r.json()["status"] == "unknown"
    assert len(node.seen) == 2


def test_nothing_typed_holds_the_message_and_delivered_settles_it(client, tmp_path):
    node = _AnsweringNode("macbook", nodes.Result("failed", "pane vanished"), tmp_path / "db.sqlite")
    client.app.state.hub.fleet.add(node)
    register(client, "0:0.0", "puffin", node="macbook")
    r = client.post("/owner/send", json={"recipient": "puffin", "content": "x"})
    assert r.json()["status"] == "held" and r.json()["ok"] is False
    node.result = nodes.Result("ok")
    r = client.post("/owner/send", json={"recipient": "puffin", "content": "y"})
    assert r.json()["status"] == "delivered" and r.json()["ok"] is True
    # The held one went first.
    statuses = [m["status"] for m in client.get("/messages").json()["messages"]]
    assert statuses == ["delivered", "delivered"]
    assert [text for _, _, _, text in node.seen][-2:] == ["pending", "pending"]


def test_refused_and_owner_bound_messages_carry_a_status(client):
    register(client, "0:0.0", "jax")
    register(client, "0:2.0", "shell")
    client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "owner", "content": "to you"})
    client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "shell", "content": "to a shell"})
    client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "ghost", "content": "to no one"})
    statuses = {m["recipient"]: m["status"] for m in client.get("/messages").json()["messages"]}
    assert statuses == {"owner": "delivered", "shell": "held", "ghost": "failed"}


def test_worktree_is_recorded_with_the_node_it_is_on(client):
    _connect_node(client, "macbook")
    register(client, "0:0.0", "jax")
    task = client.post("/tasks", json={"title": "t", "assignee": "jax"}).json()["task"]
    r = client.patch(f"/tasks/{task['id']}", json={"worktree": "/Users/k/repo-7", "worktree_node": "macbook"})
    assert r.json()["task"]["worktree_node"] == "macbook"
    # Unsaid, the path is on the server's own machine.
    r = client.patch(f"/tasks/{task['id']}", json={"worktree": "/home/k/repo-7"})
    assert r.json()["task"]["worktree_node"] == tmux.local_node()
    # Clearing the path clears where it was.
    r = client.patch(f"/tasks/{task['id']}", json={"worktree": None})
    assert r.json()["task"]["worktree"] is None and r.json()["task"]["worktree_node"] is None


def test_an_exception_during_delivery_leaves_the_message_unknown(client, tmp_path):
    class Exploding(nodes.LocalNode):
        def deliver(self, *a, **k):
            raise TimeoutError("socket read timed out")

    client.app.state.hub.fleet.add(Exploding("macbook"))
    register(client, "0:0.0", "puffin", node="macbook")
    r = client.post("/owner/send", json={"recipient": "puffin", "content": "x"})
    assert r.status_code == 200
    assert r.json()["status"] == "unknown"
    assert "TimeoutError" in r.json()["delivery_error"]
    msg = client.get("/messages").json()["messages"][0]
    assert msg["status"] == "unknown" and "TimeoutError" in msg["delivery_error"]


def test_messages_left_pending_by_a_previous_run_become_unknown(tmp_path):
    from agent_swarm import db

    conn = db.connect(tmp_path / "old.sqlite")
    stuck = db.record_message(conn, "owner", "otter", None, "in flight", "pending")
    done = db.record_message(conn, "owner", "otter", None, "landed", "delivered")
    conn.close()
    app = server.create_app(tmp_path / "old.sqlite", monitor=False)
    by_id = {m["id"]: m for m in TestClient(app, client=("127.0.0.1", 50000)).get("/messages").json()["messages"]}
    assert by_id[stuck]["status"] == "unknown"
    assert "stopped before" in by_id[stuck]["delivery_error"]
    assert by_id[done]["status"] == "delivered"


def test_a_node_that_cannot_observe_its_tmux_is_unavailable_not_empty(client):
    class Blind(nodes.LocalNode):
        def snapshot(self):
            raise nodes.Unavailable("tmux restarting")

    client.app.state.hub.fleet.add(Blind("macbook"))
    register(client, "0:0.0", "puffin", node="macbook")
    row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == "puffin")
    assert row["alive"] is False and row["observed"] is False
    assert "cannot observe its tmux" in row["offline_reason"]
    register(client, "0:1.0", "otter")
    assert client.post("/send", json={"tmux_pane": "0:1.0", "recipient": "puffin",
                                      "content": "hi"}).json()["status"] == "held"
    assert client.post("/recipients/prune", json={"include_shells": True}).json()["removed"] == []
    assert client.post("/agents/puffin/stop").status_code == 409
    peek = client.get("/api/peek/puffin")
    assert peek.status_code == 200
    asyncio.run(client.app.state.hub.monitor_tick())
    state = client.get("/api/state").json()
    assert state["activity"]["puffin"]["status"] == "stopped"


def test_a_failing_capture_does_not_end_the_monitor_tick(client):
    class Jumpy(nodes.LocalNode):
        def capture(self, pane, tmux_server, colors=False):
            raise RuntimeError("tmux hiccup")

    client.app.state.hub.fleet.add(Jumpy("macbook"))
    register(client, "0:0.0", "puffin", node="macbook")
    register(client, "0:1.0", "otter")
    asyncio.run(client.app.state.hub.monitor_tick())
    registry = client.app.state.hub.registry
    assert registry["puffin"]["hash"] is None and registry["puffin"]["status"] == "unknown"  # alive, but nothing could be read
    assert registry["otter"]["hash"]  # this one was read all the same


def test_monitor_flags_an_agent_stopped_by_an_error(client):
    screen = "\x1b[38;5;1m■ You've hit your usage limit.\x1b[39m\n› Ask Codex to do anything\n"
    asked = []

    class Limited(nodes.LocalNode):
        def capture(self, pane, tmux_server, colors=False):
            asked.append(colors)
            return (screen if colors else activity.strip_colors(screen)), None

    client.app.state.hub.fleet.add(Limited("macbook"))
    register(client, "0:0.0", "skink", node="macbook", flavor="codex")
    # The screen has been still for a while.
    client.app.state.hub.registry["skink"] = {
        "hash": activity.snapshot_hash(activity.strip_colors(screen)), "changed_at": 0.0,
        "status": "idle", "detail": None, "error": None, "since": 0.0, "notified": False,
    }
    asyncio.run(client.app.state.hub.monitor_tick())
    act = client.get("/api/state").json()["activity"]["skink"]
    assert act["status"] == "idle" and act["error"] == "■ You've hit your usage limit."
    assert asked == [True]  # one capture, with colors


def test_importing_the_server_module_builds_no_app():
    # Building the app opens the configured database and runs the startup
    # reconciliation; that belongs to the serving process alone.
    assert not hasattr(server, "app")


def test_spawn_and_stop_report_unknown_outcomes_distinctly(client, monkeypatch):
    def timed_out_launch(session=tmux.AGENTS_SESSION, command=None, cwd=None):
        raise tmux.Uncertain(
            "launch command did not report back: timed out",
            tmux.Created("agents:9.0", "agents:9.0", "srv-1"),
        )

    monkeypatch.setattr(tmux, "spawn_window", timed_out_launch)
    r = client.post("/agents/spawn", json={"flavor": "claude"})
    assert r.status_code == 200
    assert r.json()["launch"] == "unknown" and r.json()["tmux_pane"] == "agents:9.0"
    user = r.json()["user_id"]

    def no_window(session=tmux.AGENTS_SESSION, command=None, cwd=None):
        raise tmux.Uncertain("window creation did not report back: timed out")

    monkeypatch.setattr(tmux, "spawn_window", no_window)
    r = client.post("/agents/spawn", json={"flavor": "claude"})
    assert r.status_code == 502 and r.json()["detail"]["status"] == "unknown"

    monkeypatch.setattr(
        tmux, "pane_table",
        lambda: {"agents:9.0": {"label": "agents:9.0", "command": "claude", "title": ""}},
    )

    def kill_timed_out(pane):
        raise tmux.Uncertain("kill did not report back: timed out")

    monkeypatch.setattr(tmux, "kill_pane", kill_timed_out)
    r = client.post(f"/agents/{user}/stop")
    assert r.status_code == 502 and r.json()["detail"]["status"] == "unknown"


def test_dashboard_decisions_pass_their_own_tests():
    """The dashboard's pure decisions (delivery outcome, spawn target) are
    tested by Node's test runner; run them here so one suite covers both."""
    import shutil
    import subprocess

    if shutil.which("node") is None:
        pytest.skip("node is not installed")
    proc = subprocess.run(
        ["node", "--test", *sorted(str(p) for p in (WEB_ROOT / "test").glob("*.test.js"))],
        cwd=WEB_ROOT.parent, capture_output=True, text=True, timeout=120
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


def test_owner_can_trash_task_but_dependencies_are_protected(client):
    c = client
    parent = c.post('/tasks', json={'title': 'parent'}).json()['task']
    child = c.post('/tasks', json={'title': 'child', 'depends_on': [parent['id']]}).json()['task']
    assert c.delete(f"/tasks/{parent['id']}").status_code == 409
    assert c.delete(f"/tasks/{child['id']}").status_code == 200
    assert c.delete(f"/tasks/{parent['id']}").status_code == 200
    assert c.delete(f"/tasks/{parent['id']}").status_code == 404


def test_node_cannot_trash_tasks(client):
    c = client
    task = c.post('/tasks', json={'title': 'keep'}).json()['task']
    issued = c.post('/nodes/test-trash/token').json()
    response = c.delete(f"/tasks/{task['id']}", headers={'Authorization': f"Bearer {issued['token']}"})
    assert response.status_code == 403


def test_owner_reminder_follows_per_agent_conversation_inactivity(client, monkeypatch):
    clock = [10000.0]
    monkeypatch.setattr(hub.time, 'time', lambda: clock[0])
    a = client.post('/register', json={'tmux_pane': '0:0.0'}).json()['user_id']
    b = client.post('/register', json={'tmux_pane': '0:1.0'}).json()['user_id']
    def send(user, text='hello'):
        assert client.post('/owner/send', json={'recipient': user, 'content': text}).status_code == 200
        return client._calls[-1][1]
    hint = 'Reply via `buzz send --to owner'
    assert hint in send(a)
    clock[0] += 60
    assert send(a, 'follow-up') == '[agent-msg from owner] follow-up'
    assert hint in send(b)  # independent conversation
    clock[0] += 24 * 60
    # An agent reply keeps the established exchange active.
    assert client.post('/send', json={'tmux_pane': '0:0.0', 'recipient': 'owner', 'content': 'reply'}).status_code == 200
    clock[0] += 2 * 60
    assert hint not in send(a)
    clock[0] += 25 * 60
    assert hint in send(a)  # exactly 25 quiet minutes
    clock[0] += 1
    client.post('/register', json={'tmux_pane': '0:0.0'})
    assert hint in send(a)  # fresh registration gets its first reminder


def test_unsuccessful_owner_delivery_does_not_suppress_reminder(client, monkeypatch):
    user = client.post('/register', json={'tmux_pane': '0:0.0'}).json()['user_id']
    calls = []
    def fail(pane, body, *args, **kwargs):
        calls.append(body)
        return False, 'paste failed'
    monkeypatch.setattr(tmux, 'deliver', fail)
    for _ in range(2):
        r = client.post('/owner/send', json={'recipient': user, 'content': 'hello'})
        assert r.json()['status'] == 'held'
    assert len(calls) == 2 and all('Reply via `buzz send --to owner' in body for body in calls)


@pytest.mark.parametrize("existing", [False, True])
def test_register_refuses_missing_pane_without_changing_identity(client, existing):
    if existing:
        register(client, "0:0.0", agent_id="session-1")
    before = client.get("/recipients").json()
    response = client.post("/register", json={
        "tmux_pane": "%115", "agent_id": "session-1", "requested_user": "quokka"
    })
    assert response.status_code == 404
    assert "does not resolve" in response.json()["detail"]["error"]
    assert client.get("/recipients").json() == before


def test_agent_history_is_independent_and_pages_without_gaps(client, tmp_path):
    from agent_swarm import db
    conn = db.connect(tmp_path / "db.sqlite")
    ids = [db.record_message(conn, "owner", "old-agent", None, str(i), "delivered") for i in range(7)]
    # Equal and out-of-order timestamps must not affect cursor pagination.
    conn.execute("UPDATE messages SET ts=1 WHERE recipient='old-agent'")
    conn.commit()
    for i in range(301):
        db.record_message(conn, "busy", "owner", None, "noise", "delivered")
    assert not any(m["recipient"] == "old-agent" for m in client.get("/api/state").json()["messages"])
    url = "/api/agents/old-agent/messages"
    for scope in (None, "both"):
        params = {} if scope is None else {"scope": scope}
        assert client.get(url, params=params).status_code == 422
        assert client.get(f"{url}/count", params={**params, "after": 0, "before": 9}).status_code == 422
    first = client.get(url, params={"scope": "owner", "limit": 3}).json()
    assert [m["id"] for m in first["messages"]] == ids[-3:][::-1]
    assert first["has_more"]
    second = client.get(url, params={"scope": "owner", "limit": 3, "before": ids[-3]}).json()
    assert [m["id"] for m in second["messages"]] == ids[1:4][::-1]
    last = client.get(url, params={"scope": "owner", "limit": 3, "before": ids[1]}).json()
    assert [m["id"] for m in last["messages"]] == ids[:1]
    assert not last["has_more"]
    newer = client.get(url, params={"scope": "owner", "limit": 3, "after": ids[0]}).json()
    assert [m["id"] for m in newer["messages"]] == ids[1:4]
    assert newer["has_more"]
    # Opening at one message: the window is centred on it, oldest first, with
    # has_more still meaning "older history exists below the window".
    # Half the page lands at or before the id, half after it, so the target
    # sits near the middle with context on both sides.
    middle = client.get(url, params={"scope": "owner", "around": ids[3], "limit": 4}).json()
    assert [m["id"] for m in middle["messages"]] == ids[2:6]
    assert middle["has_more"]
    start = client.get(url, params={"scope": "owner", "around": ids[0], "limit": 4}).json()
    assert [m["id"] for m in start["messages"]] == ids[:3]
    assert not start["has_more"]
    end = client.get(url, params={"scope": "owner", "around": ids[-1], "limit": 4}).json()
    assert [m["id"] for m in end["messages"]] == ids[-2:]
    assert end["has_more"]
    # A message that is not in this conversation comes back without that id,
    # so the page can say so rather than silently landing somewhere else.
    absent = client.get(url, params={"scope": "owner", "around": 999999, "limit": 4}).json()
    assert absent["messages"] and not any(m["id"] == 999999 for m in absent["messages"])
    # Ids are global, so two loaded pages far apart may have nothing between
    # them: this count is what tells a jump apart from a real hole.
    assert client.get(f"{url}/count", params={"scope": "owner", "after": ids[0], "before": ids[-1]}).json()["count"] == 5
    assert client.get(f"{url}/count", params={"scope": "owner", "after": ids[-1], "before": ids[-1] + 1}).json()["count"] == 0
    noise = max(m["id"] for m in client.get("/messages?limit=1").json()["messages"])
    assert client.get("/api/agents/busy/messages/count", params={"scope": "owner", "after": ids[-1], "before": noise + 1}).json()["count"] == 301
    assert client.get(f"{url}/count", params={"scope": "owner", "after": 5, "before": 5}).status_code == 422
    assert client.get(f"{url}/count", params={"scope": "owner", "after": 1}).status_code == 422
    assert client.get(f"{url}/count", params={"scope": "owner", "after": ids[0], "before": ids[-1]},
                      headers={"X-Forwarded-For": "100.1.2.3"}).status_code == 401
    assert client.get(url, params={"scope": "owner", "before": 1, "after": 2}).status_code == 422
    assert client.get(url, params={"scope": "owner", "around": ids[3], "after": ids[0]}).status_code == 422
    assert client.get(url, params={"scope": "owner", "around": 0}).status_code == 422
    assert client.get(url, params={"scope": "owner", "around": ids[3]}, headers={"X-Forwarded-For": "100.1.2.3"}).status_code == 401
    assert client.get(url, params={"scope": "owner", "limit": -1}).status_code == 422
    assert client.get(url, params={"scope": "owner", "limit": 501}).status_code == 422
    assert client.get(url, headers={"X-Forwarded-For": "100.1.2.3"}).status_code == 401
    conn.close()



def test_owner_note_persists_and_is_visible_to_agent(client):
    c = client
    reg = {"tmux_pane": "0:0.0", "requested_user": "jax"}
    c.post('/register', json=reg)
    endpoint = '/agents/jax/owner-note'
    def agent():
        return next(r for r in c.get('/api/state').json()['recipients'] if r['user_id'] == 'jax')
    assert c.put(endpoint, json={'text':'  rhizome integration plan  '}).json()['owner_note'] == 'rhizome integration plan'
    assert agent()['summaries'][0]['source'] == 'owner'
    assert c.get('/whoami', params={'tmux_pane':'0:0.0'}).json()['owner_note'] == 'rhizome integration plan'
    resumed = c.post('/register', json=reg).json()
    assert 'Owner note about your work: rhizome integration plan' in resumed['protocol_brief']
    c.post('/status', json={'tmux_pane':'0:0.0','text':'working on tests'})
    assert agent()['owner_note'] == 'rhizome integration plan'
    assert agent()['summaries'][0]['source'] == 'agent'
    assert c.put(endpoint, json={'text':'review rhizome design'}).status_code == 200
    assert agent()['owner_note'] == 'review rhizome design'
    c.put(endpoint, json={'text':'review rhizome design'})
    assert len([s for s in agent()['summaries'] if s['source'] == 'owner']) == 2
    c.put(endpoint, json={'text':''})
    assert agent()['owner_note'] is None
    assert agent()['summaries'][0]['source'] == 'owner'
    assert agent()['summaries'][0]['text'] == ''
    assert c.put('/agents/nobody/owner-note', json={'text':'x'}).status_code == 404
    assert c.put(endpoint, json={'text':'x'*1001}).status_code == 422
    token = c.post('/nodes/note-test/token').json()['token']
    assert c.put(endpoint, json={'text':'forged'}, headers={'Authorization':f'Bearer {token}'}).status_code == 403
    c.put(endpoint, json={'text':'persistent assignment'})
    for i in range(25):
        c.post('/status', json={'tmux_pane':'0:0.0','text':f'progress {i}'})
    assert agent()['owner_note'] == 'persistent assignment'
    # The poll carries the newest three lines and the count; the rest are a fetch away.
    assert [s['text'] for s in agent()['summaries']] == ['progress 24', 'progress 23', 'progress 22']
    assert agent()['summary_total'] == 20
    kept = c.get('/api/summaries', params={'user': 'jax'}).json()['summaries']['jax']
    assert len(kept) == 20 and kept[0]['text'] == 'progress 24'


def test_reply_links_preview_and_delivery_note(client):
    c = client
    c.post('/register', json={'tmux_pane':'0:0.0','requested_user':'jax'})
    c.post('/register', json={'tmux_pane':'0:1.0','requested_user':'fox'})
    original = c.post('/send', json={'tmux_pane':'0:0.0','recipient':'owner','content':'original text '*20}).json()['message_id']
    response = c.post('/owner/send', json={'recipient':'jax','content':'my answer','reply_to':original,'client_id':'reply-1'})
    assert response.status_code == 200
    reply = c.get('/messages', params={'id':response.json()['message_id']}).json()['messages'][0]
    assert reply['reply_to'] == original
    assert reply['content'] == 'my answer'
    assert reply['reply_preview'] == {'id':original,'sender':'jax','content':('original text '*20).strip()[:100]}
    assert f'(in reply to message {original} from jax: "original text ' in c._calls[-1][1]
    assert f'buzz messages --id {original} shows all of it)' in c._calls[-1][1]
    assert c._calls[-1][1].endswith('my answer')
    for path in ['/api/state','/api/agents/jax/messages?scope=owner&limit=1']:
        messages = c.get(path).json()['messages']
        found = next(m for m in messages if m['id'] == reply['id'])
        assert found['reply_preview']['sender'] == 'jax'
        assert found['reply_to'] == original
    count = len(c._calls)
    again = c.post('/owner/send', json={'recipient':'jax','content':'my answer','reply_to':original,'client_id':'reply-1'})
    assert again.json()['message_id'] == reply['id']
    assert len(c._calls) == count
    for path, payload in [('/owner/send',{'recipient':'jax'}),('/send',{'tmux_pane':'0:0.0','recipient':'owner'})]:
        assert c.post(path, json={**payload,'content':'bad reply','reply_to':999999}).status_code == 422
    agent_reply = c.post('/send', json={'tmux_pane':'0:1.0','recipient':'jax','content':'agent answer','reply_to':original})
    assert agent_reply.status_code == 200
    assert '(in reply to message' in c._calls[-1][1]
    owner_reply = c.post('/send', json={'tmux_pane':'0:0.0','recipient':'owner','content':'answer for human','reply_to':reply['id']})
    assert c.get('/messages',params={'id':owner_reply.json()['message_id']}).json()['messages'][0]['reply_to'] == reply['id']


def test_task_patch_rejection_keeps_fields_dependencies_and_timestamp(client):
    c = client
    parent = c.post('/tasks', json={'title':'dependency'}).json()['task']
    before = c.post('/tasks', json={'title':'keep original title'}).json()['task']
    calls_before = len(c._calls)
    response = c.patch(f"/tasks/{before['id']}", json={
        'status':'done', 'title':'must not persist', 'description':'must not persist',
        'worktree':'/tmp/must-not-persist', 'depends_on':[parent['id']],
    })
    assert response.status_code == 422
    assert 'note' in response.json()['detail']
    after = next(t for t in c.get('/tasks').json()['tasks'] if t['id'] == before['id'])
    assert after == before
    assert len(c._calls) == calls_before
    # A valid next state commits the fields, verification and graph together.
    response = c.patch(f"/tasks/{before['id']}", json={
        'status':'done', 'title':'verified title', 'depends_on':[parent['id']],
        'note':'Open the task and check its dependency.',
    })
    assert response.status_code == 200
    completed = response.json()['task']
    assert (completed['status'],completed['title'],completed['depends_on']) == ('done','verified title',[parent['id']])
    # Explicitly clearing the note cannot fall back to the previous note.
    assert c.patch(f"/tasks/{before['id']}",json={'status':'done','note':'','depends_on':[]}).status_code == 422
    assert next(t for t in c.get('/tasks').json()['tasks'] if t['id'] == before['id']) == completed
    assert c.patch(f"/tasks/{before['id']}",json={'status':'open','note':'','depends_on':[]}).status_code == 200


def test_task_patch_bad_dependency_cannot_change_other_fields(client):
    c = client
    task = c.post('/tasks', json={'title':'original'}).json()['task']
    for dependency in [999999,task['id']]:
        response = c.patch(f"/tasks/{task['id']}",json={
            'status':'done','title':'changed','note':'verify','depends_on':[dependency],
        })
        assert response.status_code == 400
        assert next(t for t in c.get('/tasks').json()['tasks'] if t['id'] == task['id']) == task




def test_monitor_records_the_folder_each_agent_runs_in(client, monkeypatch, tmp_path):
    user = register(client, "0:0.0", agent_id="sess-a", flavor="claude")
    monkeypatch.setattr(
        tmux, "pane_table",
        lambda: {"0:0.0": {"label": "0:0.0", "command": "claude", "title": "", "cwd": "/work/a"}},
    )
    asyncio.run(client.app.state.hub.monitor_tick())
    assert db.get_recipient(db.connect(tmp_path / "db.sqlite"), user)["cwd"] == "/work/a"


def test_resume_starts_a_stopped_agents_session_in_its_folder(client, monkeypatch, tmp_path):
    folder = tmp_path / "work"
    folder.mkdir()
    user = client.post(
        "/register", json={"tmux_pane": "0:2.0", "agent_id": "sess-b", "flavor": "claude", "model": "claude-opus-5-5"},
    ).json()["user_id"]
    conn = db.connect(tmp_path / "db.sqlite")
    db.set_cwd(conn, user, str(folder))
    r = client.post(f"/agents/{user}/resume")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["cwd"] == str(folder) and body["tmux_pane"] == "agents:1.0"
    assert "--resume sess-b" in client._spawns[-1][1] and "command" not in body
    # Outside the start folders: a resumed session returns to its own folder.
    assert client._spawn_cwds == [str(folder)]
    row = db.get_recipient(conn, user)
    assert (row["tmux_pane"], row["agent_id"]) == ("agents:1.0", "sess-b")
    # A message waits for the resumed harness itself, even with a live
    # Claude in the new pane.
    table = {**tmux.pane_table(),
             "agents:1.0": {"label": "agents:1.0", "command": "claude", "title": ""}}
    monkeypatch.setattr(tmux, "pane_table", lambda: table)
    sent = client.post("/owner/send", json={"recipient": user, "content": "after resume"}).json()
    assert sent["status"] == "held" and "register" in sent["delivery_error"], sent
    # The harness registering from the new pane keeps the same handle, and
    # its message goes in.
    # The resume's command handed the new harness its launch token.
    token = db.held.launch(conn, user)["token"]
    assert client._spawns[-1][1].startswith(f"(export AGENT_SWARM_LAUNCH={token} && ")
    again = client.post("/register", json={"tmux_pane": "agents:1.0", "agent_id": "sess-b", "flavor": "claude",
                                           "launch": token})
    assert again.json().get("user_id") == user, again.text
    client.app.state.hub.drain(user)
    assert db.get_message(conn, sent["message_id"])["status"] == "delivered"


def test_resume_refuses_running_unknown_folder_and_sessionless_agents(client):
    live = register(client, "0:0.0", agent_id="sess-c", flavor="claude")
    assert "already running" in client.post(f"/agents/{live}/resume").json()["detail"]["error"]
    nofolder = register(client, "0:2.0", agent_id="sess-d", flavor="claude")
    r = client.post(f"/agents/{nofolder}/resume")
    assert r.status_code == 409 and "which folder" in r.json()["detail"]["error"]
    assert client.post("/agents/ghost/resume").status_code == 404
    assert client._spawn_cwds == []


def test_chats_endpoint(client):
    user = register(client, "0:1.0")
    client.post("/owner/send", json={"recipient": user, "content": "hello zephyr"})
    body = client.get("/api/chats").json()["chats"]
    assert [c["agent"] for c in body] == [user]
    assert client.get("/api/chats", params={"q": "zephyr"}).json()["chats"][0]["matches"] == 1
    assert client.get("/api/chats", params={"q": "nope"}).json()["chats"] == []
    assert client.get("/api/chats", params={"queens": "true"}).json()["chats"] == []


def test_retire_live_agent_archives_history_and_releases_name(client, tmp_path):
    db_conn = db.connect(tmp_path / "db.sqlite")
    user = "coyote"
    assert client.post("/register", json={"tmux_pane": "0:0.0", "agent_id": "old-session",
                                          "requested_user": user}).status_code == 200
    task = db.create_task(db_conn, "unfinished", None, user)
    db.update_task(db_conn, task["id"], status="picked_up", worktree="/work/old")
    done = db.create_task(db_conn, "completed", None, user)
    db.update_task(db_conn, done["id"], status="done", note="verified")
    mid = db.record_message(db_conn, user, "owner", None, "old note", "delivered")
    assert db.set_pinned(db_conn, mid, True)
    team = db.create_team(db_conn, "Pack")
    db.set_agent_team(db_conn, user, team["id"])
    db.update_team(db_conn, team["id"], queen=user)
    db.set_supervisor(db_conn, user, "coordinate", mid)
    db.record_summary(db_conn, user, "old status", "agent")

    response = client.post(f"/agents/{user}/retire")
    assert response.status_code == 200, response.text
    retired = response.json()
    archive = retired["archive_id"]
    assert client._kills == ["0:0.0"]
    assert retired["reopened_tasks"] == [{"id": task["id"], "title": "unfinished", "status": "picked_up"}]
    assert db.get_recipient(db_conn, archive) is None
    assert db.get_team(db_conn, team["id"])["queen"] is None
    assert db.get_supervisor(db_conn) is None
    assert db.list_pins(db_conn)[0]["sender"] == archive
    assert db.summaries_by_user(db_conn)[archive][0]["text"] == "old status"
    assert db.get_task(db_conn, done["id"])["assignee"] == archive
    reopened = db.get_task(db_conn, task["id"])
    assert (reopened["status"], reopened["assignee"], reopened["worktree"]) == ("open", None, "/work/old")
    from agent_swarm import names
    assert user not in names.used(db_conn)
    assert archive in names.used(db_conn)

    assert client.post("/owner/send", json={"recipient": user, "content": "stale address"}).status_code == 404
    assert user not in names.used(db_conn)

    register = {"tmux_pane": "0:1.0", "requested_user": user}
    assert client.post("/register", json={**register, "agent_id": "old-session"}).status_code == 409
    assert client.post("/register", json={**register, "requested_user": archive}).status_code == 409
    assert client.post("/register", json={**register, "agent_id": "new-session"}).status_code == 200
    assert client.get(f"/api/agents/{user}/messages?scope=owner").json()["messages"] == []
    assert all(t["assignee"] != user for t in db.list_tasks(db_conn))
    assert user not in db.summaries_by_user(db_conn)


def test_retire_stopped_agent_and_unknown_handle(client):
    assert client.post("/agents/ghost/retire").status_code == 404
    assert client.post("/register", json={"tmux_pane": "0:2.0",
                                          "requested_user": "alpaca"}).status_code == 200
    result = client.post("/agents/alpaca/retire")
    assert result.status_code == 200
    assert result.json()["already_stopped"]
    assert client._kills == []
    assert client.post("/agents/alpaca/retire").status_code == 404


def test_retire_remote_agent_waits_for_a_confirmed_stop(client, tmp_path):
    from types import SimpleNamespace

    conn = db.connect(tmp_path / "db.sqlite")
    db.register(conn, "alpaca", "%8", agent_id="remote-session", node="retire-test-node",
                tmux_server="remote-server")
    fleet = client.app.state.hub.fleet
    assert client.post("/agents/alpaca/retire").status_code == 409
    assert db.get_recipient(conn, "alpaca") is not None
    calls = []

    def kill(op, pane, server):
        calls.append((pane, server))
        return nodes.Result("unknown" if len(calls) == 1 else "ok")

    fleet.add(SimpleNamespace(
        name="retire-test-node", kill=kill,
        snapshot=lambda: nodes.PaneSnapshot("remote-server", {"%8"}, {"%8"}, {}),
    ))
    assert client.post("/agents/alpaca/retire").status_code == 502
    assert db.get_recipient(conn, "alpaca") is not None
    assert client.post("/agents/alpaca/retire").status_code == 200
    assert calls == [("%8", "remote-server")] * 2
    assert db.get_recipient(conn, "alpaca") is None


def test_the_monitor_reads_all_panes_at_once(client, monkeypatch):
    """One slow pane must not delay the others: both captures run together."""
    import asyncio
    import threading

    for pane in ("0:0.0", "0:1.0"):
        register(client, pane)
    together = threading.Barrier(2, timeout=5)

    def capture(pane, colors=False):
        together.wait()  # passes only when both captures are in flight
        return "idle", None

    monkeypatch.setattr(tmux, "capture_pane", capture)
    asyncio.run(client.app.state.hub.monitor_tick())
    assert not together.broken
    activity = client.get("/api/state").json()["activity"]
    assert len(activity) == 2 and all(a and a["status"] != "stopped" for a in activity.values())


@pytest.mark.parametrize("when", ["during the respawn", "after the switch"])
def test_a_tokenless_registration_of_a_switch_keeps_its_queue(client, monkeypatch, tmp_path, when):
    """serval: the switched-to harness registers from the expected pane and
    session without the token. Its messages wait, keep their lineage, and
    go in once a registration brings the token."""
    user, conn = _switchable(client, monkeypatch, tmp_path)
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "pi"))
    hub = client.app.state.hub
    lineage = db.get_recipient(conn, user)["lineage"]
    sent = {}
    in_front(monkeypatch, "0:0.0", "pi")
    replace = tmux.respawn_pane

    def tokenless():
        launch = db.held.launch(conn, user)
        # As serval sent it: no handle asked for; the pane says whose it is.
        assert register(client, "0:0.0", flavor="pi", agent_id=launch["expected_session"]) == user
        return launch

    def respawn(pane, cwd, *, launch):
        sent["body"] = client.post("/owner/send", json={"recipient": user, "content": "while switching"}).json()
        if when == "during the respawn":
            sent["launch"] = tokenless()
        return replace(pane, cwd)

    monkeypatch.setattr(tmux, "respawn_pane", respawn)
    r = switch(client, user, to="pi")
    assert r.status_code == 200, r.text
    if when == "after the switch":
        sent["launch"] = tokenless()
    mid = sent["body"]["message_id"]
    before = len(client._calls)
    hub.drain(user)
    m = db.get_message(conn, mid)
    assert m["status"] == "held" and "sent no launch token" in m["delivery_error"], m
    assert len(client._calls) == before
    assert db.get_recipient(conn, user)["lineage"] == lineage
    # The harness's own registration, with the token, lets it go in.
    launch = sent["launch"]
    register(client, "0:0.0", name=user, flavor="pi", agent_id=launch["expected_session"], launch=launch["token"])
    hub.drain(user)
    assert db.get_message(conn, mid)["status"] == "delivered"


def test_agent_client_id_replays_the_same_send_only(client):
    register(client, "0:0.0")
    target = register(client, "0:1.0")
    headers = {"X-Buzz-Client-Id": "retry-1"}
    body = {"tmux_pane": "0:0.0", "recipient": target, "content": "do it once"}
    first = client.post("/send", json=body, headers=headers).json()
    again = client.post("/send", json=body, headers=headers).json()
    assert first["status"] == again["status"] == "delivered"
    assert first["message_id"] == again["message_id"]
    for change in ({"content": "different"}, {"recipient": "owner"}):
        assert client.post("/send", json={**body, **change}, headers=headers).status_code == 422
    assert len(client._calls) == 1


@pytest.mark.parametrize(("owners", "peers"), [(475, 500), (14, 500), (34, 500), (58, 297), (262, 297)])
def test_owner_and_peer_pages_are_independent(client, tmp_path, owners, peers):
    with closing(db.connect(tmp_path / "db.sqlite")) as conn:
        owner_ids = [db.record_message(conn, "owner", "busy", None, str(i), "delivered") for i in range(owners)]
        peer_ids = [db.record_message(conn, "busy", "peer", None, str(i), "delivered") for i in range(peers)]
    url = "/api/agents/busy/messages"

    def page(scope, **params):
        return client.get(url, params={"scope": scope, "limit": 60, **params}).json()

    def numbers(p):
        return [m["id"] for m in p["messages"]]

    assert page("owner")["has_peers"]
    assert page("owner", around=peer_ids[40])["peer_target"]
    for scope, ids in (("owner", owner_ids), ("peers", peer_ids)):
        first = page(scope)
        assert numbers(first) == ids[-60:][::-1]
        assert first["has_more"] == (len(ids) > 60)
        second = page(scope, before=ids[-60:][0])
        assert numbers(second) == ids[-120:-60][::-1]
        assert second["has_more"] == (len(ids) > 120)
        assert numbers(page(scope, after=0)) == ids[:60]
        assert numbers(page(scope, around=ids[5])) == ids[:36]
        gap = client.get(url + "/count", params={"after": 0, "before": peer_ids[-1]+1, "scope": scope})
        assert gap.json()["count"] == len(ids)


@pytest.mark.parametrize("status", ["held", "pending", "delivered"])
def test_chat_first_page_preserves_old_waiting_and_last_owner_send(client, tmp_path, status):
    with closing(db.connect(tmp_path / "db.sqlite")) as conn:
        ids = [db.record_message(conn, "busy", "owner", None, "older", "delivered")]
        ids.append(db.record_message(conn, "owner", "busy", None, "order", status))
        for i in range(69):
            if i == 20 and status != "delivered":
                ids.append(db.record_message(conn, "owner", "busy", None, "later", "delivered"))
            else:
                ids.append(db.record_message(conn, "busy", "owner", None, "update", "delivered"))
    url = "/api/agents/busy/messages"
    first = client.get(url, params={"scope": "owner", "limit": 60}).json()
    assert [m["id"] for m in first["messages"]] == ids[:0:-1]
    assert first["has_more"]
    older = client.get(url, params={"scope": "owner", "limit": 60, "before": ids[-1] + 1}).json()
    assert [m["id"] for m in older["messages"]] == ids[-60:][::-1]
