import hashlib
import stat

from fastapi.testclient import TestClient

from agent_swarm import client as buzz, config, db, service_credentials
from agent_swarm.db import messages as message_store
from tests.test_auth import enrol, owner, remote


def sender_token(letter):
    return service_credentials.TOKEN_PREFIX + letter * 43


def registration(token):
    return {"token_hash": hashlib.sha256(token.encode()).hexdigest()}


def test_service_credential_only_sends_to_owner(hub):
    admin = owner(hub)
    token = sender_token("a")
    register = "/service-senders/litter-watch/token"
    deliver = service_credentials.DELIVERY_PATH
    assert admin.post(register, json=registration(token)).status_code == 200
    assert admin.post(register, json=registration(sender_token("b"))).status_code == 409

    service = remote(hub, token)
    content = "# Status 🐈\n\n" + "- Reading normal\n" * 200
    payload = {"name": "litter-watch", "recipient": "owner", "content": content}
    assert remote(hub, sender_token("b")).post(deliver, json=payload).status_code == 401
    assert admin.post(deliver, json=payload).status_code == 403
    assert service.post(deliver, json={**payload, "name": "wifi-watch"}).status_code == 403
    assert service.post(deliver, json={**payload, "recipient": "otter"}).status_code == 403
    response = service.post(deliver, json=payload)
    assert response.status_code == 200, response.text
    assert admin.get("/api/chats").json()["chats"][0]["agent"] == "svc:litter-watch"
    message = admin.get("/messages", params={"id": response.json()["message_id"]}).json()["messages"][0]
    assert (message["sender"], message["recipient"], message["content"]) == ("svc:litter-watch", "owner", content)
    assert not admin.get("/recipients").json()["recipients"]
    assert admin.post("/owner/send", json={"recipient": "svc:litter-watch", "content": "reply"}).status_code == 403

    for peer in (service, TestClient(hub, client=("127.0.0.1", 40000),
                                    headers={"Authorization": f"Bearer {token}", "Tailscale-User-Login": "owner"})):
        assert peer.get("/messages").status_code == 403
        assert peer.get("/api/chats").status_code == 403
        assert peer.post("/send", json=payload).status_code == 403
        assert peer.post("/owner/send", json=payload).status_code == 403
        assert peer.post("/register", json={"tmux_pane": "%1"}).status_code == 403
        assert peer.post(register, json=registration(token)).status_code == 403
        assert peer.delete(register).status_code == 403

    payload.update(content="Litter needs attention", notify=True)
    assert service.post(deliver, json=payload).status_code == 200
    limited = service.post(deliver, json=payload)
    assert limited.status_code == 429 and int(limited.headers["retry-after"]) > 0
    assert admin.delete(register).status_code == 200
    assert service.post(deliver, json=payload).status_code == 401


def test_current_queen_can_register_service_on_remote_node(hub):
    admin = owner(hub)
    node = remote(hub, enrol(hub, "raspberrypi"))
    identity = {"node": "raspberrypi", "tmux_pane": "%1"}
    registered = node.post("/register", json=identity).json()["user_id"]
    assert node.post("/register", json={**identity, "requested_user": "svc:wifi-watch"}).status_code == 400
    assert node.post(service_credentials.DELIVERY_PATH, json={
        "name": "wifi-watch", "recipient": "owner", "content": "no",
    }).status_code == 403
    path = "/service-senders/wifi-watch/token"
    body = {**identity, **registration(sender_token("c"))}
    assert node.post(path, json=registration(sender_token("c"))).status_code == 403
    assert node.post(path, json=body).status_code == 403
    team_id = admin.post("/teams", json={"name": "ops"}).json()["team"]["id"]
    assert admin.post(f"/agents/{registered}/team", json={"team_id": team_id}).status_code == 200
    assert admin.patch(f"/teams/{team_id}", json={"queen": registered}).status_code == 200
    response = node.post(path, json=body)
    assert response.status_code == 200, response.text
    assert node.delete(path).status_code == 403
    other_path = "/service-senders/another-team/token"
    assert admin.post(other_path, json=registration(sender_token("d"))).status_code == 200
    assert node.delete(other_path, params=identity).status_code == 403


