"""Registered agents: registration, lookup, renaming and retirement."""

from __future__ import annotations

import json
import secrets
import sqlite3
import time
from datetime import datetime, timezone

from .. import names
from . import decisions
from .connection import _writes
from .supervisor import SUPERVISOR_KEY, _supervisor_row


def _drop_recipient(conn: sqlite3.Connection, user_id: str) -> bool:
    """Delete a registration and the roles that name it. No commit.

    The handle is a bare string in `teams.queen` and the supervisor record,
    so a row deleted alone leaves both pointing at an agent that is gone.
    """
    cur = conn.execute("DELETE FROM recipients WHERE user_id=?", (user_id,))
    # It would hold the messages of the next agent with this handle.
    conn.execute("DELETE FROM launches WHERE user_id=?", (user_id,))
    conn.execute("UPDATE teams SET queen=NULL WHERE queen=?", (user_id,))
    conn.execute("DELETE FROM summaries WHERE user_id=?", (user_id,))
    conn.execute("DELETE FROM pane_sightings WHERE user_id=?", (user_id,))
    conn.execute("DELETE FROM blockages WHERE user_id=?", (user_id,))
    if _supervisor_row(conn).get("user_id") == user_id:
        conn.execute("DELETE FROM meta WHERE key=?", (SUPERVISOR_KEY,))
    return cur.rowcount > 0


@_writes
def register(
    conn: sqlite3.Connection,
    user_id: str,
    tmux_pane: str,
    agent_id: str | None = None,
    model: str | None = None,
    flavor: str | None = None,
    instructions: str | None = None,
    message_prefix: str | None = None,
    submit_key: str | None = None,
    tmux_server: str | None = None,
    pane_label: str | None = None,
    node: str | None = None,
    lineage: str | None = None,
    harness_process: str | None = None,
    ended_launch: str | None = None,
) -> None:
    """Record an agent in its pane. `lineage` starts a new lineage for the
    handle (held messages sent to the old one are not typed into it); None
    keeps the current one, or starts one for a new handle. A new lineage
    that names no session gets none: the stored one is the earlier agent's.
    `ended_launch` is the token of a launch that is proven to be over without
    registering: it would hold this agent's messages for a harness that never
    comes."""
    if agent_id and displaced(conn, agent_id) not in (None, user_id):
        agent_id = None  # another agent may get it back; this one names it again when it next registers
    if ended_launch:
        conn.execute("DELETE FROM launches WHERE token=? AND state='launching'", (ended_launch,))
    # One agent per pane. A row holding the same id under an earlier tmux
    # server is a different pane, so it stays (offline) with its history.
    evicted = conn.execute(
        "SELECT user_id FROM recipients WHERE user_id<>? AND "
        "((node IS ? AND tmux_pane=? AND tmux_server IS ?) OR (? IS NOT NULL AND agent_id=?))",
        (user_id, node, tmux_pane, tmux_server, agent_id or None, agent_id),
    ).fetchall()
    for row in evicted:
        _drop_recipient(conn, row["user_id"])
    conn.execute(
        "INSERT INTO recipients("
        "user_id, tmux_pane, agent_id, model, flavor, instructions, message_prefix, submit_key, registered_at, "
        "tmux_server, pane_label, node, lineage, harness_process"
        ") VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) "
        "ON CONFLICT(user_id) DO UPDATE SET "
        "tmux_pane=excluded.tmux_pane, "
        "tmux_server=excluded.tmux_server, "
        "pane_label=excluded.pane_label, "
        "node=COALESCE(excluded.node, recipients.node), "
        # A new lineage, or another harness: the old session id is not its session.
        "agent_id=CASE WHEN ? IS NOT NULL "
        "OR (excluded.flavor IS NOT NULL AND excluded.flavor IS NOT recipients.flavor) "
        "THEN excluded.agent_id ELSE COALESCE(excluded.agent_id, recipients.agent_id) END, "
        "model=CASE WHEN excluded.flavor IS NOT NULL AND excluded.flavor IS NOT recipients.flavor "
        "THEN excluded.model ELSE COALESCE(excluded.model, recipients.model) END, "
        # Another harness, or another session of it: the old level is not its level.
        "effort=CASE WHEN (excluded.flavor IS NOT NULL AND excluded.flavor IS NOT recipients.flavor) "
        "OR (excluded.agent_id IS NOT NULL AND excluded.agent_id IS NOT recipients.agent_id "
        "AND recipients.agent_id IS NOT NULL) THEN NULL ELSE recipients.effort END, "
        "effort_pinned=CASE WHEN (excluded.flavor IS NOT NULL AND excluded.flavor IS NOT recipients.flavor) "
        "OR (excluded.agent_id IS NOT NULL AND excluded.agent_id IS NOT recipients.agent_id "
        "AND recipients.agent_id IS NOT NULL) THEN 0 ELSE recipients.effort_pinned END, "
        "flavor=COALESCE(excluded.flavor, recipients.flavor), "
        "instructions=COALESCE(excluded.instructions, recipients.instructions), "
        "message_prefix=COALESCE(excluded.message_prefix, recipients.message_prefix), "
        "submit_key=COALESCE(excluded.submit_key, recipients.submit_key), "
        "registered_at=excluded.registered_at, "
        "harness_process=excluded.harness_process, "
        "lineage=CASE WHEN ? IS NOT NULL THEN excluded.lineage ELSE recipients.lineage END",
        (
            user_id,
            tmux_pane,
            agent_id,
            model,
            flavor,
            instructions,
            message_prefix,
            submit_key,
            time.time(),
            tmux_server,
            pane_label,
            node,
            lineage or secrets.token_hex(8),
            harness_process,
            lineage,
            lineage,
        ),
    )


