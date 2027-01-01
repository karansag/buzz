"""The `buzz` CLI. `buzz --help` lists the commands; the README has a full reference.

Defaults: the pane is this shell's own tmux pane ($TMUX_PANE); the hub is
$AGENT_SWARM_URL, else ~/.agent-swarm/node.toml, else http://127.0.0.1:8765.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shlex
import sys
import time
from datetime import datetime
import uuid
import tomllib
from collections.abc import Container
from contextvars import ContextVar
from urllib.parse import quote, urlparse

import httpx

from pathlib import Path

from . import bundle, config, handoff, harnesses, nodes, occupant, restore, rex, service_credentials, tmux
from .tmux import local_node


def base_url() -> str:
    return config.load().hub


def _headers() -> dict[str, str]:
    """The bearer token for this machine, when it has one.

    A hub on the tailnet requires one from every non-loopback caller; a
    single-machine install has none and needs none.
    """
    token = config.load().token
    return {"Authorization": f"Bearer {token}"} if token else {}


class HubError(Exception):
    """A hub request that failed. main() prints it as one line and exits 1."""


# Pass as `ok` to get every answer back, for a command that reads its own failures.
ANY_STATUS = range(100, 600)


def _error_text(r: httpx.Response) -> str:
    """The hub's own words for a refusal: {"detail": {"error", "detail"?}} or a plain detail."""
    try:
        detail = r.json().get("detail")
    except (ValueError, AttributeError):
        return r.text[:200] or r.reason_phrase
    if isinstance(detail, dict):
        message = detail.get("error") or r.text[:200]
        hint = detail.get("detail")
        return f"{message} ({hint})" if hint else str(message)
    if isinstance(detail, list):  # FastAPI's validation errors
        return "; ".join(str(item.get("msg", item)) if isinstance(item, dict) else str(item) for item in detail)
    return str(detail or r.text[:200])


class _Disconnected(HubError):
    """The hub refused before accepting the write, even after waiting."""


class _Reconnect:
    """One budget for the identity lookup and the write, even across retries."""

    def __init__(self):
        self.start: float | None = None
        self.announced = False

    def can_start(self, timeout: float, delay: float = 0) -> bool:
        if self.start is None:
            return True
        elapsed = time.monotonic() - self.start + delay
        return elapsed < 60 and elapsed + timeout <= 80

    def wait(self, attempted: float, timeout: float, reason: str) -> None:
        # Start at the first failed attempt. A healthy lookup followed by a
        # slow upload or a long wait for stdin uses none of this budget.
        if self.start is None:
            self.start = attempted
        if self.can_start(timeout, delay=3):
            if not self.announced and time.monotonic() - self.start >= 5:
                print("No answer yet, trying again", file=sys.stderr)
                self.announced = True
            time.sleep(3)
            if self.can_start(timeout):
                return
        raise _Disconnected(f"{reason}. Message or task change NOT sent.")


_reconnect: ContextVar[_Reconnect | None] = ContextVar("reconnect", default=None)


def _disconnected(response: httpx.Response, node: str) -> bool:
    if response.status_code != 503:
        return False
    try:
        detail = response.json()["detail"]
        return detail["code"] == "node_disconnected" and detail["node"] == node
    except (ValueError, KeyError, TypeError):
        return False


def hub_request(method: str, path: str, *, ok: Container[int] = (), timeout: float = 5,
                service_token: str | None = None, **kwargs) -> httpx.Response:
    """Send one request to the hub with the selected credential.

    Returns the response when it succeeds or its status is in `ok`. Otherwise
    raises HubError saying why: the hub could not be reached, or what it refused.
    """
    hub = base_url()
    if service_token is None:
        headers = {**_headers(), **kwargs.pop("headers", {})}
    else:
        address = urlparse(hub)
        if address.scheme != "https" and not (
            address.scheme == "http" and address.hostname in ("127.0.0.1", "::1", "localhost")
        ):
            raise HubError("service credentials require HTTPS to reach a remote hub")
        headers = {"Authorization": f"Bearer {service_token}"}
    retry = _reconnect.get()
    fields = kwargs.get("json") or kwargs.get("params") or {}
    node = fields.get("node") if retry and service_token is None else None
    write = method != "GET" and (path == "/send" or path.startswith("/tasks"))
    if node and method != "GET":
        if write and headers.get("Authorization"):
            timeout = nodes.NODE_WRITE_TIMEOUT
        # A header keeps the request compatible with hubs whose JSON schemas
        # forbid extra fields. Board writes already have their own client id.
        headers["X-Buzz-Client-Id"] = fields.get("client_id") or uuid.uuid4().hex
    if node and not retry.can_start(timeout):
        raise _Disconnected("Reconnect time limit reached. Message or task change NOT sent.")
    while True:
        attempted = time.monotonic() if node else None
        try:
            r = httpx.request(method, f"{hub}{path}", headers=headers, timeout=timeout, **kwargs)
        except httpx.TimeoutException as e:
            reason = f"the hub at {hub} did not answer within {timeout:g}s"
            # The same identity lookup can be repeated even if it completed.
            # Never infer that a timed-out write was refused.
            if not (node and method == "GET" and path == "/whoami"):
                if write and retry:
                    reason += ". It may have been sent; check before you send it again"
                raise HubError(reason) from e
        except httpx.HTTPError as e:
            raise HubError(f"cannot reach the hub at {hub}: {str(e) or type(e).__name__}") from e
        else:
            if not node or not _disconnected(r, node):
                break
            reason = _error_text(r)
        retry.wait(attempted, timeout, reason)
    if r.is_success or r.status_code in ok:
        return r
    raise HubError(f"{_error_text(r)} (HTTP {r.status_code})")


# Each harness tells its commands which session they belong to (session_env
# in harnesses.HARNESSES). That is the caller's identity wherever the command
# runs: Claude Code and Codex can run a session's tools in a background host
# whose TMUX_PANE is missing or names another agent's pane, so the pane alone
# can't say who is calling.
SESSION_ENV = harnesses.SESSION_ENV


class AmbiguousSession(RuntimeError):
    """Both harnesses' session ids are set and the caller can't be told apart."""


def current_pane() -> str | None:
    """This shell's pane: $TMUX_PANE in tmux, $REX_BLOCK in Rex, else tmux's
    active pane (a guess that process_in_pane then checks)."""
    if not os.environ.get("TMUX_PANE") and rex.current_pane():
        return rex.current_pane()
    return tmux.current_pane()


def own_pane_env() -> str | None:
    """The pane the terminal told this shell it runs in, or None."""
    return os.environ.get("TMUX_PANE") or rex.current_pane()


def nearest_harness() -> str | None:
    """The harness this command runs under: the nearest one in its ancestry."""
    for _, command in tmux.ancestors():
        harness = harnesses.of_command(command)
        if harness:
            return harness
    return None


def harness_model(harness: str | None) -> str | None:
    """The model a harness says it runs, where it tells its commands.

    Pi sets PI_MODEL for every shell command. Codex has a top-level `model`
    in its config. Claude Code exposes nothing reliable, so a Claude agent
    passes --model from its system prompt.
    """
    spec = harnesses.get(harness)
    if spec is None:
        return None
    for var in spec.model_env:
        if os.environ.get(var):
            return os.environ[var]
    if harness == "codex":
        path = harnesses.home("codex") / "config.toml"
        try:
            model = tomllib.loads(path.read_text()).get("model")
        except (OSError, tomllib.TOMLDecodeError):
            return None
        return model if isinstance(model, str) and model else None
    return None


def harness_session() -> tuple[str | None, str | None]:
    """(harness, session id) of the calling harness, or (None, None).

    When ids from both harnesses are set (one launched the other), the nearer
    harness in this process's ancestry is the caller. If neither appears in
    the ancestry, guessing could act as the outer session, so it's an error.
    """
    found: dict[str, str] = {}
    for harness, var in SESSION_ENV:
        value = os.environ.get(var, "").strip()
        if value and harness not in found:
            found[harness] = value
    if len(found) < 2:
        return next(iter(found.items()), (None, None))
    for _, command in tmux.ancestors():
        harness = harnesses.of_command(command)
        if harness in found:
            return harness, found[harness]
    names = [var for _, var in SESSION_ENV if os.environ.get(var, "").strip()]
    raise AmbiguousSession(
        f"{' and '.join(names)} are set and none of those harnesses is in this\n"
        "  process's ancestry, so it can't tell which session is calling. Pass --agent-id <id>\n"
        f"  (register), or unset the outer harness's variable, e.g. env -u {names[0]}"
    )


def caller(pane_arg: str | None = None, agent_id_arg: str | None = None) -> dict:
    """Who this process is, as far as it can tell, for the server to resolve.

    `pane_verified` is True when the pane was given explicitly or this process
    really runs inside it, False when it doesn't (a background host, or tmux's
    active-pane guess with no TMUX_PANE), None when that can't be checked.
    A pane that the environment names and tmux does not know is kept, as not
    verified: without it the hub would take the request as the owner's.
    """
    pane = pane_arg or current_pane()
    gone = None if pane else own_pane_env()
    # in_tree is only ever the process-tree check, never an explicit --pane:
    # it is what lets the hub move a registration to a new session id.
    in_tree = rex.terminal_for(pane).process_in_pane(pane) if pane else False if gone else None
    verified: bool | None = True if pane_arg else in_tree
    harness, session = (None, agent_id_arg) if agent_id_arg else harness_session()
    return {
        "pane": pane or gone,
        "pane_verified": verified,
        "pane_in_tree": in_tree,
        "agent_id": session,
        "harness": harness,
        "explicit_pane": bool(pane_arg),
    }


def _identity_payload(who: dict) -> dict:
    """Who is calling, as request fields (JSON body or query string)."""
    payload: dict = {"node": local_node()}
    if who["pane"]:
        payload["tmux_pane"] = who["pane"]
    if who["agent_id"]:
        payload["agent_id"] = who["agent_id"]
    if who["pane_verified"] is not None:
        payload["pane_verified"] = who["pane_verified"]
    if who.get("pane_in_tree"):
        payload["pane_in_tree"] = True
    if who.get("harness"):
        payload["harness"] = who["harness"]
    return payload


def whoami_lookup(who: dict) -> dict:
    """The server's view of `who`: user_id, identified_by, detail, pane label."""
    return hub_request("GET", "/whoami", params=_identity_payload(who)).json()


def _not_in_pane_message(who: dict) -> str:
    source = (
        "TMUX_PANE names it" if os.environ.get("TMUX_PANE")
        else "REX_BLOCK names it" if rex.is_block(who["pane"])
        else "TMUX_PANE is unset, so this is tmux's active pane"
    )
    kind = "Rex block" if rex.is_block(who["pane"]) else "tmux pane"
    return (
        f"this process is not running inside {kind} {who['pane']} ({source}). Acting\n"
        "  from here would act as whatever agent is in that pane. This happens when a harness\n"
        "  runs commands in a background host: Codex's app-server (start it with --no-daemon)\n"
        "  or a Claude Code background session. Run this from the agent's own pane, or pass\n"
        "  --pane <its pane> if you are certain which pane the agent is in."
    )


def _identify_or_explain(who: dict) -> str | None:
    """The calling agent's handle, or None after printing why it isn't known."""
    if not who["pane"] and not who["agent_id"]:
        print("error: not in a tmux pane and no harness session id; run inside the agent's pane", file=sys.stderr)
        return None
    answer = whoami_lookup(who)
    if answer.get("user_id"):
        return answer["user_id"]
    if who["pane_verified"] is False and not who["agent_id"]:
        print(f"error: {_not_in_pane_message(who)}", file=sys.stderr)
    else:
        print(f"error: {answer.get('detail') or 'this caller is not registered'}; run `buzz register`", file=sys.stderr)
    return None


