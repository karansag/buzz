"""The hold queue and launch records.

A message to an agent is stored as 'held' before anything reaches its pane.
The hub takes each agent's held messages oldest first: it claims the head
(held -> pending) and only then types. A message goes back to held only when
the node proves nothing was typed. Held rows survive a hub restart; pending
ones become unknown then (abandon_pending_messages).

A launch row records a restart or switch before the pane is respawned. Until
the new harness registers from that pane, the agent's messages stay held.
"""

from __future__ import annotations

import json
import re
import secrets
import sqlite3
import time
from collections.abc import Callable
from dataclasses import dataclass

from .. import config, service_credentials
from .connection import _writes
from .messages import _message, record_message
from .recipients import SESSION_FIELDS, WAY_BACK, get_recipient, is_retired, record_harness_switch, set_session


@_writes
def claim_head(conn: sqlite3.Connection, recipient: str, message_id: int, registration: dict,
               launch_row: dict | None, *, resume_token: str | None = None) -> dict | None:
    """Mark the agent's oldest held message pending and return it, or None.

    Only while it is still `message_id`, sent to the lineage of
    `registration`, and the agent's registration and launch are still the
    ones the caller checked: anything that changed since is checked again.
    A service's message also needs its grant for this queen, at this moment.
    One UPDATE decides the claim, so two drains of the same agent cannot
    both take a row. With `resume_token`, the claim also takes that
    agy resume's one message before it registers, in the same transaction:
    neither happens without the other.
    """
    cur = conn.execute(
        "UPDATE messages SET status='pending', delivery_error=NULL, typed_at=? "
        "WHERE id=? AND status='held' AND lineage IS ? "
        "AND id=(SELECT MIN(id) FROM messages WHERE recipient=? AND status='held') "
        "AND (sender NOT GLOB ? || '*' OR EXISTS(SELECT 1 FROM service_grants g JOIN teams t ON t.id=g.team_id "
        "WHERE ? || g.name=messages.sender AND t.queen=messages.recipient)) "
        "AND EXISTS(SELECT 1 FROM recipients WHERE user_id=? AND lineage IS ? AND registered_at=? "
        "AND tmux_pane=? AND tmux_server IS ? AND node IS ? AND flavor IS ? AND agent_id IS ?) "
        "AND (SELECT token || ':' || generation || ':' || state FROM launches WHERE user_id=?) IS ?",
        (time.time(), message_id, registration.get("lineage"), recipient,
         service_credentials.HANDLE_PREFIX, service_credentials.HANDLE_PREFIX, recipient, registration.get("lineage"),
         registration["registered_at"], registration["tmux_pane"], registration.get("tmux_server"),
         registration.get("node"), registration.get("flavor"), registration.get("agent_id"), recipient,
         f"{launch_row['token']}:{launch_row['generation']}:{launch_row['state']}" if launch_row else None),
    )
    if cur.rowcount != 1:
        return None
    if resume_token is not None and not use_resume_exception(conn, resume_token):
        conn.execute("UPDATE messages SET status='held', typed_at=NULL WHERE id=?", (message_id,))
        return None
    return _message(conn.execute("SELECT * FROM messages WHERE id=?", (message_id,)).fetchone())


def head(conn: sqlite3.Connection, recipient: str) -> dict | None:
    row = conn.execute(
        "SELECT * FROM messages WHERE recipient=? AND status='held' ORDER BY id LIMIT 1", (recipient,)
    ).fetchone()
    return _message(row) if row else None


@_writes
def hold_again(conn: sqlite3.Connection, message_id: int, reason: str) -> None:
    """Put a claimed message back at its place in the queue, or cancel it if
    the owner asked for that meanwhile. Only for a claim whose node proved
    that nothing reached the pane."""
    if _cancel_claimed(conn, message_id):
        return
    conn.execute(
        "UPDATE messages SET status='held', held_reason=?, delivery_error=?, "
        "held_since=COALESCE(held_since, ?) WHERE id=? AND status='pending'",
        (reason, reason, time.time(), message_id),
    )


