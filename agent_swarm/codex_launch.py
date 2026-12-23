"""What Codex will be when a switch launches it in a pane: its release and
its model provider.

A resumed session keeps the provider named in its file, whatever the owner's
settings say now. So a session Buzz writes must name the provider a normal
launch would use, or the conversation goes to another company's endpoint.
Only Codex knows that provider: it depends on the config file, on command
line options, and on which executable and CODEX_HOME the pane's shell finds.

Buzz finds out in two steps. First a login shell, in a terminal of its own
and with the pane's environment and folder, as in the launch, says where
`codex` is and what its environment became. It does not run it. Then, if that
file is Codex itself and the configured command has only options known here,
Buzz starts it directly as `codex app-server`, which answers `config/read` on
stdin and stdout and starts no conversation. Anything else is refused.

This settles the provider's id, not its URL: the URL comes from the same
settings when the launch reads them. The answer holds the owner's keys and
headers. Only the id is taken from it, and neither the answer nor the
configured command is repeated in an error or a log.
"""

from __future__ import annotations

import fcntl
import json
import os
import pty
import re
import select
import shlex
import signal
import struct
import subprocess
import sys
import termios
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

from . import config, harnesses, tmux

# A login shell that loads nvm took 7 s on a busy machine, and can take more.
SHELL_TIMEOUT = 45
TIMEOUT = 20
EXIT_TIMEOUT = 3
# Codex's built-in provider, used when its settings name none.
DEFAULT_PROVIDER = "openai"

# The options a configured command may have, by the values they take. Left out
# are the ones that pick a provider or a host in a way `app-server` does not
# report (--oss, --profile, --remote) or another folder (--cd).
_OPTIONS = {
    "-c": 1, "--config": 1, "--enable": 1, "--disable": 1, "-m": 1, "--model": 1, "-s": 1, "--sandbox": 1,
    "-a": 1, "--ask-for-approval": 1, "--add-dir": 1,
    "--yolo": 0, "--dangerously-bypass-approvals-and-sandbox": 0, "--dangerously-bypass-hook-trust": 0,
    "--approve-for-me": 0, "--search": 0, "--no-alt-screen": 0, "--no-daemon": 0,
}


class Unresolved(Exception):
    """Why the provider of a launch cannot be known."""


@dataclass(frozen=True)
class Launch:
    version: tuple[int, int, int]
    provider: str
    # The configured command this is about (None: Buzz's own). It can hold keys.
    command: str | None = field(default=None, repr=False)


@dataclass(frozen=True)
class _Command:
    executable: str
    options: tuple[str, ...]
    environment: dict[str, str]


def _parse(command: str) -> _Command:
    """A configured command that is plainly `[NAME=value ...] codex [options]`."""
    refused = Unresolved("the configured Codex command is not just `codex` with options Buzz knows and their values, "
                         "so Buzz cannot tell which model provider it uses")
    raw = config.command_words(command)
    if raw is None:
        raise refused
    environment = {}
    while raw and (found := config.ASSIGNMENT.match(raw[0])):
        # PATH would change which file the shell runs.
        if found.group(1) == "PATH":
            raise refused
        environment[found.group(1)] = "".join(shlex.split(found.group(2)))
        raw.pop(0)
    words = [shlex.split(word)[0] for word in raw]
    if not words or os.path.basename(words[0]) != "codex" or ("/" in words[0] and not words[0].startswith("/")):
        raise refused
    executable, *rest = words
    options = tuple(rest)
    while rest:
        name, joined, _ = rest.pop(0).partition("=")
        values = _OPTIONS.get(name)
        if values is None or (joined and (values == 0 or not name.startswith("--"))):
            raise refused
        # Codex takes a word with a dash for the next option, not for a value.
        if values and not joined and (not rest or rest.pop(0).startswith("-")):
            raise refused
    return _Command(executable, options, environment)


_SET = re.compile(r'([^=\n]+)="((?:\\.|[^"\\])*)"; export \1;(?:\n|\Z)|unset ([^\n]+);(?:\n|\Z)', re.DOTALL)


def _unescape(found: re.Match) -> str:
    octal, dollar, char = found.groups()
    return chr(int(octal, 8)) if octal else dollar or char


# tmux escapes a value for the shell, and then its printing (3.4) escapes
# control characters as octal and `$name` a second time.
_ESCAPED = re.compile(r"\\([0-7]{3})|\\\\(\$)|\\(.)", re.DOTALL)