def _report(r: httpx.Response, pretty: bool = False) -> int:
    """Print the hub's answer to a request that succeeded."""
    print(json.dumps(r.json(), indent=2) if pretty else r.text)
    return 0


def _add_launch(payload: dict) -> None:
    """The launch token of the restart, switch or resume that started this
    harness, which only a process it started has."""
    if launch := os.environ.get(config.LAUNCH_ENV):
        payload["launch"] = launch


def _add_process(payload: dict, pane: str) -> None:
    """The harness process this registration comes from: a restart or switch
    kills only that one."""
    if (pid := _pane_harness(pane)[1]) and (key := occupant.process_key(pid)):
        payload["harness_process"] = key


def _post_registration(payload: dict, timeout: float = 5) -> httpx.Response:
    def post(*ok: int) -> httpx.Response:
        return hub_request("POST", "/register", json=payload, ok=ok, timeout=timeout)

    r = post(409, 422)
    if r.status_code == 422:
        # A hub from before this field refuses the whole request.
        payload = {k: v for k, v in payload.items() if k != "harness_process"}
        return post()
    if r.status_code == 409:
        detail = r.json().get("detail")
        if isinstance(detail, dict) and detail.get("retry"):
            # The agent changed while the hub waited: it decides anew, once.
            return post()
        raise HubError(f"{_error_text(r)} (HTTP 409)")
    return r


def cmd_register(args: argparse.Namespace) -> int:
    who = caller(args.pane, args.agent_id)
    if not who["pane"]:
        print(
            "error: could not detect tmux pane; pass --pane explicitly", file=sys.stderr
        )
        return 2
    if who["pane_verified"] is False:
        # Registering binds a handle to this pane for delivery; from a process
        # outside it, that would be someone else's pane.
        print(f"error: {_not_in_pane_message(who)}", file=sys.stderr)
        return 2
    payload: dict = {"tmux_pane": who["pane"], "node": local_node()}
    if args.name:
        payload["requested_user"] = args.name
    if who["agent_id"]:
        payload["agent_id"] = who["agent_id"]
    _add_launch(payload)
    _add_process(payload, who["pane"])
    # Without --flavor, the harness this runs under decides how messages are
    # typed into the pane; one skill then serves every harness.
    flavor = args.flavor or nearest_harness() or who["harness"]
    model = args.model or harness_model(flavor)
    if model:
        payload["model"] = model
    if flavor:
        payload["flavor"] = flavor
    if args.instructions:
        payload["instructions"] = args.instructions
    if args.message_prefix:
        payload["message_prefix"] = args.message_prefix
    if args.submit_key:
        payload["submit_key"] = args.submit_key
    # The hub may wait for another machine's next reports.
    return _report(_post_registration(payload, timeout=30))


# Processes that may sit between a pane's shell and its harness: shells and
# launchers. Anything else (emacs, vim, another harness) means the harness is
# embedded in a program, not the pane's own agent.
PANE_SHELLS = {"bash", "zsh", "sh", "dash", "fish", "ksh", "tcsh", "env", "login", "nix-shell", "direnv"}


def _one_shot(harness: str, command: str) -> bool:
    """Whether a harness command line is a non-interactive run (`claude -p`,
    `codex exec`): it has no pane of its own to receive messages."""
    words = command.split()[1:]
    if words and harnesses.of_command(command) and command.split(" ", 1)[0].rsplit("/", 1)[-1] == "node":
        words = words[1:]  # `node .../bin/codex exec`: skip the script path
    if harness == "codex":
        # Global options can precede the subcommand. Their values are not the
        # subcommand (`codex -m MODEL exec` must never claim the pane).
        takes_value = {
            "-c", "--config", "-m", "--model", "-p", "--profile", "-s", "--sandbox",
            "-a", "--ask-for-approval", "-C", "--cd", "-i", "--image", "--add-dir",
            "--enable", "--disable", "--remote", "--remote-auth-token-env", "--local-provider",
        }
        switches = {
            "--no-daemon", "--yolo", "--dangerously-bypass-approvals-and-sandbox",
            "--dangerously-bypass-hook-trust", "--approve-for-me", "--no-alt-screen",
            "--strict-config", "--search", "--worktree", "--oss",
        }
        index = 0
        while index < len(words):
            word = words[index]
            if word == "--":  # everything after this is a prompt, not a subcommand
                return False
            if not word.startswith("-"):
                return word in ("exec", "e", "review", "app-server", "mcp-server")
            option, separator, _ = word.partition("=")
            if option in takes_value:
                index += 1 if separator else 2
            elif word[:2] in takes_value and len(word) > 2 and not word.startswith("--"):
                index += 1  # attached short value, such as -mMODEL
            elif word in switches:
                index += 1
            else:
                # Unknown option arity: don't risk registering a one-shot run.
                return True
        return False
    if harness == "agy":
        # `agy -p`/`--print`/`--prompt` print one answer; a subcommand
        # (`agy models`, `agy acp`) is no session either. `-i` is interactive.
        if any(w in ("-p", "--print", "--prompt") or w.startswith(("--print=", "--prompt="))
               for w in words):
            return True
        return bool(words) and words[0] in AGY_SUBCOMMANDS
    return "-p" in words or "--print" in words


# `agy` subcommands (agy 1.5.11 help); none of them is an agent session.
AGY_SUBCOMMANDS = {
    "acp", "agent", "agents", "changelog", "help", "install", "mcp", "mic-serve",
    "models", "plugin", "plugins", "remote-control", "update",
}


def own_pane_harness(pane: str) -> tuple[str | None, str]:
    """(harness, "") when the nearest harness runs straight in `pane`'s
    shell, else (None, why not); see _pane_harness."""
    harness, _, why = _pane_harness(pane)
    return harness, why


def _pane_harness(pane: str) -> tuple[str | None, int | None, str]:
    """(harness, its pid, "") when the nearest harness runs straight in
    `pane`'s shell, else (None, None, why not). The pid is its outermost process, the one in
    the pane's foreground.

    Above the harness's own processes (itself and its node launcher) only
    shells may stand before the pane's process. Another program there, an
    editor or another harness, means it is embedded, not the pane's agent.
    """
    chain = tmux.ancestors()
    for i, (_, command) in enumerate(chain):
        harness = harnesses.of_command(command)
        if harness:
            break
    else:
        return None, None, "no claude, codex, pi or agy process above this command"
    pane_pid = rex.terminal_for(pane).pane_process(pane)
    if pane_pid is None:
        return None, None, f"{'Rex' if rex.is_block(pane) else 'tmux'} does not know pane {pane}"
    own = True
    for pid, command in chain[i:]:
        if own and harnesses.of_command(command) == harness:
            if _one_shot(harness, command):
                return None, None, f"not an interactive {harness} in a pane (one-shot run or daemon): {command[:80]}"
            harness_pid = pid
            if pid == pane_pid:
                return harness, harness_pid, ""
            continue
        own = False
        if pid == pane_pid:
            return harness, harness_pid, ""
        program = command.split(" ", 1)[0].rsplit("/", 1)[-1].lstrip("-")
        if program not in PANE_SHELLS:
            return None, None, f"{harness} runs inside {program}, not straight in pane {pane}"
    return None, None, f"{harness} is not running in pane {pane}"


def _hook_input() -> dict:
    """The JSON a harness hook passes on stdin, or {} when there is none."""
    if sys.stdin is None or sys.stdin.isatty():
        return {}
    try:
        data = json.loads(sys.stdin.read() or "{}")
    except (ValueError, OSError):
        return {}
    return data if isinstance(data, dict) else {}


def short_brief(brief: str) -> str:
    """The protocol brief without its peer list, for a session's context.

    A hook's output lands in every new session; the full roster would cost
    each one a screenful, and the brief says how to list it on demand.
    """
    lines = brief.splitlines()
    peers = [line for line in lines if line.startswith("  - ")]
    out = []
    for line in lines:
        if line.startswith("  - ") or line.startswith("Peers tagged OFFLINE"):
            continue
        out.append(line)
        if line.endswith("Currently registered peers:"):
            out.append(f"  ({len(peers)} registered)")
    return "\n".join(out)


def cmd_autoregister(args: argparse.Namespace) -> int:
    """Register at session start when the harness owns its tmux pane.

    Run by each harness's startup hook. It never fails the harness: anything
    that rules registration out (no tmux, an embedded or one-shot session, the
    hub down) is a quiet exit 0, with the reason under --verbose.
    """
    def skip(why: str) -> int:
        if args.verbose:
            print(f"buzz autoregister: skipped: {why}", file=sys.stderr)
        return 0

    if os.environ.get("AGENT_SWARM_AUTOREGISTER", "1") == "0":
        return skip("AGENT_SWARM_AUTOREGISTER=0")
    hook = _hook_input() if args.hook else {}
    pane = own_pane_env()
    if not pane:
        return skip("not inside tmux or Rex")
    harness, why = own_pane_harness(pane)
    if harness is None:
        return skip(why)
    # The hook's own input names the new session. The environment may be an
    # outer session's: a nested `codex exec` inherits its parent's thread id.
    session = hook.get("session_id") if isinstance(hook.get("session_id"), str) else None
    if not session and isinstance(hook.get("conversationId"), str):
        # Antigravity CLI names the session conversationId.
        session = hook["conversationId"]
    if not session:
        try:
            env_harness, env_session = harness_session()
        except AmbiguousSession as e:
            return skip(str(e))
        # Another harness's id, inherited through the pane, is not this session.
        session = env_session if env_harness == harness else None
    payload: dict = {"tmux_pane": pane, "node": local_node(), "flavor": harness}
    if session:
        payload["agent_id"] = session
    _add_launch(payload)
    _add_process(payload, pane)
    model = hook.get("model") if isinstance(hook.get("model"), str) else None
    if not model and isinstance(hook.get("modelName"), str):
        # Antigravity CLI names the model modelName.
        model = hook["modelName"]
    model = model or harness_model(harness)
    if model:
        payload["model"] = model
    try:
        r = _post_registration(payload)
    except HubError as e:
        return skip(str(e))
    try:
        response = r.json()
    except ValueError:
        return skip("hub returned invalid JSON")
    if not isinstance(response, dict) or not isinstance(response.get("protocol_brief"), str):
        return skip("hub returned no protocol brief")
    brief = short_brief(response["protocol_brief"])
    if args.hook:
        if harness == "agy":
            # Antigravity CLI injects this as an out-of-band system message.
            print(json.dumps({"injectSteps": [{"systemMessage": {"systemMessage": brief}}]}))
        else:
            # Claude Code and Codex both add this to the session's context.
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "SessionStart", "additionalContext": brief}}))
    else:
        print(brief)
    return 0


def _service_delivery(name: str, content: str, context: str | None, *, recipient: str = "owner",
                      notify: bool = False) -> int:
    try:
        path = service_credentials.token_path(name)
        token = service_credentials.read_token(path)
    except (OSError, ValueError) as exc:
        raise HubError(f"cannot load service credential for {name}: {exc}") from exc
    payload = {"name": name, "recipient": recipient, "content": content, "context": context, "notify": notify}
    return _report(hub_request("POST", service_credentials.DELIVERY_PATH,
                               json=payload, timeout=10, service_token=token))


def upload_attachment(path: str) -> str:
    """Upload one file to the hub; return the name a message refers to it by.

    Uploads are owner-only. An agent on the hub machine reaches the hub over
    loopback as the owner; a machine that joined with a node token cannot.
    """
    try:
        data = Path(path).expanduser().read_bytes()
    except OSError as e:
        raise HubError(f"cannot read {path}: {e.strerror or e}") from e
    r = hub_request(
        "POST", "/attachments", content=data, timeout=60, ok=(403,),
        headers={"content-type": "application/octet-stream",
                 "x-attachment-filename": quote(Path(path).name)},
    )
    if r.status_code == 403:
        raise HubError(
            "--attach works only on the hub machine for now: this machine joined "
            "with a node token, and the hub takes uploads from the owner only"
        )
    return r.json()["name"]


