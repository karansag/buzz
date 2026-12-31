"""Save this machine's tmux layout and agents, and bring them back after a reboot.

A snapshot records every tmux session, window, and pane, with each pane's
working directory, and for each pane running a registered agent the harness
session id that resumes it (`claude --resume ID`, `codex resume ID`, ...).
The session id, not the directory, says which conversation a pane held, so
agents sharing a directory come back as themselves. Restore registers each
resumed agent to its new pane with the same session id, and the hub gives it
its old handle, so new pane ids do not matter.

Restoring creates what is missing and launches the agents. It never touches
a pane that is running something: it only types into a bare shell, such as
one tmux-resurrect put back at the same position.
"""

from __future__ import annotations

import json
import os
import shlex
import subprocess
import termios
import time
from collections.abc import Generator, Iterable
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from . import activity, config, ending, harnesses, occupant, tmux

SNAPSHOT_DIR = Path("~/.agent-swarm/snapshots").expanduser()
KEEP = 100

# Models the hub records when an agent registered without saying its model.
PLACEHOLDER_MODELS = {"claude-code", "gpt-5-codex"}

PANE_FORMAT = "\t".join([
    "#{session_name}", "#{window_index}", "#{window_name}", "#{window_layout}",
    "#{pane_index}", "#{pane_id}", "#{pane_current_path}", "#{pane_current_command}",
])


def read_layout() -> list[dict]:
    """Every pane in the running tmux server, in session/window/pane order."""
    out = tmux._tmux_out("list-panes", "-a", "-F", PANE_FORMAT)
    rows = []
    for line in (out or "").splitlines():
        parts = line.split("\t")
        if len(parts) != 8:
            continue
        session, window, wname, layout, pane, pane_id, cwd, command = parts
        if session == "buzz-shell":  # routes/shell.py makes it again when asked
            continue
        rows.append({
            "session": session, "window": int(window), "window_name": wname,
            "layout": layout, "pane": int(pane), "pane_id": pane_id,
            "cwd": cwd, "command": command,
        })
    return rows


def capture(rows: list[dict], recipients: list[dict], node: str, server: str) -> dict:
    """A snapshot of `rows` (from read_layout), naming the agent in each pane.

    An agent counts only if the hub binds it to that pane in this tmux server
    and the pane runs something other than a shell: a registration left on a
    pane whose harness exited is not a running agent.
    """
    by_pane = {
        r["tmux_pane"]: r for r in recipients
        if r.get("node") == node and r.get("tmux_server") == server
    }
    sessions: dict[str, dict] = {}
    for row in rows:
        session = sessions.setdefault(row["session"], {"name": row["session"], "windows": {}})
        window = session["windows"].setdefault(row["window"], {
            "index": row["window"], "name": row["window_name"],
            "layout": row["layout"], "panes": [],
        })
        pane = {"index": row["pane"], "cwd": row["cwd"], "command": row["command"]}
        r = by_pane.get(row["pane_id"])
        if r and r.get("agent_id") and row["command"] not in tmux.SHELL_COMMANDS:
            pane["agent"] = {
                "handle": r["user_id"], "flavor": r.get("flavor"),
                "agent_id": r["agent_id"], "model": r.get("model"),
                "effort": r.get("effort"), "effort_pinned": r.get("effort_pinned"),
            }
        window["panes"].append(pane)
    return {
        "version": 1,
        "node": node,
        "tmux_server": server,
        "taken_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "sessions": [
            {"name": s["name"], "windows": sorted(s["windows"].values(), key=lambda w: w["index"])}
            for s in sessions.values()
        ],
    }


def agents_in(snapshot: dict) -> list[dict]:
    return [
        p["agent"] for s in snapshot["sessions"] for w in s["windows"]
        for p in w["panes"] if p.get("agent")
    ]


