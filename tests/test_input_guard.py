"""The input check that runs before Buzz types into a pane (input_guard).

Screens are built from captures of the real harnesses: Claude Code 2.1,
Codex, agy, Pi and hermes, each at rest, with a draft, busy and in a menu.
"""

from __future__ import annotations

import json
from dataclasses import replace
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
    ("approval menu", lambda: view(["Do you want to proceed?", "❯ 1. Yes", "  2. No", RULE, "❯\xa0", RULE],
                                   (2, 4)), "❯ 1. Yes"),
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
    assert why in (ig.refusal(make(), "claude", "message") or ""), case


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
    assert ig.refusal(view(rows, (2, 9), colored=colored), "claude", "message") is None
    # With a message queued for the turn's end, a faint hint fills the box.
    queued, hinted = list(rows), list(colored)
    queued[9] = "❯\xa0Press up to edit queued messages"
    hinted[9] = "\x1b[38;5;248m❯\xa0\x1b[2m\x1b[39mPress up to edit queued messages\x1b[0m"
    assert ig.refusal(view(queued, (2, 9), colored=hinted), "claude", "message") is None
    drafted = list(rows)
    drafted[9] = "❯\xa0half a thought"
    painted = list(colored)
    painted[9] = "\x1b[38;5;248m❯\xa0\x1b[39mhalf a thought"
    assert ig.refusal(view(drafted, (16, 9), colored=painted), "claude", "message") == "its input box already holds text"


def test_a_pane_too_short_to_show_the_input_box_says_to_enlarge_it():
    # Captured from a 56x5 Claude Code pane: the box is drawn below the last row.
    rows = ["", "", "✻ Baked for 3s · done 12:55 PM", "  new task? /clear to … · ✔ Update installed", "─" * 56]
    assert ig.refusal(view(rows, (2, 4)), "claude", "message") == \
        "pane too small to see the input box (5 rows); enlarge it"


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
    assert ig.refusal(view(rows, (2, 2), fg="codex", colored=colored), "codex", "message") is None
    assert "already holds text" in ig.refusal(view(rows, (2, 2), fg="codex"), "codex", "message")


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
    assert "already holds text" in ig.refusal(look("PRIVATE DRAFT"), "codex", "message")
    assert ig.holds_pasted("codex", ig.composer("codex", look("hello")), "hello")
    assert ig.refusal(look("Ask Codex to do anything", "\x1b[2m"), "codex", "message") is None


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
    refusal = ig.refusal(look, screen["flavor"], "message")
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
    assert "already holds text" in ig.refusal(view(rows, (2, 2), fg="codex", colored=colored), "codex", "message")


@pytest.mark.parametrize("rules", [True, False], ids=["between rules (0.177)", "blank rows (older)"])
def test_a_codex_paste_with_a_blank_line_shows_whole_in_the_box(rules):
    text = "Reply with buzz send.\n\nhello"
    rows, colored = codex(["› Reply with buzz send.", "", "  hello"], rules=rules)
    box = ig.composer("codex", view(rows, (7, 4), fg="codex", colored=colored))
    assert box is not None and ig.holds_pasted("codex", box, text)


def test_a_busy_pi_is_refused_as_busy():
    rows = ["hello", "── ⠇ Working " + "─" * 40, "", RULE, "/work/agents", "↑1k ↓2k", *[""] * 6]
    assert ig.refusal(view(rows, (0, 2), fg="pi"), "pi", "message") == \
        "pi is busy (⠇ Working); it takes input when it is idle"


def test_pi_box_sits_between_rules_above_its_footer():
    rows = ["hello", RULE, "", RULE, "/work/agents", "↑1k ↓2k"]
    assert ig.refusal(view(rows, (0, 2), fg="pi"), "pi", "message") is None
    rows[2] = "draft"
    assert "already holds text" in ig.refusal(view(rows, (5, 2), fg="pi"), "pi", "message")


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
    ("draft", {"box": "hello draft"}),
    ("menu under the box", {"below": ("  /new  start over",)}),
])
def test_hermes_refuses_busy_menus_and_drafts(case, kwargs):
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
    monkeypatch.setattr(ig.time, "sleep", lambda s: None)
    monkeypatch.setattr(ig, "SUBMIT_VERIFY_DELAY", 0.0)


def submit(pane, text="hello", purpose="message", flavor="claude"):
    return ig.submit(pane.backend(), "%1", text, flavor=flavor, purpose=purpose)


def test_a_message_is_submitted_once_the_box_shows_it_and_then_clears():
    pane = FakePane([view(*claude()), view(*claude("hello")), view(*claude())])
    assert submit(pane) == (True, None)
    assert pane.pasted == ["hello"] and pane.pressed == ["C-m"]