def _apply_environment(env: dict[str, str], listing: str) -> None:
    """Apply `tmux show-environment -s` output to `env`."""
    at = 0
    while at < len(listing):
        found = _SET.match(listing, at)
        if found is None:
            raise Unresolved("the tmux environment of its pane could not be read")
        name, value, gone = found.groups()
        if gone is not None:
            env.pop(gone, None)
        else:
            env[name] = _ESCAPED.sub(_unescape, value)
        at = found.end()


def _pane_environment(pane: str) -> tuple[dict[str, str], str, tuple[int, int]]:
    """(environment, shell, size) that a respawned `pane` starts with."""
    about = tmux._tmux_out("display-message", "-p", "-t", pane,
                           "#{session_id}\t#{socket_path},#{pid}\t#{default-terminal}\t#{default-shell}"
                           "\t#{pane_height}\t#{pane_width}")
    fields = (about or "").rstrip("\n").split("\t")
    if len(fields) != 6 or not fields[0].startswith("$") or not fields[3] or not (fields[4] + fields[5]).isdigit():
        raise Unresolved("the tmux environment of its pane could not be read")
    session, server, term, shell, *size = fields
    env: dict[str, str] = {}
    for scope in (("-g",), ("-t", session)):
        listing = tmux._tmux_out("show-environment", "-s", *scope)
        if listing is None:
            raise Unresolved("the tmux environment of its pane could not be read")
        _apply_environment(env, listing)
    # With TMUX set, a profile that starts tmux by itself does not.
    env.update(TERM=term, SHELL=shell, TMUX=f"{server},{session[1:]}", TMUX_PANE=pane)
    return env, shell, (int(size[0]), int(size[1]))


# Takes the terminal on stdin as its own, as tmux's new pane does, and becomes
# the shell. Run by Python instead of between fork and exec, because the hub
# has threads.
_TAKE_TERMINAL = """
import fcntl, os, sys, termios
fcntl.ioctl(0, termios.TIOCSCTTY, 0)
os.execv(sys.argv[1], sys.argv[1:])
"""
_TELL_ENVIRONMENT = "import json, os; print(json.dumps(dict(os.environ)))"


def _kill_group(process: subprocess.Popen) -> None:
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


def _look(shell: str, env: dict[str, str], size: tuple[int, int], cwd: str, name: str) -> tuple[str, dict[str, str]]:
    """(what the shell would run for `name`, its environment), from a login
    shell in its own terminal. Nothing called `name` is run."""
    terminal, inside = pty.openpty()
    fcntl.ioctl(inside, termios.TIOCSWINSZ, struct.pack("HHHH", *size, 0, 0))
    told, tell = os.pipe()
    script = (f"cd {shlex.quote(cwd)} && command -v {shlex.quote(name)} > /dev/fd/{tell} && "
              f"{shlex.quote(sys.executable)} -I -c {shlex.quote(_TELL_ENVIRONMENT)} > /dev/fd/{tell}")
    process = None
    said = b""
    try:
        try:
            process = subprocess.Popen(
                [sys.executable, "-I", "-c", _TAKE_TERMINAL, shell, "-l", "-i", "-c", script], cwd=cwd, env=env,
                stdin=inside, stdout=inside, stderr=inside, pass_fds=(tell,), start_new_session=True)
        except OSError:
            raise Unresolved("its pane's shell could not be started") from None
        finally:
            os.close(inside)
            os.close(tell)
        deadline = time.monotonic() + SHELL_TIMEOUT
        waiting = {told, terminal}
        # The answer ends with the environment's line. A background job of
        # the profile may hold the pipe open, so its end is not waited for.
        while told in waiting and b"}\n" not in said and (left := deadline - time.monotonic()) > 0:
            for ready in select.select(waiting, [], [], left)[0]:
                try:
                    data = os.read(ready, 65536)
                except OSError:  # how Linux ends a terminal
                    data = b""
                if not data:
                    waiting.discard(ready)
                elif ready == told:
                    said += data
        if b"}\n" in said:
            try:
                process.wait(EXIT_TIMEOUT)
            except subprocess.TimeoutExpired:
                pass
    finally:
        if process is not None:
            _kill_group(process)
            process.wait()
        os.close(terminal)
        os.close(told)
    found, _, rest = said.decode("utf-8", "surrogateescape").partition("\n")
    if not rest.endswith("}\n"):
        if time.monotonic() >= deadline:
            raise Unresolved(f"its pane's shell did not start within {SHELL_TIMEOUT:g} s; try again")
        if found.startswith("alias ") or found == name:
            raise Unresolved(_NOT_CODEX)
        raise Unresolved("its pane's shell does not find `codex` in that folder")
    # An alias can take several lines; the environment is always the last.
    return found, json.loads(rest.rstrip("\n").rpartition("\n")[2])