@_writes
def note_reason(conn: sqlite3.Connection, recipient: str, reason: str) -> None:
    """Say why the agent's held messages are still waiting (shown on each)."""
    conn.execute(
        "UPDATE messages SET held_reason=?, delivery_error=? WHERE recipient=? AND status='held' "
        "AND held_reason IS NOT ?",
        (reason, reason, recipient, reason),
    )


@_writes
def hold_failed(conn: sqlite3.Connection, message_id: int, reason: str, lineage: str | None) -> bool:
    """Queue a failed message again, for the recipient's current lineage:
    sending it again is a decision about the agent there now. Its id keeps
    its place: older messages go first."""
    cur = conn.execute(
        "UPDATE messages SET status='held', held_reason=?, delivery_error=?, held_since=?, lineage=? "
        "WHERE id=? AND status='failed'",
        (reason, reason, time.time(), lineage, message_id),
    )
    return cur.rowcount == 1


@_writes
def fail_other_lineages(conn: sqlite3.Connection, recipient: str, lineage: str | None, reason: str,
                        tell: Callable[[list[dict]], list[dict]]) -> list[str]:
    """Fail the held messages sent to an earlier agent under this handle.
    They are never typed into the one registered now; resending one queues
    it for this one. `tell`: see _fail."""
    return _fail(conn, "recipient=? AND lineage IS NOT ?", (recipient, lineage), reason, tell)


@_writes
def fail_held(conn: sqlite3.Connection, recipient: str, reason: str,
              tell: Callable[[list[dict]], list[dict]]) -> list[str]:
    """End every held message to an agent that no longer exists. `tell`: see _fail."""
    return _fail(conn, "recipient=?", (recipient,), reason, tell)


@_writes
def fail_one(conn: sqlite3.Connection, message_id: int, reason: str) -> None:
    """End one held message, without a notice to anyone."""
    _fail(conn, "id=?", (message_id,), reason, lambda failed: [])


def _fail(conn: sqlite3.Connection, where: str, params: tuple, reason: str,
          tell: Callable[[list[dict]], list[dict]]) -> list[str]:
    """Fail the held messages `where` selects and store what `tell` says
    about them. It gets the failed rows, oldest first, and returns
    record_message's fields for each notice. One transaction, so a hub that
    stops here neither loses a notice nor repeats it. Returns who has a
    notice waiting."""
    rows = conn.execute(
        f"UPDATE messages SET status='failed', delivery_error=?, held_reason=NULL WHERE status='held' AND {where} "
        "RETURNING id, sender, recipient, requested_recipient, sender_lineage, sender_session",
        (reason, *params),
    ).fetchall()
    told = tell(sorted(map(dict, rows), key=lambda m: m["id"]))
    for message in told:
        record_message(conn, **message)
    return [message["recipient"] for message in told]


@_writes
def note_typed(conn: sqlite3.Connection, message_id: int, text: str, session: str | None,
               flavor: str | None) -> bool:
    """What is about to be typed for a claimed message, and into which session.
    False, and the message is cancelled, if the owner asked for that since
    the claim: then nothing may be typed."""
    if _cancel_claimed(conn, message_id):
        return False
    conn.execute("UPDATE messages SET typed_text=?, typed_session=?, typed_flavor=? WHERE id=?",
                 (text, session, flavor, message_id))
    return True


CANCELLED = "cancelled by the owner before delivery"


@_writes
def cancel(conn: sqlite3.Connection, message_id: int) -> str | None:
    """Withdraw a message for good and return its status, None if there is
    none. A held or failed one is cancelled at once. One the hub is typing
    now is only marked: it is cancelled when nothing reached the pane
    (hold_again, note_typed). One already typed stays as it is."""
    conn.execute(
        "UPDATE messages SET status='cancelled', delivery_error=? WHERE id=? AND status IN ('held', 'failed')",
        (CANCELLED, message_id))
    conn.execute("UPDATE messages SET cancel_wanted=1 WHERE id=? AND status='pending'", (message_id,))
    row = conn.execute("SELECT status FROM messages WHERE id=?", (message_id,)).fetchone()
    return row["status"] if row else None


