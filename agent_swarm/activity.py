"""Agent activity classification for the dashboard monitor.

Pure functions plus one registry-updating step function, so tests never
need the monitor loop or tmux. The server's monitor loop feeds captures
in as Observations and records the returned Notifications.
"""

from __future__ import annotations

import colorsys
import hashlib
import re
from collections.abc import Iterator
from typing import NamedTuple

from . import context_usage


class Observation(NamedTuple):
    user_id: str
    flavor: str | None
    pane_alive: bool
    capture: str | None  # None means the capture failed this tick
    # The same screen with its SGR color codes, when the node sent them.
    # The checks for an error and for a queued message read it; the rest reads `capture`.
    colored: str | None = None
    fallback_context: dict | None = None


class Notification(NamedTuple):
    user_id: str
    detail: str


def snapshot_hash(text: str) -> str:
    """sha1 of a capture with trailing whitespace stripped per line and overall.

    Cursor blinking and trailing spaces should not register as activity.
    """
    normalized = "\n".join(line.rstrip() for line in text.splitlines()).rstrip()
    return hashlib.sha1(normalized.encode("utf-8")).hexdigest()


def _compile(*patterns: str) -> list[re.Pattern]:
    return [re.compile(p) for p in patterns]


# What a live approval prompt looks like, per delivery flavor ("generic" is
# the fallback, also used by hermes and pi).
#
# `markers` decide that an agent is waiting: they are the answer options and
# footers only a live prompt draws, so an agent's own prose ("- Approve #9130.",
# "Do you want to land it?") never trips them. `questions` only choose the line
# shown as the reason, the prompt's question when it is on screen.
#
# Codex strings are from its TUI (checked against 0.169.1).
ATTENTION_PATTERNS: dict[str, dict[str, list[re.Pattern]]] = {
    "claude": {
        "markers": _compile(r"❯ 1\. Yes\b", r"\bEsc to cancel\b"),
        "questions": _compile(r"^\W*Do you want to .+\?\s*$"),
    },
    "codex": {
        "markers": _compile(
            r"^\W*\d\. Yes, proceed\b",
            r"tell Codex what to do differently",
            # Its question form (request_user_input): "Question 1/2 (2
            # unanswered)" over options, footer "tab to add notes | ...".
            r"\btab to add notes\b",
            r"\bto navigate questions\b",
            r"^\W*Question \d+/\d+ \(\d+ unanswered\)",
        ),
        "questions": _compile(
            r"^\W*Would you like to .+\?\s*$",
            r"^\W*Do you want to proceed\?\s*$",
        ),
        # The question itself is the line after this header.
        "question_headers": _compile(r"^\W*Question \d+/\d+\b"),
    },
    # The Antigravity CLI (agy 1.5.11): "Requesting permission for:", the
    # command, "Run this command?", numbered answers, and this footer. The
    # command itself is the useful reason to show.
    "agy": {
        "markers": _compile(r"\btab Amend\b", r"^\W*Requesting permission for:\s*$"),
        "questions": [],
        "question_headers": _compile(r"^\W*Requesting permission for:\s*$"),
    },
    "generic": {
        "markers": _compile(r"\[y/N\]", r"\(y/n\)", r"(?i)\bpassword( for \S+)?:\s*$"),
        "questions": [],
    },
}


# A harness asking whether to trust its working folder, which it does
# before the agent starts. Older Claude releases draw "Accessing workspace:"
# over the folder; Claude Code 2.1.355+ asks "Trust this folder?" in ~, both
# with "No, exit" selected. Codex asks "Trust this folder?"; Antigravity asks
# "Do you trust the contents of this project?". Each title counts
# only with its answer on screen, so an agent quoting the words does not.
TRUST_PROMPTS = [
    # Antigravity draws Claude's "Accessing workspace:" heading too, so its
    # own question has to be checked first. Its answer defaults to "Yes".
    ("Antigravity", re.compile(r"^\W*Do you trust the contents of this project\?"),
     re.compile(r"Yes, I trust this folder")),
    ("Claude", re.compile(r"^\W*Accessing workspace:\s*$"), re.compile(r"Yes, I trust this folder")),
    ("Claude", re.compile(r"^\W*Trust this folder\?\s*$"), re.compile(r"Yes, I trust this folder")),
    ("Codex", re.compile(r"^\W*Trust this folder\?"), re.compile(r"Trust and continue")),
]


