"""Tmux delivery. Keeps stdin/text-injection details in one place."""

from __future__ import annotations

import os
import re
import shlex
import socket
import subprocess
import time
from pathlib import Path
from typing import NamedTuple

from . import harnesses, input_guard, service_credentials
from .input_guard import Uncertain  # noqa: F401 - raised by this module's operations

# Panes are addressed by tmux's pane id (%N), which never changes or gets
# reused while the tmux server runs. The positional session:window.pane form
# is only a display label: tmux reuses and renumbers it as windows and panes
# come and go, so an agent stored that way can end up pointing at another.


def current_pane() -> str | None:
    """Return the caller's own pane id (%N), or None if not in tmux."""
    pane_target = os.environ.get("TMUX_PANE")
    command = ["tmux", "display-message", "-p"]
    if pane_target:
        command.extend(["-t", pane_target])
    command.append("#{pane_id}")
    try:
        out = subprocess.run(
            command,
            capture_output=True,
            text=True,
            check=True,
            timeout=2,
        )
    except (subprocess.SubprocessError, FileNotFoundError):
        return None
    val = out.stdout.strip()
    return val or None


SUBMIT_VERIFY_DELAY = input_guard.SUBMIT_VERIFY_DELAY


def local_node() -> str:
    """This machine's node name, as agents report it and the server stores it.

    AGENT_SWARM_NODE wins, then the name in ~/.agent-swarm/node.toml, then the
    short hostname. See agent_swarm.config.
    """
    from . import config

    return config.load().node


# Titles a pane shows when nobody has said what it is doing: the tmux default
# (the host name) and a harness's idle name.
_EMPTY_TITLES = {"claude code", "codex", "claude", ""}


def title_summary(title: str) -> str | None:
    """What a harness says it is doing, read from its pane title, or None.

    Claude Code writes a spinner or "✳" then a short topic ("✳ PR 9130
    review"); Codex writes the topic then " | <directory>". Both are stripped.
    """
    text = re.sub(r"^[^\w(\[]+", "", title or "").strip()
    topic, sep, _where = text.rpartition(" | ")
    if sep and topic:
        text = topic.strip()
    if text.lower() in _EMPTY_TITLES:
        return None
    if text in {socket.gethostname(), socket.gethostname().split(".")[0]}:
        return None
    return text[:200]


def tag_pane(pane: str, handle: str) -> tuple[bool, str | None]:
    """Record the agent's handle as the pane option @agent_swarm.

    tmux formats can show it (`#{@agent_swarm}`) while the pane title keeps
    the harness's own summary of the current work.
    """
    try:
        subprocess.run(
            ["tmux", "set-option", "-p", "-t", pane, "@agent_swarm", handle],
            capture_output=True,
            text=True,
            check=True,
            timeout=2,
        )
    except subprocess.CalledProcessError as e:
        return False, e.stderr.strip() or str(e)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        return False, str(e)
    return True, None


def rename_window(pane: str, name: str) -> tuple[bool, str | None]:
    """Rename the tmux window containing `pane` so it shows the agent's id
    in the window list. Also disables automatic renaming so the launched
    command can't clobber it. Returns (ok, error_message_or_None)."""
    try:
        subprocess.run(
            ["tmux", "set-window-option", "-t", pane, "automatic-rename", "off"],
            capture_output=True,
            text=True,
            check=True,
            timeout=2,
        )
        subprocess.run(
            ["tmux", "rename-window", "-t", pane, name],
            capture_output=True,
            text=True,
            check=True,
            timeout=2,
        )
    except subprocess.CalledProcessError as e:
        return False, e.stderr.strip() or str(e)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        return False, str(e)
    return True, None


def _foreground(pane_pid: str) -> tuple[str, list[str], bool] | None:
    """The foreground job of a pane's terminal: (job id, argv, argv exact).

    The pane's own process is usually a shell that stays, so its pid says
    nothing about what runs in front; the terminal's foreground process
    group does. ps works the same on Linux and macOS.
    """
    try:
        tpgid = subprocess.run(["ps", "-o", "tpgid=", "-p", pane_pid],
                               capture_output=True, text=True, check=True, timeout=2).stdout.strip()
    except (subprocess.SubprocessError, FileNotFoundError):
        return None
    if not tpgid or tpgid in ("-1", "0"):
        return None
    argv, exact = input_guard.argv_of(tpgid)
    return tpgid, argv, exact


