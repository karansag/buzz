"""What each agent says it is doing, and the owner's note on it."""

from __future__ import annotations

import sqlite3
import time

from .connection import _writes
from .recipients import get_recipient


# Older summaries past this many per agent are dropped as new ones arrive.
SUMMARY_HISTORY = 20


@_writes
def record_summary(
    conn: sqlite3.Connection, user_id: str, text: str, source: str, ts: float | None = None
) -> bool:
    """Store what an agent is doing; False when nothing new was said.

    A pane title counts as new only when it changed since the last title seen;
    it keeps showing the same text while an agent reports its own summaries.
    An agent's own summary is new unless it is already the current summary.
    """
    only = "AND source=? " if source in ("title", "owner") else "AND source!='owner' "
    latest = conn.execute(
        f"SELECT text, source FROM summaries WHERE user_id=? {only}"
        "ORDER BY ts DESC, id DESC LIMIT 1",
        ((user_id, source) if source in ("title", "owner") else (user_id,)),
    ).fetchone()
    if latest is not None and (latest["text"], latest["source"]) == (text, source):
        return False
    conn.execute(
        "INSERT INTO summaries(user_id, text, source, ts) VALUES(?,?,?,?)",
        (user_id, text, source, time.time() if ts is None else ts),
    )
    conn.execute(
        "DELETE FROM summaries WHERE user_id=? AND id NOT IN ("
        "SELECT id FROM summaries WHERE user_id=? ORDER BY ts DESC, id DESC LIMIT ?)",
        (user_id, user_id, SUMMARY_HISTORY),
    )
    return True


@_writes
def set_owner_note(conn: sqlite3.Connection, user_id: str, text: str) -> dict | None:
    recipient = get_recipient(conn, user_id)
    if recipient is None:
        return None
    if (recipient["owner_note"] or "") != text:
        conn.execute("UPDATE recipients SET owner_note=? WHERE user_id=?", (text or None, user_id))
        record_summary(conn, user_id, text, "owner")
    return get_recipient(conn, user_id)


def summaries_by_user(conn: sqlite3.Connection, per_user: int = 5) -> dict[str, list[dict]]:
    """Each agent's latest summaries, newest first."""
    rows = conn.execute(
        "SELECT user_id, text, source, ts FROM ("
        "SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY ts DESC, id DESC) AS n "
        "FROM summaries) WHERE n <= ? ORDER BY user_id, ts DESC, id DESC",
        (per_user,),
    ).fetchall()
    out: dict[str, list[dict]] = {}
    for r in rows:
        out.setdefault(r["user_id"], []).append(
            {"text": r["text"], "source": r["source"], "ts": r["ts"]}
        )
    return out


def latest_summaries(conn: sqlite3.Connection, per_user: int) -> tuple[dict[str, list[dict]], dict[str, int]]:
    """Each agent's newest `per_user` summaries, newest first, and how many it has.

    The agent's newest own line (not an owner note) is always included, even
    when owner notes push it past `per_user`: the dashboard shows it as what
    the agent is doing now.
    """
    rows = conn.execute(
        "SELECT user_id, text, source, ts, total FROM ("
        "SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY ts DESC, id DESC) AS n, "
        "ROW_NUMBER() OVER (PARTITION BY user_id, source = 'owner' ORDER BY ts DESC, id DESC) AS k, "
        "COUNT(*) OVER (PARTITION BY user_id) AS total FROM summaries) "
        "WHERE n <= ? OR (k = 1 AND source != 'owner') ORDER BY user_id, ts DESC, id DESC",
        (per_user,),
    ).fetchall()
    lines: dict[str, list[dict]] = {}
    totals: dict[str, int] = {}
    for r in rows:
        lines.setdefault(r["user_id"], []).append({"text": r["text"], "source": r["source"], "ts": r["ts"]})
        totals[r["user_id"]] = r["total"]
    return lines, totals
