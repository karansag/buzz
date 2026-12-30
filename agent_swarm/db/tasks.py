"""Tasks and their dependencies."""

from __future__ import annotations

import json
import sqlite3
import time

from . import decisions
from .connection import _UNSET, _reads, _writes


TASK_STATUSES = ("open", "picked_up", "done")


@_writes
def create_task(
    conn: sqlite3.Connection,
    title: str,
    description: str | None = None,
    assignee: str | None = None,
    team_id: int | None = None,
    attachments: list[str] | None = None,
    depends_on: list[int] | None = None,
) -> dict:
    now = time.time()
    if team_id is None:
        team_id = _team_of(conn, assignee)
    deps = sorted(set(depends_on or []))
    for dep in deps:
        if conn.execute("SELECT 1 FROM tasks WHERE id=?", (dep,)).fetchone() is None:
            raise ValueError(f"unknown dependency: #{dep}")
    cur = conn.execute(
        "INSERT INTO tasks(title, description, assignee, team_id, status, created_at, updated_at, attachments) "
        "VALUES(?,?,?,?,?,?,?,?)",
        (title, description, assignee, team_id, "open", now, now, json.dumps(attachments or [])),
    )
    task_id = int(cur.lastrowid)
    conn.executemany("INSERT INTO task_deps(task_id, depends_on) VALUES(?,?)", [(task_id, d) for d in deps])
    return get_task(conn, int(cur.lastrowid))


@_writes
def delete_task(conn: sqlite3.Connection, task_id: int) -> bool:
    """Remove a task without silently satisfying another task's dependency."""
    dependents = [r[0] for r in conn.execute(
        "SELECT task_id FROM task_deps WHERE depends_on=?", (task_id,)
    )]
    if dependents:
        raise ValueError("remove this dependency from tasks " +
                         ", ".join(f"#{i}" for i in dependents) + " first")
    conn.execute("DELETE FROM task_deps WHERE task_id=?", (task_id,))
    conn.execute("DELETE FROM task_comments WHERE task_id=?", (task_id,))
    decisions.task_ended(conn, task_id)
    return conn.execute("DELETE FROM tasks WHERE id=?", (task_id,)).rowcount > 0


def _team_of(conn: sqlite3.Connection, user_id: str | None) -> int | None:
    """The team `user_id` is on now, for a task that names no team of its own."""
    if user_id is None:
        return None
    row = conn.execute("SELECT team_id FROM recipients WHERE user_id=?", (user_id,)).fetchone()
    return row["team_id"] if row else None


# What each task dict says about its thread: how many posts, the newest,
# the owner's latest ping for an update, and the holder's latest post (the
# holder is the assignee, else the team's queen: whom the thread reaches).
# A teammate's post is not the holder's answer, so it does not count.
THREAD_FIELDS = ("comment_count", "last_comment_at", "last_ping_at", "last_reply_at")
_NO_THREAD = (0, None, None, None)


def _thread_stats(conn: sqlite3.Connection, task_id: int | None = None) -> dict[int, tuple]:
    """THREAD_FIELDS by task id, for one task or all, in one query."""
    where, args = ("WHERE c.task_id=?", (task_id,)) if task_id is not None else ("", ())
    return {r[0]: tuple(r[1:]) for r in conn.execute(
        "SELECT c.task_id, COUNT(*), MAX(c.created_at), "
        "MAX(CASE WHEN c.kind='ping' THEN c.created_at END), "
        "MAX(CASE WHEN c.author = COALESCE(NULLIF(t.assignee, ''), tm.queen) THEN c.created_at END) "
        "FROM task_comments c JOIN tasks t ON t.id = c.task_id LEFT JOIN teams tm ON tm.id = t.team_id "
        f"{where} GROUP BY c.task_id", args,
    )}