@_writes
def withdraw(conn: sqlite3.Connection, client_id: str) -> int | None:
    """Cancel the owner's message with this client id and return its id. If
    it has not arrived, None: its client id is kept, so it is refused when
    it does (messages.WithdrawnMessage)."""
    row = conn.execute("SELECT id FROM messages WHERE sender='owner' AND client_id=?", (client_id,)).fetchone()
    if row is None:
        conn.execute("INSERT OR IGNORE INTO withdrawn_sends(client_id, withdrawn_at) VALUES(?, ?)",
                     (client_id, time.time()))
        return None
    cancel(conn, row["id"])
    return row["id"]


def _cancel_claimed(conn: sqlite3.Connection, message_id: int) -> bool:
    """Cancel a claimed message that the owner withdrew meanwhile."""
    return conn.execute(
        "UPDATE messages SET status='cancelled', delivery_error=?, typed_at=NULL "
        "WHERE id=? AND status='pending' AND cancel_wanted=1", (CANCELLED, message_id)).rowcount == 1


def held_recipients(conn: sqlite3.Connection) -> list[str]:
    return [r[0] for r in conn.execute(
        "SELECT DISTINCT recipient FROM messages INDEXED BY idx_messages_held WHERE status='held'")]


def waiting(conn: sqlite3.Connection, recipient: str, sender: str, context: str) -> bool:
    """Whether a message of this kind is still held for the agent."""
    return conn.execute(
        "SELECT 1 FROM messages WHERE recipient=? AND status='held' AND sender=? AND context=? LIMIT 1",
        (recipient, sender, context)).fetchone() is not None


def held_count(conn: sqlite3.Connection, recipient: str) -> int:
    return conn.execute(
        "SELECT COUNT(*) FROM messages WHERE recipient=? AND status='held'", (recipient,)).fetchone()[0]


# ---- what reached the agent's session ----

def unconfirmed(conn: sqlite3.Connection, recipient: str) -> list[dict]:
    """Messages typed into the agent's harness, in its current lineage, not
    yet seen in a transcript, oldest first. Unknown rows count: their input
    may have landed. A re-registration does not hide them."""
    rows = conn.execute(
        "SELECT m.* FROM messages m JOIN recipients r ON r.user_id=m.recipient "
        "WHERE m.recipient=? AND m.typed_at IS NOT NULL AND m.in_history=0 AND m.lineage IS r.lineage "
        "AND m.status IN ('delivered', 'unknown', 'pending') ORDER BY m.id",
        (recipient,),
    ).fetchall()
    return [{**_message(r), "typed_text": r["typed_text"]} for r in rows]


def consumed_turns(conn: sqlite3.Connection, recipient: str, session: str | None) -> set[str]:
    """The transcript turns of this session already matched to a message."""
    return {r[0] for r in conn.execute(
        "SELECT history_key FROM messages WHERE recipient=? AND typed_session IS ? AND history_key IS NOT NULL",
        (recipient, session))}


@_writes
def mark_in_history(conn: sqlite3.Connection, matched: list[tuple[int, str]]) -> None:
    """Messages matched to their own transcript turns (id, turn key)."""
    conn.executemany("UPDATE messages SET in_history=1, history_key=?, history_wait=0 WHERE id=?",
                     [(key, mid) for mid, key in matched])


@_writes
def mark_waited_for(conn: sqlite3.Connection, message_id: int) -> None:
    """A restart or switch waits for this message in the transcript."""
    conn.execute("UPDATE messages SET history_wait=1 WHERE id=?", (message_id,))


# ---- launches ----

@dataclass(frozen=True)
class Launch:
    generation: int
    token: str  # for the launched process only (config.LAUNCH_ENV)


# A launch token as begin_launch makes it.
_TOKEN = re.compile(r"[0-9a-f]{32}")


def launch_command(command: str, launch: Launch) -> str:
    return config.with_launch_token(command, launch.token)


