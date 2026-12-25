"""Read an agent's current model off its screen, and switch it.

Each harness shows its model in its own way, and changes it in its own way:

- Claude Code: `/model` opens a numbered picker ("Select model"). Up/Down
  move the cursor and `s` applies the pick for this session only (Enter would
  also save it as the default for every new session, and so would typing
  `/model <id>`, so the switch never does either). In a short pane the list
  scrolls: it shows a few rows around the cursor and says how many are
  hidden ("↑ 1 more", "↓ 4 more"; older versions mark a row "↑ 3." and fold
  the rest into "… +4 models"). In a pane under about 9 rows no row fits at
  all, so the switch first makes a short pane taller inside its window, and
  puts the window's layout back when it is done.
  A long label can wrap onto a second line. The last row, "▸ More models",
  has no number and opens a submenu; the switch never picks it. Once the
  conversation holds tokens, applying a pick asks for confirmation first
  ("Switch model? ... the full history gets re-read"), because the new model
  re-reads everything and the prompt cache is lost; `s` there opens that
  dialog rather than switching. Installing the PreModelSwitch hook that
  hooks/install writes stops it ever appearing; when it does appear anyway
  (another machine's Claude Code), the switch accepts it, but only when the
  dialog names the model that was asked for. Escape in that dialog goes
  back to the picker, and Escape there closes it.
- Codex: `/model` opens a numbered picker ("Select Model and Effort"). Enter
  picks the model, then a reasoning-level screen opens, where `s` applies it
  for this session only (Enter would save it to config.toml).
- Pi: `/model` opens a filtered picker. It first lists only the owner's
  saved models ("scoped"); Tab shows Pi's whole catalog ("all"). Typing the
  full "provider/id" narrows the list, Enter picks the row under the cursor
  for this session only (Ctrl+S would save it as the default). `/model
  provider/id` is not used: Pi's autocomplete can swap a near match from the
  saved list in for the typed id.

- Antigravity (agy): its /model picker saves the pick as the default for
  every new agy session, and nothing applies it to one session only. So a
  switch restarts the agent instead, only while the screen shows it idle:
  `/quit`, then `agy --conversation ID --model M` in the same pane. That
  resumes the same conversation; a launch --model is not saved. The footer
  shows the model ("Gemini 4 Argon · medium"), the id is agy's own
  ("gemini-4-argon-medium"). An agent in a Rex block is refused before
  anything is typed: Buzz cannot start it again there.

Reasoning effort is changed the same way, for the session only:

- Claude Code: `/effort` opens a slider ("Effort"). Left/Right move it, `s`
  applies it for this session only (Enter would save it as the default, and
  so would typing `/effort <level>`, so neither is ever used). A resumed
  session starts at the default again, so Buzz passes --effort on resume.
- Codex: the level screen that follows the model in `/model`. Max and Ultra
  sit behind its row "More reasoning…", on a third screen ("Advanced
  Reasoning"); `s` applies there too.
- Pi: typing `/thinking <level>` sets it for this session only, and Pi
  refuses a level the model lacks. Pi's autocomplete takes the first Enter,
  so a second one is pressed only while the input still holds the command.
- agy: the effort is the end of the model id, so a change is the same
  restart as a model change, with the id of the same family.

A switch drives that UI through the node (paste, keys, screen captures), so it
works for agents on any machine, and checks every step on the screen before
the next key: it never presses a confirm key unless the cursor is on the
requested model. It ends by reading the model back off the screen. When a
step fails, it closes the picker or dialog it left open and checks on the
screen that it is closed; it starts by closing one left open earlier.
"""
from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Callable

from . import harnesses, nodes, restore, rex


# How long to wait for each screen change, and how often to look.
STEP_TIMEOUT = 8.0
POLL = 0.25
# How long a message waits for a switch in the same pane to finish (and a
# switch for a delivery) before it gives up.
PANE_HOLD_SECONDS = 30.0
# Status lines and pickers live at the bottom of the screen.
FOOTER_LINES = 6
# Most cursor moves a scrolled picker gets to bring a hidden row into view.
MAX_SCROLL = 30
# Claude Code's picker needs room: the height a short pane is grown to for a
# switch, and the least that shows the cursor row with both "more" lines.
PICKER_ROWS = 24
PICKER_MIN_ROWS = 12

# --- reading the model off the screen -------------------------------------

_CLAUDE_FAMILIES = "Opus|Sonnet|Haiku|Fable"
# The banner ("Opus 5.5 · Claude Ultra") and a status line that shows the
# model in brackets ("[Opus 5.5 | wk:95%]").
_CLAUDE_BANNER = re.compile(rf"\b({_CLAUDE_FAMILIES}) (\d+(?:\.\d+)*) · Claude\b")
_CLAUDE_STATUS = re.compile(rf"\[({_CLAUDE_FAMILIES}) (\d+(?:\.\d+)*)\b")
_CODEX_EFFORTS = "minimal|low|medium|high|xhigh|extra high|max|ultra|persistent"
# Codex's status line starts with the model and its reasoning level:
# "GPT-6-Astra medium · ~/agent-swarm · Context 0% used ...".
_CODEX_STATUS = re.compile(rf"^\s*(\S.*?)\s+({_CODEX_EFFORTS})\s+·")
# Pi's footer: context use ("7.1%/131k"), "(auto)" compaction, then
# "(provider) id" and, for reasoning models, "• level". A narrow pane drops
# the provider and cuts the end of a long id.
# agy's footer: its key hint, then the model and effort on the right:
# "? for shortcuts        Gemini 4 Neon · high" (busy: "esc to cancel").
_AGY_FOOTER = re.compile(r"^\s*(\? for shortcuts|esc to cancel)\s{2,}(\S.*?) · (\w+)\s*$")
AGY_IDLE = "? for shortcuts"
_PI_FOOTER = re.compile(
    r"\d+(?:\.\d+)?%/\S+(?:\s+\(auto\))?\s+(?:\(([\w.-]+)\)\s+)?(\S+)(?:\s+•\s+(\S+))?\s*$"
)


def _claude_id(family: str, version: str) -> str:
    """"Opus", "5.5" -> "claude-opus-5-5", the API id `claude --model` takes."""
    return f"claude-{family.lower()}-{version.replace('.', '-')}"


_codex_names: tuple[tuple[str, float], dict[str, str]] | None = None


def _codex_display_names() -> dict[str, str]:
    """Codex picker label (lowercased) -> model slug, from Codex's model cache.

    The monitor reads every Codex screen each tick, so the parsed file is
    kept until it changes.
    """
    global _codex_names
    path = harnesses.home("codex") / "models_cache.json"
    try:
        key = (str(path), path.stat().st_mtime)
        if _codex_names is not None and _codex_names[0] == key:
            return _codex_names[1]
        models = json.loads(path.read_text())["models"]
        names = {
            m["display_name"].lower(): m["slug"]
            for m in models
            if isinstance(m.get("display_name"), str) and isinstance(m.get("slug"), str)
        }
    except (OSError, ValueError, KeyError, TypeError):
        return {}
    _codex_names = (key, names)
    return names


