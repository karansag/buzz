"""Private databases, invented registrations and a loopback HTTP/2 peer only."""

import asyncio
import base64
from contextlib import asynccontextmanager
import json
import logging
import socket
import time
import uuid

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils
import h2.config
import h2.connection
import h2.events
import httpx
import pytest
from fastapi.testclient import TestClient

from agent_swarm import apns, db, server
from agent_swarm.db import decisions, push
from tests.helpers import register

LOGIN = {"Tailscale-User-Login": "reader@example.invalid"}
ID = str(uuid.uuid4())
PATH = "/push/devices/" + ID
TOKEN = "1a" * 32
KINDS = dict(questions=True, notify=True, answers="phone", attention=False)
DATA = dict(name="Sample", app="light", environment="production", vendor=str(uuid.uuid4()),
            token=TOKEN, kinds=KINDS, turn_on=True)


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    connect = socket.socket.connect

    def local(sock, address):
        if isinstance(address, tuple) and address[0] not in ("127.0.0.1", "::1"):
            pytest.fail("External address in APNs test")
        return connect(sock, address)

    monkeypatch.setattr(socket.socket, "connect", local)
    monkeypatch.delenv("AGENT_SWARM_APNS_KEY", raising=False)
    monkeypatch.setenv("AGENT_SWARM_OWNER_LOGINS", LOGIN["Tailscale-User-Login"])


