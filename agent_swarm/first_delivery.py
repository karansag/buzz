"""Give a new agy its conversation as the first message, on its own machine.

A switch writes the text (handoff.write) and starts agy without a prompt. The
hub then asks for it by the id of the plan: it names no file and never has the
text. Buzz types only into an empty input box of the process it launched. A
welcome, trust, login or consent screen is never answered.
"""

from __future__ import annotations

import json
import re

from . import first_message, handoff, input_guard, occupant, tmux

TEXTS = ("message", "files")  # the conversation, or the prompt that names its files
_PLAN_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")


def _text(plan_id: str, which: str) -> str:
    """Raises ValueError with why it cannot be given."""
    if which not in TEXTS or not _PLAN_ID.fullmatch(plan_id or ""):
        raise ValueError("that is no first message")
    path = handoff.first_message_path(plan_id)
    try:
        handoff._refuse_link(handoff.handoff_dir(), path)
        text = json.loads(path.read_text(encoding="utf-8"))[which]
        size = len(text.encode("utf-8"))
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        raise ValueError(f"the conversation's file cannot be read ({type(error).__name__})") from error
    if size > first_message.LIMIT:
        raise ValueError(f"the first message has {size:,} bytes, over the {first_message.LIMIT:,} agy surely takes")
    if not handoff._SEED_MARKER.search(text):
        raise ValueError("the conversation's file is damaged")
    return text


def refusal(pane: str, token: str) -> str | None:
    """Why nothing may be typed into the agy of this launch now, or None."""
    _, why = occupant.of_launch(pane, "agy", token)
    if why:
        return why
    view, err = input_guard.steady_look(tmux.BACKEND, pane)
    if view is None:
        return f"cannot read the pane: {err}"
    # As for a command: not after a draft, which would become a part of the history.
    return input_guard.refusal(view, "agy", "command")


def give(pane: str, token: str, plan_id: str, which: str) -> tuple[bool, str | None]:
    """Type it, once. As tmux.deliver: (False, why) when nothing was typed;
    raises Uncertain when that is not known."""
    try:
        text = _text(plan_id, which)
    except ValueError as error:
        return False, str(error)
    if why := refusal(pane, token):
        return False, why
    return tmux.deliver(pane, text, purpose="message", flavor="agy")


class NotLaunched(ValueError):
    """The process that Buzz launched is not surely there."""


def proven(pane: str, token: str, session: str, plan_id: str, which: str) -> str:
    """As check, but only while the agy of this launch is in front in its pane,
    the same process before and after the log is read."""
    before, why = occupant.of_launch(pane, "agy", token)
    if why:
        raise NotLaunched(why)
    found = check(session, plan_id, which)
    after, why = occupant.of_launch(pane, "agy", token)
    if why or before != after:
        raise NotLaunched(why or "another agy is in its pane now")
    return found


def check(session: str, plan_id: str, which: str) -> str:
    """What agy's own log says of it: "whole", "cut" or "missing". Raises
    handoff.Unreadable when that cannot be told."""
    try:
        text = _text(plan_id, which)
        source = handoff.find_source("agy", session)
    except ValueError as error:
        raise handoff.Unreadable(str(error)) from error
    if source is None:
        return "missing"
    opening, found = text[:len(first_message.OPENING)], "missing"
    marker = handoff._SEED_MARKER.search(text).group(1)
    for record in handoff._records(source):
        content = record.get("content")
        if record.get("type") != "USER_INPUT" or not isinstance(content, str):
            continue
        # The marker is in the first line, so it is there however much was cut.
        if opening in content[:len(opening) + 100] and marker in content[:4000]:
            if first_message.arrived(content, text):
                return "whole"
            found = "cut"
    return found
