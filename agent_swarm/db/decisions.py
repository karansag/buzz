"""Questions waiting on the owner. Nothing here sends a message or presses a key."""

from __future__ import annotations

import json
import time
import re
import sqlite3
import unicodedata

from . import push
from .connection import _writes


HISTORY = 7 * 86400
MAX_OPEN = 5
ORDER = "maybe_answered, (origin='brief'), created_at, id"


class Conflict(ValueError):
    """A stale source, version or request."""


def item(row):
    out = dict(row)
    out["task_ids"] = json.loads(out["task_ids"])
    out["maybe_answered"] = bool(out["maybe_answered"])
    return out


def get(conn, ident):
    row = conn.execute("SELECT * FROM waiting_entries WHERE id=?", (ident,)).fetchone()
    return item(row) if row else None


def page(conn, state="open", limit=10, offset=0, actor=None, own_only=False, cards=False):
    where, args = "state='open'", []
    order = ORDER
    if state == "closed":
        where, args, order = "closed_at>=?", [time.time() - HISTORY], "closed_at DESC,id DESC"
    if own_only:
        where += " AND source_agent=?"
        args.append(actor)
    elif actor:
        where += """ AND (source_agent=? OR source_agent IN
          (SELECT r.user_id FROM recipients r JOIN teams t ON r.team_id=t.id WHERE t.queen=?))"""
        args.extend([actor, actor])
    query = " FROM waiting_entries WHERE " + where
    total = conn.execute("SELECT COUNT(*)" + query, args).fetchone()[0]
    if cards:
        # Even after an owner reopen or a scan, leave room for other agents.
        query += f" AND id IN (SELECT id FROM (SELECT id,ROW_NUMBER() OVER (PARTITION BY source_agent ORDER BY {ORDER}) AS n FROM waiting_entries WHERE state='open') WHERE n<={MAX_OPEN})"
    rows = conn.execute(
        "SELECT *" + query + " ORDER BY " + order + " LIMIT ? OFFSET ?", (*args, limit, offset)
    )
    scan = conn.execute("SELECT value FROM meta WHERE key='waiting_scan_time'").fetchone()
    return {
        "items": [item(r) for r in rows],
        "total": total,
        "last_scan_at": float(scan[0]) if scan else None,
    }


def overview(conn, limit=10):
    """Adapter for the owner's /api/state. Cards are keyed by entry, not asker.
    limit -1: every open question, without the share for each agent."""
    result = page(conn, limit=limit, cards=limit > 0)
    result["items"] = [
        {
            "id": e["id"],
            "version": e["version"],
            "user_id": e["source_agent"],
            "why": "question" if e["origin"] == "brief" else "asked",
            "added_by": e["added_by"],
            "origin": e["origin"],
            "task_ids": e["task_ids"],
            "tasks": [
                {"id": t, "title": row["title"]}
                for t in e["task_ids"]
                if (row := conn.execute("SELECT title FROM tasks WHERE id=?", (t,)).fetchone())
            ],
            "reason": e["reason"],
            "maybe_answered": e["maybe_answered"],
            "message": {
                "id": e["message_id"],
                "ts": e["created_at"],
                "content": e["action_needed"],
                "context": None,
            },
        }
        for e in result["items"]
    ]
    return result


def source(conn, mid):
    return conn.execute(
        "SELECT * FROM messages WHERE id=? AND recipient='owner' AND status='delivered' "
        "AND sender NOT IN ('owner','hub')",
        (mid,),
    ).fetchone()


def plain(text: str) -> str:
    if (
        len(text) > 320
        or not text.strip()
        or len(text.splitlines()) != 1
        or any(unicodedata.category(c) in ("Cc", "Cf", "Cs") for c in text)
        or re.search(r"(?i)://|www\.|<[^>]*>|\]\(|\*\*", text)
    ):
        raise ValueError("use one line of plain text without links")
    return text.strip()


def check_room(conn, agent, brief=False):
    count = conn.execute(
        "SELECT COUNT(*) FROM waiting_entries WHERE source_agent=? AND state='open' AND (origin='brief')=?",
        (agent, brief),
    )
    if count.fetchone()[0] >= MAX_OPEN:
        raise Conflict(f"{MAX_OPEN} questions open. Close settled ones with buzz waiting.")


