"""The check before Buzz types anything into an agent's pane.

It runs on the machine that does the typing, right before the input, for
every automatic input: messages, slash commands (/model, /compact, /quit),
and keys. It is an allowlist: input goes in only when the screen proves the
agent's harness is in front and ready for that input. Anything it cannot
prove refuses, and a refusal means nothing was typed.

A look reads the foreground job twice, around the screen capture, so a
harness that exits to a shell (or a program like vim that takes over) while
the screen is read is caught.

Purposes:
  message        a Buzz message: the harness in front, no menu or prompt.
                 Text already in the box is sent along; a small pane is fine.
                 agy's feedback question is no prompt: a paste closes it.
  command        a slash command typed and submitted (/model, /compact): an
                 empty input box too; its caller checks the command's result.
  composer_text  text typed without submitting (Pi's /thinking): as command.
  submit_text    Enter for text Buzz typed: the input box holds exactly it.
  dialog         a key inside a harness dialog Buzz opened (the model
                 picker, its confirmation, the effort slider, Pi's picker).
  send_now       the key that makes a busy harness take its queued messages:
                 the screen shows such a message, and the input box is empty.
  shell_command  agy's resume after Buzz quit it: a shell in front.
  owner          the owner typing from the dashboard: no screen rule.
"""

from __future__ import annotations

import logging
import os
import re
import subprocess
import time
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Callable

from . import activity, harnesses

log = logging.getLogger(__name__)

PURPOSES = ("message", "command", "composer_text", "submit_text", "dialog", "send_now", "shell_command", "owner")
_COMPOSER_PURPOSES = ("message", "command", "composer_text")

SHELL_COMMANDS = frozenset({"bash", "zsh", "sh", "fish", "dash", "ksh", "tcsh", "csh", "login", "-bash", "-zsh"})

# How long the outcome of a submit is watched for.
SUBMIT_VERIFY_DELAY = float(os.environ.get("AGENT_SWARM_SUBMIT_VERIFY_DELAY", "1.5"))
POLL = 0.1
# How long the input box may take to show a character of a command deleted.
TAKE_BACK_STEP = 1.0
# Under this many rows a harness may draw its input box below the screen.
SMALL_PANE_ROWS = 10


@dataclass
class View:
    """One look at a pane: what runs in front, the screen, the cursor."""

    foreground: str  # the foreground program's name, as the terminal reports it
    job: str  # identifies the foreground job; a change means another program
    argv: list[str]  # the foreground job's command line (argv_of)
    rows: list[str]  # the visible screen, plain
    colored: list[str]  # the same rows with SGR codes, for telling placeholders from text
    cursor: tuple[int, int] | None  # (x, y), or None when unknown
    stable: bool = True  # the foreground and cursor did not change during the look
    in_mode: bool = False  # tmux copy mode or similar: keys do not reach the program
    argv_exact: bool = False  # argv has the program's own argument boundaries
    width: int | None = None  # the pane's width in terminal cells, when known


@dataclass
class Composer:
    """The harness's input box as found on screen."""

    text: str  # what it holds, placeholders left out
    rows: tuple[int, int]  # first and last screen row of the box
    raw: list[str] = field(default_factory=list)


# ---- the input box, per harness ----

_RULE = re.compile(r"^[─━—-]{10,}\s*$")
_GLYPHS = {"claude": "❯", "agy": ">", "codex": "›", "hermes": "❯"}
# hermes's status bar, right above its input box: ⏲ idle, ⏱ while a turn runs.
_HERMES_STATUS, _HERMES_IDLE, _HERMES_BUSY = "⚕", "⏲", "⏱"
_MENU_ROW = re.compile(r"^\s*[❯›>▸»]\s*\d+[.)]\s")
_NBSP = "\xa0"
# Pi at work draws its spinner and what it does into the rule above its box:
# "── ⠙ Working ───", "── ⠧ Compacting context... (escape to cancel) ───",
# "── ⠹ Retrying (2/3) in 3s... (escape to cancel) ───". It queues a message
# in all three (tried on 1.6.0 and 1.10.0). A narrow pane cuts the end.
_PI_BUSY = re.compile(r"^[─━]{2,} [\u2800-\u28ff] \S")
# The edge of Pi's box when part of a long draft is scrolled out of it.
_PI_SCROLLED = re.compile(r"^─+ [↑↓] \d+ more ─*\s*$")
# The key hint of agy's command list, open under its input box while that holds a slash command.
# A narrow pane cuts it.
_AGY_COMMAND_LIST = re.compile(r"^\s*↑/↓ Navigate · enter Select(?: · tab\b.*)?\s*$")
# The rows agy needs to show the input box and that list with one command: under this, the box leaves the screen.
_AGY_COMMAND_ROWS = 7
# Claude keeps its input box under an open prompt while the box holds a draft.
# This is then the last row above the box; the prompt takes the keys once the box is empty.
# A narrow pane cuts it with "…".
_CLAUDE_PROMPT_OVER_DRAFT = re.compile(r"(?i)^\s*send or clear (?:your message to answer\b|[\w ]*…\s*$)")
# The last row of Codex's menus without numbers (hooks, skills, experimental features).
_CODEX_MENU_KEYS = re.compile(r"(?:· |\bor )esc (?:to )?(?:go )?(?:back|cancel|close)\s*$")
# The key hint of agy's own panels (/model, /settings, /resume, ...), drawn under its old, empty input box.
_AGY_PANEL = re.compile(r"^Keyboard: ")
# agy's feedback question, which takes the place of its input box after some turns, and the footer under it. A pasted
# text closes it without a rating and lands in the box (agy 1.5.32 and later); a typed digit is a rating.
# Written without spaces, because a narrow pane wraps both rows.
_AGY_SURVEY = "How'stheCLIexperiencesofar?Helpusimprove:"
_AGY_SURVEY_KEYS = "[1]Good[2]Fine[3]Bad[0]Skip"
_AGY_FOOTER = re.compile(r"^\? for shortcuts\b")
AGY_SURVEY = "agy asks for feedback; press 0 in its pane"
# How agy's box shows a long paste.
_AGY_PASTED = re.compile(r"\[Pasted text #\d+ ")
# How long agy may take to close the question and show the pasted text.
SURVEY_CLOSE = 3.0
# Panes and programs in which a paste did not close the question: while it is open there, no further text is pasted.
_survey_kept: set[tuple[str, str]] = set()


