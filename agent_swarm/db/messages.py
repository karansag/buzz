"""Messages: recording, status, pages, search and the Chats list."""

from __future__ import annotations

import json
import math
import sqlite3
import time

from .. import message_index, search_query, service_credentials
from . import decisions, push
from .connection import _writes


def last_sent(conn: sqlite3.Connection, senders: list[str], recipient: str | None = None) -> dict[str, float]:
    """Each sender's newest message time; only messages to `recipient` when given.

    Each is one index lookup. Without a recipient it walks idx_messages_sender_id
    backwards. With one it takes the largest ts from
    idx_messages_sender_recipient_ts; ordering by id there walked every message
    to the recipient until one from this sender turned up.
    """
    out: dict[str, float] = {}
    for sender in senders:
        if recipient is None:
            row = conn.execute(
                "SELECT ts FROM messages WHERE sender=? ORDER BY id DESC LIMIT 1", (sender,)
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT MAX(ts) AS ts FROM messages INDEXED BY idx_messages_sender_recipient_ts"
                " WHERE sender=? AND recipient=?",
                (sender, recipient),
            ).fetchone()
        if row and row["ts"] is not None:
            out[sender] = row["ts"]
    return out


# Limits for explicit agent notifications (UTC calendar days).
COOLDOWN_SECONDS = 5 * 60


DAILY_LIMIT = 6


MAX_TEXT_LENGTH = 1000


LIMIT_MESSAGE = "notification limit reached; send a normal message instead"


class NotificationLimit(ValueError):
    def __init__(self, retry_after: int):
        super().__init__(LIMIT_MESSAGE)
        self.retry_after = retry_after


SERVICE_MESSAGES_PER_HOUR = 30


class ServiceMessageLimit(ValueError):
    def __init__(self, retry_after: int):
        super().__init__("service message limit reached")
        self.retry_after = retry_after


# held: stored, nothing reached the pane; the hub delivers it when the agent
# is ready. pending: the hub is typing it, or checking the pane first; it goes
# back to held if nothing was typed. cancelled: the owner withdrew it before it
# was typed; it is never sent, whatever retries arrive under its client id.
MESSAGE_STATUSES = ("held", "pending", "delivered", "failed", "unknown", "cancelled")


class DuplicateMessage(Exception):
    """A message with this sender and client id is already recorded."""

    def __init__(self, existing: dict):
        super().__init__(f"message {existing['id']} already has this client id")
        self.existing = existing


class WithdrawnMessage(Exception):
    """The owner discarded this client id before its message arrived (held.withdraw)."""


@_writes
def record_message(
    conn: sqlite3.Connection,
    sender: str,
    recipient: str,
    context: str | None,
    content: str,
    status: str,
    delivery_error: str | None = None,
    attachments: list[str] | None = None,
    client_id: str | None = None,
    reply_to: int | None = None,
    reminder: bool | None = None,
    lineage: str | None = None,
    sender_lineage: str | None = None,
    sender_session: str | None = None,
    notify: int = 0,
    asks: str | None = None,
    replaces: int | None = None,
    owner_seen: int | None = None,
    from_phone: bool = False,
) -> int:
    """Store a message. `status` is one of MESSAGE_STATUSES. `lineage` is
    the recipient's when a held message is sent (db.held); `sender_lineage`
    and `sender_session` are the sending agent's.

    A message bound for a pane is recorded as pending before dispatch and
    settled with set_message_status afterwards, so the row exists even when
    the outcome is lost.

    `client_id` is the sender's own id for the message, so a retry after a
    lost answer is recognised: if a row with it exists, DuplicateMessage is
    raised instead of recording a second message. A failed message keeps
    its client id; sending it again queues that row again (held.hold_failed).
    WithdrawnMessage is raised for one the owner discarded before it arrived.

    `asks` is the sender's question for the owner. Only a message to the owner
    puts it on the list; a worker's goes to its queen (db.questions).
    """
    if status not in MESSAGE_STATUSES:
        raise ValueError(f"invalid message status: {status}")
    if (asks or client_id) and not conn.in_transaction:
        conn.execute("BEGIN IMMEDIATE")
    if client_id:
        row = conn.execute(
            "SELECT * FROM messages WHERE sender=? AND client_id=?", (sender, client_id)
        ).fetchone()
        if row:
            raise DuplicateMessage(_message(row))
        if sender == "owner" and conn.execute(
                "SELECT 1 FROM withdrawn_sends WHERE client_id=?", (client_id,)).fetchone():
            raise WithdrawnMessage(client_id)
    cur = conn.execute(
        "INSERT INTO messages(sender, recipient, requested_recipient, context, content, ts, delivery_error, "
        "attachments, status, client_id, reply_to, reminder, held_since, held_reason, lineage, "
        "sender_lineage, sender_session, notify, asks, owner_seen, from_phone) "
        "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            sender,
            recipient,
            recipient,
            context,
            content,
            now := time.time(),
            delivery_error,
            json.dumps(attachments) if attachments else None,
            status,
            client_id,
            reply_to,
            None if reminder is None else int(reminder),
            now if status == "held" else None,
            delivery_error if status == "held" else None,
            lineage,
            sender_lineage,
            sender_session,
            notify, asks, owner_seen, from_phone,
        ),
    )
    message_index.add(conn, cur.lastrowid, content, context)
    if asks and recipient == "owner":
        decisions.marked(conn, cur.lastrowid, sender, asks, now, notify=bool(notify), replaces=replaces)
    if recipient == "owner" and status == "delivered":
        push.enqueue(conn, sender, message=cur.lastrowid)
    return int(cur.lastrowid)


