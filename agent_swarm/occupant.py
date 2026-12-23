"""Which process a harness switch may kill.

A switch replaces whatever runs in the agent's pane. Pane id, tmux server
and folder stay the same when the agent's harness exits and something else
starts there, so they do not say what would be killed. The switch notes the
harness process when it plans (its pid and start time) and looks again
right before it replaces the pane: only that same process is killed, and
`force` does not change that.

Without `force`, the agent must also still be idle at that moment, on a
fresh look at its screen and not on the hub's last poll.
"""

from __future__ import annotations

import os
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path

from . import activity, harnesses, input_guard, tmux

# Interpreters several harnesses, and any other script, run under: the
# command line has to name the harness.
_INTERPRETERS = frozenset({"node", "bun"})

# Shown with every switch plan.
UNCHECKED = "Buzz cannot check for subagents or background jobs the agent started; a switch can end them"


@dataclass(frozen=True)
class Occupant:
    """The foreground process of a pane. The start time tells it from a
    later process with the same pid."""

    pid: str
    started: str  # as the system reports it, for comparing
    began: float = field(compare=False)  # the same, as epoch seconds
    # Its command line, when the system shows the exact arguments, else empty.
    argv: tuple[str, ...] = field(default=(), compare=False)

    @property
    def key(self) -> str:
        return f"{self.pid}:{self.started}"


def _start(pid: str) -> tuple[str, float] | None:
    """When a process started: the system's own value, and epoch seconds."""
    try:
        # The command name (field 2) may hold spaces and parentheses.
        ticks = Path(f"/proc/{pid}/stat").read_text(errors="replace").rpartition(")")[2].split()[19]
        uptime = float(Path("/proc/uptime").read_text().split()[0])
        return ticks, time.time() - uptime + int(ticks) / os.sysconf("SC_CLK_TCK")
    except (OSError, ValueError, IndexError):
        pass  # no /proc (macOS)
    try:
        shown = subprocess.run(["ps", "-o", "lstart=", "-p", pid], capture_output=True, text=True, check=True,
                               timeout=2, env={**os.environ, "LC_ALL": "C"}).stdout.strip()
        return shown, time.mktime(time.strptime(shown, "%a %b %d %H:%M:%S %Y"))
    except (subprocess.SubprocessError, OSError, ValueError):
        return None


def read(pane: str, flavor: str | None) -> tuple[Occupant | None, str | None]:
    """The agent's harness process in front in its pane, or why it is not known."""
    info = tmux._pane_info(pane)
    job = tmux._foreground(info[0]) if info else None
    if job is None:
        return None, "its pane's foreground program could not be read"
    name, (pid, argv, exact) = info[1], job
    if not input_guard._is_harness(flavor, name, argv) or (
            name in _INTERPRETERS and harnesses.of_command(" ".join(argv)) != flavor):
        return None, f"{name or 'nothing'} is in front in its pane, not the agent's {flavor or 'harness'}"
    start = _start(pid)
    if start is None:
        return None, f"when the {flavor} in its pane started could not be read"
    return Occupant(pid, *start, tuple(argv) if exact else ()), None


def registration(pane: str, flavor: str | None, pid: int) -> str:
    """What to store with a registration sent from harness process `pid`:
    the process, or a value no process matches when it is not in front."""
    found, _ = read(pane, flavor)
    return found.key if found is not None and found.pid == str(pid) else f"{pid}:not in front"


def _resumed_session(argv: tuple[str, ...], flag: str) -> str | None:
    """The session id a harness's command line resumes, or None."""
    for i, arg in enumerate(argv[1:], 1):
        if arg.startswith(flag + "="):
            return arg[len(flag) + 1:]
        if arg == flag and i + 1 < len(argv) and not argv[i + 1].startswith("-"):
            return argv[i + 1]
    return None


def unregistered(occupant: Occupant, row: dict) -> str | None:
    """Why the process is not known to run the session in the agent's `row`,
    or None.

    The process that registered is stored with the registration; a harness
    may change its session and register again, so its command line does not
    count against it. Otherwise the command line decides: a resumed agy
    registers only on its next turn. With neither (the registration did not
    say its process), the process must at least be older than it.
    """
    if row.get("harness_process") == occupant.key:
        return None
    spec = harnesses.get(row["flavor"])
    resumed = _resumed_session(occupant.argv, spec.resume_flag) if spec else None
    if resumed is not None and resumed == row.get("agent_id"):
        return None
    if resumed is None and row.get("harness_process") is None and occupant.began <= row["registered_at"]:
        return None
    what = f"resumed session {resumed}" if resumed else "is not the process that registered the agent"
    return (f"the {row['flavor']} in its pane {what}, so the switch would carry over the wrong conversation; "
            "run `buzz register` from inside it")


def not_idle(pane: str, flavor: str | None, idle_hash: str | None) -> str | None:
    """Why the agent is not idle with an empty input box now, or None.

    `idle_hash`: the screen on which the hub's monitor judged it idle
    (activity.step). A turn that began since then has changed it.
    """
    view, err = input_guard.steady_look(tmux.BACKEND, pane)
    if view is None:
        return f"its screen could not be read ({err})"
    # The input check lets a message into a working harness, which queues it.
    if why := input_guard.busy(view, flavor) or input_guard.refusal(view, flavor, "message"):
        return why
    colored, err = tmux.capture_pane(pane, True)
    if colored is None:
        return f"its screen could not be read ({err})"
    if idle_hash is None or activity.snapshot_hash(activity.strip_colors(colored)) != idle_hash:
        return "its screen changed since the hub last saw it idle"
    return None


def refusal(pane: str, flavor: str | None, planned: Occupant, idle_hash: str | None, force: bool) -> str | None:
    """Why the pane must not be replaced now, or None. The process is
    looked at last, so as little time as possible passes before the kill."""
    if not force and (why := not_idle(pane, flavor, idle_hash)):
        return f"{why} (--force overrides)"
    now, why = read(pane, flavor)
    if now is None:
        return why
    return None if now == planned else f"another {flavor} process took over its pane"
