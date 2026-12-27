"""What waits for the owner's answer, for the overview.

First the list of questions (db.decisions). Then, for messages that are not on
it, only facts: the last word of an agent that has no message from the owner
after it. Whether that is a question is read from the question mark, so the
page calls it that.
"""

from __future__ import annotations

import json
import re
import sqlite3
import time

from . import decisions, scan

SNIPPET = 300
_MARKED: dict[str, float] = {}  # by database file; it never changes
# What can hold a "?" without asking: code, addresses, quoted lines.
_NOT_SPOKEN = re.compile(r"```.*?(?:```|\Z)|`[^`\n]*`|https?://\S+|^\s*>.*$", re.S | re.M)


def asks(text: str) -> bool:
    """Does its last paragraph have a question mark?"""
    paragraphs = [p for p in re.split(r"\n\s*\n", _NOT_SPOKEN.sub(" ", text)) if p.strip()]
    return bool(paragraphs) and "?" in paragraphs[-1]


def waiting(conn: sqlite3.Connection) -> list[dict]:
    """The open questions of the list, then `unanswered`, then the questions
    that may have an answer, then those the owner closed in the last day
    (`closed`), and a week of agent resolutions the brief can undo."""
    listed = decisions.overview(conn, limit=-1)["items"]
    day = time.time() - 86400
    closed = []
    for row in conn.execute(
        "SELECT w.*, m.sender AS evidence_sender FROM waiting_entries w "
        "LEFT JOIN messages m ON m.id=w.reply_message_id "
        "WHERE w.state='not_needed' AND ((w.closed_by='owner' AND w.closed_at>?) "
        "OR (w.closed_by=? AND w.origin='brief' AND w.closed_at>=?)) "
        "ORDER BY w.closed_at DESC,w.id DESC", (day, scan.BRIEF, time.time() - decisions.HISTORY)
    ):
        entry = {"id": row["id"], "version": row["version"], "user_id": row["source_agent"],
                 "why": "asked", "closed": True, "maybe_answered": False,
                 "message": {"id": row["message_id"], "ts": row["created_at"],
                             "content": row["action_needed"], "context": None}}
        if row["closed_by"] == scan.BRIEF:
            entry["resolution"] = {"sender": row["evidence_sender"], "id": row["reply_message_id"],
                                   "ts": row["closed_at"]}
        closed.append(entry)
    # The question alone says little: the card has the message it is from.
    for entry in listed:
        entry["question"] = entry["message"]["content"]
        row = conn.execute("SELECT content, attachments FROM messages WHERE id=?", (entry["message"]["id"],)).fetchone()
        if row:
            entry["message"].update(content=row["content"], attachments=json.loads(row["attachments"] or "[]"))
    return ([e for e in listed if not e["maybe_answered"]] + unanswered(conn)
            + [e for e in listed if e["maybe_answered"]] + closed)


def _marked_since(conn: sqlite3.Connection) -> float:
    """When the hub began to mark what the owner wrote (`owner_seen`). Before
    that, nothing tells the owner's messages from the hub's own in their name."""
    path = conn.execute("PRAGMA database_list").fetchone()["file"]
    if path not in _MARKED:
        row = conn.execute(
            "SELECT ts FROM messages INDEXED BY idx_messages_sender_recipient_ts "
            "WHERE sender='owner' AND owner_seen IS NOT NULL ORDER BY id LIMIT 1").fetchone()
        if not row:
            return float("inf")
        _MARKED[path] = row["ts"]
    return _MARKED[path]


def unanswered(conn: sqlite3.Connection) -> list[dict]:
    """One entry per registered agent whose chat ends with its own message,
    newest first: `why` is "question" (all of it) or "last" (the start of it).

    A notification that asks still waits when the agent wrote on after it.
    Messages on the list of questions, open or settled, are not in it.
    """
    found = []
    marked = _marked_since(conn)
    listed = lambda mid: conn.execute("SELECT 1 FROM waiting_entries WHERE message_id=?", (mid,)).fetchone() is not None
    for (user,) in conn.execute("SELECT user_id FROM recipients WHERE user_id<>'owner'").fetchall():
        # A message that never reached the agent is no answer, and a ping or a
        # role prompt, which the hub sends in the owner's name, is none either.
        # The furthest of all answers: the last one can be for an older question.
        since = (-1, 0)
        for answer in conn.execute(
            "SELECT ts, id, owner_seen, reply_to FROM messages INDEXED BY idx_messages_sender_recipient_ts "
            "WHERE sender='owner' AND recipient=? AND status NOT IN ('failed', 'cancelled') "
            "AND (owner_seen IS NOT NULL OR ts<?) ORDER BY ts DESC, id DESC", (user, marked)):
            if (answer["ts"], answer["id"]) <= since:
                break
            # It answers what the owner had read, not what came meanwhile. With
            # nothing known, and before the hub kept that, its time decides.
            read = answer["owner_seen"] is not None and (answer["owner_seen"] or answer["reply_to"])
            row = read and conn.execute("SELECT ts, id FROM messages WHERE id=? AND sender=?", (read, user)).fetchone()
            since = max(since, ((row or answer)["ts"], (row or answer)["id"]))
            if not row:
                break
        rows = conn.execute(
            "SELECT id, ts, content, context, notify, attachments FROM messages INDEXED BY idx_messages_recipient_sender_ts "
            "WHERE recipient='owner' AND sender=? AND ts>=? AND (ts, id)>(?, ?) ORDER BY ts DESC, id DESC LIMIT 50",
            (user, since[0], *since)).fetchall()
        if not rows or listed(rows[0]["id"]):
            continue
        asked = next((r for i, r in enumerate(rows) if (i == 0 or r["notify"]) and asks(r["content"]) and not listed(r["id"])), None)
        message = dict(asked or rows[0])
        message["attachments"] = json.loads(message["attachments"] or "[]")
        if not asked:
            message["content"] = message["content"][:SNIPPET]
        found.append({"user_id": user, "why": "question" if asked else "last", "message": message})
    return sorted(found, key=lambda w: -w["message"]["ts"])
