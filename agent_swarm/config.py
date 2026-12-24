"""Per-machine settings: hub, node identity, token, and harness commands.

Read from the environment first, then from ~/.agent-swarm/node.toml, then
defaults. The file exists so that an agent already running in a tmux pane,
which inherited its environment at launch, can still find the hub: its
harness runs the CLI as a subprocess, and the CLI reads the file. A
single-machine install needs no file at all; the defaults are loopback.
"""

from __future__ import annotations

import contextlib
import json
import os
import re
import shlex
import socket
import tempfile
import tomllib
from collections.abc import Iterator
from contextvars import ContextVar
from dataclasses import dataclass, field
from pathlib import Path

# A process that a Buzz restart, switch or resume started carries its
# launch token here; `buzz register` sends it back.
LAUNCH_ENV = "AGENT_SWARM_LAUNCH"

DEFAULT_HUB = "http://127.0.0.1:8765"


def config_path() -> Path:
    return Path(os.environ.get("AGENT_SWARM_CONFIG", "~/.agent-swarm/node.toml")).expanduser()


@dataclass(frozen=True)
class Settings:
    hub: str
    token: str | None
    node: str


def _file() -> dict:
    path = config_path()
    if not path.exists():
        return {}
    try:
        return tomllib.loads(path.read_text())
    except (OSError, tomllib.TOMLDecodeError):
        return {}


_hub_commands: ContextVar[dict[str, str | None] | None] = ContextVar("hub_commands", default=None)


@contextlib.contextmanager
def hub_commands(commands: dict[str, str | None]) -> Iterator[None]:
    """Within this, in this thread, harness_command answers from `commands`:
    the hub's settings, which every launch by the hub uses on any machine."""
    before = _hub_commands.set(commands)
    try:
        yield
    finally:
        _hub_commands.reset(before)


def harness_command(flavor: str) -> str | None:
    """An owner-configured shell command, before model/resume arguments.

    Blank overrides fall back to the file, then to the built-in command.
    Read on demand so editing the file affects the next launch.
    """
    if (commands := _hub_commands.get()) is not None:
        return commands.get(flavor)
    value = os.environ.get(f"AGENT_SWARM_{flavor.upper()}_COMMAND", "").strip()
    if value:
        return value
    commands = _file().get("harness_commands", {})
    value = commands.get(flavor) if isinstance(commands, dict) else None
    if isinstance(value, str):
        return value.strip() or None
    return None


def extra_models(flavor: str) -> list[str]:
    """Extra full model ids to show in the model dropdown for `flavor`.

    Reads AGENT_SWARM_<FLAVOR>_MODELS (comma-separated) first, then
    [models] <flavor> in node.toml. Blank or invalid entries are skipped.
    """
    env = os.environ.get(f"AGENT_SWARM_{flavor.upper()}_MODELS", "").strip()
    if env:
        raw: object = [m.strip() for m in env.split(",")]
    else:
        models = _file().get("models", {})
        raw = models.get(flavor) if isinstance(models, dict) else []
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    for item in raw:
        if isinstance(item, str) and (model := item.strip()) and model not in out:
            out.append(model)
    return out


# A word every shell reads as it is written: plain characters and quoted text.
_WORD = re.compile(r"""(?:[\w./:=,@%+-]|'[^'\n]*'|"[^"$`\\!\n]*")+""", re.ASCII)
ASSIGNMENT = re.compile(r"([A-Za-z_]\w*)=(.*)", re.ASCII | re.DOTALL)
_OPTION = re.compile(r"(--[A-Za-z][\w-]*)(=?)|(-[A-Za-z])", re.ASCII)


def command_words(command: str) -> list[str] | None:
    """The words of a shell command, still quoted. None when it has syntax
    that a shell would act on."""
    words = []
    at = 0
    while at < len(command):
        if command[at] in " \t":
            at += 1
            continue
        word = _WORD.match(command, at)
        if word is None or (word.end() < len(command) and command[word.end()] not in " \t"):
            return None
        words.append(word.group())
        at = word.end()
    return words


def shown_command(command: str) -> str:
    """A configured command as others may see it. It can hold keys, so every
    value is left out: only the names of options and of the variables before
    the program, and the program, are shown."""
    shown = []
    program = False
    for raw in command_words(command) or ():
        word = "".join(shlex.split(raw))
        if not program and (found := ASSIGNMENT.match(raw)):
            shown.append(f"{found.group(1)}=…")
        elif not program:
            program = True
            shown.append(word if re.fullmatch(r"[\w./+-]+", word) else "…")
        elif found := _OPTION.match(word):
            name = found.group(1) or found.group(3)
            shown.append(word if word == name else name + found.group(2) + "…" if found.group(1) else name + "…")
        else:
            shown.append("…")
    return " ".join(shown) or HIDDEN_COMMAND


