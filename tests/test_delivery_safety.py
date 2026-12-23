"""The hold queue: a message that cannot be typed safely now waits.

Every send is stored as held first. The hub types the agent's oldest held
message only when its pane is ready: not restarting or switching, no
pending launch, its node connected and observed, no prompt on screen. A
held message is never lost and never typed twice; a cancelled one is never
typed at all.
"""

from __future__ import annotations

import json
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest

from agent_swarm import config, db, handoff, nodes, occupant, tmux, transitions, undelivered
from agent_swarm.hub import Hub
from agent_swarm.input_guard import Uncertain
from agent_swarm.routes import agents as agents_routes
from helpers import register

NEW_CLAUDE_TRUST = (
    " Trust this folder?\n\n /home/user\n\n"
    " This is your home folder, so Yes lasts for this session only.\n"
    " ❯ No, exit\n   Yes, I trust this folder\n"
)
OLD_CLAUDE_TRUST = "Accessing workspace:\n/home/user\n❯ No, exit\n  Yes, I trust this folder\n"


def hub_of(client) -> Hub:
    return client.app.state.hub


def send(client, user, content="hello", **extra):
    return client.post("/owner/send", json={"recipient": user, "content": content, **extra}).json()


def bodies(client, n: int) -> list[str]:
    """Which of the test's words each of the last n pastes carries."""
    words = ("first", "second", "third")
    return [next(w for w in words if w in text) for _, text, *_ in client._calls[-n:]]


@pytest.mark.parametrize("case", ["old_trust", "new_trust", "capture_failed", "restarting", "bare_shell"])
def test_a_message_waits_until_the_pane_is_ready_then_goes_in_once(client, monkeypatch, case):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    screen = {"text": "❯ "}
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (screen["text"], None)
                        if screen["text"] is not None else (None, "tmux timed out"))
    table = tmux.pane_table()
    if case == "old_trust":
        screen["text"] = OLD_CLAUDE_TRUST
    elif case == "new_trust":
        screen["text"] = NEW_CLAUDE_TRUST
    elif case == "capture_failed":
        screen["text"] = None
    elif case == "restarting":
        hub.restarting.add(user)
    elif case == "bare_shell":
        monkeypatch.setattr(tmux, "pane_table", lambda: {**table, "0:1.0": {**table["0:1.0"], "command": "bash"}})
    before = len(client._calls)
    body = send(client, user, client_id="c1")
    assert body["status"] == "held", body
    assert body["delivery_error"].startswith("held: ")
    assert len(client._calls) == before
    # A retry while it waits is the same message, still waiting.
    assert send(client, user, client_id="c1")["message_id"] == body["message_id"]
    assert len(client._calls) == before

    screen["text"] = "❯ "
    hub.restarting.discard(user)
    monkeypatch.setattr(tmux, "pane_table", lambda: table)
    hub.drain(user)
    assert db.get_message(hub.conn, body["message_id"])["status"] == "delivered"
    assert len(client._calls) == before + 1
    hub.drain(user)
    assert len(client._calls) == before + 1


def test_held_messages_go_in_oldest_first_and_a_new_one_waits_its_turn(client):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    hub.restarting.add(user)
    first, second = send(client, user, "first"), send(client, user, "second")
    hub.restarting.discard(user)
    third = send(client, user, "third")
    assert [first["status"], second["status"]] == ["held", "held"]
    # The newest is typed only after the two before it.
    assert third["status"] == "delivered"
    assert bodies(client, 3) == ["first", "second", "third"]


def test_a_message_the_node_did_not_type_keeps_its_place(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    real = tmux.deliver
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "its input box already holds text"))
    first = send(client, user, "first")
    assert first["status"] == "held" and "already holds text" in first["delivery_error"]
    second = send(client, user, "second")
    assert second["status"] == "held"
    monkeypatch.setattr(tmux, "deliver", real)
    hub.drain(user)
    assert [db.get_message(hub.conn, m["message_id"])["status"] for m in (first, second)] == ["delivered"] * 2
    assert bodies(client, 2) == ["first", "second"]


def test_an_unknown_outcome_is_never_retyped_and_does_not_block_the_next(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    real = tmux.deliver

    def uncertain(*a, **k):
        raise Uncertain("pasted, then the screen kept changing")

    monkeypatch.setattr(tmux, "deliver", uncertain)
    first = send(client, user, "first")
    assert first["status"] == "unknown"
    monkeypatch.setattr(tmux, "deliver", real)
    assert send(client, user, "second")["status"] == "delivered"
    hub_of(client).drain(user)
    assert db.get_message(hub_of(client).conn, first["message_id"])["status"] == "unknown"


def test_a_cancelled_message_is_never_typed_even_when_retried(client):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    hub.restarting.add(user)
    held = send(client, user, client_id="c1")
    r = client.post(f"/api/messages/{held['message_id']}/cancel")
    assert r.status_code == 200 and r.json()["message"]["status"] == "cancelled"
    hub.restarting.discard(user)
    before = len(client._calls)
    again = send(client, user, client_id="c1")
    assert again["status"] == "cancelled" and again["message_id"] == held["message_id"]
    hub.drain(user)
    assert len(client._calls) == before
    # Cancelling it again (the first answer was lost) says the same.
    assert client.post(f"/api/messages/{held['message_id']}/cancel").status_code == 200
    done = send(client, user, "typed")
    r = client.post(f"/api/messages/{done['message_id']}/cancel")
    assert r.status_code == 409 and r.json()["detail"]["error"] == "the agent already has it"
    assert db.get_message(hub.conn, done["message_id"])["status"] == "delivered"


@pytest.mark.parametrize("by", ["id", "client_id"])
@pytest.mark.parametrize("typed, status", [((False, "the agent is busy"), "cancelled"), ((True, None), "delivered"),
                                           (Uncertain("pasted, then lost"), "unknown")])
def test_a_cancel_while_the_hub_tries_a_message_waits_for_how_that_ends(client, monkeypatch, by, typed, status):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "the agent is busy"))
    mid = send(client, user, client_id="c1")["message_id"]
    trying, go, tries = threading.Event(), threading.Event(), []

    def deliver(*a, **k):
        tries.append(a)
        trying.set()
        assert go.wait(10)
        if isinstance(typed, Exception):
            raise typed
        return typed

    monkeypatch.setattr(tmux, "deliver", deliver)
    with ThreadPoolExecutor(2) as pool:
        drain = pool.submit(hub.drain, user)
        assert trying.wait(10)
        assert db.get_message(hub.conn, mid)["status"] == "pending"
        asked = pool.submit(client.post, *((f"/api/messages/{mid}/cancel",) if by == "id" else ("/owner/cancel",)),
                            json=None if by == "id" else {"client_id": "c1"})
        until = time.monotonic() + 10
        while not db.get_message(hub.conn, mid)["cancel_wanted"]:
            assert time.monotonic() < until
            time.sleep(0.01)
        assert not asked.done()  # nothing is known yet, so nothing is said
        go.set()
        answer = asked.result(10)
        drain.result(10)
    assert db.get_message(hub.conn, mid)["status"] == status
    if by == "id":
        assert answer.status_code == (200 if status == "cancelled" else 409)
    else:
        assert answer.json() == {"ok": status == "cancelled", "status": status, "message_id": mid}
    hub.drain(user)
    send(client, user, client_id="c1")
    assert len(tries) == 1