def trust_prompt(capture: str) -> str | None:
    """What a workspace trust prompt on screen asks, or None.

    The prompt has to be answered by a person in the pane. A message pasted
    there would answer it: Claude's default is "No, exit", so the Enter that
    submits a message ends the agent.
    """
    lines = capture.splitlines()
    for harness, title, answer in TRUST_PROMPTS:
        at = next((i for i, line in enumerate(lines) if title.search(line)), None)
        if at is None or not any(answer.search(line) for line in lines[at:]):
            continue
        folder = next((line.strip() for line in lines[at + 1:] if line.strip()), "")
        if harness == "Claude" and folder.startswith("/"):
            return f"{harness}'s workspace trust prompt for {folder}"
        return f"{harness}'s workspace trust prompt"
    return None


# Codex low-quota / exhausted-quota modals whose highlighted default option
# switches the session to a lower-tier model (e.g. gpt-6-luna / Luna Reserve).
# Like trust prompts, a message pasted into one (with Enter) would accept it.
DOWNGRADE_PROMPTS = [
    ("Codex's low-quota model switch prompt",
     re.compile(r"^\W*Switch to .+ for lower credit usage\?"),
     re.compile(r"\bKeep current model\b")),
    ("Codex's Luna Reserve recovery prompt",
     re.compile(r"^\W*Your included usage is exhausted\."),
     re.compile(r"\bContinue with Luna Reserve\b")),
]


def downgrade_prompt(capture: str) -> str | None:
    """What a model-downgrade prompt on screen asks, or None."""
    lines = capture.splitlines()
    for label, title, answer in DOWNGRADE_PROMPTS:
        at = next((i for i, line in enumerate(lines) if title.search(line)), None)
        if at is not None and any(answer.search(line) for line in lines[at + 1:]):
            return label
    return None


# Codex's start-up update menu (0.177.4):
#   Update available · 0.177.4 → 0.177.9
#   Release notes: https://github.com/openai/codex/releases/latest
#   › 1. Update now (runs `npm install -g @openai/codex`)
#     2. Skip
#     3. Skip until next version
#   enter continue · esc skip
# "Update now" is selected, so a pasted message's Enter would install a new
# global Codex for every agent on the machine. Older releases title it
# "✨ Update available!". The title counts only with the menu option below it.
UPDATE_TITLE = re.compile(r"^\W*Update available\b")
UPDATE_ANSWER = re.compile(r"^\W*\d\. Update now\b")


def update_prompt(capture: str) -> str | None:
    """What a harness update prompt on screen asks, or None."""
    lines = capture.splitlines()
    at = next((i for i, line in enumerate(lines) if UPDATE_TITLE.search(line)), None)
    if at is not None and any(UPDATE_ANSWER.search(line) for line in lines[at + 1:]):
        return "Codex's update prompt"
    return None


def _attention_detail(flavor: str | None, capture: str) -> str | None:
    """If the screen shows a live prompt awaiting the operator, return the line
    to display (its question when visible, else the first marker line)."""
    if trust := trust_prompt(capture):
        return f"waiting at {trust}: answer it in the pane"
    if downgrade := downgrade_prompt(capture):
        return f"waiting at {downgrade}: answer it in the pane"
    if update := update_prompt(capture):
        return f"waiting at {update}: answer it in the pane (choose Skip)"
    patterns = ATTENTION_PATTERNS.get(
        (flavor or "generic").lower(), ATTENTION_PATTERNS["generic"]
    )
    lines = capture.splitlines()
    marker = next(
        (line for line in lines if any(p.search(line) for p in patterns["markers"])),
        None,
    )
    if marker is None:
        return None
    question = next(
        (line for line in lines if any(p.search(line) for p in patterns["questions"])),
        None,
    )
    if question is None:
        for i, line in enumerate(lines):
            if any(p.search(line) for p in patterns.get("question_headers", [])):
                question = next((l for l in lines[i + 1:] if l.strip()), None)
                break
    return (question or marker).strip()


# An agent stopped by an error: a usage limit, no credits, a failed API
# call, or lost auth. Every harness prints these in red near the bottom of
# the screen, and nothing else counts: red alone is also diffs and failing
# tool output, and the words alone are also prose and pasted messages.
ERROR_WORDS = re.compile(
    r"(?i)usage limit|limit reached|hit your\b.{0,30}\b(limit|budget)|out of (extra )?usage"
    r"|usage credits|credit balance|(no|more|out of|insufficient) credits"
    r"|quota|rate.?limit|too many requests|payment required|billing"
    r"|api error|invalid api key|unauthori[sz]ed|authentication (failed|error)"
    r"|/login\b|not logged in|oauth token|overloaded|connection error"
    r"|\berror\W{1,3}[45]\d\d\b"
)

