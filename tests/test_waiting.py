"""What the overview shows as waiting: the agents' last words to the owner without an answer."""

import sqlite3
import time

import pytest

from agent_swarm import tmux
from agent_swarm.db.waiting import SNIPPET, asks
from tests.helpers import register


@pytest.fixture
def chat(client, tmp_path, monkeypatch):
    monkeypatch.setattr(tmux, "resolve_pane", lambda pane: (pane, pane))
    monkeypatch.setattr(tmux, "tag_pane", lambda *a: (True, None))
    for i, name in enumerate(("otter", "vole")):
        register(client, f"%{i + 1}", name)

    def say(sender, recipient, content, status="delivered", notify=0):
        say.ts += 1
        with sqlite3.connect(tmp_path / "db.sqlite") as conn:
            return conn.execute("INSERT INTO messages(sender, recipient, content, ts, status, notify) VALUES (?,?,?,?,?,?)",
                                (sender, recipient, content, say.ts, status, notify)).lastrowid
    say.ts = 1000
    say.waiting = lambda: [(w["user_id"], w["why"], w["message"]["id"]) for w in client.get("/api/state").json()["waiting"]]
    return say


@pytest.mark.parametrize("text, asked", [
    ("Shall I send it?", True),
    ("Done.\n\nWhich one, **A or B**? I can wait.", True),
    ("Why did it fail? The clock was wrong.\n\nIt is fixed now.", False),
    ("See https://example.org/?q=1", False),
    ("The pattern is `a?b`.", False),
    ("Fixed.\n\n```\nwhat?\n```", False),
    ("> shall we?\n\nYes, done.", False),
    ("Done.\n> shall we?", False),
    ("", False),
])
def test_a_question_mark_in_the_last_paragraph_asks(text, asked):
    assert asks(text) is asked


def test_only_an_answer_ends_the_wait(chat):
    assert chat.waiting() == []
    asked = chat("otter", "owner", "Shall I send it?")
    chat("vole", "otter", "Which one?")
    assert chat.waiting() == [("otter", "question", asked)]
    chat("owner", "vole", "hello")
    chat("owner", "otter", "yes", status="failed")
    assert chat.waiting() == [("otter", "question", asked)]
    chat("owner", "otter", "yes", status="held")
    assert chat.waiting() == []


def test_newest_first_and_the_last_message_decides(chat):
    chat("otter", "owner", "Shall I send it?")
    said = chat("otter", "owner", "I sent it. " + "x" * 400)
    asked = chat("vole", "owner", "Now?")
    assert chat.waiting() == [("vole", "question", asked), ("otter", "last", said)]


def test_a_notification_that_asks_waits_on_and_another_is_only_news(chat):
    asked = chat("otter", "owner", "May I restart it?", notify=1)
    chat("otter", "owner", "The tests pass.")
    news = chat("vole", "owner", "The job has finished.", notify=1)
    assert chat.waiting() == [("vole", "last", news), ("otter", "question", asked)]


def test_a_question_comes_whole_and_the_rest_as_its_start(chat, client):
    chat("otter", "owner", "y" * 1000 + " now?")
    chat("vole", "owner", "y" * 1000)
    vole, otter = client.get("/api/state").json()["waiting"]
    assert len(otter["message"]["content"]) == 1005 and len(vole["message"]["content"]) == SNIPPET


@pytest.fixture
def listed(client, chat, tmp_path):
    def ask(sender, content, question):
        from agent_swarm import db
        conn = db.connect(tmp_path / "db.sqlite")
        try:
            mid = db.record_message(conn, sender, "owner", None, content, "delivered", asks=question)
            conn.commit()
            return mid
        finally:
            conn.close()
    ask.state = lambda: client.get("/api/state").json()["waiting"]
    return ask


def test_a_question_of_the_list_is_shown_once_with_its_message(listed):
    mid = listed("otter", "Run 6 is done.\n\n**Question: Run 7?**", "Run 7?")
    [entry] = listed.state()
    assert (entry["why"], entry["question"], entry["message"]["id"]) == ("asked", "Run 7?", mid)
    assert entry["message"]["content"].startswith("Run 6 is done.")


def test_an_entry_brings_what_is_behind_its_question(listed, chat, client, tmp_path):
    from agent_swarm import db
    picture = "a" * 64 + ".png"
    listed("otter", "Six designs.\n\n**Question: Which one?**", "Which one?")
    chat("vole", "owner", "Is this the right blue?")
    task = client.post("/tasks", json={"title": "Choose a size"}).json()["task"]["id"]
    with sqlite3.connect(tmp_path / "db.sqlite") as conn:
        conn.execute("UPDATE messages SET attachments=?", (f'["{picture}"]',))
        conn.row_factory = sqlite3.Row
        db.decisions.insert(conn, agent="otter", question="Which size?", origin="queen", actor="vole",
                            created=time.time(), task=task, reason="There are three.")
    asked, by_task, found = sorted(listed.state(), key=lambda e: (e["user_id"], e["id"] if "id" in e else 0))
    assert asked["message"]["attachments"] == found["message"]["attachments"] == [picture]
    assert (asked["tasks"], asked["reason"]) == ([], None)
    assert by_task["message"]["id"] is None
    assert (by_task["tasks"], by_task["reason"]) == ([{"id": task, "title": "Choose a size"}], "There are three.")