_LOOK_FORMAT = ("#{pane_pid}\t#{pane_current_command}\t#{cursor_x}\t#{cursor_y}\t#{cursor_flag}\t#{pane_in_mode}"
                "\t#{pane_height}\t#{pane_width}")


def _pane_info(pane: str) -> list[str] | None:
    try:
        out = subprocess.run(["tmux", "display-message", "-p", "-t", pane, _LOOK_FORMAT],
                             capture_output=True, text=True, check=True, timeout=2).stdout.rstrip("\n")
    except (subprocess.SubprocessError, FileNotFoundError):
        return None
    parts = out.split("\t")
    return parts if len(parts) == 8 else None


def _screen_rows(capture: str, height: str) -> list[str]:
    """One string per physical row of the screen, blank rows at the bottom kept."""
    rows = capture.split("\n")
    if rows and rows[-1] == "":
        rows.pop()
    want = int(height) if height.isdigit() else len(rows)
    return (rows + [""] * want)[:want]


def look(pane: str) -> tuple[input_guard.View | None, str | None]:
    """One look at a pane for the input check: foreground job, screen, cursor.

    The foreground is read before and after the screen, so a change while
    the screen is read shows as an unstable look.
    """
    before = _pane_info(pane)
    if before is None:
        return None, "tmux did not describe the pane"
    job_before = _foreground(before[0])
    plain, err = capture_pane(pane, join=False)
    colored, err2 = capture_pane(pane, colors=True, join=False)
    after = _pane_info(pane)
    job_after = _foreground(after[0]) if after else None
    if plain is None or colored is None:
        return None, err or err2 or "empty capture"
    if after is None or job_before is None or job_after is None:
        return None, "could not read the pane's foreground job"
    cursor = (int(before[2]), int(before[3])) if before[2].isdigit() and before[3].isdigit() else None
    return input_guard.View(
        foreground=before[1], job=job_before[0], argv=job_before[1], argv_exact=job_before[2],
        rows=_screen_rows(plain, before[6]), colored=_screen_rows(colored, before[6]),
        cursor=cursor, stable=before[1:4] == after[1:4] and before[6:8] == after[6:8] and job_before[0] == job_after[0],
        in_mode=before[5] == "1", width=int(before[7]) if before[7].isdigit() else None,
    ), None


def paste(pane: str, text: str) -> tuple[bool, str | None]:
    """Paste text as one bracketed paste (tmux adds the markers only when the
    program turned them on), so TUIs that detect typing bursts as pastes get
    one paste event. (False, why) while nothing reached the pane; Uncertain
    once it may have."""
    buf = f"agent-swarm-{os.getpid()}-{time.monotonic_ns()}"
    try:
        subprocess.run(
            ["tmux", "load-buffer", "-b", buf, "-"],
            input=text, capture_output=True, text=True, check=True, timeout=5,
        )
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        return False, _error_text(e)
    try:
        subprocess.run(
            ["tmux", "paste-buffer", "-p", "-d", "-b", buf, "-t", pane],
            capture_output=True, text=True, check=True, timeout=5,
        )
    except subprocess.CalledProcessError as e:
        # tmux answered and said no (bad target, no such buffer): no paste.
        _drop_buffer(buf)
        return False, _error_text(e)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        raise Uncertain(f"paste did not report back: {_error_text(e)}") from e
    return True, None


def press(pane: str, key: str) -> None:
    """Press one key; Uncertain when tmux does not confirm it."""
    try:
        subprocess.run(["tmux", "send-keys", "-t", pane, key],
                       capture_output=True, text=True, check=True, timeout=5)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        raise Uncertain(f"the key {key} may have been pressed: {_error_text(e)}") from e


# Looked up at call time, so tests that patch look, paste or press apply.
BACKEND = input_guard.Backend(look=lambda pane: look(pane), paste=lambda pane, text: paste(pane, text),
                              press=lambda pane, key: press(pane, key))