def save(snapshot: dict, directory: Path = SNAPSHOT_DIR) -> Path | None:
    """Write the snapshot; None when it matches the newest one already saved."""
    directory.mkdir(parents=True, exist_ok=True)
    files = sorted(directory.glob("*.json"))
    if files:
        try:
            last = json.loads(files[-1].read_text())
        except (OSError, ValueError):
            last = None
        if last and {**last, "taken_at": None} == {**snapshot, "taken_at": None}:
            return None
    stamp = datetime.now().strftime("%Y%m%dT%H%M%S%f")
    path = directory / f"{stamp}.json"
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(snapshot, indent=1) + "\n")
    temporary.replace(path)
    for old in sorted(directory.glob("*.json"))[:-KEEP]:
        old.unlink()
    return path


def pick(directory: Path, current_server: str | None) -> Path | None:
    """The newest snapshot taken under another tmux server than the running one.

    Snapshots keep being taken after a reboot, of the new near-empty server;
    the one to restore is the last one of the server that went away.
    """
    for path in sorted(directory.glob("*.json"), reverse=True):
        try:
            server = json.loads(path.read_text()).get("tmux_server")
        except (OSError, ValueError):
            continue
        if server != current_server:
            return path
    return None


def resume_command(agent: dict) -> str | None:
    """The command of resume_launch. It can hold the owner's keys: never show it."""
    launch = resume_launch(agent)
    return launch and launch.command


def resume_launch(agent: dict) -> config.Launch | None:
    """The command that resumes this agent's session, or None for an unknown harness.

    Flags match a dashboard spawn (harnesses.HARNESSES), so a restored agent
    runs with the same permissions as a newly spawned one.
    """
    flavor, sid = agent.get("flavor"), shlex.quote(agent["agent_id"])
    model = agent.get("model")
    model = None if not model or model in PLACEHOLDER_MODELS else shlex.quote(model)
    spec = harnesses.get(flavor)
    if spec is None:
        return None
    configured = config.harness_command(flavor)
    parts = [spec.resume_flag, sid]
    if spec.startup_args:
        parts.append(spec.startup_args)
    if model and spec.resume_takes_model:
        parts += [spec.model_flag, model]
    # Only a level set for this agent: one that came from the owner's
    # default is left to follow that default.
    if spec.resume_takes_effort and agent.get("effort_pinned") and agent.get("effort") in spec.efforts:
        parts.append(harnesses.effort_args(flavor, agent["effort"]))
    if configured is not None:
        # The owner's own command carries its own flags.
        return config.Launch.of(configured, spec.binary, parts)
    args = spec.launch_args if spec.resume_args is None else spec.resume_args
    if args:
        parts.append(args)
    parts += [f for f in spec.if_supported if harnesses.harness_accepts(spec.binary, f)]
    return config.Launch.of(configured, spec.binary, parts)


@dataclass
class Step:
    """One thing restore does. `argv` is a tmux command; `launch` types a command into a pane."""
    describe: str
    argv: list[str] | None = None
    target: str | None = None
    # It can hold the owner's keys (config.shown_command): print `shown`.
    launch: str | None = field(default=None, repr=False)
    # The folder it is typed for: the pane's shell changes to it first.
    cwd: str | None = None
    shown: str | None = None
    # After new-session: the window index its first window must end up at.
    place: tuple[str, int] | None = None
    # A failed creation/split must prevent launches into an incomplete window.
    window: str | None = None
    # For a launch: the agent it resumes, registered to its new pane afterwards.
    # A launch with no target goes into the pane the previous step created
    # (a creation step whose argv prints the pane id with -P).
    agent: dict | None = None


def _target(session: str, window: int, pane: int | None = None) -> str:
    # "=" makes tmux match the session name exactly, not as a prefix.
    return f"={session}:{window}" + (f".{pane}" if pane is not None else "")


