"""Restart running agents in place, e.g. after a harness update.

Each agent's pane is respawned (`tmux respawn-pane -k`): its processes are
killed and a fresh login shell starts in the same pane, same pane id, in the
directory the harness ran in. The harness's resume command for the agent's
session id (restore.resume_command) runs in that shell, so the agent comes
back with its conversation and re-registers under the same handle with the
newly installed harness.

What does not survive: anything the agent was running in that pane, such as
background shells, watchers, or a half-finished turn. So by default only
agents observed idle by the hub are eligible. Unknown, missing, stopped or
busy activity is skipped unless --force overrides the activity guard; pane
identity and resumability checks still apply.
"""

from __future__ import annotations

import shlex
from dataclasses import dataclass, field

from . import restore, rex, tmux

# Allow-list: uncertainty or a newly introduced activity state is not idle.
RESTARTABLE_ACTIVITY = {"idle"}


@dataclass
class Restart:
    handle: str
    pane: str
    cwd: str = ""
    # It can hold the owner's keys (config.shown_command): show `launch`.
    command: str | None = field(default=None, repr=False)
    shown: str | None = None
    skip: str | None = None  # why it will not be restarted
    forceable_activity: str | None = None

    @property
    def launch(self) -> str:
        """What the restart runs, as others may see it."""
        return f"cd {shlex.quote(self.cwd)} && {self.shown}"


def plan(r: dict, pane: dict | None, node: str, server: str, force: bool = False) -> Restart:
    """How to restart one agent, or why it is skipped.

    `r` is the hub's row (with `activity`); `pane` is what this machine's
    tmux shows at the row's pane id, or None when it shows nothing there.
    """
    item = Restart(r["user_id"], r.get("tmux_pane") or "")
    if r.get("node") != node or r.get("tmux_server") != server:
        pane = None
    status = (r.get("activity") or {}).get("status")
    if rex.is_block(item.pane):
        item.skip = rex.NO_RESTART
    elif pane is None:
        item.skip = f"its pane is not in this machine's tmux (node {r.get('node')})"
    elif pane["command"] in tmux.SHELL_COMMANDS:
        item.skip = f"no harness is running in its pane; `buzz restore {item.handle}` resumes it there"
    elif not r.get("agent_id"):
        item.skip = "no session id, so it could not be resumed"
    elif (launch := restore.resume_launch(r)) is None:
        item.skip = f"no resume command for {r.get('flavor')}"
    elif status not in RESTARTABLE_ACTIVITY and not force:
        item.forceable_activity = status or "unknown"
        activity = status.replace("_", " ") if status else "unknown (no activity report)"
        item.skip = f"activity is {activity}; only observed-idle agents restart by default (--force overrides)"
    elif not (cwd := pane.get("cwd") or r.get("cwd")):
        item.skip = "the hub does not know which folder the harness runs in"
    else:
        item.cwd, item.command, item.shown = cwd, launch.command, launch.shown
    return item