def _check_replaces(args) -> None:
    if getattr(args, "replaces", None) is not None and not getattr(args, "asks", None):
        raise HubError("--replaces needs --asks with the new question")


def cmd_send(args: argparse.Namespace) -> int:
    attach = getattr(args, "attach", None) or []
    asks = getattr(args, "asks", None)
    if asks is not None and (args.to != "owner" or getattr(args, "as_service", None)):
        raise HubError("--asks requires an agent sending to the owner")
    _check_replaces(args)
    if args.message is None and not attach and not asks:
        raise HubError("give --message, --attach, or both")
    if name := getattr(args, "as_service", None):
        if (args.to != "owner" and not args.to_queen) or args.pane or args.reply_to is not None or attach:
            raise HubError("service sends require --to owner or --to-queen TEAM, and do not accept --pane, "
                           "--reply-to or --attach")
        return _service_delivery(name, args.message, args.context,
                                 recipient=f"queen:{args.to_queen}" if args.to_queen else "owner")
    who = caller(getattr(args, "pane", None))
    if not _identify_or_explain(who):
        return 2
    payload = {**_identity_payload(who), "recipient": args.to or f"queen:{args.to_queen}",
               "content": args.message or ""}
    if asks is not None:
        payload["asks"] = asks
        if args.replaces is not None:
            payload["replaces"] = args.replaces
    if attach:
        payload["attachments"] = [upload_attachment(path) for path in attach]
    if getattr(args, "reply_to", None) is not None:
        payload["reply_to"] = args.reply_to
    if args.context:
        payload["context"] = args.context
    return _report(hub_request("POST", "/send", json=payload, timeout=10))


def cmd_notify(args: argparse.Namespace) -> int:
    asks = getattr(args, "asks", None)
    if asks is not None and getattr(args, "as_service", None):
        raise HubError("--asks requires an agent")
    _check_replaces(args)
    if name := getattr(args, "as_service", None):
        if args.pane:
            raise HubError("service notifications do not accept --pane")
        return _service_delivery(name, args.text, args.context, notify=True)
    who = caller(getattr(args, "pane", None))
    if not _identify_or_explain(who):
        return 2
    payload = {**_identity_payload(who), "content": args.text, "context": args.context}
    if asks is not None:
        payload["asks"] = asks
        if args.replaces is not None:
            payload["replaces"] = args.replaces
    return _report(hub_request("POST", "/notify", json=payload, timeout=10))


def _unclear_who(pane: str) -> str:
    return (f"this process is not known to run inside pane {pane}, which its environment names, "
            "so it is not clear who asks.")


def _owner_or_agent(args: argparse.Namespace) -> dict:
    """Identity fields for a command that the owner may give from any shell:
    those of the agent it runs in, or none with --as-owner or in a terminal
    that names no pane. A pane this process is not in says that something is
    wrong, not that the owner asks."""
    if not args.as_owner:
        who = caller()
        if who["agent_id"] or who["pane_verified"]:
            return _identity_payload(who)
        if pane := own_pane_env():
            raise HubError(f"{_unclear_who(pane)} If you are the owner, add --as-owner.")
    return {}


def _post_as_owner_or_agent(args: argparse.Namespace, path: str, body: dict) -> dict:
    identity = _owner_or_agent(args)
    try:
        return hub_request("POST", path, json={**identity, **body}).json()
    except HubError as exc:
        # A plain shell in a tmux pane. A caller with a session id is an agent.
        if identity and "agent_id" not in identity and "acting agent is not registered" in str(exc):
            raise HubError(f"{exc}. If you are the owner, add --as-owner.") from exc
        raise


def cmd_service_token(args: argparse.Namespace) -> int:
    try:
        service_credentials.validate_name(args.name)
        if args.register_hash is not None:
            if not re.fullmatch(r"[a-f0-9]{64}", args.register_hash):
                raise ValueError("expected a lowercase SHA-256 hex digest from --prepare")
            token_hash, path = args.register_hash, None
        else:
            path = service_credentials.token_path(args.name)
            token_hash = hashlib.sha256(service_credentials.create_token(path).encode()).hexdigest()
    except (OSError, ValueError) as exc:
        raise HubError(f"cannot prepare service credential for {args.name}: {exc}") from exc
    if args.prepare:
        print(token_hash)
        return 0

    # The bearer stays in the local private file. Only its verifier is registered.
    body = _post_as_owner_or_agent(args, f"/service-senders/{args.name}/token", {"token_hash": token_hash})
    if path is not None:
        body["token_file"] = str(path)
    print(json.dumps(body))
    return 0


def cmd_service_revoke(args: argparse.Namespace) -> int:
    try:
        service_credentials.validate_name(args.name)
    except ValueError as exc:
        raise HubError(str(exc)) from exc
    return _report(hub_request("DELETE", f"/service-senders/{args.name}/token"))


def cmd_service_grant(args: argparse.Namespace) -> int:
    try:
        service_credentials.validate_name(args.name)
    except ValueError as exc:
        raise HubError(str(exc)) from exc
    path = f"/service-senders/{args.name}/grants"
    if args.team is None:
        if args.revoke:
            raise HubError("--revoke needs --team")
        body = hub_request("GET", path).json()
        teams = ", ".join(f"{t['name']} (team {t['id']})" for t in body["teams"])
        print(f"{body['sender']} may message the owner" + (f" and the queen of: {teams}" if teams else " and no queen"))
        return 0
    body = _post_as_owner_or_agent(args, path, {"team": args.team, "revoke": args.revoke})
    team = f"{body['team']['name']} (team {body['team']['id']})"
    if args.revoke:
        print(f"Removed: {body['sender']} can no longer message the queen of {team}.")
    else:
        print(f"Allowed: {body['sender']} can send the queen of {team}, whoever that is at the time, up to "
              f"{body['per_day']} messages in 24 hours. It cannot read replies or message any other agent.\n"
              f"To take it back: buzz service-grant {args.name} --team {body['team']['id']} --revoke")
    return 0


def cmd_status(args: argparse.Namespace) -> int:
    who = caller(getattr(args, "pane", None))
    if not _identify_or_explain(who):
        return 2
    return _report(hub_request("POST", "/status", json={**_identity_payload(who), "text": args.text}))


def cmd_messages(args: argparse.Namespace) -> int:
    params = {"limit": args.limit}
    if args.id is not None:
        params["id"] = args.id
    if args.user:
        params["user"] = args.user
    return _report(hub_request("GET", "/messages", params=params), pretty=True)


def cmd_recipients(_: argparse.Namespace) -> int:
    return _report(hub_request("GET", "/recipients"), pretty=True)


def cmd_snapshot(args: argparse.Namespace) -> int:
    server = tmux.server_id()
    if server is None:
        print("no tmux server is running; nothing to save", file=sys.stderr)
        return 1
    recipients = hub_request("GET", "/recipients").json()["recipients"]
    snap = restore.capture(restore.read_layout(), recipients, local_node(), server)
    directory = Path(args.dir).expanduser()
    path = restore.save(snap, directory)
    panes = sum(len(w["panes"]) for sess in snap["sessions"] for w in sess["windows"])
    summary = f"{len(snap['sessions'])} sessions, {panes} panes, {len(restore.agents_in(snap))} agents"
    print(f"saved {path}: {summary}" if path else f"unchanged since the last snapshot: {summary}")
    # Keep a copy on the hub too, so this machine can be restored after losing
    # its disk. The local file above is what restore reads first.
    try:
        hub_request("POST", "/nodes/snapshot", json={"snapshot": snap}, timeout=10)
    except HubError as e:
        print(f"the hub did not keep a copy: {e}", file=sys.stderr)
    return 0


def cmd_restart(args: argparse.Namespace) -> int:
    if not args.handles and not args.all:
        print("name the agents to restart, or pass --all (optionally with --flavor)", file=sys.stderr)
        return 2

    recipients = hub_request("GET", "/recipients", timeout=10).json()["recipients"]
    if args.all and not args.handles:
        principal = hub_request("GET", "/nodes/me", timeout=10).json()

    rows = []
    if args.handles:
        for handle in dict.fromkeys(args.handles):
            row, why = restore.find_agent(recipients, handle)
            if row is None:
                print(why, file=sys.stderr)
                return 2
            if row not in rows:
                rows.append(row)
    else:
        rows = [row for row in recipients if row["alive"]
                and (principal["kind"] == "owner" or row["node"] == principal["node"])
                and (not args.flavor or row["flavor"] == args.flavor)]
    if not rows:
        print("no agents to restart")
        return 0

    own_pane = own_pane_env()
    own_server = rex.terminal_for(own_pane).server_id() if own_pane else None
    own_node = local_node()

    def is_own(row):
        return bool(own_pane and own_server and row["node"] == own_node
                    and row["tmux_server"] == own_server and row["tmux_pane"] == own_pane)

    # The hub can complete the launch after the calling process is gone.
    rows.sort(key=is_own)
    failed = False
    started = False
    for row in rows:
        handle = row["user_id"]
        if args.apply and started and args.stagger > 0:
            time.sleep(args.stagger)
        if args.apply and is_own(row):
            print(f"  requesting restart of {handle} (this pane); a restart ends this command", flush=True)
        try:
            response = hub_request(
                "POST", f"/agents/{quote(handle, safe='')}/restart",
                json={"force": args.force, "dry_run": not args.apply}, timeout=120, ok=ANY_STATUS,
            )
            result = response.json()
        except (HubError, ValueError) as exc:
            print(f"  UNKNOWN {handle}: restart was not confirmed: {exc}", flush=True)
            failed = True
            continue
        status = result.get("status")
        if status == "skipped":
            print(f"  skip {handle}: {result['reason']}")
        elif status == "planned":
            print(f"  restart {handle} on {result['node']} in {result['pane']}\n      $ {result['launch']}")
        elif status == "restarted":
            started = True
            print(f"  restarted {handle} on {result['node']}", flush=True)
        elif status == "registering":
            started = True
            print(f"  restarted {handle} on {result['node']}: {result['reason']}", flush=True)
        else:
            failed = True
            detail = result.get("detail")
            reason = result.get("reason") or (detail.get("error") if isinstance(detail, dict) else detail)
            print(f"  {(status or 'failed').upper()} {handle}: {reason or response.status_code}", flush=True)
    if not args.apply:
        print("dry run: nothing changed. Run again with --apply to do this.")
    return int(failed)


def _restore_register(recipients: list[dict]):
    """register(pane, agent, token, process) for restore.apply: binds a resumed agent to its new pane."""
    rows = {row["user_id"]: row for row in recipients}

    def register(pane: str, agent: dict, token: str | None, process: str | None = None) -> str | None:
        payload = {"tmux_pane": pane, "node": local_node(), "agent_id": agent["agent_id"],
                   "flavor": agent["flavor"]}
        if agent.get("model"):
            payload["model"] = agent["model"]
        # The hub resets an omitted submit key to the harness default.
        if (rows.get(agent["handle"]) or {}).get("submit_key"):
            payload["submit_key"] = rows[agent["handle"]]["submit_key"]
        if token:
            payload["launch"] = token
        if process:
            payload["harness_process"] = process
        try:
            _post_registration(payload, timeout=30)
        except HubError as e:
            return str(e)
        return None

    return register


def _restore_begin(pane: str, step: restore.Step) -> str:
    """begin(pane, step) for restore.apply: the hub records the launch and
    gives its token, so the agent's messages wait for this harness."""
    try:
        r = hub_request("POST", "/recipients/restoring/launch", timeout=30, json={
            "agent_id": step.agent["agent_id"], "flavor": step.agent["flavor"], "model": step.agent.get("model"),
            "cwd": step.cwd, "tmux_pane": pane, "node": local_node()})
    except HubError as e:
        raise ValueError(f"nothing was typed: {e}") from e
    return r.json()["launch"]