def missing_token(launch_row: dict | None) -> str | None:
    """Why the launch waits, when the harness registered from the launched
    pane without the launch's token."""
    if not launch_row or launch_row["state"] != "launching" or not launch_row["untokened"]:
        return None
    return (f"its registration from the launched pane sent no launch token: update Buzz on "
            f"{launch_row['node'] or 'its machine'}, then run `buzz register` again from inside the launched "
            "harness")


@_writes
def begin_launch(conn: sqlite3.Connection, user_id: str, kind: str, *, node: str | None, tmux_pane: str,
                 tmux_server: str | None, flavor: str, expected_session: str | None = None,
                 expected_argv: list[str] | None = None, source: dict | None = None,
                 first: str | None = None, keeps_first: bool = True) -> Launch:
    """Record a restart, switch or resume before the pane is (re)spawned,
    with a new token for the launched process (launch_command). An earlier
    launch that never registered is kept under it: if this one is dropped,
    that one holds the agent's messages again. `source` is the agent's row
    before a switch; tries after a failed one keep it. `first` is the plan
    whose conversation agy gets after its start (see set_first). A later start
    of the same agy still gets one that did not arrive, unless not `keeps_first`."""
    row = conn.execute("SELECT * FROM launches WHERE user_id=?", (user_id,)).fetchone()
    # Only the launch just before, never its own earlier one: the pane ran
    # that one's process last, so it is the only one that can still prove itself.
    # One that registered but can still be undone (WAY_BACK), or whose
    # conversation is not there yet (set_first), is kept as well.
    prior = {**dict(row), "prior": None} if row is not None and (
        row["state"] == "launching" or user_id in ways_back(conn) or user_id in first_pending(conn)) else None
    now, lineage, switched_at = time.time(), None, None
    if source is not None:
        source, lineage, switched_at = json.dumps({k: source[k] for k in SESSION_FIELDS}), source["lineage"], now
    elif prior:
        source, lineage, switched_at = prior["source"], prior["source_lineage"], prior["switched_at"]
    started = Launch((row["generation"] if row else 0) + 1, secrets.token_hex(16))
    told = {"plan": first, "which": "message", "state": "waiting", "note": None, "at": now} if first else None
    if row and row["first"] and keeps_first and kind != "switch" and flavor == row["flavor"]:
        told = json.loads(row["first"])
        told = told if told["state"] != "done" else None
    conn.execute(
        "INSERT OR REPLACE INTO launches(user_id, generation, kind, node, tmux_pane, tmux_server, flavor, "
        "expected_session, expected_argv, started_at, state, registered_at, resume_used, token, respawned, prior, source, "
        "source_lineage, switched_at, first) VALUES(?,?,?,?,?,?,?,?,?,?, 'launching', NULL, 0, ?, 0, ?, ?, ?, ?, ?)",
        (user_id, started.generation, kind, node, tmux_pane, tmux_server, flavor, expected_session,
         json.dumps(expected_argv) if expected_argv else None, now, started.token,
         json.dumps(prior) if prior else None, source, lineage, switched_at,
         json.dumps(told) if told else None),
    )
    return started


@_writes
def begin_switch(conn: sqlite3.Connection, recipient: dict, **launch) -> Launch | None:
    """begin_launch for a switch, which keeps the session it leaves as the
    way back. None, and nothing is written, when the agent registered or
    changed since `recipient` was read."""
    row = get_recipient(conn, recipient["user_id"])
    if row is None or any(row[k] != recipient[k] for k in (
            "registered_at", "flavor", "agent_id", "node", "tmux_pane", "tmux_server")):
        return None
    return begin_launch(conn, row["user_id"], "switch", source=row, **launch)