def _codex_slug(label: str) -> str:
    known = _codex_display_names()
    return known.get(label.lower()) or re.sub(r"\s+", "-", label.strip().lower())


def _agy_id(name: str, effort: str) -> str | None:
    """"Gemini 4 Argon", "medium" -> "gemini-4-argon-medium", agy's model id.

    agy's catalog maps its labels ("Gemini 4 Argon (Medium)") to ids; without
    it, the label is turned into an id the same way agy names most models.
    None when that is no id Buzz knows: agy starts with another model, and
    says nothing, when --model names none of its own.
    """
    label = f"{name} ({effort})".lower()
    for model, shown in harnesses.agy_catalog():
        if shown.lower() == label:
            return model
    made = re.sub(r"\s+", "-", f"{name} {effort}".strip().lower())
    return made if made in harnesses.agy_models() else None


def agy_footer(screen: str) -> tuple[bool, str | None, str] | None:
    """(idle, model id, effort) from agy's footer, or None if it is not on
    screen. The id is None when Buzz cannot tell it for sure."""
    lines = [ln for ln in screen.splitlines() if ln.strip()]
    for line in reversed(lines[-FOOTER_LINES:]):
        if m := _AGY_FOOTER.match(line):
            return m.group(1) == AGY_IDLE, _agy_id(m.group(2), m.group(3)), m.group(3)
    return None


def agy_running(screen: str) -> str | None:
    """A task or subagent that agy lists under its input box, or None. In a
    pane under about 60 columns its footer leaves out their count."""
    lines = [ln for ln in screen.splitlines() if ln.strip()]
    rules = [i for i, ln in enumerate(lines) if re.match(r"^─{8,}\s*$", ln)]
    items = lines[rules[-2] + 1:rules[-1]] if len(rules) > 1 else []
    return next((ln.strip() for ln in items if re.match(r"^\s+● ", ln)), None)


def _claude_footer(lines: list[str]) -> list[str]:
    """The lines under Claude Code's input box: its status line, and under
    that any list of background tasks, which can be long."""
    for i in range(len(lines) - 1, -1, -1):
        bare = lines[i].replace("↯", "").replace(" ", "")
        if len(bare) >= 10 and set(bare) == {"─"}:
            return lines[i + 1:]
    return lines[-FOOTER_LINES:]


def screen_model(flavor: str | None, screen: str | None, banner: bool = True) -> str | None:
    """The model the harness on this screen says it runs, or None if it doesn't say.

    Claude Code's banner names the model the session started with, which a
    later /model leaves on screen; `banner=False` reads only the status line.

    Ids come back in the form each harness's --model takes: Claude's API id
    ("claude-sonnet-5-5"), Codex's slug ("gpt-6-astra"), Pi's "provider/id".
    Only the harness's own banner and status lines count, never conversation
    text, so an agent talking about models does not relabel itself.
    """
    if not screen:
        return None
    lines = [ln for ln in screen.splitlines() if ln.strip()]
    footer = lines[-FOOTER_LINES:]
    if flavor == "claude":
        for line in _claude_footer(lines):
            if m := _CLAUDE_STATUS.search(line):
                return _claude_id(*m.groups())
        for line in reversed(lines) if banner else ():
            if m := _CLAUDE_BANNER.search(line):
                return _claude_id(*m.groups())
        return None
    if flavor == "codex":
        for line in reversed(footer):
            if m := _CODEX_STATUS.match(line):
                slug = _codex_slug(m.group(1))
                if slug.startswith("gpt") or slug in _codex_display_names().values():
                    return slug
        return None
    if flavor == "pi":
        for line in reversed(footer):
            if m := _PI_FOOTER.search(line):
                provider, model, _level = m.groups()
                return f"{provider}/{model}" if provider else _pi_full_id(model)
        return None
    if flavor == "agy":
        found = agy_footer(screen)
        return found[1] if found else None
    return None


# Claude Code's banner ("Opus 5.5 with high effort · Claude Ultra") and what
# /effort prints ("Set effort level to high (this session only): ...").
_CLAUDE_BANNER_EFFORT = re.compile(rf"\b(?:{_CLAUDE_FAMILIES}) \d+(?:\.\d+)* with (\w+) effort\b")
_CLAUDE_EFFORT_SET = re.compile(r"Set effort level to (\w+) \((this session only|saved)")
# On screen a narrow pane wraps that line after the level.
_CLAUDE_EFFORT_SHOWN = re.compile(r"Set effort level to (\w+)\b")


def confirmed_effort(screen: str) -> str | None:
    """The level named by Claude Code's last "Set effort level to ..." line on screen."""
    found = None
    for line in screen.splitlines():
        if m := _CLAUDE_EFFORT_SHOWN.search(line):
            found = m.group(1)
    return found


def screen_effort(flavor: str | None, screen: str | None) -> str | None:
    """The reasoning effort the harness on this screen shows, or None.

    Codex, Pi and agy show it next to the model. Claude Code shows it only
    in the line /effort printed and in its banner, which a long conversation
    scrolls away; its session log is the better source (claude_session_effort).
    """
    if not screen:
        return None
    lines = [ln for ln in screen.splitlines() if ln.strip()]
    footer = lines[-FOOTER_LINES:]
    if flavor == "claude":
        if (level := confirmed_effort(screen)) is not None:
            return level
        for line in reversed(lines):
            if m := _CLAUDE_BANNER_EFFORT.search(line):
                return m.group(1)
        return None
    if flavor == "codex":
        return codex_effort(screen)
    if flavor == "pi":
        for line in reversed(footer):
            if (m := _PI_FOOTER.search(line)) and m.group(3) in harnesses.HARNESSES["pi"].efforts:
                return m.group(3)
        return None
    if flavor == "agy":
        found = agy_footer(screen)
        return found[2] if found and found[2] in harnesses.HARNESSES["agy"].efforts else None
    return None


def _pi_full_id(shown: str) -> str | None:
    """The shortlisted "provider/id" for an id Pi showed without its provider.

    A cut-off id matches by prefix. None unless exactly one entry fits.
    """
    entries = [m for m in harnesses.pi_models() if "/" in m]
    for fits in (lambda id_: id_ == shown, lambda id_: id_.startswith(shown)):
        found = [m for m in entries if fits(m.split("/", 1)[1])]
        if len(found) == 1:
            return found[0]
        if found:
            return None
    return None


# Claude Code's session log: each reply names its model, and /model records
# its outcome ("Set model to `Opus 5.5` for this session only", "Kept model
# as `Opus 5.5`").
_CLAUDE_LOG_COMMAND = re.compile(
    rf"<local-command-stdout>(?:Set model to|Kept model as) `?({_CLAUDE_FAMILIES}) (\d+(?:\.\d+)*)")