def get_task(conn: sqlite3.Connection, task_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
    if row is None:
        return None
    task = dict(row)
    task["attachments"] = json.loads(task.get("attachments") or "[]")
    task["depends_on"] = [
        r["depends_on"]
        for r in conn.execute(
            "SELECT depends_on FROM task_deps WHERE task_id=? ORDER BY depends_on",
            (task_id,),
        )
    ]
    task.update(zip(THREAD_FIELDS, _thread_stats(conn, task_id).get(task_id, _NO_THREAD)))
    return task


def list_tasks(conn: sqlite3.Connection) -> list[dict]:
    return _tasks_where(conn, "1", ())


def task_texts(conn: sqlite3.Connection, ids: list[int]) -> list[dict]:
    """Only the fields left out of compact task history."""
    params = ",".join("?" for _ in ids)
    return [dict(r) for r in conn.execute(
        f"SELECT id, updated_at, description, note FROM tasks WHERE id IN ({params})", ids
    )]


def board_tasks(conn: sqlite3.Connection, team_id: int, limit: int) -> tuple[list[dict], int]:
    """The board shows every unfinished task and only the most recently closed ones."""
    done = conn.execute(
        "SELECT COUNT(*) FROM tasks WHERE team_id=? AND status='done'", (team_id,)
    ).fetchone()[0]
    rows = _tasks_where(conn, """team_id=? AND (status!='done' OR id IN (
        SELECT id FROM tasks WHERE team_id=? AND status='done'
        ORDER BY updated_at DESC, id DESC LIMIT ?))""", (team_id, team_id, limit))
    return rows, done


def current_tasks(conn: sqlite3.Connection, done_since: float, min_done: int) -> list[dict]:
    """Every unfinished task, plus the done ones a live view still needs.

    Done tasks are kept when they closed after `done_since`, when they are
    among the newest `min_done` closed, or when an unfinished task depends on
    them (the board shows a dependency as blocking unless it is done). Older
    done tasks are history: GET /tasks has them all.
    """
    return _tasks_where(
        conn,
        "status != 'done' OR updated_at >= ?"
        " OR id IN (SELECT id FROM tasks WHERE status = 'done' ORDER BY updated_at DESC LIMIT ?)"
        " OR id IN (SELECT d.depends_on FROM task_deps d JOIN tasks t ON t.id = d.task_id"
        " WHERE t.status != 'done')",
        (done_since, min_done),
    )


def task_ids(conn: sqlite3.Connection) -> list[int]:
    """Every task id, ascending."""
    return [r[0] for r in conn.execute("SELECT id FROM tasks ORDER BY id")]


def task_counts(conn: sqlite3.Connection) -> dict[str, int]:
    """Tasks per status, over every task."""
    return {r[0]: r[1] for r in conn.execute("SELECT status, COUNT(*) FROM tasks GROUP BY status")}


def _tasks_where(conn: sqlite3.Connection, where: str, args: tuple) -> list[dict]:
    deps: dict[int, list[int]] = {}
    for r in conn.execute("SELECT task_id, depends_on FROM task_deps ORDER BY depends_on"):
        deps.setdefault(r["task_id"], []).append(r["depends_on"])
    threads = _thread_stats(conn)
    rows = conn.execute(f"SELECT * FROM tasks WHERE {where} ORDER BY id DESC", args).fetchall()
    tasks = []
    for row in rows:
        task = dict(row)
        task["attachments"] = json.loads(task.get("attachments") or "[]")
        task["depends_on"] = deps.get(task["id"], [])
        task.update(zip(THREAD_FIELDS, threads.get(task["id"], _NO_THREAD)))
        tasks.append(task)
    return tasks


def _validate_task_deps(
    conn: sqlite3.Connection, task_id: int, depends_on: list[int]
) -> list[int]:
    """Validate the next dependency graph without writing it."""
    unique = sorted(set(depends_on))
    for dep in unique:
        if dep == task_id:
            raise ValueError("a task cannot depend on itself")
        if conn.execute("SELECT 1 FROM tasks WHERE id=?", (dep,)).fetchone() is None:
            raise ValueError(f"unknown dependency: #{dep}")
    edges: dict[int, list[int]] = {}
    for r in conn.execute("SELECT task_id, depends_on FROM task_deps"):
        edges.setdefault(r["task_id"], []).append(r["depends_on"])
    edges[task_id] = unique
    seen, stack = set(), [task_id]
    while stack:
        node = stack.pop()
        for dep in edges.get(node, []):
            if dep == task_id:
                raise ValueError("dependency cycle")
            if dep not in seen:
                seen.add(dep)
                stack.append(dep)
    return unique


class TaskNoteRequired(ValueError):
    """The next task state would be done without its verification note."""


@_writes
def update_task(
    conn: sqlite3.Connection,
    task_id: int,
    status: str | None = None,
    title: str | None = None,
    description: str | None | object = _UNSET,
    assignee: str | None | object = _UNSET,
    worktree: str | None | object = _UNSET,
    team_id: int | None | object = _UNSET,
    note: str | None | object = _UNSET,
    worktree_node: str | None | object = _UNSET,
    depends_on: list[int] | object = _UNSET,
) -> dict | None:
    """Validate and commit the full task aggregate against one database snapshot."""
    conn.execute("BEGIN IMMEDIATE")
    task = get_task(conn, task_id)
    if task is None:
        return None
    if status is not None:
        if status not in TASK_STATUSES:
            raise ValueError(f"invalid status: {status}")
        task["status"] = status
    if title is not None:
        task["title"] = title
    if description is not _UNSET:
        task["description"] = description
    # team_id is the team whose board the task is on; assignee is who works
    # it. They are independent: handing a team's task to a member keeps it on
    # the team. A task with no team takes its assignee's team at assignment,
    # so later member moves and renames leave it where it is.
    if assignee is not _UNSET:
        task["assignee"] = assignee
    if team_id is not _UNSET:
        task["team_id"] = team_id
    elif assignee is not _UNSET and task["team_id"] is None:
        task["team_id"] = _team_of(conn, assignee)
    if worktree is not _UNSET:
        task["worktree"] = worktree
    # A path only means something on the machine it is on; the two are set
    # and cleared together.
    if worktree_node is not _UNSET:
        task["worktree_node"] = worktree_node
    if task["worktree"] is None:
        task["worktree_node"] = None
    if note is not _UNSET:
        task["note"] = note
    if task["status"] == "done" and not (task["note"] or "").strip():
        raise TaskNoteRequired("a task needs a note before it can be closed")
    deps = _validate_task_deps(conn, task_id, depends_on) if depends_on is not _UNSET else None
    conn.execute(
        "UPDATE tasks SET status=?, title=?, description=?, assignee=?, team_id=?, worktree=?, "
        "worktree_node=?, note=?, updated_at=? WHERE id=?",
        (
            task["status"],
            task["title"],
            task["description"],
            task["assignee"],
            task["team_id"],
            task["worktree"],
            task["worktree_node"],
            task["note"],
            time.time(),
            task_id,
        ),
    )
    if deps is not None:
        conn.execute("DELETE FROM task_deps WHERE task_id=?", (task_id,))
        conn.executemany("INSERT INTO task_deps(task_id, depends_on) VALUES(?,?)",
                         [(task_id, dep) for dep in deps])
    if status == "done":
        decisions.task_ended(conn, task_id)
    return get_task(conn, task_id)


def _comment(row: sqlite3.Row) -> dict:
    comment = dict(row)
    del comment["client_id"]
    comment["attachments"] = json.loads(comment.get("attachments") or "[]")
    comment["readers"] = json.loads(comment.get("readers") or "null")
    return comment


# Who an owner's comment can go to, by kind (see comment_readers).
READER_KINDS = ("assignee", "queen", "assignee_queen", "thread", "team", "nobody", "author")


class CommentMismatch(Exception):
    """A client id seen before, with another comment."""


class NoSuchComment(Exception):
    """A reply to a comment that this task does not have."""


@_writes
def add_task_comment(
    conn: sqlite3.Connection,
    task_id: int,
    author: str,
    body: str,
    attachments: list[str] | None = None,
    kind: str = "comment",
    to: str = "nobody",
    client_id: str | None = None,
    reply_to: int | None = None,
) -> dict | None:
    """Add a post to a task's thread. None when there is no such task.

    `to` is one of READER_KINDS. The agents it means are worked out in the
    insert's transaction, so a concurrent reassignment or delete cannot send
    the post to someone else, and are stored with it as `readers`. A post
    whose `client_id` is known returns the stored one, with the readers it had
    then; raises CommentMismatch when that one is a different comment.
    `reply_to` is a comment of the same task, else NoSuchComment; "author" is
    the agent that wrote it, or the assignee when no such agent is registered.
    """
    conn.execute("BEGIN IMMEDIATE")
    if client_id:
        row = conn.execute(
            "SELECT * FROM task_comments WHERE author=? AND client_id=?", (author, client_id)).fetchone()
        if row is not None:
            earlier = _comment(row)
            if (earlier["task_id"], earlier["body"], earlier["attachments"], earlier["reply_to"]) != (
                    task_id, body, attachments or [], reply_to):
                raise CommentMismatch(client_id)
            return earlier
    readers = comment_readers(conn, task_id)
    if readers is None:
        return None
    original = reply_to and conn.execute(
        "SELECT author FROM task_comments WHERE id=? AND task_id=?", (reply_to, task_id)).fetchone()
    if reply_to and original is None:
        raise NoSuchComment(reply_to)
    # The thread's agents are its registered authors.
    readers["author"] = ([original["author"]] if original and original["author"] in readers["thread"]
                         else readers["assignee"])
    if author == "owner" and kind == "comment":
        decisions.task_comment(conn, task_id)
    return _insert_comment(conn, task_id, author, body, attachments, kind, readers[to], client_id, reply_to)


def comment_readers(conn: sqlite3.Connection, task_id: int) -> dict[str, list[str]] | None:
    """The agents each of READER_KINDS stands for on this task, the one its
    thread reaches first; "author" is left to the reply. None with no such task.
    The queen is the one of the task's team, or of the assignee's team when the
    task has none."""
    task = _thread_target(conn, task_id)
    if task is None:
        return None
    first = [task["reader"]] if task["reader"] else []

    def registered(sql: str, *args) -> list[str]:
        # Only agents that are registered now: a retired one is under its archive name.
        return [r[0] for r in conn.execute(sql, args) if r[0] not in first]

    queen = [r[0] for r in conn.execute(
        "SELECT q.user_id FROM tasks t LEFT JOIN recipients a ON a.user_id = t.assignee "
        "JOIN teams tm ON tm.id = COALESCE(t.team_id, a.team_id) "
        "JOIN recipients q ON q.user_id = tm.queen AND NOT q.reserved WHERE t.id=?", (task_id,))]
    return {
        "assignee": first,
        "queen": queen,
        "assignee_queen": first + [q for q in queen if q not in first],
        "thread": first + registered(
            "SELECT c.author FROM task_comments c JOIN recipients r ON r.user_id = c.author AND NOT r.reserved "
            "WHERE c.task_id=? GROUP BY c.author ORDER BY MIN(c.id)", task_id),
        "team": first + registered(
            "SELECT r.user_id FROM recipients r JOIN tasks t ON t.team_id = r.team_id "
            "WHERE t.id=? AND NOT r.reserved ORDER BY r.user_id", task_id),
        "nobody": [],
    }


def _thread_target(conn: sqlite3.Connection, task_id: int) -> sqlite3.Row | None:
    """A task's status, the reader its thread reaches (the assignee, else
    the team's queen) and its latest ping, or None with no such task."""
    return conn.execute(
        "SELECT t.status, COALESCE(NULLIF(t.assignee, ''), tm.queen) AS reader, "
        "(SELECT MAX(created_at) FROM task_comments c WHERE c.task_id = t.id AND c.kind = 'ping') AS last_ping_at "
        "FROM tasks t LEFT JOIN teams tm ON tm.id = t.team_id WHERE t.id=?", (task_id,),
    ).fetchone()


def _insert_comment(conn, task_id, author, body, attachments, kind, readers, client_id=None, reply_to=None) -> dict:
    cur = conn.execute(
        "INSERT INTO task_comments(task_id, author, body, created_at, attachments, kind, readers, client_id, reply_to) "
        "VALUES(?,?,?,?,?,?,?,?,?)",
        (task_id, author, body, time.time(), json.dumps(attachments or []), kind, json.dumps(readers), client_id, reply_to),
    )
    return _comment(conn.execute("SELECT * FROM task_comments WHERE id=?", (cur.lastrowid,)).fetchone())


class PingRefused(Exception):
    """Why add_task_ping stored nothing: 'unknown task', 'changed' (the task
    is no longer picked up, or reaches someone else), or 'recent', with the
    latest ping's time."""

    def __init__(self, reason: str, last_ping_at: float | None = None):
        super().__init__(reason)
        self.reason, self.last_ping_at = reason, last_ping_at


@_writes
def add_task_ping(
    conn: sqlite3.Connection, task_id: int, author: str, body: str, reader: str, interval: float,
) -> dict:
    """Store the owner's ping for an update, if the task still stands as the
    caller found it: picked up, reaching `reader`, and not pinged within
    `interval` seconds. All three are read in the insert's transaction, so a
    concurrent edit, or a ping from another process on the same database,
    cannot slip between the check and the write. Raises PingRefused.
    """
    conn.execute("BEGIN IMMEDIATE")
    row = _thread_target(conn, task_id)
    if row is None:
        raise PingRefused("unknown task")
    if row["status"] != "picked_up" or not row["reader"] or row["reader"] != reader:
        raise PingRefused("changed")
    if row["last_ping_at"] is not None and time.time() - row["last_ping_at"] < interval:
        raise PingRefused("recent", row["last_ping_at"])
    return _insert_comment(conn, task_id, author, body, None, "ping", [reader])


# As much of a quoted comment as the quote can show.
QUOTED_LENGTH = 300


@_reads
def task_thread(
    conn: sqlite3.Connection,
    task_id: int,
    limit: int | None = None,
    *,
    before: int | None = None,
    after: int | None = None,
    around: int | None = None,
    seen: int | None = None,
) -> dict | None:
    """A task's thread, or a part of it, oldest first. None with no such task.

    With no `limit` it is the whole thread. With one it is the newest
    `limit` comments, those just `before` or just `after` a comment id, or
    those `around` a comment. That is the newest part again when the comment
    is in it, or is not in this thread. With a limit of 0 there are only the
    counts.

    `before` and `after` in the answer count the comments on each side of the
    part, `newest` is the thread's last comment, `quoted` has the start of each
    comment that is answered in the part but not in it, and `first_new` is the
    first one after `seen` that is not the owner's.
    """
    readers = comment_readers(conn, task_id)
    if readers is None:
        return None

    def read(where: str = "", *args, order: str = "", limit: int | None = None) -> list[dict]:
        return [_comment(r) for r in conn.execute(
            f"SELECT * FROM task_comments WHERE task_id=? {where} ORDER BY id {order} LIMIT ?",
            (task_id, *args, -1 if limit is None else limit))]

    def count(where: str, *args) -> int:
        return conn.execute(f"SELECT COUNT(*) FROM task_comments WHERE task_id=? {where}", (task_id, *args)).fetchone()[0]

    if limit is not None and around is not None:
        known = conn.execute("SELECT 1 FROM task_comments WHERE id=? AND task_id=?", (around, task_id)).fetchone()
        if known and count("AND id>=?", around) > limit:
            earlier = read("AND id<?", around, order="DESC", limit=limit // 2)
            after = earlier[-1]["id"] - 1 if earlier else around - 1
    if after is not None:
        part = read("AND id>?", after, limit=limit)
    elif limit is None:
        part = read()
    else:
        part = read("AND id<?" if before is not None else "", *([before] if before is not None else []),
                    order="DESC", limit=limit)[::-1]
    # An empty part lies where it was asked for.
    if part:
        sides = count("AND id<?", part[0]["id"]), count("AND id>?", part[-1]["id"])
    elif after is not None:
        sides = count("AND id<=?", after), count("AND id>?", after)
    else:
        sides = (count("AND id<?", before), count("AND id>=?", before)) if before is not None else (count(""), 0)
    answered = {c["reply_to"] for c in part if c["reply_to"]} - {c["id"] for c in part}
    newest = conn.execute(
        "SELECT id, created_at FROM task_comments WHERE task_id=? ORDER BY id DESC LIMIT 1", (task_id,)).fetchone()
    first_new = seen is not None and conn.execute(
        "SELECT id FROM task_comments WHERE task_id=? AND id>? AND author<>'owner' ORDER BY id LIMIT 1",
        (task_id, seen)).fetchone()
    return {
        "comments": part,
        "before": sides[0],
        "after": sides[1],
        "newest": dict(newest) if newest else None,
        "first_new": first_new["id"] if first_new else None,
        "quoted": [dict(r) for r in conn.execute(
            f"SELECT id, author, substr(body, 1, {QUOTED_LENGTH}) AS body FROM task_comments "
            f"WHERE task_id=? AND id IN ({','.join('?' * len(answered))})", (task_id, *answered))] if answered else [],
        "last_ping_at": _thread_target(conn, task_id)["last_ping_at"],
        "readers": readers,
    }


def task_comment(conn: sqlite3.Connection, comment_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM task_comments WHERE id=?", (comment_id,)).fetchone()
    return _comment(row) if row else None
