import hashlib
import stat

from fastapi.testclient import TestClient

from agent_swarm import client as buzz, config, service_credentials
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
