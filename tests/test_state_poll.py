"""The dashboard poll: current tasks only, section stamps, 304, and snapshot reuse."""

import os
import re
import sqlite3
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from agent_swarm import db, server, tmux
from agent_swarm.routes import dashboard
from tests.helpers import register


@pytest.fixture()
def looks(monkeypatch):
    """Count reads of the tmux pane table (one per snapshot)."""
    count = {"n": 0}

    def table():
        count["n"] += 1
        return {"%1": {"label": "a:0.0", "command": "claude", "title": ""}}

    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    monkeypatch.setattr(tmux, "resolve_pane", lambda t: (t, t))
    monkeypatch.setattr(tmux, "pane_table", table)
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (True, None))
    monkeypatch.setattr(tmux, "tag_pane", lambda *a: (True, None))
    return count


def _client(tmp_path, monitor=False):
    # Not entered as a context manager, so no monitor loop runs even when the
    # app is built with one.
    return TestClient(server.create_app(tmp_path / "db.sqlite", monitor=monitor), client=("127.0.0.1", 50000))


def _done(c, title):
    tid = c.post("/tasks", json={"title": title}).json()["task"]["id"]
    assert c.patch(f"/tasks/{tid}", json={"status": "done", "note": "finished"}).status_code == 200
    return tid


def test_state_sends_current_tasks_and_counts_every_task(tmp_path, looks, monkeypatch):
    monkeypatch.setattr(dashboard, "STATE_MIN_DONE_TASKS", 2)
    c = _client(tmp_path)
    old = [_done(c, f"old {i}") for i in range(4)]
    blocker = old[0]
    waiting = c.post("/tasks", json={"title": "waits", "depends_on": [blocker]}).json()["task"]["id"]
    recent = _done(c, "recent")
    # Age the old ones past the window, oldest first.
    with sqlite3.connect(tmp_path / "db.sqlite") as db:
        for age, tid in enumerate(old):
            db.execute("UPDATE tasks SET updated_at=? WHERE id=?", (time.time() - 10 * 86400 - (10 - age), tid))

    state = c.get("/api/state").json()
    ids = {t["id"] for t in state["tasks"]}
    # Open, done in the last day, the newest two done, and a done dependency.
    assert ids == {waiting, recent, old[3], blocker}
    assert state["task_counts"] == {"open": 1, "done": 5}
    # GET /tasks still lists every task.
    assert len(c.get("/tasks").json()["tasks"]) == 6


def test_unchanged_state_answers_304_and_keeps_section_stamps(tmp_path, looks):
    c = _client(tmp_path)
    first = c.get("/api/state")
    etag = first.headers["etag"]
    assert c.get("/api/state", headers={"If-None-Match": etag}).status_code == 304

    c.post("/tasks", json={"title": "new"})
    second = c.get("/api/state", headers={"If-None-Match": etag})
    assert second.status_code == 200 and second.headers["etag"] != etag
    before, after = first.json()["stamps"], second.json()["stamps"]
    changed = {k for k in before if before[k] != after[k]}
    assert changed == {"tasks", "task_counts"}


def test_reads_reuse_a_recent_snapshot_and_writes_take_one(tmp_path, looks):
    c = _client(tmp_path, monitor=True)
    assert c.post("/register", json={"tmux_pane": "%1"}).status_code == 200
    # One look for the whole register, however many liveness checks it makes.
    assert looks["n"] == 1
    for path in ("/api/state", "/recipients", "/digest?user_id=owner"):
        assert c.get(path).status_code == 200
    # The reads used the snapshot the register took.
    assert looks["n"] == 1
    # A write looks again rather than trust it.
    assert c.post("/register", json={"tmux_pane": "%1"}).status_code == 200
    assert looks["n"] == 2


def test_reads_look_again_without_the_monitor(tmp_path, looks):
    c = _client(tmp_path)
    register(c, "%1")
    c.get("/recipients")
    c.get("/recipients")
    assert looks["n"] == 3