def _restore_ended(token: str) -> None:
    try:
        hub_request("POST", "/recipients/restoring/ended", json={"launch": token, "node": local_node()})
    except HubError as e:
        print(f"  the hub was not told that this launch is over; the agent's messages stay held: {e}", file=sys.stderr)


def _announce_restore(handles: list[str], seconds: float) -> None:
    """Keep the hub from reporting these agents' old panes as lost for `seconds`."""
    if not handles:
        return
    try:
        hub_request("POST", "/recipients/restoring",
                    json={"user_ids": handles, "seconds": min(seconds, 3600)})
    except HubError as e:
        # Only a needless message is at stake, so the restore goes on.
        print(f"  the hub was not told about this restore: {e}", file=sys.stderr)


def _run_restore(steps: list, args: argparse.Namespace, recipients: list[dict]) -> int:
    if not args.apply:
        for step in steps:
            print(f"  {step.describe}" + (f"\n      $ {step.shown}" if step.launch else ""))
        print("dry run: nothing changed. Run again with --apply to do this.")
        return 0
    handles = [step.agent["handle"] for step in steps if step.launch and step.agent]
    _announce_restore(handles, restore.time_limit(len(handles), args.stagger))
    try:
        outcome = restore.apply(steps, args.stagger, register=_restore_register(recipients),
                                begin=_restore_begin, ended=_restore_ended,
                                log=lambda line: print(f"  {line}", flush=True))
    finally:
        _announce_restore(handles, 0)
    print(outcome.summary())
    return 1 if outcome.failed or outcome.blocked or outcome.unconfirmed else 0


def _restore_from_hub(args: argparse.Namespace, directory: Path, recipients: list[dict], retired: set[str]) -> int:
    """Restore from the copy the hub keeps, for a machine that lost its own."""
    r = hub_request("GET", "/nodes/snapshot", timeout=10, ok={404})
    if r.status_code == 404:
        print("the hub has no snapshot for this machine yet", file=sys.stderr)
        return 1
    snap = r.json()
    if snap.get("node") != local_node():
        print(f"the hub's snapshot is for {snap.get('node')}, not {local_node()}", file=sys.stderr)
        return 1
    path = restore.save(snap, directory) or directory
    running = restore.running_sessions(recipients, restore.agents_in(snap))
    steps = restore.plan(snap, restore.read_layout(), running, retired=retired)
    print(f"snapshot from the hub (taken {snap.get('taken_at')}, "
          f"{len(restore.agents_in(snap))} agents, kept at {path})")
    return _run_restore(steps, args, recipients)


def cmd_restore(args: argparse.Namespace) -> int:
    directory = Path(args.dir).expanduser()
    data = hub_request("GET", "/recipients", params={"include_retired_sessions": "true"}).json()
    recipients = data["recipients"]
    retired = set(data.get("retired_sessions", []))
    if args.handle:
        if args.from_file or args.from_hub:
            print("--from and --from-hub restore a whole snapshot; leave them out "
                  "to restore one agent", file=sys.stderr)
            return 2
        row, why = restore.find_agent(recipients, args.handle)
        if row is None:
            print(why, file=sys.stderr)
            return 2
        running = restore.running_sessions(recipients, [row])
        steps, why = restore.plan_one(row, restore.read_layout(), local_node(), tmux.server_id() or "",
                                      running, directory)
        if why:
            print(why, file=sys.stderr)
            return 1
        return _run_restore(steps, args, recipients)
    if args.from_hub:
        if args.from_file:
            print("pass --from or --from-hub, not both", file=sys.stderr)
            return 2
        return _restore_from_hub(args, directory, recipients, retired)
    path = Path(args.from_file).expanduser() if args.from_file else restore.pick(directory, tmux.server_id())
    if path is None:
        print(f"no snapshot from an earlier tmux server in {directory}", file=sys.stderr)
        return 1
    snap = json.loads(path.read_text())
    if snap.get("node") != local_node():
        print(f"{path} was taken on {snap.get('node')}, not {local_node()}", file=sys.stderr)
        return 1
    running = restore.running_sessions(recipients, restore.agents_in(snap))
    steps = restore.plan(snap, restore.read_layout(), running, retired=retired)
    print(f"snapshot {path} (taken {snap['taken_at']}, {len(restore.agents_in(snap))} agents)")
    return _run_restore(steps, args, recipients)


def cmd_prune(args: argparse.Namespace) -> int:
    r = hub_request("POST", "/recipients/prune", json={"include_shells": args.include_shells}, timeout=120)
    return _report(r, pretty=True)


def cmd_unregister(args: argparse.Namespace) -> int:
    user = args.user
    if user is None:
        who = caller()
        if who["pane"] or who["agent_id"]:
            user = whoami_lookup(who).get("user_id")
    if user is None:
        print("error: current pane is not registered; pass --user HANDLE", file=sys.stderr)
        return 2
    return _report(hub_request("DELETE", f"/recipients/{quote(user, safe='')}",
                               params={"force": "true"} if args.force else None, timeout=60))


def cmd_tasks(args: argparse.Namespace) -> int:
    path = f"/teams/{quote(args.team, safe='')}/tasks" if args.team else "/tasks"
    tasks = hub_request("GET", path).json()["tasks"]
    if args.status:
        tasks = [t for t in tasks if t["status"] == args.status]
    print(json.dumps({"tasks": tasks}, indent=2))
    return 0


def _parse_deps(raw: str) -> list[int]:
    """'3,5' -> [3, 5]; '' -> [] (clears dependencies on update)."""
    return [int(part) for part in raw.split(",") if part.strip()]


def _acting_fields() -> dict:
    """Who is acting, so a task notification goes out in this agent's name.

    Keep an explicitly unverified pane in the request so the server refuses
    it. Dropping that evidence would make a loopback request look like an
    owner action. A pane from the environment is refused here, in words that
    also help the owner in a terminal that inherited it. (Without TMUX_PANE it
    would be refused too while tmux runs: the pane is then tmux's guess.)
    """
    who = caller()
    if who["pane_verified"] is False and not who["agent_id"] and (pane := own_pane_env()):
        raise HubError(f"{_unclear_who(pane)} Nothing was sent. If you are the owner, do this in the dashboard. "
                       "An agent runs it from its own pane.")
    if not who["pane"] and not who["agent_id"]:
        return {}
    return _identity_payload(who)


def cmd_waiting_token(args):
    """Install a dedicated bearer locally. Only its digest goes to the hub."""
    import secrets
    import tempfile
    from .db.scan import PREFIX

    if urlparse(base_url()).hostname not in ("127.0.0.1", "::1", "localhost"):
        raise HubError("run waiting-token on the hub machine using its loopback URL")
    if args.revoke:
        return _report(hub_request("DELETE", "/waiting/token"))
    path = config.config_path().parent / "waiting.token"
    token = PREFIX + secrets.token_urlsafe(32)
    try:
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as temporary:
            try:
                temporary.write(token + "\n")
                temporary.flush()
                os.fsync(temporary.fileno())
                hub_request("POST", "/waiting/token", json={"token_hash": hashlib.sha256(token.encode()).hexdigest()})
                os.replace(temporary.name, path)
            finally:
                Path(temporary.name).unlink(missing_ok=True)
    except OSError as exc:
        raise HubError(f"cannot install scan credential at {path}: {exc}") from exc
    print(f"Installed scan credential in {path}")
    return 0


def cmd_waiting(args):
    fields = _acting_fields()
    if not fields:
        raise HubError("run buzz waiting from your registered pane")
    path = "/waiting/" + args.action
    if args.action == "list":
        fields.update(state=args.state, offset=args.offset, limit=args.limit)
    elif args.action == "add":
        fields.update(message_id=args.message_id, task_id=args.task_id, entry_id=args.entry_id,
                      question=args.question, reason=args.reason)
    else:
        if not args.id:
            raise HubError("give the entry id to close")
        path = f"/waiting/{args.id}/withdraw"
        fields.update(reason=args.reason, version=args.version)
    return _report(hub_request("POST", path, json=fields), pretty=True)


def cmd_task_create(args: argparse.Namespace) -> int:
    payload: dict = {"title": args.title, **_acting_fields()}
    if args.description:
        payload["description"] = args.description
    if args.assignee:
        payload["assignee"] = args.assignee
    if args.depends_on is not None:
        payload["depends_on"] = _parse_deps(args.depends_on)
    return _report(hub_request("POST", "/tasks", json=payload))


def cmd_task_update(args: argparse.Namespace) -> int:
    payload: dict = {}
    fields = _acting_fields()
    if args.status:
        payload["status"] = args.status
    if args.assignee is not None:
        payload["assignee"] = args.assignee
    if args.worktree is not None:
        payload["worktree"] = args.worktree
        # A path is only meaningful on the machine it is on.
        payload["worktree_node"] = local_node()
    if args.depends_on is not None:
        payload["depends_on"] = _parse_deps(args.depends_on)
    if args.note is not None:
        payload["note"] = args.note
    if not payload:
        print(
            "error: pass --status, --assignee, --worktree, --note, "
            "and/or --depends-on",
            file=sys.stderr,
        )
        return 2
    payload.update(fields)
    return _report(hub_request("PATCH", f"/tasks/{args.id}", json=payload))


def cmd_task_comment(args: argparse.Namespace) -> int:
    # With no pane and no session the hub would take a loopback call for the
    # owner, and the comment would be delivered in the owner's name.
    fields = _acting_fields()
    if not fields:
        print(
            "error: buzz task-comment must run in a registered agent's pane or session; "
            "this one has none, so it cannot tell who is commenting. The owner comments "
            "from the task's dialog on the dashboard.",
            file=sys.stderr,
        )
        return 2
    payload = {"body": args.message, **fields}
    if args.reply_to is not None:
        payload["reply_to"] = args.reply_to
    return _report(hub_request("POST", f"/tasks/{args.id}/comments", json=payload))


def cmd_task_comments(args: argparse.Namespace) -> int:
    """Print a task's thread, oldest first."""
    comments = hub_request("GET", f"/tasks/{args.id}/comments").json()["comments"]
    if not comments:
        print(f"task #{args.id} has no comments")
    for c in comments:
        when = datetime.fromtimestamp(c["created_at"]).strftime("%Y-%m-%d %H:%M")
        kind = "" if c["kind"] == "comment" else f" ({c['kind']})"
        reply = f", reply to {c['reply_to']}" if c.get("reply_to") else ""
        print(f"--- {c['author']}{kind} · {when} · comment {c['id']}{reply}")
        print(c["body"])
        for name in c["attachments"]:
            print(f"[attachment: {name}]")
    return 0