# A turn in progress, on the row above the input box that shows its progress:
# "✽ Stewing… (1m 49s · ↓ 25.7k tokens)", "• Working (12s • esc to interrupt)" (or without the hint),
# "⣾ Working...". They start their row, so quoted and indented ones do not count.
_BUSY_ROW = {
    "claude": re.compile(r"^[·✢✳✶✻✽∗*] [^…]+…(?: \(|\s*$)"),
    "codex": re.compile(r"^[•◦] (?:Working \(\d+[hms]|.*\(.*\besc to interrupt\b)"),
    "agy": re.compile(r"^\s*[\u2800-\u28ff] Working\b"),
    "pi": _PI_BUSY,
}
# The same in the footer, below the box.
_BUSY_FOOTER = {
    "claude": re.compile(r"\besc to interrupt\b"),
    "agy": re.compile(r"^\s*esc to cancel\b"),
}


def _is_rule(row: str) -> bool:
    return bool(_RULE.match(row.strip()))


def _visible(colored: str) -> list[tuple[str, bool]]:
    """Each visible character of a colored row and whether it is faint
    (dim or grey), as harnesses draw placeholder text."""
    out: list[tuple[str, bool]] = []
    dim = grey = False
    at = 0
    for m in re.finditer(r"\x1b\[([0-9;:]*)m", colored):
        out += [(c, dim or grey) for c in re.sub(r"\x1b[^m]*m?", "", colored[at:m.start()])]
        at = m.end()
        for code, *values in activity.styles(m.group(1)):
            if code == 0:
                dim = grey = False
            elif code == 2:
                dim = True
            elif code == 22:
                dim = False
            elif 30 <= code <= 37 or code == 39 or 90 <= code <= 97:
                grey = code == 90
            elif code == 38 and values[:1] == [5] and len(values) == 2:
                grey = values[1] == 8 or 240 <= values[1] <= 248
            elif code == 38 and values[:1] == [2] and len(values) == 4:
                rgb = values[1:]
                grey = max(rgb) - min(rgb) < 16 and 90 <= sum(rgb) / 3 <= 160
    out += [(c, dim or grey) for c in re.sub(r"\x1b[^m]*m?", "", colored[at:])]
    return out


def _solid(view: View, y: int) -> str:
    """Row y without faint characters (placeholders)."""
    if y < len(view.colored):
        chars = _visible(view.colored[y])
        if "".join(c for c, _ in chars).rstrip() == view.rows[y].rstrip():
            return "".join(c for c, faint in chars if not faint)
    return view.rows[y]


def _starts_box(flavor: str, view: View, y: int) -> bool:
    """Whether row y is the first row of the input box, not an earlier
    message or the selected row of a menu, which start with the same glyph.

    Claude puts a no-break space after the glyph in its box only. In agy's
    and Codex's box the glyph has a style of its own, which ends before the
    space after it; without colors, any row with the glyph counts."""
    glyph, row = _GLYPHS[flavor], view.rows[y]
    if not row.startswith(glyph):
        return False
    if flavor == "claude":
        return row[1:2] == _NBSP or not row[1:].strip()
    colored = view.colored[y] if y < len(view.colored) else ""
    return flavor not in ("agy", "codex") or not re.match(rf"(?:\x1b\[[0-9;:]*m)+{glyph} ", colored)


