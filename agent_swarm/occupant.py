"""Which process a restart or a harness switch may kill.

Both replace whatever runs in the agent's pane. Pane id, tmux server and
folder stay the same when the agent's harness exits and something else
starts there, so they do not say what would be killed. The machine that
has the pane looks at the process in front right before it replaces the
pane: it must be the harness that registered the agent (or one that resumes
the agent's session), and `force` does not change that.

Without `force`, the agent must also still be idle at that moment, on a
fresh look at its screen and not on the hub's last poll.
"""

from __future__ import annotations

import os
import subprocess
import time
from calendar import timegm
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path
from typing import NamedTuple

from . import activity, config, harnesses, input_guard, tmux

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


@dataclass(frozen=True)
class Expected:
    """What the hub knows of the agent whose pane is to be replaced."""

    flavor: str | None
    agent_id: str | None
    registered_at: float | None  # None on another machine than the hub: its clock and the delay are unknown
    harness_process: str | None  # the process that registered (process_key), when its client said it
    idle_hash: str | None  # the screen on which the monitor judged it idle; None: it is not idle
    force: bool
    planned: str | None = None  # a switch: the process (Occupant.key) in front when it planned

    @classmethod
    def of(cls, row: dict, activity_row: dict | None, force: bool, planned: str | None = None) -> Expected:
        seen = activity_row or {}
        return cls(row.get("flavor"), row.get("agent_id"), row["registered_at"], row.get("harness_process"),
                   seen.get("hash") if seen.get("status") == "idle" else None, force, planned)

    def to_wire(self) -> dict:
        """For another machine, which cannot compare its start times with
        the hub's clock."""
        return asdict(replace(self, registered_at=None))


class Refusal(NamedTuple):
    reason: str
    forceable: bool  # `force` would go ahead


def process_key(pid: int) -> str | None:
    """How a client names the harness process it registers from (Occupant.key)."""
    start = _start(str(pid))
    return f"{pid}:{start[0]}" if start else None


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
                               timeout=2, env={**os.environ, "LC_ALL": "C", "TZ": "UTC0"}).stdout.strip()
        return shown, float(timegm(time.strptime(shown, "%a %b %d %H:%M:%S %Y")))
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


def find(pane: str, expected: Expected) -> tuple[str | None, str | None]:
    """(the key of the harness process in front in `pane`, why it is not known
    to be the expected agent's)."""
    now, why = read(pane, expected.flavor)
    return (None, why) if now is None else (now.key, unregistered(now, expected))


def launch_ended(pane: str, token: str) -> bool:
    """Whether a respawned pane has gone back to a plain shell. Until its
    launch ends the pane's own process is `shell ... -c <launch>`, with the
    launch's token (tmux.respawn_pane). A launched process that was left in
    the background has the token in its environment. Whatever cannot be
    read counts as still running."""
    info = tmux._pane_info(pane)
    argv = input_guard.argv_of(info[0])[0] if info else []
    if not argv or any(token in arg for arg in argv):
        return False
    try:
        tty = subprocess.run(["ps", "-o", "tty=", "-p", info[0]], capture_output=True, text=True, check=True,
                             timeout=2).stdout.strip()
        if not tty or tty.startswith("?"):
            return False
        pids = subprocess.run(["ps", "-o", "pid=", "-t", tty], capture_output=True, text=True, check=True,
                              timeout=2).stdout.split()
    except (subprocess.SubprocessError, OSError):
        return False
    return all(pid == info[0] or not _has_in_environment(pid, token) for pid in pids)


def of_launch(pane: str, flavor: str | None, token: str) -> tuple[Occupant | None, str | None]:
    """The harness in front in `pane` if it surely comes from this launch,
    else why that is not known. Only the launch's token in its environment
    says so. Where no environment can be read (macOS) nothing does: ps joins
    the arguments, so a prompt that quotes an option looks like the option."""
    occupant, why = read(pane, flavor)
    if occupant is None:
        return None, why
    try:
        environment = Path(f"/proc/{occupant.pid}/environ").read_bytes()
    except OSError:
        environment = b""
    if not environment:
        return None, f"the environment of the {flavor} in its pane cannot be read here"
    if f"{config.LAUNCH_ENV}={token}".encode() not in environment.split(b"\0"):
        return None, f"the {flavor} in its pane is not the one that was launched"
    return occupant, None


def _has_in_environment(pid: str, token: str) -> bool:
    """Also True when the environment cannot be read (macOS, another user)."""
    try:
        return token.encode() in Path(f"/proc/{pid}/environ").read_bytes()
    except FileNotFoundError:
        return not Path("/proc/self").exists()  # it ended meanwhile
    except OSError:
        return True


def _resumed_session(argv: tuple[str, ...], flag: str) -> str | None:
    """The session id a harness's command line resumes, or None."""
    for i, arg in enumerate(argv[1:], 1):
        if arg.startswith(flag + "="):
            return arg[len(flag) + 1:]
        if arg == flag and i + 1 < len(argv) and not argv[i + 1].startswith("-"):
            return argv[i + 1]
    return None


def unregistered(occupant: Occupant, expected: Expected) -> str | None:
    """Why the process is not known to run the agent's session, or None.

    The process that registered is stored with the registration; a harness
    may change its session and register again, so its command line does not
    count against it. Otherwise the command line decides: a resumed agy
    registers only on its next turn. With neither (an older client), a
    process on the hub's machine must at least be older than the
    registration; on another machine that cannot be told, so it is refused.
    """
    if expected.harness_process == occupant.key:
        return None
    spec = harnesses.get(expected.flavor)
    resumed = _resumed_session(occupant.argv, spec.resume_flag) if spec else None
    if resumed is not None and resumed == expected.agent_id:
        return None
    recorded = expected.harness_process is not None
    if resumed is None and not recorded and expected.registered_at is not None \
            and occupant.began <= expected.registered_at:
        return None
    what = (f"resumed session {resumed}" if resumed
            else "is not the process that registered the agent" if recorded or expected.registered_at is not None
            else "is not proved to be the one that registered: its registration did not name its process")
    return (f"the {expected.flavor} in its pane {what}, so it may be another conversation; "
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
    if why := input_guard.busy(view, flavor) or input_guard.refusal(view, flavor, "command"):
        return why
    colored, err = tmux.capture_pane(pane, True)
    if colored is None:
        return f"its screen could not be read ({err})"
    if idle_hash is None or activity.snapshot_hash(activity.strip_colors(colored)) != idle_hash:
        return "its screen changed since the hub last saw it idle"
    return None


def _wrong_process(pane: str, expected: Expected) -> str | None:
    now, why = read(pane, expected.flavor)
    if now is None:
        return why
    if expected.planned is not None and now.key != expected.planned:
        return f"another {expected.flavor} process took over its pane"
    return unregistered(now, expected)


def refusal(pane: str, expected: Expected) -> Refusal | None:
    """Why the pane must not be replaced now, or None. The process is
    looked at last, so as little time as possible passes before the kill."""
    if why := _wrong_process(pane, expected):
        return Refusal(why, False)
    if expected.force:
        return None
    if why := not_idle(pane, expected.flavor, expected.idle_hash):
        return Refusal(f"{why} (--force overrides)", True)
    return Refusal(why, False) if (why := _wrong_process(pane, expected)) else None