def test_a_message_cancelled_after_its_claim_is_not_typed_and_the_next_one_goes(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    hub.restarting.add(user)
    first = send(client, user, "first", client_id="c1")["message_id"]
    second = send(client, user, "second")["message_id"]
    hub.restarting.discard(user)
    note = db.held.note_typed

    def cancel_first(conn, message_id, *a):
        if message_id == first:
            assert db.held.cancel(conn, first) == "pending"
        return note(conn, message_id, *a)

    monkeypatch.setattr(db.held, "note_typed", cancel_first)
    before = len(client._calls)
    hub.drain(user)
    assert [db.get_message(hub.conn, m)["status"] for m in (first, second)] == ["cancelled", "delivered"]
    assert len(client._calls) == before + 1 and bodies(client, 1) == ["second"]


def test_a_message_discarded_before_it_arrives_is_refused_when_it_does(client):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    for _ in range(2):
        assert client.post("/owner/cancel", json={"client_id": "late"}).json() == {
            "ok": True, "status": "cancelled", "message_id": None}
    before = len(client._calls)
    late = send(client, user, client_id="late")
    assert late["status"] == "cancelled" and late["message_id"] is None
    assert len(client._calls) == before
    assert db.message_by_client_id(hub_of(client).conn, "owner", "late") is None
    # Also when its agent is not there.
    assert send(client, "nobody", client_id="late")["status"] == "cancelled"
    assert send(client, user, client_id="other")["status"] == "delivered"


def test_a_failed_message_the_owner_discards_is_not_queued_again(client):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    db.record_message(hub.conn, "owner", user, None, "hello", status="failed", delivery_error="gone", client_id="c1")
    assert client.post("/owner/cancel", json={"client_id": "c1"}).json()["status"] == "cancelled"
    before = len(client._calls)
    assert send(client, user, client_id="c1")["status"] == "cancelled"
    hub.drain(user)
    assert len(client._calls) == before


def test_a_cancel_does_not_wait_forever_and_claims_nothing(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    monkeypatch.setattr("agent_swarm.hub.CANCEL_WAIT_SECONDS", 0.1)
    mid = db.record_message(hub_of(client).conn, "owner", user, None, "typing", status="pending", client_id="c1")
    assert client.post("/owner/cancel", json={"client_id": "c1"}).json()["status"] == "pending"
    r = client.post(f"/api/messages/{mid}/cancel")
    assert r.status_code == 409 and "typing it now" in r.json()["detail"]["error"]


def test_held_messages_survive_a_hub_restart_and_pending_ones_become_unknown(tmp_path):
    path = tmp_path / "db.sqlite"
    conn = db.connect(path)
    held = db.record_message(conn, "owner", "otter", None, "wait", status="held", delivery_error="held: x")
    pending = db.record_message(conn, "owner", "otter", None, "typing", status="pending")
    conn.close()
    hub = Hub(path, monitor=False)
    assert db.get_message(hub.conn, held)["status"] == "held"
    assert db.get_message(hub.conn, pending)["status"] == "unknown"


def test_age_cleanup_keeps_held_and_pending_messages(tmp_path):
    conn = db.connect(tmp_path / "db.sqlite")
    ids = {status: db.record_message(conn, "owner", "otter", None, status, status=status)
           for status in ("held", "pending", "delivered")}
    db.delete_messages_before(conn, time.time() + 60)
    assert {s for s, mid in ids.items() if db.get_message(conn, mid)} == {"held", "pending"}


def _launch(client, user, kind="restart", flavor="claude", session="sess-1", **more) -> db.held.Launch:
    """A launch as the restart route records it, before the respawn."""
    hub = hub_of(client)
    row = db.get_recipient(hub.conn, user)
    return db.held.begin_launch(hub.conn, user, kind, node=row["node"], tmux_pane=row["tmux_pane"],
                                tmux_server=row["tmux_server"], flavor=flavor, expected_session=session, **more)


def test_after_a_restart_only_the_launched_session_registering_releases_messages(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    started = _launch(client, user)
    before = len(client._calls)
    body = send(client, user)
    assert body["status"] == "held" and "register" in body["delivery_error"]
    # A live pane is not enough, nor is time: only the registration counts.
    hub.drain(user)
    assert len(client._calls) == before
    # The old harness registering again proves nothing, before the respawn or after.
    register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1")
    db.held.mark_respawned(hub.conn, started.token)
    register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1")
    register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1", launch="not-the-token")
    assert db.held.launch(hub.conn, user)["state"] == "launching"
    register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1", launch=started.token)
    assert db.held.launch(hub.conn, user)["state"] == "registered"
    hub.drain(user)
    assert db.get_message(hub.conn, body["message_id"])["status"] == "delivered"


def test_the_old_process_registering_during_the_respawn_does_not_complete_it(client, monkeypatch):
    """serval: the old sess-1 re-registers inside the respawn, then the pane
    gets its new process, which never registers."""
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    _with_cwd(monkeypatch, "0:1.0")
    monkeypatch.setattr(handoff, "find_source", lambda flavor, session: None)
    monkeypatch.setattr("agent_swarm.routes.agents.RESTART_WAIT", 1.0)

    def respawn(*a, **k):
        register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1")
        return True, None

    monkeypatch.setattr(tmux, "respawn_pane", respawn)
    r = client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False}).json()
    assert r["status"] != "restarted", r
    assert db.held.launch(hub.conn, user)["state"] == "launching"
    assert send(client, user)["status"] == "held"


def test_a_held_message_is_never_typed_into_another_agent_under_its_handle(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-A")
    hub = hub_of(client)
    hub.restarting.add(user)  # anything that holds it
    body = send(client, user, client_id="c1")
    assert body["status"] == "held"
    hub.restarting.discard(user)
    # Session A's pane exits; session B registers the handle from another pane.
    table = tmux.pane_table()
    monkeypatch.setattr(tmux, "pane_table", lambda: {**table, "0:1.0": {**table["0:1.0"], "command": "bash"}})
    register(client, "0:0.0", name=user, flavor="claude", agent_id="sess-B")
    before = len(client._calls)
    hub.drain(user)
    m = db.get_message(hub.conn, body["message_id"])
    assert m["status"] == "failed" and "is now another agent" in m["delivery_error"], m
    assert len(client._calls) == before
    # The outbox retrying it does not hand it to B either.
    r = client.post("/owner/send", json={"recipient": user, "content": "hello", "client_id": "c1"})
    assert r.status_code == 422 and len(client._calls) == before
    # A message sent to B goes to B.
    assert send(client, user, "for B")["status"] == "delivered"


def test_a_rename_during_a_launch_keeps_the_messages_waiting(client):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    _launch(client, user)
    body = send(client, user)
    assert body["status"] == "held"
    db.rename_recipient(hub.conn, user, "newname")
    before = len(client._calls)
    hub.drain("newname")
    assert db.get_message(hub.conn, body["message_id"])["status"] == "held"
    assert len(client._calls) == before
    assert db.held.launch(hub.conn, "newname")["state"] == "launching"


def test_a_registration_from_another_session_does_not_complete_the_launch(client):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    row = db.get_recipient(hub.conn, user)
    started = db.held.begin_launch(hub.conn, user, "switch", node=row["node"], tmux_pane=row["tmux_pane"],
                                   tmux_server=row["tmux_server"], flavor="codex", expected_session="new-sess")
    db.held.mark_respawned(hub.conn, started.token)
    same = dict(token=started.token, node=row["node"], tmux_server=row["tmux_server"])
    assert not db.held.launch_registered(hub.conn, user, **same, tmux_pane=row["tmux_pane"], flavor="claude",
                                         agent_id="sess-1")
    assert not db.held.launch_registered(hub.conn, user, **same, tmux_pane="%99", flavor="codex",
                                         agent_id="new-sess")
    # Leaving the session out proves nothing about it.
    assert not db.held.launch_registered(hub.conn, user, **same, tmux_pane=row["tmux_pane"], flavor="codex",
                                         agent_id=None)
    assert db.held.launch(hub.conn, user)["state"] == "launching"


def _agy_restart(client, respawned=True):
    user = register(client, "0:1.0", flavor="agy", agent_id="agy-1")
    hub = hub_of(client)
    started = _launch(client, user, flavor="agy", session="agy-1", expected_argv=["--resume", "agy-1"])
    if respawned:
        db.held.mark_respawned(hub.conn, started.token)
    return user, hub


def test_no_agy_message_goes_before_its_pane_was_respawned(client):
    user, hub = _agy_restart(client, respawned=False)
    assert send(client, user)["status"] == "held"
    assert db.held.launch(hub.conn, user)["resume_used"] == 0


def test_an_agy_resume_gets_one_message_for_its_session_before_it_registers(client, monkeypatch):
    user, hub = _agy_restart(client)
    seen = []
    real = tmux.deliver

    def deliver(*a, expect_argv=None, **k):
        seen.append(expect_argv)
        return real(*a, expect_argv=expect_argv, **k)

    monkeypatch.setattr(tmux, "deliver", deliver)
    first, second = send(client, user, "first"), send(client, user, "second")
    assert first["status"] == "delivered" and seen == [["--resume", "agy-1"]]
    assert second["status"] == "held"
    # The exception is spent for good: a new hub does not grant it again.
    assert db.held.launch(Hub(hub.db_path, monitor=False).conn, user)["resume_used"] == 1


def test_the_one_agy_message_is_given_back_when_the_node_typed_nothing(client, monkeypatch):
    user, hub = _agy_restart(client)
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (False, "claude is in front, not the agent's agy"))
    assert send(client, user)["status"] == "held"
    assert db.held.launch(hub.conn, user)["resume_used"] == 0


def test_a_message_cancelled_before_its_claim_leaves_the_agy_turn_for_the_next(client, monkeypatch):
    user, hub = _agy_restart(client)
    hub.restarting.add(user)  # both wait
    first, second = send(client, user, "first"), send(client, user, "second")
    hub.restarting.discard(user)
    real = db.held.claim_head
    cancelled = []

    def claim_head(conn, recipient, message_id, *a, **k):
        if not cancelled:  # the owner cancels the head right before its claim
            r = client.post(f"/api/messages/{message_id}/cancel")
            assert r.status_code == 200, r.text
            cancelled.append(message_id)
        return real(conn, recipient, message_id, *a, **k)

    monkeypatch.setattr(db.held, "claim_head", claim_head)
    hub.drain(user)
    assert cancelled == [first["message_id"]]
    assert db.get_message(hub.conn, first["message_id"])["status"] == "cancelled"
    assert db.get_message(hub.conn, second["message_id"])["status"] == "delivered"
    assert db.held.launch(hub.conn, user)["resume_used"] == 1


def test_a_spent_agy_turn_leaves_the_claimed_message_held(client):
    user, hub = _agy_restart(client)
    hub.restarting.add(user)
    body = send(client, user)
    hub.restarting.discard(user)
    launch = db.held.launch(hub.conn, user)
    assert db.held.use_resume_exception(hub.conn, launch["token"])  # spent elsewhere
    row = db.get_recipient(hub.conn, user)
    assert db.held.claim_head(hub.conn, user, body["message_id"], row, launch,
                              resume_token=launch["token"]) is None
    assert db.get_message(hub.conn, body["message_id"])["status"] == "held"


def typed(client, body):
    """What was typed for a sent message (the owner's reply reminder included)."""
    return hub_of(client).conn.execute(
        "SELECT typed_text FROM messages WHERE id=?", (body["message_id"],)).fetchone()[0]


def turn(text, ts=None):
    return handoff.Turn("user", text, ts=ts if ts is not None else time.time() + 1)


def gap_with(monkeypatch, hub, row, turns):
    """The check, with these turns in the agent's transcript on the hub's machine."""
    monkeypatch.setattr(handoff, "find_source", lambda flavor, session: "transcript")
    monkeypatch.setattr(handoff, "received_turns", lambda flavor, path, session: turns)
    return transitions.history_gap(hub.conn, row, hub.fleet.local)


def test_a_transition_waits_until_each_typed_message_has_its_own_turn(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    register(client, "0:0.0", name="otter", flavor="claude", agent_id="sess-otter")

    def from_otter(text):
        r = client.post("/send", json={"recipient": user, "content": text, "tmux_pane": "0:0.0"})
        assert r.status_code == 200, r.text
        return r.json()

    first, second = from_otter("same words"), from_otter("same words")
    assert typed(client, first) == typed(client, second)
    row = db.get_recipient(hub.conn, user)
    one = [turn(typed(client, first))]
    gap = gap_with(monkeypatch, hub, row, one)
    assert gap and f"message {second['message_id']}" in gap
    # The one that matched is remembered with its turn: checking again with
    # the same transcript does not let the other one use that turn.
    assert db.get_message(hub.conn, first["message_id"])["in_history"] == 1
    gap = gap_with(monkeypatch, hub, row, one)
    assert gap and f"message {second['message_id']}" in gap
    assert db.get_message(hub.conn, second["message_id"])["history_wait"] == 1
    # The owner can settle it.
    assert client.post(f"/api/messages/{second['message_id']}/seen").status_code == 200
    assert gap_with(monkeypatch, hub, row, one) is None


@pytest.mark.parametrize("case, text", [
    ("an earlier turn that ends the same", "[agent-msg from owner] do not stop"),
    ("quoted inside another turn", "he wrote: [agent-msg from owner] stop"),
    ("from another sender", "[agent-msg from otter] stop"),
])
def test_only_a_turn_that_is_exactly_the_message_counts(client, monkeypatch, case, text):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    send(client, user, "stop")
    row = db.get_recipient(hub.conn, user)
    assert gap_with(monkeypatch, hub, row, [turn(text)]), case


def test_a_turn_logged_before_the_message_was_typed_is_not_it(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    send(client, user, "stop")
    row = db.get_recipient(hub.conn, user)
    assert gap_with(monkeypatch, hub, row, [turn("[agent-msg from owner] stop", ts=time.time() - 3600)])


def test_claude_s_paste_wrapper_and_a_clipped_turn_still_match(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    long, short = send(client, user, "a long one " * 20), send(client, user, "wrapped")
    row = db.get_recipient(hub.conn, user)
    long_turn = typed(client, long)[:60] + "…[clipped 165 chars]"
    wrapped = f'<pasted_content id="7">\n{typed(client, short)}\n</pasted_content id="7">'
    assert gap_with(monkeypatch, hub, row, [turn(long_turn), turn(wrapped)]) is None


def test_registering_again_does_not_hide_a_message_missing_from_the_transcript(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    body = send(client, user, "keep me")
    register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1")
    gap = gap_with(monkeypatch, hub, db.get_recipient(hub.conn, user), [])
    assert gap and f"message {body['message_id']}" in gap


def test_a_node_without_the_input_check_is_never_sent_input():
    node = nodes.RemoteNode.__new__(nodes.RemoteNode)
    node.name, node.features = "old-mac", frozenset({"key_chords"})
    r = node.deliver("op", "%1", "srv", "hi", purpose="message")
    assert r.status == "failed" and "older Buzz" in r.error
    r = node.send_key("op", "%1", "srv", "Enter", purpose="dialog")
    assert r.status == "failed" and "older Buzz" in r.error


@pytest.mark.parametrize("case", ["restarting", "trust", "launching"])
def test_a_model_switch_types_nothing_while_the_agent_cannot_take_input(client, monkeypatch, case):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    row = db.get_recipient(hub.conn, user)
    if case == "restarting":
        hub.restarting.add(user)
    elif case == "trust":
        monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (NEW_CLAUDE_TRUST, None))
    else:
        db.held.begin_launch(hub.conn, user, "restart", node=row["node"], tmux_pane=row["tmux_pane"],
                             tmux_server=row["tmux_server"], flavor="claude", expected_session="sess-1")
    before = len(client._calls)
    r = client.post(f"/agents/{user}/switch-model", json={"model": "sonnet"})
    assert r.status_code == 409, r.text
    assert len(client._calls) == before


def test_automatic_input_waits_for_a_launched_agent_to_register(client):
    from fastapi import HTTPException

    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    row = db.get_recipient(hub.conn, user)
    _launch(client, user)
    node = hub.node_of(row)
    sent = []
    with pytest.raises(HTTPException) as refused:
        hub.type_into(row, node, lambda: sent.append("/compact") or nodes.Result("ok"))
    assert "has not registered since its restart" in refused.value.detail["error"] and sent == []
    # The owner's own typing may answer whatever is on screen.
    assert hub.type_into(row, node, lambda: nodes.Result("ok"), by_owner=True).ok


def test_a_message_whose_turn_was_taken_back_did_reach_the_agent(client, monkeypatch, tmp_path):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub, body = hub_of(client), send(client, user, "try X")
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path))
    (tmp_path / "projects" / "p").mkdir(parents=True)
    path = tmp_path / "projects" / "p" / "sess-1.jsonl"
    path.write_text("".join(json.dumps(
        {"type": "user", "uuid": uid, "parentUuid": parent, "timestamp": time.time() + 1, "message": {"content": text}}) + "\n"
        for uid, parent, text in [("a", None, "base"), ("b", "a", typed(client, body)), ("c", "a", "try Y")]))
    assert [t.text for t in handoff.read_turns("claude", path)] == ["base", "try Y"]
    assert transitions.history_gap(hub.conn, db.get_recipient(hub.conn, user), hub.fleet.local) is None


@pytest.mark.parametrize("transcript, why", [
    (None, "its transcript was not found"), ("x" * 50, "its transcript has a line over 20 characters")])
def test_a_restart_waits_for_a_typed_message_it_cannot_find_in_the_transcript(
        client, monkeypatch, tmp_path, transcript, why):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    assert send(client, user)["status"] == "delivered"
    respawned = []
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: respawned.append(a) or (True, None))
    source = tmp_path / "transcript.jsonl"
    source.write_text(transcript or "")
    monkeypatch.setattr(handoff, "find_source", lambda flavor, session: source if transcript else None)
    monkeypatch.setattr(handoff, "MAX_LINE_CHARS", 20)
    table = tmux.pane_table()
    monkeypatch.setattr(tmux, "pane_table", lambda: {**table, "0:1.0": {**table["0:1.0"], "cwd": "/work"}})
    r = client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False}).json()
    assert r["status"] == "skipped" and f"cannot be checked: {why}" in r["reason"], r
    assert respawned == [] and db.held.launch(hub_of(client).conn, user) is None
    assert user not in hub_of(client).restarting