def _pi_menu(view: View, top: int, bottom: int) -> bool:
    """Whether a menu or prompt of Pi, not its input box, is between two rules.

    They start with a blank row or their selected row, and are drawn in
    colors. Pi draws the text in its box without any."""
    first = view.rows[top + 1]
    if not _is_rule(view.rows[top]) or (first.strip() and not first.lstrip().startswith("→ ")):
        return False
    return any(code in (38, *range(31, 38), *range(90, 98))
               for row in view.colored[top + 1:bottom]
               for m in re.finditer(r"\x1b\[([0-9;:]*)m", row) for code, *_ in activity.styles(m.group(1)))


def composer(flavor: str | None, view: View, *, strict: bool = True) -> Composer | None:
    """The input box holding the cursor, or None when none is recognised.
    Not `strict`: also one drawn with other details, as after a harness
    update (_message_box).

    Claude Code, agy and hermes draw the box between two rules, its first
    row starting with their prompt glyph; hermes's sits under its status bar. Pi draws it between two rules with no
    glyph (at work, its spinner is in the upper one) and hides the terminal cursor; its menus and prompts take the box's
    place between the same rules, and are not a box. Codex starts it with "›" and ends it
    at a blank row. Placeholder text (faint) is not part of what it holds.
    """
    rows = view.rows
    flavor = (flavor or "").lower()
    if view.cursor is None or not rows:
        return None
    y = view.cursor[1]
    if not 0 <= y < len(rows):
        return None
    if flavor in ("claude", "agy", "pi", "hermes"):
        def edge(row: str) -> bool:
            return _is_rule(row) or (flavor == "pi" and bool(_PI_SCROLLED.match(row)))

        top = next((i for i in range(y - 1, max(-1, y - 40), -1)
                    if edge(rows[i]) or (flavor == "pi" and _PI_BUSY.match(rows[i]))), None)
        bottom = next((i for i in range(y + 1, min(len(rows), y + 40)) if edge(rows[i])), None)
        if (top is None and bottom is not None and flavor == "agy" and rows[0].startswith(_GLYPHS["agy"])
                and any(row.startswith("> /") for row in rows[bottom + 1:bottom + 2])
                and any(_AGY_COMMAND_LIST.match(row) for row in rows[bottom + 1:])):
            top = -1  # the list pushed the upper rule off a small pane
        if top is None or bottom is None or _is_rule(rows[y]):
            return None
        body = [_solid(view, i) for i in range(top + 1, bottom)]
        if flavor == "hermes":
            # Idle status bar above; nothing below the box. Busy, menu and
            # approval prompts ("⚕ ❯", "? ❯", "⚠ ❯") fail the glyph check.
            status = rows[top - 1] if top > 0 else ""
            if (not status.strip().startswith(_HERMES_STATUS) or _HERMES_IDLE not in status
                    or _HERMES_BUSY in status or any(r.strip() for r in rows[bottom + 1:])):
                return None
        if flavor == "pi":
            # Pi's box sits right above its footer: the folder, then the usage line.
            if bottom + 1 >= len(rows) or not rows[bottom + 1].strip() or _pi_menu(view, top, bottom):
                return None
            text = "\n".join(line.rstrip() for line in body)
        else:
            glyph = _GLYPHS[flavor]
            # The glyph is checked on the plain row: Claude Code greys it
            # during a turn, which reads as faint in the colored row.
            if not (_starts_box(flavor, view, top + 1) if strict else rows[top + 1].startswith(glyph)):
                return None
            # agy indents every further row of a draft.
            if strict and flavor == "agy" and any(r.strip() and not r.startswith("  ") for r in rows[top + 2:bottom]):
                return None
            first = body[0].replace(_NBSP, " ")
            body[0] = first[len(glyph):] if first.startswith(glyph) else first
            text = "\n".join(line.replace(_NBSP, " ").rstrip() for line in body)
        return Composer(text.strip(), (top + 1, bottom - 1), body)
    if flavor == "codex":
        glyph = _GLYPHS["codex"]
        start = next((i for i in range(y, max(-1, y - 40), -1) if rows[i].startswith(glyph)), None)
        if start is None or start == 0 or (strict and not _starts_box(flavor, view, start)):
            return None
        if _is_rule(rows[start - 1]):
            # Newer Codex: the box sits between two rules.
            end = next((i for i in range(y + 1, min(len(rows), y + 40)) if _is_rule(rows[i])), None)
            if end is None or any(_is_rule(rows[i]) for i in range(start, y + 1)):
                return None
            end -= 1
        elif not rows[start - 1].strip() and not _MENU_ROW.match(rows[start]):
            # Older Codex: a blank row above the box and one between it and
            # the footer, the block of rows at the bottom of the screen. Blank
            # rows inside a draft stay in the box.
            last = max((i for i, r in enumerate(rows) if r.strip()), default=-1)
            footer = last
            while footer - 1 > y and rows[footer - 1].strip():
                footer -= 1
            if footer <= y + 1 or rows[footer - 1].strip():
                return None
            end = footer - 2
        else:
            return None
        # Every further row of the box is blank or indented. Others are the
        # conversation under an earlier message, which starts with "›" too.
        if not start <= y <= end or any(rows[i].strip() and not rows[i].startswith("  ") for i in range(start + 1, end + 1)):
            return None
        body = [_solid(view, i) for i in range(start, end + 1)]
        body[0] = body[0][len(glyph):]
        return Composer("\n".join(line.rstrip() for line in body).strip(), (start, end), body)
    return None


