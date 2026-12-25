"""An agy that Buzz replaced and that may not have ended yet, on this machine.

A restart notes it here, by the conversation it has: its pid and start time.
As long as that process runs, nothing starts the conversation a second time.
It need not hold the conversation's lock, so the lock does not say it. The
note is a file: it outlasts the hub, and `buzz restore` reads it too. Buzz
never ends such a process by force.
"""

from __future__ import annotations

import os
import re
import uuid
from pathlib import Path

from . import occupant

_SESSION = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]*")


def _folder() -> Path:
    return Path(os.environ.get("AGENT_SWARM_NODE_HOME", "~/.agent-swarm")).expanduser() / "ending"


def note(session: str | None, process: occupant.Occupant) -> None:
    """Before `process` is replaced. OSError when it cannot be kept."""
    if session and _SESSION.fullmatch(session):
        _folder().mkdir(parents=True, exist_ok=True)
        new = _folder() / f".{session}.{uuid.uuid4().hex}"
        new.write_text(process.key)
        new.replace(_folder() / session)  # a reader sees the old note or this one


def refusal(command: str, replaces: occupant.Occupant | None = None) -> str | None:
    """Why this command must not start now: it names a conversation whose
    agy from before still runs. That is not `replaces`, the process this
    start is to replace: its note can be from a restart that was refused
    after it. A note stays when its process has ended; the start time tells
    that one from any later process."""
    try:
        names = [name for name in os.listdir(_folder()) if not name.startswith(".") and name in command]
    except FileNotFoundError:
        return None
    for name in names:
        try:
            key = (_folder() / name).read_text()
        except FileNotFoundError:
            continue
        pid = key.partition(":")[0]
        if pid.isdigit() and occupant.process_key(int(pid)) == key and not (replaces and replaces.key == key):
            return (f"the agy from before (process {pid}) still runs with this conversation, so Buzz starts no second one. "
                    "Wait until it has ended, or end that process yourself; then try again")
    return None