def test_a_registration_between_the_check_and_the_claim_gets_nothing_typed(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    real = hub.release
    swapped = []

    def release(current):
        ready = real(current)
        if not swapped:  # sess-2's registration lands right after the check
            db.register(hub.conn, user, "0:1.0", "sess-2", flavor="claude", tmux_server=current["tmux_server"],
                        node=current["node"], lineage="sess-2-lineage")
            swapped.append(user)
        return ready

    monkeypatch.setattr(hub, "release", release)
    before = len(client._calls)
    body = send(client, user)
    assert swapped == [user]
    m = db.get_message(hub.conn, body["message_id"])
    assert m["status"] == "failed" and "is now another agent" in m["delivery_error"], m
    assert len(client._calls) == before


def test_a_registration_through_the_api_waits_for_input_to_its_pane(client, monkeypatch):
    import threading

    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    real = hub.release
    done = []

    def release(current):
        ready = real(current)
        if not done:
            t = threading.Thread(target=lambda: done.append(
                register(client, "0:1.0", flavor="claude", agent_id="sess-2")))
            t.start()
            t.join(0.5)
            assert done == []  # it waits while the message is typed
        return ready

    monkeypatch.setattr(hub, "release", release)
    body = send(client, user)
    assert db.get_message(hub.conn, body["message_id"])["status"] == "delivered"
    for _ in range(50):
        if done:
            break
        time.sleep(0.05)
    assert done == [user] and db.get_recipient(hub.conn, user)["agent_id"] == "sess-2"


def _with_cwd(monkeypatch, pane, cwd="/work"):
    real = tmux.pane_table
    monkeypatch.setattr(tmux, "pane_table", lambda: {p: ({**row, "cwd": cwd} if p == pane else row)
                                                     for p, row in real().items()})


def test_a_registration_that_comes_while_the_respawn_runs_completes_the_restart(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    _with_cwd(monkeypatch, "0:1.0")
    monkeypatch.setattr(handoff, "find_source", lambda flavor, session: None)
    monkeypatch.setattr("agent_swarm.routes.agents.RESTART_WAIT", 2.0)

    def respawn(pane, cwd=None, *, launch=None):
        # The new harness registers before the respawn reports back, with
        # the token its launch command exported.
        token = re.search(rf"export {config.LAUNCH_ENV}=(\w+) && ", launch).group(1)
        register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1", launch=token)
        return True, None

    monkeypatch.setattr(tmux, "respawn_pane", respawn)
    r = client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False}).json()
    assert r["status"] == "restarted", r
    assert send(client, user)["status"] == "delivered"


