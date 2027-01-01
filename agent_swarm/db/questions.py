"""Who gets an agent's question for the owner first.

A worker, an agent in a team that another agent leads, asks its queen. The
owner gets it only when the worker answers the owner. What is stored decides
that, not what the worker says.
"""

from __future__ import annotations

import sqlite3

from .. import deaths, stuck
from .supervisor import get_supervisor

# The hub writes these in the agent's own chat, under its name. An agent
# cannot send the owner one.
ALERTS = ("attention", deaths.CONTEXT, stuck.CONTEXT)
_OWN = f"AND (context IS NULL OR context NOT IN ({','.join('?' * len(ALERTS))}))"
_MARKED: dict[str, float] = {}  # by database file; it never changes


def queen_of(conn: sqlite3.Connection, agent: str) -> dict | None:
    """{"queen", "team_id"} if `agent` is a worker. The supervisor is none."""
    if (get_supervisor(conn) or {}).get("user_id") == agent:
        return None
    row = conn.execute(
        "SELECT t.queen, t.id AS team_id FROM recipients r JOIN teams t ON t.id=r.team_id "
        "JOIN recipients q ON q.user_id=t.queen WHERE r.user_id=? AND t.queen<>r.user_id", (agent,)).fetchone()
    return dict(row) if row else None


def marked_since(conn: sqlite3.Connection) -> float:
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


def owners_last(conn: sqlite3.Connection, agent: str, before: tuple = (float("inf"), 0)) -> dict | None:
    """The newest message (id, ts) in which the owner wrote to this agent, in
    the chat or on a task. A ping, a role prompt and a task that is given to
    it are not the owner's words."""
    row = conn.execute(
        "SELECT id, ts FROM messages INDEXED BY idx_messages_sender_recipient_ts "
        "WHERE sender='owner' AND recipient=? AND ts<=? AND (ts, id)<(?, ?) AND status IN ('delivered', 'unknown') "
        "AND (owner_seen IS NOT NULL OR client_id GLOB 'task-comment:*' OR ts<?) ORDER BY ts DESC, id DESC LIMIT 1",
        (agent, before[0], *before, marked_since(conn))).fetchone()
    return dict(row) if row else None


def answers(conn: sqlite3.Connection, agent: str, rows: list) -> set[int]:
    """The ids of those of the agent's messages to the owner (`rows`, newest
    first, without a gap) that answer the owner: the first one after the owner
    wrote to it, and each that replies to the owner's newest message of then."""
    own = [r for r in rows if r["context"] not in ALERTS]
    found, last = set(), None
    for i, row in enumerate(own):
        at = (row["ts"], row["id"])
        if last is None or (last["ts"], last["id"]) > at:
            last = owners_last(conn, agent, at)
            if last is None:
                break
        if row["reply_to"] == last["id"]:
            found.add(row["id"])
        elif i + 1 < len(own):
            if (own[i + 1]["ts"], own[i + 1]["id"]) < (last["ts"], last["id"]):
                found.add(row["id"])
        elif not conn.execute(
                "SELECT 1 FROM messages INDEXED BY idx_messages_recipient_sender_ts "
                f"WHERE recipient='owner' AND sender=? AND ts>=? AND (ts, id)>(?, ?) AND (ts, id)<(?, ?) {_OWN} LIMIT 1",
                (agent, last["ts"], last["ts"], last["id"], *at, *ALERTS)).fetchone():
            found.add(row["id"])
    return found


def answers_owner(conn: sqlite3.Connection, agent: str, message: int | None = None, reply_to: int | None = None) -> bool:
    """Does this message answer the owner? Without one: would the next, with `reply_to`?"""
    row = {"ts": float("inf"), "id": 0, "context": None, "reply_to": reply_to}
    if message is not None:
        row = conn.execute("SELECT ts, id, context, reply_to FROM messages WHERE id=?", (message,)).fetchone()
    return row["id"] in answers(conn, agent, [row])


def for_owner(conn: sqlite3.Connection, message: int) -> bool:
    """Is this message to an agent a question that its sender had for the owner?"""
    return conn.execute("SELECT 1 FROM messages WHERE id=? AND recipient<>'owner' AND asks IS NOT NULL",
                        (message,)).fetchone() is not None