class Created(NamedTuple):
    """A pane as reported by the command that created it: id, positional
    label, and the tmux server that issued the id, all from one answer."""

    pane: str
    label: str
    tmux_server: str


def _error_text(e: Exception) -> str:
    if isinstance(e, subprocess.CalledProcessError):
        return (e.stderr or "").strip() or f"tmux exited with status {e.returncode}"
    if isinstance(e, subprocess.TimeoutExpired):
        # Its own text has the whole command: a launch can hold the owner's keys.
        return f"tmux did not answer within {e.timeout:g} s"
    return str(e)


def _drop_buffer(buf: str) -> None:
    """Delete a paste buffer that tmux kept.

    `paste-buffer -d` deletes the buffer only after a paste. When the paste
    fails, the message text stays in the tmux server, where `list-buffers`
    shows it and a later paste can use it.
    """
    try:
        subprocess.run(["tmux", "delete-buffer", "-b", buf], capture_output=True, timeout=5)
    except (subprocess.SubprocessError, FileNotFoundError):
        pass


def deliver(
    pane: str,
    text: str,
    *,
    purpose: str,
    message_prefix: str | None = None,
    submit_key: str = harnesses.DEFAULT_SUBMIT_KEY,
    flavor: str | None = None,
    expect_argv: list[str] | None = None,
) -> tuple[bool, str | None]:
    """Type `text` into a pane and submit it, through the input check
    (input_guard.submit): (False, why) when nothing was typed; Uncertain
    once input may have landed without a proven outcome."""
    return input_guard.submit(BACKEND, pane, f"{message_prefix or ''}{text}", flavor=flavor, purpose=purpose,
                              submit_key=submit_key, expect_argv=expect_argv)


AGENTS_SESSION = "agents"


def spawn_window(
    session: str = AGENTS_SESSION, command: str | None = None, cwd: str | None = None
) -> tuple[Created | None, str | None]:
    """Create a detached tmux window (and session if needed) and optionally
    launch a command in it. Returns (Created, None) or (None, error) when
    tmux answered; raises Uncertain when it did not report back.

    The window starts in `cwd` (`~` expanded), or else the home directory.
    It is always passed with -c: without it, tmux uses the session's
    directory, which for a session the node created is the node's own: `/`
    under launchd.
    """
    fmt = "#{pane_id}\t#S:#I.#P\t#{pid}:#{start_time}"
    home = os.path.expanduser(cwd) if cwd else str(Path.home())
    if not os.path.isdir(home):
        return None, f"start folder {cwd} does not exist"
    try:
        has = subprocess.run(
            # "=" matches the name exactly; a bare name also matches "agents-old".
            ["tmux", "has-session", "-t", f"={session}"],
            capture_output=True,
            text=True,
            timeout=2,
        )
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        return None, _error_text(e)
    try:
        if has.returncode != 0:
            out = subprocess.run(
                ["tmux", "new-session", "-d", "-s", session, "-c", home,
                 "-x", "220", "-y", "50", "-P", "-F", fmt],
                capture_output=True,
                text=True,
                check=True,
                timeout=5,
            )
        else:
            out = subprocess.run(
                ["tmux", "new-window", "-d", "-t", f"={session}:", "-c", home, "-P", "-F", fmt],
                capture_output=True,
                text=True,
                check=True,
                timeout=5,
            )
    except subprocess.CalledProcessError as e:
        return None, _error_text(e)  # tmux answered: nothing was created
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        raise Uncertain(f"window creation did not report back: {_error_text(e)}") from e
    pane, _, rest = out.stdout.strip().partition("\t")
    label, _, server = rest.partition("\t")
    if not pane.startswith("%") or not server:
        return None, "tmux did not report the new pane"
    created = Created(pane, label or pane, server)
    if command:
        try:
            subprocess.run(
                ["tmux", "send-keys", "-t", pane, command, "C-m"],
                capture_output=True,
                text=True,
                check=True,
                timeout=5,
            )
        except (subprocess.SubprocessError, FileNotFoundError) as e:
            # The window exists; whether the harness started in it is unknown.
            raise Uncertain(f"launch command did not report back: {_error_text(e)}", created) from e
    return created, None


