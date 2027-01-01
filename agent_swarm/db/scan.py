"""The brief submits decisions, never messages. Validate and commit a whole scan."""

from __future__ import annotations

import hashlib
import json
import time

from .. import service_credentials
from . import decisions as entries, questions
from .connection import _writes
from .nodes import hash_token

PREFIX = "buzzwait_"
PATH = "/waiting/scan"
BRIEF = "@brief"


class Revoked(Exception):
    pass


class InvalidBatch(Exception):
    pass


@_writes
def credential(conn, digest):
    if digest is None:
        conn.execute("DELETE FROM waiting_token")
    else:
        conn.execute("INSERT OR REPLACE INTO waiting_token(id, digest) VALUES (1, ?)", (digest,))


def authorized(conn, token):
    return token.startswith(PREFIX) and bool(
        conn.execute("SELECT 1 FROM waiting_token WHERE id=1 AND digest=?", (hash_token(token),)).fetchone()
    )


def _progress(conn):
    row = conn.execute("SELECT through,ts FROM waiting_runs ORDER BY rowid DESC LIMIT 1").fetchone()
    return {"cursor": row[0] if row else 0, "last_scan_at": row[1] if row else None}


@_writes
def snapshot(conn, token):
    conn.execute("BEGIN")
    if not authorized(conn, token):
        raise Revoked
    rows = conn.execute(
        "SELECT * FROM waiting_entries WHERE state='open' OR closed_at>=? " "ORDER BY " + entries.ORDER,
        (time.time() - entries.HISTORY,),
    )
    return {**_progress(conn), "items": [entries.item(row) for row in rows]}


# A linked answer to a different question belongs only to that question.
# A reply to a detail with no entry is ambiguous, as in decisions.delivered.
_RELEVANT = """sender='owner' AND recipient=? AND owner_seen IS NOT NULL
    AND status='delivered' AND id>? AND ts>=? AND (reply_to IS NULL OR reply_to=?
    OR NOT EXISTS (SELECT 1 FROM waiting_entries WHERE message_id=messages.reply_to))"""


def _source(conn, mid, through):
    msg = entries.source(conn, mid)
    if not msg or not conn.execute("SELECT 1 FROM recipients WHERE user_id=?", (msg["sender"],)).fetchone():
        raise entries.Conflict("no delivered question from an agent")
    reply = conn.execute(
        "SELECT MAX(id),MAX(rev) FROM messages WHERE " + _RELEVANT, (msg["sender"], mid, msg["ts"], mid)
    ).fetchone()
    if msg["rev"] > through or (reply[1] or 0) > through:
        raise entries.Conflict("source or reply changed since the scan")
    return msg, reply[0]


def _editable(row, version):
    if not row or row["origin"] != "brief" or row["version"] != version or row["owner_reopened"]:
        raise entries.Conflict("need a current brief finding")


def _found(conn, op, through):
    msg, reply = _source(conn, op.message_id, through)
    for task in op.task_ids:
        if not conn.execute("SELECT 1 FROM tasks WHERE id=?", (task,)).fetchone():
            raise entries.Conflict("unknown linked task")
    rows = conn.execute("SELECT * FROM waiting_entries WHERE message_id=?", (op.message_id,)).fetchall()
    existing = next((r for r in rows if r["key"] == op.key), None)
    if existing:
        _editable(existing, op.version)
        if existing["state"] != "open":
            raise entries.Conflict("use still_open to undo the brief's answer")
        conn.execute(
            "UPDATE waiting_entries SET version=version+1,action_needed=?,task_ids=? WHERE id=?",
            (op.action_needed, json.dumps(op.task_ids), existing["id"]),
        )
        return existing["id"]
    if op.version is not None or any(
        r["origin"] != "brief" or r["owner_reopened"] or r["closed_by"] not in (None, BRIEF) for r in rows
    ):
        raise entries.Conflict("new keys blocked for this source")
    if (questions.queen_of(conn, msg["sender"]) and msg["context"] not in questions.ALERTS
            and not questions.answers_owner(conn, msg["sender"], msg["id"])):
        return None  # a worker asks its queen: no card, and the rest of the batch counts
    ident = entries.insert(
        conn,
        agent=msg["sender"],
        question=op.action_needed,
        origin="brief",
        actor=BRIEF,
        created=msg["ts"],
        mid=op.message_id,
        links=op.task_ids,
        key=op.key,
    )
    if reply:
        conn.execute(
            "UPDATE waiting_entries SET maybe_answered=1,reply_message_id=? WHERE id=?", (reply, ident)
        )
    return ident


