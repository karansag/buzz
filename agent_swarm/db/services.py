"""Credential registry for services, separate from agents and enrolled nodes."""

import math
import sqlite3
import time

from ..service_credentials import HANDLE_PREFIX
from .connection import _writes
from .messages import ServiceMessageLimit, record_message
from .nodes import hash_token

# One service to queens, whichever teams, in any 24 hours.
QUEEN_MESSAGES_PER_DAY = 5
# A timer whose answer was lost sends the same text again: that is one message.
REPEAT_SECONDS = 3 * 3600


@_writes
def register(conn: sqlite3.Connection, name: str, token_hash: str) -> bool:
    conn.execute(
        "INSERT OR IGNORE INTO service_senders(name, token_hash) VALUES (?, ?)",
        (name, token_hash),
    )
    row = conn.execute("SELECT token_hash FROM service_senders WHERE name=?", (name,)).fetchone()
    return bool(row and row["token_hash"] == token_hash)


def name_for_token(conn: sqlite3.Connection, token: str) -> str | None:
    row = conn.execute("SELECT name FROM service_senders WHERE token_hash=?", (hash_token(token),)).fetchone()
    return row["name"] if row else None


@_writes
def revoke(conn: sqlite3.Connection, name: str) -> bool:
    """Remove a service with its grants and the messages that still wait: a
    new service with this name starts with nothing."""
    conn.execute("DELETE FROM service_grants WHERE name=?", (name,))
    conn.execute("UPDATE messages SET status='failed', delivery_error='the service was revoked', held_reason=NULL "
                 "WHERE sender=? AND status='held'", (HANDLE_PREFIX + name,))
    return conn.execute("DELETE FROM service_senders WHERE name=?", (name,)).rowcount > 0


def exists(conn: sqlite3.Connection, name: str) -> bool:
    return conn.execute("SELECT 1 FROM service_senders WHERE name=?", (name,)).fetchone() is not None


@_writes
def grant(conn: sqlite3.Connection, name: str, team_id: int) -> bool:
    """Let the service message this team's queen. False if either is gone."""
    conn.execute("INSERT OR IGNORE INTO service_grants(name, team_id) SELECT s.name, t.id "
                 "FROM service_senders s, teams t WHERE s.name=? AND t.id=?", (name, team_id))
    return team_id in granted_teams(conn, name)


@_writes
def ungrant(conn: sqlite3.Connection, name: str, team_id: int) -> bool:
    return conn.execute("DELETE FROM service_grants WHERE name=? AND team_id=?", (name, team_id)).rowcount > 0


def granted_teams(conn: sqlite3.Connection, name: str) -> list[int]:
    return [row[0] for row in conn.execute("SELECT team_id FROM service_grants WHERE name=? ORDER BY team_id", (name,))]


def may_reach(conn: sqlite3.Connection, name: str, user_id: str) -> bool:
    """Whether this agent is now the queen of a team the service has a grant for."""
    return conn.execute("SELECT 1 FROM service_grants g JOIN teams t ON t.id=g.team_id WHERE g.name=? AND t.queen=?",
                        (name, user_id)).fetchone() is not None


def sent_lately(conn: sqlite3.Connection, name: str, queen: dict, content: str, context: str | None) -> dict | None:
    """The same message to this queen within REPEAT_SECONDS that waits or may
    have arrived. One that waits for an earlier agent of that handle will fail."""
    row = conn.execute(
        "SELECT id, status FROM messages WHERE sender=? AND recipient=? AND ts>? AND content=? AND context IS ? "
        "AND status NOT IN ('failed', 'cancelled') AND (status!='held' OR lineage IS ?) ORDER BY id DESC LIMIT 1",
        (HANDLE_PREFIX + name, queen["user_id"], time.time() - REPEAT_SECONDS, content, context,
         queen["lineage"])).fetchone()
    return dict(row) if row else None


@_writes
def hold_for_queen(conn: sqlite3.Connection, name: str, team_id: int, queen: dict, content: str,
                   context: str | None, reason: str) -> dict | None:
    """Put a message in the queue of the agent `queen`: {"id", "status"}.

    None, and nothing is stored, when the grant ended, or the team's queen or
    its registration is not the one the caller found running. Raises ServiceMessageLimit. One
    transaction, so two sends at once cannot pass the limit together or
    store the same message twice.
    """
    sender, now = HANDLE_PREFIX + name, time.time()
    conn.execute("BEGIN IMMEDIATE")
    if conn.execute(
            "SELECT 1 FROM service_grants g JOIN teams t ON t.id=g.team_id JOIN recipients r ON r.user_id=t.queen "
            "WHERE g.name=? AND t.id=? AND t.queen=? AND r.lineage IS ? "
            "AND r.node IS ? AND r.tmux_pane IS ? AND r.tmux_server IS ? AND r.registered_at IS ?",
            (name, team_id, *(queen[key] for key in (
                "user_id", "lineage", "node", "tmux_pane", "tmux_server", "registered_at")))).fetchone() is None:
        return None
    if earlier := sent_lately(conn, name, queen, content, context):
        return earlier
    row = conn.execute(
        "SELECT ts FROM messages WHERE sender=? AND recipient!='owner' AND status NOT IN ('failed', 'cancelled') "
        "AND ts>? ORDER BY ts DESC LIMIT 1 OFFSET ?",
        (sender, now - 86400, QUEEN_MESSAGES_PER_DAY - 1)).fetchone()
    if row:
        raise ServiceMessageLimit(max(1, math.ceil(row["ts"] + 86400 - now)))
    mid = record_message(conn, sender, queen["user_id"], context, content, status="held", delivery_error=reason,
                         lineage=queen["lineage"])
    return {"id": mid, "status": "held"}