REMINDER = ('[agent-msg from owner] Reply via `buzz send --to owner --message "..."` so it appears on the '
            'dashboard.\n\nhello')


def test_a_pane_too_small_for_the_whole_message_is_refused_before_the_paste():
    # 56x5 Codex, as serval captured it: the box fits, the message does not.
    rule = "─" * 56
    tiny = view([rule, "› Ask Codex to do anything", rule, "  gpt-6 medium · ~/work", "  ? for shortcuts"], (2, 1),
                fg="codex", colored=[rule, CODEX_FAINT, rule, "  gpt-6 medium · ~/work", "  ? for shortcuts"])
    pane = FakePane([tiny])
    ok, why = submit(pane, REMINDER, flavor="codex")
    assert not ok and "pane too small to see the whole message (5 rows" in why
    assert pane.pasted == []
    # A pane with room takes it.
    rows, colored = codex(["› Ask Codex to do anything"], rules=True)
    roomy = view(["", "", "", "", *rows], (2, 6), fg="codex", colored=["", "", "", "", *colored])
    pane = FakePane([roomy])
    with pytest.raises(ig.Uncertain):  # the fake box never shows the paste
        submit(pane, REMINDER, flavor="codex")
    assert pane.pasted == [REMINDER]


def _codex_screen(width, height):
    """An idle Codex pane of this size, as tmux gives it: blank rows above the box."""
    rule = "─" * width
    rows = [rule, "› Ask Codex to do anything", rule, "  gpt-6 medium · ~/work", "  ? for shortcuts"]
    colored = [rule, CODEX_FAINT, *rows[2:]]
    pad = [""] * (height - len(rows))
    v = view([*pad, *rows], (2, len(pad) + 1), fg="codex", colored=[*pad, *colored])
    return replace(v, width=width)


@pytest.mark.parametrize("width,height,count,fits", [(56, 15, 400, 200), (80, 24, 880, 880)])
def test_wide_characters_count_two_cells_when_the_message_must_fit(width, height, count, fits):
    """serval: 界 takes two cells, so the paste wraps twice as often."""
    wide = f"{REMINDER}\n\n{'界' * count}"
    pane = FakePane([_codex_screen(width, height)])
    ok, why = submit(pane, wide, flavor="codex")
    assert not ok and "pane too small to see the whole message" in why and pane.pasted == []
    # One-cell characters wrap half as often: this many fit.
    narrow = f"{REMINDER}\n\n{'x' * fits}"
    pane = FakePane([_codex_screen(width, height)])
    with pytest.raises(ig.Uncertain):  # the fake box never shows the paste
        submit(pane, narrow, flavor="codex")
    assert pane.pasted == [narrow]


def test_cell_widths():
    assert [ig.cell_width(c) for c in "a界\u0301\u200b"] == [1, 2, 0, 0]
    # A wide character that does not fit at the end of a row starts the next one.
    assert ig.wrapped_rows("a界", 2) == 2 and ig.wrapped_rows("界界", 4) == 1 and ig.wrapped_rows("e\u0301" * 4, 4) == 1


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
    ("only a prefix shows", view(*claude("hel"))),
    ("other text shows", view(*claude("hello world"))),
])
def test_after_a_paste_any_doubt_is_unknown_and_enter_is_not_pressed(case, after):
    pane = FakePane([view(*claude()), after])
    with pytest.raises(ig.Uncertain):
        submit(pane)
    assert pane.pasted == ["hello"] and pane.pressed == [], case


def test_a_second_enter_only_while_the_box_holds_exactly_our_text():
    pane = FakePane([view(*claude()), view(*claude("hello")), view(*claude("hello")), view(*claude())])
    assert submit(pane) == (True, None)
    assert pane.pressed == ["C-m", "C-m"]


def test_no_second_enter_when_the_box_holds_something_else():
    pane = FakePane([view(*claude()), view(*claude("hello")), view(*claude("hello and more"))])
    with pytest.raises(ig.Uncertain):
        submit(pane)
    assert pane.pressed == ["C-m"]


def test_a_menu_after_enter_is_unknown_without_another_key():
    menu = view(["Do you want to proceed?", "❯ 1. Yes", "  2. No"], (0, 1))
    pane = FakePane([view(*claude()), view(*claude("hello")), menu])
    with pytest.raises(ig.Uncertain):
        submit(pane)
    assert pane.pressed == ["C-m"]