@_writes
def record_service_message(conn: sqlite3.Connection, sender: str, content: str, context: str | None) -> int:
    now = time.time()
    conn.execute("BEGIN IMMEDIATE")
    row = conn.execute(
        "SELECT ts FROM messages WHERE sender=? AND recipient='owner' AND notify=0 AND ts>? "
        "ORDER BY ts DESC LIMIT 1 OFFSET ?",
        (sender, now - 3600, SERVICE_MESSAGES_PER_HOUR - 1),
    ).fetchone()
    if row:
        raise ServiceMessageLimit(max(1, math.ceil(row["ts"] + 3600 - now)))
    return record_message(conn, sender, "owner", context, content, status="delivered")


@_writes
def record_notification(conn: sqlite3.Connection, sender: str, content: str,
                        context: str | None = None, *, asks=None, replaces=None, client_id=None) -> int:
    """Check limits and store together, including across hub connections."""
    now = time.time()
    day = now // 86400 * 86400
    conn.execute("BEGIN IMMEDIATE")
    if client_id:
        earlier = message_by_client_id(conn, sender, client_id)
        if earlier:
            raise DuplicateMessage(earlier)
    row = conn.execute(
        "SELECT MAX(ts) AS latest, COUNT(CASE WHEN ts >= ? THEN 1 END) AS today "
        "FROM messages WHERE sender=? AND recipient='owner' AND notify=1",
        (day, sender),
    ).fetchone()
    waits = []
    if row["latest"] is not None and now - row["latest"] < COOLDOWN_SECONDS:
        waits.append(row["latest"] + COOLDOWN_SECONDS - now)
    today = row["today"]
    if sender.startswith(service_credentials.HANDLE_PREFIX):
        # Share the daily budget across services, including revoked senders.
        today = conn.execute(
            "SELECT COUNT(*) FROM messages WHERE recipient='owner' AND notify=1 AND ts>=? AND sender GLOB ?",
            (day, service_credentials.HANDLE_PREFIX + "*"),
        ).fetchone()[0]
    if today >= DAILY_LIMIT:
        waits.append(day + 86400 - now)
    if waits:
        raise NotificationLimit(max(1, math.ceil(max(waits))))
    mid = record_message(conn, sender, "owner", context, content, "delivered", notify=1,
                         client_id=client_id, asks=asks, replaces=replaces)
    return mid