_CLAUDE_LOG_TAIL = 1024 * 1024


def _claude_log(session: str | None) -> tuple[str | None, str | None, bool | None]:
    if not session or not re.fullmatch(r"[\w-]+", session):
        return None, None, None
    try:
        path = _claude_session_path(harnesses.home("claude"), session)
        stat = path.stat()
        return _claude_log_state(path, stat.st_mtime_ns, stat.st_size)
    except LookupError:
        return None, None, None
    except OSError:
        _claude_session_path.cache_clear()
        return None, None, None


def claude_session_model(session: str | None) -> str | None:
    """The model a local Claude Code session last used or was switched to,
    from its session log. For a pane too small to show a status line."""
    return _claude_log(session)[0]


def claude_session_effort(session: str | None) -> tuple[str | None, bool | None]:
    """(level, pinned) for a local Claude Code session, from its session log.

    The level is the one its last reply ran at, or the one /effort last set.
    `pinned` says how /effort last set it: True for "this session only",
    False for "saved as your default", None when the log shows no /effort.
    """
    return _claude_log(session)[1:]


@lru_cache(maxsize=256)
def _claude_session_path(home: Path, session: str) -> Path:
    found = next(iter((home / "projects").glob(f"*/{session}.jsonl")), None)
    if found is None:
        # Not cached: the log appears with the session's first message.
        raise LookupError(session)
    return found


@lru_cache(maxsize=256)
def _claude_log_state(path: Path, mtime_ns: int, size: int) -> tuple[str | None, str | None, bool | None]:
    """(model, effort, pinned) from the end of a session log, newest first."""
    # Keyed by modification time and size, so an idle session costs one stat.
    with path.open("rb") as stream:
        offset = max(0, size - _CLAUDE_LOG_TAIL)
        stream.seek(offset)
        lines = stream.read(size - offset).splitlines()
    model = effort = pinned = None
    for line in reversed(lines[1:] if offset else lines):
        if model is not None and effort is not None and pinned is not None:
            break
        command = b"local-command-stdout" in line
        if model is not None and effort is not None and not (command and b"Set effort level" in line):
            # Only an /effort line can still say how the level was set.
            continue
        if not command and b'"model"' not in line:
            continue
        try:
            entry = json.loads(line)
        except (ValueError, UnicodeDecodeError):
            continue
        if not isinstance(entry, dict) or entry.get("isSidechain") or entry.get("type") not in (
                "assistant", "user", "system"):
            continue
        message = entry.get("message")
        if entry["type"] == "assistant":
            said = message.get("model") if isinstance(message, dict) else None
            if model is None and isinstance(said, str) and said.startswith("claude-"):
                model = said
            if effort is None and isinstance(entry.get("effort"), str):
                effort = entry["effort"]
            continue
        content = message.get("content") if isinstance(message, dict) else entry.get("content")
        if not isinstance(content, str):
            continue
        if model is None and (m := _CLAUDE_LOG_COMMAND.match(content)):
            model = _claude_id(*m.groups())
        if pinned is None and (m := _CLAUDE_EFFORT_SET.search(content[:200])):
            # The newest /effort; an older one does not change the answer.
            if effort is None:
                effort = m.group(1)
            pinned = m.group(2) == "this session only"
    return model, effort, pinned


# What each harness prints when a switch takes effect.
_CONFIRMED = {
    "claude": re.compile(rf"Set model to ({_CLAUDE_FAMILIES}) (\d+(?:\.\d+)*)"),
    "codex": re.compile(r"Model changed to (\S+)"),
    "pi": re.compile(r"^\s*Model: (\S+)\s*$"),
}


def confirmed_model(flavor: str, screen: str) -> str | None:
    """The model named by the last switch confirmation on screen, if any.

    Pi's confirmation leaves out the provider ("Model: meta/x"), so its id
    is partial; same_model accounts for that.
    """
    pattern = _CONFIRMED.get(flavor)
    if pattern is None:
        return None
    found = None
    for line in screen.splitlines():
        if m := pattern.search(line):
            found = m
    if found is None:
        return None
    if flavor == "claude":
        return _claude_id(*found.groups())
    return found.group(1)


# Claude Code's confirmation before a switch in a conversation that already
# holds tokens, shown instead of switching:
#   Switch model?
#   Your next response will be slower and use more tokens
#   This conversation is cached for the current model. Switching to Sonnet 5.5
#   means the full history gets re-read.
#   ❯ 1. Yes, switch to Sonnet 5.5
#     2. No, go back
CACHE_CONFIRM_TITLE = "Switch model?"
_CACHE_CONFIRM_YES = re.compile(r"^\s*(?:[\u276f\u203a>]\s*)?\d*\.?\s*Yes, switch to (.+?)\s*$")
# "This conversation is cached for the current model. Switching to Sonnet 5.5
# means the full history gets re-read." wraps anywhere in a narrow pane, so
# it is read with its lines joined.
_CACHE_CONFIRM_BODY = re.compile(r"Switching to (.+?) means the full history\b")
# Claude Code draws this rule above a dialog that replaces the input box.
_CLAUDE_DIALOG_RULE = "▔"


def cache_confirm_model(screen: str) -> str | None:
    """The model Claude Code's switch confirmation would switch to, if it shows.

    Reads the label from its "Yes, switch to ..." row, or from the sentence
    above when that row is not on screen.
    """
    lines = screen.splitlines()
    start = next((i for i, line in enumerate(lines) if line.strip() == CACHE_CONFIRM_TITLE), None)
    if start is None:
        return None
    for line in lines[start + 1:]:
        if m := _CACHE_CONFIRM_YES.match(line):
            return _MARKS.sub("", m.group(1)).strip()
    if m := _CACHE_CONFIRM_BODY.search(" ".join(line.strip() for line in lines[start + 1:])):
        return _MARKS.sub("", m.group(1)).strip()
    return None


def open_dialog(flavor: str, screen: str) -> str | None:
    """The title of the model picker or confirmation open on this screen, if one is.

    Claude Code's are known by the rule drawn above the title, so they are
    found in a pane too short to show a single row. A dialog replaces the
    input box, so a title with an input box under it is conversation text
    that quotes one. Codex's are known by a row with the cursor under the
    title.
    """
    if flavor == "claude":
        lines = [line.strip() for line in screen.splitlines() if line.strip()]
        for above, line in zip(reversed(lines[:-1]), reversed(lines[1:])):
            if len(line) >= 10 and set(line.replace("↯", "").replace(" ", "")) == {"─"}:
                return None
            if line in (PICKERS["claude"][0], CACHE_CONFIRM_TITLE, CLAUDE_EFFORT_TITLE) and set(
                    above) == {_CLAUDE_DIALOG_RULE}:
                return line
        return None
    if flavor == "codex":
        for title in (CODEX_ADVANCED_TITLE, CODEX_EFFORT_TITLE, PICKERS["codex"][0]):
            if any(r.cursor for r in picker_rows(screen, title) or []):
                return title
    return None