def running_sessions(recipients: list[dict], candidates: Iterable[dict] = ()) -> set[str]:
    """Session ids that are running right now, so restore never starts a second copy.

    Two processes resuming one session both write its transcript. The hub
    knows which agents are alive in a pane; the process list catches a
    session resumed by id that never registered.
    """
    ids = {r["agent_id"] for r in recipients if r.get("alive") and r.get("agent_id")}
    try:
        ps = subprocess.run(["ps", "-A", "-o", "args="], capture_output=True, text=True,
                            check=True, timeout=5).stdout
    except (subprocess.SubprocessError, FileNotFoundError, OSError):
        return ids
    words = set(ps.split())
    return ids | {r["agent_id"] for r in [*recipients, *candidates] if r.get("agent_id") in words}


def plan(snapshot: dict, live: list[dict], running: set[str] = frozenset(), *,
         retired: set[str] = frozenset()) -> list[Step]:
    """What to do to bring `live` (read_layout) back to `snapshot`.

    Missing sessions and windows are created with their panes and layout.
    Existing windows are not reshaped: an agent goes back only into a pane at
    its old position that holds a bare shell. A session in `running` is
    already running somewhere and is never started again.
    """
    live_windows = {(r["session"], r["window"]) for r in live}
    live_panes = {(r["session"], r["window"], r["pane"]): r for r in live}
    live_sessions = {r["session"] for r in live}
    scheduled = set(running)
    steps: list[Step] = []
    for session in snapshot["sessions"]:
        name = session["name"]
        for window in session["windows"]:
            idx, panes = window["index"], window["panes"]
            target = _target(name, idx)
            first_step = len(steps)
            created = (name, idx) not in live_windows
            if created:
                first_cwd = panes[0]["cwd"]
                if name not in live_sessions:
                    steps.append(Step(
                        f"create session {name} with window {idx} ({window['name']})",
                        ["new-session", "-d", "-s", name, "-n", window["name"],
                         "-c", first_cwd, "-x", "220", "-y", "50"],
                        place=(name, idx),
                    ))
                    live_sessions.add(name)
                else:
                    steps.append(Step(
                        f"create window {name}:{idx} ({window['name']})",
                        ["new-window", "-d", "-t", _target(name, idx), "-n", window["name"],
                         "-c", first_cwd],
                    ))
                steps.append(Step(
                    f"set pane numbering for {name}:{idx}",
                    ["set-window-option", "-t", target, "pane-base-index", str(panes[0]["index"])],
                ))
                # Splitting the highest-numbered pane puts the new one after it,
                # so panes come back in their saved order.
                for prev, pane in zip(panes, panes[1:]):
                    steps.append(Step(
                        f"split {name}:{idx} for pane {pane['index']}",
                        ["split-window", "-d", "-t", _target(name, idx, prev["index"]),
                         "-c", pane["cwd"]],
                    ))
                    # Repeatedly halving the last pane runs out of space after
                    # a handful of splits. Spread panes out before splitting again.
                    steps.append(Step(
                        f"make room in {name}:{idx}",
                        ["select-layout", "-t", target, "tiled"],
                    ))
                if len(panes) > 1:
                    steps.append(Step(
                        f"layout {name}:{idx}",
                        ["select-layout", "-t", _target(name, idx), window["layout"]],
                    ))
            for pane in panes:
                agent = pane.get("agent")
                if not agent:
                    continue
                label = f"{name}:{idx}.{pane['index']}"
                who = f"{agent['handle']} ({agent['flavor']}) at {label}"
                if agent["agent_id"] in retired:
                    steps.append(Step(f"skip {who}: its session was retired"))
                    continue
                launch = resume_launch(agent)
                if launch is None:
                    steps.append(Step(f"skip {who}: no resume command for this harness"))
                    continue
                if agent["agent_id"] in scheduled:
                    steps.append(Step(f"skip {who}: its session is already running"))
                    continue
                if not created:
                    current = live_panes.get((name, idx, pane["index"]))
                    if current is None:
                        steps.append(Step(f"skip {who}: window exists without that pane"))
                        continue
                    if current["command"] not in tmux.SHELL_COMMANDS:
                        steps.append(Step(f"skip {who}: pane is running {current['command']}"))
                        continue
                steps.append(Step(
                    f"resume {who}",
                    target=_target(name, idx, pane["index"]),
                    launch=launch.command, cwd=pane["cwd"],
                    shown=f"cd {shlex.quote(pane['cwd'])} && {launch.shown}",
                    agent=agent,
                ))
                scheduled.add(agent["agent_id"])
            for step in steps[first_step:]:
                step.window = target
    return steps