def _message_box(flavor: str | None, view: View) -> Composer | None:
    """The input box for a message, which only an open prompt may hold.

    The details that tell the box from an earlier message or a menu's row can
    change with any harness update. Where they match nothing, a row with the
    harness's glyph in the box's place is enough: _blocking then looks for a
    prompt on the whole screen, not only under the box."""
    return composer(flavor, view) or composer(flavor, view, strict=False)


# Panes whose box only the looser rule found, each logged once per run of its program.
_changed_boxes: set[tuple[str, str]] = set()


def _note_changed_box(pane: str, flavor: str | None, view: View) -> None:
    if (pane, view.job) in _changed_boxes or composer(flavor, view) or not composer(flavor, view, strict=False):
        return
    _changed_boxes.add((pane, view.job))
    log.warning("pane %s: %s draws its input box in a way Buzz does not know; messages still go in, but the "
                "input check needs an update (input_guard._starts_box)", pane, flavor)


def below_box(flavor: str | None, screen: str) -> str:
    """The part of a plain screen where an open prompt can be: under the
    lowest input box, or all of it when there is none. For a caller that does
    not know where the cursor is."""
    rows = screen.split("\n")
    for y in reversed(range(len(rows))):
        if box := composer(flavor, View("", "", [], rows, rows, (0, y))):
            return screen if _prompt_over_draft(flavor, rows, box) else "\n".join(rows[box.rows[1] + 1:])
    return screen


def _prompt_over_draft(flavor: str | None, rows: list[str], box: Composer) -> str | None:
    """The row that says a prompt is open above Claude's box, or None."""
    above = next((r for r in reversed(rows[:box.rows[0] - 1]) if r.strip()), "")
    return above if (flavor or "").lower() == "claude" and _CLAUDE_PROMPT_OVER_DRAFT.match(above) else None


def _working_box(flavor: str, view: View) -> int | None:
    """The last row of the box of a hermes at work, which composer() does not
    take for one: it starts with another symbol than at a prompt of its own."""
    rows, y = view.rows, view.cursor[1] if view.cursor else -1
    if flavor == "hermes" and 0 < y < len(rows) and rows[y].startswith(_HERMES_STATUS) and _is_rule(rows[y - 1]):
        top = y - 1
    else:
        return None
    return None if top is None else next((i for i in range(top + 1, len(rows)) if _is_rule(rows[i])), None)


def _survey(flavor: str | None, view: View) -> int | None:
    """The last row of agy's feedback question, or None when it does not
    stand in the place of the input box: right above the footer. The same
    words in the conversation have the box, or a prompt, under them."""
    if (flavor or "").lower() != "agy" or _message_box(flavor, view):
        return None
    rows = view.rows
    footer = next((y for y in reversed(range(len(rows))) if _AGY_FOOTER.match(rows[y])), 0)
    last = next((y for y in reversed(range(footer)) if rows[y].strip()), None)
    if last is None:
        return None
    shown = ""
    for y in range(last, -1, -1):
        if not rows[y].strip():
            break
        shown = "".join(rows[y].split()) + shown
        if shown == _AGY_SURVEY + _AGY_SURVEY_KEYS:
            # The conversation is indented by two columns or none, the question by one.
            return last if re.match(r" \S", rows[y]) else None
        if y == 0 and len(rows) < SMALL_PANE_ROWS and shown.endswith(_AGY_SURVEY_KEYS):
            # A small pane cuts the title off.
            return last if (_AGY_SURVEY + _AGY_SURVEY_KEYS).endswith(shown) else None
    return None


def _blocking(flavor: str | None, view: View) -> str | None:
    """A prompt or menu on screen that a typed Enter would answer.

    An open prompt takes the place of the input box, so with the box on
    screen only the rows under it count: the same words above it are quoted
    in the conversation, and those inside it are the message. Claude alone
    can show both, a prompt over a box that holds a draft.
    """
    flavor = (flavor or "generic").lower()
    box = composer(flavor, view)
    last = box.rows[1] if box else _survey(flavor, view) if flavor == "agy" else _working_box(flavor, view)
    rows = view.rows if last is None else view.rows[last + 1:]
    if box and (above := _prompt_over_draft(flavor, view.rows, box)):
        return f"waiting at a prompt ({above.strip()[:60]})"
    screen = "\n".join(rows)
    if found := (activity.trust_prompt(screen) or activity.downgrade_prompt(screen) or activity.update_prompt(screen)):
        return f"waiting at {found}"
    markers = activity.ATTENTION_PATTERNS.get(flavor, activity.ATTENTION_PATTERNS["generic"])["markers"]
    if box and flavor == "codex":
        # A question form has a field for notes that can read as the box; its keys are listed under it.
        markers = [*markers, _ANSWER_HINT]
    if extra := {"agy": _AGY_PANEL, "codex": _CODEX_MENU_KEYS}.get(flavor):
        markers = [*markers, extra]
    if not box and flavor == "claude":
        markers = [*markers, _CLAUDE_PROMPT_OVER_DRAFT]
    for line in rows:
        if any(p.search(line) for p in markers):
            return f"waiting at a prompt ({line.strip()[:60]})"
    for line in rows:
        if _MENU_ROW.match(line):
            return f"a menu is open ({line.strip()[:60]})"
    return None


