"""Let agy copy one of its own conversations (a switch back to agy).

agy keeps a conversation in a database in a format of its own, so Buzz does
not write one. `agy acp`, its official interface for editors, forks it: the
copy has a new id and the original stays as it is. No message is sent, no
model is called and no login is needed. Of what that interface can do, Buzz
uses only the three requests in _call.
"""

from __future__ import annotations

import json
import os
import queue
import re
import shlex
import signal
import subprocess
import threading
import time

from . import config, harnesses

# For everything together; a fork takes about a second.
SECONDS = 20.0
_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")


class Failed(Exception):
    """Why there is no copy that can be used."""


class Asked(Failed):
    """agy asked Buzz for something, a login or a permission. Never answered."""


def database(conversation: str):
    return harnesses.home("agy") / "conversations" / f"{conversation}.db"


def program(command: str | None) -> str:
    """The agy that `command`, the owner's own, starts, or the one on the path."""
    words = config.command_words(command or "") or []
    named = "".join(shlex.split(next((word for word in words if not config.ASSIGNMENT.match(word)), "")))
    return named if os.path.basename(named) == "agy" else "agy"


def fork(conversation: str, cwd: str, command: str | None = None) -> str:
    """The id of a new copy of `conversation`, or Failed. `command` is the
    owner's own for agy, when there is one."""
    if not _ID.fullmatch(conversation) or not database(conversation).is_file():
        raise Failed("agy has no such conversation any more")
    env = {key: value for key, value in os.environ.items() if key not in ("TMUX", "TMUX_PANE")}
    # It is no agent, and it must not replace the agy that others run.
    env |= {"AGENT_SWARM_AUTOREGISTER": "0", "AGY_CLI_DISABLE_AUTO_UPDATE": "true"}
    try:
        process = subprocess.Popen([program(command), "acp"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                   text=True, cwd=cwd, env=env, start_new_session=True)
    except OSError as error:
        raise Failed(f"agy could not be started ({type(error).__name__})") from error
    try:
        return _forked(_Talk(process), conversation, cwd)
    finally:
        _end(process)


def _forked(talk: _Talk, conversation: str, cwd: str) -> str:
    can = talk.call("initialize", {"protocolVersion": 1, "clientCapabilities": {}}).get("agentCapabilities")
    can = can.get("sessionCapabilities") if isinstance(can, dict) else None
    if not isinstance(can, dict) or can.get("fork") is None:
        raise Failed("this agy cannot copy a conversation")
    new = talk.call("session/fork", {"sessionId": conversation, "cwd": cwd, "mcpServers": []}).get("sessionId")
    if not isinstance(new, str) or not _ID.fullmatch(new) or new == conversation:
        raise Failed("agy named no new conversation")
    unused = f"; agy keeps an unused copy of its conversation, {new}"
    try:
        talk.call("session/close", {"sessionId": new})
    except Asked as error:
        raise Asked(f"{error}{unused}") from error
    except Failed:
        pass  # the copy is made, and this agy is ended now in any case
    if not database(new).is_file():
        raise Failed(f"the copy {new} is not where agy keeps its conversations")
    return new


class _Talk:
    """JSON-RPC, one message on each line."""

    def __init__(self, process: subprocess.Popen) -> None:
        self.process, self.number, self.until = process, 0, time.monotonic() + SECONDS
        self.lines: queue.Queue[str | None] = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self) -> None:
        try:
            for line in self.process.stdout:
                self.lines.put(line)
        except (OSError, ValueError):  # closed, or not text
            pass
        self.lines.put(None)

    def call(self, method: str, params: dict) -> dict:
        self.number += 1
        try:
            self.process.stdin.write(json.dumps({"jsonrpc": "2.0", "id": self.number, "method": method, "params": params}) + "\n")
            self.process.stdin.flush()
        except OSError as error:
            raise Failed("agy ended while it copied the conversation") from error
        while True:
            try:
                line = self.lines.get(timeout=max(0.0, self.until - time.monotonic()))
            except queue.Empty:
                raise Failed(f"agy did not copy it within {SECONDS:g} seconds") from None
            if line is None:
                raise Failed("agy ended while it copied the conversation")
            try:
                said = json.loads(line)
            except ValueError:
                continue
            if not isinstance(said, dict):
                continue
            if "method" in said:
                if "id" in said:  # a login or a permission: never answered
                    raise Asked("agy asked for something while it copied the conversation")
                continue
            if said.get("id") != self.number:
                continue
            if not isinstance(said.get("result"), dict):
                code = said["error"].get("code") if isinstance(said.get("error"), dict) else None
                raise Failed(f"agy refused {method}" + (f" (error {code})" if isinstance(code, int) else ""))
            return said["result"]


def _end(process: subprocess.Popen) -> None:
    """It ends when its input does. Its group is its own, so nothing else is stopped."""
    try:
        process.stdin.close()
    except OSError:
        pass
    for sign in (None, signal.SIGTERM, signal.SIGKILL):
        try:
            if sign is not None:
                os.killpg(process.pid, sign)
            process.wait(3)
            break
        except subprocess.TimeoutExpired:
            continue
        except ProcessLookupError:
            break