def _place_first_window(session: str, index: int) -> None:
    """Move a new session's only window to `index`; it starts at base-index."""
    out = subprocess.run(
        ["tmux", "display-message", "-p", "-t", f"={session}:", "#{window_index}"],
        capture_output=True, text=True, check=True, timeout=10,
    )
    if int(out.stdout.strip()) != index:
        subprocess.run(
            ["tmux", "move-window", "-s", f"={session}:", "-t", _target(session, index)],
            capture_output=True, text=True, check=True, timeout=10,
        )


def _shell_starting(tty: str) -> bool:
    """Whether the shell on `tty` still runs its startup files, so a command
    typed into it is waiting to be run.

    An interactive bash, zsh or fish takes its terminal out of line mode when
    it first reads a command. A plain sh never does, and always looks so.
    """
    try:
        fd = os.open(tty, os.O_RDONLY | os.O_NOCTTY | os.O_NONBLOCK)
    except OSError:
        return False
    try:
        return bool(termios.tcgetattr(fd)[3] & termios.ICANON)
    except termios.error:
        return False
    finally:
        os.close(fd)


# How long a new pane may take to start its shell.
PANE_WAIT = 5.0
# How long a launched harness may take to start.
WAIT = 30.0
# How long it may take when the shell it was typed into is itself slow to
# start, and how long after that the shell has to run it.
SHELL_WAIT = 120.0
SHELL_GRACE = 5.0
# How long a resumed harness is watched for a startup prompt or an early exit.
SETTLE = 10.0
# Seconds between two looks at a pane.
LOOK = 0.5


def _watch(pane: str, wait: float, settle: float, *, shell_wait: float,
           expected_flavor: str | None) -> Generator[None, None, tuple[str, str | None]]:
    """Watch a harness launched into `pane` come up, one look per step, so
    that several can be watched at once. Returns ("ok", None), ("blocked", why)
    while it waits at a workspace trust prompt, ("ended", why) once it ran and
    left the pane's shell, or ("failed", why).

    It has `wait` seconds to start. While the shell itself is still starting
    it has up to `shell_wait`, and then a moment to run the command typed into
    it. A program that is not `expected_flavor` is not the harness: a shell's
    startup files may run one in the foreground. The harness is then watched
    until `settle` seconds after it was first seen running: a trust prompt
    shows a moment after the process starts, and declining it ends the harness.
    """
    began = time.monotonic()
    deadline = began + wait
    while True:
        out = tmux._tmux_out("display-message", "-p", "-t", pane, "#{pane_current_command}\t#{pane_tty}")
        if out is None:
            return "failed", "its pane is gone"
        command, _, tty = out.strip().partition("\t")
        if tmux.harness_matches(expected_flavor, command):
            break
        now = time.monotonic()
        if now - began < shell_wait and _shell_starting(tty):
            deadline = max(deadline, now + SHELL_GRACE)
        elif now >= deadline:
            if command not in tmux.SHELL_COMMANDS:
                return "failed", f"expected {expected_flavor}, but the pane runs {command}"
            return "failed", f"its harness did not start within {now - began:.0f}s"
        yield
    settled = time.monotonic() + settle
    while True:
        screen = tmux._tmux_out("capture-pane", "-p", "-J", "-t", pane)
        command = tmux._tmux_out("display-message", "-p", "-t", pane, "#{pane_current_command}")
        if screen is None or command is None:
            return "failed", "its pane is gone"
        if command.strip() in tmux.SHELL_COMMANDS:
            return "ended", "its harness started and exited; see the pane"
        prompt = activity.trust_prompt(screen) or activity.downgrade_prompt(screen)
        if prompt or time.monotonic() >= settled:
            if not tmux.harness_matches(expected_flavor, command.strip()):
                return "failed", f"expected {expected_flavor}, but the pane runs {command.strip()}"
            if prompt:
                return "blocked", (f"waiting at {prompt}. Answer it in that pane or the dashboard's "
                                   "terminal view; the hub holds messages back until then")
            return "ok", None
        yield