def test_a_resumed_agy_gets_its_first_message_once_its_session_is_in_front(client, monkeypatch, tmp_path):
    user = register(client, "0:2.0", flavor="agy", agent_id="agy-9")
    hub = hub_of(client)
    db.set_cwd(hub.conn, user, str(tmp_path))
    r = client.post(f"/agents/{user}/resume")
    assert r.status_code == 200, r.text
    pane = r.json()["tmux_pane"]
    real = tmux.pane_table
    monkeypatch.setattr(tmux, "pane_table", lambda: {
        **real(), pane: {"label": pane, "command": "agy", "title": ""}})
    launch = db.held.launch(hub.conn, user)
    assert launch["kind"] == "resume" and launch["expected_argv"] == ["--conversation", "agy-9"]
    seen = []
    real_deliver = tmux.deliver

    def deliver(*a, expect_argv=None, **k):
        seen.append(expect_argv)
        return real_deliver(*a, expect_argv=expect_argv, **k)

    monkeypatch.setattr(tmux, "deliver", deliver)
    first, second = send(client, user, "first"), send(client, user, "second")
    assert first["status"] == "delivered" and seen == [["--conversation", "agy-9"]]
    assert second["status"] == "held"


@pytest.mark.parametrize("bad", ["é", "x" * 32, "", 5])
def test_a_malformed_launch_token_is_a_mismatch(client, bad):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    _launch(client, user)
    r = client.post("/register", json={"tmux_pane": "0:1.0", "requested_user": user, "flavor": "claude",
                                       "agent_id": "sess-1", "launch": bad})
    assert r.status_code in (200, 422), r.text
    assert db.held.launch(hub.conn, user)["state"] == "launching"


def test_a_registration_without_the_token_says_buzz_there_is_too_old(client):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    _launch(client, user)
    register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1")  # an older `buzz register`
    body = send(client, user)
    assert body["status"] == "held"
    assert "sent no launch token: update Buzz on" in body["delivery_error"]
    assert "from inside the launched harness" in body["delivery_error"]


def test_the_launch_token_stays_with_the_launched_command(tmp_path):
    """A failed cd stops the launch, and the shell left after it exits has no token."""
    import subprocess

    started = db.held.Launch(1, "0" * 32)
    script = (f"cd {tmp_path / 'missing'} 2>/dev/null && {db.held.launch_command('echo ran:$AGENT_SWARM_LAUNCH', started)}\n"
              f"cd {tmp_path} && {db.held.launch_command('echo ran:$AGENT_SWARM_LAUNCH', started)}\n"
              "echo after:${AGENT_SWARM_LAUNCH:-none}")
    out = subprocess.run(["sh", "-c", script], capture_output=True, text=True, env={"PATH": "/usr/bin:/bin"},
                         timeout=10).stdout
    assert out.split() == [f"ran:{'0' * 32}", "after:none"]