def insert(
    conn,
    *,
    agent,
    question,
    origin,
    actor,
    created,
    mid=None,
    task=None,
    links=(),
    reason=None,
    key="explicit",
    room=True,
):
    if room:
        check_room(conn, agent, origin == "brief")
    cur = conn.execute(
        "INSERT INTO waiting_entries(source_agent,action_needed,origin,added_by,created_at,message_id,"
        "task_id,task_ids,reason,key) VALUES(?,?,?,?,?,?,?,?,?,?)",
        (
            agent,
            question,
            origin,
            actor,
            created,
            mid,
            task,
            json.dumps([task] if task else links),
            reason,
            key,
        ),
    )
    push.enqueue(conn, agent, message=mid, question=cur.lastrowid, task=task)
    return cur.lastrowid


def same(text):
    """A question without what does not make it another one: case, spaces, the end mark."""
    words = " ".join(text.casefold().split())
    return words.rstrip(" .!?…。！？") or words


# A question that its agent asked again: closed, with the new message in the
# reply slot. Only state='answered' says that the owner answered.
AGAIN = "asked again in message "
_AGAIN = f"o.state='not_needed' AND o.close_reason='{AGAIN}'||o.reply_message_id"


def again(conn, sender, question, replaces):
    """The agent's open questions that this one asks again."""
    return [r for r in conn.execute(
        "SELECT * FROM waiting_entries WHERE source_agent=? AND state='open' ORDER BY id", (sender,))
        if r["id"] == replaces or same(r["action_needed"]) == same(question)]


def marked(conn, mid, sender, question, ts, notify=False, replaces=None):
    """Put a sent question on the list, in the place of the agent's open ones
    with the same text and of the one that it names."""
    # A question is optional metadata. Losing it must not roll back the send,
    # and an old one closes only when the new one is there.
    conn.execute("SAVEPOINT question")
    try:
        question = plain(question)
        old = again(conn, sender, question, replaces)
        for row in old:
            change(conn, row["id"], row["version"], "not_needed", sender, reason=f"{AGAIN}{mid}", reply=mid)
        # A task's question stays one: with its link, and closed with the task.
        task = next((r["task_id"] for r in old if r["task_id"]), None)
        ident = insert(
            conn,
            agent=sender,
            question=question,
            origin="notify" if notify else "agent",
            actor=sender,
            created=ts,
            mid=mid,
            task=task,
            room=not old,
        )
        if links := sorted({t for r in old for t in json.loads(r["task_ids"])}):
            conn.execute("UPDATE waiting_entries SET task_ids=? WHERE id=?", (json.dumps(links), ident))
    except (ValueError, sqlite3.IntegrityError):
        conn.execute("ROLLBACK TO question")
    conn.execute("RELEASE question")


def replaced(conn, mid):
    """{id: message} of the closed entries that the question of message `mid` took the place of."""
    return dict(conn.execute(
        f"SELECT id, message_id FROM waiting_entries o WHERE reply_message_id=? AND {_AGAIN} ORDER BY id", (mid,)).fetchall())


def _asked_again(conn, mid):
    """The messages that asked the questions of this one again, also in steps."""
    found = [mid]
    for old in found:
        found += [r[0] for r in conn.execute(
            f"SELECT DISTINCT reply_message_id FROM waiting_entries o WHERE message_id=? AND {_AGAIN}", (old,))
            if r[0] not in found]
    return found[1:]


def add(conn, agent, origin, actor, question, reason, created, mid, task, upgrade):
    rows = conn.execute(
        "SELECT * FROM waiting_entries WHERE message_id=? OR (task_id=? AND state='open')", (mid, task)
    ).fetchall()
    if not rows:
        if upgrade is not None:
            raise Conflict("source changed")
        ident = insert(
            conn,
            agent=agent,
            question=question,
            origin=origin,
            actor=actor,
            created=created,
            mid=mid,
            task=task,
            reason=reason,
        )
    else:
        matches = [r for r in rows if upgrade is None or r["id"] == upgrade]
        if len(matches) != 1:
            raise Conflict("select one existing question with --entry-id")
        row = matches[0]
        if row["state"] != "open" or row["origin"] != "brief":
            raise Conflict("already recorded")
        check_room(conn, agent)
        ident = row["id"]
        conn.execute(
            "UPDATE waiting_entries SET version=version+1, origin=?, added_by=?, action_needed=?, "
            "reason=? WHERE id=?",
            (origin, actor, question, reason, ident),
        )
    return get(conn, ident)


