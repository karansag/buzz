"""A shell for the owner in the dashboard, for now (task #1354).

It goes out again when there is a page with its own passkey. To take it out,
delete this file, web/src/shell.js, web/shell.css and their tests, and the
lines that `grep -rn "buzz-shell\\|shell\\.js\\|import shell\\|shell\\.enabled\\|code-shell\\|has-shell"`
finds: also the button "to shell" on code in messages; its "copy" stays.
To turn it off, start the hub with AGENT_SWARM_SHELL=0: then these routes do
not exist.

It is one tmux session with the owner's login shell, not an agent. Passwords
are typed here, so typed text is never logged, stored or put in an answer; it
reaches tmux through stdin, never as an argument, and nothing here waits to
see it on the screen.
"""

from __future__ import annotations

import json
import os
import pwd
import re
import shutil
import subprocess
import threading
import time
import uuid
from collections import deque
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from .. import harnesses, tmux
from ..hub import Hub

SESSION = "buzz-shell"
# "=" is this exact name; without it tmux also takes a longer one.
TARGET = f"={SESSION}:"
# So many columns are readable on a phone 390 px wide (web/shell.css).
COLUMNS, ROWS = 50, 40
# tmux gives a new window the size of a client that is attached somewhere, whatever
# -x and -y say. This also stops it from following a client later.
RESIZE = ("resize-window", "-t", TARGET, "-x", str(COLUMNS), "-y", str(ROWS))
HISTORY = 200  # lines above the screen that the page can scroll to
MAX_TEXT = 16 * 1024
ANSWER_WITHIN = 5.0  # seconds for tmux
KEYS = (*tmux.TERMINAL_KEYS, "Left", "Right", "PageUp", "PageDown", "C-c", "C-d")

# What would make a command in the shell act as an agent or a node. A harness
# started here does not register by itself; the hub refuses it anyway.
NOT_AN_AGENT = [
    *(arg for name in sorted({
        "CLAUDECODE", "AGENT_SWARM_LAUNCH", "AGENT_SWARM_TOKEN", "AGENT_SWARM_NODE",
        *(var for spec in harnesses.HARNESSES.values() for var in spec.session_env),
    }) for arg in ("-u", name)),
    "AGENT_SWARM_AUTOREGISTER=0",
]
# All that a tmux server started from here gets of the hub's environment.
CLEAN_ENV = ("HOME", "USER", "LOGNAME", "SHELL", "PATH", "LANG", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS",
             "SSH_AUTH_SOCK", "TMUX_TMPDIR")
# Such a server must not end with the hub's service.
OWN_SCOPE = ("systemd-run", "--user", "--scope", "--quiet", "--collect")

_typing = threading.Lock()
_typed: deque[str] = deque(maxlen=200)  # ids of what was handed to tmux


def enabled() -> bool:
    return os.environ.get("AGENT_SWARM_SHELL", "1") != "0"


def is_shell(label: str | None) -> bool:
    """Whether a pane's session:window.pane label is in the shell's session."""
    return bool(label) and label.startswith(f"{SESSION}:")


def _refuse(status: int, why: str, error: str) -> HTTPException:
    # `error` is always a sentence from this file: never tmux's, never the request's.
    return HTTPException(status_code=status, detail={"why": why, "error": error})


def _tmux(*args: str, stdin: str | None = None, prefix: tuple[str, ...] = ()) -> str:
    """Run one tmux command; an HTTPException says what is wrong."""
    try:
        done = subprocess.run([*prefix, "tmux", *args], input=stdin, capture_output=True, text=True,
                              errors="replace", timeout=ANSWER_WITHIN,
                              env={k: os.environ[k] for k in CLEAN_ENV if k in os.environ})
    except (OSError, subprocess.SubprocessError):
        raise _refuse(504, "unclear", "tmux did not answer") from None
    if done.returncode == 0:
        return done.stdout
    said = done.stderr
    if "can't find" in said or "no server running" in said or "error connecting" in said:
        raise _refuse(409, "ended", "no shell is running")
    if "duplicate session" in said:
        return ""
    raise _refuse(504, "unclear", "tmux reported a fault")


async def _body(request: Request) -> dict:
    """The JSON body, which a page elsewhere cannot send. Read here, since
    FastAPI's own errors repeat the input."""
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise _refuse(415, "refused", "send JSON")
    raw = b""
    async for part in request.stream():
        raw += part
        if len(raw) > 8 * MAX_TEXT:
            raise _refuse(413, "too_long", "too long")
    try:
        body = json.loads(raw)
    except (ValueError, RecursionError):
        body = None
    if not isinstance(body, dict):
        raise _refuse(422, "refused", "send a JSON object")
    return body