@pytest.mark.parametrize("flavor, shown, text", [
    # Claude Code 2.1.354, 2.1.355 and 2.1.357: the count is that of the newlines.
    ("claude", "[Pasted text #4]", "x" * 801),
    ("claude", "[Pasted text #5 +1 line]", "x" * 900 + "\nb"),
    ("claude", "[Pasted text #5 +2 lines]", "x" * 900 + "\nb\nc"),
    ("claude", "[Pasted text #5 +3 lines]", "x" * 900 + "\nb\nc\nd"),
    ("claude", "[Pasted text #3 +3 lines]", "a\nb\nc\nd"),
    ("claude", "[Pasted text #3 +2 lines]", "a\nb\nc"),  # in a pane of 11 rows
    ("codex", "[Pasted Content 5 chars]", "a\nb\nc"),
    ("agy", "[Pasted text #1 +3 lines]", "a\nb\nc"),
    ("pi", "[paste #2 12 chars]", "x" * 12),
])
def test_a_collapsed_paste_counts_when_its_size_matches(flavor, shown, text):
    assert ig.holds_pasted(flavor, ig.Composer(shown, (0, 0)), text)


# Measured on Claude Code 2.1.357, Codex 0.177.4, agy and Pi: Claude and Pi
# count an emoji as 2 characters, Codex and agy as 1; é and 中 are 1 in all.
@pytest.mark.parametrize("flavor, text, shown", [
    ("claude", "😀" * 11 + "x" * 779, "[Pasted text #1]"),
    ("claude", "😀" * 10 + "x" * 780, None),
    ("claude", "中" * 20 + "x" * 770, None),
    ("pi", "😀" * 11 + "x" * 979, "[paste #1 1001 chars]"),
    ("pi", "😀" * 10 + "x" * 980, None),
    ("pi", "é" * 20 + "x" * 990, "[paste #1 1010 chars]"),
    ("codex", "😀" * 20 + "x" * 970, None),
    ("codex", "😀" * 20 + "x" * 990, "[Pasted Content 1010 chars]"),
    ("agy", "😀" * 20 + "x" * 970, None),
    ("agy", "😀" * 20 + "x" * 990, "[Pasted text #1 1010 chars]"),
])
def test_an_emoji_counts_as_the_harness_counts_it(flavor, text, shown):
    assert (ig._rows_for(flavor, text, 80) == 1) == (shown is not None)  # collapsed, so one row
    if shown:
        assert ig.holds_pasted(flavor, ig.Composer(shown, (0, 0)), text)
    else:
        for placeholder in ("[Pasted text #1]", f"[paste #1 {len(text)} chars]"):
            assert not ig.holds_pasted(flavor, ig.Composer(placeholder, (0, 0)), text)


@pytest.mark.parametrize("shown, text", [
    ("[Pasted text #3 +5 lines]", "a\nb\nc\nd"),  # another size
    ("[Pasted text #9]", "hello"),  # Claude shows a short text itself
    ("[Pasted text #9 +1 line]", "x" * 900 + "\nb\nc"),
    ("[Pasted text #9 +3 lines]", "x" * 900 + "\nb\nc"),
    ("[Pasted text #9 +2 lines]", "x" * 900 + "\nb"),
    ("[Pasted text #9 +1 line]", "x" * 900),
    ("[Pasted text #9]", "x" * 900 + "\nb"),  # it would name the newlines
    ("[Pasted text #9]", "x" * 900 + "\nb\nc"),
    ("[Pasted text #9]", "x" * 900 + "\n\n\n"),
])
def test_a_claude_placeholder_that_does_not_fit_our_text_is_not_ours(shown, text):
    assert not ig.holds_pasted("claude", ig.Composer(shown, (0, 0)), text)


@pytest.mark.parametrize("shown, text", [("[Pasted text #1 +1 line]", "x" * 900 + "\nb"),
                                         ("[Pasted text #1 +2 lines]", "x" * 900 + "\nb\nc")])
def test_a_long_message_with_a_line_break_is_submitted(shown, text):
    pane = FakePane([view(*claude()), view(*claude(shown)), view(*claude())])
    assert submit(pane, text) == (True, None)
    assert pane.pressed == ["C-m"]


def test_an_unrelated_placeholder_after_the_paste_gets_no_enter():
    pane = FakePane([view(*claude()), view(*claude("[Pasted text #9]"))])
    with pytest.raises(ig.Uncertain):
        submit(pane)
    assert pane.pressed == []


def test_copy_mode_after_enter_is_unknown_and_gets_no_second_enter():
    rows, cursor = claude("hello")
    pane = FakePane([view(*claude()), view(rows, cursor), view(rows, cursor, in_mode=True),
                     view(rows, cursor, in_mode=True), view(*claude())])
    with pytest.raises(ig.Uncertain, match="copy mode"):
        submit(pane)
    assert pane.pressed == ["C-m"]


def test_a_placeholder_that_stays_after_enter_gets_no_second_enter():
    text = "x" * 900
    pane = FakePane([view(*claude()), view(*claude("[Pasted text #1]")), view(*claude("[Pasted text #1]"))])
    with pytest.raises(ig.Uncertain):
        submit(pane, text)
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