def test_a_failed_restart_retry_keeps_the_earlier_launch_holding(client, monkeypatch):
    """serval: the first restart never proved itself; a retry that the node
    refused must not drop the hold."""
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    _with_cwd(monkeypatch, "0:1.0")
    monkeypatch.setattr(handoff, "find_source", lambda flavor, session: None)
    monkeypatch.setattr("agent_swarm.routes.agents.RESTART_WAIT", 0.5)
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: (True, None))
    first = client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False}).json()
    assert first["status"] == "unknown", first
    register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1")  # no token
    body = send(client, user)
    assert body["status"] == "held" and "sent no launch token" in body["delivery_error"]
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: (False, "no such pane"))
    retry = client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False}).json()
    assert retry["ok"] is False, retry
    before = len(client._calls)
    hub.drain(user)
    assert db.get_message(hub.conn, body["message_id"])["status"] == "held"
    assert len(client._calls) == before
    launch = db.held.launch(hub.conn, user)
    assert launch["state"] == "launching" and launch["untokened"] == 1
    assert "sent no launch token" in db.get_message(hub.conn, body["message_id"])["delivery_error"]


def test_a_failed_resume_after_an_unproved_restart_keeps_the_hold(client, monkeypatch, tmp_path):
    user = register(client, "0:2.0", flavor="claude", agent_id="sess-9")
    hub = hub_of(client)
    db.set_cwd(hub.conn, user, str(tmp_path))
    earlier = _launch(client, user, session="sess-9")
    db.held.mark_respawned(hub.conn, earlier.token)
    monkeypatch.setattr(occupant, "launch_ended", lambda pane, token: token == earlier.token)
    monkeypatch.setattr(tmux, "spawn_window", lambda **k: (None, "no room for a window"))
    r = client.post(f"/agents/{user}/resume")
    assert r.status_code == 500 and "no room" in r.text
    launch = db.held.launch(hub.conn, user)
    assert launch["state"] == "launching" and launch["token"] == earlier.token
    assert launch["generation"] > earlier.generation


@pytest.mark.parametrize("kind", ["restart", "switch", "resume"])
def test_dropping_a_launch_brings_back_the_unproved_one_it_replaced(client, kind):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    earlier = _launch(client, user)
    db.held.mark_respawned(hub.conn, earlier.token)
    retry = _launch(client, user, kind=kind)
    db.held.drop_launch(hub.conn, retry.token)
    launch = db.held.launch(hub.conn, user)
    assert (launch["state"], launch["kind"], launch["token"], launch["respawned"]) == (
        "launching", "restart", earlier.token, 1)
    # A registered launch is not brought back: a dropped retry then leaves none.
    db.held.launch_registered(hub.conn, user, token=earlier.token, node=launch["node"],
                              tmux_pane=launch["tmux_pane"], tmux_server=launch["tmux_server"],
                              flavor="claude", agent_id="sess-1")
    retry = _launch(client, user, kind=kind)
    db.held.drop_launch(hub.conn, retry.token)
    assert db.held.launch(hub.conn, user) is None


def test_restarts_that_never_register_keep_the_launch_row_small(client, monkeypatch):
    """serval: each prior carried its own prior, doubling the row per restart."""
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    _with_cwd(monkeypatch, "0:1.0")
    monkeypatch.setattr(handoff, "find_source", lambda flavor, session: None)
    monkeypatch.setattr("agent_swarm.routes.agents.RESTART_WAIT", 0.0)
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: (True, None))
    for _ in range(16):
        assert client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False}).status_code == 200
        # A respawned launch is the one the pane runs now: nothing before it is kept.
        assert db.held.launch(hub.conn, user)["prior"] is None
    # A retry that fails keeps exactly one earlier launch, without its own.
    retry = _launch(client, user)
    row = db.held.launch(hub.conn, user)
    assert len(row["prior"]) < 1000 and json.loads(row["prior"])["prior"] is None
    db.held.drop_launch(hub.conn, retry.token)
    assert db.held.launch(hub.conn, user)["prior"] is None


def test_the_earlier_launch_registering_during_a_failed_retry_is_kept(client, monkeypatch):
    """serval: token A arrives while retry B's respawn runs; B fails without
    touching the pane, so A comes back proved and its message goes in."""
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    _with_cwd(monkeypatch, "0:1.0")
    monkeypatch.setattr(handoff, "find_source", lambda flavor, session: None)
    monkeypatch.setattr("agent_swarm.routes.agents.RESTART_WAIT", 0.0)
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: (True, None))
    client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False})
    token_a = db.held.launch(hub.conn, user)["token"]
    body = send(client, user)
    assert body["status"] == "held"

    def respawn(*a, **k):
        register(client, "0:1.0", name=user, flavor="claude", agent_id="sess-1", launch=token_a)
        # B still holds: A's proof does not release it.
        assert db.held.launch(hub.conn, user)["state"] == "launching"
        return False, "no such pane"

    monkeypatch.setattr(tmux, "respawn_pane", respawn)
    retry = client.post(f"/agents/{user}/restart", json={"force": True, "dry_run": False}).json()
    assert retry["ok"] is False, retry
    assert db.held.launch(hub.conn, user)["state"] == "registered"
    hub.drain(user)
    assert db.get_message(hub.conn, body["message_id"])["status"] == "delivered"


def test_the_earlier_launch_registering_does_not_release_a_retry_that_respawned(client):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    a = _launch(client, user)
    db.held.mark_respawned(hub.conn, a.token)
    b = _launch(client, user)
    db.held.mark_respawned(hub.conn, b.token)  # B replaced A's process
    row = db.get_recipient(hub.conn, user)
    assert not db.held.launch_registered(hub.conn, user, token=a.token, node=row["node"],
                                         tmux_pane=row["tmux_pane"], tmux_server=row["tmux_server"],
                                         flavor="claude", agent_id="sess-1")
    assert db.held.launch(hub.conn, user)["state"] == "launching"


# ---------- another harness registers from the pane of a pending launch ----------


@pytest.fixture
def launched(client, monkeypatch, tmp_path):
    """launched(kind, front) restarts or resumes an agent and returns it. Its pane shows `front`."""
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 0.0)
    base, panes = tmux.pane_table(), {}
    monkeypatch.setattr(tmux, "pane_table", lambda: {**base, **{
        p: {"label": p, "title": "", "cwd": str(tmp_path), "command": c} for p, c in panes.items()}})
    answer = [(True, None)]

    def respawn(*args, **kwargs):
        if isinstance(answer[0], Exception):
            raise answer[0]
        return answer[0]

    def spawn(**kwargs):
        panes["agents:1.0"] = "bash"
        return tmux.Created("agents:1.0", "agents:1.0", "srv-1"), None

    monkeypatch.setattr(tmux, "respawn_pane", respawn)
    monkeypatch.setattr(tmux, "spawn_window", spawn)

    def launch(kind, front="claude"):
        pane = "0:1.0" if kind == "restart" else "0:2.0"
        panes[pane] = "claude" if kind == "restart" else "bash"
        user = register(client, pane, flavor="claude", agent_id="sess-1")
        db.set_cwd(hub_of(client).conn, user, str(tmp_path))
        r = client.post(f"/agents/{user}/{kind}", json={"force": True, "dry_run": False} if kind == "restart" else None)
        assert r.status_code == 200 and r.json().get("status") != "skipped", r.text
        record = db.held.launch(hub_of(client).conn, user)
        assert record["state"] == "launching"
        panes[record["tmux_pane"]] = front
        return user, record

    launch.panes, launch.answer, launch.patch = panes, answer, monkeypatch
    return launch


def claim(client, record, **said):
    return client.post("/register", json={"tmux_pane": record["tmux_pane"], "flavor": "claude", **said})


OTHERS = pytest.mark.parametrize("other", [
    {"agent_id": "sess-2"}, {"flavor": "pi", "agent_id": "pi-1"}, {"flavor": "pi"}])