def _tmux_out(*args: str, timeout: float = 2) -> str | None:
    try:
        out = subprocess.run(
            ["tmux", *args], capture_output=True, text=True, check=True, timeout=timeout
        )
    except (subprocess.SubprocessError, FileNotFoundError):
        return None
    return out.stdout


def ancestors(pid: int | None = None) -> list[tuple[int, str]]:
    """(pid, command) for a process and its parents, nearest first; [] without ps."""
    try:
        ps = subprocess.run(
            ["ps", "-A", "-o", "pid=,ppid=,command="], capture_output=True, text=True, check=True, timeout=5
        )
    except (subprocess.SubprocessError, FileNotFoundError, OSError):
        return []
    table: dict[int, tuple[int, str]] = {}
    for line in ps.stdout.splitlines():
        fields = line.split(None, 2)
        if len(fields) >= 2 and fields[0].isdigit() and fields[1].isdigit():
            table[int(fields[0])] = (int(fields[1]), fields[2] if len(fields) > 2 else "")
    chain, current = [], os.getpid() if pid is None else pid
    for _ in range(256):
        if current not in table:
            break
        ppid, command = table[current]
        chain.append((current, command))
        if current <= 1:
            break
        current = ppid
    return chain


def pane_process(pane: str) -> int | None:
    """The pid of the process tmux started in `pane` (usually a shell), or None."""
    out = _tmux_out("display-message", "-p", "-t", pane, "#{pane_pid}")
    try:
        return int((out or "").strip())
    except ValueError:
        return None


def process_in_pane(pane: str, pid: int | None = None) -> bool | None:
    """Whether process `pid` (default: this one) runs inside tmux pane `pane`.

    True when the pane's own process is one of its ancestors. False means the
    pane id came from somewhere else: an inherited TMUX_PANE (Codex 0.158+
    runs every session's commands in one shared daemon that kept the TMUX_PANE
    of the pane that started it), or, with no TMUX_PANE at all, tmux's guess
    of the active pane. None when it can't be told (no tmux, no ps).
    """
    pane_pid = pane_process(pane)
    if pane_pid is None:
        # A reachable server with no matching pane is negative evidence,
        # not an unverifiable caller (e.g. a daemon holding a dead pane id).
        return False if server_id() is not None else None
    try:
        ps = subprocess.run(
            ["ps", "-A", "-o", "pid=,ppid="], capture_output=True, text=True, check=True, timeout=5
        )
    except (subprocess.SubprocessError, FileNotFoundError, OSError):
        return None
    parents = {}
    for line in ps.stdout.splitlines():
        fields = line.split()
        if len(fields) == 2 and fields[0].isdigit() and fields[1].isdigit():
            parents[int(fields[0])] = int(fields[1])
    current = os.getpid() if pid is None else pid
    for _ in range(256):  # a cycle or a very deep tree ends the walk
        if current == pane_pid:
            return True
        if current not in parents or current <= 1:
            return False
        current = parents[current]
    return False


def server_id() -> str | None:
    """Identify the running tmux server ("pid:start_time"), or None without tmux.

    Pane ids restart from %0 when the tmux server restarts, so an id is only
    meaningful together with the server that issued it.
    """
    out = _tmux_out("display-message", "-p", "#{pid}:#{start_time}")
    val = (out or "").strip()
    return val or None


def no_server() -> bool:
    """Whether tmux says that no server is running (or tmux is not installed).

    server_id() and pane_table() also come back empty when tmux is too slow to
    answer, as on a machine out of memory. That says nothing about the panes.
    """
    try:
        subprocess.run(["tmux", "list-sessions"], capture_output=True, text=True, check=True, timeout=2)
    except FileNotFoundError:
        return True
    except subprocess.CalledProcessError as e:
        return "no server running" in e.stderr or "error connecting to" in e.stderr
    except subprocess.SubprocessError:
        return False
    return False