# How far up from the bottom an error may sit and still be the agent's
# current state: below it there is room only for the harness's input box,
# footer and a queued message or two.
ERROR_WINDOW = 10

# The bullet each harness starts a reply with. One below the error means
# the agent answered after it, so the error is history.
REPLY_BULLETS = {
    "claude": re.compile(r"^\s*[●⏺] "),
    "codex": re.compile(r"^\s*• "),
}

_CSI = re.compile(r"\x1b\[([0-9;:?]*)([A-Za-z])")
_OTHER_ESCAPE = re.compile(r"\x1b(\][^\x07\x1b]*(\x07|\x1b\\)|[()][A-Za-z0-9]|[=>78])")


def strip_colors(text: str) -> str:
    """The screen as plain text: what `tmux capture-pane` gives without -e."""
    return _CSI.sub("", _OTHER_ESCAPE.sub("", text))


def styles(params: str) -> Iterator[tuple[int, ...]]:
    """Each style in the parameters of a color code (ESC [ params m), with the
    values that belong to it: "1;38;5;244" gives (1,) and (38, 5, 244).

    A style written with colons is one group: "4:2" is a double underline, not
    underline and dim. A color is (38, 2, r, g, b) however it is written, also
    with a color-space id ("38:2:0:r:g:b" or "38:2::r:g:b").
    """
    groups = [[int(n) if n.isdigit() else 0 for n in group.split(":")] for group in params.split(";")]
    i = 0
    while i < len(groups):
        code, *values = groups[i]
        i += 1
        if code in (38, 48, 58):
            if values:
                if values[0] == 2 and len(values) >= 5:
                    del values[1]
                values = values[:{5: 2, 2: 4}.get(values[0], 1)]
            elif i < len(groups):
                size = {5: 2, 2: 4}.get(groups[i][0], 0)
                values = [group[0] for group in groups[i:i + size]]
                i += size
        yield code, *values


