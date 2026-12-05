"""The harnesses Buzz knows: how each is launched, which models it offers, and how text is submitted to it."""

from __future__ import annotations

import functools
import json
import os
import re
import shlex
import subprocess
import threading
import time
from pathlib import Path
from typing import Callable

from . import config

DEFAULT_FLAVOR = "generic"


DEFAULT_SUBMIT_KEY = "C-m"


FLAVOR_SUBMIT_KEYS = {
    "generic": DEFAULT_SUBMIT_KEY,
    "claude": DEFAULT_SUBMIT_KEY,
    "codex": "Enter",
    "hermes": DEFAULT_SUBMIT_KEY,
    "pi": "Enter",
    "agy": "Enter",
}


# The slash command that compacts each harness's context, sent from the
# dashboard's compact button. Each one checked by pasting it into a live pane
# of the installed harness. "generic" has none: there is no known harness.
FLAVOR_COMPACT_COMMANDS = {
    "claude": "/compact",
    "codex": "/compact",
    "pi": "/compact",
    "agy": "/compact",
    "hermes": "/compress",
}


FLAVOR_SUBMIT_DELAYS = {
    "codex": 0.2,
}


def _has_label_token(label: str, token: str) -> bool:
    return (
        re.search(rf"(^|[^a-z0-9]){re.escape(token)}([^a-z0-9]|$)", label)
        is not None
    )


def infer_flavor(model: str | None) -> str:
    """Best-effort default delivery flavor from a telemetry model label."""
    if not model:
        return DEFAULT_FLAVOR
    label = model.lower()
    if "codex" in label:
        return "codex"
    if "claude" in label:
        return "claude"
    if "hermes" in label:
        return "hermes"
    if _has_label_token(label, "pi"):
        return "pi"
    if label.startswith("gemini") or "antigravity" in label:
        return "agy"
    return DEFAULT_FLAVOR


def submit_key_for_flavor(flavor: str | None) -> str:
    """Return the default submit key for a delivery flavor."""
    if not flavor:
        return DEFAULT_SUBMIT_KEY
    return FLAVOR_SUBMIT_KEYS.get(flavor.lower(), DEFAULT_SUBMIT_KEY)


def compact_command_for_flavor(flavor: str | None) -> str | None:
    """The slash command that compacts a harness's context, or None."""
    return FLAVOR_COMPACT_COMMANDS.get((flavor or DEFAULT_FLAVOR).lower())


def submit_delay_for_flavor(flavor: str | None) -> float:
    """Return the delay to wait after text injection before submit."""
    if not flavor:
        return 0.0
    return FLAVOR_SUBMIT_DELAYS.get(flavor.lower(), 0.0)


# Harnesses the dashboard can spawn. Each has a launch binary, the CLI flag
# that selects a model, and the models offered in the UI. A fixed model list
# goes stale as models are released, so each list is either aliases the
# harness resolves to its newest model (claude, pi) or read from the
# harness's own settings or catalog (codex's catalog, pi's shortlist).
# "generic" is intentionally not spawnable: launching a bare shell produces a
# registered pane with no agent in it, which is not a working target.
#
# Default launch per harness, unless overridden in the owner's configuration:
# `binary [model_flag model] launch_args`, and no model flag at all when the
# harness default is wanted. startup_args remove interactive startup blockers
# that would leave a fresh pane stuck before the agent is usable (codex's
# update prompt). Every flag verified against the installed harness.
class HarnessSpec:
    def __init__(
        self,
        binary: str,
        model_flag: str,
        models: list[str] | Callable[[], list[str]],
        startup_args: str = "",
        launch_args: str = "",
        if_supported: tuple[str, ...] = (),
    ):
        self.binary = binary
        self.model_flag = model_flag
        self._models = models
        self.startup_args = startup_args
        self.launch_args = launch_args
        # Flags passed only when the installed harness accepts them, so a
        # flag added in a newer release can't stop an older one from starting.
        self.if_supported = if_supported

    @property
    def models(self) -> list[str]:
        return self._models() if callable(self._models) else self._models