def _have(state, *, rev=True, skip=()):
    """The X-State-Have header a page holding `state` sends."""
    parts = [f"boot:{state['boot']}"]
    if rev:
        parts.append(f"rev:{max([0, *(m['rev'] for m in state['messages'])])}")
    parts += [f"{k}:{v}" for k, v in state["stamps"].items() if k not in skip]
    return {"X-State-Have": ",".join(parts)}


def _rebuild(held, delta):
    """What the page does with a messages delta (web/src/state-delta.js)."""
    fresh = {m["id"]: m for m in delta["items"]}
    old = {m["id"]: m for m in held}
    out = []
    for mid, rev in delta["window"]:
        m = fresh.get(mid) or old.get(mid)
        assert m is not None and m["rev"] == rev
        out.append(m)
    return out


def test_state_leaves_out_the_sections_the_page_already_has(client):
    register(client, "0:0.0", "jax")
    full = client.get("/api/state").json()
    assert set(full["stamps"]) <= set(full)  # no stamps sent: every section
    same = client.get("/api/state", headers=_have(full)).json()
    assert set(same) == {"now", "boot", "page", "restart_since", "stamps"} and same["stamps"] == full["stamps"]

    # A section the page does not name comes back whole.
    some = client.get("/api/state", headers=_have(full, skip=("tasks",))).json()
    assert set(some) == {"now", "boot", "page", "restart_since", "stamps", "tasks"}

    # Stamps from another boot (a restarted hub) are ignored: a full snapshot.
    other = {**full, "boot": "0000"}
    again = client.get("/api/state", headers=_have(other)).json()
    assert set(full["stamps"]) <= set(again)

    # A change sends that section only.
    client.post("/tasks", json={"title": "new"})
    changed = client.get("/api/state", headers=_have(full)).json()
    assert set(changed) == {"now", "boot", "page", "restart_since", "stamps", "tasks", "task_counts"}


def test_activity_is_its_own_section(client):
    user = register(client, "0:0.0", "jax")
    full = client.get("/api/state").json()
    assert "activity" not in full["recipients"][0]
    assert full["activity"][user]["status"] == "unknown"
    client.app.state.hub.registry[user] = {
        "hash": "abc", "changed_at": 1.0, "status": "working", "detail": None, "error": None,
        "since": 2.0, "notified": False,
    }
    tick = client.get("/api/state", headers=_have(full)).json()
    assert set(tick) == {"now", "boot", "page", "restart_since", "stamps", "activity"}
    assert tick["activity"][user]["status"] == "working"


def test_messages_come_as_a_delta_with_status_changes_and_renames(client):
    hub = client.app.state.hub
    register(client, "0:0.0", "jax")
    first = client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "owner", "content": "hello"}).json()["message_id"]
    sent = client.post("/owner/send", json={"recipient": "jax", "content": "hi back", "reply_to": first,
                                            "client_id": "c1"}).json()["message_id"]
    full = client.get("/api/state").json()
    held = full["messages"]
    assert [m["id"] for m in held] == [first, sent]

    # A status change on a message the page already holds reaches it.
    db.set_message_status(hub.conn, sent, "failed", "pane gone")
    newer = client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "owner", "content": "later"}).json()["message_id"]
    reply = client.get("/api/state", headers=_have(full)).json()
    assert "messages" not in reply
    delta = reply["messages_delta"]
    assert sorted(m["id"] for m in delta["items"]) == [sent, newer]
    rebuilt = _rebuild(held, delta)
    assert [m["id"] for m in rebuilt] == [first, sent, newer]
    assert rebuilt[1]["status"] == "failed" and rebuilt[1]["delivery_error"] == "pane gone"
    assert rebuilt == client.get("/api/state").json()["messages"]

    # A rename rewrites old rows; they, and the reply quoting one, come again.
    state = {**reply, "messages": rebuilt}
    db.rename_recipient(hub.conn, "jax", "jay")
    delta = client.get("/api/state", headers=_have(state)).json()["messages_delta"]
    rebuilt = _rebuild(rebuilt, delta)
    assert rebuilt == client.get("/api/state").json()["messages"]
    assert rebuilt[0]["sender"] == "jay" and rebuilt[1]["reply_preview"]["sender"] == "jay"


