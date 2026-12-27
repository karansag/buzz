"""Brief credential, snapshot and atomic imports on a private fake hub."""

import hashlib

import pytest
from fastapi.testclient import TestClient

from agent_swarm import client as cli, db, service_credentials
from agent_swarm.db import scan, services
from tests.test_decisions import ask, answer, items
from tests.test_supervisor_admin import swarm, GALAGO, HERON  # noqa: F401

TOKEN = scan.PREFIX + "q" * 43
BEARER = {"Authorization": "Bearer " + TOKEN}


def high(c):
    return c.app.state.hub.conn.execute("SELECT value FROM counters WHERE name='message_rev'").fetchone()[0]


def read(c):
    return c.get(scan.PATH, headers=BEARER).raise_for_status().json()


def submit(c, **kw):
    data = dict(run_id="one", expected_cursor=0, through=high(c), found=[], answered=[], still_open=[])
    return c.post(scan.PATH, headers=BEARER, json={**data, **kw})


def found(mid, key="login", **kw):
    return {"message_id": mid, "key": key, "action_needed": "Run again?", **kw}


def ref(row, **kw):
    return {"entry_id": row["id"], "version": row["version"], **kw}


@pytest.fixture
def c(swarm):
    r = swarm.post("/waiting/token", json={"token_hash": hashlib.sha256(TOKEN.encode()).hexdigest()})
    assert r.is_success, r.text
    return swarm


def test_scan_only(c):
    conn = c.app.state.hub.conn
    db.set_node_token(conn, "remote", "abc")
    svc = service_credentials.TOKEN_PREFIX + "a" * 43
    services.register(conn, "job", hashlib.sha256(svc.encode()).hexdigest())
    for path in ("/waiting", "/messages", "/api/state", "/health", "/recipients"):
        assert c.get(path, headers=BEARER).status_code == 403
    for path in ("/waiting/token", "/owner/send", "/send", "/waiting/add", service_credentials.DELIVERY_PATH):
        assert c.post(path, headers=BEARER, json={}).status_code == 403
    for auth in ({}, {"Authorization": "Bearer abc"}, {"Authorization": "Bearer " + svc}):
        assert c.get(scan.PATH, headers=auth).status_code == 403
        assert c.post(scan.PATH, headers=auth, json={}).status_code == 403
        if auth:
            assert c.post("/waiting/token", headers=auth, json={"token_hash": "c" * 64}).status_code == 403
    assert TestClient(c.app, client=("192.0.2.1", 1234)).get(scan.PATH, headers=BEARER).status_code == 403
    for h in ("Forwarded", "X-Forwarded-Host", "X-Forwarded-For", "Tailscale-User-Login", "X-Real-IP"):
        assert c.get(scan.PATH, headers={**BEARER, h: "x"}).status_code == 403
    assert read(c)["cursor"] == 0
    assert c.delete("/waiting/token").is_success
    assert c.get(scan.PATH, headers=BEARER).status_code == 403


def test_revoked_while_waiting(c, monkeypatch):
    original = scan.submit

    def late(conn, token, batch):
        scan.credential(conn, None)
        return original(conn, token, batch)

    monkeypatch.setattr(scan, "submit", late)
    assert submit(c).status_code == 403


def test_atomic_and_replay(c):
    mid = ask(c, None, content="news")
    bad = submit(c, found=[found(mid), found(99999), found(99998)])
    assert bad.status_code == 409 and len(bad.json()["detail"]) == 2
    assert read(c) == {"cursor": 0, "items": [], "last_scan_at": None}
    assert submit(c, through=high(c) + 1).status_code == 409
    good = submit(c, found=[found(mid)])
    assert good.is_success, good.text
    assert submit(c, found=[found(mid)]).json() == good.json()
    assert submit(c).status_code == 409
    assert submit(c, run_id="two").status_code == 409
    (entry,) = read(c)["items"]
    assert (
        entry["source_agent"] == "vole"
        and entry["created_at"] == db.get_message(c.app.state.hub.conn, mid)["ts"]
    )
    ask(c, "Something else?")
    assert submit(c, run_id="two", expected_cursor=good.json()["cursor"]).is_success
    assert read(c)["cursor"] == high(c)
    assert read(c)["last_scan_at"] == c.get("/waiting").json()["last_scan_at"]


def test_split_answers(c):
    mid = ask(c, None, content="Login? Backup?")
    assert submit(c, found=[found(mid), found(mid, "backup")]).is_success
    cursor = high(c)
    rid = answer(c, reply_to=mid)
    a, b = items(c)
    assert a["maybe_answered"] and b["maybe_answered"] and a["reply_message_id"] == rid
    r = submit(
        c, run_id="two", expected_cursor=cursor, answered=[ref(b, reply_message_id=rid)], still_open=[ref(a)]
    )
    assert r.is_success, r.text
    (only,) = items(c)
    assert only["id"] == a["id"] and not only["maybe_answered"]
    assert submit(
        c, run_id="three", expected_cursor=high(c), still_open=[ref(items(c, "closed")[0])]
    ).is_success
    assert len(items(c)) == 2