def codex_models() -> list[str]:
    """The models Codex's own /model picker lists, in its order.

    Codex refreshes ~/.codex/models_cache.json from its servers, so new
    models show up here without a code change. Empty when Codex has never
    run on this machine; the menu then offers only the default model.
    """
    path = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "models_cache.json"
    try:
        models = json.loads(path.read_text())["models"]
        listed = [m for m in models if m.get("visibility") == "list" and m.get("slug")]
        return [m["slug"] for m in sorted(listed, key=lambda m: m.get("priority", 0))]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []


PI_ALIASES = [
    "~anthropic/claude-opus-latest",
    "~anthropic/claude-sonnet-latest",
    "~openai/gpt-latest",
]


def pi_models() -> list[str]:
    """The models the owner shortlisted in Pi (`enabledModels`), in Pi's order.

    Read from Pi's settings.json on every call, so a model added or removed
    there shows up in the menu without a code change. Without a shortlist,
    the aliases Pi resolves to the newest models.
    """
    home = os.environ.get("PI_CODING_AGENT_DIR") or Path.home() / ".pi" / "agent"
    try:
        enabled = json.loads((Path(home) / "settings.json").read_text())["enabledModels"]
        shortlist = [m for m in enabled if isinstance(m, str) and m]
    except (OSError, ValueError, KeyError, TypeError):
        shortlist = []
    return shortlist or PI_ALIASES


# The Antigravity CLI's own model ids ("gemini-4-carbon-medium": model and
# effort in one), for when `agy models` cannot answer (offline, signed out).
AGY_FALLBACK_MODELS = [
    "gemini-4-neon-high",
    "gemini-4-carbon-medium",
    "gemini-4-argon-medium",
    "gemini-4-hydrogen-high",
    "gemini-3.8-flash-medium",
]


AGY_MODELS_TTL = 600.0


AGY_MODELS_RETRY = 60.0


# The monitor reads every agy pane at once; only one of them asks agy.
_agy_models_lock = threading.Lock()


_agy_models: tuple[float, list[tuple[str, str]]] | None = None


def _agy_models_output() -> str:
    """What `agy models` prints: "id<TAB>label" lines, or "" when it can't answer."""
    try:
        return subprocess.run(["agy", "models"], capture_output=True, text=True, timeout=10, check=False).stdout
    except (subprocess.SubprocessError, OSError):
        return ""


def agy_catalog() -> list[tuple[str, str]]:
    """(id, label) for each model `agy models` lists, in its order.

    The list depends on the signed-in plan, so it comes from agy itself
    (about a second) and is kept for AGY_MODELS_TTL. Labels look like
    "Gemini 4 Carbon (Medium)".
    """
    global _agy_models
    with _agy_models_lock:
        now = time.monotonic()
        if _agy_models is not None:
            # An empty list is a failed call (agy missing, signed out, or timed
            # out after 10 s). It is kept for a shorter time, then tried again.
            age, rows = now - _agy_models[0], _agy_models[1]
            if age < (AGY_MODELS_TTL if rows else AGY_MODELS_RETRY):
                return rows
        rows = []
        for line in _agy_models_output().splitlines():
            model, sep, label = line.partition("\t")
            if sep and re.fullmatch(r"[a-z0-9][a-z0-9.-]*", model.strip()):
                rows.append((model.strip(), label.strip()))
        _agy_models = (time.monotonic(), rows)
        return rows


def agy_models() -> list[str]:
    """The model ids `agy --model` takes, from agy's own catalog."""
    return [model for model, _ in agy_catalog()] or AGY_FALLBACK_MODELS


