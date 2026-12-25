"""Which conversation the agy of a launch has open, from the kernel.

agy runs its start hook only for a new conversation, and only where the hook
is installed, so after a restart or a switch it may never register. But it
holds a lock on presence/<id>.lock as long as it has a conversation open. The
launch's token says which process it is, and that process's own list of open
files says which conversation. Buzz only reads these: it takes no lock and
opens no file of agy.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import NamedTuple

from . import first_delivery, harnesses, occupant

_LOCK = re.compile(r"([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.lock")
_HELD = re.compile(r"^lock:\s*\d+: FLOCK\s+\S+\s+WRITE\s", re.M)


class Open(NamedTuple):
    session: str
    process: str  # Occupant.key
    found: str | None  # what first_delivery.check says, when it was asked


class Unknown(Exception):
    """Why it cannot be told."""


def locked(pid: str) -> set[str]:
    """The conversations whose lock this process holds, in the agy folder
    whose logs Buzz reads."""
    folder, found = harnesses.home("agy").resolve() / "presence", set()
    try:
        for entry in Path(f"/proc/{pid}/fd").iterdir():
            try:
                path = Path(os.readlink(entry))
                if path.parent == folder and (name := _LOCK.fullmatch(path.name)) \
                        and _HELD.search(Path(f"/proc/{pid}/fdinfo/{entry.name}").read_text()):
                    found.add(name.group(1))
            except FileNotFoundError:  # closed meanwhile
                continue
    except OSError as error:
        raise Unknown(f"the open files of its agy cannot be read ({type(error).__name__})") from error
    return found


def _look(pane: str, token: str) -> tuple[occupant.Occupant, str]:
    """The process of this launch in front in the pane, and its one conversation."""
    process, why = occupant.of_launch(pane, "agy", token)
    if process is None:
        raise Unknown(why)
    sessions = locked(process.pid)
    if len(sessions) != 1:
        raise Unknown("its agy has more than one conversation open" if sessions else "its agy shows no open conversation")
    return process, *sessions


def of_launch(pane: str, token: str, plan_id: str | None = None, which: str | None = None) -> Open:
    """With `plan_id`, also what the conversation's log says of what that
    switch gave it. The process and its lock are the same before and after."""
    before = _look(pane, token)
    process, session = before
    try:
        found = first_delivery.check(session, plan_id, which) if plan_id else None
    except (OSError, ValueError) as error:
        raise Unknown(f"agy's log cannot be read ({type(error).__name__})") from error
    if _look(pane, token) != before:
        raise Unknown("another agy or another conversation is in its pane now")
    return Open(session, process.key, found)