def test_message_revs_only_go_up(client):
    hub = client.app.state.hub
    register(client, "0:0.0", "jax")
    ids = [client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "owner", "content": f"m{i}"}).json()["message_id"]
           for i in range(3)]
    revs = dict(hub.conn.execute("SELECT id, rev FROM messages").fetchall())
    assert revs[ids[0]] < revs[ids[1]] < revs[ids[2]]
    # Deleting the newest row must not hand its rev to the next one.
    hub.conn.execute("DELETE FROM messages WHERE id=?", (ids[2],))
    hub.conn.commit()
    nxt = client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "owner", "content": "m3"}).json()["message_id"]
    assert hub.conn.execute("SELECT rev FROM messages WHERE id=?", (nxt,)).fetchone()[0] > revs[ids[2]]


def test_state_keeps_three_status_lines_and_the_current_one(client):
    register(client, "0:0.0", "jax")
    client.post("/status", json={"tmux_pane": "0:0.0", "text": "working on #1"})
    for text in ("note a", "note b", "note c"):
        assert client.put("/agents/jax/owner-note", json={"text": text}).status_code == 200
    agent = client.get("/api/state").json()["recipients"][0]
    assert [s["text"] for s in agent["summaries"]] == ["note c", "note b", "note a", "working on #1"]
    assert agent["summary_total"] == 4
    everything = client.get("/api/summaries").json()["summaries"]
    assert [s["text"] for s in everything["jax"]] == ["note c", "note b", "note a", "working on #1"]


def test_hashed_bundle_urls_are_immutable(client):
    page = client.get("/").text
    for name in dashboard.PORTAL_ASSETS:
        digest = dashboard.asset_digest(name)
        assert f"/static/{name}?v={digest}" in page
        assert client.get(f"/static/{name}?v={digest}").headers["cache-control"] == dashboard.IMMUTABLE
        assert "immutable" not in client.get(f"/static/{name}").headers.get("cache-control", "")
        assert "immutable" not in client.get(f"/static/{name}?v=stale").headers.get("cache-control", "")


def test_a_reply_whose_parent_is_deleted_comes_again_without_its_preview(client):
    hub = client.app.state.hub
    register(client, "0:0.0", "jax")
    parent = client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "owner", "content": "parent"}).json()["message_id"]
    reply = client.post("/owner/send", json={"recipient": "jax", "content": "reply", "reply_to": parent,
                                             "client_id": "c1"}).json()["message_id"]
    full = client.get("/api/state").json()
    assert full["messages"][1]["reply_preview"]["id"] == parent
    # Retention removes the parent; the reply stays.
    hub.conn.execute("DELETE FROM messages WHERE id=?", (parent,))
    hub.conn.commit()
    delta = client.get("/api/state", headers=_have(full)).json()["messages_delta"]
    assert [m["id"] for m in delta["items"]] == [reply]
    rebuilt = _rebuild(full["messages"], delta)
    assert rebuilt == client.get("/api/state").json()["messages"]
    assert rebuilt[0]["reply_preview"] is None


def test_304_needs_the_page_to_hold_everything_it_claims(client):
    register(client, "0:0.0", "jax")
    client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "owner", "content": "hello"})
    full = client.get("/api/state")
    state, etag = full.json(), full.headers["etag"]

    def poll(have, tag=etag):
        return client.get("/api/state", headers={"If-None-Match": tag, **have})

    assert poll(_have(state)).status_code == 304
    assert poll({}).status_code == 304  # an ETag alone, as before
    stale = [
        _have({**state, "boot": "0000beef"}),
        _have(state, skip=("tasks",)),
        _have({**state, "stamps": {**state["stamps"], "messages": "0" * 16}}),
        {"X-State-Have": _have(state)["X-State-Have"].replace(
            f"rev:{state['messages'][-1]['rev']}", "rev:0")},
    ]
    for have in stale:
        assert poll(have).status_code == 200, have
    # Tokens compare whole: a longer tag that contains this one is no match.
    assert poll({}, tag=etag[:-1] + 'x"' + ", " + '"' + etag).status_code == 200
    assert poll({}, tag='"other", ' + etag).status_code == 304