def cmd_model(args: argparse.Namespace) -> int:
    """Change agents' models or reasoning effort, or show what they run."""
    recipients = hub_request("GET", "/recipients").json()["recipients"]
    by_name = {r["user_id"]: r for r in recipients}
    handles = list(args.handles)
    if args.team:
        me = whoami_lookup(caller()).get("user_id")
        mine = by_name.get(me or "")
        if mine is None or mine.get("team_id") is None:
            print("error: --team needs a registered agent on a team", file=sys.stderr)
            return 2
        handles += [r["user_id"] for r in recipients
                    if r.get("team_id") == mine["team_id"] and r["user_id"] != me]
    if not handles:
        print("error: name at least one agent, or pass --team", file=sys.stderr)
        return 2
    unknown = [h for h in handles if h not in by_name]
    if unknown:
        print(f"error: unknown agent(s): {', '.join(unknown)}", file=sys.stderr)
        return 2
    if args.to is None and args.effort is None:
        for h in handles:
            r = by_name[h]
            print(f"{h}: {r.get('flavor')} {r.get('model') or '(model unknown)'}, "
                  f"effort {r.get('effort') or 'unknown'}")
        return 0
    wanted = {key: value for key, value in (("model", args.to), ("effort", args.effort)) if value is not None}
    fields = _acting_fields()
    failed = 0
    for h in dict.fromkeys(handles):
        r = hub_request("POST", f"/agents/{quote(h)}/switch-model",
                        json={**wanted, **fields}, timeout=120, ok=ANY_STATUS)
        if r.is_success:
            body = r.json()
            line = f"{h}: now {body['model'] or '(model unknown)'}, effort {body.get('effort') or 'unknown'}"
            before = body.get("previous_effort")
            if args.effort is None and before and body.get("effort") and before != body["effort"]:
                # The new model does not run at the level the agent had.
                line += f" (was {before})"
            print(line)
            continue
        failed += 1
        print(f"{h}: failed: {_error_text(r)}", file=sys.stderr)
        detail = r.json().get("detail") if r.headers.get("content-type", "").startswith("application/json") else None
        if isinstance(detail, dict) and detail.get("screen"):
            print("  last screen:\n    " + detail["screen"].replace("\n", "\n    "), file=sys.stderr)
    return 1 if failed else 0


def _own_team() -> str | None:
    """The caller's team id, as text, or None when it is on no team."""
    me = whoami_lookup(caller()).get("user_id")
    if me is None:
        return None
    recipients = hub_request("GET", "/recipients").json()["recipients"]
    team_id = next((r.get("team_id") for r in recipients if r["user_id"] == me), None)
    return None if team_id is None else str(team_id)


def _parse_since(raw: str, now: float) -> float:
    """'30m', '2h', '1d', '90s' back from now; a bare number is epoch seconds
    (the `next:` line of `buzz team` prints one)."""
    units = {"s": 1, "m": 60, "h": 3600, "d": 86400}
    raw = raw.strip()
    if raw and raw[-1] in units:
        return now - float(raw[:-1]) * units[raw[-1]]
    return float(raw)


def _board_scope_params() -> dict:
    who = caller()
    if not (who["agent_id"] or who["pane_verified"] or own_pane_env()):
        return {}
    return _identity_payload(who)


def cmd_team(args: argparse.Namespace) -> int:
    ref = args.name or _own_team()
    if ref is None:
        print("error: you are on no team; name one (`buzz team NAME`)", file=sys.stderr)
        return 2
    params: dict = {"stale_hours": args.stale_hours, **_board_scope_params()}
    if args.since is not None:
        try:
            params["since"] = _parse_since(args.since, time.time())
        except ValueError:
            print("error: --since takes 30m, 2h, 1d, or epoch seconds", file=sys.stderr)
            return 2
    r = hub_request("GET", f"/teams/{quote(ref, safe='')}/view", params=params, timeout=10)
    print(r.json()["text"] if not args.json else json.dumps(r.json(), indent=2))
    return 0


def cmd_team_membership(args: argparse.Namespace) -> int:
    who = caller()
    if not (who["agent_id"] or who["pane_verified"]):
        print("error: run this from your registered queen session", file=sys.stderr)
        return 2
    team_id = None
    if args.add:
        team = _own_team()
        if team is None:
            print("error: you are on no team", file=sys.stderr)
            return 2
        team_id = int(team)
    hub_request("POST", f"/agents/{quote(args.agent, safe='')}/team",
                json={"team_id": team_id, **_identity_payload(who)}, timeout=10)
    print(f"{'Added' if args.add else 'Removed'} {args.agent}")
    return 0


def _ago(when: float, now: float) -> str:
    """A board post's age, short enough for one line per post."""
    seconds = max(0.0, now - when)
    for size, unit in ((86400, "d"), (3600, "h"), (60, "m")):
        if seconds >= size:
            return f"{int(seconds // size)}{unit} ago"
    return "just now"


def _board_team_or_fail(args: argparse.Namespace) -> str | None:
    """The board to talk to: --team NAME|ID, else the caller's own team."""
    team = getattr(args, "team", None) or _own_team()
    if team is None:
        print("error: you are on no team; pass --team NAME or ID", file=sys.stderr)
    return team


def cmd_board_read(args: argparse.Namespace) -> int:
    """Read a page of the team's board, marking it read.

    `buzz board` on its own shows the unread posts; `buzz board read` pages
    through the board by id and also marks what it shows as read.
    """
    team = _board_team_or_fail(args)
    if team is None:
        return 2
    # The board is per team and the caller must be a member, so the request
    # carries who is asking; a loopback request without it looks like the owner.
    params: dict = {**_acting_fields(), "mark": 1}
    if args.after is not None:
        params["after"] = args.after
    elif args.before is not None:
        params["before"] = args.before
    if args.thread is not None:
        params["thread"] = args.thread
    if getattr(args, "unread", False):
        params["unread"] = 1
    if args.limit is not None:
        params["limit"] = args.limit
    body = hub_request("GET", f"/teams/{quote(team, safe='')}/board", params=params, timeout=15).json()
    if getattr(args, "json", False):
        print(json.dumps(body, indent=2))
        return 0
    posts = body.get("posts") or []
    head = f"board {body.get('name') or team} (team {body.get('team_id') or team})"
    if body.get("archived"):
        head += ", archived: read-only"
    # The hub marks this page read before it answers, so its unread count is
    # what is left afterwards. What this page held is the useful number.
    if getattr(args, "unread", False):
        print(f"{head}: {len(posts)} new" if posts else f"{head}: nothing new")
    else:
        left = body.get("unread")
        print(f"{head}: {left} unread" if isinstance(left, int) and left else head)
    now = time.time()
    for post in posts:
        line = f"#{post['id']} {post['author']} {_ago(post.get('created_at') or now, now)}"
        if post.get("replies"):
            count = post["replies"]
            line += f", {count} reply" if count == 1 else f", {count} replies"
        if post.get("mentions_me"):
            line += ", mentions you"
        preview = post.get("subject") or post.get("preview") or ""
        print(f"  {line}\n    {preview}" if preview else f"  {line}")
    if not posts:
        print("  no posts here")
    # Cursors are ids, so the way onward is the oldest and newest id on the page.
    if body.get("has_older") and posts:
        print(f"older: buzz board read --team {team} --before #{posts[0]['id']}")
    if body.get("has_newer") and posts:
        print(f"newer: buzz board read --team {team} --after #{posts[-1]['id']}")
    return 0


def cmd_board_show(args: argparse.Namespace) -> int:
    """One post in full, with its replies."""
    team = _board_team_or_fail(args)
    if team is None:
        return 2
    body = hub_request("GET", f"/teams/{quote(team, safe='')}/board/{args.id}",
                       params=_acting_fields(), timeout=15).json()
    if getattr(args, "json", False):
        print(json.dumps(body, indent=2))
        return 0
    post = body.get("post") or body
    replies = body.get("replies") or post.get("replies") or []
    when = time.strftime("%Y-%m-%d %H:%M", time.localtime(post.get("created_at") or 0))
    print(f"#{post['id']} {post['author']} {when}")
    if post.get("subject"):
        print(f"subject: {post['subject']}")
    print()
    print(post.get("body") or "")
    if replies:
        now = time.time()
        print(f"\n{len(replies)} reply:" if len(replies) == 1 else f"\n{len(replies)} replies:")
        for reply in replies:
            print(f"\n#{reply['id']} {reply['author']} {_ago(reply.get('created_at') or now, now)}")
            print((reply.get("body") or "").rstrip())
    return 0


def _board_write(team: str, payload: dict, timeout: float = 20) -> httpx.Response:
    """POST one post or reply; retry once on a timeout with the same client_id,
    so a lost acknowledgement cannot become a second copy on the board."""
    path = f"/teams/{quote(team, safe='')}/board"
    payload = {**payload, **_acting_fields()}
    try:
        return hub_request("POST", path, json=payload, timeout=timeout)
    except HubError as e:
        if not isinstance(e.__cause__, httpx.TimeoutException):
            raise
        print("the hub did not answer; retrying once with the same client id", file=sys.stderr)
    try:
        return hub_request("POST", path, json=payload, timeout=timeout)
    except _Disconnected:
        # Only the retry was refused. The first answer was lost.
        raise HubError("the board did not confirm the first post before disconnection; check the board") from None
    except HubError as e:
        if not isinstance(e.__cause__, httpx.TimeoutException):
            raise
        raise HubError(f"{e}, so it is not on the board") from e.__cause__


def _board_confirm(r: httpx.Response, args: argparse.Namespace, team: str, verb: str) -> int:
    body = r.json()
    if getattr(args, "json", False):
        print(json.dumps(body, indent=2))
    else:
        print(f"{verb} #{body.get('id')} on board {team}")
    return 0


def cmd_board_post(args: argparse.Namespace) -> int:
    """Write a post to the team's board. Nobody is interrupted by it."""
    team = _board_team_or_fail(args)
    if team is None:
        return 2
    body = sys.stdin.read() if args.body == "-" else args.body
    payload: dict = {"body": body, "client_id": uuid.uuid4().hex}
    if args.subject:
        payload["subject"] = args.subject
    return _board_confirm(_board_write(team, payload), args, team, "posted")


def cmd_board_reply(args: argparse.Namespace) -> int:
    """Reply to a root post."""
    team = _board_team_or_fail(args)
    if team is None:
        return 2
    body = sys.stdin.read() if args.body == "-" else args.body
    payload: dict = {"body": body, "reply_to": args.id, "client_id": uuid.uuid4().hex}
    return _board_confirm(_board_write(team, payload), args, team, f"replied to #{args.id}:")


def cmd_digest(args: argparse.Namespace) -> int:
    params: dict = {"minutes": args.minutes}
    if args.after_message is not None:
        params["after_message"] = args.after_message
    if args.team is not None:
        team = args.team or _own_team()
        if team is None:
            print("error: you are on no team; pass --team NAME", file=sys.stderr)
            return 2
        params["team"] = team
        params.update(_board_scope_params())
    r = hub_request("GET", "/digest", params=params, timeout=10)
    print(r.json()["text"] if not args.json else json.dumps(r.json(), indent=2))
    return 0


def cmd_supervisor(args: argparse.Namespace) -> int:
    if args.clear:
        r = hub_request("DELETE", "/supervisor", timeout=10)
    elif args.handle:
        payload = {"user_id": args.handle}
        if args.objective:
            payload["objective"] = args.objective
        r = hub_request("PUT", "/supervisor", json=payload, timeout=15)
    else:
        r = hub_request("GET", "/supervisor")
        if r.json()["supervisor"] is None:
            print("no supervisor is set; appoint one with: buzz supervisor <handle> --objective \"...\"")
            return 0
    return _report(r, pretty=True)


def cmd_idle_compact(args: argparse.Namespace) -> int:
    changes = {k: v for k, v in (("min_tokens", args.min_tokens), ("idle_minutes", args.idle_minutes)) if v is not None}
    if args.state:
        changes["enabled"] = args.state == "on"
    r = hub_request("PUT", "/idle-compact", json=changes, timeout=15) if changes else hub_request("GET", "/idle-compact")
    if r.status_code != 200 or args.json:
        return _report(r, pretty=True)
    view = r.json()
    s = view["settings"]
    print(f"idle compaction is {'on' if s['enabled'] else 'off'}: from {s['min_tokens']:,} tokens, "
          f"after {s['idle_minutes']} min idle; queens and the supervisor only")
    for h in view["harnesses"]:
        print(f"  {h['flavor']:7} {h['mode']:7} {h['note']}")
    for a in view["agents"]:
        print(f"  {a['user_id']}: {a['state']}" + (f" ({a['reason']})" if a.get("reason") else ""))
    for c in view["recent"][:5]:
        when = time.strftime("%Y-%m-%d %H:%M", time.localtime(c["claimed_at"]))
        print(f"  {when} {c['user_id']}: {c['result']}" + (f" ({c['detail']})" if c.get("detail") else ""))
    return 0


