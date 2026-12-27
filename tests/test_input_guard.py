"""The input check that runs before Buzz types into a pane (input_guard).

Screens are built from captures of the real harnesses: Claude Code 2.1,
Codex, agy, Pi and hermes, each at rest, with a draft, busy and in a menu.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from agent_swarm import activity, input_guard as ig

RULE = "─" * 60


def view(rows, cursor, *, fg="claude", argv=None, job="1", colored=None, stable=True, in_mode=False,
         argv_exact=True):
    return ig.View(foreground=fg, job=job, argv=argv or [fg], rows=list(rows),
                   colored=list(colored if colored is not None else rows), cursor=cursor, stable=stable,
                   in_mode=in_mode, argv_exact=argv_exact)


def claude(box="", *, above=("● done",), below=("  ? for shortcuts",), x=None):
    rows = [*above, RULE, f"❯\xa0{box}", RULE, *below]
    return rows, (x if x is not None else 2 + len(box), len(above) + 1)


def hermes(box="", *, status=" ⚕ hermes · ⏲ 0s", prompt="❯ ", below=("",)):
    rows = ["hello", status, RULE, f"{prompt}{box}", RULE, *below]
    return rows, (len(prompt) + len(box), 3)


# ---- what may receive a message ----

def test_an_empty_claude_box_takes_a_message():
    rows, cursor = claude()
    assert ig.refusal(view(rows, cursor), "claude", "message") is None


@pytest.mark.parametrize("case, make, why", [
    ("draft", lambda: view(*claude("half a thought")), "already holds text"),
    ("text after the cursor", lambda: view(*claude("draft", x=2)), "already holds text"),
    ("multi-line draft", lambda: view([RULE, "❯\xa0", "second line", RULE, "  ? for shortcuts"], (2, 1)),
     "already holds text"),
    ("approval menu", lambda: view(["Do you want to proceed?", "❯ 1. Yes", "  2. No"], (2, 1)), "❯ 1. Yes"),
    ("vim in front", lambda: view(*claude(), fg="vim"), "vim is in front"),
    ("bash in front", lambda: view(*claude(), fg="bash"), "bash is in front"),
    ("whitespace-only screen", lambda: view(["   ", "", "  "], (0, 0)), "blank"),
    ("screen moving under the read", lambda: view(*claude(), stable=False), "kept changing"),
    ("cursor outside any box", lambda: view(["● done", RULE, "❯\xa0", RULE, *[""] * 8], (0, 0)),
     "no claude input box"),
    ("home-folder trust prompt", lambda: view(
        [" Trust this folder?", " /home/user", " ❯ No, exit", "   Yes, I trust this folder"], (0, 2)),
     "trust"),
])
def test_claude_refuses_anything_but_an_empty_ready_box(case, make, why):
    assert why in (ig.refusal(make(), "claude", "command") or ""), case


# Captured from a working Claude Code 2.1.355: during a turn it greys the glyph.
WORKING_CLAUDE = [
    ("✽ Stewing… (1h 21m 49s · ↓ 25.7k tokens)",
     "\x1b[38;5;174m✽ \x1b[38;5;180mStewing…\x1b[38;5;174m \x1b[38;5;248m(1h 21m 49s · ↓ 25.7k tokens)\x1b[39m"),
    ("", ""),
    ("─" * 110, "\x1b[38;5;244m" + "─" * 110),
    ("❯\xa0", "\x1b[38;5;248m❯\xa0\x1b[39m"),
    ("─" * 110, "\x1b[38;5;244m" + "─" * 110),
    ("  /work  [Opus 5.5 | ctx:43% | wk:91%]", "  \x1b[36m/work  \x1b[38;5;248m[Opus 5.5 | ctx:43% | wk:91%]\x1b[39m"),
    ("  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt",
     "\x1b[2m  \x1b[0m\x1b[38;5;220m⏵⏵ auto mode on \x1b[38;5;248m(shift+tab to cycle)\x1b[39m \x1b[38;5;248m· esc to interrupt\x1b[39m"),
]


def test_a_working_claude_takes_a_message_into_its_empty_box():
    above = [("● done", "● done")] * 6
    rows, colored = zip(*above, *WORKING_CLAUDE)
    assert ig.refusal(view(rows, (2, 9), colored=colored), "claude", "command") is None
    # With a message queued for the turn's end, a faint hint fills the box.
    queued, hinted = list(rows), list(colored)
    queued[9] = "❯\xa0Press up to edit queued messages"
    hinted[9] = "\x1b[38;5;248m❯\xa0\x1b[2m\x1b[39mPress up to edit queued messages\x1b[0m"
    assert ig.refusal(view(queued, (2, 9), colored=hinted), "claude", "command") is None
    drafted = list(rows)
    drafted[9] = "❯\xa0half a thought"
    painted = list(colored)
    painted[9] = "\x1b[38;5;248m❯\xa0\x1b[39mhalf a thought"
    assert ig.refusal(view(drafted, (16, 9), colored=painted), "claude", "command") == "its input box already holds text"


def test_a_harness_with_no_rule_for_its_process_never_takes_input():
    rows, cursor = claude()
    assert "is in front, not the agent's" in ig.refusal(view(rows, cursor, fg="claude"), "nosuch", "message")


def test_claude_code_in_a_rex_block_is_named_claude_exe():
    rows, cursor = claude()
    assert ig.refusal(view(rows, cursor, fg="claude.exe"), "claude", "message") is None


def test_codex_placeholder_is_empty_but_a_real_draft_is_not():
    faint = "\x1b[2mAsk Codex to do anything\x1b[0m"
    rows = ["• ready", "", "› Ask Codex to do anything", "", "  gpt-6 · 100% left"]
    colored = ["• ready", "", f"› {faint}", "", "  gpt-6 · 100% left"]
    assert ig.refusal(view(rows, (2, 2), fg="codex", colored=colored), "codex", "command") is None
    assert "already holds text" in ig.refusal(view(rows, (2, 2), fg="codex"), "codex", "command")


CODEX_FAINT = "› \x1b[2mAsk Codex to do anything\x1b[0m"
CODEX_FOOTER = ["  GPT-6.3 medium · ~/work · Context 53% used", "  ← for agents · ? for shortcuts"]


BACKGROUNDS = ["48;2;65;69;76", "48;2;2;2;2", "48;5;2", "48:2::65:69:76", "58;2;65;69;76"]


@pytest.mark.parametrize("bg", BACKGROUNDS)
def test_a_background_color_does_not_make_text_faint(bg):
    # Codex fills its box with a background color. The 2 in it is not "dim":
    # read that way, a draft looked like an empty box.
    def look(text, style=""):
        rows = ["done", "", f"› {text}", "", "  gpt-6 medium · ~/work", "  ? for shortcuts"]
        row = f"\x1b[{bg}m\x1b[1m›\x1b[0m\x1b[{bg}m {style}{text}\x1b[0m"
        return view(rows, (2, 2), fg="codex", colored=["done", "", row, "", *rows[4:]])

    assert ig.composer("codex", look("PRIVATE DRAFT")).text == "PRIVATE DRAFT"
    assert "already holds text" in ig.refusal(look("PRIVATE DRAFT"), "codex", "command")
    assert ig.refusal(look("Ask Codex to do anything", "\x1b[2m"), "codex", "command") is None


# The input box and footer of each harness as `tmux capture-pane -e` gave them
# (2026-12-23), codes unchanged. The texts are made up and rules are shorter.
# web/test/ansi.test.js reads them too.
RECORDED = json.loads((Path(__file__).parent / "fixtures" / "screens" / "input-boxes.json").read_text(encoding="utf-8"))


def recorded(screen, old="", new=""):
    """A recorded screen; `new` replaces the codes or text `old` in it."""
    colored = [row.replace(old, new) if old else row for row in screen["rows"]]
    return view([activity.strip_colors(row).rstrip() for row in colored], tuple(screen["cursor"]),
                fg=screen["flavor"], colored=colored)


@pytest.mark.parametrize("screen", RECORDED, ids=lambda screen: screen["name"])
def test_a_recorded_box_is_read_as_it_looks(screen):
    look = recorded(screen)
    assert ig.composer(screen["flavor"], look).text == screen["holds"]
    refusal = ig.refusal(look, screen["flavor"], "command")
    assert refusal == ("its input box already holds text" if screen["holds"] else None)


# Codes that end in or hold a 2 or 90 without making text faint. The first
# three are as tmux 3.4 writes them (a double underline sent as 21 becomes
# 4:2); it writes a color with a color-space id without the id.
NOT_FAINT = ["\x1b[4:2m", "\x1b[90m\x1b[91m", "\x1b[90m\x1b[97m", "\x1b[21m", "\x1b[90;94m",
             "\x1b[48:2:0:9:9:2m", "\x1b[58:2:0:9:9:2m", "\x1b[38:2:0:9:9:2m", "\x1b[38:2:0:200:200:90m"]


@pytest.mark.parametrize("code", NOT_FAINT)
@pytest.mark.parametrize("screen", [s for s in RECORDED if s["holds"]], ids=lambda screen: screen["name"])
def test_no_other_code_makes_a_draft_look_empty(screen, code):
    first = screen["holds"].split("\n")[0]
    look = recorded(screen, first, code + first)
    assert ig.composer(screen["flavor"], look).text == screen["holds"]


@pytest.mark.parametrize("code", ["2", "4:2;2", "90", "91;90", "38;5;244", "38:5:244", "38;2;120;120;120",
                                  "38:2::120:120:120", "38:2:0:120:120:120"])
def test_faint_text_is_a_placeholder_however_it_is_written(code):
    screen = next(s for s in RECORDED if s["name"] == "claude, a suggested prompt")
    assert ig.composer("claude", recorded(screen, "\x1b[2m", f"\x1b[{code}m")).text == ""


def codex(box_rows, *, rules):
    """A Codex screen; `box_rows` are the box's rows, the first one with its "›"."""
    edge = RULE if rules else ""
    rows = ["• ready", edge, *box_rows, edge, *CODEX_FOOTER]
    colored = [CODEX_FAINT if r == "› Ask Codex to do anything" else r for r in rows]
    return rows, colored