def resolve_pane(target: str) -> tuple[str, str] | None:
    """(pane id, session:window.pane label) for any tmux target, or None."""
    out = _tmux_out("display-message", "-p", "-t", target, "#{pane_id}\t#S:#I.#P")
    pane_id, _, label = (out or "").strip().partition("\t")
    return (pane_id, label) if pane_id.startswith("%") else None


def pane_table() -> dict[str, dict[str, str]]:
    """Every pane by id: its label, foreground command, title and folder. {} without tmux."""
    out = _tmux_out(
        "list-panes", "-a", "-F",
        "#{pane_id}\t#S:#I.#P\t#{pane_current_command}\t#{pane_title}\t#{@agent_swarm}\t#{pane_current_path}",
    )
    table = {}
    for line in (out or "").splitlines():
        pane_id, label, command, title, handle, cwd = (line.split("\t") + [""] * 5)[:6]
        if pane_id:
            table[pane_id] = {"label": label, "command": command.strip(), "title": title, "cwd": cwd}
            if handle:
                table[pane_id]["agent_swarm"] = handle
    return table


# A pane whose foreground process is one of these has no agent in it: the
# harness exited (typically a reboot) and tmux restored, or fell back to, a
# plain shell. Delivering there would type the message into the shell.
SHELL_COMMANDS = {"bash", "zsh", "sh", "dash", "fish", "ksh", "tcsh", "csh"}


def offline_reason(
    pane: str, existing: set[str], live: set[str], stale: str | None = None
) -> str | None:
    """Why a registered pane can't take a message right now, or None if it can.

    `stale` explains why the stored pane id can't be trusted at all (it came
    from an earlier tmux server, or the agent's pane could not be verified);
    any pane that has that id now belongs to someone else.
    """
    if stale:
        return f"recipient offline: {stale}; the agent must register again"
    if pane not in existing:
        return f"recipient offline: pane {pane} no longer exists"
    if pane not in live:
        return f"recipient offline: pane {pane} is a bare shell (agent not running)"
    return None


def kill_pane(pane: str) -> tuple[bool, str | None]:
    """Kill a tmux pane. Returns (ok, error_message_or_None) when tmux
    answered; raises Uncertain when it did not, since the pane may be gone."""
    try:
        subprocess.run(
            ["tmux", "kill-pane", "-t", pane],
            capture_output=True,
            text=True,
            check=True,
            timeout=3,
        )
    except subprocess.CalledProcessError as e:
        return False, _error_text(e)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        raise Uncertain(f"kill did not report back: {_error_text(e)}") from e
    return True, None


# Keys the dashboard's terminal panel can press in any agent's pane, as tmux
# key names, for menus. Each harness adds its own control keys
# (harnesses.ControlKey). The digits and letters answer a question that takes
# one key: typed text gets an Enter, which could answer the next screen.
TERMINAL_KEYS = ("Escape", "Up", "Down", "Enter", "Tab", *"0123456789", "y", "n")


def send_key(pane: str, key: str, literal: bool = False) -> tuple[bool, str | None]:
    """Press one key in a pane (or, space-separated, keys one after another),
    or with literal=True type `key` as text without submitting it. Returns
    (ok, error) when tmux answered; raises Uncertain when it did not, since
    the key may have landed."""
    try:
        subprocess.run(
            ["tmux", "send-keys", "-t", pane, *(["-l", key] if literal else key.split(" "))],
            capture_output=True, text=True, check=True, timeout=3,
        )
    except subprocess.CalledProcessError as e:
        return False, _error_text(e)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        raise Uncertain(f"key did not report back: {_error_text(e)}") from e
    return True, None