def test_what_the_owner_closed_waits_no_more_and_can_be_put_back(listed, client):
    listed("otter", "Run 7?", "Run 7?")
    [entry] = listed.state()
    body = {"version": entry["version"]}
    assert client.post(f"/waiting/{entry['id']}/close", json=body).status_code == 200
    # Its question mark does not bring it back.
    [closed] = listed.state()
    assert closed["closed"] and closed["id"] == entry["id"]
    assert client.post(f"/waiting/{entry['id']}/reopen", json={"version": closed["version"]}).status_code == 200
    [again] = listed.state()
    assert not again.get("closed")


def test_a_found_question_stands_between_the_open_ones_and_those_with_a_likely_answer(listed, chat, client, tmp_path):
    listed("otter", "Run 7?", "Run 7?")
    listed("otter", "Run 8?", "Run 8?")
    found = chat("vole", "owner", "Which one?")
    with sqlite3.connect(tmp_path / "db.sqlite") as conn:
        conn.execute("UPDATE waiting_entries SET maybe_answered=1 WHERE action_needed='Run 7?'")
    items = listed.state()
    assert [(e.get("question"), e["maybe_answered"] if "maybe_answered" in e else None) for e in items] == [
        ("Run 8?", False), (None, None), ("Run 7?", True)]
    assert items[1]["message"]["id"] == found


def test_every_question_comes_not_only_the_first_ten(listed, monkeypatch):
    from agent_swarm.db import decisions
    monkeypatch.setattr(decisions, "MAX_OPEN", 20)
    for i in range(12):
        listed("otter", f"Run {i}?", f"Run {i}?")
    assert len(listed.state()) == 12


def test_what_the_hub_writes_in_the_owners_name_is_no_answer(chat, tmp_path):
    def mark(mid):
        with sqlite3.connect(tmp_path / "db.sqlite") as conn:
            conn.execute("UPDATE messages SET owner_seen=0 WHERE id=?", (mid,))
    chat("vole", "owner", "Old one?")
    chat("owner", "vole", "Yes")  # before the hub marked the owner's own words: it counts
    mark(chat("owner", "vole", "And go on"))
    asked = chat("otter", "owner", "Shall I send it?")
    chat("owner", "otter", "Any news on this task?")
    assert chat.waiting() == [("otter", "question", asked)]
    mark(chat("owner", "otter", "Yes"))
    assert chat.waiting() == []


@pytest.mark.parametrize("first", ["found", "on the list"])
@pytest.mark.parametrize("answers, second_waits", [
    ([{"reply_to": 0, "seen_message_id": 0}], True),
    ([{"seen_message_id": 0}], True),
    ([{"reply_to": 0}], True),
    ([{}], False),  # nothing says what was read: the time decides
    ([{"seen_message_id": 1}], False),
    ([{"reply_to": 1, "seen_message_id": 1}, {"reply_to": 0, "seen_message_id": 0}], False),
])
def test_an_answer_ends_only_what_the_owner_had_read(chat, listed, client, tmp_path, first, answers, second_waits):
    def sql(query, *args):
        with sqlite3.connect(tmp_path / "db.sqlite") as conn:
            conn.execute(query, args)
    now = time.time()
    chat.ts = now - 90
    one = chat("otter", "owner", "Send it?") if first == "found" else listed("otter", "Run 7?", "Run 7?")
    sql("UPDATE messages SET ts=? WHERE id=?", now - 90, one)
    sql("UPDATE waiting_entries SET created_at=?", now - 90)
    chat.ts = now - 50
    two = chat("otter", "owner", "Delete the old backup too?")
    for body in answers:
        body = {key: (one, two)[which] for key, which in body.items()}
        sent = client.post("/owner/send", json={"recipient": "otter", "content": "Yes", **body}).json()["message_id"]
        sql("UPDATE messages SET status='delivered' WHERE id=?", sent)
    assert (("otter", "question", two) in chat.waiting()) is second_waits


def test_an_old_reply_to_an_older_message_still_ends_the_wait(chat, tmp_path):
    old = chat("otter", "owner", "Send it?")
    chat("otter", "owner", "Or shall I wait?")
    reply = chat("owner", "otter", "Wait")
    with sqlite3.connect(tmp_path / "db.sqlite") as conn:
        conn.execute("UPDATE messages SET reply_to=? WHERE id=?", (old, reply))
    assert chat.waiting() == []
