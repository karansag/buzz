"""Agents that cannot take messages: why, in plain words, and who hears of it.

The hub holds a message while something is in its way and types it as soon as
that is gone. Most go in within seconds. What is still in the way after
LINE_AFTER needs a person, so every reason counts here, also one this file
does not know, except those that pass by themselves (passes).
"""

from __future__ import annotations

import os
import re
import time
from pathlib import Path

CONTEXT = "cannot take messages"
# Two steps, in seconds that the agent was seen blocked: the line on the page,
# then the owner's notification and the queen's message.
LINE_AFTER = 600.0
PUSH_AFTER = 600.0
# The most that one look adds to that time: while the hub was stopped or its
# machine slept, nobody saw the agent blocked.
LONGEST_STEP = 15.0
# One report covers the agents that are due within this time.
TOGETHER = 120.0
# messages.notify of the hub's own notifications: they are not the agent's
# (`buzz notify`, 1), so they do not count toward its limit.
FROM_HUB = 2

# The machine is away, the agent is not running, or it is being started: that time does not count.
_AWAY = re.compile(r"recipient offline: |\S+ is being started, replaced or stopped")
_NOT_RUNNING = re.compile(r"recipient offline: (?:pane \S+ (?:no longer exists|is a bare shell)|its pane is from an earlier)")
NOT_RUNNING = "it is not running, and Buzz did not stop it"
# Not looked at yet, or something else has the pane for a moment: this says nothing, unless it lasts.
LONGEST_INPUT = 1800.0
_NOTHING = re.compile(r"not typed yet|another input to its pane is still going on")

UNKNOWN_SCREEN = "its screen shows something that Buzz does not know"
# First match wins. Only fixed words: a reason can quote the agent's screen, and
# these go out in the hub's name.
_WHY = [(re.compile(pattern), said) for pattern, said in (
    (r"waiting for \S+ to register after its (switch|restart|resume|restore)\b", "it did not register after its {}"),
    (r"conversation (?:is not|was) (?:handed over|typed)", "it did not get its conversation after its switch"),
    (r"another input to its pane|not typed yet", "another input to its terminal does not end"),
    (r"asks for feedback", "a question on its screen waits for an answer"),
    (r"older Buzz", "its machine runs an older Buzz"),
    (r"input box is under the cursor", UNKNOWN_SCREEN),
    (r"a menu is open", "a menu is open in its terminal"),
    (r"waiting at |part of a prompt is open|a dialog is open", "a question on its screen waits for an answer"),
    (r"copy mode", "its terminal is scrolled back (copy mode)"),
    (r"pane too small", "its pane is too small"),
    (r"is in front|came to the front", "another program is in front in its terminal"),
    (r"cannot observe|cannot read the pane", "Buzz cannot read its screen"),
)]


def _bare(reason: str | None) -> str:
    return (reason or "not typed yet").removeprefix("held: ")


def away(reason: str | None) -> bool:
    return bool(_AWAY.match(_bare(reason)))


def not_running(reason: str | None) -> bool:
    return bool(_NOT_RUNNING.match(_bare(reason)))


def says_nothing(reason: str | None) -> bool:
    return bool(_NOTHING.match(_bare(reason)))


def why(reason: str) -> str:
    """What is in the way, for a reason that is not `away`."""
    for pattern, said in _WHY:
        if found := pattern.search(_bare(reason)):
            return said.format(*found.groups())
    return "Buzz cannot type into its terminal"


def _one(row: dict) -> str:
    return (f"{row['user_id']} has not taken messages for {int(row['blocked'] // 60)} min: {row['why']}. "
            f"{row['waiting']} waiting.")


def message(rows: list[dict]) -> str:
    """`rows`: the agents, each with the seconds it was `blocked`, `why` and how many are `waiting`."""
    if len(rows) == 1:
        return _one(rows[0])
    return "\n".join([f"{len(rows)} agents cannot take messages.", "", *(f"- {_one(r)}" for r in rows)])


# ---- screens that Buzz does not know ----

SAVE_AFTER = 60.0
SCREEN_ROWS = 30
SCREEN_BYTES = 8192
SCREENS_KEPT = 50
SCREEN_DAYS = 14
# A login screen can show a code or a link that lets others in: never keep one.
_LOGIN = re.compile(r"\b(?:log|sign)[ -]?(?:in|on)\b|\blogin|authenticat|authoriz|\boauth|verification|one-time|\bcode:|"
                    r"\bapi key|password|passphrase|\btoken\b(?!s)|https?://", re.I)
_ESCAPES = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|.)")


def save_screen(folder: Path, user_id: str, flavor: str | None, colored: str, now: float) -> Path | None:
    """Keep the bottom of a screen without a known input box, with its colors,
    so that the next unknown prompt can be learned from what was really there.
    It can hold parts of the conversation: only this user may read it. None:
    not kept, because it may be a login screen."""
    if _LOGIN.search(_ESCAPES.sub("", colored)):
        return None
    folder.mkdir(mode=0o700, exist_ok=True)
    folder.chmod(0o700)
    text = "\n".join(colored.rstrip().split("\n")[-SCREEN_ROWS:]).encode(errors="replace")[-SCREEN_BYTES:]
    stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(now))
    name = re.sub(r"[^\w.-]", "_", f"{stamp}-{flavor or 'generic'}-{user_id}")
    path = folder / f"{name}.ansi"
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600), "wb") as out:
        out.write(text)
    drop_old_screens(folder, now)
    return path


def drop_old_screens(folder: Path, now: float) -> None:
    """Keep the newest few, and none older than SCREEN_DAYS."""
    oldest = time.strftime("%Y%m%d-%H%M%S", time.localtime(now - SCREEN_DAYS * 86400))
    screens = sorted(folder.glob("*.ansi"))
    for i, screen in enumerate(screens):
        if i < len(screens) - SCREENS_KEPT or screen.name < oldest:
            screen.unlink(missing_ok=True)
