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
                 "SET head=excluded.head, why=excluded.why, blocked=blocked+?, down=0", (user_id, head, why, seconds))


@_writes
def pause_blockage(conn: sqlite3.Connection, user_id: str) -> None:
    """Its machine is away, or Buzz stopped it. That time does not count, and
    a blockage that is still there after it is the same one."""
    conn.execute("UPDATE blockages SET why=NULL WHERE user_id=? AND why IS NOT NULL", (user_id,))


@_writes
def note_down(conn: sqlite3.Connection, user_id: str, head: int, why: str, seconds: float) -> None:
    """It does not run, though Buzz did not stop it, for `seconds` more. The page
    says so; nobody gets a message."""
    conn.execute("INSERT INTO blockages(user_id, head, why) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE "
                 "SET head=excluded.head, why=excluded.why, down=down+?", (user_id, head, why, seconds))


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


def stuck_agents(conn: sqlite3.Connection, after: float, not_running: str) -> list[dict]:
    """For the page: the agents that cannot take messages now, seen so for at
    least `after` seconds or told to the owner. `not_running` is the `why` of
    one that ended without Buzz."""
    heads, found = held_heads(conn), []
    for row in blockages(conn).values():
        running = row["why"] != not_running
        seconds = row["blocked"] if running else row["down"]
        if row["why"] and row["user_id"] in heads and (seconds >= after or (running and row["told_at"])):
            found.append({"user_id": row["user_id"], "minutes": int(seconds // 60), "why": row["why"],
                          "running": running, "waiting": heads[row["user_id"]]["waiting"]})
    return sorted(found, key=lambda a: (-a["minutes"], a["user_id"]))
