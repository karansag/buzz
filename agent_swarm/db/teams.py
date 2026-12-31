"""Teams, their queens and members."""

from __future__ import annotations

import sqlite3
import time

from .connection import _UNSET, _writes
from .recipients import get_recipient


class TeamNameConflict(ValueError):
    """A different team already uses this name."""


def _team_name(conn: sqlite3.Connection, name: str, team_id: int = -1) -> str:
    name = name.strip()
    if not name:
        raise ValueError("Team name cannot be empty.")
    if conn.execute("SELECT 1 FROM teams WHERE name=? AND id!=?", (name, team_id)).fetchone():
        raise TeamNameConflict(f'A team named "{name}" already exists.')
    return name


@_writes
def create_team(conn: sqlite3.Connection, name: str) -> dict:
    name = _team_name(conn, name)
    position = (conn.execute("SELECT COALESCE(MAX(position), 0) + 1 FROM teams").fetchone()[0])
    cur = conn.execute(
        "INSERT INTO teams(name, queen, created_at, position) VALUES(?,?,?,?)",
        (name, None, time.time(), position),
    )
    return get_team(conn, int(cur.lastrowid))


def get_team(conn: sqlite3.Connection, team_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM teams WHERE id=?", (team_id,)).fetchone()
    if row is None:
        return None
    team = dict(row)
    team["members"] = [
        r["user_id"]
        for r in conn.execute(
            "SELECT user_id FROM recipients WHERE team_id=? ORDER BY user_id",
            (team_id,),
        )
    ]
    return team


def list_teams(conn: sqlite3.Connection) -> list[dict]:
    ids = [row["id"] for row in conn.execute("SELECT id FROM teams ORDER BY position, id")]
    return [get_team(conn, team_id) for team_id in ids]


@_writes
def reorder_teams(conn: sqlite3.Connection, team_ids: list[int]) -> bool:
    """Set the displayed order for every team, atomically."""
    current = [int(row["id"]) for row in conn.execute("SELECT id FROM teams")]
    if len(current) != len(team_ids) or set(current) != set(team_ids):
        raise ValueError("order must contain every team exactly once")
    for position, team_id in enumerate(team_ids, start=1):
        conn.execute("UPDATE teams SET position=? WHERE id=?", (position, team_id))
    return True


@_writes
def update_team(
    conn: sqlite3.Connection,
    team_id: int,
    name: str | None = None,
    queen: str | None | object = _UNSET,
) -> dict | None:
    team = get_team(conn, team_id)
    if team is None:
        return None
    if name is not None:
        team["name"] = _team_name(conn, name, team_id)
    if queen is not _UNSET:
        if queen is not None and queen not in team["members"]:
            raise ValueError(f"{queen} is not a member of team {team['name']}")
        team["queen"] = queen
    conn.execute(
        "UPDATE teams SET name=?, queen=? WHERE id=?",
        (team["name"], team["queen"], team_id),
    )
    return get_team(conn, team_id)


@_writes
def delete_team(conn: sqlite3.Connection, team_id: int) -> bool:
    """Remove a team; its members and tasks stay, on no team.

    Board posts and read cursors are kept on purpose: the board of a deleted
    team stays readable as an archive, and team ids are never reused.
    """
    if get_team(conn, team_id) is None:
        return False
    conn.execute("UPDATE recipients SET team_id=NULL WHERE team_id=?", (team_id,))
    conn.execute("UPDATE tasks SET team_id=NULL WHERE team_id=?", (team_id,))
    conn.execute("DELETE FROM service_grants WHERE team_id=?", (team_id,))
    conn.execute("DELETE FROM teams WHERE id=?", (team_id,))
    return True


def _init_board_read(conn, user_id, team_id):
    if team_id is not None:
        conn.execute(
            "INSERT OR IGNORE INTO board_reads(user_id,team_id,last_read_id,last_hinted_id) "
            "SELECT ?,?,baseline,baseline FROM (SELECT COALESCE(("
            "SELECT id FROM board_posts WHERE team_id=? ORDER BY id DESC LIMIT 1 OFFSET 20"
            "),0) AS baseline)", (user_id, team_id, team_id),
        )


@_writes
def set_agent_team(
    conn: sqlite3.Connection, user_id: str, team_id: int | None, *, queen: str | None = None
) -> dict | None:
    """Move an agent between teams (or out of any). Clears a vacated queen seat."""
    recipient = get_recipient(conn, user_id)
    if recipient is None:
        return None
    if team_id is not None and get_team(conn, team_id) is None:
        raise ValueError(f"no such team: {team_id}")
    previous = recipient.get("team_id")
    if queen is not None:
        scope = previous if team_id is None else team_id
        team = get_team(conn, scope) if scope is not None else None
        if (team is None or team["queen"] != queen or user_id == queen
                or (team_id is not None and previous is not None)):
            raise PermissionError("queens can only add unassigned agents to their team or remove their teammates")
    if previous is not None and previous != team_id:
        conn.execute(
            "UPDATE teams SET queen=NULL WHERE id=? AND queen=?", (previous, user_id)
        )
    conn.execute(
        "UPDATE recipients SET team_id=? WHERE user_id=?", (team_id, user_id)
    )
    _init_board_read(conn, user_id, team_id)
    return get_recipient(conn, user_id)
