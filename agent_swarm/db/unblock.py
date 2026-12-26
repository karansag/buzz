"""Durable one-shot decisions. The primary key is blockages.id, never a handle."""
import json
import logging
import time

from .connection import _writes
from .messages import record_message

log = logging.getLogger('agent_swarm.unblock')

LIMIT = 12


def setting(conn):
    row = conn.execute("SELECT value FROM meta WHERE key='unblock'").fetchone()
    return row["value"] if row else ""


@_writes
def enable(conn, enabled):
    # Changing off and back on during a judgment invalidates that judgment.
    conn.execute("INSERT OR REPLACE INTO meta(key,value) VALUES('unblock',?)", (str(time.time_ns()) if enabled else "",))


def _pane(r):
    return json.dumps([r["node"], r["tmux_server"], r["tmux_pane"]])


@_writes
def touched(conn, r):
    conn.execute("INSERT OR REPLACE INTO unblock_input VALUES(?,?)", (_pane(r), time.time()))
    conn.execute("DELETE FROM unblock_input WHERE touched < ?", (time.time() - 3600,))


def recently_touched(conn, r):
    return conn.execute("SELECT 1 FROM unblock_input WHERE pane=? AND touched>=?",
                        (_pane(r), time.time() - 1200)).fetchone() is not None


def history(conn):
    return [dict(row) for row in conn.execute(
        "SELECT id,agent,started,question,rule,key,result || coalesce(failures,'') AS result "
        "FROM unblock_looks ORDER BY started DESC,id DESC LIMIT 100")]


@_writes
def failed(conn, ident, provider, category):
    log.info("blockage %s %s: %s", ident, provider, category)
    conn.execute("UPDATE unblock_looks SET failures=coalesce(failures,'') || ? WHERE id=?",
                 (f" · {provider}: {category}", ident))


def active(conn):
    return {row["id"]: dict(row) for row in conn.execute(
        "SELECT * FROM unblock_looks WHERE id IN (SELECT id FROM blockages) "
        "OR result IN ('checking','eligible','judging','pressing','verifying')")}


@_writes
def claim(conn, row):
    now = time.time()
    conn.execute("DELETE FROM unblock_looks WHERE updated<? AND id NOT IN (SELECT id FROM blockages) "
                 "AND id NOT IN (SELECT id FROM unblock_looks ORDER BY started DESC LIMIT 100)", (now-3600,))
    return conn.execute(
        "INSERT OR IGNORE INTO unblock_looks(id,agent,started,question,result,updated) "
        "SELECT id,user_id,?,?,'checking',? FROM blockages WHERE id=? AND told_at IS NULL",
        (now, row["why"], now, row["id"])).rowcount == 1


@_writes
def update(conn, ident, result, *, question=None, rule=None, key=None):
    event = conn.execute("UPDATE unblock_looks SET updated=?,result=?,question=coalesce(?,question),"
                 "rule=coalesce(?,rule),key=coalesce(?,key) WHERE id=? RETURNING agent,question,rule,key",
                 (time.time(), result, question, rule, key, ident)).fetchone()
    if event:
        log.info("blockage %s agent %s question %s rule %s key %s result %s",
                 ident, event["agent"], event["question"], event["rule"], event["key"], result)


@_writes
def stopped_at_limit(conn, ident, message):
    """Notify even when choosing Stop immediately clears the held queue."""
    update(conn, ident, "stopped at usage limit")
    conn.execute("UPDATE blockages SET told_at=? WHERE id=?", (time.time(), ident))
    record_message(conn, **message)


@_writes
def reserve(conn, ident, fallback=False):
    """Charge each start before it runs, even on timeout or crash."""
    col = "fallback" if fallback else "called"
    prior = "judging" if fallback else "eligible"
    now = time.time()
    return conn.execute(
        f"UPDATE unblock_looks SET {col}=?,updated=?,result='judging' WHERE id=? AND result=? AND {col} IS NULL "
        f"AND (SELECT count(*) FROM unblock_looks WHERE {col}>=?)<?",
        (now, now, ident, prior, now-3600, LIMIT)).rowcount == 1
