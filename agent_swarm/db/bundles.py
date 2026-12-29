"""The whole hub as one consistent read, and taking another hub's bundle in."""

from __future__ import annotations

import json
import sqlite3
import time

from .. import message_index, names
from .connection import _writes
from .teams import _init_board_read


def _hub_state(conn: sqlite3.Connection) -> dict:
    """This hub as an import plan needs to see it: which handles, stable ids,
    team names, and node names are already in use."""
    return {
        # Retired agents' handles too, so an imported agent never takes over
        # a stranger's history.
        "handles": names.used(conn),
        "panes": [dict(r) for r in conn.execute(
            "SELECT node, tmux_server, tmux_pane FROM recipients WHERE reserved=0"
        )],
        "agents_by_id": {
            r["agent_id"]: {"user_id": r["user_id"], "node": r["node"]}
            for r in conn.execute(
                "SELECT user_id, agent_id, node FROM recipients "
                "WHERE agent_id IS NOT NULL AND agent_id<>''"
            )
        },
        "team_names": {r["name"]: r["id"] for r in conn.execute("SELECT id, name FROM teams")},
        "nodes": {r[0] for r in conn.execute("SELECT name FROM nodes")},
    }


def hub_state(conn: sqlite3.Connection) -> dict:
    """The same snapshot, for a dry run, which writes nothing.

    Its queries run in one read transaction, so they all see the same
    commit. Each thread has its own connection (see Connections), so WAL
    keeps that transaction apart from other threads' writes, and it needs
    no write lock. Inside a transaction this thread already has open, it
    reads within that one.
    """
    if conn.in_transaction:
        return _hub_state(conn)
    conn.execute("BEGIN")
    try:
        return _hub_state(conn)
    finally:
        conn.rollback()


class AlreadyImported(Exception):
    """This export has been taken in before. Carries the earlier report."""

    def __init__(self, report: dict):
        super().__init__("this bundle was imported already")
        self.report = report


@_writes
def clear_reservation(conn: sqlite3.Connection, user_id: str) -> None:
    """The agent registered: its row is a real registration now."""
    conn.execute("UPDATE recipients SET reserved=0 WHERE user_id=?", (user_id,))


def imported_report(conn: sqlite3.Connection, source_id: str) -> dict | None:
    row = conn.execute(
        "SELECT report FROM imports WHERE source_id=?", (source_id,)
    ).fetchone()
    return json.loads(row["report"]) if row else None


@_writes
def apply_import(
    conn: sqlite3.Connection,
    source_id: str,
    node: str,
    make_plan,
    summarize,
    again: bool = False,
) -> dict:
    """Take a bundle in, as one transaction.

    `make_plan` is handed this hub as it is inside the transaction and
    returns the plan; deciding and writing in the same transaction means a
    registration landing in between cannot take a handle the plan chose.
    Nothing is written when any part of it fails.
    """
    # IMMEDIATE, so the state the plan is made from and the writes it turns
    # into are one transaction against one snapshot.
    conn.execute("BEGIN IMMEDIATE")
    row = conn.execute(
        "SELECT report FROM imports WHERE source_id=?", (source_id,)
    ).fetchone()
    if row is not None and not again:
        raise AlreadyImported(json.loads(row["report"]))

    plan = make_plan(_hub_state(conn))
    now = time.time()

    team_ids: dict[str, int] = {}
    for team in plan["teams"]:
        if team["existing_id"] is not None:
            team_ids[team["name"]] = team["existing_id"]
        else:
            position = (conn.execute("SELECT COALESCE(MAX(position), 0) + 1 FROM teams").fetchone()[0])
            cur = conn.execute(
                "INSERT INTO teams(name, queen, created_at, position) VALUES(?,?,?,?)",
                (team["name"], None, now, position),
            )
            team_ids[team["name"]] = int(cur.lastrowid)

    for agent in plan["agents"]:
        binding = agent.get("binding")
        conn.execute(
            "INSERT INTO recipients(user_id, tmux_pane, agent_id, model, flavor, instructions, "
            "message_prefix, submit_key, registered_at, tmux_server, pane_label, node, team_id, reserved) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                agent["user_id"],
                # Unique per handle, and never a pane id, so no two
                # reservations collide and none matches a real pane.
                binding["pane"] if binding else f"reserved:{agent['user_id']}",
                agent["agent_id"], agent["model"], agent["flavor"], agent["instructions"],
                agent["message_prefix"], agent["submit_key"], now,
                binding["server"] if binding else None,
                binding["label"] if binding else None, agent["node"],
                team_ids.get(agent["team"]) if agent["team"] else None,
                0 if binding else 1,
            ),
        )

    for team in plan["teams"]:
        for member in team["members"]:
            conn.execute(
                "UPDATE recipients SET team_id=? WHERE user_id=?",
                (team_ids[team["name"]], member),
            )
            _init_board_read(conn, member, team_ids[team["name"]])
        if team["queen"]:
            conn.execute(
                "UPDATE teams SET queen=? WHERE id=?", (team["queen"], team_ids[team["name"]])
            )

    task_ids: dict = {}
    for task in plan["tasks"]:
        cur = conn.execute(
            "INSERT INTO tasks(title, description, assignee, team_id, status, worktree, "
            "worktree_node, note, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
            (
                task["title"], task["description"], task["assignee"],
                team_ids.get(task["team"]) if task["team"] else None,
                task["status"], task["worktree"], task["worktree_node"], task["note"],
                task["created_at"], task["updated_at"],
            ),
        )
        comment_ids: list[int] = []
        for c in task["comments"]:
            comment_ids.append(conn.execute(
                "INSERT INTO task_comments(task_id, author, body, created_at, attachments, kind, reply_to) "
                "VALUES(?,?,?,?,NULL,?,?)",
                (cur.lastrowid, c["author"], c["body"], c["created_at"], c["kind"],
                 None if c["reply_to"] is None else comment_ids[c["reply_to"]]),
            ).lastrowid)
        if task["old_id"] is not None:
            task_ids[task["old_id"]] = int(cur.lastrowid)
    for task in plan["tasks"]:
        here = task_ids.get(task["old_id"])
        for dep in task["depends_on"]:
            if here is not None and dep in task_ids:
                conn.execute(
                    "INSERT OR IGNORE INTO task_deps(task_id, depends_on) VALUES(?,?)",
                    (here, task_ids[dep]),
                )

    for message in plan["messages"]:
        cur = conn.execute(
            "INSERT INTO messages(sender, recipient, context, content, ts, "
            "delivery_error, attachments, status) VALUES(?,?,?,?,?,?,NULL,?)",
            (
                message["sender"], message["recipient"], message["context"],
                message["content"], message["ts"],
                message["delivery_error"], message["status"],
            ),
        )
        message_index.add(conn, cur.lastrowid, message["content"], message["context"])

    report = summarize(plan)
    report["task_ids"] = {str(k): v for k, v in task_ids.items()}
    report["imported_at"] = now
    conn.execute(
        "INSERT OR REPLACE INTO imports(source_id, node, imported_at, report) VALUES(?,?,?,?)",
        (source_id, node, now, json.dumps(report)),
    )
    return report