def confirm_names(flavor: str, wanted: str, label: str) -> bool:
    """Whether a confirmation that names `label` is confirming the model asked for.

    "Default" is no model name, so any Claude model label stands for it: the
    dialog names what the default resolves to today.
    """
    if row_matches(flavor, wanted, label):
        return True
    return (flavor == "claude" and wanted.lower() == "default"
            and re.fullmatch(rf"(?:{_CLAUDE_FAMILIES}) \d+(?:\.\d+)*", label) is not None)


# --- matching a requested model ------------------------------------------

def same_model(flavor: str, wanted: str, seen: str | None) -> bool:
    """Whether the model read off the screen is the one asked for.

    A Claude alias ("sonnet") matches any model of that family.
    """
    if seen is None:
        return False
    wanted, seen = wanted.lower(), seen.lower()
    if flavor == "claude" and wanted == "default":
        return True
    if flavor == "claude" and "-" not in wanted:
        return seen.startswith(f"claude-{wanted}-")
    if flavor == "pi" and "/" in wanted and seen == wanted.split("/", 1)[1]:
        return True
    if flavor == "agy" and re.fullmatch(r"[a-z]+", wanted):
        # A family alias ("argon") matches any effort of that family.
        return f"-{wanted}-" in f"-{seen}-"
    return seen == wanted


@dataclass
class Row:
    number: int
    label: str
    cursor: bool
    default: bool = False
    more: bool = False  # Claude's "▸ More models" submenu row, never a model


# "❯ 4.  Sonnet 5.5 ✔           Most efficient ..." / "› 1. GPT-6.1-Sol (current)  Latest ..."
# A scrolled Claude picker puts "↑" or "↓" where the cursor would be.
_ROW = re.compile(r"^\s*(?:([›❯>])|[↑↓])?\s*(\d+)\.\s+(\S.*?)(?:\s{2,}.*)?$")
_MORE_ROW = re.compile(r"^\s*([›❯>])?\s*▸\s+(\S.*?)\s*$")
# "↓ 4 more" (older versions: "… +4 models"): rows below the visible part of
# a scrolled picker. The right edge can carry a scroll mark of its own.
_FOLDED = re.compile(r"^\s*(?:…\s*\+\d+ models?|↓\s*\d+ more)\s*[↑↓]?\s*$")
# "↑ 5 more": rows above the visible part.
_HIDDEN_ABOVE = re.compile(r"^\s*↑\s*(\d+) more\b")
_MARKS = re.compile(r"\s*(✔|\((?:current|default|recommended)\))")


def _picker_lines(screen: str, title: str) -> list[str] | None:
    lines = screen.splitlines()
    starts = [i for i, ln in enumerate(lines) if title.lower() in ln.lower()]
    return lines[starts[-1] + 1:] if starts else None


def picker_rows(screen: str, title: str) -> list[Row] | None:
    """The rows under the last `title` line, or None if no such picker shows.

    Only the rows on screen; `rows_folded_below` says whether more follow.
    """
    lines = _picker_lines(screen, title)
    if lines is None:
        return None
    rows: list[Row] = []
    label_column = None
    above = None
    for line in lines:
        m = _ROW.match(line)
        if m:
            label = _MARKS.sub("", m.group(3)).strip()
            rows.append(Row(int(m.group(2)), label, bool(m.group(1)), "(default)" in m.group(3)))
            label_column = m.start(3)
        elif not rows and (hidden := _HIDDEN_ABOVE.match(line)):
            above = int(hidden.group(1))
        elif (rows or above is not None) and (more := _MORE_ROW.match(line)):
            # A short pane can show "▸ More models" alone, under "↑ 5 more".
            number = rows[-1].number + 1 if rows else above + 1
            rows.append(Row(number, more.group(2), bool(more.group(1)), more=True))
            label_column = None
        elif label_column is not None and len(line) - len(line.lstrip()) > label_column:
            continue  # the second line of a wrapped label or description
        elif rows and line.strip():
            break
    return rows


def rows_folded_below(screen: str, title: str) -> bool:
    """Whether the picker folds rows below the visible ones ("↓ 4 more")."""
    lines = _picker_lines(screen, title) or []
    return any(_FOLDED.match(line) for line in lines)


def row_matches(flavor: str, wanted: str, label: str) -> bool:
    label = label.lower()
    wanted = wanted.lower()
    if flavor == "claude":
        if wanted == "default":
            return label == "default"
        if "-" in wanted:
            # An API id: "claude-sonnet-5-5" is the row "Sonnet 5.5".
            m = re.fullmatch(rf"claude-({_CLAUDE_FAMILIES.lower()})-(\d+(?:-\d+)*)", wanted)
            return bool(m) and label == f"{m.group(1)} {m.group(2).replace('-', '.')}"
        return label == wanted or label.startswith(f"{wanted} ")
    return _codex_slug(label) == wanted


# --- driving the switch ---------------------------------------------------

class SwitchFailed(Exception):
    """The switch stopped. `screen` is the last screen seen, for the report."""

    def __init__(self, message: str, screen: str | None = None):
        super().__init__(message)
        self.screen = screen
        # The model the agent now runs, when the change got that far and
        # then failed on the effort.
        self.model: str | None = None


class SwitchRefused(SwitchFailed):
    """The agent's terminal cannot take the change; its pane was not touched."""


class NotTyped(SwitchFailed):
    """The input check refused, and nothing typed is left in the pane: trying again is safe."""


@dataclass
class Pane:
    """One agent's pane, reached through its node."""
    node: nodes.Node
    pane: str
    tmux_server: str | None
    submit_key: str
    flavor: str
    # The harness's session id. agy's switch resumes it under the new model.
    session: str | None = None

    def screen(self) -> str:
        text, err = self.node.capture(self.pane, self.tmux_server)
        if err is not None or text is None:
            raise SwitchFailed(f"could not read the pane: {err}")
        return text

    def type(self, text: str, purpose: str = "command") -> None:
        """Type a command and submit it, once: the caller checks its result.
        `purpose` is "command" into the input box, or "shell_command" for
        agy's resume after /quit (input_guard)."""
        r = self.node.deliver(
            nodes.new_op_id(), self.pane, self.tmux_server, text,
            submit_key=self.submit_key, flavor=self.flavor, purpose=purpose,
        )
        if r.status != "ok":
            raise (NotTyped if r.status == "failed" else SwitchFailed)(
                f"could not submit {text!r}: {r.error or r.status}")

    def key(self, key: str, purpose: str = "dialog", expect: str | None = None) -> None:
        """Press a key: inside a dialog Buzz opened, or ("submit_text") Enter
        for `expect`, text Buzz typed into the input box."""
        r = self.node.send_key(nodes.new_op_id(), self.pane, self.tmux_server, key,
                               purpose=purpose, flavor=self.flavor, expect=expect)
        if r.status != "ok":
            raise SwitchFailed(f"could not press {key}: {r.error or r.status}")

    def grow(self, rows: int) -> nodes.Grown:
        return self.node.grow_pane(nodes.new_op_id(), self.pane, self.tmux_server, rows)

    def restore(self, layout: str) -> None:
        self.node.restore_layout(nodes.new_op_id(), self.pane, self.tmux_server, layout)

    def text(self, text: str, purpose: str = "dialog") -> None:
        """Type `text` without submitting it: into a dialog (Pi's picker
        search), or ("composer_text") into an empty input box."""
        r = self.node.send_key(nodes.new_op_id(), self.pane, self.tmux_server, text, literal=True,
                               purpose=purpose, flavor=self.flavor)
        if r.status != "ok":
            raise SwitchFailed(f"could not type {text!r}: {r.error or r.status}")


