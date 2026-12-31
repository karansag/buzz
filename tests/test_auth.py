"""Who may do what: loopback is the owner, a token is a node, nothing else gets in."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from agent_swarm import config, nodes, server, tmux
from tests.helpers import register


def owner(app):
    return TestClient(app, client=("127.0.0.1", 40000))


def remote(app, token=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return TestClient(app, client=("100.64.0.9", 40000), headers=headers)


def enrol(app, name):
    r = owner(app).post(f"/nodes/{name}/token")
    assert r.status_code == 200
    app.state.hub.fleet.add(nodes.LocalNode(name))
    return r.json()["token"]


@pytest.mark.parametrize("key", ["C-c", "C-b"])
def test_control_keys_are_owner_only(hub, key):
    token = enrol(hub, "macbook")
    assert remote(hub, token).post("/agents/otter/terminal", json={"key": key}).status_code == 403


def test_send_queued_is_owner_only(hub):
    token = enrol(hub, "macbook")
    assert remote(hub, token).post("/agents/otter/terminal", json={"send_queued": True}).status_code == 403


def test_a_request_from_the_tailnet_needs_a_token(hub):
    assert remote(hub).get("/health").status_code == 200
    r = remote(hub).get("/recipients")
    assert r.status_code == 401 and "authentication required" in r.json()["detail"]["error"]
    assert remote(hub, "nope").get("/recipients").status_code == 401
    assert owner(hub).get("/recipients").status_code == 200


def test_a_node_token_speaks_only_for_its_own_machine(hub):
    token = enrol(hub, "macbook")
    node = remote(hub, token)
    assert node.post("/register", json={"tmux_pane": "%1", "node": "macbook"}).status_code == 200
    r = node.post("/register", json={"tmux_pane": "%1", "node": "workstation"})
    assert r.status_code == 403 and r.json()["detail"]["error"] == "node mismatch"
    # Omitting the node means the hub's own machine, which a node is not.
    assert node.post("/register", json={"tmux_pane": "%1"}).status_code == 403
    assert node.get("/whoami", params={"tmux_pane": "%1"}).status_code == 403
    assert node.get("/whoami", params={"tmux_pane": "%1", "node": "macbook"}).json()["user_id"]
    assert node.post("/status", json={"tmux_pane": "%1", "node": "macbook", "text": "busy"}).status_code == 200
    assert node.post("/send", json={"tmux_pane": "%1", "node": "macbook", "recipient": "owner", "content": "hi"}).status_code == 200


def test_a_node_cannot_do_what_the_owner_does(hub):
    token = enrol(hub, "macbook")
    node = remote(hub, token)
    for method, path, body in [
        ("post", "/owner/send", {"recipient": "x", "content": "y"}),
        ("post", "/agents/spawn", {"flavor": "claude"}),
        ("post", "/teams", {"name": "t"}),
        ("get", "/teams", None),
        ("post", "/recipients/prune", {}),
        ("get", "/api/state", None),
        ("get", "/api/peek/x", None),
        ("get", "/tabs/usage/", None),
        ("post", "/agents/x/retire", None),
        ("post", "/recipients/retire", {"user_ids": ["x"]}),
        ("get", "/", None),
        ("get", "/nodes", None),
        ("post", "/nodes/other/token", None),
        ("delete", "/nodes/macbook", None),
    ]:
        r = getattr(node, method)(path, json=body) if body is not None else getattr(node, method)(path)
        assert r.status_code == 403, (method, path, r.status_code)
    # What an agent does is allowed, in its own name.
    assert node.get("/messages").status_code == 200
    assert node.get("/recipients").status_code == 200
    assert node.get("/tasks").status_code == 200
    assert node.post("/register", json={"tmux_pane": "%1", "node": "macbook"}).status_code == 200
    assert node.post("/tasks", json={"title": "from the laptop", "tmux_pane": "%1", "node": "macbook"}).status_code == 200


def test_tokens_are_issued_once_rotated_and_revoked(hub):
    first = enrol(hub, "macbook")
    listed = owner(hub).get("/nodes").json()
    assert [n["name"] for n in listed["nodes"]] == ["macbook"]
    assert listed["nodes"][0]["connected"] is True
    second = owner(hub).post("/nodes/macbook/token").json()["token"]
    assert second != first
    assert remote(hub, first).get("/recipients").status_code == 401
    assert remote(hub, second).get("/recipients").status_code == 200
    assert owner(hub).delete("/nodes/macbook").status_code == 200
    assert remote(hub, second).get("/recipients").status_code == 401
    assert hub.state.hub.fleet.get("macbook") is None
    assert owner(hub).delete("/nodes/macbook").status_code == 404


def test_the_hub_refuses_a_token_for_its_own_name(tmp_path, monkeypatch):
    # A fixed hostname with capitals, as macOS reports them: the hub must know
    # itself however the name is cased, on every machine the tests run on.
    monkeypatch.setattr(config.socket, "gethostname", lambda: "Mixed-Case-Host.local")
    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    app = server.create_app(tmp_path / "db.sqlite", monitor=False)
    assert tmux.local_node() == "mixed-case-host"
    for name in ("mixed-case-host", "Mixed-Case-Host"):
        r = owner(app).post(f"/nodes/{name}/token")
        assert r.status_code == 400, name
        assert "own node" in r.json()["detail"]["error"]
    assert owner(app).post("/nodes/Not%20Valid/token").status_code == 400
    assert owner(app).post("/nodes/other-box/token").status_code == 200


def test_loopback_trust_can_be_switched_off(tmp_path, monkeypatch):
    app = server.create_app(tmp_path / "db.sqlite", monitor=False, trust_loopback=False)
    assert owner(app).get("/recipients").status_code == 401
    assert owner(app).get("/health").status_code == 200
    monkeypatch.setenv("AGENT_SWARM_TRUST_LOOPBACK", "0")
    app = server.create_app(tmp_path / "db2.sqlite", monitor=False)
    assert owner(app).get("/recipients").status_code == 401


def test_a_node_cannot_take_over_or_remove_another_machines_agent(hub, monkeypatch):
    token = enrol(hub, "macbook")
    node = remote(hub, token)
    assert owner(hub).post(
        "/register", json={"tmux_pane": "%1", "agent_id": "known-session", "requested_user": "otter"}
    ).json()["user_id"] == "otter"
    # agent_id is public (recipients, protocol brief); it must not move an agent.
    r = node.post("/register", json={"tmux_pane": "%1", "node": "macbook", "agent_id": "known-session"})
    assert r.status_code == 403 and r.json()["detail"]["error"] == "agent belongs to another node"
    # Nor may a node reclaim the hub agent's handle while it is live...
    assert node.post("/register", json={"tmux_pane": "%1", "node": "macbook", "requested_user": "otter"}).status_code == 403
    # ...or once it is offline (its pane fell back to a shell).
    monkeypatch.setattr(
        tmux, "pane_table", lambda: {"%1": {"label": "a:0.0", "command": "bash", "title": ""}}
    )
    assert owner(hub).get("/recipients").json()["recipients"][0]["alive"] is False
    assert node.post("/register", json={"tmux_pane": "%1", "node": "macbook", "requested_user": "otter"}).status_code == 403
    assert node.delete("/recipients/otter").status_code == 403
    rows = {r["user_id"]: r["node"] for r in owner(hub).get("/recipients").json()["recipients"]}
    assert rows == {"otter": tmux.local_node()}
    # A node may still clear its own registrations, and the owner may move an agent.
    mine = register(node, "%1", node="macbook")
    assert mine != "otter"
    assert node.delete(f"/recipients/{mine}").status_code == 200
    r = owner(hub).post("/register", json={"tmux_pane": "%1", "node": "macbook", "agent_id": "known-session"})
    assert r.status_code == 200 and r.json()["user_id"] == "otter" and r.json()["node"] == "macbook"


def test_a_task_from_a_node_is_delivered_in_the_agents_name_not_the_owners(hub, monkeypatch):
    delivered = []
    monkeypatch.setattr(tmux, "deliver", lambda pane, text, **k: delivered.append(text) or (True, None))
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: ("❯ ", None))
    token = enrol(hub, "macbook")
    node = remote(hub, token)
    owner(hub).post("/register", json={"tmux_pane": "%1", "requested_user": "otter"})
    puffin = node.post("/register", json={"tmux_pane": "%1", "node": "macbook", "requested_user": "puffin"})
    assert puffin.status_code == 200
    # Without saying which agent is acting, a node may not assign at all.
    r = node.post("/tasks", json={"title": "do this", "assignee": "otter"})
    assert r.status_code == 403
    r = node.post("/tasks", json={"title": "do this", "assignee": "otter", "tmux_pane": "%1", "node": "macbook"})
    assert r.status_code == 200
    assert delivered and delivered[-1].startswith("[agent-msg from puffin · task #")
    msg = owner(hub).get("/messages").json()["messages"][0]
    assert msg["sender"] == "puffin" and msg["recipient"] == "otter"
    # Reassignment by PATCH is signed the same way.
    task_id = r.json()["task"]["id"]
    owner(hub).post("/register", json={"tmux_pane": "%1", "requested_user": "ibis"})
    r = node.patch(f"/tasks/{task_id}", json={"assignee": "ibis", "tmux_pane": "%1", "node": "macbook"})
    assert r.status_code == 200
    assert owner(hub).get("/messages").json()["messages"][0]["sender"] == "puffin"
    # The owner's dashboard still assigns as the owner.
    owner(hub).post("/tasks", json={"title": "from me", "assignee": "ibis"})
    assert owner(hub).get("/messages").json()["messages"][0]["sender"] == "owner"


def test_nodes_me_tells_a_caller_what_it_is(hub):
    token = enrol(hub, "macbook")
    assert remote(hub, token).get("/nodes/me").json() == {"kind": "node", "node": "macbook"}
    assert owner(hub).get("/nodes/me").json() == {"kind": "owner", "node": tmux.local_node()}


def proxied(app, login=None, peer="127.0.0.1"):
    """A request the way Tailscale Serve forwards it: from loopback, with
    forwarding headers and, for a tailnet user, its identity."""
    headers = {"X-Forwarded-For": "100.87.6.39", "X-Forwarded-Proto": "https"}
    if login:
        headers["Tailscale-User-Login"] = login
    return TestClient(app, client=(peer, 40000), headers=headers)


@pytest.fixture()
def named_hub(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_OWNER_LOGINS", "owner@example.com")
    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    monkeypatch.setattr(tmux, "resolve_pane", lambda t: (t, t))
    monkeypatch.setattr(tmux, "pane_table", lambda: {})
    return server.create_app(tmp_path / "db.sqlite", monitor=False)


def test_a_named_tailnet_user_through_tailscale_serve_is_the_owner(named_hub):
    hub = named_hub
    me = proxied(hub, "owner@example.com")
    assert me.get("/api/state").status_code == 200
    assert me.get("/").status_code == 200
    assert me.get("/nodes/me").json() == {"kind": "owner", "node": tmux.local_node()}
    assert me.post("/nodes/macbook/token").status_code == 200


def test_a_forwarded_request_without_an_identity_is_refused(named_hub):
    hub = named_hub
    r = proxied(hub).get("/api/state")
    assert r.status_code == 401 and "without a Tailscale identity" in r.json()["detail"]["error"]
    # The identity header means nothing from a peer that is not the loopback proxy.
    assert proxied(hub, "owner@example.com", peer="100.64.0.9").get("/api/state").status_code == 401
    # Plain loopback, not forwarded, is still the local owner.
    assert owner(hub).get("/api/state").status_code == 200


def test_any_vouched_login_is_the_owner_until_logins_are_named(hub):
    # No AGENT_SWARM_OWNER_LOGINS: Serve is tailnet-only and vouches for the
    # login, which on a single-user tailnet is the one person.
    assert proxied(hub, "owner@example.com").get("/api/state").status_code == 200
    assert proxied(hub, "owner@example.com").get("/nodes/me").json()["kind"] == "owner"
    assert owner(hub).get("/api/state").status_code == 200


def test_an_identity_header_alone_marks_a_proxied_request(hub, named_hub):
    # Loopback with a login header but no forwarding header never counts as
    # the plain local owner: it takes the proxied path and its rules.
    bare = TestClient(hub, client=("127.0.0.1", 40000), headers={"Tailscale-User-Login": "stranger@example.com"})
    assert bare.get("/nodes/me").json() == {"kind": "owner", "node": tmux.local_node()}  # proxied path, no allowlist
    named = TestClient(named_hub, client=("127.0.0.1", 40000), headers={"Tailscale-User-Login": "owner@example.com"})
    assert named.get("/nodes/me").json()["kind"] == "owner"
    other = TestClient(named_hub, client=("127.0.0.1", 40000), headers={"Tailscale-User-Login": "stranger@example.com"})
    assert other.get("/api/state").status_code == 403


def test_owner_logins_can_be_narrowed(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_OWNER_LOGINS", "owner@example.com, Other@Example.com")
    app = server.create_app(tmp_path / "db.sqlite", monitor=False)
    assert proxied(app, "owner@example.com").get("/api/state").status_code == 200
    assert proxied(app, "other@example.com").get("/api/state").status_code == 200
    r = proxied(app, "stranger@example.com").get("/api/state")
    assert r.status_code == 403 and "not an owner login" in r.json()["detail"]["error"]


def test_a_node_token_keeps_its_scope_through_the_proxy(named_hub):
    hub = named_hub
    token = enrol(hub, "macbook")
    c = TestClient(
        hub, client=("127.0.0.1", 40000),
        headers={"Authorization": f"Bearer {token}", "X-Forwarded-For": "100.87.6.39",
                 "Tailscale-User-Login": "owner@example.com"},
    )
    assert c.get("/nodes/me").json() == {"kind": "node", "node": "macbook"}
    assert c.get("/api/state").status_code == 403


def test_proxied_identity_still_works_when_loopback_trust_is_off(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_OWNER_LOGINS", "owner@example.com")
    app = server.create_app(tmp_path / "db.sqlite", monitor=False, trust_loopback=False)
    assert owner(app).get("/api/state").status_code == 401
    assert proxied(app, "owner@example.com").get("/api/state").status_code == 200


def test_notifications_require_auth_and_use_the_registered_node_identity(hub):
    assert remote(hub).post('/notify', json={'content': 'Fake result'}).status_code == 401
    node = remote(hub, enrol(hub, 'test-notifier'))
    body = {'tmux_pane': '%1', 'node': 'test-notifier', 'content': 'Fake job finished'}
    user = node.post('/register', json={'tmux_pane': '%1', 'node': 'test-notifier'}).json()['user_id']
    assert node.post('/notify', json={**body, 'node': 'another-node'}).status_code == 403
    assert node.post('/notify', json={**body, 'sender': 'owner'}).status_code == 422
    assert node.post('/notify', json=body).status_code == 200
    messages = owner(hub).get('/messages').json()['messages']
    assert len(messages) == 1
    assert (messages[0]['sender'], messages[0]['recipient'], messages[0]['notify']) == (user, 'owner', 1)


LOCAL = "http://127.0.0.1:8765"
SERVED = "https://box.meadow.ts.net:8445"
LOGIN = {"Tailscale-User-Login": "owner@example.com"}
SERVE = {**LOGIN, "X-Forwarded-For": "100.87.6.39", "X-Forwarded-Proto": "https"}


def ask(app, method, url, headers=(), peer="127.0.0.1", path="/tasks"):
    """One request, with exactly these headers beside the usual Host."""
    return TestClient(app, client=(peer, 40000), base_url=url).request(
        method, path, headers=headers, **({"json": {"title": "Water the plants"}} if method == "POST" else {}))


@pytest.mark.parametrize("url", ["http://127.0.0.1:8765", "http://localhost:8765", "http://LocalHost", "http://[::1]:9", "http://127.0.0.1"])
def test_the_hubs_own_names_on_this_machine_are_the_owner(hub, url):
    assert ask(hub, "GET", url).status_code == 200
    assert ask(hub, "POST", url).status_code == 200
    assert ask(hub, "POST", url, {"Origin": url.lower()}).status_code == 200


@pytest.mark.parametrize("host", ["evil.example", "evil.example:8765", "127.0.0.1.evil.example", "localhost.evil.example:8765", "evil.example@127.0.0.1",
                                  "127.0.0.1:8765, evil.example", "localhost:x", "localhost:", "", " ", "box.meadow.ts.net:8445", "0.0.0.0:8765", "127.0.0.1/x"])
def test_a_website_that_points_its_name_at_this_machine_is_refused(hub, host):
    for path in ("/tasks", "/api/state", "/", "/static/portal.js"):
        r = ask(hub, "GET", LOCAL, {"Host": host}, path=path)
        assert r.status_code == 403 and "not one of the hub's own" in r.json()["detail"]["error"], path
    assert ask(hub, "POST", LOCAL, {"Host": host, "Origin": f"http://{host}"}).status_code == 403
    assert ask(hub, "GET", LOCAL).json() == {"tasks": []}


@pytest.mark.parametrize("claim", [LOGIN, SERVE])
@pytest.mark.parametrize("host", ["evil.example:8765", "ts.net", "ts.net.evil.example", "evilts.net", "box.meadow.ts.net.:8445"])
def test_such_a_website_cannot_claim_to_come_through_tailscale(named_hub, claim, host):
    """It may set any header of a request to its own name."""
    assert ask(named_hub, "GET", LOCAL, {**claim, "Host": host}).status_code == 403
    assert ask(named_hub, "POST", LOCAL, {**claim, "Host": host, "Origin": f"http://{host}"}).status_code == 403


def test_two_hosts_or_two_origins_are_refused(hub):
    assert ask(hub, "GET", LOCAL, [("Host", "127.0.0.1"), ("Host", "evil.example")]).status_code == 403
    assert ask(hub, "GET", LOCAL, [("Host", "127.0.0.1"), ("Host", "127.0.0.1")]).status_code == 403
    assert ask(hub, "GET", LOCAL, [("Origin", LOCAL), ("Origin", "http://evil.example")]).status_code == 403


FOREIGN = ["null", "", "http://evil.example", "http://127.0.0.1:3000", "http://127.0.0.1", "http://localhost:8765", "tauri://localhost", "127.0.0.1:8765",
           "https://box.meadow.ts.net", "https://box.meadow.ts.net:8447", "http://box.meadow.ts.net", "https://other.meadow.ts.net:8445", f"{SERVED}/x", f"{SERVED} {SERVED}"]


@pytest.mark.parametrize("origin", FOREIGN)
@pytest.mark.parametrize("url, headers", [(LOCAL, {}), (SERVED, SERVE)])
def test_a_request_from_another_page_is_refused(named_hub, url, headers, origin):
    for method in ("GET", "POST"):
        r = ask(named_hub, method, url, {**headers, "Origin": origin})
        assert r.status_code == 403 and "another website" in r.json()["detail"]["error"], method
    # A POST without a body needs no permission from the browser first.
    assert TestClient(named_hub, client=("127.0.0.1", 1), base_url=url).post("/api/messages/1/cancel", headers={**headers, "Origin": origin}).status_code == 403
    assert ask(named_hub, "GET", LOCAL).json() == {"tasks": []}


@pytest.mark.parametrize("url, headers", [(LOCAL, {}), (SERVED, SERVE), (SERVED, LOGIN), ("https://box.meadow.ts.net", SERVE)])
def test_the_dashboard_itself_works(named_hub, url, headers):
    for more in ({"Origin": url, "Sec-Fetch-Site": "same-origin"}, {"Sec-Fetch-Site": "same-origin"}, {"Sec-Fetch-Site": "none"}, {}):
        for method in ("GET", "POST"):
            assert ask(named_hub, method, url, {**headers, **more}).status_code == 200, (method, more)
    assert ask(named_hub, "GET", url, {**headers, "Origin": url}, path="/static/portal.js").status_code == 200


def test_the_default_port_may_be_written_or_not(named_hub):
    assert ask(named_hub, "POST", "https://box.meadow.ts.net", {**SERVE, "Host": "box.meadow.ts.net:443", "Origin": "https://box.meadow.ts.net"}).status_code == 200
    # Port 80 of the same machine is another page.
    assert ask(named_hub, "POST", "https://box.meadow.ts.net", {**SERVE, "Origin": "http://box.meadow.ts.net"}).status_code == 403


@pytest.mark.parametrize("site", ["cross-site", "same-site", "new-word"])
@pytest.mark.parametrize("url, headers", [(LOCAL, {}), (SERVED, SERVE)])
def test_without_an_origin_another_site_can_only_link_here(named_hub, url, headers, site):
    me = TestClient(named_hub, client=("127.0.0.1", 1), base_url=url, headers={**headers, "Sec-Fetch-Site": site})
    assert me.get("/", headers={"Sec-Fetch-Mode": "navigate"}).status_code == 200
    for method, path in [("POST", "/tasks"), ("PATCH", "/tasks/1"), ("DELETE", "/tasks/1"), ("PUT", "/unblock"), ("POST", "/api/messages/1/cancel")]:
        assert me.request(method, path).status_code == 403, path


def test_a_token_works_from_anywhere_and_under_any_name(hub):
    token = enrol(hub, "macbook")
    for peer in ("127.0.0.1", "100.64.0.9"):
        r = ask(hub, "GET", "http://hub-host:8765", {"Authorization": f"Bearer {token}"}, peer=peer, path="/nodes/me")
        assert r.json() == {"kind": "node", "node": "macbook"}


def test_a_page_cannot_open_the_nodes_websocket(hub):
    """A page cannot send a token with a websocket, and nothing else counts there."""
    for url, headers in [(LOCAL, {"Origin": "http://evil.example"}), (LOCAL, {"Origin": LOCAL}), (LOCAL, {"Host": "evil.example", **LOGIN}), (SERVED, SERVE)]:
        with pytest.raises(WebSocketDisconnect) as closed:
            with TestClient(hub, client=("127.0.0.1", 1), base_url=url).websocket_connect("/nodes/ws", headers=headers):
                pass
        assert closed.value.code == 1008


def test_health_says_the_same_to_everybody(hub):
    assert ask(hub, "GET", "http://evil.example", path="/health").status_code == 200


def test_no_other_website_can_show_an_answer_in_a_frame(hub):
    token = enrol(hub, "macbook")
    for r, status in [(ask(hub, "GET", LOCAL, path="/"), 200), (ask(hub, "GET", LOCAL, path="/static/portal.js"), 200), (ask(hub, "GET", LOCAL, path="/health"), 200),
                      (ask(hub, "GET", LOCAL, path="/tabs/none/"), 404), (ask(hub, "POST", LOCAL), 200), (ask(hub, "GET", "http://evil.example", path="/"), 403),
                      (ask(hub, "GET", LOCAL, peer="100.64.0.9", path="/"), 401), (remote(hub, token).get("/nodes/me"), 200)]:
        assert (r.status_code, r.headers.get_list("content-security-policy")) == (status, ["frame-ancestors 'self'"])


@pytest.mark.parametrize("site, status", [("cross-site", 403), ("same-site", 403), ("same-origin", 200), ("none", 200), (None, 200)])
def test_another_site_cannot_move_the_read_mark_of_a_board(hub, site, status):
    me = owner(hub)
    assert me.post("/teams", json={"name": "garden"}).status_code == 200
    headers = {"Sec-Fetch-Site": site} if site else {}
    assert me.get("/teams/garden/board?mark=1", headers=headers).status_code == status
    assert me.get("/teams/garden/board", headers=headers).status_code == 200