def grow_pane(pane: str, rows: int) -> tuple[str | None, int | None, str | None]:
    """Make a pane at least `rows` high, taking the rows from its neighbours.

    Returns (layout, height, error). `layout` is the window's layout from
    before, for restore_layout; it is None when nothing changed (the pane was
    high enough already, or its window is zoomed). `height` is the pane's
    height now, which is less than `rows` when the window has no more room.
    The active pane and the window's size stay as they are.
    """
    out = _tmux_out("display-message", "-p", "-t", pane, "#{pane_height} #{window_zoomed_flag} #{window_layout}")
    try:
        height, zoomed, layout = (out or "").split()
        height = int(height)
    except ValueError:
        return None, None, "could not read the pane's size"
    if height >= rows or zoomed == "1":
        return None, height, None
    try:
        subprocess.run(["tmux", "resize-pane", "-t", pane, "-y", str(rows)],
                       capture_output=True, text=True, check=True, timeout=3)
    except subprocess.CalledProcessError as e:
        return None, height, _error_text(e)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        raise Uncertain(f"resize did not report back: {_error_text(e)}") from e
    now = (_tmux_out("display-message", "-p", "-t", pane, "#{pane_height}") or "").strip()
    return layout, int(now) if now.isdigit() else None, None


def restore_layout(pane: str, layout: str) -> tuple[bool, str | None]:
    """Put the pane's window back into a layout grow_pane returned."""
    try:
        subprocess.run(["tmux", "select-layout", "-t", pane, layout],
                       capture_output=True, text=True, check=True, timeout=3)
    except subprocess.CalledProcessError as e:
        return False, _error_text(e)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        raise Uncertain(f"layout did not report back: {_error_text(e)}") from e
    return True, None


def respawn_pane(pane: str, cwd: str | None = None, *, launch: str | None = None) -> tuple[bool, str | None]:
    """Replace what runs in a pane with a fresh login shell, in `cwd`.

    The pane keeps its id and its place in the window. An explicit launch
    replaces the pane's original command and runs after login and interactive
    shell setup. If the harness exits, leave a shell available in the pane.
    """
    command = ["tmux", "respawn-pane", "-k", "-t", pane]
    if cwd:
        command += ["-c", cwd]
    if launch is not None:
        shell = (_tmux_out("display-message", "-p", "-t", pane, "#{default-shell}") or "").strip()
        if not shell:
            return False, "could not determine the pane's default shell"
        command.extend([shell, "-l", "-i", "-c", f"{launch}\nexec {shlex.quote(shell)} -l"])
    try:
        subprocess.run(command, capture_output=True, text=True, check=True, timeout=5)
    except subprocess.CalledProcessError as e:
        return False, _error_text(e)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        raise Uncertain(f"respawn did not report back: {_error_text(e)}") from e
    return True, None


def capture_pane(pane: str, colors: bool = False, *, join: bool = True) -> tuple[str | None, str | None]:
    """Return the pane's visible screen as text. Returns (text, error_or_None).

    With `colors`, the text keeps tmux's SGR escape codes (colors, bold, ...)
    for the dashboard's terminal view. Screen checks want plain text. With
    `join`, a line the terminal wrapped comes back as one line; the input
    check needs physical rows (join=False), so the cursor row lines up.
    """
    try:
        out = subprocess.run(
            ["tmux", "capture-pane", "-p", *(["-J"] if join else []), *(["-e"] if colors else []), "-t", pane],
            capture_output=True,
            text=True,
            check=True,
            timeout=3,
        )
    except subprocess.CalledProcessError as e:
        return None, e.stderr.strip() or str(e)
    except (subprocess.SubprocessError, FileNotFoundError) as e:
        return None, str(e)
    return out.stdout, None


def quoted(text: str) -> str:
    """Each line behind "> ", whatever ends a line."""
    return "\n".join(f"> {line}".rstrip() for line in text.splitlines())


def format_message(
    sender: str, context: str | None, content: str, *, owner_reply_reminder: bool = True,
) -> str:
    """Compose the inbound message body that lands in the recipient's pane."""
    head = f"[agent-msg from {sender}"
    if service := service_credentials.is_service(sender):
        head += " · automated, not the owner"
    if context:
        head += f" · {context}"
    head += "]\n\n" if service else "] "
    if sender == "owner" and owner_reply_reminder:
        head += (
            'Reply via `buzz send --to owner --message "..."` '
            'so it appears on the dashboard.\n\n'
        )
    return head + content


def harness_matches(flavor: str | None, command: str) -> bool:
    """Does a pane's foreground command look like this agent's harness?"""
    if not command or command in SHELL_COMMANDS:
        return False
    return harnesses.runs_in_pane(flavor, command)