def wait_for(
    pane: Pane, check: Callable[[str], object], what: str,
    timeout: float | None = None, sleep: Callable[[float], None] = time.sleep,
):
    """Capture until `check(screen)` is truthy; return that value."""
    deadline = time.monotonic() + (STEP_TIMEOUT if timeout is None else timeout)
    screen = ""
    while True:
        screen = pane.screen()
        found = check(screen)
        if found:
            return found
        if time.monotonic() >= deadline:
            raise SwitchFailed(f"timed out waiting for {what}", screen)
        sleep(POLL)


PICKERS = {
    # flavor: (picker title, key that applies the pick for this session only)
    "claude": ("Select model", "s"),
    "codex": ("Select Model and Effort", "Enter"),
}
CODEX_EFFORT_TITLE = "Select Reasoning Level"
# Opened by the level screen's row "More reasoning…": Max and Ultra.
CODEX_ADVANCED_TITLE = "Advanced Reasoning"
CODEX_MORE_ROW = "more reasoning"
CLAUDE_EFFORT_TITLE = "Effort"


def _select(
    pane: Pane, title: str, choose: Callable[[list[Row]], Row | None], what: str,
    sleep: Callable[[float], None],
) -> Row:
    """Move the cursor of the picker titled `title` onto the row `choose` picks,
    and return that row.

    Raises SwitchFailed with the picker still open if there is no such row
    or the cursor does not get there; `switch` closes it.
    """
    def rows_with_cursor(screen: str) -> list[Row] | None:
        # A screen caught mid-redraw can show the rows without the cursor.
        rows = picker_rows(screen, title)
        return rows if rows and any(r.cursor for r in rows) else None

    def move(key: str, rows: list[Row]) -> tuple[list[Row], str]:
        cursor = next(r for r in rows if r.cursor)
        pane.key(key)
        return wait_for(
            pane,
            lambda s: (r := rows_with_cursor(s)) and not any(
                c.cursor and c.number == cursor.number for c in r) and (r, s),
            "the picker's cursor to move", sleep=sleep,
        )

    def choose_model(rows: list[Row]) -> Row | None:
        return choose([r for r in rows if not r.more])

    rows, screen = wait_for(pane, lambda s: (r := rows_with_cursor(s)) and (r, s),
                            f"the {title!r} picker", sleep=sleep)
    seen = {r.number: r.label for r in rows if not r.more}
    target = choose_model(rows)
    # A scrolled picker shows only some rows. Walk down while rows are
    # folded below, then up while the top rows are hidden, until the wanted
    # row comes into view.
    for key, hidden in (
        ("Down", lambda rows, screen: rows_folded_below(screen, title)),
        ("Up", lambda rows, screen: min(r.number for r in rows) > 1),
    ):
        for _ in range(MAX_SCROLL):
            if target is not None or not hidden(rows, screen):
                break
            rows, screen = move(key, rows)
            seen.update((r.number, r.label) for r in rows if not r.more)
            target = choose_model(rows)
    if target is None:
        listed = ", ".join(seen[n] for n in sorted(seen))
        hint = (
            " — this agent's Claude Code is older than that model; restart the agent first"
            if pane.flavor == "claude"
            and re.fullmatch(rf"claude-({_CLAUDE_FAMILIES.lower()})-\d+(?:-\d+)*", what.lower())
            else ""
        )
        raise SwitchFailed(f"{what} is not in the picker (it lists: {listed}){hint}")
    for _ in range(len(seen) + 1):
        cursor = next(r for r in rows if r.cursor)
        if cursor.number == target.number:
            return target
        rows, screen = move("Down" if target.number > cursor.number else "Up", rows)
    raise SwitchFailed(f"the cursor did not reach {target.label}")


# Pi's picker: "Scope: all | scoped", "tab scope (all/scoped)", the query
# line "> text", then rows "→ ✓ meta/x [openrouter]" (→ is the cursor, ✓ the
# current model; a local model may add its name in parentheses, and the
# default model ends with "· default").
PI_PICKER = "tab scope (all/scoped)"
_PI_ROW = re.compile(r"^\s*(→)?\s*(?:✓\s*)?(\S.*?)(?: \([^()]*\))? \[([^\]\s]+)\](?:\s+·.*)?\s*$")


def pi_picker(screen: str) -> tuple[str, list[Row]] | None:
    """Pi's open model picker as (query, rows), or None if it is not open.

    Rows are labelled "provider/id" and numbered from 1 in screen order.
    """
    lines = screen.splitlines()
    starts = [i for i, ln in enumerate(lines) if PI_PICKER in ln]
    if not starts:
        return None
    query, rows = None, []
    for line in lines[starts[-1] + 1:]:
        if query is None:
            if line.lstrip().startswith(">"):
                query = line.lstrip()[1:].strip()
            continue
        if m := _PI_ROW.match(line):
            rows.append(Row(len(rows) + 1, f"{m.group(3)}/{m.group(2)}", bool(m.group(1))))
        elif rows and line.strip():
            break
    return (query, rows) if query is not None else None