@OTHERS
@pytest.mark.parametrize("kind", ["restart", "resume"])
@pytest.mark.parametrize("front", ["bash", "claude"])
def test_another_harness_in_the_launched_pane_does_not_take_the_agent(client, launched, kind, other, front):
    """It took the handle, and the messages held for the launched agent failed."""
    hub = hub_of(client)
    user, record = launched(kind, front)
    before = send(client, user, "first")
    r = claim(client, record, **other)
    assert r.status_code == 409 and "may still run in pane" in r.json()["detail"]["error"]
    after = send(client, user, "second")
    assert (before["status"], after["status"]) == ("held", "held") and not client._calls
    launched.panes[record["tmux_pane"]] = "claude"
    r = claim(client, record, agent_id="sess-1", launch=record["token"])
    assert r.status_code == 200 and r.json()["user_id"] == user
    hub.drain(user)
    assert bodies(client, 2) == ["first", "second"] and len(client._calls) == 2
    assert {call[0] for call in client._calls} == {record["tmux_pane"]}


@pytest.mark.parametrize("kind", ["restart", "resume"])
@pytest.mark.parametrize("asks", [True, False])
@pytest.mark.parametrize("front", ["bash", "claude", None])
def test_another_pane_does_not_take_a_pending_agent_until_its_pane_is_gone(client, launched, kind, asks, front):
    """With a shell in front the agent looked offline. After the claim even new messages stayed held."""
    hub = hub_of(client)
    user, record = launched(kind, front or "bash")
    held = send(client, user, "first")
    if front is None:
        table = tmux.pane_table()
        del table[record["tmux_pane"]]
        launched.patch.setattr(tmux, "pane_table", lambda: table)
    r = client.post("/register", json={"tmux_pane": "0:0.0", "flavor": "claude", **(
        {"requested_user": user, "agent_id": "sess-2"} if asks else {"agent_id": "sess-1"})})
    row = db.get_recipient(hub.conn, user)
    if front is None:
        assert r.status_code == 200 and r.json()["user_id"] == user and row["tmux_pane"] == "0:0.0"
        assert send(client, user, "second")["status"] == "delivered"
        assert db.get_message(hub.conn, held["message_id"])["status"] == "failed"  # it was for the earlier one
        return
    assert (row["tmux_pane"], row["agent_id"]) == (record["tmux_pane"], "sess-1")
    # The same session in a second pane is an agent of its own, as with a live agent.
    assert r.status_code == 409 if asks else r.json()["user_id"] != user
    launched.panes[record["tmux_pane"]] = "claude"
    assert claim(client, record, agent_id="sess-1", launch=record["token"]).json()["user_id"] == user
    hub.drain(user)
    assert bodies(client, 1) == ["first"]


def test_another_agents_registration_does_not_push_a_pending_one_out_of_its_pane(client, launched):
    """It asks for its own handle, but the pane's agent would lose its row."""
    other = register(client, "0:2.0", flavor="claude", agent_id="sess-2")
    user, record = launched("restart")
    assert claim(client, record, agent_id="sess-2").status_code == 409
    rows = {u: db.get_recipient(hub_of(client).conn, u)["tmux_pane"] for u in (user, other)}
    assert rows == {user: "0:1.0", other: "0:2.0"}


def test_a_pending_agent_can_register_without_its_token_and_take_a_name(client, launched):
    user, record = launched("restart")
    held = send(client, user, "first")
    assert claim(client, record).json()["user_id"] == user  # it does not name its session yet
    r = claim(client, record, agent_id="sess-1", requested_user="newname")
    assert r.status_code == 200 and r.json()["renamed_from"] == user
    assert db.get_message(hub_of(client).conn, held["message_id"])["status"] == "held"
    claim(client, record, agent_id="sess-1", launch=record["token"])
    hub_of(client).drain("newname")
    assert bodies(client, 1) == ["first"]


def test_an_unconfirmed_agy_restart_gets_no_early_message(client):
    """serval: the old agy, resumed with the same command, got it before the late respawn killed it."""
    hub = hub_of(client)
    user, *_ = _agy_restart(client, respawned=False)
    record = db.held.launch(hub.conn, user)
    db.held.mark_respawned(hub.conn, record["token"], confirmed=False)
    assert send(client, user, "first")["status"] == "held" and not client._calls
    assert db.held.launch(hub.conn, user)["resume_used"] == 0
    db.held.mark_respawned(hub.conn, record["token"])
    hub.drain(user)
    assert bodies(client, 1) == ["first"]


@pytest.mark.parametrize("sure, respawned", [(True, 1), (False, 2)])
def test_a_resume_records_whether_its_command_was_confirmed(client, launched, monkeypatch, sure, respawned):
    spawn = tmux.spawn_window

    def unsure(**kwargs):
        lost = tmux.Uncertain("timed out")
        lost.created = spawn(**kwargs)[0]
        raise lost

    if not sure:
        monkeypatch.setattr(tmux, "spawn_window", unsure)
    _, record = launched("resume")
    assert (record["tmux_pane"], record["respawned"]) == ("agents:1.0", respawned)


@pytest.mark.parametrize("sure", [True, False])
def test_a_launch_that_is_over_does_not_keep_the_pane(client, launched, monkeypatch, sure):
    """The restarted harness ended, and the owner starts another in its pane.
    A respawn that tmux did not confirm may still come, whatever the pane shows."""
    if not sure:
        launched.answer[0] = tmux.Uncertain("timed out")
    user, record = launched("restart")
    monkeypatch.setattr(occupant, "launch_ended", lambda pane, token: token == record["token"])
    assert record["respawned"] == (1 if sure else 2)
    r = claim(client, record, agent_id="sess-2")
    assert r.status_code == (200 if sure else 409)
    if sure:
        assert r.json()["user_id"] == user and send(client, user, "first")["status"] == "delivered"


def test_the_replaced_harness_does_not_undo_a_switch(client, monkeypatch):
    """The switch's own rule: a late hook of claude, and pi without its session id at first."""
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    row = db.get_recipient(hub.conn, user)
    started = db.held.begin_launch(hub.conn, user, "switch", node=row["node"], tmux_pane="0:1.0",
                                   tmux_server=row["tmux_server"], flavor="pi", expected_session="pi-1")
    held = send(client, user, "first")
    # Pi can be faster than the hub, which still has claude there.
    early = client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "pi"})
    assert early.status_code == 200 and early.json()["user_id"] == user
    assert client.post("/register", json={
        "tmux_pane": "0:1.0", "flavor": "claude", "agent_id": "sess-1"}).status_code == 409
    assert client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "pi", "agent_id": "pi-1",
                                          "launch": started.token}).json()["user_id"] == user
    table = tmux.pane_table()
    monkeypatch.setattr(tmux, "pane_table", lambda: {**table, "0:1.0": {**table["0:1.0"], "command": "pi"}})
    hub.drain(user)
    assert db.get_message(hub.conn, held["message_id"])["status"] == "delivered"


# ---- telling the sender ----

def _agent(client, monkeypatch, pane, name) -> str:
    """An agent in a pane of its own, added to the faked tmux."""
    table = {**tmux.pane_table(), pane: {**tmux.pane_table()["0:1.0"], "label": pane, "command": "claude"}}
    monkeypatch.setattr(tmux, "pane_table", lambda: table)
    return register(client, pane, name=name, flavor="claude", agent_id=f"sess-{name}")


def _held_from(client, sender_pane, recipient, content="hello") -> int:
    body = client.post("/send", json={"tmux_pane": sender_pane, "recipient": recipient, "content": content}).json()
    assert body["status"] == "held", body
    return body["message_id"]


def _notices(hub, user=None) -> list[dict]:
    """The hub's failure notices, oldest first."""
    rows = hub.conn.execute("SELECT id FROM messages WHERE sender='hub' AND context='not delivered' ORDER BY id")
    found = [db.get_message(hub.conn, r[0]) for r in rows.fetchall()]
    return [m for m in found if user in (None, m["recipient"])]


def _replace(client, user, session="sess-new", pane="0:0.0"):
    """Another session takes the handle without a restart by Buzz."""
    row = db.get_recipient(hub_of(client).conn, user)
    db.register(hub_of(client).conn, user, pane, session, None, "claude", tmux_server=row["tmux_server"],
                pane_label=pane, node=row["node"], lineage=session)