# A launch whose switch can be undone: its harness has not registered, or it
# did and the agent has no session id, so it can neither be resumed nor
# switched. Whatever gives the agent one ends this, and so does a new
# lineage: the session from before the switch is not that agent's.
WAY_BACK = ("(source IS NOT NULL AND EXISTS (SELECT 1 FROM recipients AS now WHERE now.user_id=launches.user_id "
            "AND now.lineage IS launches.source_lineage "
            "AND (launches.state='launching' OR COALESCE(now.agent_id, '')='')))")


def displaced(conn: sqlite3.Connection, agent_id: str) -> str | None:
    """The agent that gave up this session to go back to the one before a
    failed switch, while it is not known whether that starts
    (held.begin_return)."""
    row = conn.execute("SELECT user_id FROM launches WHERE json_extract(prior, '$.session.agent_id')=?",
                       (agent_id,)).fetchone()
    return row["user_id"] if row else None


@_writes
def add_stopped(conn: sqlite3.Connection, user_id: str, *, agent_id: str, flavor: str, model: str | None,
                submit_key: str, cwd: str | None, node: str) -> bool:
    """A new, stopped agent for a session that has none. Unlike `register`
    it never replaces or removes a row. False, and nothing is written, when
    the handle was ever used, or the session has an agent, was retired, or is
    either session of a switch that can still be undone (or displaced).

    Its pane is a placeholder: tmux reads "%..." as a pane id, never as the
    name of a session or window, so it stands for no other pane."""
    if user_id in names.used(conn) or displaced(conn, agent_id):
        return False
    return conn.execute(
        "INSERT INTO recipients(user_id, tmux_pane, pane_label, agent_id, flavor, model, submit_key, cwd, node, "
        "registered_at, lineage) SELECT ?,?,?,?,?,?,?,?,?,?,? "
        "WHERE NOT EXISTS (SELECT 1 FROM recipients WHERE agent_id=? OR user_id=?) "
        "AND NOT EXISTS (SELECT 1 FROM retired_agents WHERE agent_id=?) "
        "AND NOT EXISTS (SELECT 1 FROM launches WHERE (state='launching' AND expected_session=?) "
        f"OR ({WAY_BACK} AND json_extract(source, '$.agent_id')=?))",
        (user_id, f"%restored-{user_id}", "no pane yet", agent_id, flavor, model, submit_key, cwd, node,
         time.time(), secrets.token_hex(8), agent_id, user_id, agent_id, agent_id, agent_id)).rowcount == 1


