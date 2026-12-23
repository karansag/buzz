"""Which messages typed into a harness are in its session's transcript?

This runs on the machine that has the transcript: the hub's own, or a node
(protocol "check_typed"). The transcript stays there. The answer is one key
per message found, and a reason in fixed words when the file cannot be used.

A message is found when a user turn is exactly the typed text (inside Claude
Code's paste wrapper, or up to where a reader clipped it), was logged no
earlier than the message was typed, comes after the turn of the message
before it, and is not already matched to another message.
"""

from __future__ import annotations

import hashlib
import re

from . import handoff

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


def turn_keys(flavor: str | None, session: str | None, messages: list[dict], used: list[str]) -> list[str]:
    """The key of each message's turn, in the order of `messages` (oldest
    first), up to the first message that is not in the transcript.

    `messages` have typed_text, typed_at and attachments; `used` are the keys
    of turns matched before. Raises handoff.Unreadable when the transcript
    cannot be used.
    """
    try:
        source = handoff.find_source(flavor or "", session)
        if source is None:
            raise handoff.Unreadable("its transcript was not found")
        turns = handoff.received_turns(flavor, source, session)
        return _match(messages, turns, set(used))
    except handoff.Unreadable:
        raise
    except OSError as error:
        raise handoff.Unreadable(f"its transcript could not be read: {error.strerror or type(error).__name__}") from error
    except Exception as error:  # noqa: BLE001 - its words may quote the transcript, so only its name goes out
        raise handoff.Unreadable(f"its transcript could not be read ({type(error).__name__})") from error


def _match(messages: list[dict], turns: list[handoff.Turn], used: set[str]) -> list[str]:
    users = [(i, t) for i, t in enumerate(turns) if t.role == "user"]
    at, keys = 0, []
    for message in messages:
        since = (message.get("typed_at") or 0) - CLOCK_SKEW
        hit = next((n for n in range(at, len(users))
                    if (users[n][1].ts is None or users[n][1].ts >= since)
                    and _key(*users[n]) not in used and _is_turn_for(message, users[n][1])), None)
        if hit is None:
            break
        keys.append(_key(*users[hit]))
        used.add(keys[-1])
        at = hit + 1
    return keys