_ANSWER_HINT = re.compile(r"(?i)\benter (?:to )?(?:confirm|continue|select|submit)\b")


def _cut_prompt(flavor: str | None, view: View) -> str | None:
    """A prompt of which a small pane shows only a part, or None. Looked for
    only where no input box shows: one part of it is enough then."""
    if len(view.rows) >= SMALL_PANE_ROWS or composer(flavor, view) is not None:
        return None
    parts = [_ANSWER_HINT, activity.UPDATE_TITLE,
             *(title for _, title, _ in (*activity.TRUST_PROMPTS, *activity.DOWNGRADE_PROMPTS))]
    if (flavor or "").lower() == "pi":
        parts.append(re.compile(r"^\s*→ "))
    for row in view.rows:
        if any(part.search(row) for part in parts):
            return f"part of a prompt is open ({row.strip()[:60]})"
    return "a dialog is open" if _dialog_open(flavor, view.rows) else None


def _without_paste(flavor: str | None, view: View, text: str) -> View:
    """The view without the rows that show `text`, just pasted: for a small
    pane, or a box that only the looser rule finds.

    Only whole blocks of rows are left out (up to a blank row, a rule or the
    screen's edge): in a prompt that quotes the message, or shares a row with
    it, some row is not from the message. Claude, agy and Codex also draw a
    message with its first row at their glyph and the others indented by two
    columns, which a prompt that the message quotes in full does not match."""
    if len(view.rows) >= SMALL_PANE_ROWS and _message_box(flavor, view) is None:
        return view
    pasted, flavor = " ".join(text.split()), (flavor or "").lower()

    def drawn_as_message(y: int) -> bool:
        row = view.rows[y]
        if flavor not in ("claude", "agy", "codex") or row.startswith("  "):
            return True
        return row.startswith(_GLYPHS[flavor]) and (_starts_box(flavor, view, y) or not _MENU_ROW.match(row))

    rows, block = list(view.rows), []
    for y in range(len(rows) + 1):
        if y < len(rows) and rows[y].strip() and not _is_rule(rows[y]):
            block.append(y)
            continue
        shown = [" ".join(re.sub(r"^\s*[❯›>]\s", "", view.rows[i].replace(_NBSP, " ")).split()) for i in block]
        if all(row in pasted for row in shown) and all(map(drawn_as_message, block)):
            for i in block:
                rows[i] = ""
        block = []
    return replace(view, rows=rows)


def busy(view: View, flavor: str | None) -> str | None:
    """Why the harness is in the middle of a turn, by its own markers on
    screen, or None. A screen can hold still during a turn."""
    flavor = (flavor or "").lower()
    box = composer(flavor, view)
    below = view.rows[box.rows[1] + 1:] if box else view.rows
    for pattern, rows in ((_BUSY_ROW.get(flavor), view.rows), (_BUSY_FOOTER.get(flavor), below)):
        if pattern and (shown := next((r for r in rows if pattern.search(r)), None)):
            return f"it is working ({shown.strip()[:60]})"
    return None


def _dialog_open(flavor: str | None, rows: list[str]) -> bool:
    from . import model_switch  # model_switch imports nodes, which imports this module

    screen = "\n".join(rows)
    return bool(model_switch.open_dialog(flavor or "", screen) or (flavor == "pi" and model_switch.pi_picker(screen)))


def _is_harness(flavor: str | None, name: str, argv: list[str]) -> bool:
    """Whether the foreground job is this agent's harness. hermes runs as
    python, so its script on the command line names it; a harness with no
    rule for its process never matches."""
    flavor = (flavor or "").lower()
    if not name or name in SHELL_COMMANDS:
        return False
    if flavor == "hermes":
        return name == "hermes" or any(a.rsplit("/", 1)[-1] == "hermes" for a in argv[:2])
    harness = harnesses.get(flavor)
    if harness is None or not (harness.pane_commands or harness.pane_command_pattern):
        return False
    return harnesses.runs_in_pane(flavor, name)


def _shell_prompt(rows: list[str], view: View) -> bool:
    if view.cursor is None:
        return False
    x, y = view.cursor
    return 0 <= y < len(rows) and bool(re.search(r"[$%#>]\s*$", rows[y][:x]))