def name_taken_by_other(
    conn: sqlite3.Connection,
    user_id: str,
    agent_id: str | None,
    node: str,
    tmux_pane: str,
    tmux_server: str | None,
) -> bool:
    """True when `user_id` belongs to an agent other than this one.

    Identity is the agent_id when we have one, else the pane on its node
    under the tmux server that issued it, matching how `register` resolves
    an existing handle.
    """
    row = conn.execute(
        "SELECT agent_id, node, tmux_pane, tmux_server FROM recipients WHERE user_id=?",
        (user_id,),
    ).fetchone()
    if row is None:
        return False
    if agent_id and row["agent_id"]:
        return row["agent_id"] != agent_id
    return (
        row["node"] != node
        or row["tmux_pane"] != tmux_pane
        or row["tmux_server"] != tmux_server
    )


@_writes
def rename_recipient(conn: sqlite3.Connection, old_id: str, new_id: str) -> None:
    """Move a handle, carrying its message history, tasks and team role along.

    The handle is a bare string in several tables rather than a foreign key, so
    every reference is rewritten in one transaction.
    """
    if old_id == new_id:
        return
    conn.execute(
        "UPDATE recipients SET user_id=? WHERE user_id=?", (new_id, old_id)
    )
    decisions.renamed(conn, old_id, new_id)
    # The destination may have earlier history with the same sender-scoped
    # retry key. Keep both messages, as for board posts below.
    conn.execute(
        "UPDATE messages SET client_id=NULL WHERE sender=? AND client_id IN "
        "(SELECT client_id FROM messages WHERE sender=? AND client_id IS NOT NULL)", (old_id, new_id),
    )
    conn.execute("UPDATE messages SET sender=? WHERE sender=?", (new_id, old_id))
    conn.execute(
        "UPDATE messages SET recipient=? WHERE recipient=?", (new_id, old_id)
    )
    conn.execute("UPDATE tasks SET assignee=? WHERE assignee=?", (new_id, old_id))
    conn.execute("UPDATE teams SET queen=? WHERE queen=?", (new_id, old_id))
    conn.execute("UPDATE summaries SET user_id=? WHERE user_id=?", (new_id, old_id))
    conn.execute("UPDATE OR REPLACE pane_sightings SET user_id=? WHERE user_id=?", (new_id, old_id))
    conn.execute("UPDATE OR REPLACE blockages SET user_id=? WHERE user_id=?", (new_id, old_id))
    conn.execute("UPDATE idle_compactions SET user_id=? WHERE user_id=?", (new_id, old_id))
    conn.execute("UPDATE OR REPLACE launches SET user_id=? WHERE user_id=?", (new_id, old_id))
    supervisor = _supervisor_row(conn)
    if supervisor.get("user_id") == old_id:
        supervisor["user_id"] = new_id
        conn.execute(
            "UPDATE meta SET value=? WHERE key=?", (json.dumps(supervisor), SUPERVISOR_KEY)
        )

    # Two historical handles can have used the same sender-scoped retry key.
    # Keep both posts when renaming into that history.
    conn.execute(
        "UPDATE board_posts SET client_id=NULL WHERE author=? AND client_id IN "
        "(SELECT client_id FROM board_posts WHERE author=?)", (old_id, new_id),
    )
    conn.execute("UPDATE board_posts SET author=? WHERE author=?", (new_id, old_id))
    conn.execute("UPDATE task_comments SET author=? WHERE author=?", (new_id, old_id))
    conn.execute(
        "INSERT INTO board_reads SELECT ?,team_id,last_read_id,last_hinted_id FROM board_reads "
        "WHERE user_id=? ON CONFLICT(user_id,team_id) DO UPDATE SET "
        "last_read_id=MAX(board_reads.last_read_id,excluded.last_read_id), "
        "last_hinted_id=MAX(board_reads.last_hinted_id,excluded.last_hinted_id)",
        (new_id, old_id),
    )
    conn.execute("DELETE FROM board_reads WHERE user_id=?", (old_id,))


