"""Rex delivery: the pane operations Buzz does with tmux, for Rex blocks.

Rex (superlogical.com/rex) is a terminal multiplexer with a CLI and a typed
API. A Rex block is a pane. Its id ("block:<uuid>") is the agent's address,
the way "%12" is for tmux, and the id stays the same when the Rex server
restarts. The Rex server's host id is the epoch, like the tmux server id.

Each function here has the same name, arguments and results as the one in
tmux.py, so nodes.LocalNode and the client pick a module by the address
(see `terminal_for`) and call it the same way. Every call goes through the
`rex` CLI with --autostart=false: Buzz never starts a Rex server itself.

Tested against Rex 1.0.1 (API revision 31). Its docs describe `send
--submit` and an `input` block method, which 1.0.1 does not have, so
delivery uses the `write` method with its own paste markers.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import harnesses, input_guard, tmux
from .tmux import Created, Uncertain  # noqa: F401  (same names as tmux)

PREFIX = "block:"
AGENTS_SESSION = tmux.AGENTS_SESSION
SHELL_COMMANDS = tmux.SHELL_COMMANDS
TERMINAL_KEYS = tmux.TERMINAL_KEYS

PASTE_START, PASTE_END = "\x1b[200~", "\x1b[201~"

# Rex has no respawn-in-place, so restart and harness switch refuse Rex agents.
NO_RESTART = ("restart and harness switch are not supported for agents in Rex blocks; "
              "stop the agent and resume it (it starts in a new block)")
# agy changes its model or effort only by a restart. In a block nothing would
# start it again: deliver() never types a command into the shell /quit leaves.
NO_AGY_CHANGE = ("agy restarts to change its model or effort, and Buzz cannot restart an agent in a "
                 "Rex block; run /model in its block instead (agy saves that pick as its default)")


_BLOCK_ID = re.compile(r"block:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def is_block(pane: str | None) -> bool:
    """A full Rex block id. A tmux target such as `block:0.0` (a tmux session
    named "block") is not one, so it stays with tmux."""
    return bool(pane) and _BLOCK_ID.fullmatch(pane) is not None


def terminal_for(pane: str | None):
    """The module that drives `pane`: this one for a Rex block, else tmux."""
    return sys.modules[__name__] if is_block(pane) else tmux


def binary() -> str:
    return os.environ.get("AGENT_SWARM_REX") or "rex"


def installed() -> bool:
    """Whether the rex CLI is here at all. Without it Buzz never calls Rex."""
    return shutil.which(binary()) is not None


class _Failed(Exception):
    """Rex answered and refused (exit status non-zero)."""


def _run(*args: str, input: str | None = None, timeout: float = 5) -> str:
    """Run `rex --autostart=false ARGS`. Raises _Failed when rex answered with
    an error, FileNotFoundError without rex, subprocess errors on a timeout."""
    out = subprocess.run(
        [binary(), "--autostart=false", *args],
        input=input, capture_output=True, text=True, timeout=timeout,
    )
    if out.returncode != 0:
        raise _Failed((out.stderr or out.stdout).strip().splitlines()[0] if (out.stderr or out.stdout).strip()
                      else f"rex exited {out.returncode}")
    return out.stdout


def _json(*args: str, input: str | None = None, timeout: float = 5) -> dict:
    try:
        value = json.loads(_run(*args, input=input, timeout=timeout) or "{}")
    except json.JSONDecodeError as e:
        raise _Failed(f"rex printed something that is not JSON: {e}") from e
    if not isinstance(value, dict):
        raise _Failed("rex printed JSON that is not an object")
    return value


def _call(pane: str, method: str, args: dict | None = None, timeout: float = 5) -> dict:
    """Call a block method. Arguments go on stdin, so text never shows in ps."""
    return _json("block", "call", "-b", pane, method, "-", input=json.dumps(args or {}), timeout=timeout)


def _soft(fn, *args, **kwargs):
    """fn(...) or None on any failure: for reads whose absence means 'unknown'."""
    try:
        return fn(*args, **kwargs)
    except (_Failed, subprocess.SubprocessError, OSError):
        return None


def current_pane() -> str | None:
    """This shell's own block ($REX_BLOCK), or None outside Rex."""
    block = os.environ.get("REX_BLOCK", "").strip()
    return block if is_block(block) else None