def _pi_select(pane: Pane, wanted: str, sleep: Callable[[float], None]) -> None:
    """Pick `wanted` ("provider/id") in Pi's model picker and press Enter.

    Looks in the saved models first, then in the whole catalog. Closes the
    picker with Escape if the model is in neither.
    """
    # A picker left open would take "/model" as its search, and Enter would
    # pick whatever row that matches.
    if pi_picker(pane.screen()):
        pane.key("Escape")
        wait_for(pane, lambda s: not pi_picker(s), "Pi's old picker to close", sleep=sleep)

    def fresh(screen: str) -> bool:
        # Only a just-opened picker has an empty search; text typed anywhere
        # else would be sent to the model as a message.
        found = pi_picker(screen)
        return bool(found) and found[0] == ""

    # Pi's command autocomplete can take the first Enter. No automatic
    # retry: a second Enter in the open picker would pick its current row.
    pane.type("/model")
    try:
        wait_for(pane, fresh, "Pi's model picker", timeout=2.0, sleep=sleep)
    except SwitchFailed:
        pane.key("Enter", purpose="submit_text", expect="/model")
        wait_for(pane, fresh, "Pi's model picker", sleep=sleep)
    pane.text(wanted)

    def settled(screen: str):
        # The list once it is filtered by the whole query, cursor drawn.
        found = pi_picker(screen)
        if found and found[0] == wanted and (not found[1] or any(r.cursor for r in found[1])):
            return found[1] or "empty"
        return None

    def exact(rows) -> Row | None:
        return next((r for r in rows or [] if r.label.lower() == wanted.lower()), None)

    def escape(message: str, screen: str | None = None):
        pane.key("Escape")
        raise SwitchFailed(message, screen)

    try:
        rows = wait_for(pane, settled, f"Pi's picker to list {wanted}", sleep=sleep)
    except SwitchFailed as e:
        escape(str(e), e.screen)
    if exact(rows if rows != "empty" else []) is None:
        # Not saved: Tab switches the list to Pi's whole catalog. Only color
        # marks which list shows, so wait a moment for the row to appear.
        pane.key("Tab")
        try:
            rows = wait_for(pane, lambda s: (r := settled(s)) and r != "empty" and exact(r) and r,
                            f"{wanted} in Pi's full catalog", timeout=2.0, sleep=sleep)
        except SwitchFailed as e:
            escape(f"Pi does not list {wanted}, in its saved models or its whole catalog. If the model is "
                   "new, restart the agent so Pi reloads its catalog.", e.screen)
    target = exact(rows)
    for _ in range(len(rows) + 1):
        cursor = next(r for r in rows if r.cursor)
        if cursor.number == target.number:
            pane.key("Enter")
            return
        pane.key("Down" if target.number > cursor.number else "Up")
        try:
            rows = wait_for(
                pane,
                lambda s: (r := settled(s)) and r != "empty" and not any(
                    c.cursor and c.number == cursor.number for c in r) and r,
                "the picker's cursor to move", sleep=sleep,
            )
        except SwitchFailed as e:
            escape(str(e), e.screen)
    escape(f"the cursor did not reach {wanted}")


def codex_effort(screen: str) -> str | None:
    """The reasoning level on Codex's status line ("medium"), if it shows one."""
    lines = [ln for ln in screen.splitlines() if ln.strip()]
    for line in reversed(lines[-FOOTER_LINES:]):
        if m := _CODEX_STATUS.match(line):
            return _codex_level(m.group(2))
    return None


def _codex_level(label: str) -> str:
    """"Extra high" -> "xhigh": a level screen label as Codex's config names it."""
    label = label.strip().lower()
    return "xhigh" if label == "extra high" else label


def _effort_row(effort: str | None, rows: list[Row], keep: bool = True) -> Row | None:
    """The row for reasoning level `effort`, or the row "More reasoning…" when
    the level is not on this screen. With `keep` (the agent's own level,
    carried over a model change) a level the model lacks gives the model's
    default row; a level that was asked for gives None.
    """
    if effort is not None:
        for row in rows:
            if _codex_level(row.label) == effort:
                return row
        more = next((r for r in rows if r.label.lower().startswith(CODEX_MORE_ROW)), None)
        if more is not None and (not keep or effort in ("max", "ultra")):
            return more
    return next((r for r in rows if r.default), None) if keep else None


def _codex_pick_level(pane: Pane, effort: str | None, keep: bool, sleep: Callable[[float], None]) -> None:
    """On Codex's level screen, put the cursor on `effort` and apply it with
    `s` (this session only), going through "More reasoning…" for Max and Ultra.
    Persistent (gpt-6.3-astra) sits on the first screen."""
    what = f"reasoning level {effort}" if effort else "a reasoning level"
    row = _select(pane, CODEX_EFFORT_TITLE, lambda rows: _effort_row(effort, rows, keep), what, sleep)
    if row.label.lower().startswith(CODEX_MORE_ROW):
        pane.key("Enter")
        _select(pane, CODEX_ADVANCED_TITLE,
                lambda rows: next((r for r in rows if _codex_level(r.label) == effort), None), what, sleep)
    pane.key("s")


def agy_model(wanted: str, current: str | None, level: str | None = None) -> str | None:
    """The agy model id for `wanted`: an id agy lists, one of its labels, or a
    family alias ("argon"), which keeps the current effort when agy offers it,
    else takes medium, else the first listed. `level` is the current effort when
    the current model is not known. None if agy has no such model."""
    catalog = harnesses.agy_catalog() or [(m, m) for m in harnesses.AGY_FALLBACK_MODELS]
    wanted = wanted.strip().lower()
    for model, label in catalog:
        if wanted in (model, label.lower()):
            return model
    family = [model for model, _ in catalog if re.fullmatch(r"[a-z]+", wanted) and f"-{wanted}-" in f"-{model}-"]
    effort = current.rsplit("-", 1)[-1] if current else level
    for pick in (effort, "medium"):
        found = next((m for m in family if pick and m.endswith(f"-{pick}")), None)
        if found:
            return found
    return family[0] if family else None


def _agy_restart(pane: Pane, wanted: str | None, sleep: Callable[[float], None],
                 effort: str | None = None) -> str:
    """Restart an idle agy agent in its pane on another model, or on its own
    model at another effort; returns the model id."""
    if rex.is_block(pane.pane):
        raise SwitchRefused(rex.NO_AGY_CHANGE)
    screen = pane.screen()
    if running := agy_running(screen):
        raise SwitchFailed(f"agy has something running ({running}); switching restarts it, so wait until that is done",
                           screen)
    footer = agy_footer(screen)
    if footer is None:
        raise SwitchFailed("agy's footer is not on screen; is a menu open?", screen)
    idle, current, level = footer
    if not idle:
        # /quit would end the turn it is working on.
        raise SwitchFailed("agy is busy; switching restarts it, so wait until it is idle", screen)
    if not pane.session:
        raise SwitchFailed("no agy conversation id is registered for this agent, so it could not be resumed")
    if not wanted and current is None:
        raise SwitchFailed("Buzz cannot tell which model this is (`agy models` gives no list, or not this name); name one", screen)
    model = agy_model(wanted, current, level) if wanted else current
    if model is None:
        listed = ", ".join(m for m, _ in harnesses.agy_catalog()) or ", ".join(harnesses.AGY_FALLBACK_MODELS)
        raise SwitchFailed(f"agy has no model {wanted} (it lists: {listed})", screen)
    if effort:
        try:
            model = harnesses.agy_with_effort(model, effort)
        except harnesses.EffortRefused as e:
            raise SwitchFailed(str(e), screen) from e
    if model == current:
        return model
    command = restore.resume_command({"flavor": "agy", "agent_id": pane.session, "model": model})
    pane.type("/quit")

    def shell(_screen: str) -> bool:
        try:
            snap = pane.node.snapshot()
        except nodes.Unavailable:
            return False
        return pane.pane in snap.existing and pane.pane not in snap.live

    wait_for(pane, shell, "agy to exit to the shell", sleep=sleep)
    # The shell is in front a moment before it draws its prompt.
    deadline = time.monotonic() + STEP_TIMEOUT
    while True:
        try:
            pane.type(command, purpose="shell_command")
            return model
        except SwitchFailed as e:
            if not isinstance(e, NotTyped) or time.monotonic() >= deadline:
                try:
                    shown = pane.screen()
                except (SwitchFailed, nodes.Unavailable):
                    shown = None
                raise SwitchFailed(f"agy has quit, and Buzz could not start it again: {e}", shown) from e
        sleep(POLL)