def lookup_user_by_pane(
    conn: sqlite3.Connection, node: str, tmux_pane: str, tmux_server: str | None = None
) -> str | None:
    """The agent bound to this pane id under this tmux server on this node."""
    row = identity_at_pane(conn, node, tmux_pane, tmux_server)
    return row["user_id"] if row else None


def identity_at_pane(conn: sqlite3.Connection, node: str, tmux_pane: str, tmux_server: str | None) -> dict | None:
    """The handle, lineage and session registered in this pane, from one
    read: with two, another agent could take the handle in between."""
    row = conn.execute(
        "SELECT user_id, lineage, agent_id FROM recipients WHERE node=? AND tmux_pane=? AND tmux_server IS ?",
        (node, tmux_pane, tmux_server),
    ).fetchone()
    return dict(row) if row else None


def lookup_user_by_restored_label(
    conn: sqlite3.Connection,
    node: str,
    pane_label: str,
    flavor: str | None,
    tmux_server: str,
) -> str | None:
    """An agent from an earlier tmux server that sat at this same position.

    After a tmux restart that restores the layout (e.g. tmux-resurrect), pane
    ids start over but positions come back, so a harness re-registering from
    its old position gets its identity back. Only rows from another server
    qualify, never ones bound in the running server.
    """
    row = conn.execute(
        "SELECT user_id FROM recipients WHERE node=? AND pane_label=? AND flavor IS ? "
        "AND tmux_server IS NOT NULL AND tmux_server<>? "
        "ORDER BY registered_at DESC LIMIT 1",
        (node, pane_label, flavor, tmux_server),
    ).fetchone()
    return row["user_id"] if row else None


def lookup_user_by_agent_id(
    conn: sqlite3.Connection, agent_id: str, node: str | None = None
) -> str | None:
    """The agent with this harness session id, on `node` when one is given.

    A session id is only meaningful on the machine whose harness issued it,
    so callers pass the node they are speaking for (a node token may only
    speak for its own); an id held on another node is not this agent.
    """
    if node is None:
        row = conn.execute(
            "SELECT user_id FROM recipients WHERE agent_id=?", (agent_id,)
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT user_id FROM recipients WHERE agent_id=? AND node=?", (agent_id, node)
        ).fetchone()
    return row["user_id"] if row else None


@_writes
def adopt_agent_id(
    conn: sqlite3.Connection, user_id: str, agent_id: str, *,
    node: str, tmux_pane: str, tmux_server: str | None, replacing: str | None = None,
) -> bool:
    """Record a session id on a registration that has none, or, with
    `replacing`, swap that id for this one (see Hub.resolve_caller).
    One statement, so it can't half-happen: it only applies while the row
    still holds the expected id (empty, or `replacing`) and no row holds
    this id, nor may get it back (displaced). True when this call recorded it."""
    if displaced(conn, agent_id) not in (None, user_id):
        return False
    held = "agent_id=?" if replacing else "(agent_id IS NULL OR agent_id='')"
    cur = conn.execute(
        "UPDATE recipients SET agent_id=? WHERE user_id=? "
        "AND node=? AND tmux_pane=? AND tmux_server IS ? AND reserved=0 "
        f"AND {held} "
        "AND NOT EXISTS (SELECT 1 FROM recipients WHERE agent_id=?)",
        (agent_id, user_id, node, tmux_pane, tmux_server, *([replacing] if replacing else []), agent_id),
    )
    return cur.rowcount == 1