def cmd_spawn(args: argparse.Namespace) -> int:
    payload: dict = {"flavor": args.flavor}
    if args.model:
        payload["model"] = args.model
    if args.effort:
        payload["effort"] = args.effort
    if args.node:
        payload["node"] = args.node
    if args.cwd:
        payload["cwd"] = args.cwd
    if args.terminal:
        payload["terminal"] = args.terminal
    return _report(hub_request("POST", "/agents/spawn", json=payload, timeout=30))


def cmd_switch(args: argparse.Namespace) -> int:
    """Move agents to another harness, carrying their conversations over.

    Several handles switch one after another; the caller's own agent goes last,
    because a switch respawns the pane this command is running in.
    """
    recipients = hub_request("GET", "/recipients").json()["recipients"]
    by_name = {r["user_id"]: r for r in recipients}
    me = whoami_lookup(caller()).get("user_id")
    handles = list(args.handles)
    if args.team:
        mine = by_name.get(me or "")
        if mine is None or mine.get("team_id") is None:
            print("error: --team needs a registered agent on a team", file=sys.stderr)
            return 2
        handles += [r["user_id"] for r in recipients
                    if r.get("team_id") == mine["team_id"] and r["user_id"] != me]
    if not handles:
        print("error: name at least one agent, or pass --team", file=sys.stderr)
        return 2
    ordered = list(dict.fromkeys(handles))
    unknown = [h for h in ordered if h not in by_name]
    if unknown:
        # Check them all before switching any, so a typo moves nothing.
        print(f"error: unknown agent(s): {', '.join(unknown)}; nothing was switched", file=sys.stderr)
        return 2
    if me in ordered:
        ordered.remove(me)
        ordered.append(me)
        print(f"{me}: switching last, so this command is not cut off by its own pane", file=sys.stderr)

    payload = {"to": args.to, "model": args.model, "force": args.force, "dry_run": not args.apply,
               **_acting_fields()}
    # Sent only when set: a hub from before these fields rejects them.
    if args.max_chars is not None:
        payload["max_chars"] = args.max_chars
    if args.over_window:
        payload["over_window"] = True
    if args.rewrite:
        payload["rewrite"] = True
    if args.convert:
        payload["convert"] = True
    if args.plan is not None and not args.plan.strip():
        print("error: --plan is empty; nothing was switched", file=sys.stderr)
        return 2
    if args.plan and (not args.apply or len(ordered) != 1):
        print("error: --plan goes with --apply and one agent: each plan is of one agent", file=sys.stderr)
        return 2

    def request(h: str, **over):
        # Another machine may take 90 s to plan and 90 s to write (nodes.HANDOFF_TTL).
        return hub_request("POST", f"/agents/{quote(h, safe='')}/switch", json={**payload, **over}, timeout=300,
                           ok=ANY_STATUS)

    failed = 0
    for h in ordered:
        # Without --plan, --apply makes a plan and applies that one.
        r = request(h, dry_run=True) if not args.plan else None
        if args.apply and (r is None or r.is_success):
            r = request(h, fingerprint=args.plan or r.json()["plan"].get("fingerprint"))
        if not r.is_success:
            failed += 1
            print(f"{h}: failed: {_error_text(r)}", file=sys.stderr)
            continue
        body = r.json()
        plan = body.get("plan") or {}
        if not args.apply:
            print(json.dumps(body, indent=2))
            if plan.get("fingerprint"):
                options = [*(["--model", args.model] if args.model else []),
                           *(["--max-chars", str(args.max_chars)] if args.max_chars is not None else []),
                           *(["--force"] if args.force else []), *(["--rewrite"] if args.rewrite else []),
                           *(["--over-window"] if args.over_window else []), *(["--convert"] if args.convert else [])]
                print("to apply exactly this plan: " + shlex.join(
                    ["buzz", "switch", h, "--to", args.to, *options, "--apply", "--plan", plan["fingerprint"]]),
                    file=sys.stderr)
            continue
        session = plan.get("session_id") if plan.get("route") != "seed" else None
        print(f"{h}: now {plan.get('to') or args.to}" + (f" (session {session})" if session else ""))
        if plan.get("review_note"):
            print(f"{h}: waits for you before going on: {plan['review_note']}")
        for note in ("return_note", "given_note", "copy_note", "access_note", "model_note", "effort_note", "image_note", "budget_note", "unchecked", "startup_note"):
            if plan.get(note):
                print(f"{h}: {plan[note]}")
        if warning := body.get("warning"):
            print(f"{h}: {warning}", file=sys.stderr)
    return 1 if failed else 0


def cmd_resume(args: argparse.Namespace) -> int:
    if args.apply and not args.source:
        print("error: --apply goes with --source; nothing was resumed", file=sys.stderr)
        return 2
    def request(**fields):
        return hub_request("POST", f"/agents/{quote(args.handle, safe='')}/resume",
                           json={**_acting_fields(), **fields}, timeout=60, ok=ANY_STATUS)

    r = request(source=True, apply=args.apply) if args.source else request()
    if args.source and r.status_code == 422:
        # An older hub: it refused `apply` before it did anything, and it goes
        # back without a warning.
        if not args.apply:
            print(f"{args.handle}: the session from before the switch does not have what the agent received and did "
                  f"since (`buzz messages --user {args.handle}` shows the messages)")
            print("nothing changed. Run again with --apply to go back.")
            return 0
        r = request(source=True)
    if not r.is_success:
        print(f"{args.handle}: failed: {_error_text(r)}", file=sys.stderr)
        return 1
    body = r.json()
    if body.get("status") == "planned":
        count = body["left_behind"]
        print(f"{args.handle}: the {body['to']} session from before the switch does not have what {body['left']} "
              f"received and did since: {count} message{'' if count == 1 else 's'} "
              f"(`buzz messages --user {args.handle}` shows them)")
        print("nothing changed. Run again with --apply to go back.")
        return 0
    print(f"{args.handle}: resumed on {body['node']} in {body['pane_label']} ({body['cwd']})")
    if body.get("launch") != "ok":
        print(f"{args.handle}: launch {body.get('launch')}: {body.get('launch_error') or ''}".rstrip(), file=sys.stderr)
    return 0


def cmd_stop(args: argparse.Namespace) -> int:
    return _report(hub_request("POST", f"/agents/{quote(args.handle, safe='')}/stop", timeout=60))


def cmd_retire(args: argparse.Namespace) -> int:
    if not args.yes:
        if not sys.stdin.isatty():
            print("Use --yes to confirm retirement when stdin is not a terminal.", file=sys.stderr)
            return 2
        try:
            answer = input(f"Retire {args.handle}, archive its history, and free its name? [y/N] ")
        except (EOFError, KeyboardInterrupt):
            return 1
        if answer.strip().lower() not in {"y", "yes"}:
            return 1
    result = hub_request("POST", f"/agents/{quote(args.handle, safe='')}/retire", timeout=60).json()
    print(f"Retired {args.handle}. History: {result['archive_id']}. The name is available again.")
    for task in result["reopened_tasks"]:
        print(f"Reopened and unassigned #{task['id']}: {task['title']}")
    return 0


def cmd_join(args: argparse.Namespace) -> int:
    """Point this machine at a hub: write the settings file, then check the
    hub answers and takes this token for this node."""
    node = args.node or config.hostname()
    path = config.write(args.hub, args.token, node)
    hub = base_url()
    reachable, enrolled, problem = False, False, None
    try:
        hub_request("GET", "/health")
        reachable = True
        r = hub_request("GET", "/nodes/me", ok={401})
        me = r.json() if r.is_success else {}
        if r.status_code == 401:
            problem = "the hub rejected the token"
        elif me.get("kind") == "node" and me.get("node") != node:
            problem = f"the token belongs to node {me.get('node')!r}, not {node!r}; pass --node {me.get('node')}"
        elif me.get("kind") == "node":
            enrolled = True
        else:
            problem = "no token given: the hub sees this as the owner, which only works on the hub itself"
    except HubError as e:
        problem = str(e)
    print(json.dumps({"config": str(path), "hub": hub, "node": node,
                      "hub_reachable": reachable, "enrolled": enrolled}, indent=2))
    if problem:
        print(f"warning: {problem}; settings were written anyway", file=sys.stderr)
        return 1
    return 0


def cmd_node_token(args: argparse.Namespace) -> int:
    """Enrol a node with the hub (or rotate its token). Prints the token once."""
    body = hub_request("POST", f"/nodes/{quote(args.name, safe='')}/token").json()
    print(json.dumps(body, indent=2))
    # The join command runs on the other machine, so a loopback hub address
    # would point at that machine itself; guess this host's name instead.
    hub = base_url()
    host = urlparse(hub).hostname or ""
    if host in ("127.0.0.1", "localhost", "::1"):
        port = urlparse(hub).port or 8765
        hub = f"http://{config.hostname()}:{port}"
        print(f"(hub address guessed as {hub}; use this machine's tailnet name if that is wrong)", file=sys.stderr)
    print(
        f"On {body['name']}, run:\n  buzz join {shlex.quote(hub)} "
        f"--token {shlex.quote(body['token'])} --node {shlex.quote(body['name'])}",
        file=sys.stderr,
    )
    return 0


def cmd_nodes(_: argparse.Namespace) -> int:
    return _report(hub_request("GET", "/nodes"), pretty=True)


def cmd_export(args: argparse.Namespace) -> int:
    """Write this machine's agents, teams, and tasks out as a bundle.

    Reads the database without writing to it, so it is safe against a live
    server's file or an archived copy.
    """
    path = args.db or os.environ.get("AGENT_SWARM_DB", "~/.agent-swarm/db.sqlite")
    try:
        conn = bundle.open_readonly(path)
        data = bundle.read(conn, with_messages=args.with_messages)
    except bundle.Invalid as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    text = json.dumps(data, indent=1)
    counts = {k: len(data[k]) for k in ("agents", "teams", "tasks", "messages")}
    counts["comments"] = sum(len(t["comments"]) for t in data["tasks"])
    if args.out and args.out != "-":
        out = Path(args.out).expanduser()
        out.write_text(text)
        print(json.dumps({"out": str(out), "source": data["source"]["id"], **counts}, indent=2))
    else:
        print(text)
        print(json.dumps({"source": data["source"]["id"], **counts}), file=sys.stderr)
    return 0


def cmd_import(args: argparse.Namespace) -> int:
    """Hand a bundle to the hub, for agents that run on `--node`."""
    try:
        data = json.loads(Path(args.bundle).expanduser().read_text())
    except (OSError, ValueError) as e:
        print(f"error: could not read {args.bundle}: {e}", file=sys.stderr)
        return 2
    payload = {
        "node": args.node, "bundle": data, "dry_run": args.dry_run,
        "again": args.again, "merge_teams": args.merge_teams,
    }
    body = hub_request("POST", "/import", json=payload, timeout=120).json()
    print(json.dumps(body["report"], indent=2))
    if body["dry_run"]:
        print("\nnothing was written; run again without --dry-run", file=sys.stderr)
    if body.get("register"):
        print(
            "\nOn " + args.node + ", only agents still running and not automatically "
            "reconnected need to run their line inside their own pane. "
            "Offline agents can wait until resumed:", file=sys.stderr,
        )
        for line in body["register"]:
            print("  " + line, file=sys.stderr)
    return 0


ALLOW_MODEL_SWITCH = {
    "hookSpecificOutput": {
        "hookEventName": "PreModelSwitch",
        "permissionDecision": "allow",
    }
}


