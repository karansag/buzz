"""Before a restart or a switch replaces an agent's harness: did every
message typed into it reach its conversation?

A message is typed, then the harness takes it into its session. A restart
resumes the session from its transcript and a switch carries the transcript
over, so a message typed but not yet in the transcript would be lost. Each
message typed into the agent's lineage and not yet confirmed must match its
own user turn: the turn is exactly the typed text (inside Claude Code's
paste wrapper, or up to where a reader clipped it), logged no earlier than
the message was typed, and not already matched to another message. Matched
turns are stored with their message (history_key), so a turn counts once
however often the check runs, and a re-registration does not reset it. The
check runs after the transition's fence is up: nothing new is typed while
the transcript is read.
"""

from __future__ import annotations

import hashlib
import re

from . import db, handoff

# How much earlier than the hub's clock a harness may log a turn (another
# machine's clock).
CLOCK_SKEW = 30.0

_WRAPPED = re.compile(r"^\s*<pasted_content[^>]*>\s*(.*?)\s*</pasted_content[^>]*>\s*$", re.S)
_CLIPPED = re.compile(r"…\[clipped \d+ chars\]$")


def _flat(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _is_turn_for(message: dict, turn: handoff.Turn) -> bool:
    typed = _flat(message.get("typed_text") or "")
    if not typed:
        return False
    found = _WRAPPED.match(turn.text)
    shown = _flat(found.group(1) if found else turn.text)
    if clip := _CLIPPED.search(shown):
        kept = shown[:clip.start()].rstrip()
        return bool(kept) and typed.startswith(kept)
    if shown == typed:
        return True
    # The node puts attachment paths after the text.
    return bool(message.get("attachments")) and shown.startswith(typed + " ")


def _key(index: int, turn: handoff.Turn) -> str:
    digest = hashlib.sha256(turn.text.encode()).hexdigest()[:16]
    return f"{turn.ts:.3f}:{digest}" if turn.ts is not None else f"#{index}:{digest}"


def history_gap(conn, row: dict, turns: list[handoff.Turn] | None = None) -> str | None:
    """Why the agent's transition must wait, or None when every message
    typed into it is in its transcript.

    `turns`: the current session's transcript already read (a switch has
    it from its plan); otherwise it is read here.
    """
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
        if gap := _session_gap(conn, row, flavor, session, messages, turns):
            return gap
    return None


def _session_gap(conn, row: dict, flavor: str | None, session: str | None, messages: list[dict],
                 turns: list[handoff.Turn] | None) -> str | None:
    user_id = row["user_id"]
    if turns is None or session != row.get("agent_id") or flavor != row.get("flavor"):
        why = "its transcript was not found"
        turns = None
        try:
            if (source := handoff.find_source(flavor or "", session)) is not None:
                turns = handoff.received_turns(flavor, source, session)
        except (OSError, ValueError) as error:  # not a file to trust, or over the read limits
            why = str(error)
        if turns is None:
            for message in messages:
                db.held.mark_waited_for(conn, message["id"])
            return (f"{len(messages)} message(s) typed into {user_id} cannot be checked: {why}; "
                    "try again, or mark them seen on the agent page")
    users = [(i, t) for i, t in enumerate(turns) if t.role == "user"]
    used = db.held.consumed_turns(conn, user_id, session)
    at, matched = 0, []
    for message in messages:
        since = (message.get("typed_at") or 0) - CLOCK_SKEW
        hit = next((n for n in range(at, len(users))
                    if (users[n][1].ts is None or users[n][1].ts >= since)
                    and _key(*users[n]) not in used and _is_turn_for(message, users[n][1])), None)
        if hit is None:
            db.held.mark_in_history(conn, matched)
            db.held.mark_waited_for(conn, message["id"])
            state = "with an unknown outcome " if message["status"] == "unknown" else ""
            return (f"message {message['id']} {state}is not in {user_id}'s transcript yet, so a restart "
                    "or switch could lose it; try again once the agent has taken it in, or mark it seen "
                    "on the agent page")
        key = _key(*users[hit])
        used.add(key)
        matched.append((message["id"], key))
        at = hit + 1
    db.held.mark_in_history(conn, matched)
    return None