def _cube(n: int) -> tuple[int, int, int]:
    """RGB of xterm 256-color index n."""
    if n < 16:
        base = [(0, 0, 0), (205, 0, 0), (0, 205, 0), (205, 205, 0), (0, 0, 238), (205, 0, 205),
                (0, 205, 205), (229, 229, 229), (127, 127, 127), (255, 0, 0), (0, 255, 0),
                (255, 255, 0), (92, 92, 255), (255, 0, 255), (0, 255, 255), (255, 255, 255)]
        return base[n]
    if n < 232:
        n -= 16
        steps = [0, 95, 135, 175, 215, 255]
        return steps[n // 36], steps[n // 6 % 6], steps[n % 6]
    v = 8 + (n - 232) * 10
    return v, v, v


def _is_red(rgb: tuple[int, int, int]) -> bool:
    """Red or pink-red, not orange, brown or grey: the error colors of
    Claude (255,107,128 and others), Codex (ANSI red) and Pi (234,127,129)."""
    h, s, v = colorsys.rgb_to_hsv(*(c / 255 for c in rgb))
    return (h >= 340 / 360 or h <= 15 / 360) and s >= 0.35 and v >= 0.4


def _red_lines(colored: str) -> list[tuple[str, str, bool]]:
    """Each line's plain text, its red-colored text, and whether the line is
    mostly red (at least half of its visible characters).

    tmux carries the color over line ends, so the state runs across lines.
    """
    out: list[tuple[str, str, bool]] = []
    red = False
    for line in colored.split("\n"):
        text: list[str] = []
        red_parts: list[str] = []
        visible = red_visible = at = 0

        def add(raw: str) -> None:
            nonlocal visible, red_visible
            chunk = _OTHER_ESCAPE.sub("", raw)
            if not chunk:
                return
            text.append(chunk)
            n = sum(not c.isspace() for c in chunk)
            visible += n
            if red:
                red_parts.append(chunk)
                red_visible += n
            elif n:
                # Separate disjoint red spans so plain text between them
                # cannot bridge a regex match (neither `.` nor `\W{1,3}`).
                red_parts.append("\n_\n")
            else:
                red_parts.append(chunk)

        for m in _CSI.finditer(line):
            add(line[at:m.start()])
            at = m.end()
            if m.group(2) != "m":
                continue
            for code, *values in styles(m.group(1)):
                if code in (0, 39):
                    red = False
                elif 30 <= code <= 37 or 90 <= code <= 97:
                    red = code in (31, 91)
                elif code == 38 and values[:1] == [5] and len(values) == 2:
                    red = _is_red(_cube(values[1] % 256))
                elif code == 38 and values[:1] == [2] and len(values) == 4:
                    red = _is_red(tuple(min(c, 255) for c in values[1:]))
        add(line[at:])
        is_red = bool(red_visible) and red_visible * 2 >= visible
        out.append(("".join(text), "".join(red_parts), is_red))
    return out


def error_detail(flavor: str | None, colored: str) -> str | None:
    """The error the agent stopped on, or None: the last red line near the
    bottom that names an error, with the red lines it wraps across."""
    lines = _red_lines(colored)
    shown = [i for i, (t, _, _) in enumerate(lines) if t.strip()]
    reply = REPLY_BULLETS.get((flavor or "").lower())
    for i in reversed(shown[-ERROR_WINDOW - 1:]):
        text, red_text, is_red = lines[i]
        if not (is_red and ERROR_WORDS.search(red_text)):
            continue
        if reply and (
            (reply.search(text) and not reply.search(red_text))
            or any(reply.search(t) for t, _, _ in lines[i + 1:])
        ):
            return None
        # A long message wraps onto the lines next to it, all red, no gap.
        first = last = i
        while first > 0 and lines[first - 1][2]:
            first -= 1
        while last + 1 < len(lines) and lines[last + 1][2]:
            last += 1
        return " ".join(t.strip() for t, _, _ in lines[first:last + 1])[:300]
    return None


def step(
    registry: dict[str, dict],
    observations: list[Observation],
    now: float,
    interval: float,
    grace: float,
) -> list[Notification]:
    """Advance each agent's status from a fresh round of observations.

    Mutates `registry[user_id]` in place and returns the attention
    notifications that crossed the grace threshold this tick. Registry
    rows for users not present in `observations` are dropped.
    """
    notifications: list[Notification] = []
    seen: set[str] = set()
    from . import input_guard  # it imports this module

    for obs in observations:
        seen.add(obs.user_id)
        prev = registry.get(obs.user_id)
        if prev and prev.get("flavor", obs.flavor) != obs.flavor:
            prev = None
        prev_status = prev["status"] if prev else None
        prev_hash = prev["hash"] if prev else None
        prev_changed_at = prev["changed_at"] if prev else now
        prev_since = prev["since"] if prev else now
        prev_detail = prev["detail"] if prev else None
        prev_notified = prev["notified"] if prev else False

        detail: str | None = None
        error: str | None = None
        snap = prev_hash
        changed_at = prev_changed_at

        if not obs.pane_alive:
            status = "stopped"
        elif obs.capture is None:
            status = "unknown"
        else:
            snap = snapshot_hash(obs.capture)
            if prev_hash is None:
                # The first look, as after a hub restart: nothing to compare it
                # with. A change tells that it works, a still screen that it does not.
                status = "unknown"
                changed_at = now
            elif snap != prev_hash:
                status = "working"
                changed_at = now
            elif now - prev_changed_at < 2 * interval:
                # A pane is not "idle" the instant it stops changing.
                status = prev_status
                detail = prev_detail if status == "needs_attention" else None
            else:
                # What stands above the input box is conversation, which can quote a prompt.
                matched = _attention_detail(obs.flavor, input_guard.below_box(obs.flavor, obs.capture))
                if matched is not None:
                    status = "needs_attention"
                    detail = matched
                else:
                    status = "idle"
            # Only a still screen: a working agent has got past any error.
            if status not in ("working", "unknown") and obs.colored is not None:
                error = error_detail(obs.flavor, obs.colored)

        status_changed = status != prev_status
        since = now if status_changed else prev_since

        if status == "needs_attention":
            notified = False if status_changed else prev_notified
            if not notified and now - since >= grace:
                notifications.append(Notification(obs.user_id, detail or ""))
                notified = True
        else:
            notified = False

        registry[obs.user_id] = {
            "flavor": obs.flavor,
            # What the harness's footer says about its context window; None
            # when the pane is gone or the screen shows no figure.
            "context": (context_usage.parse(obs.flavor, obs.capture) or obs.fallback_context) if obs.pane_alive else None,
            "hash": snap,
            "changed_at": changed_at,
            "status": status,
            "detail": detail,
            "error": error,
            # Whether the screen shows a message the harness has not read yet
            # and has a key to send now.
            "queued": bool(obs.pane_alive and obs.colored and input_guard.queued(obs.flavor, obs.colored)),
            "since": since,
            "notified": notified,
        }

    for user_id in list(registry):
        if user_id not in seen:
            del registry[user_id]

    return notifications
