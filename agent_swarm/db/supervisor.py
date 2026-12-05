"""The swarm supervisor role, kept in the meta table."""

from __future__ import annotations

import json
import sqlite3
import time

from .connection import _writes


SUPERVISOR_KEY = "supervisor"


def _supervisor_row(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT value FROM meta WHERE key=?", (SUPERVISOR_KEY,)).fetchone()
    return json.loads(row["value"]) if row else {}


def get_supervisor(conn: sqlite3.Connection) -> dict | None:
    """{user_id, objective, since, cursor} or None. `cursor` is the last
    message id the hub has nudged the supervisor about."""
    row = _supervisor_row(conn)
    return row or None


@_writes
def set_supervisor(
    conn: sqlite3.Connection, user_id: str, objective: str, cursor: int
) -> dict:
    """Appoint `user_id`; the nudge cursor starts at the newest message so the
    first nudge covers only what happens from now on."""
    if conn.execute("SELECT 1 FROM recipients WHERE user_id=?", (user_id,)).fetchone() is None:
        raise ValueError(f"{user_id} is not registered")
    row = {"user_id": user_id, "objective": objective, "since": time.time(),
           "cursor": cursor, "nudged_at": None}
    conn.execute(
        "INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)",
        (SUPERVISOR_KEY, json.dumps(row)),
    )
    return row


@_writes
def set_supervisor_cursor(conn: sqlite3.Connection, cursor: int, nudged_at: float) -> None:
    row = _supervisor_row(conn)
    if not row:
        return
    row["cursor"], row["nudged_at"] = cursor, nudged_at
    conn.execute("UPDATE meta SET value=? WHERE key=?", (json.dumps(row), SUPERVISOR_KEY))


@_writes
def clear_supervisor(conn: sqlite3.Connection) -> dict | None:
    row = _supervisor_row(conn)
    conn.execute("DELETE FROM meta WHERE key=?", (SUPERVISOR_KEY,))
    return row or None