def time_limit(agents: int, stagger: float) -> float:
    """The longest `apply` should take to restore `agents`. They are watched
    side by side, so the waits count once. For each the hub looks at the
    machine before the launch, and may take a moment to register it."""
    return 60 + SHELL_WAIT + SHELL_GRACE + SETTLE + agents * (stagger + 30)


@dataclass
class Outcome:
    failed: int = 0
    blocked: int = 0  # resumed, but waiting at a trust prompt
    unconfirmed: int = 0  # something runs, but not surely what was launched

    def summary(self) -> str:
        parts = [f"{self.failed} failed"] if self.failed else []
        if self.blocked:
            parts.append(f"{self.blocked} waiting at a trust prompt")
        if self.unconfirmed:
            parts.append(f"{self.unconfirmed} not confirmed")
        return "done" + (", " + ", ".join(parts) if parts else "")


def _bare_shell(target: str) -> str:
    """The id of the pane at `target`, which has to be at a shell.
    Positional targets can move during a staggered restore. A pane that was
    just made shows tmux itself until its shell starts, so that is waited
    out for up to PANE_WAIT seconds, and only for the pane seen first."""
    deadline = time.monotonic() + PANE_WAIT
    while True:
        current = subprocess.run(
            ["tmux", "display-message", "-p", "-t", target, "#{pane_id}\t#{pane_current_command}"],
            capture_output=True, text=True, check=True, timeout=10,
        ).stdout.strip().split("\t")
        if current[1:] != ["tmux"] or time.monotonic() >= deadline:
            break
        target = current[0]
        time.sleep(0.05)
    if len(current) != 2 or current[1] not in tmux.SHELL_COMMANDS:
        raise ValueError("target is no longer a bare shell")
    return current[0]


def _type_launch(pane: str, step: Step, token: str | None, ended) -> None:
    """Type the launch into the pane's shell and run it. Until Enter is
    pressed nothing runs, so a failure before that ends the launch."""
    command = config.with_launch_token(step.launch, token) if token else step.launch
    if step.cwd:
        command = f"cd {shlex.quote(step.cwd)} && {command}"
    try:
        _bare_shell(pane)  # the hub may have taken seconds to answer
        if why := ending.refusal(command):
            raise ValueError(why)
        subprocess.run(["tmux", "send-keys", "-t", pane, "-l", command],
                       capture_output=True, text=True, check=True, timeout=10)
    except BaseException:
        if token:
            ended(token)
        raise
    subprocess.run(["tmux", "send-keys", "-t", pane, "C-m"], capture_output=True, text=True, check=True, timeout=10)


