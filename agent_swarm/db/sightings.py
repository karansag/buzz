"""Where each agent was last seen running, unless Buzz stopped it there.

A row means: the monitor saw this agent alive in this pane. A deliberate stop
removes the row first, so an agent that has a row and does not run ended by
itself. Reporting a death marks the row as settled: each death is reported
once, and one that happens while the hub is down is still reported when the
hub is back.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable

from .connection import _writes
from .messages import record_message

# The row and the agent's registration name the same pane.
_SAME_PANE = "node IS ? AND tmux_pane=? AND tmux_server IS ?"


def _pane(r: dict) -> tuple:
    return r["node"], r["tmux_pane"], r["tmux_server"]


def list_sightings(conn: sqlite3.Connection) -> dict[str, dict]:
    return {row["user_id"]: dict(row) for row in conn.execute("SELECT * FROM pane_sightings")}


@_writes
def record_sightings(conn: sqlite3.Connection, recipients: list[dict], now: float) -> None:
    """Note these agents as running now, unless their registration has moved."""
    for r in recipients:
        conn.execute(
            "INSERT OR REPLACE INTO pane_sightings(user_id, node, tmux_pane, tmux_server, seen_at) "
            f"SELECT user_id, node, tmux_pane, tmux_server, ? FROM recipients WHERE user_id=? AND {_SAME_PANE}",
            (now, r["user_id"], *_pane(r)),
        )


def ended_alone(conn: sqlite3.Connection, r: dict) -> bool:
    """Whether this agent, which does not run now, ended without Buzz."""
    return conn.execute(f"SELECT 1 FROM pane_sightings WHERE user_id=? AND {_SAME_PANE}",
                        (r["user_id"], *_pane(r))).fetchone() is not None


@_writes
def forget_sighting(conn: sqlite3.Connection, user_id: str) -> None:
    conn.execute("DELETE FROM pane_sightings WHERE user_id=?", (user_id,))


@_writes
def settle_deaths(conn: sqlite3.Connection, dead: list[dict],
                  owner_message: Callable[[list[dict]], dict | None]) -> list[dict]:
    """Settle these agents' lost panes and record the owner's message about them.

    One transaction, so a hub that stops here neither loses the report nor
    repeats it. An agent that registered again or was settled in the meantime
    is left out. `owner_message` gets the rest and returns record_message's
    fields, or None when there is nothing to say. Returns the settled agents.
    """
    settled = []
    for r in dead:
        here = (r["user_id"], *_pane(r))
        if conn.execute(f"SELECT 1 FROM recipients WHERE user_id=? AND {_SAME_PANE}", here).fetchone() is None:
            continue
        if conn.execute(f"UPDATE pane_sightings SET settled=1 WHERE settled=0 AND user_id=? AND {_SAME_PANE}",
                        here).rowcount:
            settled.append(r)
    if settled and (message := owner_message(settled)) is not None:
        record_message(conn, **message)
    return settled