_NOT_CODEX = ("`codex` there is an alias, a function, a wrapper or a file Buzz does not know, "
              "so Buzz cannot tell which model provider it uses")
# How native programs begin: ELF, and Mach-O for one or several processors.
_NATIVE = (b"\x7fELF", b"\xcf\xfa\xed\xfe", b"\xca\xfe\xba\xbe")


def _is_codex(path: str) -> bool:
    """Whether `path` is Codex itself: its native program, or the launcher of
    its npm package. Judged by the file, which is not run."""
    try:
        real = Path(path).resolve(strict=True)
        with real.open("rb") as handle:
            if handle.read(4) in _NATIVE:
                return re.fullmatch(r"codex(-[\w.-]+)?", real.name) is not None
        package = json.loads((real.parent.parent / "package.json").read_text(encoding="utf-8"))
        return (package["name"] == "@openai/codex"
                and (real.parent.parent / package["bin"]["codex"]).resolve() == real)
    except (OSError, ValueError, KeyError, TypeError):
        return False


def _ask(argv: list[str], cwd: str, env: dict[str, str]) -> tuple[dict, dict]:
    """Codex's answers to the handshake and to config/read."""
    requests = [
        {"id": 1, "method": "initialize", "params": {"clientInfo": {"name": "buzz", "version": "1"}}},
        {"method": "initialized"},
        {"id": 2, "method": "config/read", "params": {"cwd": cwd, "includeLayers": False}},
    ]
    try:
        process = subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.DEVNULL, text=True, errors="replace", start_new_session=True)
    except (OSError, ValueError):
        return {}, {}
    timer = threading.Timer(TIMEOUT, _kill_group, (process,))
    timer.start()
    answers = {}
    try:
        with process:
            try:
                process.stdin.write("".join(json.dumps(request) + "\n" for request in requests))
                process.stdin.flush()
                for line in process.stdout:
                    try:
                        message = json.loads(line)
                    except ValueError:
                        continue
                    if isinstance(message, dict) and message.get("id") in (1, 2):
                        answers[message["id"]] = message
                        if message["id"] == 2:
                            break
                # It has the owner's Codex databases open: let it close them.
                process.stdin.close()
                process.wait(EXIT_TIMEOUT)
            except (BrokenPipeError, subprocess.TimeoutExpired):
                pass
            finally:
                _kill_group(process)
    finally:
        timer.cancel()
    return answers.get(1) or {}, answers.get(2) or {}


def resolve(pane: str, cwd: str) -> Launch:
    """The Codex a launch in `pane` and `cwd` would start. Raises Unresolved."""
    configured = config.harness_command("codex")
    spec = harnesses.HARNESSES["codex"]
    command = _parse(configured or spec.binary)
    env, shell, size = _pane_environment(pane)
    found, env = _look(shell, env, size, cwd, command.executable)
    if not found.startswith("/") or not _is_codex(found):
        raise Unresolved(_NOT_CODEX)
    env.update(command.environment)
    # With every option, so that Codex refuses a wrong one here and not after
    # the agent was stopped.
    hello, answer = _ask([found, *command.options, *shlex.split(spec.startup_args), "app-server"], cwd, env)
    about = hello.get("result") or {}
    version = re.search(r"/(\d+)\.(\d+)\.(\d+)", str(about.get("userAgent")))
    if version is None:
        raise Unresolved("Codex did not start there, so its version and model provider are unknown")
    home = about.get("codexHome")
    if not isinstance(home, str) or Path(home).resolve() != harnesses.home("codex").resolve():
        raise Unresolved("Codex uses another CODEX_HOME there than the hub does")
    settings = (answer.get("result") or {}).get("config")
    provider = settings.get("model_provider") if isinstance(settings, dict) else None
    if not isinstance(settings, dict) or "model_provider" not in settings or not isinstance(provider, (str, type(None))):
        raise Unresolved("Codex could not say which model provider it uses there; "
                         "start `codex` in that folder to see what is wrong with its settings")
    return Launch(tuple(int(part) for part in version.groups()), provider or DEFAULT_PROVIDER, configured)