def refusal(view: View, flavor: str | None, purpose: str, *, expect: str | None = None,
            expect_argv: list[str] | None = None) -> str | None:
    """Why input for `purpose` must not go into this pane now, or None.

    `expect`: for submit_text, the text the input box must hold.
    `expect_argv`: tokens the foreground job's command line must contain,
    in order (a resumed session's id).
    """
    if purpose not in PURPOSES:
        return f"unknown input purpose {purpose!r}"
    if purpose == "owner":
        return None
    if not view.stable:
        return "the screen kept changing while it was read"
    if view.in_mode:
        return "the pane is in copy mode"
    name = view.foreground
    if purpose == "shell_command":
        if name not in SHELL_COMMANDS:
            return f"{name or 'nothing'} is in front, not a shell"
        return None if _shell_prompt(view.rows, view) else "no shell prompt under the cursor"
    if not _is_harness(flavor, name, view.argv):
        return f"{name or 'nothing'} is in front, not the agent's {flavor or 'harness'}"
    if expect_argv and not view.argv_exact:
        return ("this machine cannot show the resumed session's exact command line, so Buzz waits for it to "
                "register; type a first message in its pane to start its first turn")
    if expect_argv and not _contains(view.argv, expect_argv):
        return f"the program in front is not the expected session ({' '.join(expect_argv)})"
    if not any(row.strip() for row in view.rows):
        return "the screen is blank"
    if purpose == "dialog":
        screen = "\n".join(view.rows)
        if prompt := (activity.trust_prompt(screen) or activity.downgrade_prompt(screen)
                      or activity.update_prompt(screen)):
            return f"waiting at {prompt}"
        return None if _dialog_open(flavor, view.rows) else "no dialog Buzz opened is on screen"
    if blocked := _blocking(flavor, view):
        return blocked
    if _survey(flavor, view) is not None:
        # A draft can be under it, unseen: a message is sent along with that, but a restart would lose it.
        return None if purpose == "message" else AGY_SURVEY
    box = _message_box(flavor, view) if purpose == "message" else composer(flavor, view)
    # Pi queues a message at work. A command waits: Pi runs some at once.
    shown = view.rows[box.rows[0] - 1:] if box else view.rows
    if ((flavor or "").lower() == "pi" and purpose != "message"
            and (busy := next((r for r in shown if _PI_BUSY.match(r)), None))):
        return f"pi is busy ({busy.strip(' ─━')}); it takes input when it is idle"
    # hermes's menus show only in its box; a resumed session's first message
    # must wait until the harness has drawn one.
    small = len(view.rows) < SMALL_PANE_ROWS and flavor != "hermes" and not expect_argv
    if cut := _cut_prompt(flavor, view):
        return cut
    if purpose == "message" and (box is not None or small):
        # Neither a small pane nor text already in the box holds a message:
        # it is typed after that text and sent with it.
        return None
    if box is None:
        if len(view.rows) < SMALL_PANE_ROWS:
            return f"pane too small to see the input box ({len(view.rows)} rows); enlarge it"
        return f"no {flavor or 'harness'} input box is under the cursor"
    if purpose == "send_now" and not _queued(flavor, view, box):
        return NOTHING_QUEUED
    if purpose == "submit_text":
        return None if box.text == (expect or "").strip() else "the input box does not hold exactly the typed text"
    if box.text:
        return ("its input box holds a draft; send or clear that first" if purpose == "send_now"
                else "its input box already holds text")
    return None


NOTHING_QUEUED = "Buzz sees no queued message on its screen, so it has probably read this"


def _queued(flavor: str | None, view: View, box: Composer) -> bool:
    """Whether the harness shows a queued message right above its input box.

    Read upwards from the box, so the same words further up, in the
    conversation, do not count."""
    send = harnesses.send_now_for_flavor(flavor)
    if send is None:
        return False
    for row in reversed(view.rows[:box.rows[0]]):
        if send.queued.search(row.rstrip()):
            return True
        if row.strip() and not _RULE.match(row) and not (send.between and send.between.search(row)):
            return False
    return False


def queued(flavor: str | None, colored: str) -> bool:
    """The same for a whole colored screen, without its cursor: under the
    queued message is the lowest input box."""
    send = harnesses.send_now_for_flavor(flavor)
    if send is None:
        return False
    colors = colored.split("\n")
    rows = [activity.strip_colors(row) for row in colors]
    if not any(send.queued.search(row.rstrip()) for row in rows):
        return False  # nearly every screen
    for y in reversed(range(len(rows))):
        view = View("", "", [], rows, colors, (0, y))
        if box := composer(flavor, view):
            return _queued(flavor, view, box)
    return False


def argv_of(pid: int | str) -> tuple[list[str], bool]:
    """A process's command line and whether its argument boundaries are exact.

    /proc keeps them (Linux). Elsewhere ps prints the arguments joined by
    spaces, which is enough to name the program but not to tell arguments
    apart."""
    try:
        raw = Path(f"/proc/{pid}/cmdline").read_bytes()
    except OSError:
        raw = None
    if raw:
        return [a.decode(errors="replace") for a in raw.rstrip(b"\0").split(b"\0")], True
    try:
        args = subprocess.run(["ps", "-o", "args=", "-p", str(pid)], capture_output=True, text=True,
                              timeout=2).stdout
    except (subprocess.SubprocessError, OSError):
        return [], False
    return args.split(), False