@pytest.fixture
def key(tmp_path):
    path = tmp_path / "example.p8"
    path.write_bytes(ec.generate_private_key(ec.SECP256R1()).private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    path.chmod(0o600)
    return apns.SigningKey(path, "T" * 10, "K" * 10)


@pytest.fixture
def enabled(client):
    hub = client.app.state.hub
    hub.push = object()
    hub.conn.push_enabled = True
    client.headers.update(LOGIN)
    response = client.put(PATH, json=DATA)
    assert response.status_code == 200, response.text
    return hub.conn


def test_key_permissions_and_token(key, tmp_path, monkeypatch):
    path = tmp_path / "example.p8"
    monkeypatch.setenv("AGENT_SWARM_APNS_KEY", str(path))
    monkeypatch.setenv("AGENT_SWARM_APNS_TEAM", "T" * 10)
    monkeypatch.setenv("AGENT_SWARM_APNS_KEY_ID", "K" * 10)
    path.chmod(0o640)
    assert apns.configured() is None
    now = time.time()
    token = key.token()
    header, claims, signature = token.split(".")
    assert json.loads(base64.urlsafe_b64decode(header + "==")) == {"kid": "K" * 10, "alg": "ES256"}
    assert json.loads(base64.urlsafe_b64decode(claims + "=="))["iss"] == "T" * 10
    raw = base64.urlsafe_b64decode(signature + "==")
    key.key.public_key().verify(utils.encode_dss_signature(int.from_bytes(raw[:32]), int.from_bytes(raw[32:])),
                                f"{header}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))
    monkeypatch.setattr(time, "time", lambda: now + 2390)
    assert key.token() == token
    monkeypatch.setattr(time, "time", lambda: now + 2401)
    assert key.token() != token


def test_off_and_owner_boundary(client):
    assert apns.configured() is None
    assert client.get("/push/devices").json()["ready"] is False
    assert client.put(PATH, headers=LOGIN, json=DATA).status_code == 409
    for method, path in (("PUT", PATH), ("PATCH", PATH), ("POST", PATH + "/test"),
                         ("POST", "/push/changes/1/seen")):
        assert client.request(method, path, json={"kinds": KINDS}).status_code == 403
    token = client.post("/nodes/otter/token").json()["token"]
    headers = {**LOGIN, "Authorization": "Bearer " + token}
    assert client.delete(PATH, headers=headers).status_code == 403
    assert client.get("/push/devices", headers=headers).status_code == 403
    assert client.put(PATH, headers={"Tailscale-User-Login": "visitor@example.invalid"}, json=DATA).status_code == 403
    assert client.put(PATH, json=DATA, headers=headers).status_code == 403
    assert client.put(PATH, json=DATA, headers={**LOGIN, "Origin": "https://foreign.invalid"}).status_code == 403


def test_takeover_refresh_and_changes(enabled, client):
    full = "/push/devices/" + str(uuid.uuid4())
    assert client.put(full, json=dict(DATA, app="full", token="ab" * 32)).json()["device"]["on"]
    off = client.put(PATH, json=dict(DATA, turn_on=False)).json()["device"]
    assert not off["on"] and off["replaced_by"] == "full"
    db.record_notification(enabled, "oak", "hidden")
    assert [r[0] for r in enabled.execute("SELECT device FROM push_queue")] == [full.split("/")[-1]]
    assert client.delete(full).json()["ok"]
    assert push.claim(enabled) is None
    assert client.put(full, json=dict(DATA, app="full", turn_on=False)).status_code == 404
    assert client.put(PATH, json=DATA).json()["device"]["on"]
    changed = dict(KINDS, attention=True)
    assert client.patch(PATH, json={"kinds": changed}).status_code == 200
    reply = client.put(PATH, json=dict(DATA, turn_on=False, token="ff" * 32))
    assert reply.json()["device"]["kinds"] == changed
    listing = client.get("/push/devices")
    assert TOKEN not in listing.text and "ff" * 32 not in listing.text
    assert [c["event"] for c in listing.json()["changes"]] == ["registered", "registered", "token changed"]
    assert client.post("/push/changes/2/seen").status_code == 200
    assert len(client.get("/push/devices").json()["changes"]) == 1
    assert client.patch(PATH, json={"on": False}).json()["device"]["on"] is False


def test_device_limits_and_secrets(enabled, client):
    for invalid in (TOKEN + "/", TOKEN + "0", "00" * 257, "fa", "not hex"):
        result = client.put(PATH, json=dict(DATA, token=invalid))
        assert result.status_code == 422 and invalid not in result.text
    result = client.put(PATH, json=dict(DATA, environment="untrusted"))
    assert result.status_code == 422 and TOKEN not in result.text
    for i in range(10):
        reply = client.put("/push/devices/" + str(uuid.uuid4()),
                           json=dict(DATA, vendor=None, token=f"{i:02x}" * 32))
        assert reply.status_code == (409 if i == 9 else 200)
    assert TOKEN not in client.get("/api/state").text


def test_question_and_notification_one_row(enabled):
    mid = db.record_notification(enabled, "oak", "secret words", asks="Which colour?")
    job, _, badge = push.claim(enabled)
    assert job["message"] == mid and job["kind"] == "question" and job["question"] and badge == 1
    assert push.claim(enabled) is None
    decisions.add(enabled, "ash", "brief", "owner", "Follow up?", "", time.time(), None, None, None)
    job, _, badge = push.claim(enabled)
    assert job["question"] and job["message"] is None and badge == 2


@pytest.mark.parametrize("task", [False, True])
def test_phone_answer(enabled, client, task):
    name = register(client)
    if task:
        tid = client.post("/tasks", json={"title": "garden", "assignee": name}).json()["task"]["id"]
        url, body = f"/tasks/{tid}/comments", {"body": "hello"}
    else:
        url, body = "/owner/send", {"content": "hello", "recipient": name}
    for source in ("unknown", str(uuid.uuid4()), ID.upper()):
        result = client.post(url, json=dict(body, client_id=str(uuid.uuid4())), headers={"X-Buzz-Installation": source})
        assert result.is_success, result.text
        mid = db.record_message(enabled, name, "owner", None, "answer", "delivered")
        db.record_message(enabled, name, "owner", None, "next", "delivered")
        if source == ID.upper():
            assert push.claim(enabled)[0]["message"] == mid
        assert push.claim(enabled) is None


def test_restart_and_expiry(enabled):
    db.record_notification(enabled, "oak", "one")
    db.record_notification(enabled, "ash", "two")
    first = push.claim(enabled)[0]
    other = db.connect(enabled.path)
    try:
        assert other.execute("SELECT result FROM push_queue WHERE id=?", (first["id"],)).fetchone()[0] == "tried"
        with other:
            other.execute("UPDATE push_queue SET created=0 WHERE agent='ash'")
        assert push.claim(other) is None
    finally:
        other.close()


def test_cap(enabled):
    for n in range(34):
        db.record_notification(enabled, f"tree{n}", "hello")
    assert [push.claim(enabled)[0]["kind"] for _ in range(31)] == ["notify"] * 30 + ["more"]
    assert not push.claim(enabled)
    with pytest.raises(push.Conflict):
        push.claim(enabled, ID)


@asynccontextmanager
async def peer(status, reason="", slow=None, close=None):
    requests = []

    async def serve(reader, writer):
        session = h2.connection.H2Connection(config=h2.config.H2Configuration(client_side=False, header_encoding="utf-8"))
        session.initiate_connection()
        writer.write(session.data_to_send())
        try:
            while data := await reader.read(65536):
                for event in session.receive_data(data):
                    if isinstance(event, h2.events.RequestReceived):
                        headers = dict(event.headers)
                    if isinstance(event, h2.events.DataReceived):
                        requests.append((headers, json.loads(event.data)))
                        if slow:
                            await slow.wait()
                        if not status:
                            return
                        session.send_headers(event.stream_id, [(":status", str(status))])
                        session.send_data(event.stream_id, json.dumps(dict(reason=reason)).encode(), end_stream=True)
                        if close:
                            writer.write(session.data_to_send())
                            await writer.drain()
                            await asyncio.sleep(0.05)
                            if close == "goaway":
                                session.close_connection()
                            writer.write(session.data_to_send())
                            await writer.drain()
                            return
                writer.write(session.data_to_send())
        finally:
            writer.close()

    async with await asyncio.start_server(serve, "127.0.0.1", 0) as server:
        yield f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}", requests


@pytest.mark.parametrize("status,reason,result,delay", [
    (200, "", "accepted", None), (410, "Unregistered", "expired", None),
    (400, "BadDeviceToken", "expired", None), (403, "Forbidden", "refused", None),
    (403, TOKEN, "refused", None), (429, "", "busy", 60), (503, "", "unavailable", 900), (None, "", "unknown", None),
])
@pytest.mark.real_network
def test_post(enabled, key, caplog, status, reason, result, delay):
    async def exercise():
        async with peer(status, reason) as (url, requests), peer(200) as (wrong, other):
            sender = apns.Sender(key, servers={"production": url, "sandbox": wrong})
            try:
                mid = db.record_notification(enabled, "oak", "secret text")
                before = time.time()
                assert await sender.deliver(enabled, push.claim(enabled)) == result
                assert len(requests) == 1 and not other
                headers, body = requests[0]
                assert headers[":path"] == "/3/device/" + TOKEN
                assert headers["apns-topic"] == "org.karansag.buzz"
                assert headers["authorization"] == "bearer " + key.token()
                assert body["buzz"]["message"] == mid and body["buzz"]["device"] == ID
                assert "secret text" not in str(body)
                row = enabled.execute("SELECT due FROM push_queue").fetchone()
                if delay:
                    assert before + delay <= row[0] <= time.time() + delay
                else:
                    assert not row or row[0] is None
                assert push.claim(enabled) is None
                assert bool(enabled.execute("SELECT 1 FROM push_devices").fetchone()) == (result != "expired")
            finally:
                await sender.close()

    caplog.set_level(logging.DEBUG)
    asyncio.run(exercise())
    if result == "expired":
        assert enabled.execute("SELECT event FROM push_changes ORDER BY id DESC").fetchone()[0] == (
            "Apple does not know this device"
        )
    if result == "refused":
        assert f"HTTP 403, {'other' if reason == TOKEN else reason}" in caplog.text
    for secret in (TOKEN, key.token(), "secret text", "has news for you", "PRIVATE KEY"):
        assert secret not in caplog.text


@pytest.mark.real_network
def test_slow_sender_leaves_hub_free(enabled, key):
    async def exercise():
        slow = asyncio.Event()
        async with peer(200, slow=slow) as (url, requests):
            sender = apns.Sender(key, servers={"production": url}, timeout=1)
            db.record_notification(enabled, "oak", "secret")
            delivery = asyncio.create_task(sender.deliver(enabled, push.claim(enabled)))
            try:
                async with asyncio.timeout(2):
                    while not requests:
                        await asyncio.sleep(0.01)
                await asyncio.to_thread(db.record_notification, enabled, "elm", "another")
                assert not delivery.done()
                assert await delivery == "unknown"
            finally:
                slow.set()
                await sender.close()

    asyncio.run(exercise())


def test_registration_renewed_during_delivery(enabled, client):
    db.record_notification(enabled, "elm", "pending")
    job, target, _ = push.claim(enabled)
    new = "c2" * 32
    assert client.put(PATH, json=dict(DATA, turn_on=False, token=new)).is_success
    push.finish(enabled, job, target, "expired")
    assert push.device(enabled, ID)["token"] == new
    assert push.claim(enabled) is None


def test_duplicate_reply_preferences_and_attention(enabled, client):
    owner = db.record_message(enabled, "owner", "elm", None, "question", "delivered", owner_seen=0)
    db.record_message(enabled, "elm", "owner", None, "web reply", "delivered")
    db.record_message(enabled, "elm", "owner", "attention", "internal", "delivered")
    assert not push.claim(enabled)
    settings = dict(KINDS, questions=False, answers="all", attention=True)
    assert client.patch(PATH, json={"kinds": settings}).is_success
    db.record_message(enabled, "elm", "owner", None, "direct", "delivered", reply_to=owner)
    db.record_message(enabled, "elm", "owner", "attention", "internal", "delivered")
    db.record_notification(enabled, "oak", "one", asks="Is it time?")
    assert [push.claim(enabled)[0]["kind"] for _ in range(3)] == ["answer", "attention", "notify"]
    assert not push.claim(enabled)


@pytest.mark.real_network
def test_worker_cancelled_while_sending(enabled, key):
    async def exercise():
        slow = asyncio.Event()
        async with peer(200, slow=slow) as (url, requests):
            sender = apns.Sender(key, servers={"production": url})
            db.record_notification(enabled, "elm", "another")
            worker = asyncio.create_task(sender.run(enabled))
            try:
                async with asyncio.timeout(3):
                    while not requests:
                        await asyncio.sleep(0.01)
            finally:
                worker.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await worker
                slow.set()
                await sender.close()
            assert len(requests) == 1
            assert not push.claim(enabled)

    asyncio.run(exercise())


@pytest.mark.real_network
def test_sandbox_test_alert(enabled, key, client):

    async def exercise():
        async with peer(200) as (url, sandbox), peer(200) as (wrong, production):
            sender = apns.Sender(key, servers={"production": wrong, "sandbox": url})
            client.app.state.hub.push = sender
            transport = httpx.ASGITransport(app=client.app, client=("127.0.0.1", 40000))
            try:
                async with httpx.AsyncClient(transport=transport, base_url="http://localhost", headers=LOGIN) as app:
                    path = "/push/devices/" + str(uuid.uuid4())
                    result = await app.put(path, json=dict(DATA, app="full", environment="sandbox"))
                    assert result.is_success
                    assert (await app.post(path + "/test")).json() == {"result": "accepted"}
                    assert len(sandbox) == 1 and not production
                    headers, body = sandbox[0]
                    assert headers["apns-topic"] == "org.karansag.buzz.full"
                    assert body["buzz"]["kind"] == "test"
                    devices = (await app.get("/push/devices")).json()["devices"]
                    assert devices[-1]["last_alert"]["result"] == "accepted"
            finally:
                await sender.close()

    asyncio.run(exercise())


def test_empty_owner_list_blocks_enrolment_but_allows_removal(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_OWNER_LOGINS", " , ")
    app = server.create_app(tmp_path / "empty.sqlite", monitor=False)
    push.register(app.state.hub.conn, ID, **DATA)
    with TestClient(app, client=("127.0.0.1", 40000)) as local:
        for method, path in (("PUT", PATH), ("PATCH", PATH), ("POST", PATH + "/test")):
            result = local.request(method, path, headers=LOGIN, json={"kinds": KINDS} if method == "PATCH" else DATA)
            assert result.status_code == 403
            assert "AGENT_SWARM_OWNER_LOGINS" in result.json()["detail"]["error"]
        assert local.get("/push/devices").json()["devices"][0]["id"] == ID
        assert local.patch(PATH, json={"on": False}).json()["device"]["on"] is False
        assert local.delete(PATH).is_success
        assert not local.get("/push/devices").json()["devices"]


def test_broken_alert_preferences_preserve_message_and_question(enabled, caplog):
    other = str(uuid.uuid4())
    push.register(enabled, other, **dict(DATA, token="de" * 32, vendor=None))
    with enabled:
        enabled.execute("UPDATE push_devices SET kinds='broken' WHERE id=?", (other,))
    mid = db.record_notification(enabled, "elm", "private text", asks="private question?")
    assert enabled.execute("SELECT content FROM messages WHERE id=?", (mid,)).fetchone()[0] == "private text"
    assert enabled.execute("SELECT COUNT(*) FROM waiting_entries WHERE state='open'").fetchone()[0] == 1
    assert push.claim(enabled) is None
    assert "Could not queue phone alerts" in caplog.text
    assert "private" not in caplog.text and "broken" not in caplog.text


@pytest.mark.real_network
@pytest.mark.parametrize("close", ["close", "goaway"])
def test_fresh_connection_after_pause(enabled, key, close):
    async def exercise():
        async with peer(200, close=close) as (url, requests):
            sender = apns.Sender(key, servers={"production": url})
            try:
                db.record_notification(enabled, "elm", "first")
                assert await sender.deliver(enabled, push.claim(enabled)) == "accepted"
                await asyncio.sleep(1)
                db.record_notification(enabled, "oak", "second")
                assert await sender.deliver(enabled, push.claim(enabled)) == "accepted"
                assert len(requests) == 2
            finally:
                await sender.close()

    asyncio.run(exercise())


@pytest.mark.real_network
def test_connect_failure_retries_within_lifetime(enabled, key, monkeypatch):
    async def exercise():
        with socket.socket() as unavailable:
            unavailable.bind(("127.0.0.1", 0))
            url = f"http://127.0.0.1:{unavailable.getsockname()[1]}"
            sender = apns.Sender(key, servers={"production": url})
            try:
                now = time.time()
                monkeypatch.setattr(time, "time", lambda: now)
                mid = db.record_notification(enabled, "elm", "offline")
                assert await sender.deliver(enabled, push.claim(enabled)) == "offline"
                now += 59
                assert push.claim(enabled) is None
                now += 1
                retry = push.claim(enabled)
                assert retry[0]["message"] == mid
                now = retry[0]["created"] + push.LIFETIME - 30
                assert await sender.deliver(enabled, retry) == "offline"
                assert enabled.execute("SELECT due FROM push_queue").fetchone()[0] is None
            finally:
                await sender.close()

    asyncio.run(exercise())
