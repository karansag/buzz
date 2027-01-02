"""Device registrations and the durable APNs queue. No network I/O under the write lock."""

import json
import logging
import time
import uuid

from . import questions
from .connection import _writes

LIFETIME = 12 * 3600
LIMIT = 30
log = logging.getLogger(__name__)


class Conflict(ValueError):
    """The registration cannot be applied to the current devices."""


def device(conn, ident):
    row = conn.execute("SELECT * FROM push_devices WHERE id=?", (ident,)).fetchone()
    if not row:
        raise KeyError(ident)
    return row


def public(row):
    return dict(id=row["id"], app=row["app"], name=row["name"], on=bool(row["enabled"]),
                environment=row["environment"], kinds=json.loads(row["kinds"]), registered_at=row["registered_at"],
                replaced_by=row["replaced_by"], last_alert=None if row["last_at"] is None else
                dict(at=row["last_at"], result=row["result"]))


def _cancel(conn, ident):
    conn.execute("DELETE FROM push_queue WHERE device=? AND due IS NOT NULL", (ident,))


@_writes
def remove(conn, ident):
    device(conn, ident)
    _cancel(conn, ident)
    conn.execute("DELETE FROM push_devices WHERE id=?", (ident,))


@_writes
def register(conn, ident, *, app, vendor, name, environment, token, turn_on, kinds):
    old = conn.execute("SELECT * FROM push_devices WHERE id=?", (ident,)).fetchone()
    if not old and not turn_on:
        raise KeyError(ident)
    if old and (old["app"] != app or old["environment"] != environment):
        raise Conflict("This installation belongs to a different app or environment.")
    # A refresh must never take over from the app the owner chose last.
    if old:
        vendor = vendor or old["vendor"]
    if old and not turn_on:
        vendor = old["vendor"] or vendor
        if not old["enabled"]:
            return public(old)
    same = conn.execute("SELECT id FROM push_devices WHERE app=? AND environment=? AND token=? AND id<>?",
                        (app, environment, token, ident)).fetchone()
    if same:
        if not turn_on:
            raise Conflict("Turn alerts on again for this installation.")
        remove(conn, same["id"])
    if not old and conn.execute("SELECT COUNT(*) FROM push_devices").fetchone()[0] >= 10:
        raise Conflict("Remove an old device first. Buzz holds up to ten.")
    now = time.time()
    if vendor:
        for other in conn.execute("SELECT id FROM push_devices WHERE vendor=? AND id<>? AND enabled", (vendor, ident)):
            if not turn_on:
                raise Conflict("Turn alerts on again to change devices.")
            _cancel(conn, other["id"])
            conn.execute("UPDATE push_devices SET enabled=0,replaced_by=? WHERE id=?", (app, other["id"]))
    if not old or token != old["token"]:
        conn.execute("INSERT INTO push_changes(name,app,event,at) VALUES(?,?,?,?)",
                     (name, app, "token changed" if old else "registered", now))
    if old and turn_on:
        _cancel(conn, ident)
    conn.execute("""INSERT INTO push_devices(id,app,vendor,name,environment,token,enabled,kinds,registered_at)
                    VALUES(?,?,?,?,?,?,1,?,?)
                    ON CONFLICT(id) DO UPDATE SET token=excluded.token,name=excluded.name,vendor=excluded.vendor,
                    kinds=excluded.kinds,enabled=1,replaced_by=NULL""",
                 (ident, app, vendor, name, environment, token,
                  json.dumps(kinds) if turn_on else old["kinds"], now))
    return public(device(conn, ident))


@_writes
def update(conn, ident, kinds):
    device(conn, ident)
    _cancel(conn, ident)
    if kinds is None:
        conn.execute("UPDATE push_devices SET enabled=0,replaced_by=NULL WHERE id=?", (ident,))
    else:
        conn.execute("UPDATE push_devices SET kinds=? WHERE id=?", (json.dumps(kinds), ident))
    return public(device(conn, ident))


def from_phone(conn, request):
    """Only a notification preference. It grants no authority."""
    try:
        ident = str(uuid.UUID(request.headers.get("x-buzz-installation", "")))
    except ValueError:
        return False
    return bool(conn.execute("SELECT 1 FROM push_devices WHERE id=?", (ident,)).fetchone())