def test_service_send_rate_limit(hub, monkeypatch):
    now = [1_800_000_000]
    monkeypatch.setattr(message_store.time, "time", lambda: now[0])
    token = sender_token("e")
    assert owner(hub).post("/service-senders/litter-watch/token", json=registration(token)).status_code == 200
    service = remote(hub, token)
    deliver = service_credentials.DELIVERY_PATH
    payload = {"name": "litter-watch", "recipient": "owner", "content": "A new event"}
    for _ in range(message_store.SERVICE_MESSAGES_PER_HOUR):
        assert service.post(deliver, json=payload).status_code == 200
    limited = service.post(deliver, json=payload)
    assert limited.status_code == 429 and limited.headers["Retry-After"] == "3600"
    now[0] += 3600
    assert service.post(deliver, json=payload).status_code == 200


def test_services_share_daily_notification_budget(hub, monkeypatch):
    now = [1_800_000_000 // 86400 * 86400]
    monkeypatch.setattr(message_store.time, "time", lambda: now[0])
    admin = owner(hub)
    deliver = service_credentials.DELIVERY_PATH
    for index in range(db.DAILY_LIMIT + 1):
        name = f"watcher-{index}"
        token = sender_token(chr(ord("a") + index))
        assert admin.post(f"/service-senders/{name}/token", json=registration(token)).status_code == 200
        service = remote(hub, token)
        payload = {"name": name, "recipient": "owner", "content": "Attention", "notify": True}
        response = service.post(deliver, json=payload)
        if index < db.DAILY_LIMIT:
            assert response.status_code == 200
        else:
            assert response.status_code == 429 and response.headers["Retry-After"] == "86400"
            now[0] += 86400
            assert service.post(deliver, json=payload).status_code == 200


def test_cli_provision_and_send_without_pane(monkeypatch, tmp_path, fake_hub, capsys):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.delenv("AGENT_SWARM_CONFIG")
    monkeypatch.delenv("TMUX", raising=False)
    monkeypatch.delenv("TMUX_PANE", raising=False)
    config.write("https://hub.example", "unrelated-node-credential", "raspberrypi")

    def must_not_find_pane(*args):
        raise AssertionError("service commands must not resolve a pane")

    monkeypatch.setattr(buzz, "caller", must_not_find_pane)
    assert buzz.main(["service-token", "wifi-watch", "--as-owner"]) == 0
    _, _, provisioning = fake_hub.calls[-1]
    path = tmp_path / ".agent-swarm/service-tokens/wifi-watch.token"
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    token = path.read_text().strip()
    assert provisioning["json"] == registration(token)
    assert token not in capsys.readouterr().out
    assert buzz.main(["service-token", "wifi-watch", "--as-owner"]) == 0
    assert path.read_text().strip() == token

    assert buzz.main(["send", "--as-service", "wifi-watch", "--to", "owner", "--message", "📶\nReport"]) == 0
    assert buzz.main(["notify", "--as-service", "wifi-watch", "📶"]) == 0
    for method, path_used, args in fake_hub.calls[-2:]:
        assert method == "POST" and path_used == service_credentials.DELIVERY_PATH
        assert args["headers"] == {"Authorization": f"Bearer {token}"}
        assert args["json"]["recipient"] == "owner"
        assert "tmux_pane" not in args["json"]
    assert fake_hub.calls[-2][2]["json"]["content"] == "📶\nReport"
    assert fake_hub.calls[-1][2]["json"]["notify"] is True
    assert buzz.main(["send", "--as-service", "wifi-watch", "--to", "otter", "--message", "no"]) != 0
    path.chmod(0o644)
    assert buzz.main(["notify", "--as-service", "wifi-watch", "no"]) != 0
    assert "0600" in capsys.readouterr().err


def test_cli_remote_enrollment_prints_only_the_digest(tmp_path, monkeypatch, fake_hub, capsys):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.delenv("AGENT_SWARM_CONFIG")
    assert buzz.main(["service-token", "wifi-watch", "--prepare"]) == 0
    digest = capsys.readouterr().out.strip()
    path = tmp_path / ".agent-swarm/service-tokens/wifi-watch.token"
    assert digest == registration(path.read_text().strip())["token_hash"]
    assert fake_hub.calls == []

    owner_config = tmp_path / "owner" / "node.toml"
    monkeypatch.setenv("AGENT_SWARM_CONFIG", str(owner_config))
    assert buzz.main(["service-token", "wifi-watch", "--as-owner", "--register-hash", digest]) == 0
    assert fake_hub.calls[-1][2]["json"] == {"token_hash": digest}
    assert not (owner_config.parent / "service-tokens").exists()