def get_recipient(conn: sqlite3.Connection, user_id: str) -> dict | None:
    row = conn.execute(
        "SELECT user_id, tmux_pane, tmux_server, pane_label, node, reserved, agent_id, model, effort, effort_pinned, flavor, instructions, message_prefix, submit_key, team_id, owner_note, cwd, registered_at, lineage, harness_process "
        "FROM recipients WHERE user_id=?",
        (user_id,),
    ).fetchone()
    return dict(row) if row else None


def list_recipients(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        "SELECT user_id, tmux_pane, tmux_server, pane_label, node, reserved, agent_id, model, effort, effort_pinned, flavor, instructions, message_prefix, submit_key, team_id, owner_note, cwd, registered_at, lineage, harness_process "
        "FROM recipients ORDER BY user_id"
    ).fetchall()
    return [dict(r) for r in rows]


@_writes
def delete_recipient(conn: sqlite3.Connection, expected: dict) -> bool:
    """Remove a registration, only while it is still the `expected` row."""
    return get_recipient(conn, expected["user_id"]) == expected and _drop_recipient(conn, expected["user_id"])


def retired_agents(conn: sqlite3.Connection) -> list[dict]:
    return [dict(row) for row in conn.execute("SELECT * FROM retired_agents ORDER BY archive_id")]


def is_retired(conn: sqlite3.Connection, *, archive_id: str | None = None,
               agent_id: str | None = None) -> bool:
    return conn.execute(
        "SELECT 1 FROM retired_agents WHERE archive_id=? OR agent_id=? LIMIT 1",
        (archive_id, agent_id),
    ).fetchone() is not None


def was_retired(conn: sqlite3.Connection, original_id: str) -> bool:
    return conn.execute(
        "SELECT 1 FROM retired_agents WHERE original_id=? LIMIT 1", (original_id,)
    ).fetchone() is not None


@_writes
def retire_recipient(conn: sqlite3.Connection, expected: dict) -> dict | None:
    """Archive one registration in a single transaction after its pane stops."""
    user = expected["user_id"]
    if get_recipient(conn, user) != expected:
        return None
    now = time.time()
    day = datetime.fromtimestamp(now, timezone.utc).strftime("%Y%m%d")
    taken = names.used(conn)
    number = 1
    while True:
        # An archive starting with the old handle would reserve the bare
        # pool name through names.pick's legacy suffix rule.
        prefix = f"retired-{day}-"
        suffix = f"-{number}" if number > 1 else ""
        archive = names.normalize_requested(prefix + user[:48 - len(prefix) - len(suffix)] + suffix)
        if archive not in taken:
            break
        number += 1

    tasks = [dict(row) for row in conn.execute(
        "SELECT id, title, status FROM tasks WHERE assignee=? AND status!='done' ORDER BY id",
        (user,),
    )]
    conn.execute("UPDATE teams SET queen=NULL WHERE queen=?", (user,))
    if _supervisor_row(conn).get("user_id") == user:
        conn.execute("DELETE FROM meta WHERE key=?", (SUPERVISOR_KEY,))
    conn.execute(
        """UPDATE tasks SET assignee=NULL, status='open', updated_at=?
           WHERE assignee=? AND status!='done'""",
        (now, user),
    )
    # Keep message IDs, which are also the keys for pins and replies.
    rename_recipient(conn, user, archive)
    conn.execute("DELETE FROM recipients WHERE user_id=?", (archive,))
    conn.execute("DELETE FROM pane_sightings WHERE user_id=?", (archive,))
    conn.execute("DELETE FROM blockages WHERE user_id=?", (archive,))
    conn.execute(
        "INSERT INTO retired_agents VALUES (?, ?, ?, ?)",
        (archive, user, expected.get("agent_id"), now),
    )
    return {"archive_id": archive, "retired_at": now, "reopened_tasks": tasks}