def enqueue(conn, agent, *, message=None, question=None, task=None):
    """Called in the same transaction as the message or new question."""
    if not getattr(conn, "push_enabled", False):
        return
    # A failed alert must leave the enclosing message and question intact.
    try:
        conn.execute("SAVEPOINT phone_alert")
        try:
            _enqueue(conn, agent, message, question, task)
        except Exception:
            conn.execute("ROLLBACK TO phone_alert")
            raise
        finally:
            conn.execute("RELEASE phone_alert")
    except Exception:
        log.error("Could not queue phone alerts.")


def _enqueue(conn, agent, message, question, task):
    devices = conn.execute("SELECT id,kinds FROM push_devices WHERE enabled").fetchall()
    if not devices:
        return
    notify = answer = phone = attention = False
    if message is not None:
        row = conn.execute("SELECT context,notify,ts FROM messages WHERE id=? AND recipient='owner'", (message,)).fetchone()
        if row:
            attention = row["context"] in questions.ALERTS
            notify = bool(row["notify"])
            if not attention and questions.answers_owner(conn, agent, message):
                answer = True
                last = questions.owners_last(conn, agent, (row["ts"], message))
                phone = conn.execute("SELECT from_phone FROM messages WHERE id=?", (last["id"],)).fetchone()[0]
    event = f"m{message}" if message else f"q{question}"
    now = time.time()
    for item in devices:
        kinds = json.loads(item["kinds"])
        if question and kinds["questions"]:
            kind = "question"
        elif notify and kinds["notify"]:
            kind = "notify"
        elif answer and (kinds["answers"] == "all" or phone and kinds["answers"] == "phone"):
            kind = "answer"
        elif attention and kinds["attention"]:
            kind = "attention"
        else:
            continue
        conn.execute("""INSERT INTO push_queue(device,event,kind,agent,message,question,task,created,due)
                        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(device,event) DO NOTHING""",
                     (item["id"], event, kind, agent, message, question, task, now, now))


@_writes
def claim(conn, test=None):
    """Commit 'tried' before I/O. Retry only when acceptance was impossible."""
    now = time.time()
    if not test and not conn.execute("SELECT 1 FROM push_queue WHERE due<=? LIMIT 1", (now,)).fetchone():
        return None
    conn.execute("DELETE FROM push_queue WHERE created<=?", (now - LIFETIME,))
    if test:
        if not device(conn, test)["enabled"]:
            raise Conflict("Alerts are off for this device.")
        event = "t" + uuid.uuid4().hex
        ident = conn.execute("INSERT INTO push_queue(device,event,kind,created,due) VALUES(?,?,'test',?,?)",
                             (test, event, now, now)).lastrowid
    else:
        first = conn.execute("SELECT id FROM push_queue WHERE due<=? ORDER BY due,id LIMIT 1", (now,)).fetchone()
        if not first:
            return None
        ident = first["id"]
    job = dict(conn.execute("SELECT * FROM push_queue WHERE id=?", (ident,)).fetchone())
    target = device(conn, job["device"])
    recent = conn.execute("SELECT COUNT(*),MAX(kind='more') FROM push_queue WHERE device=? AND tried>?",
                          (job["device"], now - 3600)).fetchone()
    if not target["enabled"] or recent[0] >= LIMIT:
        if test:
            raise Conflict("Too many alerts. Try again later.")
        if not target["enabled"] or recent[1]:
            conn.execute("UPDATE push_queue SET due=NULL,result='limited' WHERE id=?", (ident,))
            return False
        job["kind"] = "more"
    conn.execute("UPDATE push_queue SET due=NULL,tried=?,result='tried',kind=? WHERE id=?",
                 (now, job["kind"], ident))
    badge = conn.execute("SELECT COUNT(*) FROM waiting_entries WHERE state='open'").fetchone()[0]
    return job, dict(target), badge


@_writes
def finish(conn, job, target, result, delay=None):
    now = time.time()
    current = conn.execute("SELECT * FROM push_devices WHERE id=? AND token=? AND enabled",
                           (target["id"], target["token"])).fetchone()
    if not current or current["registered_at"] != target["registered_at"]:
        return
    if result == "expired":
        conn.execute("INSERT INTO push_changes(name,app,event,at) VALUES(?,?,?,?)",
                     (current["name"], current["app"], "Apple does not know this device", now))
        remove(conn, target["id"])
        return
    conn.execute("UPDATE push_devices SET last_at=?,result=? WHERE id=?", (now, result, target["id"]))
    retry = delay and job["kind"] not in ("test", "more") and target["kinds"] == current["kinds"]
    due = now + delay if retry and now + delay < job["created"] + LIFETIME else None
    conn.execute("UPDATE push_queue SET result=?,due=? WHERE id=?", (result, due, job["id"]))
