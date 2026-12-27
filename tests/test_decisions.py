"""Owner questions. A real hub database, fake agents and fake panes."""

from concurrent.futures import ThreadPoolExecutor

import pytest

from agent_swarm import client as cli, db
from agent_swarm.db import decisions
from tests.test_supervisor_admin import swarm, acting, HERON, GALAGO, MOLE  # noqa: F401

VOLE = acting("0:1.0")


def ask(c, text="Start run 7?", **kw):
    r = c.post("/send", json={**VOLE, "recipient": "owner", "asks": text, **kw})
    assert r.status_code == 200, r.text
    return r.json()["message_id"]


def items(c, state="open"):
    return c.get("/waiting", params={"state": state}).json()["items"]


def answer(c, **kw):
    r = c.post("/owner/send", json={"recipient": "vole", "content": "OK", **kw})
    assert r.status_code == 200, r.text
    return r.json()["message_id"]


@pytest.mark.parametrize("path", ["/send", "/notify"])
def test_atomic_asks(swarm, path):
    body = {**VOLE, "content": "Findings", "asks": "Start run 7?"}
    if path == "/send":
        body["recipient"] = "owner"
    headers = {"X-Buzz-Client-Id": "same"}
    post = lambda **kw: swarm.post(path, headers=headers, json={**body, **kw})
    first = post()
    assert first.status_code == 200, first.text
    assert post().json()["message_id"] == first.json()["message_id"]
    assert post(asks="Other?").status_code == post(asks=None).status_code == 409
    (row,) = items(swarm)
    assert row["message_id"] == first.json()["message_id"]
    assert row["origin"] == ("agent" if path == "/send" else "notify")
    assert row["action_needed"] == body["asks"]
    assert decisions.overview(swarm.app.state.hub.conn)["items"][0]["message"]["content"] == body["asks"]


def test_manual_only(swarm):
    assert swarm.post("/notify", json={**VOLE, "content": "done"}).is_success
    assert (
        "--asks"
        in swarm.post("/send", json={**VOLE, "recipient": "owner", "content": "Help?"}).json()["hint"]
    )
    for wrong in ("", "two\nlines", "http://example.com", "a" * 321, "**bold**", "a\u202eb"):
        r = swarm.post("/send", json={**VOLE, "recipient": "owner", "asks": wrong, "content": "Important"})
        assert r.json()["ok"] and "not added" in r.json()["hint"]
    assert swarm.post("/send", json={**VOLE, "recipient": "newt", "asks": "OK?"}).status_code == 422
    assert not items(swarm)


def test_only_real_answers(swarm, monkeypatch):
    h = swarm.app.state.hub
    monkeypatch.setattr(h, "drain", lambda *a, **kw: None)
    mid = ask(swarm)
    auto = h.deliver_as("owner", "vole", "role", None, reply_original=db.get_message(h.conn, mid))
    db.set_message_status(h.conn, auto["message_id"], "delivered")
    wrong = answer(swarm, recipient="mole", reply_to=mid)
    db.set_message_status(h.conn, wrong, "delivered")
    owner = answer(swarm, context="walkie", seen_message_id=mid)
    for status in ("held", "failed", "pending", "unknown"):
        db.set_message_status(h.conn, owner, status)
        assert items(swarm)[0]["version"] == 1
    db.set_message_status(h.conn, owner, "delivered")
    assert not items(swarm)
    assert items(swarm, "closed")[0]["reply_message_id"] == owner


def test_crossed_and_multiple(swarm):
    before = ask(swarm, None, content="news")
    first = ask(swarm)
    answer(swarm, seen_message_id=before)
    assert items(swarm)[0]["maybe_answered"]
    second = ask(swarm)
    answer(swarm, seen_message_id=second)
    assert [x["maybe_answered"] for x in items(swarm)] == [True, True]
    answer(swarm, reply_to=first)
    (remaining,) = items(swarm)
    assert remaining["message_id"] == second
    r = swarm.post("/send", json={**VOLE, "recipient": "owner", "content": "Hello"})
    assert "waiting close" in r.json()["hint"]
    assert swarm.post(f"/waiting/{remaining['id']}/withdraw", json={**VOLE, "reason": "settled"}).is_success