def test_a_malformed_claim_gets_a_full_snapshot(client):
    register(client, "0:0.0", "jax")
    state = client.get("/api/state").json()
    good = _have(state)["X-State-Have"]
    bad = [
        good.replace(f"rev:{max([0, *(m['rev'] for m in state['messages'])])}", "rev:" + "9" * 5000),
        good.replace("rev:", "rev:-"),
        good.replace("rev:", "rev:٣"),  # a non-ASCII digit
        good + f",tasks:{state['stamps']['tasks']}",  # repeated key
        good + ",bogus:0123456789abcdef",
        good.replace(f"tasks:{state['stamps']['tasks']}", "tasks:XYZ"),
        good + "," + "x" * 5000,
        "garbage",
    ]
    for header in bad:
        r = client.get("/api/state", headers={"X-State-Have": header.encode()})
        assert r.status_code == 200, header[:60]
        assert set(state["stamps"]) <= set(r.json()), header[:60]


def test_a_blank_extra_v_is_not_the_hashed_url(client):
    for name in dashboard.PORTAL_ASSETS:
        digest = dashboard.asset_digest(name)
        for query in (f"v=&v={digest}", f"v={digest}&v=", f"v={digest}&v={digest}"):
            assert "immutable" not in client.get(f"/static/{name}?{query}").headers.get("cache-control", ""), query


def test_two_claims_get_a_full_snapshot_not_a_304(client):
    register(client, "0:0.0", "jax")
    full = client.get("/api/state")
    state, etag = full.json(), full.headers["etag"]
    good = _have(state)["X-State-Have"]
    r = client.get("/api/state", headers=[("If-None-Match", etag), ("X-State-Have", good),
                                          ("X-State-Have", "boot:00000000")])
    assert r.status_code == 200
    assert set(state["stamps"]) <= set(r.json())


def test_a_rev_that_contradicts_the_messages_gets_them_whole(client):
    register(client, "0:0.0", "jax")
    for text in ("one", "two"):
        client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "owner", "content": text})
    state = client.get("/api/state").json()
    newest = max(m["rev"] for m in state["messages"])
    good = _have(state)["X-State-Have"]
    # Current stamps, but a rev behind (or ahead of) the copy they describe.
    for rev in (0, newest + 5):
        r = client.get("/api/state", headers={"X-State-Have": good.replace(f"rev:{newest}", f"rev:{rev}")}).json()
        assert r["messages"] == state["messages"] and "messages_delta" not in r, rev
    # A stale copy claiming a rev newer than any row is not trusted for a delta either.
    stale = good.replace(f"messages:{state['stamps']['messages']}", "messages:" + "0" * 16)
    r = client.get("/api/state", headers={"X-State-Have": stale.replace(f"rev:{newest}", f"rev:{newest + 5}")}).json()
    assert r["messages"] == state["messages"] and "messages_delta" not in r
    # The honest claim still gets nothing.
    assert "messages" not in client.get("/api/state", headers={"X-State-Have": good}).json()


def _page_files(tmp_path, monkeypatch):
    """The page's files in a folder of the test's own, so that it can change them."""
    static = tmp_path / "static"
    static.mkdir()
    for name in dashboard.PORTAL_ASSETS:
        (static / name).write_text(f"/* {name} */")
    page = tmp_path / "portal.html"
    page.write_text(dashboard.PORTAL_PATH.read_text())
    monkeypatch.setattr(dashboard, "PORTAL_STATIC_PATH", static)
    monkeypatch.setattr(dashboard, "PORTAL_PATH", page)
    return page, static