def _text(value: object) -> str:
    if not isinstance(value, str):
        raise _refuse(422, "refused", "text must be a string")
    text = value.replace("\r\n", "\n").replace("\r", "\n")
    if len(text) > MAX_TEXT:
        raise _refuse(413, "too_long", "too long")
    # An escape code could end the paste early and be read as keys.
    if any((ord(c) < 32 and c not in "\n\t") or 127 <= ord(c) < 160 or 0xD800 <= ord(c) < 0xE000 for c in text):
        raise _refuse(422, "control", "control characters cannot be typed")
    return text.rstrip("\n")


def _type(text: str) -> None:
    """Paste `text` and press Enter, in one tmux command."""
    if not text:
        _tmux("copy-mode", "-q", "-t", TARGET, ";", "send-keys", "-t", TARGET, "Enter")
        return
    buffer = f"{SESSION}-{uuid.uuid4().hex}"
    try:
        _tmux("copy-mode", "-q", "-t", TARGET,
              ";", "load-buffer", "-b", buffer, "-",
              ";", "paste-buffer", "-p", "-d", "-b", buffer, "-t", TARGET,
              ";", "send-keys", "-t", TARGET, "Enter", stdin=text)
    finally:
        if not _forget(buffer):
            threading.Thread(target=_keep_forgetting, args=(buffer,), daemon=True).start()


def _forget(buffer: str) -> bool:
    """Delete the buffer; whether tmux answered. With no such buffer it is fine too."""
    try:
        subprocess.run(["tmux", "delete-buffer", "-b", buffer], capture_output=True, timeout=ANSWER_WITHIN)
    except (OSError, subprocess.SubprocessError):
        return False
    return True


def _keep_forgetting(buffer: str) -> None:
    """tmux hangs, perhaps with a password in the buffer: delete it when it goes on."""
    for _ in range(600):
        time.sleep(1)
        if _forget(buffer):
            return


def _start() -> None:
    shell = pwd.getpwuid(os.getuid()).pw_shell or "/bin/sh"
    scope = OWN_SCOPE if tmux.no_server() and shutil.which(OWN_SCOPE[0]) else ()
    # -E: the owner's variables (the ssh agent's), not the hub's.
    _tmux("new-session", "-d", "-E", "-s", SESSION, "-c", str(Path.home()), "-x", str(COLUMNS), "-y", str(ROWS),
          "env", *NOT_AN_AGENT, shell, "-l",
          ";", *RESIZE,
          ";", "set-option", "-w", "-t", TARGET, "remain-on-exit", "off", prefix=scope)


def register_routes(app: FastAPI, hub: Hub) -> None:
    if not enabled():
        return
    guards = [Depends(hub.require_owner)]

    @app.get("/api/shell", dependencies=guards)
    def shell_screen():
        """The shell's screen, with the lines above it that the page can scroll to."""
        try:
            # One that has another size all the same gets its own back: the page cuts what is wider.
            out = _tmux("if-shell", "-F", "-t", TARGET, f"#{{!=:#{{window_width}}x#{{window_height}},{COLUMNS}x{ROWS}}}",
                        " ".join(RESIZE), ";", "display-message", "-p", "-t", TARGET, "#{alternate_on} #{pane_height}",
                        ";", "capture-pane", "-p", "-e", "-S", f"-{HISTORY}", "-t", TARGET)
        except HTTPException as error:
            if error.detail["why"] != "ended":
                raise
            return JSONResponse({"running": False, "text": ""}, headers={"Cache-Control": "no-store"})
        first, _, text = out.partition("\n")
        full, _, height = first.partition(" ")
        if full == "1":  # vim, less: what is above belongs to the shell under it
            text = "\n".join(text.removesuffix("\n").split("\n")[-int(height):])
        return JSONResponse({"running": True, "text": text}, headers={"Cache-Control": "no-store"})

    @app.post("/api/shell/start", dependencies=guards)
    def shell_start(_: dict = Depends(_body)):
        """Make the session, or keep the one that runs."""
        _start()
        return {"ok": True}

    @app.post("/api/shell/type", dependencies=guards)
    def shell_type(body: dict = Depends(_body)):
        """Type `text` and Enter, or press one `key`.

        `id` names this one press: sent again after a lost answer, it is not
        typed again, and the answer has `repeated`.
        """
        if ("text" in body) == ("key" in body):
            raise _refuse(422, "refused", "send text or key")
        key, press = body.get("key"), body.get("id")
        if "key" in body and (not isinstance(key, str) or key not in KEYS):
            raise _refuse(422, "refused", "unknown key")
        if not isinstance(press, str) or not re.fullmatch(r"[0-9a-f-]{8,64}", press):
            raise _refuse(422, "refused", "id is missing")
        text = _text(body["text"]) if "text" in body else ""
        with _typing:
            if press in _typed:
                return {"ok": True, "repeated": True}
            _typed.append(press)
            try:
                if key is not None:
                    _tmux("copy-mode", "-q", "-t", TARGET, ";", "send-keys", "-t", TARGET, key)
                else:
                    _type(text)
            except HTTPException as error:
                if error.detail["why"] == "ended":
                    _typed.remove(press)
                raise
        return {"ok": True}