@_writes
def change(conn, ident, version, state, actor, reason=None, reply=None):
    opening = state == "open"
    if opening:
        if not conn.in_transaction:
            conn.execute("BEGIN IMMEDIATE")
        old = get(conn, ident)
        if old:
            if conn.execute(
                "SELECT 1 FROM waiting_entries WHERE task_id=? AND state='open'", (old["task_id"],)
            ).fetchone():
                raise Conflict("another question is open for this task")
            if actor != "owner":
                check_room(conn, old["source_agent"], old["origin"] == "brief")
    cur = conn.execute(
        "UPDATE waiting_entries SET version=version+1,state=?,closed_by=?,closed_at=?,close_reason=?,"
        "maybe_answered=0,reply_message_id=? WHERE id=? AND version=? AND (state='open')=?",
        (
            state,
            None if opening else actor,
            None if opening else time.time(),
            reason,
            reply,
            ident,
            version,
            not opening,
        ),
    )
    if not cur.rowcount:
        raise Conflict("entry changed, reload it")
    if opening and actor == "owner":
        conn.execute("UPDATE waiting_entries SET owner_reopened=1 WHERE id=?", (ident,))
    return get(conn, ident)


def delivered(conn, mid):
    """Called in the final delivery transaction, including a delayed outbox retry."""
    msg = conn.execute(
        "SELECT * FROM messages WHERE id=? AND sender='owner' AND owner_seen IS NOT NULL "
        "AND status='delivered'",
        (mid,),
    ).fetchone()
    if not msg:
        return
    agent = msg["recipient"]
    seen = conn.execute(
        "SELECT id FROM messages WHERE sender=? AND recipient='owner' AND id=? AND id<?",
        (agent, msg["owner_seen"], mid),
    ).fetchone()
    rows = conn.execute(
        "SELECT * FROM waiting_entries WHERE source_agent=? AND state='open'",
        (agent,),
    ).fetchall()
    target = msg["reply_to"]
    linked = target and conn.execute("SELECT 1 FROM waiting_entries WHERE message_id=?", (target,)).fetchone()
    direct = [r for r in rows if target and r["message_id"] == target]
    # The owner answered what they read. If that was asked again meanwhile, the
    # new question can mean something else: it stays open, and is only marked.
    again = _asked_again(conn, target) if linked else []
    for row in rows:
        source_id = row["message_id"]
        if linked and source_id != target and source_id not in again:
            continue
        if source_id not in again and ((source_id and source_id >= mid) or row["created_at"] > msg["ts"]):
            continue
        exact = len(direct) == 1 and target == source_id and target is not None
        only = (
            len(rows) == 1
            and not target
            and source_id
            and seen
            and seen[0] >= source_id
            and row["origin"] != "brief"
        )
        if exact or only:
            change(conn, row["id"], row["version"], "answered", "owner", reply=mid)
        else:
            conn.execute(
                "UPDATE waiting_entries SET version=version+1,maybe_answered=1,reply_message_id=? "
                "WHERE id=?",
                (mid, row["id"]),
            )


def task_ended(conn, task):
    conn.execute(
        "UPDATE waiting_entries SET state='not_needed',version=version+1,closed_by='hub',closed_at=?,"
        "close_reason='task closed',maybe_answered=0 WHERE task_id=? AND state='open'",
        (time.time(), task),
    )


def task_comment(conn, task):
    conn.execute(
        "UPDATE waiting_entries SET version=version+1,maybe_answered=1 WHERE state='open' "
        "AND EXISTS (SELECT 1 FROM json_each(task_ids) WHERE value=?)",
        (task,),
    )


def others(conn, sender, mid):
    """The agent's other open questions, after it sent the one of `mid`: how
    to close each, and how to ask it again."""
    new = conn.execute("SELECT id FROM waiting_entries WHERE message_id=? AND state='open'", (mid,)).fetchone()
    reason = f"Settled, or the same as question {new[0]}" if new else "Settled"
    return [{"id": r["id"], "question": r["action_needed"], "maybe_answered": bool(r["maybe_answered"]),
             "close": f'buzz waiting close {r["id"]} --reason "{reason}"',
             "ask_again": f'buzz send --to owner --replaces {r["id"]} --asks "..."'}
            for r in conn.execute(
                "SELECT * FROM waiting_entries WHERE source_agent=? AND state='open' "
                "AND message_id IS NOT ? ORDER BY id", (sender, mid))]


def hint(conn, sender):
    row = conn.execute(
        "SELECT id FROM waiting_entries WHERE state='open' AND source_agent=? "
        "AND maybe_answered=1 ORDER BY id LIMIT 1",
        (sender,),
    ).fetchone()
    if row:
        return f"Question {row[0]} may be answered. If settled, use buzz waiting close {row[0]} --reason '…'."


def renamed(conn, old, new):
    for col in ("source_agent", "added_by", "closed_by"):
        conn.execute(f"UPDATE waiting_entries SET {col}=?,version=version+1 WHERE {col}=?", (new, old))