def _own_digest(c):
    return re.search(r'<meta name="buzz-page" content="([0-9a-f]{16})">', c.get("/").text).group(1)


def test_the_page_and_the_state_name_the_same_files_also_after_a_restart(tmp_path, monkeypatch, looks):
    _page_files(tmp_path, monkeypatch)
    first, again = _client(tmp_path), _client(tmp_path)
    one, two = first.get("/api/state").json(), again.get("/api/state").json()
    assert one["boot"] != two["boot"]
    assert one["page"] == two["page"] == _own_digest(first) == _own_digest(again)


@pytest.mark.parametrize("name", ["portal.html", *dashboard.PORTAL_ASSETS])
def test_changed_files_are_named_only_by_a_hub_that_started_with_them(tmp_path, monkeypatch, looks, name):
    page, static = _page_files(tmp_path, monkeypatch)
    old = _client(tmp_path)
    before = old.get("/api/state").json()["page"]
    changed = page if name == "portal.html" else static / name
    kept = changed.read_text()
    changed.write_text(kept + "\n<!-- more -->")
    # A landing: new files, and the hub still runs the old code.
    waiting = old.get("/api/state").json()
    assert waiting["page"] is None and waiting["restart_since"] == pytest.approx(waiting["now"])
    new = _client(tmp_path)
    after = new.get("/api/state").json()["page"]
    assert after and after != before
    assert after == _own_digest(new)
    assert new.get("/api/state").json()["restart_since"] is None
    changed.write_text(kept)
    back = old.get("/api/state").json()
    assert back["page"] == before and back["restart_since"] is None


def test_newer_hub_code_waits_for_a_restart_also_when_nothing_else_changed(tmp_path, monkeypatch, looks):
    _page_files(tmp_path, monkeypatch)
    code = tmp_path / "hub.py"
    code.write_text("old")
    monkeypatch.setattr(dashboard, "hub_files", lambda: [code])
    monkeypatch.setattr(dashboard, "CODE_CHECK_S", 0)
    c = _client(tmp_path)
    r = c.get("/api/state")
    etag = {"If-None-Match": r.headers["etag"]}
    assert r.json()["restart_since"] is None
    assert c.get("/api/state", headers=etag).status_code == 304
    code.write_text("old")
    os.utime(code, (1, 1))
    assert c.get("/api/state", headers=etag).status_code == 304, "touched, not changed"
    code.write_text("newer")
    monkeypatch.setattr(dashboard, "CODE_CHECK_S", 30)
    assert c.get("/api/state", headers=etag).status_code == 304, "not looked at on every poll"
    monkeypatch.setattr(dashboard, "CODE_CHECK_S", 0)
    r = c.get("/api/state", headers=etag)
    assert r.status_code == 200, "a quiet hub still says it"
    first = r.json()["restart_since"]
    assert first and r.json()["page"], "the page itself is current"
    # The time stays the first one, so the state is unchanged again.
    assert c.get("/api/state", headers={"If-None-Match": r.headers["etag"]}).status_code == 304
    assert c.get("/api/state").json()["restart_since"] == first
    assert _client(tmp_path).get("/api/state").json()["restart_since"] is None


def test_the_hub_watches_the_code_it_has_loaded():
    names = {p.name for p in dashboard.hub_files()}
    assert {"dashboard.py", "hub.py", "server.py", "tmux.py"} <= names
    root = Path(dashboard.__file__).parents[1]
    assert all(p.is_relative_to(root) for p in dashboard.hub_files())


def test_a_page_file_that_is_missing_for_a_moment_does_not_break_the_poll(tmp_path, monkeypatch, looks):
    _, static = _page_files(tmp_path, monkeypatch)
    c = _client(tmp_path)
    (static / "portal.js").unlink()
    r = c.get("/api/state")
    assert r.status_code == 200 and r.json()["page"] is None