def apply(steps: list[Step], stagger: float, register=None, wait: float = WAIT, log=print,
          settle: float = SETTLE, shell_wait: float = SHELL_WAIT, begin=None, ended=None) -> Outcome:
    """Run the plan. Launches are `stagger` seconds apart.

    Each resumed agent is watched from its launch, all of them side by side,
    and registered to its new pane with `register(pane_id, agent, token,
    process)` (returns an error or None) once its harness has settled.
    `begin(pane_id, step)` comes before anything is typed: it returns the
    launch's token, or raises ValueError, and then nothing is typed. With a
    token, only a harness that surely comes from this launch is registered:
    the hub gives it the agent's messages. `ended(token)` tells the hub that a
    launch is surely over.
    Hooks alone are not enough:
    Codex runs its hook at the session's first turn, and an unregistered agent
    never gets one, since the hub refuses messages to a pane from the earlier
    tmux server. An agent held at a workspace trust prompt is still registered,
    so the dashboard shows it waiting; the hub does not deliver into that prompt.
    """
    outcome = Outcome()
    launched = 0
    watching: dict[str, tuple[dict, str | None, Generator]] = {}  # pane: its agent, launch token and watch
    blocked = set()
    created = None

    def look():
        for pane, (agent, token, watch) in list(watching.items()):
            try:
                next(watch)
            except StopIteration as done:
                del watching[pane]
                report(pane, agent, token, *done.value)

    def report(pane, agent, token, state, why):
        handle = agent["handle"]
        process = None
        if token and state in ("ok", "blocked"):
            process, unproved = occupant.of_launch(pane, agent.get("flavor"), token)
            if process is None:
                outcome.unconfirmed += 1
                log(f"UNCONFIRMED {handle} at {pane}: {unproved}, so restore did not register it. The agent's "
                    f"messages stay held until it registers itself. If this is {handle}'s session, type any prompt "
                    "in that pane, or run `buzz register` from inside it"
                    + (f". It is {why}" if why else ""))
                return
        # Registering a pane that still runs a shell would have the hub paste
        # messages into that shell as commands.
        if state in ("failed", "ended"):
            outcome.failed += 1
            if state == "ended" and token and occupant.launch_ended(pane, token):
                ended(token)
            log(f"FAILED {handle} at {pane}: {why}")
        elif error := register(pane, agent, token, process and process.key):
            outcome.failed += 1
            log(f"FAILED register {handle} at {pane}: {error}")
        elif state == "blocked":
            outcome.blocked += 1
            log(f"BLOCKED {handle} at {pane}: {why}")
        else:
            log(f"registered {handle} at {pane}")

    for step in steps:
        if step.window in blocked:
            log(f"skip {step.describe}: an earlier step in this window failed")
            continue
        if step.argv is None and step.launch is None:
            log(step.describe)
            continue
        if step.launch is not None and launched and stagger > 0:
            until = time.monotonic() + stagger
            while (left := until - time.monotonic()) > 0:
                look()
                time.sleep(min(LOOK, left))
        try:
            target = step.target or created
            if step.launch is not None:
                if target is None:
                    raise ValueError("no pane to launch into")
                target = _bare_shell(target)
                token = begin(target, step) if begin else None
                _type_launch(target, step, token, ended)
                launched += 1
                if register is not None:
                    watching[target] = step.agent, token, _watch(
                        target, wait, settle, shell_wait=shell_wait, expected_flavor=step.agent.get("flavor"))
            else:
                out = subprocess.run(["tmux", *step.argv], capture_output=True, text=True, check=True, timeout=10)
                if "-P" in step.argv:
                    created = out.stdout.strip()
                if step.place is not None:
                    _place_first_window(*step.place)
        except subprocess.CalledProcessError as e:
            outcome.failed += 1
            if step.window:
                blocked.add(step.window)
            log(f"FAILED {step.describe}: {tmux._error_text(e)}")
            continue
        except (subprocess.SubprocessError, OSError, ValueError) as e:
            outcome.failed += 1
            if step.window:
                blocked.add(step.window)
            log(f"FAILED {step.describe}: {tmux._error_text(e)}")
            continue
        log(step.describe)
    while watching:
        look()
        if watching:
            time.sleep(LOOK)
    return outcome


# ---------- one named agent: `buzz restore HANDLE` ----------


def find_agent(recipients: list[dict], name: str) -> tuple[dict | None, str | None]:
    """The hub row `name` means: its full handle, or the first part of one.

    Handles read `smew` or `smew-claude-opus-karanslinux`; `smew` names the
    latter when no other handle starts with `smew-`. Returns (row, None) or
    (None, why).
    """
    exact = [r for r in recipients if r["user_id"] == name]
    if exact:
        return exact[0], None
    matches = sorted(r["user_id"] for r in recipients if r["user_id"].startswith(name + "-"))
    if len(matches) == 1:
        return next(r for r in recipients if r["user_id"] == matches[0]), None
    if matches:
        return None, f"{name} could mean {', '.join(matches)}; give the full handle"
    return None, f"no agent named {name}"