def server_id() -> str | None:
    """The Rex server's host id, or None when no Rex server answers."""
    if not installed():
        return None
    status = _soft(_json, "api", "call", "server.status")
    host = (status or {}).get("host_id")
    return f"rex:{host}" if isinstance(host, str) and host else None


def spawn_unavailable() -> str | None:
    """Why a new agent cannot start in a Rex block here, or None when it can.
    Buzz never starts a Rex server, so one must already answer."""
    if not installed():
        return "rex is not installed"
    try:
        answered = server_id() is not None
    except Exception as e:  # noqa: BLE001 - any Rex fault (undecodable output too) is "unavailable"
        return f"Rex did not answer: {e}"
    return None if answered else "no Rex server answers"


def short_label(session_label: str, pane: str) -> str:
    """A display label: the session and the id's last 8 hex digits, which Rex
    also accepts as a target."""
    return f"{session_label}:{pane[-8:]}"


def _process(pane: str) -> dict | None:
    return _soft(_call, pane, "process")


def _objects(answer: dict, key: str) -> list[dict]:
    """answer[key] as a list of JSON objects; anything else is a bad answer.

    Rex always sends the key, as [] when there is nothing, so a missing key,
    null, false or {} are bad answers too: they must not read as "no blocks".
    """
    items = answer.get(key)
    if not isinstance(items, list) or not all(isinstance(x, dict) for x in items):
        raise _Failed(f"Rex answered {key} in an unexpected shape")
    return items


def _gone(e: _Failed) -> bool:
    """Rex said the block does not exist (it closed after the listing)."""
    return "not found" in str(e)


def _block_row(session_label: str, block: dict) -> tuple[str, dict[str, str]] | None:
    """One pane-table row for a terminal block, or None for a block with no
    running program (closed, kept open after its program exited, or not a
    terminal). Any other failure to read it raises: unknown, not absent."""
    pane = block.get("block_id") or ""
    if not is_block(pane) or "terminal" not in (block.get("flavor") or ""):
        return None
    try:
        proc = _call(pane, "process")
    except _Failed as e:
        if _gone(e):
            return None
        raise
    if proc.get("last_exit") is not None or not proc.get("child"):
        return None
    child = proc["child"]
    fg = proc.get("foreground") or child
    if not isinstance(child, dict) or not isinstance(fg, dict):
        raise _Failed(f"Rex described block {pane}'s processes in an unexpected shape")
    title = (_soft(_call, pane, "title") or {}).get("title") or ""
    row = {
        "label": short_label(session_label, pane),
        "command": str(fg.get("name") or ""),
        "title": str(title),
        # A harness that hides its /proc entry (Codex) has no cwd; the shell
        # that started it does, and that is where it was started.
        "cwd": str(fg.get("cwd") or child.get("cwd") or ""),
    }
    if isinstance(block.get("label"), str) and block["label"]:
        row["agent_swarm"] = block["label"]  # tag_pane sets it to the handle
    return pane, row


def pane_table() -> dict[str, dict[str, str]]:
    """Every live terminal block by id, in tmux's pane-table shape, plus the
    epoch under "server". {} without rex or without a Rex server. Raises
    _Failed, a subprocess error or OSError when Rex answers badly, the
    listing or any block: then nothing is known about Rex blocks."""
    if not installed():
        return {}
    try:
        status = _json("api", "call", "server.status")
    except _Failed as e:
        if "no Rex server is running" in str(e):
            return {}
        raise
    host = status.get("host_id")
    if not isinstance(host, str) or not host:
        raise _Failed("the Rex server did not report its host id")
    server = f"rex:{host}"
    blocks: list[tuple[str, dict]] = []
    for session in _objects(_json("ls", "--json"), "sessions"):
        sid, label = session.get("session_id"), session.get("label") or ""
        if not isinstance(sid, str) or not sid or not isinstance(label, str):
            raise _Failed(f"Rex listed a session without a valid id: {session!r}")
        listed = _objects(_json("block", "ls", "-s", sid, "--json"), "blocks")
        blocks += [(label or sid, b) for b in listed]
    with ThreadPoolExecutor(max_workers=8) as pool:
        rows = list(pool.map(lambda item: _block_row(*item), blocks))
    table = {}
    for found in rows:
        if found:
            pane, row = found
            row["server"] = server
            table[pane] = row
    return table