@pytest.fixture
def held(client, monkeypatch):
    """tapir, held for the test, and two agents that write to it."""
    tapir = _agent(client, monkeypatch, "0:1.0", "tapir")
    _agent(client, monkeypatch, "0:5.0", "stoat")
    _agent(client, monkeypatch, "0:6.0", "otter")
    hub_of(client).restarting.add(tapir)
    return tapir


def test_each_agent_gets_one_notice_for_all_its_messages_that_failed_together(client, held):
    hub = hub_of(client)
    first, second = _held_from(client, "0:5.0", held), _held_from(client, "0:5.0", held)
    other = _held_from(client, "0:6.0", held)
    from_owner = send(client, held)["message_id"]
    hub.restarting.discard(held)
    _replace(client, held)
    hub.drain(held)
    failed = db.get_message(hub.conn, first)
    assert failed["status"] == "failed"
    assert db.get_message(hub.conn, from_owner)["status"] == "failed"
    [stoat], [otter] = _notices(hub, "stoat"), _notices(hub, "otter")
    # The owner reads it in the chat.
    assert len(_notices(hub)) == 2
    assert f"2 of your messages to tapir were not delivered: {first}, {second}." in stoat["content"]
    assert f"Your message {other} to tapir was not delivered." in otter["content"]
    for notice in (stoat, otter):
        assert "Reason: another agent has that name now; send it again if it still applies." in notice["content"]
        # The new agent's pane and harness are for the owner, not in the hub's words.
        assert "0:0.0" in failed["delivery_error"] and "0:0.0" not in notice["content"]
    # The drainer is asked to look at both, and types each notice once.
    assert {"stoat", "otter"} <= hub.drain_wanted
    before = len(client._calls)
    for _ in range(2):
        for user in ("stoat", "otter", held):
            hub.drain(user)
    assert len(client._calls) == before + 2
    assert client._calls[before][1].startswith("[agent-msg from hub · not delivered]")
    assert len(_notices(hub)) == 2


def test_the_sender_is_told_when_the_agent_is_gone_and_by_the_name_it_wrote_to(client, held):
    hub = hub_of(client)
    mid = _held_from(client, "0:5.0", held)
    hub.restarting.discard(held)
    archive = db.retire_recipient(hub.conn, db.get_recipient(hub.conn, held))["archive_id"]
    hub.drain(archive)
    [notice] = _notices(hub)
    assert notice["recipient"] == "stoat"
    assert f"Your message {mid} to {archive} (sent to tapir) was not delivered." in notice["content"]
    assert "no longer registered" in notice["content"]


def test_a_failed_notice_makes_no_other_notice(client, held):
    hub = hub_of(client)
    _held_from(client, "0:5.0", held)
    hub.restarting.discard(held)
    _replace(client, held)
    hub.drain(held)
    [notice] = _notices(hub)
    # The notice waits for stoat, and stoat's handle passes to another agent too.
    assert notice["status"] == "held"
    _replace(client, "stoat", pane="0:2.0")
    for user in ("stoat", held, "hub"):
        hub.drain(user)
    assert [(m["id"], m["status"]) for m in _notices(hub)] == [(notice["id"], "failed")]


def test_an_agent_replaced_under_its_own_handle_or_gone_gets_no_notice(client, held):
    hub = hub_of(client)
    to_itself = _held_from(client, "0:1.0", held)
    from_gone = _held_from(client, "0:5.0", held)
    hub.restarting.discard(held)
    assert db.delete_recipient(hub.conn, db.get_recipient(hub.conn, "stoat"))
    _replace(client, held)
    hub.drain(held)
    assert {db.get_message(hub.conn, m)["status"] for m in (to_itself, from_gone)} == {"failed"}
    assert _notices(hub) == []


@pytest.mark.parametrize("now, told", [
    ("another agent", False), ("another agent that names no session", False),
    ("another session in its pane", False), ("registered again without its session", True), ("restored in a new pane", True), ("switched by Buzz", True),
    ("renamed", True), ("a row from before this was stored", False), ("an agent without a lineage", True)])
def test_only_the_agent_that_sent_it_is_told(client, held, monkeypatch, now, told):
    hub = hub_of(client)
    _held_from(client, "0:5.0", held)
    before, sender = db.get_recipient(hub.conn, "stoat"), "stoat"
    if now in ("another agent", "another agent that names no session", "restored in a new pane"):  # its pane is gone; the handle registers from another one
        table = {pane: row for pane, row in tmux.pane_table().items() if pane != "0:5.0"}
        monkeypatch.setattr(tmux, "pane_table", lambda: table)
    if now == "another agent":
        register(client, "0:2.0", name="stoat", flavor="claude", agent_id="sess-other")
    elif now == "another agent that names no session":
        register(client, "0:2.0", name="stoat", flavor="claude")
        # The id it left out is not the earlier agent's.
        assert db.get_recipient(hub.conn, "stoat")["agent_id"] is None
    elif now == "registered again without its session":
        register(client, "0:5.0", name="stoat", flavor="claude")
        assert db.get_recipient(hub.conn, "stoat") | {"registered_at": 0} == before | {"registered_at": 0}
    elif now == "another session in its pane":
        assert register(client, "0:5.0", flavor="claude", agent_id="sess-other") == "stoat"
    elif now == "restored in a new pane":
        register(client, "0:2.0", name="stoat", flavor="claude", agent_id="sess-stoat")
        assert db.get_recipient(hub.conn, "stoat")["lineage"] != before["lineage"]
    elif now == "renamed":
        sender = register(client, "0:5.0", name="ermine", flavor="claude", agent_id="sess-stoat")
    elif now == "a row from before this was stored":
        hub.conn.execute("UPDATE messages SET sender_lineage=NULL, sender_session=NULL")
        hub.conn.execute("UPDATE recipients SET lineage=NULL WHERE user_id='stoat'")
        hub.conn.commit()
    elif now == "an agent without a lineage":  # registered before lineages; then a new session by Buzz
        hub.conn.execute("UPDATE messages SET sender_lineage=NULL")
        hub.conn.execute("UPDATE recipients SET lineage=NULL, agent_id='sess-2' WHERE user_id='stoat'")
        hub.conn.commit()
    else:
        db.record_harness_switch(hub.conn, before, "codex", "sess-codex", None, "Enter")
    hub.restarting.discard(held)
    _replace(client, held)
    hub.drain(held)
    assert [m["recipient"] for m in _notices(hub)] == ([sender] if told else [])


@pytest.mark.parametrize("names_session", [False, True])
@pytest.mark.parametrize("route", ["send", "task"])
def test_the_sender_is_the_agent_that_the_request_was_resolved_to(client, held, monkeypatch, route, names_session):
    """serval: another session takes stoat's handle after /send resolved its
    caller and before the message is stored."""
    hub = hub_of(client)
    enqueue = hub.enqueue

    def replaced_first(*args, **kwargs):
        assert register(client, "0:5.0", flavor="claude", agent_id="sess-other") == "stoat"
        return enqueue(*args, **kwargs)

    monkeypatch.setattr(hub, "enqueue", replaced_first)
    who = {"tmux_pane": "0:5.0", **({"agent_id": "sess-stoat"} if names_session else {})}
    if route == "send":
        client.post("/send", json={**who, "recipient": held, "content": "hi"})
    else:
        client.post("/tasks", json={**who, "title": "a task", "assignee": held})
    [row] = hub.conn.execute("SELECT status, sender, sender_session FROM messages").fetchall()
    assert tuple(row) == ("held", "stoat", "sess-stoat")
    hub.restarting.discard(held)
    _replace(client, held)
    hub.drain(held)
    assert _notices(hub) == []


@pytest.mark.parametrize("pane", ["0:5.0", "0:2.0"])
@pytest.mark.parametrize("lookup, who, stored", [
    # Found by its session, then read: the row must still have that session.
    ("lookup_user_by_agent_id", {"tmux_pane": "0:5.0", "agent_id": "sess-stoat"}, None),
    # Found by its pane: one read gives the handle and whose it was.
    ("identity_at_pane", {"tmux_pane": "0:5.0"}, "sess-stoat")])
