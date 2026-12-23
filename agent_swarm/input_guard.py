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
  message        a Buzz message: an empty input box, no menu or prompt.
  command        a slash command typed and submitted (/model, /compact):
                 as message; its caller checks the command's own result.
  composer_text  text typed without submitting (Pi's /thinking): as message.
  submit_text    Enter for text Buzz typed: the input box holds exactly it.
  dialog         a key inside a harness dialog Buzz opened (the model
                 picker, its confirmation, the effort slider, Pi's picker).
  shell_command  agy's resume after Buzz quit it: a shell in front.
  owner          the owner typing from the dashboard: no screen rule.
"""

from __future__ import annotations

import os
import re
import subprocess
import time
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from . import activity, harnesses

PURPOSES = ("message", "command", "composer_text", "submit_text", "dialog", "shell_command", "owner")
_COMPOSER_PURPOSES = ("message", "command", "composer_text")

SHELL_COMMANDS = frozenset({"bash", "zsh", "sh", "fish", "dash", "ksh", "tcsh", "csh", "login", "-bash", "-zsh"})

# How long the outcome of a submit is watched for.
SUBMIT_VERIFY_DELAY = float(os.environ.get("AGENT_SWARM_SUBMIT_VERIFY_DELAY", "1.5"))
POLL = 0.1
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
# Pi at work draws its spinner and "Working" into the rule above its box.
_PI_BUSY = re.compile(r"^[─━]{2,}\s.*\bWorking\b.*[─━]{2,}\s*$")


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
        codes = [c for c in re.split("[;:]", m.group(1)) if c != ""] or ["0"]
        i = 0
        while i < len(codes):
            code = codes[i]
            if code == "0":
                dim = grey = False
            elif code == "2":
                dim = True
            elif code == "22":
                dim = False
            elif code in ("90", "37"):
                grey = code == "90"
            elif code == "39" or (code.isdigit() and 30 <= int(code) <= 36):
                grey = False
            elif code in ("48", "58") and i + 1 < len(codes):
                # A background or underline color: its numbers are not styles
                # (the 2 in 48;2;R;G;B is not "dim").
                i += {"5": 2, "2": 4}.get(codes[i + 1], 0)
            elif code == "38" and i + 2 < len(codes) and codes[i + 1] == "5":
                n = int(codes[i + 2]) if codes[i + 2].isdigit() else 0
                grey = n == 8 or 240 <= n <= 248
                i += 2
            elif code == "38" and i + 4 < len(codes) and codes[i + 1] == "2":
                rgb = [int(c) if c.isdigit() else 0 for c in codes[i + 2:i + 5]]
                grey = max(rgb) - min(rgb) < 16 and 90 <= sum(rgb) / 3 <= 160
                i += 4
            i += 1
    out += [(c, dim or grey) for c in re.sub(r"\x1b[^m]*m?", "", colored[at:])]
    return out


def _solid(view: View, y: int) -> str:
    """Row y without faint characters (placeholders)."""
    if y < len(view.colored):
        chars = _visible(view.colored[y])
        if "".join(c for c, _ in chars).rstrip() == view.rows[y].rstrip():
            return "".join(c for c, faint in chars if not faint)
    return view.rows[y]


def composer(flavor: str | None, view: View) -> Composer | None:
    """The input box holding the cursor, or None when none is recognised.

    Claude Code, agy and hermes draw the box between two rules, its first
    row starting with their prompt glyph; hermes's sits under its status bar. Pi draws it between two rules with no
    glyph and hides the terminal cursor. Codex starts it with "›" and ends it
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
        top = next((i for i in range(y - 1, max(-1, y - 40), -1) if _is_rule(rows[i])), None)
        bottom = next((i for i in range(y + 1, min(len(rows), y + 40)) if _is_rule(rows[i])), None)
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
            if bottom + 1 >= len(rows) or not rows[bottom + 1].strip():
                return None
            text = "\n".join(line.rstrip() for line in body)
        else:
            glyph = _GLYPHS[flavor]
            # The glyph is checked on the plain row: Claude Code greys it
            # during a turn, which reads as faint in the colored row.
            if not rows[top + 1].startswith(glyph):
                return None
            first = body[0].replace(_NBSP, " ")
            body[0] = first[len(glyph):] if first.startswith(glyph) else first
            text = "\n".join(line.replace(_NBSP, " ").rstrip() for line in body)
        return Composer(text.strip(), (top + 1, bottom - 1), body)
    if flavor == "codex":
        glyph = _GLYPHS["codex"]
        start = next((i for i in range(y, max(-1, y - 40), -1) if rows[i].startswith(glyph)), None)
        if start is None or start == 0:
            return None
        if _is_rule(rows[start - 1]):
            # Newer Codex: the box sits between two rules.
            end = next((i for i in range(y + 1, min(len(rows), y + 40)) if _is_rule(rows[i])), None)
            if end is None or any(_is_rule(rows[i]) for i in range(start, y + 1)):
                return None
            end -= 1
        elif not rows[start - 1].strip():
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
        if not start <= y <= end:
            return None
        body = [_solid(view, i) for i in range(start, end + 1)]
        body[0] = body[0][len(glyph):]
        return Composer("\n".join(line.rstrip() for line in body).strip(), (start, end), body)
    return None


def _blocking(flavor: str | None, rows: list[str]) -> str | None:
    """A prompt or menu on screen that a typed Enter would answer."""
    screen = "\n".join(rows)
    if found := activity.trust_prompt(screen):
        return f"waiting at {found}"
    if found := activity.downgrade_prompt(screen):
        return f"waiting at {found}"
    if found := activity.update_prompt(screen):
        return f"waiting at {found}"
    patterns = activity.ATTENTION_PATTERNS.get((flavor or "generic").lower(), activity.ATTENTION_PATTERNS["generic"])
    for line in rows:
        if any(p.search(line) for p in patterns["markers"]):
            return f"waiting at a prompt ({line.strip()[:60]})"
    for line in rows:
        if _MENU_ROW.match(line):
            return f"a menu is open ({line.strip()[:60]})"
    return None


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
    if blocked := _blocking(flavor, view.rows):
        return blocked
    if (flavor or "").lower() == "pi" and (busy := next((r for r in view.rows if _PI_BUSY.match(r)), None)):
        return f"pi is busy ({busy.strip(' ─━')}); it takes input when it is idle"
    box = composer(flavor, view)
    if box is None:
        if len(view.rows) < SMALL_PANE_ROWS:
            return f"pane too small to see the input box ({len(view.rows)} rows); enlarge it"
        return f"no {flavor or 'harness'} input box is under the cursor"
    if purpose == "submit_text":
        return None if box.text == (expect or "").strip() else "the input box does not hold exactly the typed text"
    if box.text:
        return "its input box already holds text"
    return None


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


# ---- proof that a paste landed in the box, and that it was submitted ----



# Long pastes collapse into a placeholder, one form per harness (measured on
# Claude Code 2.1, Codex, agy and Pi). Each names the paste's size:
# "lines" its newlines (Claude) or its lines (agy, Pi), "chars" its characters.
_PASTED = {
    "claude": re.compile(r"\[Pasted text #\d+(?: \+(?P<newlines>\d+) lines?)?\]"),
    "codex": re.compile(r"\[Pasted Content (?P<chars>\d+) chars\]"),
    "agy": re.compile(r"\[Pasted text #\d+ (?:\+(?P<lines>\d+) lines|(?P<chars>\d+) chars)\]"),
    "pi": re.compile(r"\[paste #\d+ (?:\+(?P<lines>\d+) lines|(?P<chars>\d+) chars)\]"),
}


# Claude shows a text itself up to these limits (in a pane of 11 rows it
# collapses a text of 2 newlines too).
CLAUDE_INLINE_CHARS = 800
CLAUDE_INLINE_NEWLINES = 2


def holds_literal(box: Composer, text: str) -> bool:
    """Whether the box shows `text` itself (wrapped), not a placeholder."""
    return re.sub(r"\s+", "", box.text) == re.sub(r"\s+", "", text)


def holds_pasted(flavor: str | None, box: Composer, text: str) -> bool:
    """Whether the input box, empty before the paste, holds exactly `text`.

    The box shows the text itself, wrapped, so it is compared with all
    whitespace removed; or a placeholder that names the paste's size.
    """
    shown = box.text.strip()
    if (pattern := _PASTED.get((flavor or "").lower())) and (m := pattern.fullmatch(shown)):
        size = m.groupdict()
        if "newlines" in size:
            # Claude names every newline ("+1 line", "+2 lines"), so no
            # count means a long text on one line.
            if size["newlines"] is None:
                return len(text) > CLAUDE_INLINE_CHARS and "\n" not in text
            return int(size["newlines"]) == text.count("\n")
        if size.get("lines") is not None:
            return int(size["lines"]) == len(text.split("\n"))
        return int(size["chars"]) == len(text)
    return holds_literal(box, text)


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

    Returns (False, why) when nothing was typed. Raises Uncertain once
    input may have landed and its outcome is not proven. Returns (True,
    None) when the submit is proven: for a message, the input box is empty
    and ready again with the same harness in front; for a command or a
    shell command, the key was pressed and the caller checks its result.
    """
    view, err = steady_look(backend, pane)
    if view is None:
        return False, f"cannot read the pane: {err}"
    if why := refusal(view, flavor, purpose, expect_argv=expect_argv):
        return False, why
    job = view.job
    # A final newline would stay in the box as an empty last line (Claude,
    # Codex, Pi) and count toward Pi's collapse limit.
    text = text.rstrip("\n")
    if purpose == "message" and (why := _too_small_for(view, flavor, text)):
        return False, why
    ok, err = backend.paste(pane, text)
    if not ok:
        return False, err
    time.sleep(max(0.05, harnesses.submit_delay_for_flavor(flavor)))
    if purpose in ("shell_command", "owner"):
        backend.press(pane, submit_key)
        return True, None
    after, err = steady_look(backend, pane)
    if after is None:
        raise Uncertain(f"pasted, then could not read the pane, so it was not submitted: {err}")
    if why := _changed(after, job, flavor):
        raise Uncertain(f"pasted, then {why}, so it was not submitted")
    shown = typed_command(flavor, after, text) if purpose == "command" else (
        (box := composer(flavor, after)) is not None and holds_pasted(flavor, box, text))
    if not shown:
        raise Uncertain("pasted, but the input box does not show the text, so it was not submitted")
    backend.press(pane, submit_key)
    if not verify or purpose == "command":
        return True, None
    outcome = _watch(backend, pane, job, flavor, text)
    if outcome == "cleared":
        return True, None
    if outcome == "ours":
        # The key was taken by something else (a paste still being read):
        # the box still shows exactly our text itself, in no copy mode, and
        # nothing else is open, so one more press can only submit it.
        backend.press(pane, submit_key)
        if _watch(backend, pane, job, flavor, text) == "cleared":
            return True, None
        raise Uncertain("pasted and submitted twice, but the input box did not clear")
    raise Uncertain(f"pasted and submitted, but {outcome}")


# Past these sizes each harness shows a paste as one placeholder row
# (measured; see _PASTED): (characters, newlines).
_COLLAPSE = {"claude": (800, 2), "codex": (1000, None), "agy": (1000, 14), "pi": (1000, 9)}


def cell_width(ch: str) -> int:
    """Terminal cells one character takes: 2 for East Asian wide and full
    width, 0 for combining marks and other zero-width characters, else 1."""
    if unicodedata.combining(ch) or unicodedata.category(ch) in ("Mn", "Me", "Cf") or ch == "\u200b":
        return 0
    return 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1


def wrapped_rows(line: str, width: int) -> int:
    """Screen rows one line takes at `width` cells. A wide character that
    does not fit at the end of a row moves whole to the next one."""
    rows, col = 1, 0
    for ch in line:
        w = cell_width(ch)
        if col + w > width:
            rows, col = rows + 1, 0
        col += w
    return rows


def _rows_for(flavor: str | None, text: str, width: int) -> int:
    """How many rows the box needs to show `text` after a paste. Whether the
    harness collapses the paste goes by its own limits (in characters and
    newlines); the rows it would take go by terminal cells."""
    chars, newlines = _COLLAPSE.get((flavor or "").lower(), (None, None))
    if (chars is not None and len(text) > chars) or (newlines is not None and text.count("\n") > newlines):
        return 1
    usable = max(1, width - 2)  # the glyph or indent before each row
    return sum(wrapped_rows(line, usable) for line in text.split("\n"))


def _too_small_for(view: View, flavor: str | None, text: str) -> str | None:
    """Why the pane cannot show the whole pasted text in its box, or None.
    The box grows up the screen; the rows from its top down stay."""
    box = composer(flavor, view)
    if box is None:
        return None
    width = view.width or max((sum(cell_width(c) for c in r) for r in view.rows), default=80)
    kept = len(view.rows) - box.rows[0] - (box.rows[1] - box.rows[0] + 1)  # rows below the box
    need = 1 + _rows_for(flavor, text, width) + kept  # with the rule or row above the box
    if need > len(view.rows):
        return (f"pane too small to see the whole message ({len(view.rows)} rows, it needs {need}); "
                "enlarge it")
    return None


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


def _changed(view: View, job: str, flavor: str | None) -> str | None:
    if view.job != job:
        return "the program in front changed"
    if not view.stable:
        return "the screen kept changing"
    if view.in_mode:
        return "the pane is in copy mode"
    if not _is_harness(flavor, view.foreground, view.argv):
        return f"{view.foreground or 'nothing'} came to the front"
    if blocked := _blocking(flavor, view.rows):
        return blocked
    return None


def _watch(backend: Backend, pane: str, job: str, flavor: str | None, text: str) -> str:
    """'cleared', 'ours' (the box still holds exactly our text), or what went wrong."""
    deadline = time.monotonic() + SUBMIT_VERIFY_DELAY
    last = "the input box did not clear"
    while True:
        time.sleep(POLL)
        view, err = backend.look(pane)
        if view is None:
            return f"the pane could not be read ({err})"
        if view.job == job and not view.stable and time.monotonic() < deadline:
            continue  # still redrawing
        if why := _changed(view, job, flavor):
            return why
        box = composer(flavor, view)
        if box is not None and not box.text:
            return "cleared"
        if box is not None and holds_literal(box, text):
            last = "ours"  # a placeholder alone never justifies another Enter
        else:
            last = "the input box holds other text"
        if time.monotonic() >= deadline:
            return last


def check_key(backend: Backend, pane: str, *, flavor: str | None, purpose: str, expect: str | None = None,
              ) -> str | None:
    """Why a key (or literal text, for composer_text) must not go in now, or None."""
    view, err = steady_look(backend, pane)
    if view is None:
        return f"cannot read the pane: {err}"
    return refusal(view, flavor, purpose, expect=expect)