def resolve_pane(target: str) -> tuple[str, str] | None:
    """(block id, label) for a block id, or None."""
    if not is_block(target) or not installed():
        return None
    found = _soft(_json, "block", "inspect", target, "--json")
    block = (found or {}).get("block") or {}
    if not is_block(block.get("block_id") or ""):
        return None
    session = found.get("session_id") or ""
    labels = {x.get("session_id"): x.get("label") for x in (_soft(_json, "ls", "--json") or {}).get("sessions") or []}
    return block["block_id"], short_label(labels.get(session) or session, block["block_id"])


def pane_process(pane: str) -> int | None:
    """The pid of the program Rex started in the block, or None."""
    proc = _process(pane) or {}
    pid = (proc.get("child") or {}).get("pid")
    return pid if isinstance(pid, int) else None


def process_in_pane(pane: str, pid: int | None = None) -> bool:
    """Whether process `pid` (default: this one) runs inside block `pane`.

    True only when the block's own process is seen among its ancestors.
    Unlike tmux, "can't tell" (no rex, no Rex server, no ps) is False: a
    REX_BLOCK is only an environment variable, and a stale one would let
    the caller act as whatever agent holds that block now.
    """
    pane_pid = pane_process(pane)
    if pane_pid is None:
        return False
    # tmux.ancestors is looked up at call time, so tests that patch it apply here.
    return any(p == pane_pid for p, _ in tmux.ancestors(pid))


def _size(pane: str) -> tuple[int, int] | None:
    size = _soft(_call, pane, "size") or {}
    cols, rows = size.get("columns"), size.get("rows")
    return (cols, rows) if isinstance(cols, int) and isinstance(rows, int) else None


def _visible_rows(pane: str, content: str) -> list[str] | None:
    """The visible screen's rows of a trimmed format output.

    Trimmed output drops blank rows at the bottom of the screen but keeps
    scrollback, so its last `rows` lines would shift up. The untrimmed vt
    output keeps those rows: as many blank rows go back at the bottom.
    """
    size = _size(pane)
    full = _soft(_call, pane, "format", {"format": "vt"})
    if size is None or full is None:
        return None
    drawn = re.sub(r"\x1b\[\d+;\d+H$", "", full.get("content") or "").split("\r\n")
    blank = 0
    while blank < len(drawn) and not re.sub(r"\x1b\[[0-9;?:]*[ -/]*[@-~]", "", drawn[-1 - blank]).strip():
        blank += 1
    lines = content.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    return (lines + [""] * blank)[-size[1]:]


def _screen_lines(pane: str) -> list[str] | None:
    """The visible screen, one string per row (capture also returns scrollback)."""
    out = _soft(_call, pane, "format", {"format": "text", "trim": True})
    return None if out is None else _visible_rows(pane, out.get("content") or "")


def capture_pane(pane: str, colors: bool = False) -> tuple[str | None, str | None]:
    """The block's visible screen as text, (text, error). With `colors`, SGR
    codes stay in, as in tmux capture-pane -e."""
    try:
        if colors:
            content = _call(pane, "format", {"format": "vt", "trim": True})["content"]
            # vt redraws with \r\n; keep only SGR (…m) sequences, as tmux -e
            # does: drop OSC strings (titles, links) and every other CSI.
            content = re.sub(r"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)", "", content.replace("\r\n", "\n"))
            content = re.sub(r"\x1b\[[0-9;?:<=>]*[ -/]*[@-ln-~]|\x1b[^\[]", "", content)
        else:
            content = _call(pane, "format", {"format": "text", "trim": True})["content"]
    except (_Failed, KeyError, subprocess.SubprocessError, OSError) as e:
        return None, str(e)
    lines = _visible_rows(pane, content)
    if lines is None:
        return None, f"rex block {pane} did not report its size"
    return "\n".join(lines) + "\n", None


def _cursor(pane: str) -> tuple[int, int] | None:
    """The cursor on the visible screen, 0-based (x, y), or None."""
    out = _soft(_call, pane, "format", {"format": "vt", "extra_cursor": True})
    m = re.search(r"\x1b\[(\d+);(\d+)H$", (out or {}).get("content") or "")
    return (int(m.group(2)) - 1, int(m.group(1)) - 1) if m else None


def _front(pane: str) -> tuple[str, str, tuple[list[str], bool]] | None:
    """The block's foreground program: (name, job id, (argv, exact)), or None."""
    proc = _process(pane)
    if proc is None or proc.get("last_exit") is not None:
        return None
    front = proc.get("foreground") or {}
    name = front.get("name") or ""
    pid = front.get("pid")
    return name, f"{name}:{pid}", input_guard.argv_of(pid) if isinstance(pid, int) else ([], False)