@_writes
def set_cwd(conn: sqlite3.Connection, user_id: str, cwd: str) -> None:
    conn.execute("UPDATE recipients SET cwd=? WHERE user_id=?", (cwd, user_id))


# What makes a row this session of this harness.
SESSION_FIELDS = ("flavor", "agent_id", "model", "effort", "effort_pinned", "submit_key")


@_writes
def set_session(conn: sqlite3.Connection, user_id: str, session: dict) -> None:
    """Make the agent the one in `session` (SESSION_FIELDS), whatever ran last."""
    conn.execute(f"UPDATE recipients SET {', '.join(f'{k}=?' for k in SESSION_FIELDS)}, harness_process=NULL, "
                 "registered_at=? WHERE user_id=?", (*(session[k] for k in SESSION_FIELDS), time.time(), user_id))


@_writes
def record_harness_switch(conn: sqlite3.Connection, source: dict, flavor: str, agent_id: str | None,
                          model: str | None, submit_key: str) -> bool:
    """Replace session-specific fields together. A target that already
    registered keeps what it said; what it left out is filled in. False
    (and nothing written) when the row is neither the source nor the target."""
    row = conn.execute("SELECT * FROM recipients WHERE user_id=?", (source["user_id"],)).fetchone()
    if row is None or any(row[k] != source[k] for k in ("node", "tmux_pane", "tmux_server")):
        return False
    if (row["flavor"], row["agent_id"]) == (source["flavor"], source["agent_id"]):
        conn.execute(
            "UPDATE recipients SET flavor=?, agent_id=?, model=?, effort=NULL, effort_pinned=0, submit_key=?, "
            "registered_at=?, harness_process=NULL WHERE user_id=?",
            (flavor, agent_id, model, submit_key, time.time(), source["user_id"]))
        return True
    if row["flavor"] == flavor and (agent_id is None or row["agent_id"] in (None, agent_id)):
        conn.execute("UPDATE recipients SET agent_id=COALESCE(agent_id, ?), model=COALESCE(model, ?) WHERE user_id=?",
                     (agent_id, model, source["user_id"]))
        return True
    return False


@_writes
def record_observed_model(conn: sqlite3.Connection, row: dict, model: str) -> None:
    """Only apply a screen observation while its registration and label still match."""
    conn.execute(
        "UPDATE recipients SET model=? WHERE user_id=? AND flavor IS ? AND agent_id IS ? AND model IS ?",
        (model, row["user_id"], row["flavor"], row["agent_id"], row["model"]),
    )


@_writes
def record_observed_effort(conn: sqlite3.Connection, row: dict, effort: str, pinned: bool | None = None) -> None:
    """Store the level an agent's screen or session log shows, while its
    registration still matches. `pinned` None leaves the pin as it is."""
    conn.execute(
        "UPDATE recipients SET effort=?, effort_pinned=COALESCE(?, effort_pinned) "
        "WHERE user_id=? AND flavor IS ? AND agent_id IS ?",
        (effort, None if pinned is None else int(pinned), row["user_id"], row["flavor"], row["agent_id"]),
    )


@_writes
def set_recipient_effort(conn: sqlite3.Connection, user_id: str, effort: str | None, pinned: bool) -> None:
    """Record the level Buzz set for an agent (pinned), or read after a model change."""
    conn.execute("UPDATE recipients SET effort=?, effort_pinned=? WHERE user_id=?",
                 (effort, int(pinned and effort is not None), user_id))


@_writes
def set_recipient_model(
    conn: sqlite3.Connection, user_id: str, model: str | None
) -> dict | None:
    """Relabel an agent's model on the dashboard. Never touches the agent itself."""
    cur = conn.execute("UPDATE recipients SET model=? WHERE user_id=?", (model, user_id))
    return get_recipient(conn, user_id) if cur.rowcount else None