def test_closed_source_and_stale_owner(c):
    mid = ask(c, None, content="Start?")
    assert submit(c, found=[found(mid)]).is_success
    (row,) = items(c)
    path = f"/waiting/{row['id']}"
    assert c.post(path + "/close", json={"version": 1}).is_success

    def attempt(**kw):
        assert submit(c, run_id="two", expected_cursor=high(c), **kw).status_code == 409

    attempt(found=[found(mid, version=1)])
    attempt(found=[found(mid, "renamed")])
    attempt(still_open=[ref(items(c, "closed")[0])])
    assert c.post(path + "/reopen", json={"version": 2}).is_success
    attempt(found=[found(mid, version=3)])


def test_provenance_and_upgrade(c):
    mid = ask(c, None, content="A decision")
    explicit = ask(c)
    assert submit(c, found=[found(explicit)]).status_code == 409
    task = db.create_task(c.app.state.hub.conn, "decision", assignee="vole")["id"]
    assert submit(c, found=[found(mid, task_ids=[task])]).is_success
    before, candidate = items(c)
    assert before["message_id"] == explicit
    db.delete_task(c.app.state.hub.conn, task)
    assert len(items(c)) == 2
    r = c.post("/waiting/add", json={**GALAGO, "message_id": mid, "reason": "blocked", "question": "Run?"})
    assert r.json()["id"] == candidate["id"] and r.json()["origin"] == "queen"
    assert len(items(c)) == 2
    assert submit(c, run_id="two", expected_cursor=high(c), found=[found(mid, "more")]).status_code == 409


def test_late_reply_and_unrelated_activity(c):
    mid = ask(c, None, content="A decision")
    through = high(c)
    other = answer(c, recipient="mole")
    ok = submit(c, through=through, found=[found(mid)])
    assert ok.is_success, ok.text
    next_id = ask(c, None, content="Another decision")
    before = high(c)
    answer(c)
    assert (
        submit(c, run_id="two", through=before, expected_cursor=through, found=[found(next_id)]).status_code
        == 409
    )
    (entry,) = items(c)
    for bad in (other, mid, ask(c, None, content="other", **HERON)):
        r = submit(c, run_id="two", expected_cursor=through, answered=[ref(entry, reply_message_id=bad)])
        assert r.status_code == 409


def test_untruncated(c):
    for actor in ({}, HERON, GALAGO):
        for i in range(4):
            ask(c, f"Do {i}?", **actor)
    assert len(read(c)["items"]) == 12 and len(items(c)) == 10


def test_bad_batch(c):
    for bad in (
        {"run_id": " "},
        {"through": False},
        {"found": [found(1, action_needed="\n")]},
        {"found": [found(1, action_needed="https://example.org")]},
        {"found": [found(1)] * 101},
    ):
        assert submit(c, **bad).status_code == 422
    assert c.post(scan.PATH, headers=BEARER, content=b"x" * 524289).status_code == 413


def test_token_cli(c, monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(cli.config, "config_path", lambda: tmp_path / "node.toml")
    monkeypatch.setattr(cli, "base_url", lambda: "http://localhost:8765")
    monkeypatch.setattr(cli, "hub_request", lambda m, p, **kw: c.request(m, p, **kw).raise_for_status())
    path = tmp_path / "waiting.token"
    for _ in range(2):
        assert cli.main(["waiting-token"]) == 0
        assert path.stat().st_mode & 0o777 == 0o600
        token = path.read_text().strip()
        assert token not in capsys.readouterr().out and scan.authorized(c.app.state.hub.conn, token)
    assert cli.main(["waiting-token", "--revoke"]) == 0
    assert not scan.authorized(c.app.state.hub.conn, token)


def test_brief_cannot_fill_the_place_of_explicit_questions(c):
    mid = ask(c, None, content="several questions")
    assert submit(c, found=[found(mid, str(i)) for i in range(5)]).is_success
    for i in range(5):
        ask(c, f"Need approval {i}?")
    assert len(read(c)["items"]) == 10
    from agent_swarm.db import decisions

    data = decisions.overview(c.app.state.hub.conn)
    assert len(data["items"]) == 5 and data["total"] == 10
    assert all(card["origin"] == "agent" for card in data["items"])


def test_stale_followup_and_version(c):
    mid = ask(c, None, content="question")
    details = ask(c, None, content="details")
    through = high(c)
    answer(c, reply_to=details)
    assert submit(c, through=through, found=[found(mid)]).status_code == 409
    assert submit(c, found=[found(mid)]).is_success
    assert items(c)[0]["maybe_answered"]
    edits = dict(run_id="another", expected_cursor=high(c))
    assert submit(c, **edits, found=[found(mid)]).status_code == 409
    assert submit(c, **edits, found=[found(mid, version=1, action_needed="New wording?")]).is_success
    assert items(c)[0]["action_needed"] == "New wording?"


def test_hub_speaking_as_owner_never_answers(c):
    mid = ask(c, None, content="question")
    assert submit(c, found=[found(mid)]).is_success
    agent = items(c)[0]
    old = high(c)
    ping = db.record_message(c.app.state.hub.conn, "owner", "vole", None, "task ping", status="delivered")
    assert (
        submit(
            c, run_id="other", expected_cursor=old, answered=[ref(agent, reply_message_id=ping)]
        ).status_code
        == 409
    )
    assert items(c) == [agent]