def look(pane: str) -> tuple[input_guard.View | None, str | None]:
    """One look at a block for the input check, as tmux.look."""
    before = _front(pane)
    cursor = _cursor(pane)
    plain, err = capture_pane(pane)
    colored, err2 = capture_pane(pane, colors=True)
    after = _front(pane)
    if before is None or after is None:
        return None, f"rex block {pane} did not report its foreground program"
    if plain is None or colored is None:
        return None, err or err2 or "empty capture"
    return input_guard.View(
        foreground=before[0], job=before[1], argv=before[2][0], argv_exact=before[2][1],
        rows=plain.rstrip("\n").split("\n"), colored=colored.rstrip("\n").split("\n"),
        cursor=cursor, stable=before[:2] == after[:2] and cursor == _cursor(pane),
        width=(_size(pane) or (None, None))[0],
    ), None


def _bracketed_paste_on(pane: str) -> bool | None:
    """Whether the program turned bracketed paste on; None when unknown."""
    found = _soft(_call, pane, "modes")
    modes = (found or {}).get("modes")
    if not isinstance(modes, list):
        return None
    return any(m.get("name") == "bracketed_paste" and m.get("set") for m in modes)


# tmux key names Buzz uses, in Rex's key syntax.
_KEYS = {
    "Escape": "escape", "Enter": "enter", "C-m": "enter", "Tab": "tab", "BTab": "shift+tab",
    "Up": "up", "Down": "down", "Left": "left", "Right": "right", "BSpace": "backspace", "DC": "delete",
    "Space": "space", "Home": "home", "End": "end", "PageUp": "page_up", "PageDown": "page_down",
}


def rex_key(key: str) -> str:
    """tmux's key name (Enter, C-c, M-x) in Rex's syntax (enter, ctrl+c, alt+x)."""
    if key in _KEYS:
        return _KEYS[key]
    parts = key.split("-")
    if len(parts) > 1 and all(p in ("C", "M", "S") for p in parts[:-1]):
        mods = {"C": "ctrl", "M": "alt", "S": "shift"}
        base = parts[-1]
        return "+".join([*(mods[p] for p in parts[:-1]), _KEYS.get(base, base.lower())])
    return key.lower()


def _press(pane: str, key: str) -> None:
    _run("send-key", "-b", pane, rex_key(key))


def paste(pane: str, text: str) -> tuple[bool, str | None]:
    """Paste text into a block, wrapped in paste markers only when the
    program turned bracketed paste on, as tmux paste-buffer -p does.
    (False, why) while nothing reached the block; Uncertain once it may have."""
    bracketed = _bracketed_paste_on(pane)
    if bracketed is None:
        return False, f"rex block {pane} did not report its paste mode"
    if bracketed:
        text = f"{PASTE_START}{text.replace(PASTE_END, '')}{PASTE_END}"
    else:
        text = text.replace("\n", "\r")  # as tmux paste-buffer does
    try:
        _call(pane, "write", {"data": text}, timeout=10)
    except _Failed as e:
        return False, str(e)  # Rex answered no: nothing was queued
    except (subprocess.SubprocessError, OSError) as e:
        raise Uncertain(f"paste did not report back: {e}") from e
    return True, None


def press(pane: str, key: str) -> None:
    try:
        _press(pane, key)
    except (_Failed, subprocess.SubprocessError, OSError) as e:
        raise Uncertain(f"the key {key} may have been pressed: {e}") from e


BACKEND = input_guard.Backend(look=lambda pane: look(pane), paste=lambda pane, text: paste(pane, text),
                              press=lambda pane, key: press(pane, key))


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
    """As tmux.deliver, for a Rex block."""
    return input_guard.submit(BACKEND, pane, f"{message_prefix or ''}{text}", flavor=flavor, purpose=purpose,
                              submit_key=submit_key, expect_argv=expect_argv)


def send_key(pane: str, key: str, literal: bool = False) -> tuple[bool, str | None]:
    """Press one key, or with literal=True type `key` as text.

    A chord (space-separated keys, "C-x C-s") goes in one `rex send-key`
    call, so nothing else is typed between its keys. If that call fails,
    the first key may have landed, so the result is uncertain, not failed.
    """
    keys = key.split(" ")
    try:
        if literal:
            _call(pane, "write", {"data": key})
        else:
            _run("send-key", "-b", pane, *(rex_key(k) for k in keys))
    except _Failed as e:
        if not literal and len(keys) > 1:
            raise Uncertain(f"the key chord {key} may have been pressed in part: {e}") from e
        return False, str(e)
    except (subprocess.SubprocessError, OSError) as e:
        raise Uncertain(f"key did not report back: {e}") from e
    return True, None