HIDDEN_COMMAND = "(configured command)"


def with_launch_token(command: str, token: str) -> str:
    """`command`, run with a launch's token in its environment. The
    subshell keeps the token to the launched command: the shell left in
    the pane after it exits does not have it."""
    return f"(export {LAUNCH_ENV}={token} && {command})"


@dataclass(frozen=True)
class Launch:
    """A launch command and what may be shown of it. Both come from one read
    of the settings, so an edit meanwhile cannot put a value in `shown`."""

    command: str = field(repr=False)
    shown: str
    configured: str | None = field(repr=False)  # the configured part (None: Buzz's own command)

    @classmethod
    def of(cls, configured: str | None, binary: str, parts: list[str]) -> Launch:
        """`configured`, or `binary` without one, and then the parts Buzz adds."""
        first = binary if configured is None else configured
        shown = binary if configured is None else shown_command(configured)
        return cls(" ".join([first, *parts]), " ".join([shown, *parts]), configured)

    def around(self, before: str = "", after: str = "") -> Launch:
        return Launch(before + self.command + after, before + self.shown + after, self.configured)


def spawn_dirs() -> list[str]:
    """Folders a new agent on this machine may start in, as written (`~` kept).

    From AGENT_SWARM_SPAWN_DIRS, comma-separated; the first is the default.
    Unset means the home folder. Starting agents in a folder of their own,
    not in home, matters for Claude: it remembers that you trusted a folder,
    but trust given to the home folder lasts one session only, so every
    restart there asks again.
    """
    dirs: list[str] = []
    for d in os.environ.get("AGENT_SWARM_SPAWN_DIRS", "").split(","):
        if (d := d.strip()) and d not in dirs:
            dirs.append(d)
    return dirs


def hostname() -> str:
    return socket.gethostname().split(".")[0]


def _node_name(raw: str) -> str:
    # The hub stores node names the way it stores handles, lowercase, so a
    # machine whose hostname has capitals (macOS: "Karans-MBP") must report
    # itself the same way or it won't match its own enrolment.
    return raw.strip().lower()


def load() -> Settings:
    file = _file()
    hub = os.environ.get("AGENT_SWARM_URL") or file.get("hub") or DEFAULT_HUB
    token = os.environ.get("AGENT_SWARM_TOKEN") or file.get("token") or None
    node = os.environ.get("AGENT_SWARM_NODE") or file.get("node")
    if not node:
        node = _remember_node(file, _node_name(hostname()))
    return Settings(hub=hub.rstrip("/"), token=token, node=_node_name(node))


def _remember_node(file: dict, node: str) -> str:
    """Save a hostname-derived node name the first time it is worked out.

    Agents are identified by pane and node, and macOS changes the hostname
    with the network (Karans-MBP one day, Karans-MacBook-Pro the next), so a
    name re-read from the hostname on every command can drift away from the
    registrations and leave every agent on the machine unable to send. Only
    the file's own values are written back, never environment overrides; if
    the file can't be written, the name is used as is.
    """
    try:
        write(file.get("hub") or DEFAULT_HUB, file.get("token") or None, node)
    except OSError:
        pass
    return node


def _toml_string(value: str) -> str:
    # A JSON string is a valid TOML basic string for anything we write.
    return json.dumps(value)


def write(hub: str, token: str | None, node: str) -> Path:
    """Write the settings file, readable by this user only (it holds the token).

    Written to a temporary file created with mode 0600 and then renamed over
    the target, so the token is never on disk world-readable, even briefly,
    and a crash mid-write leaves the old file intact.
    """
    path = config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        "# agent-swarm per-machine settings, written by `buzz join`.",
        f"hub = {_toml_string(hub.rstrip('/'))}",
        f"node = {_toml_string(node)}",
    ]
    if token:
        lines.append(f"token = {_toml_string(token)}")
    # Joining a hub or remembering our hostname must not erase launch settings.
    saved = _file()
    commands = saved.get("harness_commands", {})
    if isinstance(commands, dict) and commands:
        lines.extend(["", "[harness_commands]"])
        lines.extend(
            f"{_toml_string(key)} = {_toml_string(value)}"
            for key, value in commands.items() if isinstance(value, str)
        )
    models = saved.get("models", {})
    if isinstance(models, dict):
        rows = [
            f"{_toml_string(key)} = [{', '.join(_toml_string(m) for m in value if isinstance(m, str))}]"
            for key, value in models.items() if isinstance(value, list)
        ]
        if rows:
            lines.extend(["", "[models]", *rows])
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".node.toml.")
    try:
        with os.fdopen(fd, "w") as f:
            f.write("\n".join(lines) + "\n")
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(FileNotFoundError):
            os.unlink(tmp)
        raise
    return path