@pytest.mark.parametrize("rules", [True, False], ids=["between rules (0.177)", "blank rows (older)"])
def test_codex_takes_a_message_in_either_layout(rules):
    rows, colored = codex(["› Ask Codex to do anything"], rules=rules)
    assert ig.refusal(view(rows, (2, 2), fg="codex", colored=colored), "codex", "message") is None
    # The whole screen, blank rows at the bottom too, as tmux gives it.
    taller = rows + ["", ""]
    assert ig.refusal(view(taller, (2, 2), fg="codex", colored=colored + ["", ""]), "codex", "message") is None


@pytest.mark.parametrize("rules", [True, False], ids=["between rules (0.177)", "blank rows (older)"])
def test_a_codex_draft_with_a_blank_line_is_not_empty(rules):
    rows, colored = codex(["› ", "", "  PRIVATE DRAFT"], rules=rules)
    assert "already holds text" in ig.refusal(view(rows, (2, 2), fg="codex", colored=colored), "codex", "command")


# Pi 1.6.0 and 1.10.0 in the middle of something, as `tmux capture-pane -e` gave them.
PI_WORKING = json.loads((Path(__file__).parent / "fixtures" / "screens" / "pi-working.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("screen", PI_WORKING, ids=lambda screen: screen["case"])
def test_a_pi_at_work_takes_a_message_and_no_command(screen):
    look = recorded(screen)
    for purpose in ("message", "command"):
        why = ig.refusal(look, "pi", purpose)
        assert why is None if screen[purpose] is None else screen[purpose] in why, purpose
    box = ig.composer("pi", look)
    assert (box.text if box else None) == (None if "no pi" in (screen["message"] or "") else screen.get("holds", ""))
    # A restart does not take it for idle.
    assert (ig.busy(look, "pi") is not None) == ("at work" in screen["case"] and box is not None
                                                 or screen["case"] in ("compacting", "retrying"))


def test_a_message_typed_into_a_working_pi_is_proven_sent():
    look = recorded(PI_WORKING[0])
    y = look.cursor[1]
    typed = ig.replace(look, rows=[*look.rows[:y], "hello", *look.rows[y + 1:]],
                       colored=[*look.colored[:y], "hello", *look.colored[y + 1:]], cursor=(5, y))
    pane = FakePane([look, typed, look])
    assert submit(pane, "hello", flavor="pi") == (True, None)
    assert pane.pasted == ["hello"] and len(pane.pressed) == 1


def test_pi_box_sits_between_rules_above_its_footer():
    rows = ["hello", RULE, "", RULE, "/work/agents", "↑1k ↓2k"]
    assert ig.refusal(view(rows, (0, 2), fg="pi"), "pi", "command") is None
    rows[2] = "draft"
    assert "already holds text" in ig.refusal(view(rows, (5, 2), fg="pi"), "pi", "command")


HERMES_ARGV = ["/opt/hermes/venv/bin/python3", "/opt/hermes/bin/hermes", "--yolo"]


def test_hermes_runs_as_python_and_is_known_by_its_script():
    rows, cursor = hermes()
    assert ig.refusal(view(rows, cursor, fg="python3", argv=HERMES_ARGV), "hermes", "message") is None
    # Any other program in front is not hermes, even though hermes has no process name.
    assert "vim is in front" in ig.refusal(view(rows, cursor, fg="vim", argv=["vim"]), "hermes", "message")


@pytest.mark.parametrize("case, kwargs", [
    ("busy", {"status": " ⚕ hermes · ⏱ 4s", "prompt": "⚕ ❯ "}),
    ("selection menu", {"prompt": "? ❯ "}),
    ("approval", {"prompt": "⚠ ❯ "}),
    ("menu under the box", {"below": ("  /new  start over",)}),
])
def test_hermes_refuses_busy_and_menus(case, kwargs):
    rows, cursor = hermes(**kwargs)
    assert ig.refusal(view(rows, cursor, fg="python3", argv=HERMES_ARGV), "hermes", "message"), case


def test_hermes_startup_screen_is_refused():
    assert ig.refusal(view(["", "", ""], (0, 0), fg="python3", argv=HERMES_ARGV), "hermes", "message")


def test_a_resume_is_proved_by_the_session_on_the_command_line():
    rows = ["● hi", RULE, ">", RULE, "? for shortcuts"]
    good = view(rows, (2, 2), fg="agy", argv=["agy", "--resume", "s-1"])
    assert ig.refusal(good, "agy", "message", expect_argv=["--resume", "s-1"]) is None
    other = view(rows, (2, 2), fg="agy", argv=["agy", "--resume", "s-2"])
    assert "expected session" in ig.refusal(other, "agy", "message", expect_argv=["--resume", "s-1"])


def test_a_resume_needs_the_exact_argument_boundaries():
    rows = ["● hi", RULE, ">", RULE, "? for shortcuts"]
    # One argument that only reads like the resume flag, as from `agy -i "--resume s-1"`.
    quoted = view(rows, (2, 2), fg="agy", argv=["agy", "-i", "--resume s-1"])
    assert "expected session" in ig.refusal(quoted, "agy", "message", expect_argv=["--resume", "s-1"])
    joined = view(rows, (2, 2), fg="agy", argv=["agy", "--resume", "s-1"], argv_exact=False)
    assert "type a first message in its pane" in ig.refusal(joined, "agy", "message", expect_argv=["--resume", "s-1"])


def test_argv_of_keeps_argument_boundaries():
    import subprocess
    import sys
    from pathlib import Path

    if not Path("/proc/self/cmdline").exists():
        pytest.skip("no /proc on this machine")
    command = [sys.executable, "-c", "import time; print('up', flush=True); time.sleep(60)", "two words"]
    proc = subprocess.Popen(command, stdout=subprocess.PIPE, text=True)
    try:
        # Until it runs, its command line can read as empty or as its parent's.
        assert proc.stdout.readline() == "up\n"
        assert ig.argv_of(proc.pid) == (command, True)
    finally:
        proc.kill()
        proc.communicate()


def test_a_shell_command_needs_a_shell_prompt():
    assert ig.refusal(view(["$ "], (2, 0), fg="bash"), "agy", "shell_command") is None
    assert "not a shell" in ig.refusal(view(*claude()), "agy", "shell_command")
    assert "no shell prompt" in ig.refusal(view(["Password:"], (0, 0), fg="bash"), "agy", "shell_command")


def test_submit_text_needs_exactly_the_typed_text():
    rows, cursor = claude("/thinking high")
    assert ig.refusal(view(rows, cursor), "claude", "submit_text", expect="/thinking high") is None
    rows, cursor = claude("/thinking high and more")
    assert ig.refusal(view(rows, cursor), "claude", "submit_text", expect="/thinking high")


def test_the_owner_types_whatever_is_on_screen():
    assert ig.refusal(view(["Trust this folder?"], None, fg="bash"), "claude", "owner") is None


# ---- pasting and submitting ----

class FakePane:
    """A Backend whose screens follow what was pasted and pressed."""

    def __init__(self, screens):
        self.screens = list(screens)  # each call to look takes the next; the last repeats
        self.pasted, self.pressed = [], []

    def look(self, pane):
        shown = self.screens.pop(0) if len(self.screens) > 1 else self.screens[0]
        return (shown, None) if isinstance(shown, ig.View) else (None, shown)

    def paste(self, pane, text):
        self.pasted.append(text)
        return True, None

    def press(self, pane, key):
        self.pressed.append(key)

    def backend(self):
        return ig.Backend(look=self.look, paste=self.paste, press=self.press)


@pytest.fixture(autouse=True)
def fast(monkeypatch):
    monkeypatch.setattr(ig, "TAKE_BACK_STEP", 0.02)
    monkeypatch.setattr(ig.time, "sleep", lambda s: None)
    monkeypatch.setattr(ig, "SUBMIT_VERIFY_DELAY", 0.0)
    monkeypatch.setattr(ig, "_survey_kept", set())


def submit(pane, text="hello", purpose="message", flavor="claude"):
    return ig.submit(pane.backend(), "%1", text, flavor=flavor, purpose=purpose)


def test_a_message_is_submitted_once_the_box_shows_it_and_then_clears():
    pane = FakePane([view(*claude()), view(*claude("hello")), view(*claude())])
    assert submit(pane) == (True, None)
    assert pane.pasted == ["hello"] and pane.pressed == ["C-m"]


REMINDER = ('[agent-msg from owner] Reply via `buzz send --to owner --message "..."` so it appears on the '
            'dashboard.\n\nhello')


def test_a_refused_screen_types_nothing():
    pane = FakePane([view(*claude(), fg="bash")])
    ok, why = submit(pane)
    assert not ok and "bash" in why and pane.pasted == [] and pane.pressed == []


def test_a_trailing_newline_is_not_pasted():
    pane = FakePane([view(*claude()), view(*claude("hello")), view(*claude())])
    submit(pane, "hello\n\n")
    assert pane.pasted == ["hello"]


@pytest.mark.parametrize("case, after", [
    ("prompt after the paste", view(["Trust this folder?", " ❯ No, exit", "   Yes, I trust this folder"], (0, 1))),
    ("shell after the paste", view(*claude("hello"), fg="bash", job="2")),
    ("capture failed after the paste", "tmux timed out"),
])
def test_after_a_paste_enter_never_answers_a_prompt_or_a_shell(case, after):
    pane = FakePane([view(*claude()), after])
    with pytest.raises(ig.Uncertain):
        submit(pane)
    assert pane.pasted == ["hello"] and pane.pressed == [], case


def test_a_second_enter_while_the_box_still_holds_text():
    pane = FakePane([view(*claude()), view(*claude("hello")), view(*claude("hello")), view(*claude())])
    assert submit(pane) == (True, None)
    assert pane.pressed == ["C-m", "C-m"]


def test_a_menu_after_enter_is_unknown_without_another_key():
    menu = view(["Do you want to proceed?", "❯ 1. Yes", "  2. No"], (0, 1))
    pane = FakePane([view(*claude()), view(*claude("hello")), menu])
    with pytest.raises(ig.Uncertain):
        submit(pane)
    assert pane.pressed == ["C-m"]


@pytest.mark.parametrize("shown, text", [("[Pasted text #1 +1 line]", "x" * 900 + "\nb"),
                                         ("[Pasted text #1 +2 lines]", "x" * 900 + "\nb\nc")])
def test_a_long_message_with_a_line_break_is_submitted(shown, text):
    pane = FakePane([view(*claude()), view(*claude(shown)), view(*claude())])
    assert submit(pane, text) == (True, None)
    assert pane.pressed == ["C-m"]


def test_copy_mode_after_enter_is_unknown_and_gets_no_second_enter():
    rows, cursor = claude("hello")
    pane = FakePane([view(*claude()), view(rows, cursor), view(rows, cursor, in_mode=True),
                     view(rows, cursor, in_mode=True), view(*claude())])
    with pytest.raises(ig.Uncertain, match="copy mode"):
        submit(pane)
    assert pane.pressed == ["C-m"]


def test_a_command_must_show_on_the_box_row_even_with_a_list_open_under_it():
    rows = ["● hi", RULE, "❯\xa0/model", RULE, "  /model  Set the model", "  /mcp  Manage servers"]
    assert ig.typed_command("claude", view(rows, (8, 2)), "/model")
    assert not ig.typed_command("claude", view(rows, (8, 2)), "/mcp")


def test_a_key_into_a_dialog_needs_the_dialog_on_screen(monkeypatch):
    monkeypatch.setattr(ig, "_dialog_open", lambda flavor, rows: "Select model" in "\n".join(rows))
    picker = view(["Select model", "❯ 1. Default"], (0, 1))
    assert ig.check_key(FakePane([picker]).backend(), "%1", flavor="claude", purpose="dialog") is None
    why = ig.check_key(FakePane([view(*claude())]).backend(), "%1", flavor="claude", purpose="dialog")
    assert "no dialog" in why


@pytest.mark.parametrize("flavor,rows,cursor", [
    ("claude", ["✽ Stewing… (1m 49s · ↓ 25.7k tokens)", "", RULE, "❯ ", RULE, "  /work"], (2, 3)),
    ("claude", ["● done", "", RULE, "❯ ", RULE, "  auto mode on · esc to interrupt"], (2, 3)),
    ("codex", ["• Working (12s • esc to interrupt)", "", "› ", "", "  gpt-6 · 100% left"], (2, 2)),
    ("codex", ["• Working (3s)", "", "› ", "", "  gpt-6 · 100% left"], (2, 2)),
    ("codex", ["◦ Working (1h 2m 3s • esc to inter", "", "› ", "", "  gpt-6 · 100% left"], (2, 2)),
    ("agy", ["● done", RULE, ">", RULE, "esc to cancel        Gemini 4 Neon · high"], (2, 2)),
    ("agy", ["⣾ Working...", RULE, ">", RULE, "? for shortcuts        Gemini 4 Neon · high"], (2, 2)),
    ("pi", ["hello", "── ⠇ Working " + "─" * 40, "", RULE, "/work", "↑1k ↓2k"], (0, 2)),
])
def test_a_turn_in_progress_shows_as_busy(flavor, rows, cursor):
    assert "it is working (" in ig.busy(view(rows, cursor, fg=flavor), flavor)


@pytest.mark.parametrize("flavor,rows,cursor", [
    # What a finished turn leaves, and an answer that quotes the markers.
    ("claude", ["✻ Baked for 1m 49s", "● It says esc to interrupt", "  ✽ Stewing… (1s)", RULE, "❯ ", RULE, "  /work"], (2, 4)),
    ("codex", ["• Working (as intended) now.", "  • Working (3s)", "", "› ", "", "  gpt-6 · 100% left"], (2, 3)),
    ("codex", ["• The footer says esc to interrupt.", "", "› ", "", "  gpt-6 · 100% left"], (2, 2)),
    ("agy", ["● press esc to cancel", RULE, ">", RULE, "? for shortcuts        Gemini 4 Neon · high"], (2, 2)),
])
def test_an_idle_screen_is_not_busy(flavor, rows, cursor):
    assert ig.busy(view(rows, cursor, fg=flavor), flavor) is None


# ---- a message is typed and submitted; only a prompt or another program holds it ----


@pytest.mark.parametrize("before", ["half a thought", "[Pasted text #11 +2 lines]"])
def test_text_already_in_the_box_never_holds_a_message(before):
    pane = FakePane([view(*claude(before)), view(*claude(before + "hello")), view(*claude())])
    assert submit(pane) == (True, None)
    assert pane.pasted == ["hello"] and pane.pressed == ["C-m"]


@pytest.mark.parametrize("flavor, rows, cursor", [
    # armadillo's 56x7 agy pane and cormorant's 56x5 Claude pane, which draws its box below the last row.
    ("agy", ["", "─" * 56, ">", "─" * 56, "  press esc again to rewind", "? for shortcuts", "ctx 37.6%"], (2, 2)),
    ("claude", ["", "", "✻ Baked for 3s · done 12:55 PM", "  new task? /clear to …", "─" * 56], (2, 4)),
])
def test_a_small_pane_never_holds_a_message(flavor, rows, cursor):
    pane = FakePane([view(rows, cursor, fg=flavor)])
    long = REMINDER + "\n" + "x" * 3000
    assert submit(pane, long, flavor=flavor) == (True, None)
    assert pane.pasted == [long] and pane.pressed == ["C-m"]
    # A slash command must still be seen in the box.
    if flavor == "claude":
        assert "too small" in ig.refusal(view(rows, cursor), "claude", "command")


def test_a_prompt_in_a_small_pane_still_holds_a_message():
    pane = FakePane([view(["Do you want to proceed?", "❯ 1. Yes", "  2. No"], (0, 1))])
    ok, why = submit(pane)
    assert not ok and "waiting at a prompt" in why
    assert pane.pasted == [] and pane.pressed == []


@pytest.mark.parametrize("shown", ["hel", "hello world", "[Pasted text #9]", "[A new kind of placeholder]"])
def test_enter_follows_the_paste_however_the_box_shows_it(shown):
    pane = FakePane([view(*claude()), view(*claude(shown)), view(*claude())])
    assert submit(pane) == (True, None)
    assert pane.pressed == ["C-m"]


def test_text_that_stays_gets_two_enters_and_then_an_unknown_outcome():
    pane = FakePane([view(*claude()), view(*claude("hello"))])
    with pytest.raises(ig.Uncertain, match="did not clear"):
        submit(pane)
    assert pane.pressed == ["C-m", "C-m"]


def test_a_command_that_does_not_show_is_not_submitted():
    pane = FakePane([view(*claude()), view(*claude("something else"))])
    with pytest.raises(ig.Uncertain, match="does not show"):
        submit(pane, "/compact", purpose="command")
    assert pane.pressed == []


CUT_PROMPTS = [
    ("claude", ["", " Trust this folder?", "", " /home/user", "", " Claude Code will read files here.", "",
                " ❯ No, exit", "   Yes, I trust this folder", "", " enter to confirm · esc to cancel"]),
    ("claude", [" Accessing workspace:", "", " /home/user", "", " Is this a project you trust?", "",
                " ❯ No, exit", "   Yes, I trust this folder", "", " Enter to confirm · Esc to cancel"]),
    ("agy", [" Do you trust the contents of this project?", "", " /home/user", "",
             " > Yes, I trust this folder", "   No, exit", "", " enter to select"]),
    ("codex", [" Update available · 0.177.4 → 0.177.9", "", " Release notes: https://example.com", "",
               " › 1. Update now (runs `npm install`)", "   2. Skip", "   3. Skip until next version", "",
               " enter continue · esc skip"]),
]


@pytest.mark.parametrize("flavor, prompt", CUT_PROMPTS)
def test_no_enter_into_a_prompt_that_a_small_pane_cuts_off(flavor, prompt):
    for height in range(3, 10):
        for rows in (prompt[:height], prompt[-height:]):
            cut = view(rows, (0, len(rows) - 1), fg=flavor)
            pane = FakePane([cut])
            ok, why = submit(pane, flavor=flavor)
            assert not ok and pane.pasted == [] and pane.pressed == [], (height, rows)
            # It may also open between the paste and the first or second Enter.
            assert ig._changed(cut, cut.job, flavor, "hello", moving=True), (height, rows)


def test_no_enter_into_a_cut_pi_picker():
    for rows in (["→ model-a [local]", "  model-b [local]", "  (1/9)"], ["  model-x", "→ model-a [local]", ""]):
        pane = FakePane([view(rows, (0, 2), fg="pi")])
        assert submit(pane, flavor="pi")[0] is False and pane.pasted == []


def test_an_agents_own_question_in_a_small_pane_holds_nothing():
    rows = ["● All tests pass.", "  Do you want to land it?", "", "─" * 56]
    assert ig.refusal(view(rows, (2, 3)), "claude", "message") is None


def test_a_resumed_sessions_first_message_waits_for_its_input_box():
    argv = ["agy", "--conversation", "c1"]
    small = view(["", "loading", ""], (0, 2), fg="agy", argv=argv)
    assert "too small" in ig.refusal(small, "agy", "message", expect_argv=argv[1:])


# ---- quoted prompts and open ones ----

# Prompts and menus of the real harnesses (2026-12-23: Claude Code 2.1.358, Codex 0.177.4, agy 1.6.4, Pi 1.6.0,
# hermes 0.13.0) as `tmux capture-pane -e` gave them. Rules and paths are shorter.
OPEN_PROMPTS = json.loads(
    (Path(__file__).parent / "fixtures" / "screens" / "open-prompts.json").read_text(encoding="utf-8"))
QUOTES = {
    "a cancel hint": ['  It said "Esc to cancel".'],
    "an approval": ["  Do you want to proceed?", "❯ 1. Yes", "  2. No", "› 1. Yes, proceed (y)", "  Password:"],
    "agy's approval": ["Requesting permission for:", "  ls", "  tab Amend"],
    "a trust prompt": [" Trust this folder?", " ❯ No, exit", "   Yes, I trust this folder"],
    "an update menu": ["Update available", "› 1. Update now", "enter continue"],
    "a busy Pi": ["── ⠇ Working " + "─" * 40],
}


def as_seen(screen, above=()):
    look = recorded(screen)
    look.rows[:0] = look.colored[:0] = list(above)
    look.cursor = (look.cursor[0], look.cursor[1] + len(above))
    if screen["flavor"] == "hermes":
        look.argv = HERMES_ARGV
    return look


@pytest.mark.parametrize("quote", QUOTES.values(), ids=QUOTES)
@pytest.mark.parametrize("screen", RECORDED, ids=lambda screen: screen["name"])
def test_a_prompt_quoted_above_the_input_box_holds_nothing(screen, quote):
    look = as_seen(screen, [*quote, ""])
    assert ig.refusal(look, screen["flavor"], "message") is None
    assert ig._changed(look, look.job, screen["flavor"], "hello") is None
    below = ig.below_box(screen["flavor"], "\n".join(look.rows))
    assert not (activity.trust_prompt(below) or activity.update_prompt(below))


@pytest.mark.parametrize("screen", OPEN_PROMPTS, ids=lambda screen: screen["name"])
def test_an_open_prompt_holds_a_message(screen):
    assert ig.refusal(as_seen(screen), screen["flavor"], "message")


# How each harness draws an earlier message.
EARLIER = {"claude": "\x1b[38;5;248m\x1b[48;5;236m❯ \x1b[38;5;231man earlier message\x1b[39m",
           "codex": "\x1b[1;2m› \x1b[0m\x1b[48;2;68;68;68man earlier message\x1b[0m",
           "agy": "\x1b[1m\x1b[34m> an earlier message\x1b[0m"}


@pytest.mark.parametrize("screen", [s for s in OPEN_PROMPTS if s["flavor"] in EARLIER],
                         ids=lambda screen: screen["name"])
def test_an_open_prompt_holds_a_message_wherever_the_cursor_was_left(screen):
    # Codex hides the cursor in its menus. The user's last message, above, starts with the glyph of its box.
    look = as_seen(screen, [RULE, "", ""])
    look.colored[1] = EARLIER[screen["flavor"]]
    look.rows[1] = activity.strip_colors(look.colored[1])
    for y in range(len(look.rows)):
        look.cursor = (0, y)
        assert ig.refusal(look, screen["flavor"], "message"), y


def test_claude_can_show_a_prompt_over_a_box_that_holds_a_draft():
    screen = next(s for s in OPEN_PROMPTS if s["name"] == "claude, approval over a draft")
    look = as_seen(screen)
    assert ig.composer("claude", look).text == "my draft text"
    assert "Send or clear your message" in ig.refusal(look, "claude", "message")
    # Quoted, the row is not the last one above the box.
    quoted = view(*claude(above=["  Send or clear your message to answer", "", "✻ Baked for 3s"]))
    assert ig.refusal(quoted, "claude", "message") is None


def test_a_codex_notes_field_is_not_the_input_box():
    rows = ["› an earlier message", "", "  Question 1/1 (1 unanswered)", "  Choose an option.", "",
            "  › 1. Option 1  First choice.", "", "  › Add notes", "", "",
            "  tab or esc to clear notes | enter to submit answer"]
    assert "waiting at a prompt" in ig.refusal(view(rows, (4, 7), fg="codex"), "codex", "message")


def test_an_earlier_message_over_a_codex_menu_is_not_the_input_box():
    rows = ["› an earlier message", "", "• ok", "", "  Hooks", "", "  Event        Active", "  PreToolUse   1", "",
            "  space toggle · esc back"]
    assert "waiting at a prompt" in ig.refusal(view(["", *rows], (0, 7), fg="codex"), "codex", "message")


@pytest.mark.parametrize("quote", QUOTES.values(), ids=QUOTES)
def test_a_quoted_prompt_above_a_working_pi_or_hermes_is_not_open(quote):
    pi = view([*quote, "", "── ⠇ Working " + "─" * 40, "", RULE, "/work", "↑1k ↓2k", *[""] * 6],
              (0, len(quote) + 2), fg="pi")
    assert ig._changed(pi, pi.job, "pi", "hello") is None
    assert ig.refusal(pi, "pi", "message") is None
    assert "pi is busy" in ig.refusal(pi, "pi", "command")
    rows, (x, y) = hermes(status=" ⚕ hermes · ⏱ 4s", prompt="⚕ ❯ ")
    look = view([*[""] * 6, *quote, *rows], (x, y + 6 + len(quote)), fg="python3", argv=HERMES_ARGV)
    assert ig._changed(look, look.job, "hermes", "hello") is None
    assert "no hermes input box" in ig.refusal(look, "hermes", "message")


def test_a_draft_in_pi_that_starts_with_a_blank_line_or_is_scrolled_is_still_its_box():
    def look(edge, first):
        return view(["\x1b[31mhello", RULE, "", "text", edge, first, "more text", RULE, "/work", "↑1k ↓2k"], (0, 6), fg="pi")

    assert ig.composer("pi", look(RULE, "")).text == "more text"
    assert ig.composer("pi", look("─" * 20 + " ↑ 3 more " + "─" * 20, "→ next")).text == "→ next\nmore text"


@pytest.mark.parametrize("message", ["Claude said: Esc to cancel", "press Enter to confirm\nTrust this folder?",
                                     "it shows\n❯ 1. Yes\n  2. No"])
def test_a_message_that_quotes_a_prompt_is_submitted_in_a_small_pane(message):
    before = view(["● done", "", "─" * 56], (2, 2))
    first, *rest = message.split("\n")
    after = view(["● done", "─" * 56, f"❯\xa0{first}", *(f"  {r}" for r in rest)], (2, 3))
    pane = FakePane([before, after])
    assert submit(pane, message) == (True, None)
    assert pane.pressed == ["C-m"]
    # A prompt that opens meanwhile still stops Enter, also when the message quotes a row of it.
    prompt = view(["Do you want to proceed?", "❯ 1. Yes", "  2. No, and say why", "Esc to cancel"], (0, 1))
    pane = FakePane([before, prompt])
    with pytest.raises(ig.Uncertain, match="waiting at a prompt"):
        submit(pane, message)
    assert pane.pressed == []


# ---- a command in a small agy pane, and one that is taken back (#1146) ----

# agy 1.6.4 at 56x7 with "/quit" typed: its command list pushes the rule above the input box off the screen.
AGY_COMMAND_LIST = ["> /quit", "─" * 56, "> /exit (quit)  Exit the CLI", "",
                    "  ↑/↓ Navigate · enter Select · tab Complete",
                    "esc to cancel                       Gemini Neon · medium", "ctx [░░░░░░░░░░] 3.4% (13k / 1.0M)"]
AGY_SMALL = ["  OK", "", "─" * 56, ">", "─" * 56, "? for shortcuts                     Gemini Neon · medium",
             "ctx [░░░░░░░░░░] 3.4% (13k / 1.0M)"]


class Typist(FakePane):
    """A Claude pane whose input box shows what was typed and deleted. Its screen keeps moving for the first
    looks after the paste, so Buzz does not submit. `also` is typed by someone else after that many deletions."""

    def __init__(self, also=(99, "")):
        super().__init__([])
        self.also, self.text, self.moving = also, "", 0

    def look(self, pane):
        self.moving -= 1
        return view(*claude(self.text), stable=self.moving < 0), None

    def paste(self, pane, text):
        self.text += text
        self.moving = ig.STEADY_TRIES + 1
        return super().paste(pane, text)

    def press(self, pane, key):
        super().press(pane, key)
        if key == "DC":
            self.text = self.text[1:]
            if self.pressed.count("DC") == self.also[0]:
                self.text = self.also[1] + self.text


def test_a_command_is_submitted_in_a_small_agy_pane_with_its_command_list_open():
    before, after = view(AGY_SMALL, (2, 3), fg="agy"), view(AGY_COMMAND_LIST, (7, 0), fg="agy")
    pane = FakePane([before, after])
    assert submit(pane, "/quit", purpose="command", flavor="agy") == (True, None)
    assert pane.pasted == ["/quit"] and pane.pressed == ["C-m"]
    # Left there, it is text in the box: a further command waits, a message does not.
    assert "already holds text" in ig.refusal(after, "agy", "command")
    assert ig.refusal(after, "agy", "message") is None
    # 40 columns cut the list's hint.
    narrow = [row[:40] for row in AGY_COMMAND_LIST]
    assert ig.composer("agy", view(narrow, (7, 0), fg="agy")).text == "/quit"


def test_a_command_is_not_typed_where_agys_command_list_would_hide_the_box():
    pane = FakePane([view(AGY_SMALL[1:], (2, 2), fg="agy")])
    ok, why = submit(pane, "/quit", purpose="command", flavor="agy")
    assert not ok and "too small" in why and pane.pasted == []
    # A restart asks the same check whether the agent is idle, and types nothing.
    assert ig.refusal(view(AGY_SMALL[2:], (2, 1), fg="agy"), "agy", "command") is None


@pytest.mark.parametrize("rows", [
    # Cut off at the top as well, but a prompt: no command list under it.
    ["> 1. Yes, run command", "  2. No, cancel", "", "  ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command", "esc to cancel"],
    ["> Yes, I trust this folder", "  No, exit", "─" * 56, "  ↑/↓ Navigate · enter Confirm"],
])
def test_a_cut_agy_prompt_is_not_its_command_list(rows):
    look = view(rows, (0, 0), fg="agy")
    assert ig.composer("agy", look) is None
    assert ig.refusal(look, "agy", "message")


def test_a_command_that_is_not_submitted_is_removed_again():
    pane = Typist()
    ok, why = submit(pane, "/compact", purpose="command")
    assert ok is False and "the screen kept changing" in why and "removed again" in why
    assert pane.text == "" and pane.pressed == ["Home", *["DC"] * len("/compact")]


def test_a_draft_typed_meanwhile_is_never_deleted():
    pane = Typist(also=(3, "my words"))
    with pytest.raises(ig.Uncertain, match="/compact was typed.*may still be in the input box"):
        submit(pane, "/compact", purpose="command")
    assert pane.pressed == ["Home", *["DC"] * 3] and pane.text == "my wordsmpact"


def test_nothing_is_deleted_at_a_prompt_or_in_another_program():
    prompt = view(["Do you want to proceed?", "❯ 1. Yes", "  2. No", *[""] * 9], (0, 1))
    for after in (prompt, view(*claude("/compact"), job="2"), view(*claude("/compact"), in_mode=True)):
        pane = FakePane([view(*claude()), after])
        with pytest.raises(ig.Uncertain, match="may still be in the input box"):
            submit(pane, "/compact", purpose="command")
        assert pane.pressed == []


# ---- what only looks like the input box (#1142) ----

def colored_view(colored, cursor, flavor):
    return view([activity.strip_colors(row) for row in colored], cursor, fg=flavor, colored=colored)


# A draft of several lines in agy 1.6.4 and Claude Code 2.1.358, wrapped and with menu-like rows.
AGY_DRAFT = ["● done", RULE, "\x1b[94m>\x1b[39m First line of a draft", "  second line flush left", "", "  ❯ 1. Yes",
             "  > 2. No", "    indented line", "  a long line that must wrap a long line that must", "  wrap", RULE,
             "                    Gemini Neon · medium", "ctx [░░░░░░░░░░] 0.0% (/ 1.0M)"]
CLAUDE_DRAFT = ["● done", "", RULE, "\x1b[39m❯\xa01. first", "  2. second", "", RULE, "  ⏸ manual mode on", *[""] * 4]


@pytest.mark.parametrize("flavor, rows, cursor, text", [
    ("agy", AGY_DRAFT, (6, 9), "First line of a draft\n  second line flush left\n\n  ❯ 1. Yes"),
    ("agy", ["● done", "", RULE, "\x1b[94m>\x1b[39m 1. first", "  2. second", RULE, *AGY_DRAFT[-2:], *[""] * 3], (11, 4),
     "1. first\n  2. second"),
    ("claude", CLAUDE_DRAFT, (2, 5), "1. first\n  2. second"),
])
def test_a_draft_of_several_lines_is_the_input_box(flavor, rows, cursor, text):
    look = colored_view(rows, cursor, flavor)
    assert ig.composer(flavor, look).text.startswith(text)
    assert ig.refusal(look, flavor, "message") is None


# An earlier message or an answer right under a rule, and a prompt with a rule only below it.
CLAUDE_PROMPT = [" Do you want to proceed?", " \x1b[38;5;153m❯ \x1b[38;5;248m1. \x1b[38;5;153mYes\x1b[39m", "   2. No", "",
                 " Esc to cancel", RULE, *[""] * 6]
AGY_PROMPT = ["Requesting permission for:", "   touch x", "", "Run this command?", "\x1b[94m> 1. Yes, run command\x1b[39m",
              "  2. No, cancel", "  ↑/↓ Navigate · tab Amend", RULE, "esc to cancel", "ctx 3%", "", ""]


@pytest.mark.parametrize("flavor, rows", [
    ("claude", [RULE, EARLIER["claude"], "", *CLAUDE_PROMPT]),
    ("claude", [RULE, "\x1b[38;5;153m❯ \x1b[38;5;248m1. \x1b[38;5;153mYes\x1b[39m", "  2. No", RULE, *[""] * 8]),
    ("agy", [RULE, EARLIER["agy"], "", *AGY_PROMPT]),
    ("agy", [RULE, "\x1b[94m> 1. Yes, run command\x1b[39m", "  2. No, cancel", RULE, *[""] * 8]),
    ("codex", [RULE, "\x1b[1;7m› 1. Yes, proceed (y)", "\x1b[0m  2. No", RULE, "  gpt-6", *[""] * 7]),
    ("codex", ["", EARLIER["codex"], "", "  Hooks", "", "  \x1b[1;7m› PreToolUse   1", "\x1b[0m    Stop         0", "",
               "  space toggle · esc back", *[""] * 4]),
])
def test_a_message_or_an_answer_under_a_rule_is_not_the_input_box(flavor, rows):
    for y in range(len(rows)):
        look = colored_view(rows, (0, y), flavor)
        assert ig.composer(flavor, look) is None, y
        assert ig.refusal(look, flavor, "message"), y


@pytest.mark.parametrize("row", ["  Send or clear your message to answer · ct…", "  Send or clear your message to ans…",
                                 "  Send or clear your me…"])
def test_claudes_prompt_over_a_draft_is_seen_in_a_narrow_pane(row):
    look = view(*claude("my draft text", above=("   4. No", "", row, "")))
    assert "Send or clear" in ig.refusal(look, "claude", "message")
    assert row in ig.below_box("claude", "\n".join(look.rows))


@pytest.mark.parametrize("flavor, rows", [
    ("claude", [" Do you want to proceed?", " \x1b[38;5;153m❯ \x1b[38;5;248m1. \x1b[38;5;153mYes\x1b[39m", "   2. No"]),
    ("agy", ["Run this command?", "\x1b[94m> 1. Yes, run command\x1b[39m", "  2. No, cancel", "  ↑/↓ Navigate · tab Amend"]),
    ("codex", ["\x1b[1;7m› 1. Yes, proceed (y)", "\x1b[0m  2. No"]),
])
def test_a_prompt_that_the_message_quotes_in_full_still_stops_enter_in_a_small_pane(flavor, rows):
    look = colored_view(rows, (0, 1), flavor)
    message = "It asks:\n" + "\n".join(look.rows)
    assert ig._changed(look, look.job, flavor, message, moving=True)


# ---- a harness update changes how the box is drawn ----

def changed_box(flavor, text="", placeholder=""):
    """The box without the detail that marks it: a normal space in Claude, the glyph's style running on in agy
    and Codex. No prompt is open."""
    faint = f"\x1b[2m{placeholder}\x1b[0m" if placeholder else ""
    first = {"claude": "❯ ", "agy": "\x1b[94m> \x1b[39m", "codex": "\x1b[1m› \x1b[0m"}[flavor]
    head, *more = text.split("\n")
    rows = ["● done", "", *[""] * 4, RULE, f"{first}{head}{faint}", *(f"  {r}" for r in more), RULE, "  footer", "  ctx 3%"]
    return colored_view(rows, (2 + len(head), 7), flavor)


@pytest.mark.parametrize("flavor", ["claude", "agy", "codex"])
@pytest.mark.parametrize("draft, placeholder", [("x", "Try something"), ("", "Try something"), ("half a thought", ""),
                                                ("two\nlines", "")])
def test_a_message_goes_into_a_box_that_a_harness_update_draws_differently(flavor, draft, placeholder, monkeypatch):
    warned = []
    monkeypatch.setattr(ig, "_changed_boxes", set())
    monkeypatch.setattr(ig.log, "warning", lambda msg, *args: warned.append(msg % args))
    before = changed_box(flavor, draft, placeholder)
    assert ig.composer(flavor, before) is None
    message = "[agent-msg from otter] it says:\nDo you want to proceed?\n❯ 1. Yes\nEsc to cancel"
    for _ in range(2):
        # The first Enter is lost, the second one submits.
        pane = FakePane([before, *[changed_box(flavor, message)] * 2, changed_box(flavor, "", placeholder)])
        assert submit(pane, message, flavor=flavor) == (True, None)
        assert pane.pasted == [message] and pane.pressed == ["C-m", "C-m"]
    assert len(warned) == 1 and "%1" in warned[0] and flavor in warned[0]
    # A slash command needs the box it knows.
    assert "input box is under the cursor" in ig.refusal(changed_box(flavor, "", "Try something"), flavor, "command")


@pytest.mark.parametrize("flavor", ["claude", "agy", "codex"])
def test_a_known_box_is_not_logged_as_changed(flavor, monkeypatch):
    monkeypatch.setattr(ig.log, "warning", lambda *args: pytest.fail("logged"))
    for screen in (s for s in RECORDED if s["flavor"] == flavor):
        ig._note_changed_box("%1", flavor, as_seen(screen))


def test_a_codex_menu_without_numbers_is_held_by_its_keys():
    rows = ["", "› an earlier message", "", "  Hooks", "", "› PreToolUse   1", "  Stop         0", "",
            "  space/enter toggle · esc back", *[""] * 4]
    for y in range(len(rows)):
        assert ig.refusal(view(rows, (0, y), fg="codex"), "codex", "message"), y


# ---- "send now": the key that makes a busy harness take its queued messages ----

# Screens of real sessions with a message queued, taken right before the key
# was pressed and the message was read at once.
SEND_NOW = {s["case"]: s for s in json.loads(
    (Path(__file__).parent / "fixtures" / "screens" / "send-now.json").read_text(encoding="utf-8"))}


@pytest.mark.parametrize("case", SEND_NOW)
def test_send_now_on_a_recorded_screen(case):
    why = ig.refusal(recorded(SEND_NOW[case]), SEND_NOW[case]["flavor"], "send_now")
    # Claude and agy send the draft too.
    assert "holds a draft" in why if case.endswith("-draft") else why is None


@pytest.mark.parametrize("case, mark", [
    ("claude-q1", "ctrl+x ctrl+s"), ("claude-tool", "ctrl+x ctrl+s"), ("agy-tool", "alt+m"),
])
def test_send_now_needs_the_queue_row_itself_above_the_box(case, mark):
    look = recorded(SEND_NOW[case])
    y = next(i for i, row in enumerate(look.rows) if mark in row)
    row, look.rows[y] = look.rows[y], ""
    flavor = SEND_NOW[case]["flavor"]
    assert ig.refusal(look, flavor, "send_now") == ig.NOTHING_QUEUED
    # The same row higher up, with an answer under it, is the conversation.
    look.rows[0], look.rows[y] = row, "● Done."
    assert ig.refusal(look, flavor, "send_now") == ig.NOTHING_QUEUED


@pytest.mark.parametrize("case", SEND_NOW)
def test_a_queued_message_is_seen_without_the_cursor(case):
    rows, flavor = SEND_NOW[case]["rows"], SEND_NOW[case]["flavor"]
    mark = re.compile(r"ctrl\+x ctrl\+s|alt\+m")
    y = next(i for i, row in enumerate(rows) if mark.search(row))
    assert ig.queued(flavor, "\n".join(rows))  # also over a draft: the refusal then says what to do
    read = [*rows[:y], "", *rows[y + 1:]]
    assert not ig.queued(flavor, "\n".join(read))
    # The same row in the conversation, with an answer under it.
    assert not ig.queued(flavor, "\n".join([rows[y], "● Done.", *read]))
    # A prompt in the place of the box, and a harness without such a key.
    assert not ig.queued(flavor, "\n".join(rows[:y + 1]))
    assert not ig.queued("codex", "\n".join(rows))


@pytest.mark.parametrize("change, why", [({"foreground": "vim"}, "vim is in front"), ({"in_mode": True}, "copy mode")])
def test_send_now_keeps_the_other_checks(change, why):
    assert why in ig.refusal(ig.replace(recorded(SEND_NOW["claude-q1"]), **change), "claude", "send_now")


@pytest.mark.parametrize("flavor", ["codex", "hermes", "pi", None])
def test_send_now_is_refused_for_a_harness_without_a_proven_key(flavor):
    from agent_swarm import harnesses
    assert harnesses.send_now_for_flavor(flavor) is None


# ---- agy's feedback question in the place of its input box (#1220) ----

# agy 1.6.4 at 132 columns, with the terminal cursor hidden at the end of its status line. The conversation is made up.
AGY_STATUS = ["", "? for shortcuts                     Gemini Neon · high", "ctx [███░░░░░░░] 28.1% (142k / 1.0M)"]
AGY_QUESTION = [" How's the CLI experience so far? Help us improve:", " [1] Good  [2] Fine  [3] Bad  [0] Skip"]
AGY_TALK = ["● Ran 2 commands (ctrl+o to expand)", "", "  The page is live and checked.", "", "  Standing by."]


def asking(*above, question=AGY_QUESTION, below=AGY_STATUS):
    rows = [*(above or [*AGY_TALK, ""]), *question, *below]
    return view(rows, (15, len(rows) - 1), fg="agy")


def agy_box(text="", above=AGY_TALK):
    first, *more = text.split("\n")
    rows = [*above, "", RULE, f"\x1b[94m>\x1b[39m {first}", *(f"  {row}" for row in more), RULE, *AGY_STATUS[1:]]
    return view([activity.strip_colors(row) for row in rows], (2, len(above) + 2), fg="agy", colored=rows)


@pytest.mark.parametrize("text, shown", [
    ("[agent-msg from otter] 1 2 3", "[agent-msg from otter] 1 2 3"),
    ("1", "1"),
    ("one\n\ntwo", "one\n\ntwo"),
    ("x " * 900, "[Pasted text #1 1800 chars]"),
    ("sent along", "a draft sent along"),
    ("\n".join("abcdefghi"), "\n".join("defghi")),  # scrolled to its end
])
def test_a_message_is_pasted_over_agys_feedback_question_and_no_key_answers_it(text, shown):
    # The question may stay for a moment after the paste.
    pane = FakePane([asking(), asking(), asking(), agy_box(shown), agy_box(shown), agy_box()])
    assert submit(pane, text, flavor="agy") == (True, None)
    assert pane.pasted == [text.rstrip("\n")] and pane.pressed == ["C-m"]


@pytest.mark.parametrize("after, why", [
    (asking(), "press 0 in its pane"),  # an agy before 1.5.32 drops the paste
    (agy_box(), "does not show the text"),
    (agy_box("other words"), "does not show the text"),
    (view([*AGY_TALK, *AGY_STATUS, *[""] * 4], (15, 7), fg="agy"), "does not show the text"),
    (view(["$ "], (2, 0), fg="bash", job="2"), "the program in front changed"),
    ("tmux timed out", "could not be read"),
])
def test_no_key_follows_when_the_question_does_not_make_way_for_the_message(monkeypatch, after, why):
    monkeypatch.setattr(ig, "SURVEY_CLOSE", 0.0)
    pane = FakePane([asking(), after])
    with pytest.raises(ig.Uncertain, match=why):
        submit(pane, "1 is my answer", flavor="agy")
    assert pane.pressed == []


def test_after_one_paste_that_did_not_close_the_question_the_rest_waits(monkeypatch):
    monkeypatch.setattr(ig, "SURVEY_CLOSE", 0.0)
    pane = FakePane([asking()])
    with pytest.raises(ig.Uncertain):
        submit(pane, "first", flavor="agy")
    for purpose in ("message", "command"):
        assert submit(pane, "/second", flavor="agy", purpose=purpose) == (False, ig.AGY_SURVEY)
    assert pane.pasted == ["first"] and pane.pressed == []
    # Once it is answered, or in another agy, messages go in again.
    pane.screens = [agy_box(), agy_box("third"), agy_box()]
    assert submit(pane, "third", flavor="agy") == (True, None)
    new = asking()
    new.job = "2"
    boxes = [agy_box("fourth"), agy_box("fourth"), agy_box()]
    for box in boxes:
        box.job = "2"
    pane.screens = [new, *boxes]
    assert submit(pane, "fourth", flavor="agy") == (True, None)


def test_a_command_is_pasted_over_the_question_too():
    pane = FakePane([asking(), agy_box("/compact")])
    pane.screens[1].cursor = (10, len(AGY_TALK) + 2)
    assert submit(pane, "/compact", purpose="command", flavor="agy") == (True, None)
    assert pane.pasted == ["/compact"] and pane.pressed == ["C-m"]


@pytest.mark.parametrize("purpose", ["command", "composer_text", "submit_text", "send_now"])
def test_a_key_or_a_restart_waits_for_the_question_and_says_what_to_do(purpose):
    """refusal() is what a restart, a switch and a first message ask: a draft under the question is not on screen."""
    assert ig.refusal(asking(), "agy", purpose, expect="x") == "agy asks for feedback; press 0 in its pane"


def test_only_the_question_in_the_place_of_the_box_is_agys_question():
    quoted = [f" {row}" for row in AGY_QUESTION]
    more = [""] * 4
    prompt = ["", "Requesting permission for:", "   touch x", "", "Run this command?", "> 1. Yes, run command", "  2. No"]
    for screen in (
        asking(question=quoted),  # indented as the conversation is
        asking(below=[*prompt, *AGY_STATUS]),
        asking(below=["", "Do you trust the contents of this project?", "> Yes, I trust this folder", "  No, exit"]),
        asking(below=["", "Sign in to continue", *AGY_STATUS]),
        asking(question=AGY_QUESTION[:1], below=[*more, *AGY_STATUS]),
        asking(question=AGY_QUESTION[1:], below=[*more, *AGY_STATUS]),
        asking(question=[" May Google use your data?", " [1] Yes  [0] No"], below=[*more, *AGY_STATUS]),
    ):
        pane = FakePane([screen])
        ok, why = submit(pane, flavor="agy")
        assert not ok and why and pane.pasted == [] and pane.pressed == [], screen.rows
    # With the box under it, the same rows are the conversation, and a draft there still holds a command.
    assert ig.refusal(agy_box(above=[*AGY_TALK, *AGY_QUESTION]), "agy", "command") is None
    screen = [*AGY_TALK, *AGY_QUESTION, *AGY_STATUS]
    assert "holds text" in ig.refusal(agy_box("draft", above=screen), "agy", "command")
    # Also when the footer under the box is off the screen.
    cut = agy_box("draft", above=screen)
    cut.rows, cut.colored = cut.rows[:-2], cut.colored[:-2]
    assert "holds text" in ig.refusal(cut, "agy", "command")
    # A prompt that the conversation quotes above the question is not open.
    assert ig.refusal(asking(*prompt, ""), "agy", "message") is None


def test_a_small_pane_that_cuts_the_questions_title_waits_for_the_box_too(monkeypatch):
    monkeypatch.setattr(ig, "SURVEY_CLOSE", 0.0)
    small = view([AGY_QUESTION[1], *AGY_STATUS], (15, 3), fg="agy")
    pane = FakePane([small])
    with pytest.raises(ig.Uncertain, match="press 0"):
        submit(pane, "1", flavor="agy")
    assert pane.pasted == ["1"] and pane.pressed == []


@pytest.mark.parametrize("question", [
    [" How's the CLI experience so far?", " Help us improve:", " [1] Good  [2] Fine  [3] Bad", " [0] Skip"],
    [" How's the CLI experience so far? Help ", "us improve:", " [1] Good  [2] Fine  [3] Bad  [0] Skip"],
    [" How's the CLI experi", "ence so far? Help us ", "improve:", " [1] Good  [2] Fine  ", "[3] Bad  [0] Skip"],
])
def test_the_question_is_known_in_a_narrow_pane_that_wraps_it(question):
    pane = FakePane([asking(question=question), agy_box("hello"), agy_box("hello"), agy_box()])
    assert submit(pane, flavor="agy") == (True, None)
    assert pane.pasted == ["hello"] and pane.pressed == ["C-m"]
    # Other words in it, a part of it, or the indent of the conversation: not the question.
    for other in ([*question[:-1], question[-1] + " it"], question[1:], [f" {question[0]}", *question[1:]]):
        assert "no agy input box" in ig.refusal(asking(question=other, below=[*AGY_STATUS, *[""] * 4]), "agy", "message")


def test_claudes_feedback_question_stands_above_its_box_and_holds_nothing():
    rows, cursor = claude(above=("● done", "", "● How is Claude doing this session? (optional)",
                                 "  1: Bad    2: Fine   3: Good   0: Dismiss", ""))
    assert ig.refusal(view(rows, cursor), "claude", "message") is None
    assert ig.refusal(view(rows, cursor), "claude", "command") is None