def _settle(conn, op, through, group):
    row = entries.get(conn, op.entry_id)
    _editable(row, op.version)
    msg, _ = _source(conn, row["message_id"], through)
    if group == "resolved":
        evidence = conn.execute(
            "SELECT m.sender FROM messages m JOIN recipients r ON r.user_id=m.sender "
            "WHERE m.id=? AND m.sender NOT IN ('owner','hub') AND m.recipient='owner' "
            "AND (m.context IS NULL OR m.context NOT IN (?,?,?)) "
            "AND m.status='delivered' AND m.id>? AND m.ts>? AND m.rev<=?",
            (op.resolution_message_id, *questions.ALERTS, msg["id"], msg["ts"], through),
        ).fetchone()
        if not evidence or evidence["sender"].startswith(service_credentials.HANDLE_PREFIX):
            raise entries.Conflict("need a later delivered agent message to the owner within this scan")
        # Store the supporting message in the existing reply slot. Only
        # state='answered' denotes an answer from the owner.
        entries.change(conn, op.entry_id, op.version, "not_needed", BRIEF,
                       reason="An agent reported this settled", reply=op.resolution_message_id)
    elif group == "answered":
        valid = conn.execute(
            "SELECT 1 FROM messages WHERE id=? AND " + _RELEVANT,
            (op.reply_message_id, msg["sender"], msg["id"], msg["ts"], msg["id"]),
        ).fetchone()
        if not valid:
            raise entries.Conflict("not an owner answer to this agent")
        entries.change(conn, op.entry_id, op.version, "answered", BRIEF, reply=op.reply_message_id)
    elif row["state"] == "open":
        conn.execute(
            "UPDATE waiting_entries SET maybe_answered=0,version=version+1 WHERE id=?", (op.entry_id,)
        )
    elif row["closed_by"] == BRIEF:
        entries.change(conn, op.entry_id, op.version, "open", BRIEF)
    else:
        raise entries.Conflict("cannot undo a human decision")
    return op.entry_id


@_writes
def submit(conn, token, batch):
    # Keep the exact encoding of runs recorded before this optional field.
    payload = batch.model_dump_json(exclude={"resolved"} if not batch.resolved else None)
    digest = hashlib.sha256(payload.encode()).hexdigest()
    conn.execute("BEGIN IMMEDIATE")
    if not authorized(conn, token):
        raise Revoked
    previous = conn.execute("SELECT * FROM waiting_runs WHERE run_id=?", (batch.run_id,)).fetchone()
    if previous:
        if previous["digest"] != digest:
            raise entries.Conflict("run_id already used with different content")
        return {"cursor": previous["through"], "last_scan_at": previous["ts"]}
    high = conn.execute("SELECT value FROM counters WHERE name='message_rev'").fetchone()[0]
    if not _progress(conn)["cursor"] == batch.expected_cursor <= batch.through <= high:
        raise entries.Conflict("stale or impossible scan cursor")
    errors, touched = [], set()
    for group in ("found", "answered", "still_open", "resolved"):
        for index, op in enumerate(getattr(batch, group)):
            try:
                if group == "found":
                    ident = _found(conn, op, batch.through)
                else:
                    ident = _settle(conn, op, batch.through, group)
                if ident is not None and ident in touched:
                    raise entries.Conflict("entry repeated in this batch")
                touched.add(ident)
            except entries.Conflict as exc:
                errors.append({"group": group, "index": index, "reason": str(exc)})
    if errors:
        raise InvalidBatch(errors)
    now = time.time()
    conn.execute(
        "INSERT INTO waiting_runs(run_id,digest,through,ts) VALUES(?,?,?,?)",
        (batch.run_id, digest, batch.through, now),
    )
    conn.execute("INSERT OR REPLACE INTO meta(key,value) VALUES('waiting_scan_time',?)", (str(now),))
    return {"cursor": batch.through, "last_scan_at": now}
