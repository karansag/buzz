"""Idle compaction: its settings, in the meta table, and one row per attempt."""

from __future__ import annotations

import json
import sqlite3
import time

from .connection import _writes

SETTINGS_KEY = "idle_compact"
# Claude Code's own idle compaction runs from 200k tokens after about 54 min
# (see agent_swarm/idle_compact.py); the owner chose the same numbers.
DEFAULT_SETTINGS = {"enabled": False, "min_tokens": 200_000, "idle_minutes": 54, "enabled_at": None}


def idle_compact_settings(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT value FROM meta WHERE key=?", (SETTINGS_KEY,)).fetchone()
    return {**DEFAULT_SETTINGS, **(json.loads(row["value"]) if row else {})}


@_writes
def set_idle_compact_settings(conn: sqlite3.Connection, **changes) -> dict:
    """Change some settings. Turning it on stamps `enabled_at`: agents idle
    since before then wait for their next activity."""
    settings = idle_compact_settings(conn)
    if changes.get("enabled") and not settings["enabled"]:
        settings["enabled_at"] = time.time()
    settings.update(changes)
    conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)", (SETTINGS_KEY, json.dumps(settings)))
    return settings


@_writes
def claim_idle_compaction(conn: sqlite3.Connection, user_id: str, flavor: str, idle_since: float,
                          tokens: int | None, activity: float) -> int | None:
    """Saved before anything is typed, so a crash cannot repeat it. One
    statement, so only one of two checks racing for the same idle period
    gets it: None when there is a claim since the agent's last activity."""
    cur = conn.execute(
        "INSERT INTO idle_compactions(user_id, flavor, idle_since, tokens, claimed_at, result) "
        "SELECT ?,?,?,?,?, 'sent' WHERE NOT EXISTS "
        "(SELECT 1 FROM idle_compactions WHERE user_id=? AND claimed_at >= ?)",
        (user_id, flavor, idle_since, tokens, time.time(), user_id, activity),
    )
    return cur.lastrowid if cur.rowcount else None


@_writes
def finish_idle_compaction(conn: sqlite3.Connection, row_id: int, result: str, detail: str | None = None) -> None:
    conn.execute("UPDATE idle_compactions SET result=?, detail=?, finished_at=? WHERE id=?",
                 (result, detail, time.time(), row_id))


def last_idle_compaction(conn: sqlite3.Connection, user_id: str) -> dict | None:
    row = conn.execute("SELECT * FROM idle_compactions WHERE user_id=? ORDER BY id DESC LIMIT 1",
                       (user_id,)).fetchone()
    return dict(row) if row else None


def recent_idle_compactions(conn: sqlite3.Connection, limit: int = 20) -> list[dict]:
    return [dict(r) for r in conn.execute("SELECT * FROM idle_compactions ORDER BY id DESC LIMIT ?", (limit,))]


def last_activity(conn: sqlite3.Connection, user_id: str) -> float | None:
    """When the agent last did or got something the hub records: a message in
    or out, its own status, a task comment. The screen is not here; it is in
    the monitor's memory."""
    row = conn.execute(
        "SELECT MAX(t) FROM ("
        " SELECT MAX(ts) AS t FROM messages WHERE recipient=?"
        " UNION ALL SELECT MAX(ts) FROM messages WHERE sender=?"
        " UNION ALL SELECT MAX(ts) FROM summaries WHERE user_id=? AND source='agent'"
        " UNION ALL SELECT MAX(created_at) FROM task_comments WHERE author=?)",
        (user_id, user_id, user_id, user_id),
    ).fetchone()
    return row[0]


def undelivered_message(conn: sqlite3.Connection, user_id: str) -> str | None:
    """'pending' while a message to the agent is being delivered, 'unknown'
    when the newest one to it may or may not have reached its pane."""
    if conn.execute("SELECT 1 FROM messages WHERE recipient=? AND status='pending' LIMIT 1", (user_id,)).fetchone():
        return "pending"
    row = conn.execute("SELECT status FROM messages WHERE recipient=? ORDER BY ts DESC, id DESC LIMIT 1",
                       (user_id,)).fetchone()
    return "unknown" if row and row["status"] == "unknown" else None


def queens_and_supervisor(conn: sqlite3.Connection) -> set[str]:
    """Read again on every check, so a new queen or supervisor is covered."""
    found = {r[0] for r in conn.execute("SELECT queen FROM teams WHERE queen IS NOT NULL AND queen != ''")}
    row = conn.execute("SELECT value FROM meta WHERE key='supervisor'").fetchone()
    if row and (sup := json.loads(row["value"]).get("user_id")):
        found.add(sup)
    return found
