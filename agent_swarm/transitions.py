"""Before a restart or a switch replaces an agent's harness: did every
message typed into it reach its conversation?

A message is typed, then the harness takes it into its session. A restart
resumes the session from its transcript and a switch carries the transcript
over, so a message typed but not yet in the transcript would be lost. Each
message typed into the agent's lineage and not yet confirmed must match its
own user turn (transcript_check says how). The agent's node looks for them,
because the transcript is on that machine. Matched turns are stored with
their message (history_key), so a turn counts once however often the check
runs, and a re-registration does not reset it. The check runs after the
transition's fence is up: nothing new is typed while the transcript is read.
"""

from __future__ import annotations

from . import db, nodes


def history_gap(conn, row: dict, node: nodes.Node) -> str | None:
    """Why the agent's transition must wait, or None when every message
    typed into it is in its transcript on `node`, the agent's machine. May
    wait for that machine to answer."""
    user_id = row["user_id"]
    waiting = db.held.unconfirmed(conn, user_id)
    if not waiting:
        return None
    if busy := next((m for m in waiting if m["status"] == "pending"), None):
        return f"message {busy['id']} to {user_id} is still being typed; try again in a moment"
    sessions: dict[tuple[str | None, str | None], list[dict]] = {}
    for message in waiting:
        sessions.setdefault((message.get("typed_flavor"), message.get("typed_session")), []).append(message)
    for (flavor, session), messages in sessions.items():
        if gap := _session_gap(conn, row, node, flavor, session, messages):
            return gap
    return None


def _session_gap(conn, row: dict, node: nodes.Node, flavor: str | None, session: str | None,
                 messages: list[dict]) -> str | None:
    user_id = row["user_id"]
    used = db.held.consumed_turns(conn, user_id, session)
    try:
        keys = node.check_typed(row["tmux_pane"], flavor, session, [
            {"typed_text": m["typed_text"], "typed_at": m.get("typed_at"), "attachments": bool(m.get("attachments"))}
            for m in messages], sorted(used))
    except nodes.Unavailable as error:
        for message in messages:
            db.held.mark_waited_for(conn, message["id"])
        return (f"{len(messages)} message(s) typed into {user_id} cannot be checked: {error}; "
                "try again, or mark them seen on the agent page")
    db.held.mark_in_history(conn, [(m["id"], key) for m, key in zip(messages, keys)])
    if len(keys) == len(messages):
        return None
    message = messages[len(keys)]
    db.held.mark_waited_for(conn, message["id"])
    state = "with an unknown outcome " if message["status"] == "unknown" else ""
    return (f"message {message['id']} {state}is not in {user_id}'s transcript yet, so a restart "
            "or switch could lose it; try again once the agent has taken it in, or mark it seen "
            "on the agent page")