@_writes
def begin_return(conn: sqlite3.Connection, recipient: dict, failed: dict, kind: str, **launch) -> Launch | None:
    """begin_launch for the session before the switch whose launch `failed`.
    The row names that session from the same write on, so its registration
    finds the agent. None, and nothing is written, when anything this was
    decided on has changed: that launch, the agent's row, or the session,
    which another agent may have by now, or which was retired.

    The session it displaces is kept with the failed launch: drop_launch
    puts both back, and until the outcome no other agent gets it (displaced)."""
    user_id, source = recipient["user_id"], failed["source"]
    if _launch_row(conn.execute("SELECT * FROM launches WHERE user_id=?", (user_id,)).fetchone()) != failed \
            or user_id not in ways_back(conn) or get_recipient(conn, user_id) != recipient \
            or conn.execute("SELECT 1 FROM recipients WHERE agent_id=? AND user_id<>?",
                            (source["agent_id"], user_id)).fetchone() \
            or is_retired(conn, agent_id=source["agent_id"]):
        return None
    started = begin_launch(conn, user_id, kind, keeps_first=False, **launch)
    prior = json.loads(conn.execute("SELECT prior FROM launches WHERE token=?", (started.token,)).fetchone()["prior"])
    prior["session"] = {k: recipient[k] for k in SESSION_FIELDS}
    conn.execute("UPDATE launches SET prior=? WHERE token=?", (json.dumps(prior), started.token))
    set_session(conn, user_id, source)
    return started


def ways_back(conn: sqlite3.Connection) -> dict[str, dict]:
    """The session before the switch, for each agent whose last switch can
    still be undone (WAY_BACK)."""
    return {row["user_id"]: json.loads(row["source"]) for row in conn.execute(
        f"SELECT user_id, source FROM launches WHERE {WAY_BACK}")}


def taken_in_since_switch(conn: sqlite3.Connection, user_id: str) -> int:
    """How many messages were typed into the agent since the switch its last
    launch is of, or is a later try of. The session before does not have them."""
    return conn.execute(
        "SELECT COUNT(*) FROM messages JOIN launches ON launches.user_id=messages.recipient WHERE recipient=? "
        "AND typed_at>=switched_at AND status IN ('delivered', 'unknown')", (user_id,)).fetchone()[0]


@_writes
def mark_respawned(conn: sqlite3.Connection, token: str, *, confirmed: bool = True, tmux_pane: str | None = None,
                   tmux_server: str | None = None) -> None:
    """The launch's pane now runs the new process (respawned=1), or may run
    it (2, not `confirmed`: the machine did not say). For a resume, the new
    pane is named here. The launch it replaced is gone for good."""
    if tmux_pane is not None:
        conn.execute("UPDATE launches SET tmux_pane=?, tmux_server=? WHERE token=?", (tmux_pane, tmux_server, token))
    # A harness that registered in the meantime is proof that it runs.
    conn.execute("UPDATE launches SET respawned=CASE state WHEN 'registered' THEN 1 ELSE ? END, prior=NULL "
                 "WHERE token=?", (1 if confirmed else 2, token))


def launch(conn: sqlite3.Connection, user_id: str) -> dict | None:
    return _launch_row(conn.execute("SELECT * FROM launches WHERE user_id=?", (user_id,)).fetchone())