def tag_pane(pane: str, handle: str) -> tuple[bool, str | None]:
    """Label the block with the agent's handle (Rex shows block labels)."""
    try:
        _run("block", "rename", pane, handle)
    except (_Failed, subprocess.SubprocessError, OSError) as e:
        return False, str(e)
    return True, None


def rename_window(pane: str, name: str) -> tuple[bool, str | None]:
    """Name the block's window after the agent."""
    found = _soft(_json, "block", "inspect", pane, "--json") or {}
    window = (found.get("block") or {}).get("window_id")
    if not window:
        return False, f"rex block {pane} is not in a window"
    try:
        _run("window", "rename", window, name)
    except (_Failed, subprocess.SubprocessError, OSError) as e:
        return False, str(e)
    return True, None


def kill_pane(pane: str) -> tuple[bool, str | None]:
    """Close the block and end its program."""
    try:
        _run("block", "close", pane)
    except _Failed as e:
        return False, str(e)
    except (subprocess.SubprocessError, OSError) as e:
        raise Uncertain(f"close did not report back: {e}") from e
    return True, None


# A detached block is 80x24. tmux's agents session starts at 220x50; match it
# so a harness draws its full screen until a client attaches and resizes it.
SPAWN_SIZE = {"columns": 220, "rows": 50}


def spawn_window(
    session: str = AGENTS_SESSION, command: str | None = None, cwd: str | None = None
) -> tuple[Created | None, str | None]:
    """Make a new window with one shell block in the Rex session `session`
    (created if missing), and type `command` into it, as tmux.spawn_window."""
    home = os.path.expanduser(cwd) if cwd else str(Path.home())
    if not os.path.isdir(home):
        return None, f"start folder {cwd} does not exist"
    server = server_id()
    if server is None:
        return None, "no Rex server is running"
    try:
        sessions = _json("ls", "--json").get("sessions") or []
        found = next((s["session_id"] for s in sessions if s.get("label") == session), None)
        if found is None:
            out = _json("new", session, "--cwd", home, "--json")
            block = out["initial_windows"][0]["block_ids"][0]
        else:
            out = _json("run", "-s", found, "--cwd", home, "--focus=false", "--json",
                        "--", os.environ.get("SHELL") or "/bin/bash", "-l")
            block = out["block_ids"][0]
    except (_Failed, KeyError, IndexError, TypeError) as e:
        return None, str(e)
    except (subprocess.SubprocessError, OSError) as e:
        raise Uncertain(f"block creation did not report back: {e}") from e
    created = Created(block, short_label(session, block), server)
    _soft(_call, block, "resize", SPAWN_SIZE)
    if command:
        try:
            _call(block, "write", {"data": command + "\r"})
        except (_Failed, subprocess.SubprocessError, OSError) as e:
            raise Uncertain(f"launch command did not report back: {e}", created) from e
    return created, None


def grow_pane(pane: str, rows: int) -> tuple[str | None, int | None, str | None]:
    """Make the block at least `rows` high; as tmux.grow_pane, the layout
    returned is the old size ("COLSxROWS") for restore_layout."""
    size = _size(pane)
    if size is None:
        return None, None, "could not read the block's size"
    cols, height = size
    if height >= rows:
        return None, height, None
    try:
        _call(pane, "resize", {"columns": cols, "rows": rows})
    except _Failed as e:
        return None, height, str(e)
    except (subprocess.SubprocessError, OSError) as e:
        raise Uncertain(f"resize did not report back: {e}") from e
    now = _size(pane)
    return f"{cols}x{height}", now[1] if now else None, None


def restore_layout(pane: str, layout: str) -> tuple[bool, str | None]:
    """Put the block back to the size grow_pane returned."""
    m = re.fullmatch(r"(\d+)x(\d+)", layout)
    if not m:
        return False, f"not a Rex block size: {layout}"
    try:
        _call(pane, "resize", {"columns": int(m.group(1)), "rows": int(m.group(2))})
    except _Failed as e:
        return False, str(e)
    except (subprocess.SubprocessError, OSError) as e:
        raise Uncertain(f"resize did not report back: {e}") from e
    return True, None