def saved_place(directory: Path, agent_id: str) -> tuple[str, dict, dict] | None:
    """Where the newest snapshot holding this session had it: (session, window, pane)."""
    for path in sorted(directory.glob("*.json"), reverse=True):
        try:
            snap = json.loads(path.read_text())
        except (OSError, ValueError):
            continue
        for session in snap.get("sessions", []):
            for window in session["windows"]:
                for pane in window["panes"]:
                    if (pane.get("agent") or {}).get("agent_id") == agent_id:
                        return session["name"], window, pane
    return None


def plan_one(
    row: dict, live: list[dict], node: str, server: str,
    running: set[str], directory: Path = SNAPSHOT_DIR,
) -> tuple[list[Step], str | None]:
    """How to resume one stopped agent: (steps, None) or ([], why not).

    Its own pane comes first when it is still in this tmux and back at a
    bare shell (the harness exited, e.g. at a trust prompt). Otherwise it goes
    into a new window where the newest snapshot had it, in that folder. A
    pane running anything else is never touched, and a session already
    running is never started twice.
    """
    handle = row["user_id"]
    if row.get("node") != node:
        return [], f"{handle} runs on {row.get('node')}; run restore there"
    if not row.get("agent_id") or not row.get("flavor"):
        return [], f"{handle} has no saved session to resume"
    agent = {"handle": handle, "flavor": row["flavor"], "agent_id": row["agent_id"], "model": row.get("model"),
             "effort": row.get("effort"), "effort_pinned": row.get("effort_pinned")}
    launch = resume_launch(agent)
    if launch is None:
        return [], f"no resume command for {row['flavor']}"
    if agent["agent_id"] in running:
        return [], f"{handle} is already running (pane {row.get('pane_label') or row.get('tmux_pane')})"
    place = saved_place(directory, agent["agent_id"])
    panes = {p["pane_id"]: p for p in live}
    own = panes.get(row.get("tmux_pane")) if row.get("tmux_server") == server else None
    if own is not None:
        if own["command"] not in tmux.SHELL_COMMANDS:
            return [], f"its pane {own['pane_id']} is running {own['command']}; restore leaves it alone"
        cwd = row.get("cwd") or (place[2]["cwd"] if place else own["cwd"])
        label = f"{own['session']}:{own['window']}.{own['pane']}"
        return [Step(f"resume {handle} ({row['flavor']}) in its pane {label}", target=own["pane_id"],
                     launch=launch.command, cwd=cwd, shown=f"cd {shlex.quote(cwd)} && {launch.shown}",
                     agent=agent)], None
    # The hub records the folder the agent last ran in; an older row falls
    # back to the newest snapshot that had it.
    if place is None and not row.get("cwd"):
        return [], (f"{handle}'s pane is gone and neither the hub nor a snapshot in {directory} "
                    "knows its folder; its folder is needed to resume the session")
    if place is not None:
        session, name, cwd = place[0], place[1]["name"], row.get("cwd") or place[2]["cwd"]
    else:
        session, name, cwd = tmux.AGENTS_SESSION, handle, row["cwd"]
    sessions = {p["session"] for p in live}
    if session in sessions:
        create = Step(f"create a window in {session} for {handle} ({name})",
                      ["new-window", "-d", "-P", "-F", "#{pane_id}", "-t", f"={session}:",
                       "-n", name, "-c", cwd])
    else:
        create = Step(f"create session {session} for {handle}",
                      ["new-session", "-d", "-P", "-F", "#{pane_id}", "-s", session,
                       "-n", name, "-c", cwd, "-x", "220", "-y", "50"])
    create.window = f"{handle}-window"
    return [create, Step(f"resume {handle} ({row['flavor']}) in {cwd}", launch=launch.command, cwd=cwd,
                         shown=f"cd {shlex.quote(cwd)} && {launch.shown}", agent=agent, window=create.window)], None
