"""The harnesses Buzz knows, as one table.

HARNESSES has one row per harness: how it is launched and resumed, which
models it offers, how text is submitted to it, where it keeps its data, and
how its process and its session id are recognised. Code that needs to know
something about a harness reads it from the row. What stays elsewhere is
code, not facts: reading each harness's screen (activity, context_usage,
model_switch) and its transcript format (handoff).
"""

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
from dataclasses import dataclass
from typing import Callable

from . import config

DEFAULT_FLAVOR = "generic"


DEFAULT_SUBMIT_KEY = "C-m"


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


CLAUDE_ALIASES = ["opus", "sonnet", "haiku", "fable"]


def claude_models() -> list[str]:
    """Aliases Claude Code maps to its newest model of each family, plus any
    full model ids configured in node.toml ([models] claude = [...]) or
    AGENT_SWARM_CLAUDE_MODELS."""
    out = list(CLAUDE_ALIASES)
    for model in config.extra_models("claude"):
        if model not in out:
            out.append(model)
    return out


def codex_models() -> list[str]:
    """The models Codex's own /model picker lists, in its order.

    Codex refreshes ~/.codex/models_cache.json from its servers, so new
    models show up here without a code change. Empty when Codex has never
    run on this machine; the menu then offers only the default model.
    """
    path = home("codex") / "models_cache.json"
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
    try:
        enabled = json.loads((home("pi") / "settings.json").read_text())["enabledModels"]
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
        if not rows and _agy_models is not None:
            rows = _agy_models[1]  # a failed call does not lose the last list
        _agy_models = (time.monotonic(), rows)
        return rows


def agy_models() -> list[str]:
    """The model ids `agy --model` takes, from agy's own catalog."""
    return [model for model, _ in agy_catalog()] or AGY_FALLBACK_MODELS


def codex_efforts(model: str | None) -> list[str]:
    """The reasoning levels Codex's model cache lists for `model`; empty when
    the model or the cache is not known."""
    try:
        models = json.loads((home("codex") / "models_cache.json").read_text())["models"]
        entry = next(m for m in models if m.get("slug") == model)
        return [lv["effort"] for lv in entry["supported_reasoning_levels"] if isinstance(lv.get("effort"), str)]
    except (OSError, ValueError, KeyError, TypeError, AttributeError, StopIteration):
        return []


def codex_default_model() -> str | None:
    """The model Codex starts when no --model is passed: `model` in its config.toml."""
    import tomllib

    try:
        model = tomllib.loads((home("codex") / "config.toml").read_text()).get("model")
    except (OSError, ValueError):
        return None
    return model if isinstance(model, str) and model else None


def agy_family(model: str) -> tuple[str, str | None]:
    """"gemini-4-carbon-medium" -> ("gemini-4-carbon", "medium"). agy's model
    ids end with their effort; an id with none comes back whole."""
    family, _, last = model.rpartition("-")
    if family and last in HARNESSES["agy"].efforts:
        return family, last
    return model, None


def agy_efforts(model: str | None) -> list[str]:
    """The efforts agy's catalog offers for the family of `model`."""
    if not model:
        return []
    family = agy_family(model)[0]
    found = [agy_family(m) for m in agy_models()]
    return [effort for fam, effort in found if fam == family and effort]


