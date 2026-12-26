"""How long each agent cannot take its held messages (agent_swarm.stuck).

One row per blockage. It is kept here so that a hub that restarts goes on
counting, and does not report the same blockage again.
"""

from __future__ import annotations

import sqlite3

from .connection import _writes
from .messages import record_message


def held_heads(conn: sqlite3.Connection) -> dict[str, dict]:
    """Each agent with held messages: the oldest one, its reason, and how many wait."""
    # With MIN, SQLite takes the other columns from the row that has it.
    return {row["recipient"]: dict(row) for row in conn.execute(
        "SELECT recipient, MIN(id) AS head, held_reason AS reason, COUNT(*) AS waiting "
        "FROM messages INDEXED BY idx_messages_held WHERE status='held' GROUP BY recipient")}


def blockages(conn: sqlite3.Connection) -> dict[str, dict]:
    return {row["user_id"]: dict(row) for row in conn.execute("SELECT * FROM blockages")}


@_writes
def note_blockage(conn: sqlite3.Connection, user_id: str, head: int, why: str, seconds: float) -> None:
    """It cannot take messages, because of `why`, for `seconds` more. Another
    reason than before is still the same blockage."""
    conn.execute("INSERT INTO blockages(user_id, head, why) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE "
                 "SET head=excluded.head, why=excluded.why, blocked=blocked+?", (user_id, head, why, seconds))


@_writes
def pause_blockage(conn: sqlite3.Connection, user_id: str) -> None:
    """Its machine is away, or it is not running. That time does not count, and
    a blockage that is still there after it is the same one."""
    conn.execute("UPDATE blockages SET why=NULL WHERE user_id=? AND why IS NOT NULL", (user_id,))


@_writes
def end_blockage(conn: sqlite3.Connection, user_id: str) -> None:
    conn.execute("DELETE FROM blockages WHERE user_id=?", (user_id,))


@_writes
def screen_saved(conn: sqlite3.Connection, user_id: str) -> None:
    conn.execute("UPDATE blockages SET screen_saved=1 WHERE user_id=?", (user_id,))


@_writes
def report_blockages(conn: sqlite3.Connection, user_ids: list[str], now: float, message: dict) -> None:
    """The owner's message and the note that it was sent, in one transaction."""
    conn.executemany("UPDATE blockages SET told_at=? WHERE user_id=?", [(now, user_id) for user_id in user_ids])
    record_message(conn, **message)


def went_in(conn: sqlite3.Connection, message_id: int) -> bool:
    """Whether this message was typed, or may have been."""
    row = conn.execute("SELECT status FROM messages WHERE id=?", (message_id,)).fetchone()
    return row is not None and row["status"] in ("delivered", "unknown")


def stuck_agents(conn: sqlite3.Connection, after: float) -> list[dict]:
    """The blockages of at least `after` seconds that are there now, and those the owner was told of."""
    heads = held_heads(conn)
    return [{"user_id": row["user_id"], "minutes": int(row["blocked"] // 60), "why": row["why"],
             "waiting": heads[row["user_id"]]["waiting"]}
            for row in conn.execute("SELECT * FROM blockages WHERE (blocked>=? OR told_at IS NOT NULL) AND why IS NOT NULL "
                                    "ORDER BY blocked DESC, user_id", (after,)) if row["user_id"] in heads]