def get_message(conn: sqlite3.Connection, message_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM messages WHERE id=?", (message_id,)).fetchone()
    return _messages(conn, [row])[0] if row else None


@_writes
def set_pinned(conn: sqlite3.Connection, message_id: int, pinned: bool) -> bool:
    """Pin or unpin a message. False if there is no such message."""
    if conn.execute("SELECT 1 FROM messages WHERE id=?", (message_id,)).fetchone() is None:
        return False
    if pinned:
        conn.execute("INSERT OR IGNORE INTO pins(message_id, pinned_at) VALUES(?, ?)",
                     (message_id, time.time()))
    else:
        conn.execute("DELETE FROM pins WHERE message_id=?", (message_id,))
    return True


def list_pins(conn: sqlite3.Connection) -> list[dict]:
    """Pinned messages, newest pin first, each with its `pinned_at`."""
    rows = conn.execute(
        "SELECT m.*, p.pinned_at FROM pins p CROSS JOIN messages m ON m.id = p.message_id "
        "ORDER BY p.pinned_at DESC"
    ).fetchall()
    return _messages(conn, rows)


def message_by_client_id(conn: sqlite3.Connection, sender: str, client_id: str) -> dict | None:
    row = conn.execute(
        "SELECT * FROM messages WHERE sender=? AND client_id=?", (sender, client_id)
    ).fetchone()
    return _messages(conn, [row])[0] if row else None


def owner_reply_reminder_due(
    conn: sqlite3.Connection, recipient: str, *, since: float, now: float,
    idle_seconds: float,
) -> bool:
    """Remind once per active owner conversation, after a quiet interval.

    Failed, pending, and unknown deliveries do not prove the agent saw the
    reminder. Replies to the owner keep an established conversation active.
    Registration starts a fresh interval; history keeps this restart-safe.
    """
    row = conn.execute(
        "SELECT MAX(CASE WHEN sender='owner' THEN ts END), MAX(ts) FROM messages "
        "WHERE status='delivered' AND ts>=? AND "
        "((sender='owner' AND recipient=?) OR (sender=? AND recipient='owner'))",
        (since, recipient, recipient),
    ).fetchone()
    return row[0] is None or now - row[1] >= idle_seconds


@_writes
def abandon_pending_messages(conn: sqlite3.Connection, reason: str) -> int:
    """Mark every pending message unknown.

    Called once at startup, when no delivery can be in flight: a row still
    pending was dispatched by a server that stopped before recording the
    result. The paste may or may not have happened, so it is unknown and is
    never replayed. Returns the number of rows changed.
    """
    cur = conn.execute(
        "UPDATE messages SET status='unknown', delivery_error=? WHERE status='pending'",
        (reason,),
    )
    return cur.rowcount


@_writes
def set_message_status(
    conn: sqlite3.Connection, message_id: int, status: str, delivery_error: str | None = None
) -> None:
    if status not in MESSAGE_STATUSES:
        raise ValueError(f"invalid message status: {status}")
    conn.execute(
        "UPDATE messages SET status=?, delivery_error=? WHERE id=?",
        (status, delivery_error, message_id),
    )
    if status == "delivered":
        decisions.delivered(conn, message_id)


def fetch_messages(
    conn: sqlite3.Connection,
    user_id: str | None = None,
    limit: int = 50,
) -> list[dict]:
    if user_id:
        # Newest first by id, as conversation pages are; one OR over both
        # columns sorted the user's whole history by ts.
        rows = _conversation_page(conn, user_id, "<", _NO_ID_LIMIT, limit)
    else:
        rows = conn.execute(
            "SELECT * FROM messages ORDER BY ts DESC, id DESC LIMIT ?", (limit,)
        ).fetchall()
    return _messages(conn, rows)


def owner_chats(conn: sqlite3.Connection, query: str = "",
                agents: list[str] | None = None) -> list[dict]:
    """The owner's conversations, one row per agent, newest first.

    Each row has the agent, its message `count`, its newest message as `last`,
    and, for a non-empty query, `matches` and the newest matching message as
    `match`. With a query only conversations with a match are returned and
    they sort by that match. `agents` limits the rows to those handles.
    """
    if agents is not None and not agents:
        return []
    clause, params = search_query.to_sql(search_query.parse(query)) if query.strip() else ("", [])
    narrow, narrow_args = message_index.prefilter(conn, query) if clause else ("", [])

    def latest(extra: str, extra_args: list, pre: str = "", pre_args: tuple = ()) -> dict[str, dict]:
        """agent -> the id of its newest message (by ts, then id) and the count.

        Each side of the conversation is grouped on its own covering index,
        then the two sides are merged here; a window over both sides at once
        sorted every owner message and cost ~50 ms at 10k of them.
        """
        best: dict[str, dict] = {}
        sides = (("recipient", "sender", "idx_messages_sender_recipient_ts"),
                 ("sender", "recipient", "idx_messages_recipient_sender_ts"))
        for agent_col, owner_col, index in sides:
            # Without ANALYZE statistics the planner takes the (sender, id)
            # index and reads every row; name the covering one. A trigram
            # prefilter has already picked the few rows, so it goes by id.
            using = "" if pre else f" INDEXED BY {index}"
            only, only_args = "", []
            if agents is not None:
                only = f" AND {agent_col} IN ({','.join('?' for _ in agents)})"
                only_args = list(agents)
            where = f"{owner_col}='owner' AND {agent_col}<>'owner'{only}{extra}"
            # The newest row of each group, by id among equal ts. The lookup
            # repeats the exact clause but not the prefilter, which would
            # rerun the trigram search once per conversation.
            rows = conn.execute(
                f"SELECT a, n, ts, (SELECT id FROM messages WHERE {where} AND {agent_col}=g.a "
                f"AND ts=g.ts ORDER BY id DESC LIMIT 1) AS id FROM ("
                f"SELECT {agent_col} AS a, COUNT(*) AS n, MAX(ts) AS ts FROM messages{using} "
                f"WHERE {pre}{where} GROUP BY {agent_col}) AS g",
                (*only_args, *extra_args, *pre_args, *only_args, *extra_args)).fetchall()
            for r in rows:
                seen = best.get(r["a"])
                if seen is None:
                    best[r["a"]] = {"id": r["id"], "n": r["n"], "key": (r["ts"], r["id"])}
                else:
                    seen["n"] += r["n"]
                    if (r["ts"], r["id"]) > seen["key"]:
                        seen["id"], seen["key"] = r["id"], (r["ts"], r["id"])
        return best

    last = latest("", [])
    match = latest(f" AND ({clause})", list(params), narrow, tuple(narrow_args)) if clause else {}
    wanted = {a for a in last if not clause or a in match}
    ids = [last[a]["id"] for a in wanted] + [match[a]["id"] for a in wanted if a in match]
    if not ids:
        return []
    marks = ",".join("?" for _ in ids)
    by_id = {m["id"]: m for m in _messages(conn, conn.execute(
        f"SELECT * FROM messages WHERE id IN ({marks})", ids).fetchall())}
    chats = []
    for a in wanted:
        chat = {"agent": a, "count": last[a]["n"], "last": by_id[last[a]["id"]],
                "match": None, "matches": 0}
        if a in match:
            chat["match"] = by_id[match[a]["id"]]
            chat["matches"] = match[a]["n"]
        chats.append(chat)
    shown = "match" if clause else "last"
    return sorted(chats, key=lambda c: (c[shown]["ts"], c[shown]["id"]), reverse=True)


def search_agent_messages(conn: sqlite3.Connection, user: str, query: str,
                          limit: int = 100, offset: int = 0) -> dict:
    """Search the whole owner conversation in reverse display order."""
    parsed = search_query.parse(query)
    clause, params = search_query.to_sql(parsed)
    terms = parsed.highlight()
    narrow, narrow_args = message_index.prefilter(conn, query)
    # The unary plus keeps SQLite from walking the whole conversation by index
    # when the trigram index has already named the few messages to look at.
    p = "+" if narrow else ""
    scope = f"(({p}sender='owner' AND {p}recipient=?) OR ({p}sender=? AND {p}recipient='owner'))"
    where = f"{narrow}{scope} AND ({clause})"
    args = [*narrow_args, user, user, *params]
    total = conn.execute(f"SELECT COUNT(*) FROM messages WHERE {where}", args).fetchone()[0]
    rows = conn.execute(
        f"SELECT id, ts, sender, content FROM messages WHERE {where} "
        "ORDER BY ts DESC, id DESC LIMIT ? OFFSET ?", (*args, limit, offset),
    ).fetchall()
    def snippet(content):
        text = " ".join(content.split())
        # Center the short preview near the first literal search word when possible.
        positions = [text.casefold().find(word) for word in terms]
        start = max(0, min((p for p in positions if p >= 0), default=0) - 40)
        return ("…" if start else "") + text[start:start + 160] + ("…" if len(text) > start + 160 else "")
    return {"matches": [{"id": row["id"], "ts": row["ts"], "sender": row["sender"],
                         "snippet": snippet(row["content"])} for row in rows], "total": total,
            "terms": terms}


def agent_messages_page(conn: sqlite3.Connection, user: str, limit: int = 300,
                        before: int | None = None, after: int | None = None,
                        around: int | None = None, *, scope: str) -> dict:
    """Page by immutable IDs so imports/timestamp ties cannot skip messages.

    `around` returns the window centred on one message id, for jumping to a
    match deep in a conversation: half the page at or before the id, half
    after it, oldest first. `has_more` keeps its meaning of "history exists
    below the returned window".
    """
    if around is not None:
        if scope == "owner":
            # A link only names a message. Tell the page to open peer
            # history without mixing its ids into the owner's cursors.
            target = conn.execute("SELECT sender, recipient FROM messages WHERE id=?", (around,)).fetchone()
            if target and user in tuple(target) and "owner" not in tuple(target):
                return {"messages": [], "has_more": False, "peer_target": True}
        half = max(1, limit // 2)
        older = _conversation_page(conn, user, "<=", around, half + 1, scope)
        newer = _conversation_page(conn, user, ">", around, half, scope)
        rows = [*reversed(older[:half]), *newer]
        return {"messages": _messages(conn, rows), "has_more": len(older) > half}
    result = {}
    if after is not None:
        rows = _conversation_page(conn, user, ">", after, limit + 1, scope)
    else:
        opening = scope == "owner" and before is None
        # Preserve the last send and any pending sends within the old
        # 300-row lookback, now entirely in the owner's conversation.
        depth = max(limit, 300) if opening else limit
        rows = _conversation_page(conn, user, "<", before or _NO_ID_LIMIT, depth + 1, scope)
        if opening:
            result["has_peers"] = bool(_conversation_page(conn, user, "<", _NO_ID_LIMIT, 1, "peers"))
            sent = False
            for index, row in enumerate(rows[:depth], 1):
                if row["sender"] == "owner":
                    if not sent or row["status"] in ("held", "pending"):
                        limit = max(limit, index)
                    sent = True
    return {**result, "messages": _messages(conn, rows[:limit]), "has_more": len(rows) > limit}


_NO_ID_LIMIT = 2**63 - 1


# One conversation is the messages a user sent plus those it received. Each
# side walks its own (column, id) index and stops after `limit` rows, so a
# page costs the page, not the conversation; `sender=? OR recipient=?` read
# or sorted the whole conversation. UNION drops the copy of a message a user
# sent itself.
_CONVERSATION_PAGE = """
SELECT * FROM (
  SELECT * FROM (SELECT * FROM messages INDEXED BY idx_messages_sender_id
                 WHERE sender=:u {sent} AND id {op} :bound ORDER BY id {order} LIMIT :n)
  UNION
  SELECT * FROM (SELECT * FROM messages INDEXED BY idx_messages_recipient_id
                 WHERE recipient=:u {received} AND id {op} :bound ORDER BY id {order} LIMIT :n)
) ORDER BY id {order} LIMIT :n
"""


def _scope_filters(scope: str | None) -> dict[str, str]:
    if scope is None:
        return {"sent": "", "received": ""}
    op = {"owner": "=", "peers": "!="}[scope]
    return {"sent": f"AND recipient {op} 'owner'", "received": f"AND sender {op} 'owner'"}


def _conversation_page(conn: sqlite3.Connection, user: str, op: str, bound: int, limit: int,
                       scope: str | None = None) -> list:
    """Up to `limit` of `user`'s messages with `id <op> bound`, nearest the bound first."""
    order = "DESC" if op.startswith("<") else "ASC"
    sql = _CONVERSATION_PAGE.format(op=op, order=order, **_scope_filters(scope))
    return conn.execute(sql, {"u": user, "bound": bound, "n": limit}).fetchall()


def count_agent_messages_between(conn: sqlite3.Connection, user: str, after: int, before: int,
                                 scope: str) -> int:
    """Count only holes in the history being paged. IDs are global."""
    sql = """
        SELECT COUNT(*) AS n FROM (
          SELECT id FROM messages INDEXED BY idx_messages_sender_id
          WHERE sender=:u {sent} AND id > :after AND id < :before
          UNION SELECT id FROM messages INDEXED BY idx_messages_recipient_id
          WHERE recipient=:u {received} AND id > :after AND id < :before)
    """.format(**_scope_filters(scope))
    return int(conn.execute(sql, {"u": user, "after": after, "before": before}).fetchone()["n"])


def fetch_messages_after(
    conn: sqlite3.Connection, after_id: int = 0, since_ts: float = 0.0, limit: int = 500
) -> list[dict]:
    """Messages newer than a cursor, oldest first. Ids only go up, so a message
    id is an exact cursor; `since_ts` is the coarse alternative for a first look."""
    rows = conn.execute(
        "SELECT * FROM messages WHERE id > ? AND ts >= ? ORDER BY id ASC LIMIT ?",
        (after_id, since_ts, limit),
    ).fetchall()
    return _messages(conn, rows)


def message_ts(conn: sqlite3.Connection, message_id: int) -> float | None:
    row = conn.execute("SELECT ts FROM messages WHERE id=?", (message_id,)).fetchone()
    return float(row["ts"]) if row else None


def newest_message_id(conn: sqlite3.Connection) -> int:
    row = conn.execute("SELECT MAX(id) AS m FROM messages").fetchone()
    return int(row["m"] or 0)


@_writes
def delete_messages_before(conn: sqlite3.Connection, cutoff: float) -> int:
    """Delete unpinned messages sent before `cutoff`; return how many were removed."""
    message_index.remove_before(conn, cutoff)
    cur = conn.execute(
        "DELETE FROM messages WHERE ts < ? AND status NOT IN ('held', 'pending') "
        "AND id NOT IN (SELECT message_id FROM pins)", (cutoff,)
    )
    return cur.rowcount


def attachment_last_used(conn: sqlite3.Connection) -> dict[str, float]:
    """Message last use, plus current use for attachments retained by tasks and their threads."""
    rows = conn.execute(
        "SELECT j.value AS name, MAX(m.ts) AS ts "
        "FROM messages m, json_each(m.attachments) j "
        "WHERE m.attachments IS NOT NULL GROUP BY j.value"
    ).fetchall()
    used = {r["name"]: r["ts"] for r in rows}
    # Task references remain available for the lifetime of the task, including
    # unassigned work that has never generated a message.
    for row in conn.execute(
        "SELECT j.value FROM tasks t, json_each(t.attachments) j "
        "UNION SELECT j.value FROM task_comments c, json_each(c.attachments) j "
        # A message still waiting to be delivered needs its files.
        "UNION SELECT j.value FROM messages m, json_each(m.attachments) j "
        "WHERE m.attachments IS NOT NULL AND m.status IN ('held', 'pending')"
    ):
        used[row[0]] = time.time()
    return used


def _messages(conn: sqlite3.Connection, rows: list[sqlite3.Row]) -> list[dict]:
    """Attach reply previews in one query per page, including off-page parents."""
    messages = [_message(row) for row in rows]
    ids = {m["reply_to"] for m in messages if m.get("reply_to") is not None}
    originals = {}
    if ids:
        marks = ",".join("?" for _ in ids)
        originals = {r["id"]: r for r in conn.execute(
            f"SELECT id, sender, content FROM messages WHERE id IN ({marks})", tuple(ids)
        )}
    for message in messages:
        parent = originals.get(message.get("reply_to"))
        message["reply_preview"] = ({"id": parent["id"], "sender": parent["sender"],
                                     "content": " ".join(parent["content"].split())[:100]}
                                    if parent else None)
    return messages


def _message(row: sqlite3.Row) -> dict:
    msg = dict(row)
    msg.pop("owner_seen", None)
    msg.pop("from_phone", None)
    msg.pop("asks", None)
    msg.pop("typed_text", None)  # the content again, as typed: only the history check reads it
    for key in ("sender_lineage", "sender_session"):  # only a failure notice reads them (db.held)
        msg.pop(key, None)
    msg["attachments"] = json.loads(msg["attachments"]) if msg.get("attachments") else []
    return msg
