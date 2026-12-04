"""Read paths: same answers as the plain queries, and no write lock."""

import threading

from agent_swarm import db


def _plain_fetch(conn, user, limit):
    """What fetch_messages(user) returns: the plain OR over both columns, by id."""
    return [dict(r)["id"] for r in conn.execute(
        "SELECT id FROM messages WHERE recipient=? OR sender=? ORDER BY id DESC LIMIT ?",
        (user, user, limit),
    )]


def test_fetch_messages_for_a_user_matches_the_plain_query(tmp_path):
    conn = db.connect(tmp_path / "t.sqlite")
    for i in range(30):
        db.record_message(conn, "alice", "bob", None, f"to bob {i}", "delivered")
        db.record_message(conn, "bob", "owner", None, f"from bob {i}", "delivered")
        db.record_message(conn, "carol", "owner", None, f"other {i}", "delivered")
    db.record_message(conn, "bob", "bob", None, "note to self", "delivered")
    for user, limit in (("bob", 10), ("bob", 100), ("owner", 7), ("alice", 50), ("nobody", 5)):
        got = [m["id"] for m in db.fetch_messages(conn, user, limit)]
        assert got == _plain_fetch(conn, user, limit), (user, limit)
    # A message to oneself appears once.
    ids = [m["id"] for m in db.fetch_messages(conn, "bob", 100)]
    assert len(ids) == len(set(ids)) == 61


def test_last_sent_to_a_recipient_is_the_newest_message_to_it(tmp_path):
    conn = db.connect(tmp_path / "t.sqlite")
    db.record_message(conn, "alice", "queen", None, "early", "delivered")
    db.record_message(conn, "alice", "owner", None, "later, elsewhere", "delivered")
    db.record_message(conn, "bob", "owner", None, "never to the queen", "delivered")
    to_queen = conn.execute("SELECT ts FROM messages WHERE content='early'").fetchone()[0]
    newest = conn.execute("SELECT ts FROM messages WHERE content='later, elsewhere'").fetchone()[0]
    assert db.last_sent(conn, ["alice", "bob", "carol"], "queen") == {"alice": to_queen}
    assert db.last_sent(conn, ["alice", "bob", "carol"])["alice"] == newest
    assert set(db.last_sent(conn, ["alice", "bob", "carol"])) == {"alice", "bob"}


def test_reads_do_not_wait_for_the_write_lock(tmp_path):
    conn = db.connect(tmp_path / "t.sqlite")
    db.register(conn, "alice", "%1", node="linux", tmux_server="srv", agent_id="sess-1")
    held, release = threading.Event(), threading.Event()

    def writer():
        with db._write_lock:
            held.set()
            release.wait(10)

    t = threading.Thread(target=writer)
    t.start()
    held.wait(5)
    done = []

    def reads():
        done.append(db.get_recipient(conn, "alice")["tmux_pane"])
        done.append([r["user_id"] for r in db.list_recipients(conn)])
        done.append(db.lookup_user_by_pane(conn, "linux", "%1", "srv"))
        done.append(db.lookup_user_by_agent_id(conn, "sess-1"))
        done.append(db.name_taken_by_other(conn, "alice", "sess-2", "linux", "%1", "srv"))
        done.append(sorted(db.hub_state(conn)["handles"]))

    try:
        r = threading.Thread(target=reads)
        r.start()
        r.join(5)
        assert not r.is_alive(), "a read waited for the write lock"
    finally:
        release.set()
        t.join()
    assert done[:5] == ["%1", ["alice"], "alice", "alice", True]
    assert "alice" in done[5]
    # hub_state leaves no transaction open on the thread.
    assert not conn.in_transaction


def test_reads_see_only_committed_writes_from_other_threads(tmp_path):
    """A writer mid-transaction on another thread: hub_state and plain reads
    neither see its row nor disturb it, and its commit keeps the row."""
    conn = db.connect(tmp_path / "t.sqlite")
    db.register(conn, "alice", "%1")
    inserted, release = threading.Event(), threading.Event()

    @db._writes
    def slow_write(conn):
        conn.execute(
            "INSERT INTO recipients(user_id, tmux_pane, node, registered_at) VALUES('pending', '%9', 'n', 0)"
        )
        inserted.set()
        release.wait(10)

    writer = threading.Thread(target=slow_write, args=(conn,))
    writer.start()
    assert inserted.wait(5)
    seen = {}

    def reads():
        seen["handles"] = db.hub_state(conn)["handles"]
        seen["recipients"] = [r["user_id"] for r in db.list_recipients(conn)]
        seen["pending"] = db.get_recipient(conn, "pending")

    try:
        reader = threading.Thread(target=reads)
        reader.start()
        reader.join(5)
        assert not reader.is_alive()
    finally:
        release.set()
        writer.join()
    assert "pending" not in seen["handles"] and "alice" in seen["handles"]
    assert seen["recipients"] == ["alice"] and seen["pending"] is None
    # The writer's transaction committed whole after the reads.
    assert db.get_recipient(conn, "pending")["tmux_pane"] == "%9"


def test_hub_state_inside_an_open_transaction_reads_within_it(tmp_path):
    conn = db.connect(tmp_path / "t.sqlite")

    @db._writes
    def write_then_plan(conn):
        db.register(conn, "bob", "%2")
        conn.execute("UPDATE recipients SET model='m' WHERE user_id='bob'")
        return db.hub_state(conn)

    assert "bob" in write_then_plan(conn)["handles"]
    assert db.get_recipient(conn, "bob")["model"] == "m"