def _contains(argv: list[str], tokens: list[str]) -> bool:
    n = len(tokens)
    return any(argv[i:i + n] == tokens for i in range(len(argv) - n + 1))


# ---- typing and submitting ----


def typed_command(flavor: str | None, view: View, command: str) -> bool:
    """Whether the input box's first row holds exactly `command`. Only that
    row: a command list can open right under it while a slash command is typed."""
    flavor = (flavor or "").lower()
    if view.cursor is None or not 0 <= view.cursor[1] < len(view.rows):
        return False
    x, y = view.cursor
    if flavor == "pi":
        box = composer(flavor, view)
        return box is not None and bool(box.raw) and box.raw[0].strip() == command.strip()
    glyph = _GLYPHS.get(flavor)
    row = view.rows[y].replace(_NBSP, " ")
    if glyph is None or not row.startswith(glyph):
        return False
    return row[len(glyph):x].strip() == command.strip() and not _solid(view, y)[x:].strip()


class Uncertain(Exception):
    """An operation's side effect may have happened; whether it did could not
    be established. Never retry an operation that ended this way on its own:
    a message may already be in the pane, a window may already exist.

    `created` is set when the operation got far enough to know which pane it
    made (a spawn whose launch command timed out): a tmux.Created, with the
    server that made it, so the pane is never rebound to whatever tmux runs
    later.
    """

    def __init__(self, message: str, created=None):
        super().__init__(message)
        self.created = created


@dataclass
class Backend:
    """What the check needs from a terminal: tmux or Rex."""

    look: Callable[[str], tuple[View | None, str | None]]
    paste: Callable[[str, str], tuple[bool, str | None]]  # raises Uncertain once it may have landed
    press: Callable[[str, str], None]  # raises on failure


def submit(backend: Backend, pane: str, text: str, *, flavor: str | None, purpose: str,
           submit_key: str = harnesses.DEFAULT_SUBMIT_KEY, expect_argv: list[str] | None = None,
           verify: bool = True) -> tuple[bool, str | None]:
    """Paste `text` and press the submit key, only if the pane is ready.

    Returns (False, why) when nothing was typed, or a command that could not
    be submitted was removed from the input box again. Raises Uncertain once
    input may have landed and its outcome is not proven. Returns (True,
    None) when the submit is proven: for a message, the input box is empty
    and ready again with the same harness in front; for a command or a
    shell command, the key was pressed and the caller checks its result.
    """
    view, err = steady_look(backend, pane)
    if view is None:
        return False, f"cannot read the pane: {err}"
    survey = _survey(flavor, view) is not None
    if survey and (pane, view.job) in _survey_kept:
        return False, AGY_SURVEY
    why = refusal(view, flavor, purpose, expect_argv=expect_argv)
    if why and not (why == AGY_SURVEY and purpose == "command"):  # a command is pasted too
        return False, why
    # Only where a command is typed: a restart asks refusal() for an idle screen, and types nothing.
    if purpose == "command" and (flavor or "").lower() == "agy" and len(view.rows) < _AGY_COMMAND_ROWS:
        return False, (f"pane too small for agy's command list ({len(view.rows)} rows, needs {_AGY_COMMAND_ROWS}); "
                       "enlarge it")
    if purpose == "message":
        _note_changed_box(pane, flavor, view)
    job = view.job
    # A final newline would stay in the box as an empty last line (Claude,
    # Codex, Pi) and count toward Pi's collapse limit.
    text = text.rstrip("\n")
    ok, err = backend.paste(pane, text)
    if not ok:
        return False, err
    time.sleep(max(0.05, harnesses.submit_delay_for_flavor(flavor)))
    if purpose in ("shell_command", "owner"):
        backend.press(pane, submit_key)
        return True, None
    if survey and (why := _survey_stays(backend, pane, job, flavor, text)):
        raise Uncertain(f"pasted, but not submitted: {why}")
    after, err = steady_look(backend, pane)
    if after is None:
        raise Uncertain(f"pasted, then could not read the pane, so it was not submitted: {err}")
    if purpose == "command":
        why = _changed(after, job, flavor, text)
        if why is None and not typed_command(flavor, after, text):
            why = "the input box does not show exactly that"
        if why:
            if _take_back(backend, pane, job, flavor, text):
                return False, f"{text} was typed, but {why}. It was not submitted, and was removed again"
            raise Uncertain(f"{text} was typed, but {why}. It was not submitted, and may still be in the input box: "
                            "check the pane")
    elif why := _changed(after, job, flavor, text, moving=True):
        raise Uncertain(f"pasted, then {why}, so it was not submitted")
    backend.press(pane, submit_key)
    if not verify or purpose == "command":
        return True, None
    outcome = _watch(backend, pane, job, flavor, text)
    if outcome == "text":
        # The key was taken by something else (a paste still being read).
        # No prompt or menu is open, so one more press can only submit.
        backend.press(pane, submit_key)
        outcome = _watch(backend, pane, job, flavor, text)
    if outcome is None:
        return True, None
    if outcome == "text":
        raise Uncertain("pasted and submitted twice, but the input box did not clear")
    raise Uncertain(f"pasted and submitted, but {outcome}")