def _launch_row(row: sqlite3.Row | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for key in ("expected_argv", "source", "first"):
        out[key] = json.loads(out[key]) if out[key] else None
    return out


@_writes
def set_first(conn: sqlite3.Connection, token: str, first: dict | None, **changes) -> dict | None:
    """Record what became of the conversation that agy gets after its start;
    returns it. None: it is there.

    `which`: "message", or "files" (the prompt that names its files, after a
    message that did not arrive whole). `state`: "waiting" to be typed,
    "typing" (a hub that stops now does not know), "typed" and not yet seen in
    agy's log, or "done" with something the owner should know. `why`: what
    was wrong with the message, for "files". `note` says what the state does
    not, for the owner; `at` is when it was typed."""
    first = {**first, **changes} if first else None
    conn.execute("UPDATE launches SET first=? WHERE token=?", (json.dumps(first) if first else None, token))
    return first


def firsts(conn: sqlite3.Connection) -> dict[str, dict]:
    """What set_first recorded, by agent."""
    return {row["user_id"]: json.loads(row["first"]) for row in conn.execute(
        "SELECT user_id, first FROM launches WHERE first IS NOT NULL")}


def first_pending(conn: sqlite3.Connection) -> set[str]:
    """The agents that still wait for their conversation."""
    return {user_id for user_id, first in firsts(conn).items() if first["state"] != "done"}


def unregistered_agys(conn: sqlite3.Connection) -> set[str]:
    """The agents whose restart, resume or switch into agy is not registered yet."""
    return {row["user_id"] for row in conn.execute(
        "SELECT user_id FROM launches WHERE state='launching' AND flavor='agy' AND respawned!=0")}


@_writes
def record_switch(conn: sqlite3.Connection, token: str, source: dict, flavor: str, agent_id: str | None,
                  model: str | None, submit_key: str) -> bool:
    """A switch's pane was respawned: its launch and the agent's row say so
    together, or neither does. False when the row was not the agent's any
    more; the launch still holds its messages then. Also False, and nothing
    is written, when the token is not of this agent's present launch."""
    launched = launch_with(conn, token)
    if launched is None or launched["user_id"] != source["user_id"]:
        return False
    mark_respawned(conn, token)
    return record_harness_switch(conn, source, flavor, agent_id, model, submit_key)


def launch_with(conn: sqlite3.Connection, token: str) -> dict | None:
    """The launch that has this token, under whatever handle it is now, or
    None once it was dropped or replaced. Only the token names a launch:
    the generation starts again at 1 after a launch is dropped."""
    return _launch_row(conn.execute("SELECT * FROM launches WHERE token=?", (token,)).fetchone())


@_writes
def drop_launch(conn: sqlite3.Connection, token: str) -> None:
    """Forget a launch whose pane was never respawned. The launch before it
    comes back if that one had not registered when this one began: its pane
    was respawned, and the process there proved itself only if it registered
    with its token since (launch_registered). Otherwise the old harness
    still runs. After a begin_return the agent's row goes back with it, but
    without a session that another agent has by now."""
    row = conn.execute("SELECT user_id, generation, prior, flavor, expected_session FROM launches WHERE token=?",
                       (token,)).fetchone()
    if row is None:
        return
    if row["prior"] is None:
        conn.execute("DELETE FROM launches WHERE token=?", (token,))
        return
    # Under a new generation: anything that checked the dropped launch looks again.
    back = {**json.loads(row["prior"]), "user_id": row["user_id"], "generation": row["generation"] + 1}
    session = back.pop("session", None)
    columns = ", ".join(back)
    conn.execute(f"INSERT OR REPLACE INTO launches({columns}) VALUES({', '.join('?' * len(back))})",
                 tuple(back.values()))
    now = get_recipient(conn, row["user_id"])
    if session is not None and now and (now["flavor"], now["agent_id"]) == (row["flavor"], row["expected_session"]):
        if conn.execute("SELECT 1 FROM recipients WHERE agent_id=? AND user_id<>?",
                        (session["agent_id"], row["user_id"])).fetchone():
            session["agent_id"] = None
        set_session(conn, row["user_id"], session)


@_writes
def drop_restore(conn: sqlite3.Connection, token: str, node: str) -> str | None:
    """Drop the launch of a `buzz restore` on `node` that never ran or is
    over, and return its agent. Any other launch, or one whose harness has
    registered, is left alone."""
    row = conn.execute("SELECT user_id FROM launches WHERE token=? AND node=? AND kind='restore' "
                       "AND state='launching'", (token, node)).fetchone()
    if row is None:
        return None
    drop_launch(conn, token)
    return row["user_id"]


def pending(conn: sqlite3.Connection) -> list[dict]:
    """Every launch that has not registered."""
    return [_launch_row(row) for row in conn.execute("SELECT * FROM launches WHERE state='launching'")]


# The pane of a resume whose new window is still being made.
NEW_PANE = "(new window)"


def completes_launch(row: dict | None, *, token: str | None, node: str | None, tmux_pane: str,
                     tmux_server: str | None, flavor: str | None, agent_id: str | None) -> bool:
    """Whether a registration is the launched harness: it sends back the
    launch's token, which only the launched process has, from the launched
    pane (or, for a resume still being made, its machine), as the expected
    harness and, when the launch knows it, the session the registration
    itself names."""
    if row is None or row["state"] != "launching" or not isinstance(token, str) or not _TOKEN.fullmatch(token):
        return False
    if not secrets.compare_digest(token, row["token"]):
        return False
    return _fits(row, node=node, tmux_pane=tmux_pane, tmux_server=tmux_server, flavor=flavor, agent_id=agent_id)


def claims_launch(row: dict | None, *, token: str | None, node: str | None, tmux_pane: str,
                  tmux_server: str | None, flavor: str | None, agent_id: str | None) -> bool:
    """Whether a registration says it is the pending launch's harness: the
    launched pane, harness and session, proved by its token or not. One
    in the launched pane that does not name its session yet counts too;
    while that pane is not known, only the session tells it from any other.
    It keeps the agent's lineage; only completes_launch releases messages."""
    return row is not None and row["state"] == "launching" and _fits(
        row, node=node, tmux_pane=tmux_pane, tmux_server=tmux_server, flavor=flavor,
        agent_id=agent_id or (None if row["tmux_pane"] == NEW_PANE else row["expected_session"]))


def _fits(row: dict, *, node: str | None, tmux_pane: str, tmux_server: str | None, flavor: str | None,
          agent_id: str | None) -> bool:
    """A registration from the launched pane, harness and session, token aside."""
    if row["node"] != node:
        return False
    if row["tmux_pane"] != NEW_PANE and (row["tmux_pane"], row["tmux_server"]) != (tmux_pane, tmux_server):
        return False
    if flavor != row["flavor"]:
        return False
    return not row["expected_session"] or agent_id == row["expected_session"]


@_writes
def launch_registered(conn: sqlite3.Connection, user_id: str, **proof) -> bool:
    """Complete the pending launch when this registration is the launched
    harness (completes_launch). A registration that comes while the respawn
    is still under way counts: the token proves the process. Returns
    whether it completed the launch."""
    row = launch(conn, user_id)
    if row is not None and row["prior"] and not completes_launch(row, **proof):
        prior = json.loads(row["prior"])
        if completes_launch(prior, **proof):
            # The earlier launch's harness, while a retry is still under way:
            # kept for when the retry fails and that launch comes back.
            prior.update(state="registered", registered_at=time.time(), respawned=1,
                         tmux_pane=proof["tmux_pane"], tmux_server=proof["tmux_server"])
            conn.execute("UPDATE launches SET prior=? WHERE user_id=? AND generation=?",
                         (json.dumps(prior), user_id, row["generation"]))
            return False
    if not completes_launch(row, **proof):
        if row is not None and row["state"] == "launching" and not proof.get("token") and _fits(
                row, **{k: v for k, v in proof.items() if k != "token"}):
            # The launched harness, most likely, through a Buzz too old to send the token.
            conn.execute("UPDATE launches SET untokened=1 WHERE user_id=? AND generation=?",
                         (user_id, row["generation"]))
        return False
    conn.execute(
        "UPDATE launches SET state='registered', registered_at=?, respawned=1, prior=NULL, "
        "tmux_pane=?, tmux_server=? WHERE user_id=? AND generation=?",
        (time.time(), proof["tmux_pane"], proof["tmux_server"], user_id, row["generation"]),
    )
    return True


@_writes
def use_resume_exception(conn: sqlite3.Connection, token: str) -> bool:
    """Take the single message allowed before a verified agy resume registers."""
    cur = conn.execute(
        "UPDATE launches SET resume_used=1 WHERE token=? AND state='launching' AND resume_used=0", (token,)
    )
    return cur.rowcount == 1


@_writes
def give_back_resume_exception(conn: sqlite3.Connection, token: str) -> None:
    """The one message before an agy resume registers was not typed after all."""
    conn.execute("UPDATE launches SET resume_used=0 WHERE token=? AND state='launching'", (token,))


@_writes
def mark_seen(conn: sqlite3.Connection, message_id: int) -> bool:
    """The owner checked that a typed message reached the agent (or does not
    matter): a restart or switch no longer waits for it in the transcript."""
    cur = conn.execute(
        "UPDATE messages SET in_history=1, history_wait=0 WHERE id=? AND status IN ('delivered', 'unknown')",
        (message_id,))
    return cur.rowcount == 1