HARNESS_SPAWN: dict[str, HarnessSpec] = {
    "claude": HarnessSpec(
        "claude",
        "--model",
        # Aliases: Claude Code maps each to the newest model of that family.
        ["opus", "sonnet", "haiku", "fable"],
        # Auto mode lets a classifier approve routine commands, so a spawned
        # agent can work without bypassing permission checks entirely.
        launch_args="--permission-mode auto",
    ),
    "codex": HarnessSpec(
        "codex",
        "--model",
        codex_models,
        startup_args="-c check_for_update_on_startup=false -c notice.hide_rate_limit_model_nudge=true",
        # Codex's workspace-write sandbox blocks the tmux socket, the local
        # agent-swarm API and DNS, so an agent spawned inside it could not
        # register, send, or reach anything. --yolo is codex's short alias
        # for --dangerously-bypass-approvals-and-sandbox (accepted by 0.159).
        launch_args="--yolo",
        # Codex 0.156+ otherwise runs the session's commands in one shared
        # app-server daemon, whose TMUX_PANE is whichever pane started it, so
        # the agent's agent-swarm commands would claim that pane. Older
        # releases reject the flag.
        if_supported=("--no-daemon",),
    ),
    "pi": HarnessSpec(
        "pi",
        "--model",
        # The owner's Pi shortlist ("provider/id", which `pi --model` accepts).
        pi_models,
        # pi does not gate commands behind approval prompts: no extra flags.
    ),
    "agy": HarnessSpec(
        "agy",
        "--model",
        agy_models,
        # Without it every shell command waits for an approval in the pane
        # (owner's choice, 2026-11-18). A folder agy has not been told to
        # trust still asks once; activity reports that prompt.
        launch_args="--dangerously-skip-permissions",
    ),
    "hermes": HarnessSpec(
        "hermes",
        "-m",
        [],
        launch_args="--yolo --accept-hooks",
    ),
}


SPAWNABLE_FLAVORS = tuple(HARNESS_SPAWN)


def login_shell() -> str:
    """The user's login shell, the one a spawned tmux window starts."""
    shell = os.environ.get("SHELL")
    if shell:
        return shell
    try:
        import pwd

        return pwd.getpwuid(os.getuid()).pw_shell or "/bin/sh"
    except (ImportError, KeyError):
        return "/bin/sh"


@functools.lru_cache(maxsize=None)
def harness_accepts(binary: str, flag: str) -> bool:
    """Whether the installed harness parses `flag` (`binary flag --help` exits 0).

    Run through the user's login shell, so the binary is found the way the
    spawned pane will find it: a server started by launchd or systemd has a
    bare PATH without ~/.local/bin, where harnesses usually live. Cached for
    the server's lifetime; restart it after upgrading a harness.
    """
    try:
        out = subprocess.run(
            [login_shell(), "-lc", f"{shlex.quote(binary)} {shlex.quote(flag)} --help"],
            capture_output=True, text=True, timeout=20,
        )
    except (subprocess.SubprocessError, FileNotFoundError, OSError):
        return False
    return out.returncode == 0


def spawn_options() -> list[dict]:
    """The harness/model menu the dashboard offers, as plain data."""
    return [
        {"flavor": flavor, "models": spec.models}
        for flavor, spec in HARNESS_SPAWN.items()
    ]


def spawn_launch_command(flavor: str, model: str | None = None, *, allow_unlisted: bool = False) -> str | None:
    """Build the shell command that launches a harness in a fresh pane.

    Returns None for an unspawnable flavor. Dashboard spawns use only catalog
    models. A harness switch can explicitly request an unlisted model. It is shell-quoted so patterns like
    `~anthropic/claude-opus-latest` are passed literally (no tilde expansion).
    """
    spec = HARNESS_SPAWN.get(flavor)
    if spec is None:
        return None
    use_model = model and (allow_unlisted or model in spec.models)
    command = config.harness_command(flavor)
    if command is not None:
        if use_model:
            command += f" {spec.model_flag} {shlex.quote(model)}"
        return command
    parts = [spec.binary]
    if spec.startup_args:
        parts.append(spec.startup_args)
    if use_model:
        parts.append(f"{spec.model_flag} {shlex.quote(model)}")
    if spec.launch_args:
        parts.append(spec.launch_args)
    parts.extend(f for f in spec.if_supported if harness_accepts(spec.binary, f))
    return " ".join(parts)