def test_a_handle_that_changes_while_the_caller_is_resolved_never_names_the_new_agent(
        client, held, monkeypatch, lookup, who, stored, pane):
    hub = hub_of(client)
    find = getattr(db, lookup)

    def then_replaced(*args, **kwargs):
        found = find(*args, **kwargs)
        if found:
            monkeypatch.setattr(db, lookup, find)
            _replace(client, "stoat", "sess-other", pane=pane)
        return found

    monkeypatch.setattr(db, lookup, then_replaced)
    client.post("/send", json={**who, "recipient": held, "content": "hi"})
    [row] = hub.conn.execute("SELECT status, sender, sender_session FROM messages").fetchall()
    assert tuple(row) == ("held", "stoat", stored)
    hub.restarting.discard(held)
    _replace(client, held)
    hub.drain(held)
    assert _notices(hub) == []


def test_a_resumed_agent_that_first_registers_without_its_session_still_completes(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    hub = hub_of(client)
    table = {pane: row for pane, row in tmux.pane_table().items() if pane != "0:1.0"}
    table["0:2.0"] = {**table["0:2.0"], "command": "claude"}
    monkeypatch.setattr(tmux, "pane_table", lambda: table)
    started = _launch(client, user, "resume")
    db.held.mark_respawned(hub.conn, started.token, tmux_pane="0:2.0",
                           tmux_server=db.get_recipient(hub.conn, user)["tmux_server"])
    register(client, "0:2.0", name=user, flavor="claude", launch=started.token)
    assert db.held.launch(hub.conn, user)["state"] == "launching"
    assert register(client, "0:2.0", flavor="claude", agent_id="sess-1", launch=started.token) == user
    assert db.held.launch(hub.conn, user)["state"] == "registered"
    assert db.get_recipient(hub.conn, user)["agent_id"] == "sess-1"
    m = send(client, user)
    assert m["status"] == "delivered", m


def test_the_senders_session_is_not_in_message_listings(client, held):
    mid = _held_from(client, "0:5.0", held)
    row = hub_of(client).conn.execute("SELECT sender_session FROM messages WHERE id=?", (mid,)).fetchone()
    assert row[0] == "sess-stoat"
    assert "sess-stoat" not in client.get("/messages", params={"id": mid}).text


def test_a_send_that_fails_in_its_own_answer_makes_no_notice(client, held, monkeypatch):
    hub = hub_of(client)
    earlier = _held_from(client, "0:6.0", held)
    hub.restarting.discard(held)
    drain = hub.drain

    def replaced_first(user, until=None, wait=None):
        _replace(client, held)
        drain(user, until, wait)

    monkeypatch.setattr(hub, "drain", replaced_first)
    body = client.post("/send", json={"tmux_pane": "0:5.0", "recipient": held, "content": "hi"}).json()
    assert body["status"] == "failed" and "is now another agent" in body["delivery_error"]
    # Only the agent whose send answered "held" before.
    [notice] = _notices(hub)
    assert notice["recipient"] == "otter" and str(earlier) in notice["content"]


def test_a_failure_and_its_notice_are_stored_together(client, held):
    hub = hub_of(client)
    mid = _held_from(client, "0:5.0", held)

    def stops(failed):
        raise RuntimeError("the hub stops here")

    with pytest.raises(RuntimeError):
        db.held.fail_held(hub.conn, held, "gone", stops)
    assert db.get_message(hub.conn, mid)["status"] == "held"


def test_a_notice_for_many_messages_stays_short():
    rows = [{"id": i, "sender": "stoat", "recipient": "tapir", "requested_recipient": "tapir"} for i in range(1, 41)]
    text = undelivered.notices(rows, "gone")["stoat"]
    assert "40 of your messages to tapir were not delivered: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 and 30 more." in text


@pytest.mark.parametrize("lineage, flavor, kept", [
    (None, "claude", True), (None, None, True), ("new", "claude", False), (None, "codex", False), ("new", "codex", False)])
def test_a_session_id_is_kept_only_for_the_same_harness_in_the_same_lineage(client, lineage, flavor, kept):
    user = register(client, "0:1.0", flavor="claude", agent_id="sess-1")
    conn = hub_of(client).conn
    row = db.get_recipient(conn, user)
    db.register(conn, user, "0:1.0", None, None, flavor, tmux_server=row["tmux_server"], node=row["node"],
                lineage=lineage)
    assert db.get_recipient(conn, user)["agent_id"] == ("sess-1" if kept else None)


@pytest.mark.parametrize("end", ["taken over", "unregistered by force", "pruned"])
def test_the_sender_is_told_when_a_launch_that_held_its_message_never_registers(client, launched, monkeypatch, end):
    """A pending launch only holds the message. What ends the agent fails it."""
    hub = hub_of(client)
    user, record = launched("restart")
    launched.panes["0:5.0"] = "claude"
    register(client, "0:5.0", name="stoat", flavor="claude", agent_id="sess-stoat")
    mid = _held_from(client, "0:5.0", user)
    hub.drain(user)
    held = db.get_message(hub.conn, mid)
    assert held["status"] == "held" and "waiting for" in held["held_reason"] and _notices(hub) == []
    if end == "taken over":
        monkeypatch.setattr(occupant, "launch_ended", lambda pane, token: token == record["token"])
        assert claim(client, record, agent_id="sess-2").json()["user_id"] == user
        why = "another agent has that name now"
    else:
        if end == "pruned":
            table = {pane: row for pane, row in tmux.pane_table().items() if pane != record["tmux_pane"]}
            monkeypatch.setattr(tmux, "pane_table", lambda: table)
            assert user in client.post("/recipients/prune", json={}).json()["removed"]
        else:
            assert client.delete(f"/recipients/{user}").status_code == 409
            assert client.delete(f"/recipients/{user}", params={"force": True}).status_code == 200
        why = "the agent is no longer registered"
    assert user in hub.drain_wanted
    hub.drain(user)
    assert db.get_message(hub.conn, mid)["status"] == "failed"
    [notice] = _notices(hub)
    assert notice["recipient"] == "stoat" and f"Your message {mid} to {user} " in notice["content"]
    assert f"Reason: {why}" in notice["content"]
    hub.drain("stoat")
    assert _notices(hub)[0]["status"] == "delivered"


def test_a_sender_that_went_back_after_a_failed_switch_is_told_once_it_registers(client, held):
    hub = hub_of(client)
    before = db.get_recipient(hub.conn, "stoat")
    where = {k: before[k] for k in ("node", "tmux_pane", "tmux_server")}
    switch = db.held.begin_switch(hub.conn, before, flavor="codex", expected_session="sess-codex", **where)
    assert db.held.record_switch(hub.conn, switch.token, before, "codex", "sess-codex", None, "Enter")
    switched = db.get_recipient(hub.conn, "stoat")
    # Sent as the switched agent; then the session from before the switch comes back.
    db.record_message(hub.conn, "stoat", held, None, "hi", status="held",
                      lineage=db.get_recipient(hub.conn, held)["lineage"],
                      sender_lineage=switched["lineage"], sender_session="sess-codex")
    back = db.held.begin_return(hub.conn, switched, db.held.launch(hub.conn, "stoat"), "resume",
                                flavor="claude", expected_session="sess-stoat", **where)
    db.held.mark_respawned(hub.conn, back.token)
    hub.restarting.discard(held)
    _replace(client, held)
    hub.drain(held)
    hub.drain("stoat")
    [notice] = _notices(hub)
    assert (notice["recipient"], notice["status"]) == ("stoat", "held")
    register(client, "0:5.0", name="stoat", flavor="claude", agent_id="sess-stoat", launch=back.token)
    hub.drain("stoat")
    assert _notices(hub)[0]["status"] == "delivered"