def agy_default_model() -> str | None:
    """The id of the model agy starts when no --model is passed: the one its
    settings.json names by label ("Gemini 4 Neon (Medium)")."""
    try:
        label = json.loads((home("agy") / "settings.json").read_text())["model"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if not isinstance(label, str):
        return None
    return next((m for m, shown in agy_catalog() if label.lower() in (shown.lower(), m)), None)


# One row per harness. Each has a launch binary, the CLI flag that selects a
# model, and the models offered in the UI. A fixed model list goes stale as
# models are released, so each list is either aliases the harness resolves to
# its newest model (claude, pi) or read from the harness's own settings or
# catalog (codex's catalog, pi's shortlist). There is no row for "generic": a
# pane with no known harness takes the defaults, and cannot be spawned,
# because launching a bare shell gives a registered pane with no agent in it.
#
# Default launch per harness, unless overridden in the owner's configuration:
# `binary [model_flag model] launch_args`, and no model flag at all when the
# harness default is wanted. startup_args remove interactive startup blockers
# that would leave a fresh pane stuck before the agent is usable (codex's
# update prompt); an owner override gets them too. Every flag verified
# against the installed harness.
@dataclass(frozen=True)
class ControlKey:
    """A key the agent page's Keys buttons press in the pane, without Enter.

    `key` is a tmux key name; a space separates keys pressed one after the
    other (a chord such as Claude Code's Ctrl+X Ctrl+S). `title` says what
    the key does in that harness.
    """

    key: str
    label: str
    title: str


# Each harness's keys, checked against its own documentation or source
# (2026-12-17). Ctrl+C exits every one of them on a second quick press, so
# the page waits two seconds between Ctrl+C presses.
CLAUDE_KEYS = (
    # code.claude.com/docs/en/interactive-mode, "General controls".
    ControlKey("Escape", "Esc", "Stop the current turn; Claude Code sends any queued messages next"),
    ControlKey("C-c", "Ctrl+C", "Interrupt the running operation (when idle, clears the input; twice exits)"),
    ControlKey("C-b", "Ctrl+B", "Move running Bash commands and subagents to the background"),
    ControlKey("C-x C-s", "Ctrl+X Ctrl+S", "Send queued messages now (Claude Code 2.1.275 or later)"),
)
CODEX_KEYS = (
    # openai/codex codex-rs/tui: bottom_pane/pending_input_preview.rs binds
    # Esc to "interrupt and send immediately"; chatwidget/interaction.rs
    # on_ctrl_c interrupts running work and quits on a second press.
    ControlKey("Escape", "Esc", "Interrupt the turn; Codex sends queued messages right away"),
    ControlKey("C-c", "Ctrl+C", "Interrupt running work (a second quick press quits Codex)"),
)
AGY_KEYS = (
    # The changelog built into agy 1.6.0.
    ControlKey("Escape", "Esc", "Interrupt the running turn"),
    ControlKey("C-c", "Ctrl+C", "Cancel the active operation (a second quick press exits agy)"),
    ControlKey("M-m", "Alt+M", "Send the queued message now instead of after the turn"),
    ControlKey("C-b", "Ctrl+B", "Send a long-running shell command to the background"),
)
PI_KEYS = (
    # pi-coding-agent docs/keybindings.md and docs/usage.md. Pi's Ctrl+C only
    # clears the editor (twice exits) and its Ctrl+B moves the cursor, so
    # neither is offered.
    ControlKey("Escape", "Esc", "Abort the current response; queued messages return to the editor"),
)
HERMES_KEYS = (
    # hermes-agent website/docs/user-guide/cli.md, "Keybindings". Its Ctrl+B
    # starts voice recording, so it is not offered.
    ControlKey("C-c", "Ctrl+C", "Interrupt the agent (a second press within 2s force-exits Hermes)"),
)
# A harness Buzz does not know (registered under another flavor): only
# Ctrl+C, which stops the current work in most terminal programs. Esc is a
# menu key every agent gets.
DEFAULT_KEYS = (
    ControlKey("C-c", "Ctrl+C", "Send Ctrl+C, which stops the current work in most terminal programs"),
)


@dataclass(frozen=True)
class SendNow:
    """How a busy harness is made to take its queued messages at once.

    `key` is pressed only while the screen shows the harness's own `queued`
    row above an empty input box, with only `between` rows from there to the
    box (input_guard, purpose "send_now"): with a draft in the box the key
    sends that too. Each key and row was tried on the version named.

    Codex has none. Its key is Esc, which stops the turn when nothing is
    queued, and an answer can look like its queue row.
    """

    key: str
    queued: re.Pattern[str]
    between: re.Pattern[str] | None = None


# 2.1.358. Under the last queued message; while a tool runs, the progress row
# and what hangs under it (a tip, the task list) come next.
CLAUDE_SEND_NOW = SendNow(
    "C-x C-s",
    re.compile(r"^  ⎿  Queued · ctrl\+x ctrl\+s to send now$"),
    re.compile(r"^(?:[·✢✳✶✻✽∗*] [^…]+…|\s)"),
)
# 1.6.4. The end of the last queued message's row.
AGY_SEND_NOW = SendNow("M-m", re.compile(r"^▸ .*\(alt\+m to send immediately\)$"))


@dataclass(frozen=True)
class Harness:
    binary: str
    model_flag: str
    model_list: list[str] | Callable[[], list[str]]
    startup_args: str = ""
    launch_args: str = ""
    # Flags passed only when the installed harness accepts them, so a flag
    # added in a newer release can't stop an older one from starting.
    if_supported: tuple[str, ...] = ()
    # `binary resume_flag SESSION` resumes a session.
    resume_flag: str = "--resume"
    # False when the session itself records the model and --model must not
    # be passed on resume.
    resume_takes_model: bool = True
    # Used on resume in place of launch_args, when a restored agent must not
    # follow a change to the spawn default.
    resume_args: str | None = None
    # The key that submits pasted text, and how long to wait before it.
    submit_key: str = DEFAULT_SUBMIT_KEY
    submit_delay: float = 0.0
    # The slash command that compacts the context, sent from the dashboard's
    # compact button. Each one checked by pasting it into a live pane.
    compact_command: str | None = "/compact"
    # Environment variables in which the harness tells its commands which
    # session they belong to, and which model it runs.
    session_env: tuple[str, ...] = ()
    model_env: tuple[str, ...] = ()
    # Where the harness keeps its data: this variable, else this folder
    # under the home directory.
    home_env: str | None = None
    home_default: str | None = None
    # What a pane's foreground command is while the harness runs in it:
    # one of these names, or a full match of the pattern. Neither set means
    # any command that is not a shell.
    pane_commands: frozenset[str] = frozenset()
    pane_command_pattern: str | None = None
    # A part of the executable's path that marks the harness, whatever the
    # process is called (a versioned binary), and whether an npm install
    # runs it as `node .../bin/<binary>`.
    executable_hint: str | None = None
    runs_under_node: bool = False
    # Whether `buzz model` can switch its model, and how `buzz switch` moves
    # a conversation into it: "session" writes a session file it resumes,
    # "seed" starts a new session that reads the old conversation.
    switches_model: bool = False
    handoff: str | None = None
    # Reasoning effort. `efforts` is every level the harness knows; one model
    # may offer fewer (see effort_levels). `effort_flag` sets it at launch,
    # with {} for the level; None when the level is part of the model id
    # (agy). `resume_takes_effort`: the session does not keep its level, so a
    # resume must pass the flag again.
    efforts: tuple[str, ...] = ()
    effort_flag: str | None = None
    resume_takes_effort: bool = False
    # The agent page's Keys buttons.
    control_keys: tuple[ControlKey, ...] = DEFAULT_KEYS
    # The "send now" button on the owner's last message. None: no button.
    send_now: SendNow | None = None

    @property
    def models(self) -> list[str]:
        return self.model_list() if callable(self.model_list) else self.model_list


HARNESSES: dict[str, Harness] = {
    "claude": Harness(
        "claude",
        "--model",
        # Aliases plus any full model ids configured for this machine.
        claude_models,
        # Auto mode lets a classifier approve routine commands, so a spawned
        # agent can work without bypassing permission checks entirely.
        launch_args="--permission-mode auto",
        session_env=("CLAUDE_CODE_SESSION_ID",),
        model_env=("CLAUDE_MODEL", "ANTHROPIC_MODEL"),
        home_env="CLAUDE_CONFIG_DIR",
        home_default=".claude",
        # Claude Code's process shows up as its version number, e.g. 2.1.280.
        # Rex names the native binary claude.exe; tmux names it claude.
        pane_commands=frozenset({"claude", "claude.exe", "node"}),
        pane_command_pattern=r"\d+(\.\d+)+",
        executable_hint="/claude/versions/",
        runs_under_node=True,
        switches_model=True,
        handoff="session",
        efforts=("low", "medium", "high", "xhigh", "max"),
        effort_flag="--effort {}",
        # Checked on 2.1.341: a resumed session starts at the default again.
        resume_takes_effort=True,
        control_keys=CLAUDE_KEYS,
        send_now=CLAUDE_SEND_NOW,
    ),
    "codex": Harness(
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
        resume_flag="resume",
        # Restored Codex agents must use --yolo even if dashboard defaults change.
        resume_args="--yolo",
        submit_key="Enter",
        submit_delay=0.2,
        session_env=("CODEX_THREAD_ID", "CODEX_SESSION_ID"),
        model_env=("CODEX_MODEL",),
        home_env="CODEX_HOME",
        home_default=".codex",
        pane_commands=frozenset({"codex", "node"}),
        pane_command_pattern=r"codex.*",
        executable_hint="/codex/",
        runs_under_node=True,
        switches_model=True,
        # A hand-written rollout resumes from Codex 0.177.3 on; below it, see
        # handoff.CODEX_NATIVE_FROM.
        handoff="session",
        # A resumed thread keeps its level.
        efforts=("low", "medium", "high", "xhigh", "max", "ultra", "persistent"),
        effort_flag="-c model_reasoning_effort={}",
        control_keys=CODEX_KEYS,
    ),
    "pi": Harness(
        "pi",
        "--model",
        # The owner's Pi shortlist ("provider/id", which `pi --model` accepts).
        pi_models,
        # pi does not gate commands behind approval prompts: no extra flags.
        resume_flag="--session",
        # A Pi session file records its model, and Pi's registered model can
        # be a local file path that --model does not take.
        resume_takes_model=False,
        submit_key="Enter",
        session_env=("PI_SESSION_ID",),
        model_env=("PI_MODEL",),
        home_env="PI_CODING_AGENT_DIR",
        home_default=".pi/agent",
        pane_commands=frozenset({"pi", "node", "bun"}),
        runs_under_node=True,
        switches_model=True,
        handoff="session",
        # Pi calls it the thinking level; its session file keeps it.
        efforts=("off", "minimal", "low", "medium", "high", "xhigh", "max"),
        effort_flag="--thinking {}",
        control_keys=PI_KEYS,
    ),
    "agy": Harness(
        "agy",
        "--model",
        agy_models,
        # Without it every shell command waits for an approval in the pane
        # (owner's choice, 2026-11-18). A folder agy has not been told to
        # trust still asks once; activity reports that prompt.
        launch_args="--dangerously-skip-permissions",
        # A launch --model is for this session only; agy's /model would save it.
        resume_flag="--conversation",
        submit_key="Enter",
        # The Antigravity CLI. Its ANTIGRAVITY_TRAJECTORY_ID is a different id.
        session_env=("ANTIGRAVITY_CONVERSATION_ID",),
        # It tells its commands the folder as ANTIGRAVITY_APP_DATA_DIR.
        home_env="ANTIGRAVITY_APP_DATA_DIR",
        home_default=".gemini/antigravity-cli",
        pane_commands=frozenset({"agy"}),
        switches_model=True,
        handoff="seed",
        # An agy model id ends with its effort ("gemini-4-carbon-medium"),
        # and `agy --effort` with an id of another effort drops the model.
        # So Buzz changes the id and never passes --effort.
        efforts=("none", "low", "medium", "high", "xhigh", "max"),
        control_keys=AGY_KEYS,
        send_now=AGY_SEND_NOW,
    ),
    "hermes": Harness(
        "hermes",
        "-m",
        [],
        launch_args="--yolo --accept-hooks",
        compact_command="/compress",
        control_keys=HERMES_KEYS,
    ),
}

SPAWNABLE_FLAVORS = tuple(HARNESSES)
MODEL_SWITCHABLE = tuple(name for name, h in HARNESSES.items() if h.switches_model)
HANDOFF_TARGETS = tuple(name for name, h in HARNESSES.items() if h.handoff)


def get(flavor: str | None) -> Harness | None:
    """The row for a flavor, or None for "generic" and anything unknown."""
    return HARNESSES.get((flavor or "").strip().lower())


def submit_key_for_flavor(flavor: str | None) -> str:
    """The key that submits text pasted into this harness."""
    harness = get(flavor)
    return harness.submit_key if harness else DEFAULT_SUBMIT_KEY


def compact_command_for_flavor(flavor: str | None) -> str | None:
    """The slash command that compacts a harness's context, or None."""
    harness = get(flavor)
    return harness.compact_command if harness else None


def control_keys_for_flavor(flavor: str | None) -> tuple[ControlKey, ...]:
    """The keys the agent page offers for this harness."""
    harness = get(flavor)
    return harness.control_keys if harness else DEFAULT_KEYS


def send_now_for_flavor(flavor: str | None) -> SendNow | None:
    """How this harness takes its queued messages at once, or None."""
    harness = get(flavor)
    return harness.send_now if harness else None


def submit_delay_for_flavor(flavor: str | None) -> float:
    """How long to wait after the paste before the submit key."""
    harness = get(flavor)
    return harness.submit_delay if harness else 0.0


def home(flavor: str) -> Path:
    """The folder a harness keeps its data in."""
    harness = HARNESSES[flavor]
    return Path(os.environ.get(harness.home_env) or Path.home() / harness.home_default)


def runs_in_pane(flavor: str | None, command: str) -> bool:
    """Does a pane's foreground command (not a shell) look like this harness?"""
    harness = get(flavor)
    if harness is None or not (harness.pane_commands or harness.pane_command_pattern):
        return True
    return command in harness.pane_commands or bool(
        harness.pane_command_pattern and re.fullmatch(harness.pane_command_pattern, command)
    )


def of_command(command: str) -> str | None:
    """The harness a process command line belongs to, or None.

    Codex runs as its native binary under .../codex/..., Claude Code as
    `claude` or a versioned binary, Pi renames its process to `pi`, and the
    Antigravity CLI is a native `agy` binary.
    """
    executable, _, rest = command.partition(" ")
    program = executable.rsplit("/", 1)[-1]
    if program == "node":
        # npm installs launch the harness as `node .../bin/codex`.
        script = rest.split(" ", 1)[0].rsplit("/", 1)[-1]
        if (found := HARNESSES.get(script)) and found.runs_under_node:
            return script
    for name, harness in HARNESSES.items():
        if harness.session_env and (
            program == harness.binary or (harness.executable_hint and harness.executable_hint in executable)
        ):
            return name
    return None


SESSION_ENV = tuple((name, var) for name, h in HARNESSES.items() for var in h.session_env)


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
    """The harness, model and effort menus the dashboard offers, as plain data.

    `efforts` is what a spawn with no model named accepts. `model_efforts`
    lists each model that accepts something else.
    """
    options = []
    for flavor, spec in HARNESSES.items():
        models = spec.models
        # agy's level is part of a model id, so a spawn with no model needs
        # agy's default model to be readable (see agy_with_effort).
        base = agy_default_model() if flavor == "agy" else None
        efforts = [] if flavor == "agy" and base is None else effort_levels(flavor, base)
        by_model = {m: levels for m in models if (levels := effort_levels(flavor, m)) != efforts}
        options.append({"flavor": flavor, "models": models, "efforts": efforts, "model_efforts": by_model})
    return options


class EffortRefused(ValueError):
    """The harness or the model does not offer this level. `levels` is what it does offer."""

    def __init__(self, message: str, levels: list[str]):
        super().__init__(message)
        self.levels = levels


def effort_levels(flavor: str | None, model: str | None = None) -> list[str]:
    """The reasoning levels `model` offers on this harness, else every level
    the harness knows. Empty for a harness with no levels.

    Codex and agy list levels per model. Pi does too, but only inside a
    running session, so Pi's list here is every level it knows.
    """
    spec = get(flavor)
    if spec is None:
        return []
    if flavor == "codex":
        return codex_efforts(model or codex_default_model()) or list(spec.efforts)
    if flavor == "agy":
        return agy_efforts(model) or list(spec.efforts)
    return list(spec.efforts)


def check_effort(flavor: str | None, effort: str, model: str | None = None) -> None:
    """Raise EffortRefused unless `effort` is a level `model` offers on this harness."""
    levels = effort_levels(flavor, model)
    if effort in levels:
        return
    if not levels:
        raise EffortRefused(f"{flavor} has no reasoning levels that Buzz can set", levels)
    if flavor == "codex":
        model = model or codex_default_model()
    what = f"{model} on {flavor}" if model and flavor in ("codex", "agy") else flavor
    raise EffortRefused(f"{what} has no effort {effort!r} (it offers: {', '.join(levels)})", levels)


def agy_with_effort(model: str | None, effort: str) -> str:
    """The agy model id of `model`'s family at `effort`. `model` None means
    the model agy starts by default. Raises EffortRefused if agy lists none."""
    base = model or agy_default_model()
    if base is None:
        raise EffortRefused(
            "Buzz could not read agy's default model, so it cannot pick its id for this effort; "
            "pass --model too", [])
    check_effort("agy", effort, base)
    return f"{agy_family(base)[0]}-{effort}"


def effort_args(flavor: str, effort: str | None) -> str | None:
    """The launch flag that sets `effort`, or None when the harness takes none."""
    spec = get(flavor)
    if spec is None or not effort or spec.effort_flag is None:
        return None
    return spec.effort_flag.format(shlex.quote(effort))


def spawn_launch_command(flavor: str, model: str | None = None, *, allow_unlisted: bool = False,
                         effort: str | None = None) -> str | None:
    """The command of spawn_launch. It can hold the owner's keys: never show it."""
    launch = spawn_launch(flavor, model, allow_unlisted=allow_unlisted, effort=effort)
    return launch and launch.command


def spawn_launch(flavor: str, model: str | None = None, *, allow_unlisted: bool = False,
                 effort: str | None = None) -> config.Launch | None:
    """Build the shell command that launches a harness in a fresh pane.

    Returns None for an unspawnable flavor. Dashboard spawns use only catalog
    models. A harness switch can explicitly request an unlisted model. It is shell-quoted so patterns like
    `~anthropic/claude-opus-latest` are passed literally (no tilde expansion).
    `effort` must have passed check_effort; for agy it is already in `model`.
    """
    spec = HARNESSES.get(flavor)
    if spec is None:
        return None
    configured = config.harness_command(flavor)
    # An override still gets the startup args: it already has to pass the
    # model and effort flags on, and without them Codex opens its update
    # menu, where a delivered message's Enter picks "Update now".
    parts = [spec.startup_args] if spec.startup_args else []
    if model and (allow_unlisted or model in spec.models):
        parts.append(f"{spec.model_flag} {shlex.quote(model)}")
    if effort_flag := effort_args(flavor, effort):
        parts.append(effort_flag)
    if configured is None:
        if spec.launch_args:
            parts.append(spec.launch_args)
        parts.extend(f for f in spec.if_supported if harness_accepts(spec.binary, f))
    return config.Launch.of(configured, spec.binary, parts)