def test_delayed_before_second(swarm, monkeypatch):
    h = swarm.app.state.hub
    monkeypatch.setattr(h, "drain", lambda *a, **kw: None)
    first = ask(swarm)
    reply = answer(swarm, reply_to=first)
    second = ask(swarm)
    db.set_message_status(h.conn, reply, "delivered")
    (remaining,) = items(swarm)
    assert remaining["message_id"] == second and not remaining["maybe_answered"]


def test_scopes(swarm):
    mid = ask(swarm, None, content="blocked")
    body = {"question": "Run?", "message_id": mid, "reason": "blocked"}
    for actor in ({}, MOLE, VOLE, {"agent_id": "sess-heron"}):
        assert swarm.post("/waiting/add", json={**body, **actor}).status_code == 403
    row = swarm.post("/waiting/add", json={**body, **GALAGO}).json()
    assert row["origin"] == "queen" and "hint" not in row
    for actor in (VOLE, GALAGO, HERON, MOLE):
        reply = swarm.post("/waiting/list", json=actor)
        assert reply.json()["total"] == int(actor != MOLE)
    path = f"/waiting/{row['id']}/withdraw"
    assert swarm.post(path, json={**MOLE, "reason": "no"}).status_code == 403
    assert swarm.delete("/supervisor").is_success
    assert swarm.post(path, json={**HERON, "reason": "no"}).status_code == 403
    assert swarm.post(path, json={**GALAGO, "reason": "settled"}).is_success


def test_devices_history_and_rename(swarm):
    mid = ask(swarm)
    conn = swarm.app.state.hub.conn
    db.rename_recipient(conn, "vole", "tapir")
    (row,) = items(swarm)
    assert row["source_agent"] == "tapir"
    path = f"/waiting/{row['id']}"
    with ThreadPoolExecutor(2) as pool:
        results = pool.map(lambda _: swarm.post(path + "/close", json={"version": row["version"]}), range(2))
        assert sorted(r.status_code for r in results) == [200, 409]
    assert swarm.post(path + "/reopen", json={"version": row["version"] + 1}).is_success
    conn.execute("DELETE FROM messages WHERE id=?", (mid,))
    conn.commit()
    db.retire_recipient(conn, db.get_recipient(conn, "tapir"))
    (retired,) = items(swarm)
    assert retired["source_agent"] != "tapir" and retired["action_needed"] == row["action_needed"]


def test_task_source(swarm):
    conn = swarm.app.state.hub.conn
    task = db.create_task(conn, "task", assignee="vole")["id"]
    added = swarm.post(
        "/waiting/add", json={**HERON, "task_id": task, "question": "Ship?", "reason": "blocked"}
    )
    assert added.json()["origin"] == "supervisor"
    assert "--message-id" in added.json()["hint"]
    db.add_task_comment(conn, task, "owner", "hello")
    assert items(swarm)[0]["maybe_answered"]
    db.update_task(conn, task, status="done", note="settled")
    assert not items(swarm)


def test_limit_never_loses_send(swarm, monkeypatch):
    monkeypatch.setattr(decisions, "MAX_OPEN", 1)
    ask(swarm)
    r = swarm.post("/send", json={**VOLE, "recipient": "owner", "asks": "Other?"})
    assert r.json()["ok"] and "not added" in r.json()["hint"]
    assert len(items(swarm)) == 1
    assert swarm.app.state.hub.conn.execute("SELECT 1 FROM messages WHERE asks='Other?'").fetchone()


def test_cli(swarm, monkeypatch):
    monkeypatch.setattr(
        cli,
        "caller",
        lambda *a: {"pane": "0:1.0", "agent_id": None, "pane_verified": True, "pane_in_tree": True},
    )
    monkeypatch.setattr(cli, "_identify_or_explain", lambda who: "vole")
    monkeypatch.setattr(
        cli, "hub_request", lambda m, p, **kw: swarm.request(m, p, json=kw["json"]).raise_for_status()
    )
    assert cli.main(["send", "--to", "owner", "--asks", "Run?"]) == 0
    assert cli.main(["waiting"]) == 0
    (row,) = items(swarm)
    assert cli.main(["waiting", "close", str(row["id"]), "--reason", "done"]) == 0
    assert not items(swarm)