def _survey_stays(backend: Backend, pane: str, job: str, flavor: str | None, text: str) -> str | None:
    """None once agy's feedback question has made way for the input box with
    `text` in it, or why no key may follow: Enter would go to the question."""
    deadline = time.monotonic() + SURVEY_CLOSE
    while True:
        view, err = steady_look(backend, pane)
        if view is None:
            return f"the pane could not be read ({err})"
        if view.job != job:
            return "the program in front changed"
        box = _message_box(flavor, view)
        if box is not None and _shows(box, text):
            return None
        if time.monotonic() >= deadline:
            if _survey(flavor, view) is None:
                return "its input box does not show the text"
            _survey_kept.add((pane, job))
            return AGY_SURVEY
        time.sleep(POLL)


def _shows(box: Composer, text: str) -> bool:
    """Whether agy's box holds the pasted `text`: after a draft, cut at the
    end by the box, scrolled to its end in a high box, or as its short sign for a long paste."""
    shown, pasted = "".join(box.text.split()), "".join(text.split())
    if not shown:
        return False
    return (shown.endswith(pasted) or pasted.startswith(shown) or bool(_AGY_PASTED.search(box.text))
            or (box.rows[1] - box.rows[0] >= 5 and pasted.endswith(shown)))


def _take_back(backend: Backend, pane: str, job: str, flavor: str | None, command: str) -> bool:
    """Delete `command`, typed but not submitted, from the input box; whether it is gone.

    From its start, one character at a time, each only while the box holds
    exactly what is left of it: text that someone else types meanwhile goes in
    front of the cursor, so it is never deleted, and it stops this. Without
    its "/" the harness also closes its command list, which can push the box
    off a small pane."""
    for key, gone in [("Home", 0), *(("DC", i) for i in range(len(command))), (None, len(command))]:
        deadline = time.monotonic() + TAKE_BACK_STEP
        while True:
            view, _ = steady_look(backend, pane)
            if (view is None or view.job != job or view.in_mode
                    or not _is_harness(flavor, view.foreground, view.argv)):
                return False
            box = composer(flavor, view)
            if view.stable and box is not None and box.text == command[gone:].strip():
                break
            if time.monotonic() >= deadline:
                return False
            time.sleep(POLL / 2)
        if key:
            try:
                backend.press(pane, key)
            except Uncertain:
                return False
    return True


# A look while the program redraws (the cursor moves between reads) is
# taken again, this many times, POLL apart.
STEADY_TRIES = 10


def steady_look(backend: Backend, pane: str) -> tuple[View | None, str | None]:
    """A look taken while the screen held still, or the last one tried."""
    view, err = backend.look(pane)
    for _ in range(STEADY_TRIES):
        if view is None or view.stable:
            break
        time.sleep(POLL)
        view, err = backend.look(pane)
    return view, err


def _changed(view: View, job: str, flavor: str | None, text: str, *, moving: bool = False) -> str | None:
    """Why a press must not follow, or None. `moving`: a screen that keeps
    changing (an agent at work) is no reason. `text`: what was pasted."""
    if view.job != job:
        return "the program in front changed"
    if not view.stable and not moving:
        return "the screen kept changing"
    if view.in_mode:
        return "the pane is in copy mode"
    if not _is_harness(flavor, view.foreground, view.argv):
        return f"{view.foreground or 'nothing'} came to the front"
    if composer(flavor, view) is None:
        view = _without_paste(flavor, view, text)
    return _blocking(flavor, view) or _cut_prompt(flavor, view)


def _watch(backend: Backend, pane: str, job: str, flavor: str | None, text: str) -> str | None:
    """None once the message left the input box (or the pane is too small to
    show the box), "text" while the box still holds some, or what went wrong."""
    deadline = time.monotonic() + SUBMIT_VERIFY_DELAY
    while True:
        time.sleep(POLL)
        view, err = backend.look(pane)
        if view is None:
            return f"the pane could not be read ({err})"
        late = time.monotonic() >= deadline
        if view.job == job and not view.stable and not late:
            continue  # still redrawing
        if why := _changed(view, job, flavor, text, moving=True):
            return why
        box = _message_box(flavor, view)
        if box is not None and not box.text:
            return None
        if late:
            return "text" if box is not None else None


def check_key(backend: Backend, pane: str, *, flavor: str | None, purpose: str, expect: str | None = None,
              ) -> str | None:
    """Why a key (or literal text, for composer_text) must not go in now, or None."""
    view, err = steady_look(backend, pane)
    if view is None:
        return f"cannot read the pane: {err}"
    return refusal(view, flavor, purpose, expect=expect)