def close_dialogs(pane: Pane, sleep: Callable[[float], None] = time.sleep) -> str | None:
    """Close the model picker or confirmation open in `pane`, if one is.

    Presses Escape only while the screen shows one, and waits for the screen
    to change before it looks again: Escape with nothing open interrupts a
    turn. Returns None once none is open, else the title of the one that
    stayed.
    """
    showing = open_dialog(pane.flavor, pane.screen())
    for _ in range(4):  # the confirmation, the two level screens, the picker
        if showing is None:
            return None
        pane.key("Escape")
        try:
            was = showing
            showing = wait_for(
                pane, lambda s: (now := open_dialog(pane.flavor, s)) != was and (now or "closed"),
                "the dialog to close", sleep=sleep)
        except SwitchFailed:
            return showing
        if showing == "closed":
            return None
    return showing


@dataclass
class Changed:
    """What a change left the agent running, read back off its screen.
    `effort` is None when the screen does not show one."""
    model: str | None
    effort: str | None


def switch(pane: Pane, wanted: str, sleep: Callable[[float], None] = time.sleep) -> str:
    """Switch the agent in `pane` to model `wanted`; returns the model read back."""
    return change(pane, wanted, None, sleep).model


def change(pane: Pane, wanted: str | None, effort: str | None = None,
           sleep: Callable[[float], None] = time.sleep) -> Changed:
    """Change the model, the reasoning effort, or both, of the agent in
    `pane`, for its current session only.

    Returns what the screen shows afterwards. Raises SwitchFailed if any
    step does not show up on the screen as expected, after closing any
    picker or dialog the change left open. When the model changed and the
    effort then failed, the error's `model` is the model the agent now runs.
    Escape is never pressed when no dialog is open, because in Claude Code
    and Codex it interrupts a turn.
    """
    if wanted is None and effort is None:
        raise SwitchFailed("nothing to change: name a model, an effort, or both")
    flavor = pane.flavor
    if flavor == "agy":
        # One restart takes both: the effort is the end of agy's model id.
        model = _agy_restart(pane, wanted, sleep, effort)
        seen = wait_for(pane, lambda s: _shows(flavor, model, s), f"the screen to show {model}",
                        timeout=45.0, sleep=sleep)
        return Changed(seen, harnesses.agy_family(seen)[1])
    if flavor == "pi":
        seen = None
        if wanted is not None:
            _pi_select(pane, wanted, sleep)
            seen = wait_for(pane, lambda s: _shows(flavor, wanted, s), f"the screen to show {wanted}", sleep=sleep)
        if effort is not None:
            _after_model(seen, lambda: _pi_effort(pane, effort, sleep))
        screen = pane.screen()
        return Changed(seen or screen_model(flavor, screen), screen_effort(flavor, screen))
    if flavor not in PICKERS:
        raise SwitchFailed(f"changing the model or effort is not supported for {flavor}")

    # Claude Code's picker and slider show nothing in a short pane. Take rows
    # from the pane's neighbours for the change; an older node that cannot
    # is left to try as it is.
    grown = pane.grow(PICKER_ROWS) if flavor == "claude" else None
    try:
        if grown and grown.ok and grown.rows is not None and grown.rows < PICKER_MIN_ROWS:
            raise SwitchFailed(
                f"the pane is {grown.rows} rows high and its window has no room for more; Claude Code's "
                f"model picker and effort slider need {PICKER_MIN_ROWS}. Make the window taller, or close "
                "a pane in it, and try again.")
        try:
            # One left open by an earlier change would take "/model" as keys.
            if (stuck := close_dialogs(pane, sleep)) is not None:
                raise SwitchFailed(f"{stuck!r} is open in the pane and Escape did not close it", pane.screen())
            if flavor == "codex":
                return _codex_change(pane, wanted, effort, sleep)
            seen = _pick(pane, wanted, sleep) if wanted is not None else None
            level = None
            if effort is not None:
                level = _after_model(seen, lambda: _claude_effort(pane, effort, sleep))
            return Changed(seen, level)
        except SwitchFailed as e:
            try:
                stuck = close_dialogs(pane, sleep)
            except SwitchFailed:
                stuck = "a dialog (the pane could not be read)"
            if stuck is not None:
                failed = SwitchFailed(f"{e}; {stuck!r} is still open in the pane and blocks its messages", e.screen)
                failed.model = e.model
                raise failed from e
            raise
    finally:
        if grown and grown.layout:
            pane.restore(grown.layout)


def _after_model(model: str | None, step: Callable[[], object]):
    """Run the effort step that follows a model change. If it fails, the
    error says which model the agent now runs."""
    try:
        return step()
    except SwitchFailed as e:
        e.model = model
        raise


def _codex_change(pane: Pane, wanted: str | None, effort: str | None,
                  sleep: Callable[[float], None]) -> Changed:
    """Codex sets both in one pass of /model: the model, then its level."""
    screen = pane.screen()
    current, level = screen_model("codex", screen), codex_effort(screen)
    if wanted is None:
        if current is None:
            raise SwitchFailed("could not read the current model off Codex's status line, and the "
                               "reasoning level is set in the model picker", screen)
        if level == effort:
            return Changed(current, level)
        wanted = current
    seen = _pick(pane, wanted, sleep, effort)
    if effort is None:
        return Changed(seen, codex_effort(pane.screen()))
    return Changed(seen, wait_for(pane, lambda s: codex_effort(s) == effort and effort,
                                  f"the status line to show {effort}", sleep=sleep))


# Claude Code's effort slider, under the title "Effort":
#   Faster                             Smarter
#   ────────────────────▲─────────────────────      Ultracode  off
#   low     medium     high     xhigh      max      tab to toggle
# A narrow pane shows only the level under the marker: "‹ high ›", with no
# arrow on the side where the slider ends ("low ›", "‹ max").
_SLIDER_TRACK = re.compile(r"[─▲]{5,}")
_SLIDER_NARROW = re.compile(r"^\s*(?:‹\s*(\w+)(?:\s*›)?|(\w+)\s*›)\s*$")