def cmd_allow_model_switch(args: argparse.Namespace) -> int:
    """Answer Claude Code's PreModelSwitch hook: allow the switch.

    Claude Code asks before a model switch once a conversation holds tokens
    ("Switch model? ... This conversation is cached for the current model.
    Switching to X means the full history gets re-read"), because the new
    model re-reads everything and the prompt cache is lost. A switch made
    through Buzz is always intentional, so the hook that hooks/install writes
    allows every one of them; a hook that allows also skips the question, so
    the model picker's `s` applies at once.
    """
    print(json.dumps(ALLOW_MODEL_SWITCH))
    return 0


def cmd_whoami(_: argparse.Namespace) -> int:
    who = caller()
    answer = whoami_lookup(who) if (who["pane"] or who["agent_id"]) else {}
    if who["pane_verified"] is False and not answer.get("identified_by") == "session":
        print(f"warning: {_not_in_pane_message(who)}", file=sys.stderr)
    session = who["agent_id"]
    print(
        json.dumps(
            {
                "user": answer.get("user_id"),
                "owner_note": answer.get("owner_note"),
                "identified_by": answer.get("identified_by"),
                "session": f"{session[:8]}…" if session else None,
                "pane": who["pane"],
                "in_pane": who["pane_verified"],
                "node": local_node(),
                "server": base_url(),
                **({"detail": answer["detail"]} if answer.get("detail") else {}),
            },
            indent=2,
        )
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="buzz")
    sub = p.add_subparsers(dest="cmd", required=True)

    reg = sub.add_parser("register", help="register this agent's pane with the hub; prints the protocol brief")
    reg.add_argument("--pane", help="the agent's tmux pane (default: the pane this runs in)")
    reg.add_argument(
        "--name",
        help="preferred handle; granted when free, 409 when another agent holds it "
        "(default: server picks from the name pool)",
    )
    reg.add_argument(
        "--agent-id",
        help="stable session identifier (e.g. conversation UUID); used as real identity",
    )
    reg.add_argument(
        "--model",
        help="exact model id shown on the dashboard (e.g. claude-opus-4-7); "
        "default: what the harness reports (PI_MODEL, Codex config)",
    )
    reg.add_argument(
        "--flavor",
        help="delivery flavor (claude, codex, pi, agy, hermes); default: the harness this runs under",
    )
    reg.add_argument(
        "--instructions",
        help="human guidance for peers talking to this agent",
    )
    reg.add_argument(
        "--message-prefix",
        help="literal text prefixed to each delivered message (e.g. '/queue ')",
    )
    reg.add_argument(
        "--submit-key",
        help="tmux key name used to submit each delivered message (default: C-m)",
    )
    reg.set_defaults(func=cmd_register)

    unregister = sub.add_parser("unregister", help="remove one registration without deleting messages or tasks")
    unregister.add_argument("--user", help="handle to remove (default: current pane's handle)")
    unregister.add_argument("--force", action="store_true",
                            help="remove it even when its last restart, switch or resume may still be running")
    unregister.set_defaults(func=cmd_unregister)

    snap = sub.add_parser(
        "snapshot", help="save this machine's tmux layout and the agent in each pane, for restore"
    )
    snap.add_argument("--dir", default=str(restore.SNAPSHOT_DIR))
    snap.set_defaults(func=cmd_snapshot)

    rsa = sub.add_parser(
        "restart", help="restart agents in place with their harness's resume command, e.g. after an upgrade"
    )
    rsa.add_argument("handles", nargs="*", help="agents to restart")
    rsa.add_argument("--all", action="store_true", help="running agents on nodes you can manage")
    rsa.add_argument("--flavor", help="with --all: only this harness (claude, codex, pi, agy, hermes)")
    rsa.add_argument("--force", action="store_true", help="also restart agents without observed idle activity")
    rsa.add_argument("--apply", action="store_true", help="do it; without this, only print the plan")
    rsa.add_argument("--stagger", type=float, default=3.0, help="seconds between restarts")
    rsa.set_defaults(func=cmd_restart)

    rst = sub.add_parser(
        "restore", help="after a reboot, recreate tmux sessions from a snapshot and resume the agents; "
                        "with a handle, resume just that stopped agent"
    )
    rst.add_argument(
        "handle", nargs="?",
        help="resume only this stopped agent: its full handle, or its first part (smew) when unambiguous",
    )
    rst.add_argument("--dir", default=str(restore.SNAPSHOT_DIR))
    rst.add_argument(
        "--from", dest="from_file",
        help="snapshot file (default: newest one from an earlier tmux server); not with a handle",
    )
    rst.add_argument(
        "--from-hub", action="store_true",
        help="restore this machine from the copy the hub keeps; not with a handle",
    )
    rst.add_argument("--apply", action="store_true", help="do it; without this, only print the plan")
    rst.add_argument("--stagger", type=float, default=5.0, help="seconds between agent launches")
    rst.set_defaults(func=cmd_restore)

    snd = sub.add_parser("send", help="send a message to an agent, the owner, or a team's queen")
    dest = snd.add_mutually_exclusive_group(required=True)
    dest.add_argument("--to")
    dest.add_argument("--to-queen", metavar="TEAM",
                      help="send to the current queen of a team, by team name or id; the reply names the queen")
    snd.add_argument("--message")
    snd.add_argument("--attach", action="append", metavar="PATH",
                     help="attach a file (repeatable); images show inline on the dashboard, "
                     "and a recipient agent gets a local path to each. Works on the hub machine only")
    snd.add_argument("--context")
    snd.add_argument("--reply-to", type=int, help="id of the message this responds to")
    snd.add_argument("--pane", help="the agent's tmux pane, when this process isn't in it")
    snd.add_argument("--as-service", metavar="NAME", help="use a service credential: to the owner, or to a queen "
                     "the owner allowed (service-grant)")
    snd.set_defaults(func=cmd_send)

    ntf = sub.add_parser("notify", help="notify the owner about a result or a blocking decision")
    ntf.add_argument("text")
    ntf.add_argument("--context")
    ntf.add_argument("--pane")
    ntf.add_argument("--as-service", metavar="NAME", help="use a service credential")
    ntf.set_defaults(func=cmd_notify)
    for command in (snd, ntf):
        command.add_argument("--asks", help="one decision needed from the owner, not an offer. A team member's goes to its queen, "
                             "unless it answers the owner (send --reply-to)")
        command.add_argument("--replaces", type=int, metavar="ID",
                             help="with --asks: your open question that this one asks again in other words")
    token = sub.add_parser("waiting-token", help="owner only, create or rotate the local brief credential")
    token.add_argument("--revoke", action="store_true")
    token.set_defaults(func=cmd_waiting_token)
    wait = sub.add_parser("waiting", help="questions waiting on the owner")
    wait.add_argument("action", nargs="?", default="list", choices=("list", "add", "close"))
    wait.add_argument("id", nargs="?", type=int, help="entry to close")
    wait.add_argument("--state", choices=("open", "closed"), default="open")
    wait.add_argument("--limit", type=int, default=10)
    wait.add_argument("--offset", type=int, default=0)
    wait.add_argument("--message-id", type=int)
    wait.add_argument("--task-id", type=int)
    wait.add_argument("--entry-id", type=int, help="upgrade this finding")
    wait.add_argument("--question")
    wait.add_argument("--reason", help="required to add or close")
    wait.add_argument("--version", type=int)
    wait.set_defaults(func=cmd_waiting)

    svc = sub.add_parser("service-token", help="register a send-only service and write its private token file")
    svc.add_argument("name")
    svc_mode = svc.add_mutually_exclusive_group()
    svc_mode.add_argument("--prepare", action="store_true", help="write the private file locally and print its SHA-256 digest")
    svc_mode.add_argument("--register-hash", metavar="DIGEST", help="register a digest prepared on the service host")
    svc.add_argument("--as-owner", action="store_true", help="use owner auth even from inside a tmux pane")
    svc.set_defaults(func=cmd_service_token)

    revoke = sub.add_parser("service-revoke", help="revoke a service token on the hub (owner only)")
    revoke.add_argument("name")
    revoke.set_defaults(func=cmd_service_revoke)

    grant = sub.add_parser("service-grant", help="let a service message the queen of one team (owner only); "
                           "without --team, show what it may do")
    grant.add_argument("name")
    grant.add_argument("--team", help="team name or id")
    grant.add_argument("--revoke", action="store_true", help="take the permission for --team away")
    grant.add_argument("--as-owner", action="store_true", help="for the owner, inside a tmux pane")
    grant.set_defaults(func=cmd_service_grant)

    msg = sub.add_parser("messages", help="recent messages, for history (delivery is push; do not poll)")
    msg.add_argument("--user")
    msg.add_argument("--limit", type=int, default=20)
    msg.add_argument("--id", type=int, help="show just this message, e.g. one a reply points at")
    msg.set_defaults(func=cmd_messages)

    rcp = sub.add_parser("recipients", help="list registered agents")
    rcp.set_defaults(func=cmd_recipients)

    prune = sub.add_parser(
        "prune",
        help="forget registered agents whose tmux pane no longer exists",
    )
    prune.add_argument("--include-shells", action="store_true",
                       help="also forget panes that only run a bare shell")
    prune.set_defaults(func=cmd_prune)

    tsk = sub.add_parser("tasks", help="list tasks")
    tsk.add_argument("--status", choices=["open", "picked_up", "done"])
    tsk.add_argument("--team", metavar="TEAM",
                     help="only this team's tasks (name or id): its members' and the team's own")
    tsk.set_defaults(func=cmd_tasks)

    tcreate = sub.add_parser(
        "task-create", help="file a task so it appears on the shared task board"
    )
    tcreate.add_argument("title")
    tcreate.add_argument("--description")
    tcreate.add_argument("--assignee")
    tcreate.add_argument(
        "--depends-on", help="comma-separated task ids this task waits on (e.g. 3,5)"
    )
    tcreate.set_defaults(func=cmd_task_create)

    tup = sub.add_parser("task-update", help="change a task: status, assignee, worktree, dependencies, note")
    tup.add_argument("id", type=int)
    tup.add_argument("--status", choices=["open", "picked_up", "done"])
    tup.add_argument("--assignee")
    tup.add_argument("--worktree")
    tup.add_argument(
        "--depends-on",
        help="comma-separated task ids this task waits on; empty string clears",
    )
    tup.add_argument(
        "--note",
        help="how to verify the work: how to use it, how to reproduce the "
        "problem it fixes, and where to look. Required to close a task.",
    )
    tup.set_defaults(func=cmd_task_update)

    tcom = sub.add_parser(
        "task-comment", help="post to a task's thread: progress, a question, an answer"
    )
    tcom.add_argument("id", type=int)
    tcom.add_argument("--message", required=True, help="the comment, as Markdown")
    tcom.add_argument("--reply-to", type=int, metavar="COMMENT_ID",
                      help="the comment this one answers; buzz task-comments N shows the ids")
    tcom.set_defaults(func=cmd_task_comment)

    tcoms = sub.add_parser("task-comments", help="read a task's thread, oldest first")
    tcoms.add_argument("id", type=int)
    tcoms.set_defaults(func=cmd_task_comments)

    mdl = sub.add_parser(
        "model",
        help="change agents' models or reasoning effort for their current session, or show them "
        "(owner, the agents' queen, or the swarm supervisor)",
    )
    mdl.add_argument("handles", nargs="*", help="agents to switch")
    mdl.add_argument("--team", action="store_true", help="every other member of my team")
    mdl.add_argument(
        "--to",
        help="model as the harness names it: sonnet / claude-opus-5-5, a Codex slug, "
        "Pi's provider/id. Without --to or --effort, show each agent's model and effort.",
    )
    mdl.add_argument(
        "--effort",
        help="reasoning effort as the harness names it (Claude: low..max; Codex: low..ultra, and persistent on gpt-6.3-astra; "
        "Pi's thinking level: off..max; agy: the levels its model lists). For this session only. "
        "A level the harness or model lacks is refused, with the valid ones listed.",
    )
    mdl.set_defaults(func=cmd_model)

    st = sub.add_parser(
        "status", help="say in a line what you are working on; shown on the dashboard"
    )
    st.add_argument("text", help='e.g. "working on #12: pane-id migration"')
    st.add_argument("--pane", help="the agent's tmux pane, when this process isn't in it")
    st.set_defaults(func=cmd_status)

    auto = sub.add_parser(
        "autoregister",
        help="register from a harness startup hook, only when it owns its tmux pane",
    )
    auto.add_argument("--hook", action="store_true",
                      help="read the hook's JSON on stdin and answer as SessionStart hook output")
    auto.add_argument("--verbose", action="store_true", help="say why registration was skipped")
    auto.set_defaults(func=cmd_autoregister)

    allow = sub.add_parser(
        "allow-model-switch",
        help="answer Claude Code's PreModelSwitch hook: allow, since a switch is intentional",
    )
    allow.set_defaults(func=cmd_allow_model_switch)

    who = sub.add_parser("whoami", help="show your handle, pane, node and the hub URL")
    who.set_defaults(func=cmd_whoami)

    dg = sub.add_parser(
        "digest", help="what changed in the swarm (agents, tasks, messages), as text for an agent to read"
    )
    dg.add_argument("--minutes", type=float, default=60, help="window when no cursor is given (default 60)")
    dg.add_argument(
        "--after-message", type=int,
        help="exact cursor: the message id the last digest ended with (its final line names it)",
    )
    dg.add_argument("--json", action="store_true", help="print the text, cursor, and counts as JSON")
    dg.add_argument(
        "--team", nargs="?", const="", metavar="TEAM",
        help="only this team's members, tasks and messages (name or id; default: your own team)",
    )
    dg.set_defaults(func=cmd_digest)

    tm = sub.add_parser(
        "team", help="one team for its queen: members, open tasks, dependencies, and what needs a decision"
    )
    tm.add_argument("name", nargs="?", help="team name or id (default: your own team)")
    tm.add_argument("--json", action="store_true", help="print the view as JSON")
    tm.add_argument(
        "--stale-hours", type=float, default=4.0,
        help="a picked-up task is stale after this many hours with no message, status line or task update (default 4)",
    )
    tm.add_argument(
        "--since", metavar="WHEN",
        help="only members and tasks that changed since then: 30m, 2h, 1d, or epoch seconds (flags always show)",
    )
    tm.set_defaults(func=cmd_team)

    for verb, add, help_text in (
        ("team-add", True, "add an unassigned agent to your team (queen only)"),
        ("team-remove", False, "remove an agent from your team (queen only)"),
    ):
        membership = sub.add_parser(verb, help=help_text)
        membership.add_argument("agent", help="agent handle")
        membership.set_defaults(func=cmd_team_membership, add=add)


    # The board's flags live on a shared parent so `buzz board --team X` and
    # `buzz board read --team X` both work. SUPPRESS keeps a subparser's copy
    # from overwriting a flag given before the subcommand.
    board_flags = argparse.ArgumentParser(add_help=False)
    board_flags.add_argument("--team", default=argparse.SUPPRESS,
                             help="team name or id (default: your own team)")
    board_flags.add_argument("--json", action="store_true", default=argparse.SUPPRESS,
                             help="print the hub's JSON instead of a readable page")

    brd = sub.add_parser(
        "board", parents=[board_flags],
        help="the team board: read and post without interrupting anyone",
        description="Each team has one board. Posts are stored, never typed into a pane, so "
                    "nobody is interrupted. `buzz board` shows unread posts and marks them read.",
    )
    brd.set_defaults(func=cmd_board_read, unread=True, board_cmd=None,
                     after=None, before=None, thread=None, limit=None)
    bsub = brd.add_subparsers(dest="board_cmd", title="board commands")

    brd_read = bsub.add_parser("read", parents=[board_flags],
                               help="read a page of the board, marking it read")
    brd_read.add_argument("--after", type=int, metavar="ID", help="posts newer than this id")
    brd_read.add_argument("--before", type=int, metavar="ID", help="posts older than this id")
    brd_read.add_argument("--thread", type=int, metavar="ROOT", help="one thread: a root post and its replies")
    brd_read.add_argument("--limit", type=int, help="posts per page (default 20, max 50)")
    brd_read.set_defaults(func=cmd_board_read, unread=False)

    brd_show = bsub.add_parser("show", parents=[board_flags],
                               help="one post in full, with its replies")
    brd_show.add_argument("id", type=int, metavar="ID")
    brd_show.set_defaults(func=cmd_board_show, unread=False)

    brd_post = bsub.add_parser("post", parents=[board_flags],
                               help="write a post; prints its id")
    brd_post.add_argument("body", help="the post, in Markdown; '-' reads it from stdin")
    brd_post.add_argument("--subject", help="optional one-line subject (roots only)")
    brd_post.set_defaults(func=cmd_board_post, unread=False)

    brd_reply = bsub.add_parser("reply", parents=[board_flags],
                                help="reply to a root post")
    brd_reply.add_argument("id", type=int, metavar="ID", help="the root post to reply to")
    brd_reply.add_argument("body", help="the reply, in Markdown; '-' reads it from stdin")
    brd_reply.set_defaults(func=cmd_board_reply, unread=False)

    sup = sub.add_parser(
        "supervisor",
        help="show, appoint, or clear the swarm supervisor: the agent the owner asks about the whole swarm",
    )
    sup.add_argument("handle", nargs="?", help="agent to appoint; omit to show the current one")
    sup.add_argument("--objective", help="what to watch or drive; delivered with the role prompt")
    sup.add_argument("--clear", action="store_true", help="end the role")
    sup.set_defaults(func=cmd_supervisor)

    ic = sub.add_parser(
        "idle-compact",
        help="show or change idle compaction: /compact for queens and the supervisor after a long idle (owner only)",
    )
    ic.add_argument("state", nargs="?", choices=["on", "off"], help="turn it on or off; omit to show")
    ic.add_argument("--min-tokens", type=int, help="smallest context it compacts (default 200000)")
    ic.add_argument("--idle-minutes", type=int, help="idle time before it compacts (default 54)")
    ic.add_argument("--json", action="store_true", help="print the hub's answer as JSON")
    ic.set_defaults(func=cmd_idle_compact)

    sp = sub.add_parser("spawn", help="launch a new agent in a fresh tmux window (or Rex block) and register it")
    sp.add_argument("--flavor", default="claude", choices=list(harnesses.SPAWNABLE_FLAVORS))
    sp.add_argument("--model", help="one of the harness's known models (see the dashboard's spawn menu)")
    sp.add_argument("--effort", help="reasoning effort for the new session, as the harness names its levels")
    sp.add_argument("--node", help="machine to spawn on (default: the hub)")
    sp.add_argument("--cwd", help="start folder, one of that machine's AGENT_SWARM_SPAWN_DIRS "
                    "written the same way, e.g. ~/agents (default: the first of them)")
    sp.add_argument("--terminal", choices=["tmux", "rex"],
                    help="start in a tmux window (default) or a Rex block; Rex needs a Rex server "
                    "already running on that machine")
    sp.set_defaults(func=cmd_spawn)

    swt = sub.add_parser(
        "switch", help="move agents to another harness (claude, codex, pi, agy), keeping their conversations "
        "(yourself; others: owner, their queen, or the swarm supervisor)"
    )
    swt.add_argument("handles", nargs="*", metavar="handle",
                     help="one or more agents to move")
    swt.add_argument("--team", action="store_true",
                     help="also switch every member of your team")
    swt.add_argument("--to", required=True, help="the harness to move it to")
    swt.add_argument("--model", help="model for the new harness, if it takes one of that harness's models")
    swt.add_argument("--max-chars", type=int, default=None,
                     help="how much transcript to carry over, in characters (default: about a quarter of "
                          f"the target model's window, at most {handoff.MAX_BUDGET_CHARS:,})")
    swt.add_argument("--force", action="store_true",
                     help="switch even when it is busy (its turn in progress is lost)")
    swt.add_argument("--rewrite", action="store_true",
                     help="allow the harness it is already on: its session is written again")
    swt.add_argument("--over-window", action="store_true",
                     help="switch even when the conversation would fill more than half of the target model's window")
    swt.add_argument("--convert", action="store_true",
                     help="convert the conversation even when it could continue a copy of its earlier session "
                          "on that harness")
    swt.add_argument("--apply", action="store_true", help="do it; without this, only print the plan")
    swt.add_argument("--plan", metavar="FINGERPRINT",
                     help="with --apply: only if the agent is still as in the plan with this fingerprint "
                          "(a dry run prints the command). Without it, --apply makes a new plan and applies that")
    swt.set_defaults(func=cmd_switch)

    rsm = sub.add_parser(
        "resume", help="start a stopped agent's session again in a new window on its own machine "
        "(owner, its queen, or the swarm supervisor)")
    rsm.add_argument("handle")
    rsm.add_argument("--source", action="store_true",
                     help="after a switch whose harness never registered: start the harness and session from before it. "
                          "That session does not have what the agent received and did since the switch")
    rsm.add_argument("--apply", action="store_true",
                     help="with --source: go back even when the agent received messages since the switch; "
                          "without this, only say how many")
    rsm.set_defaults(func=cmd_resume)

    stp = sub.add_parser("stop", help="kill an agent's tmux pane")
    stp.add_argument("handle")
    stp.set_defaults(func=cmd_stop)

    retire = sub.add_parser("retire", help="stop an agent, archive its history, and free its name (owner only)")
    retire.add_argument("handle")
    retire.add_argument("--yes", action="store_true", help="confirm retirement")
    retire.set_defaults(func=cmd_retire)

    join = sub.add_parser(
        "join", help="point this machine at a hub (writes ~/.agent-swarm/node.toml)"
    )
    join.add_argument("hub", help="hub URL, e.g. http://willow-linux:8765")
    join.add_argument("--token", help="this machine's token, from `buzz node-token` on the hub")
    join.add_argument("--node", help="this machine's node name (default: short hostname)")
    join.set_defaults(func=cmd_join)

    ntok = sub.add_parser(
        "node-token", help="enrol a machine with this hub, or rotate its token; prints it once"
    )
    ntok.add_argument("name", help="the node name that machine will register as")
    ntok.set_defaults(func=cmd_node_token)

    nds = sub.add_parser("nodes", help="list enrolled machines")
    nds.set_defaults(func=cmd_nodes)

    exp = sub.add_parser(
        "export", help="write this machine's agents, teams, and tasks out as a bundle"
    )
    exp.add_argument("--db", help="database to read (default: $AGENT_SWARM_DB)")
    exp.add_argument("--out", help="file to write (default: standard output)")
    exp.add_argument(
        "--with-messages", action="store_true",
        help="carry message history too, as history: it is never delivered again",
    )
    exp.set_defaults(func=cmd_export)

    imp = sub.add_parser("import", help="take a bundle into this hub")
    imp.add_argument("bundle", help="the file `buzz export` wrote")
    imp.add_argument("--node", required=True, help="the machine those agents run on")
    imp.add_argument("--dry-run", action="store_true", help="report what would happen, write nothing")
    imp.add_argument("--again", action="store_true", help="import a bundle that was imported before")
    imp.add_argument(
        "--merge-teams", action="store_true",
        help="add to a team of the same name here instead of importing it under a new one",
    )
    imp.set_defaults(func=cmd_import)

    args = p.parse_args(argv)
    retry = args.func in (cmd_send, cmd_board_post, cmd_board_reply, cmd_task_create, cmd_task_update, cmd_task_comment)
    token = _reconnect.set(_Reconnect() if retry else None)
    try:
        return args.func(args)
    except AmbiguousSession as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    except HubError as e:
        print(f"buzz: {e}", file=sys.stderr)
        return 1
    finally:
        _reconnect.reset(token)


if __name__ == "__main__":
    raise SystemExit(main())