def test_linked_leaves_other_question_alone(swarm):
    first = ask(swarm)
    second = ask(swarm)
    answer(swarm, reply_to=first)
    (row,) = items(swarm)
    assert row["message_id"] == second and row["version"] == 1


def test_task_again(swarm):
    conn = swarm.app.state.hub.conn
    task = db.create_task(conn, "task", assignee="vole")
    mid = ask(swarm)
    body = {**GALAGO, "task_id": task["id"], "question": "OK?", "reason": "blocked"}
    add = lambda: swarm.post("/waiting/add", json=body)
    first = add().json()
    assert items(swarm)[0]["message_id"] == mid
    assert add().status_code == 409
    path = f"/waiting/{first['id']}"
    assert swarm.post(path + "/close", json={"version": 1}).is_success
    assert add().json()["id"] != first["id"]
    assert swarm.post(path + "/reopen", json={"version": 2}).status_code == 409


def test_background_caller_can_only_act_as_self(swarm):
    background = {"agent_id": "sess-heron"}
    first = ask(swarm)
    ask(swarm, "Do you want me to delete the old backup?", **HERON)
    (own,) = swarm.post("/waiting/list", json=background).json()["items"]
    assert own["source_agent"] == "heron"
    other = items(swarm)[0]
    assert other["message_id"] == first
    for row, expected in [(other, 403), (own, 200)]:
        r = swarm.post(f"/waiting/{row['id']}/withdraw", json={**background, "reason": "done"})
        assert r.status_code == expected
    db.retire_recipient(swarm.app.state.hub.conn, db.get_recipient(swarm.app.state.hub.conn, "vole"))
    assert swarm.post(f"/waiting/{other['id']}/withdraw", json={**HERON, "reason": "done"}).is_success


def test_overview_limit(swarm):
    for actor in (VOLE, HERON, MOLE):
        for i in range(5):
            ask(swarm, f"Test {i}?", **actor)
    assert swarm.post("/send", json={**VOLE, "recipient": "owner", "asks": "More?"}).json()["ok"]
    data = decisions.overview(swarm.app.state.hub.conn)
    assert len(data["items"]) == 10 and data["total"] == 15


def test_linked_followup_and_reopen_when_full(swarm, monkeypatch):
    monkeypatch.setattr(decisions, "MAX_OPEN", 1)
    first = ask(swarm)
    details = ask(swarm, None, content="details")
    answer(swarm, reply_to=details)
    (row,) = items(swarm)
    assert row["maybe_answered"]
    path = f"/waiting/{row['id']}"
    assert swarm.post(path + "/close", json={"version": row["version"]}).is_success
    ask(swarm, "More?")
    answer(swarm, reply_to=first)
    assert not items(swarm)[0]["maybe_answered"]
    assert swarm.post(path + "/reopen", json={"version": row["version"] + 1}).is_success
    assert len(items(swarm)) == 2
    r = swarm.post("/notify", json={**VOLE, "content": "Important", "asks": "Possible?"})
    assert r.json()["ok"] and "not added" in r.json()["hint"]


@pytest.mark.parametrize("path", ["/send", "/notify"])
@pytest.mark.parametrize("mode", ["normal", "already", "invalid", "full"])
def test_question_visible_in_message_even_without_card(swarm, path, mode, monkeypatch):
    if mode == "full":
        monkeypatch.setattr(decisions, "MAX_OPEN", 0)
    question = "May I start run 7?" if mode != "invalid" else "Open\nhttps://example.org?"
    text = "Run 6 is done."
    if mode == "already":
        text += " **MAY I** start   run 7?"
    body = {**VOLE, "content": text, "asks": question}
    if path == "/send":
        body["recipient"] = "owner"
    headers = {"X-Buzz-Client-Id": "sent-once"}
    response = swarm.post(path, json=body, headers=headers).json()
    assert response["ok"]
    assert swarm.post(path, json=body, headers=headers).json() == response
    row = db.get_message(swarm.app.state.hub.conn, response["message_id"])
    assert row["content"] == (text if mode == "already" else f"{text}\n\n**Question: {question}**")
    assert bool(row["notify"]) == (path == "/notify")
    assert bool(items(swarm)) == (mode in ("normal", "already"))