def claude_effort_slider(screen: str) -> tuple[list[str], str] | None:
    """(levels, level under the marker) of Claude Code's open effort slider,
    or None if it is not open or not drawn yet.

    A narrow slider names only the current level; `levels` is then every
    level Buzz knows for Claude Code.
    """
    if open_dialog("claude", screen) != CLAUDE_EFFORT_TITLE:
        return None
    lines = screen.splitlines()
    start = max(i for i, line in enumerate(lines) if line.strip() == CLAUDE_EFFORT_TITLE)
    known = list(harnesses.HARNESSES["claude"].efforts)
    for i, line in enumerate(lines[start + 1:], start + 1):
        if (m := _SLIDER_NARROW.match(line)) and (m.group(1) or m.group(2)) in known:
            return known, m.group(1) or m.group(2)
        track = _SLIDER_TRACK.search(line)
        if track is None or "▲" not in track.group(0):
            continue
        marker = line.index("▲")
        labels = next((ln for ln in lines[i + 1:] if ln.strip()), "")
        under = [w for w in re.finditer(r"[a-z]+", labels)
                 if w.start() >= track.start() - 1 and w.end() <= track.end() + 2]
        if not under:
            return None
        nearest = min(under, key=lambda w: abs((w.start() + w.end() - 1) / 2 - marker))
        return [w.group(0) for w in under], nearest.group(0)
    return None


def _claude_effort(pane: Pane, wanted: str, sleep: Callable[[float], None]) -> str:
    """Set Claude Code's effort with its slider, for this session only."""
    # Typing "/effort <level>" would save the level as the owner's default.
    pane.type("/effort")
    levels, current = wait_for(pane, claude_effort_slider, "Claude Code's effort slider", sleep=sleep)
    if wanted not in levels:
        raise SwitchFailed(f"Claude Code's effort slider has no level {wanted} (it shows: {', '.join(levels)})")
    for _ in range(len(levels)):
        if current == wanted:
            break
        was = current
        pane.key("Right" if levels.index(wanted) > levels.index(current) else "Left")
        levels, current = wait_for(
            pane, lambda s: (found := claude_effort_slider(s)) and found[1] != was and found,
            "the effort slider to move", sleep=sleep)
    if current != wanted:
        raise SwitchFailed(f"the effort slider did not reach {wanted}")
    # `s`: this session only. Enter would save it as the default.
    pane.key("s")
    return wait_for(
        pane, lambda s: open_dialog("claude", s) is None and confirmed_effort(s) == wanted and wanted,
        f"Claude Code to confirm effort {wanted}", sleep=sleep)


_PI_LEVEL_ERROR = re.compile(r'Unknown thinking level "([^"]*)"\.?\s*(.*)')


def _pi_effort(pane: Pane, wanted: str, sleep: Callable[[float], None]) -> str:
    """Set Pi's thinking level for this session with `/thinking <level>`."""
    if screen_effort("pi", pane.screen()) == wanted:
        return wanted
    command = f"/thinking {wanted}"

    def typed(screen: str) -> bool:
        return any(line.strip() == command for line in screen.splitlines())

    def refusals(screen: str) -> list[str]:
        return [f"Pi has no thinking level {wanted} for this model. {m.group(2)}".strip()
                for line in screen.splitlines()
                if (m := _PI_LEVEL_ERROR.search(line)) and m.group(1) == wanted]

    # A refusal from an earlier try can still be on screen.
    old_refusals = len(refusals(pane.screen()))

    def outcome(screen: str):
        if screen_effort("pi", screen) == wanted:
            return wanted
        if len(found := refusals(screen)) > old_refusals:
            raise SwitchFailed(found[-1], screen)
        return None

    pane.text(command, purpose="composer_text")
    try:
        wait_for(pane, typed, "Pi's input to show the command", sleep=sleep)
    except SwitchFailed as e:
        raise SwitchFailed(f"Pi's input does not show {command!r}; nothing was submitted. Clear its "
                           "input and try again", e.screen) from e
    # Pi's autocomplete takes the first Enter and leaves the command in the
    # input. A second Enter is pressed only while the input holds exactly it.
    pane.key("Enter", purpose="submit_text", expect=command)
    try:
        return wait_for(pane, outcome, f"Pi's footer to show {wanted}", timeout=1.0, sleep=sleep)
    except SwitchFailed as e:
        if not typed(e.screen or ""):
            raise
    pane.key("Enter", purpose="submit_text", expect=command)
    return wait_for(pane, outcome, f"Pi's footer to show {wanted}", sleep=sleep)


def _shows(flavor: str, wanted: str, screen: str) -> str | None:
    """The model on screen once it is the one asked for, else None.

    The harness's own "Set model to ..." line counts too, and names the
    model when the screen has no status line (a short Claude Code pane) or
    only the banner from the session's start.
    """
    seen = screen_model(flavor, screen)
    if same_model(flavor, wanted, seen):
        return seen
    confirmed = confirmed_model(flavor, screen)
    if same_model(flavor, wanted, confirmed):
        # Pi's confirmation leaves out the provider.
        return wanted if flavor == "pi" else confirmed
    return None


def _pick(pane: Pane, wanted: str, sleep: Callable[[float], None], effort: str | None = None) -> str:
    """Drive Claude Code's or Codex's picker to `wanted`; returns the model
    read back. `effort` is the Codex reasoning level to apply with it; None
    keeps the agent's level."""
    title, apply_key = PICKERS[pane.flavor]
    keep = effort is None
    if keep and pane.flavor == "codex":
        effort = codex_effort(pane.screen())
    # No retried Enter: the picker row under the cursor looks like unsent text.
    pane.type("/model")
    _select(
        pane, title,
        lambda rows: next((r for r in rows if row_matches(pane.flavor, wanted, r.label)), None),
        wanted, sleep,
    )
    pane.key(apply_key)
    if pane.flavor == "codex":
        # Enter took the model; the reasoning level comes next. Keep the
        # agent's level, or the model's default when that level is not
        # offered; `s` applies it for this session only.
        _codex_pick_level(pane, effort, keep, sleep)

    accepted = None

    def shows_or_accepts(screen: str) -> str | None:
        """The model once the switch shows, after accepting the confirmation.

        Claude Code asks before switching models mid-conversation. Only a
        dialog that names the requested model is accepted, and its
        "Yes, switch to ..." row is focused, so Enter takes it. Pressed once
        per dialog: the screen lags a key, and a second Enter would land on
        the prompt behind it.
        """
        nonlocal accepted
        if (seen := _shows(pane.flavor, wanted, screen)) is not None:
            return seen
        label = cache_confirm_model(screen) if pane.flavor == "claude" else None
        if label is None:
            accepted = None
            return None
        if not confirm_names(pane.flavor, wanted, label):
            raise SwitchFailed(
                f"Claude Code asked to confirm switching to {label}, not {wanted}", screen)
        if accepted != label:
            pane.key("Enter")
            accepted = label
        return None

    return wait_for(pane, shows_or_accepts, f"the screen to show {wanted}", sleep=sleep)
