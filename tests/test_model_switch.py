"""Switching an agent's model through its harness's own /model UI."""
import json

import pytest

from agent_swarm.routes import agents as agents_routes
from agent_swarm import model_switch as ms
from agent_swarm import nodes, tmux
from tests.helpers import register

CLAUDE_ROWS = ["Default (recommended)", "Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5"]
CODEX_ROWS = ["GPT-6.1-Sol", "GPT-6-Astra", "GPT-6.1 Terra", "GPT-6-Luna"]


@pytest.fixture(autouse=True)
def codex_cache(tmp_path, monkeypatch):
    home = tmp_path / "codex-home"
    home.mkdir()
    models = [{"slug": n.lower().replace(" ", "-"), "display_name": n, "visibility": "list"}
              for n in CODEX_ROWS]
    (home / "models_cache.json").write_text(json.dumps({"models": models}))
    monkeypatch.setenv("CODEX_HOME", str(home))
    monkeypatch.setattr(ms, "_codex_names", None)


# --- reading the model off the screen -------------------------------------

def test_claude_model_comes_from_status_line_or_banner():
    status = "❯ \n──────\n  /home/karan/x  [Sonnet 5.5 | wk:95%]\n  ⏵⏵ auto mode on\n"
    assert ms.screen_model("claude", status) == "claude-sonnet-5-5"
    banner = " ▐▛███▛█   Claude Code v2.1.325\n▝▜██████▀  Fable 5.2 · Claude Ultra\n❯ \n"
    assert ms.screen_model("claude", banner) == "claude-fable-5-2"


def test_claude_status_line_is_read_above_a_long_list_of_background_tasks():
    # genet's screen: nine lines of background tasks under the status line.
    tasks = "".join(f"  ◯ general-purpose  Reading trace {i}\n" for i in range(7))
    screen = ("● done\n" + "─" * 40 + "\n❯ \n" + "─" * 40 + "\n  /home/x  [Opus 5.5 | ctx:71% | wk:93%]\n"
              "  ⏵⏵ auto mode on · 9 background tasks\n  ● main\n" + tasks + "  ↓ 2 more\n")
    assert ms.screen_model("claude", screen) == "claude-opus-5-5"
    # Text above the input box is conversation, however close to the bottom.
    talk = "● the footer said [Haiku 5.5 | wk:1%]\n" + "─" * 40 + "\n❯ \n" + "─" * 40 + "\n  ⏵⏵ auto mode on\n"
    assert ms.screen_model("claude", talk) is None


def test_the_banner_can_be_left_out():
    banner = "▝▜██████▀  Fable 5.2 · Claude Ultra\n❯ \n"
    assert ms.screen_model("claude", banner, banner=False) is None


def write_log(home, session, *entries):
    project = home / "projects" / "-home-x"
    project.mkdir(parents=True, exist_ok=True)
    with (project / f"{session}.jsonl").open("a") as log:
        for entry in entries:
            log.write(json.dumps(entry) + "\n")


def reply(model, sidechain=False):
    return {"type": "assistant", "isSidechain": sidechain, "message": {"model": model, "content": []}}


def command_output(text, kind="user"):
    text = f"<local-command-stdout>{text}</local-command-stdout>"
    if kind == "system":
        return {"type": "system", "subtype": "local_command", "isSidechain": False, "content": text}
    return {"type": "user", "isSidechain": False, "message": {"role": "user", "content": text}}


def test_claude_session_log_names_the_last_model_used_or_switched_to(tmp_path, monkeypatch):
    monkeypatch.setattr(ms.harnesses, "home", lambda flavor: tmp_path)
    session = "0f0f0f0f-fake-4000-8000-000000000001"
    assert ms.claude_session_model(session) is None  # no log yet
    write_log(tmp_path, session, reply("claude-fable-5-2"), reply("claude-haiku-5-5", sidechain=True),
              {"type": "api-request-blob", "content": "mentions \"model\": claude-sonnet-5-5"},
              {"type": "user", "isSidechain": False, "message": {"content": "Set model to `Sonnet 5.5`?"}})
    assert ms.claude_session_model(session) == "claude-fable-5-2"
    # A switch shows before the next reply does.
    write_log(tmp_path, session, command_output("Set model to `Opus 5.5` for this session only · Fast mode ON"))
    assert ms.claude_session_model(session) == "claude-opus-5-5"
    write_log(tmp_path, session, command_output("Kept model as `Opus 5.5`", "system"), reply("<synthetic>"))
    assert ms.claude_session_model(session) == "claude-opus-5-5"
    write_log(tmp_path, session, reply("claude-sonnet-5-5"))
    assert ms.claude_session_model(session) == "claude-sonnet-5-5"
    assert ms.claude_session_model("../../etc/passwd") is None and ms.claude_session_model(None) is None


def test_conversation_text_does_not_relabel_an_agent():
    talk = "● I could switch to [Opus 5.5 later, or GPT-6-Luna medium · fine\n" + "x\n" * 10 + "❯ \n"
    assert ms.screen_model("claude", talk) is None
    assert ms.screen_model("codex", talk) is None


def test_codex_model_comes_from_its_status_line():
    screen = ("› Ask Codex to do anything\n"
              "  GPT-6.1 Terra high · ~/agent-swarm · Context 0% used · weekly 0% left\n"
              "  ← for agents · ? for shortcuts\n")
    assert ms.screen_model("codex", screen) == "gpt-6.1-terra"


def test_pi_model_comes_from_its_footer():
    reasoning = "~/agents (master)\n0.0%/1.0M (auto)          (openrouter) deepseek/deepseek-v4.1-flash • high\n"
    assert ms.screen_model("pi", reasoning) == "openrouter/deepseek/deepseek-v4.1-flash"
    local = "0.0%/131k (auto)     (local-llama) /mnt/storage/ai/models/b.gguf\n"
    assert ms.screen_model("pi", local) == "local-llama//mnt/storage/ai/models/b.gguf"


def test_pi_in_a_narrow_pane_is_resolved_against_the_shortlist(tmp_path, monkeypatch):
    home = tmp_path / "pi"
    home.mkdir()
    (home / "settings.json").write_text(json.dumps({"enabledModels": [
        "openrouter/thinkingmachines/inkling-2-small:free",
        "local-llama//mnt/storage/ai/models/bonsai/Ternary-Bonsai-2-27B-PQ2_0.gguf",
        "local-llama//mnt/storage/ai/models/bonsai/Ternary-Bonsai-2-27B-PQ4.gguf",
    ]}))
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(home))
    no_provider = "~/oa (main)\n↑5.5M ↓389k $10.718 36.9%/1.0M (auto)      thinkingmachines/inkling-2-small:free • high\n"
    assert ms.screen_model("pi", no_provider) == "openrouter/thinkingmachines/inkling-2-small:free"
    cut = "~/agents$\n↑16k 7.1%/131k (auto)  /mnt/storage/ai/models/bonsai/Ternary-Bonsai-2-27B-PQ2_0.gg\n"
    assert ms.screen_model("pi", cut) == "local-llama//mnt/storage/ai/models/bonsai/Ternary-Bonsai-2-27B-PQ2_0.gguf"
    # Cut so short that two entries fit: no guess.
    ambiguous = "~/agents$\n↑16k 7.1%/131k (auto)  /mnt/storage/ai/models/bonsai/Ternary-Bonsai-2-27B-PQ\n"
    assert ms.screen_model("pi", ambiguous) is None
    unknown = "~/agents$\n7.1%/131k (auto)  someone/else\n"
    assert ms.screen_model("pi", unknown) is None


def test_unknown_harness_or_empty_screen_reads_nothing():
    assert ms.screen_model("hermes", "[Opus 5.5]") is None
    assert ms.screen_model("claude", None) is None


def test_picker_rows_skip_marks_and_find_the_cursor():
    screen = ("1. an old numbered list in the conversation\n"
              "   Select model\n   Switch between Claude models.\n"
              "     1.  Default (recommended)  Opus 5.5 · Best for everyday\n"
              "   ❯ 2.  Sonnet 5.5 ✔           Most efficient\n"
              "     ▸   More models\n")
    rows = ms.picker_rows(screen, "Select model")
    assert [(r.number, r.label, r.cursor, r.more) for r in rows] == [
        (1, "Default", False, False), (2, "Sonnet 5.5", True, False), (3, "More models", False, True)]
    assert ms.picker_rows(screen, "Select Model and Effort") is None


def test_picker_rows_read_a_scrolled_claude_picker():
    # Claude Code 2.1.325 in a short pane: a wrapped label, "↑" for rows
    # hidden above, and "… +N models" for rows folded below.
    top = ("   Select model\n   Switch between Claude models.\n\n"
           "     1.  Default (recommended)  Sonnet 5.5 · Efficient for routine\n"
           "                                tasks\n"
           "   ❯ 2.  Opus 5.5               For complex work and everyday tasks\n"
           "      … +4 models\n\n   ◐ Medium effort (default) ←/→ to adjust\n")
    rows = ms.picker_rows(top, "Select model")
    assert [(r.number, r.label, r.cursor) for r in rows] == [(1, "Default", False), (2, "Opus 5.5", True)]
    assert ms.rows_folded_below(top, "Select model")
    bottom = ("   Select model\n\n"
              "   ↑ 5.  Haiku 5.5              Fastest for quick answers\n"
              "   ❯ ▸   More models\n\n\n   ◐ Medium effort (default) ←/→ to adjust\n")
    rows = ms.picker_rows(bottom, "Select model")
    assert [(r.number, r.label, r.cursor, r.more) for r in rows] == [
        (5, "Haiku 5.5", False, False), (6, "More models", True, True)]
    assert not ms.rows_folded_below(bottom, "Select model")


def test_picker_rows_read_more_models_alone_in_a_short_pane():
    # Captured from Claude Code 2.1.341 in a 56x14 pane, cursor on the last row.
    screen = ("  Select model\n  Your pick is the default for new sessions. For other\n  models, use --model.\n"
              "    ↑ 5 more\n  ❯ ▸   More models\n\n\n")
    assert ms.picker_rows(screen, "Select model") == [ms.Row(6, "More models", True, more=True)]
    assert not ms.rows_folded_below(screen, "Select model")
    one = ("  Select model\n  models, use --model.\n    ↑ 1 more\n"
           "  ❯ 2.  Opus 5.5 ✔             For complex work and\n"
           "                               everyday tasks          ↓\n    ↓ 4 more\n")
    assert ms.picker_rows(one, "Select model") == [ms.Row(2, "Opus 5.5", True)]
    assert ms.rows_folded_below(one, "Select model")



@pytest.mark.parametrize("wanted,label,hit", [
    ("sonnet", "Sonnet 5.5", True),
    ("claude-sonnet-5-5", "Sonnet 5.5", True),
    ("claude-sonnet-5-4", "Sonnet 5.5", False),
    ("default", "Default", True),
    ("opus", "Default", False),
])
def test_claude_rows_match_aliases_and_ids(wanted, label, hit):
    assert ms.row_matches("claude", wanted, label) is hit


def test_codex_rows_match_slugs_exactly():
    assert ms.row_matches("codex", "gpt-6.1-terra", "GPT-6.1 Terra")
    assert not ms.row_matches("codex", "gpt-6-sol", "GPT-6.1-Sol")


# --- driving a fake harness -------------------------------------------------

class FakeHarness:
    """A pane that answers /model the way the real harness does."""

    def __init__(self, flavor, model, open_picker=True, effort="medium", window=None, ask_cache=None):
        self.flavor, self.model, self.open_picker, self.effort = flavor, model, open_picker, effort
        # Claude in a short pane shows only `window` rows of its picker.
        self.window, self.top = window, 0
        # Claude asks before switching once the conversation holds tokens; the
        # dialog names ask_cache instead of the picked row when it is set.
        self.ask_cache, self.pending = ask_cache, None
        self.screen_name = "prompt"
        self.cursor = 0
        self.keys, self.typed = [], []
        self.saved_default = False
        # A pane of `height` rows in a window with `spare` rows to give it.
        self.height, self.spare, self.layouts = 40, 0, []

    # The Node calls model_switch makes.
    def capture(self, pane, tmux_server, colors=False):
        return self.render(), None

    def deliver(self, op_id, pane, tmux_server, text, **kw):
        self.typed.append((text, kw.get("purpose")))
        if text == "/model" and self.open_picker:
            self.screen_name = "models"
            self.cursor = self.rows().index(self.current_row())
            if self.window:
                self.top = max(0, self.cursor - self.window + 1)
        return nodes.Result("ok")

    def grow_pane(self, op_id, pane, tmux_server, rows):
        if self.height >= rows:
            return nodes.Grown("ok", None, self.height, None)
        self.layouts.append(("grown from", self.height))
        self.height = min(rows, self.height + self.spare)
        return nodes.Grown("ok", None, self.height, f"layout-{self.layouts[-1][1]}")

    def restore_layout(self, op_id, pane, tmux_server, layout):
        self.height = int(layout.removeprefix("layout-"))
        self.layouts.append(("restored to", self.height))
        return nodes.Result("ok")

    def send_key(self, op_id, pane, tmux_server, key, **kw):
        self.keys.append(key)
        rows = self.rows()
        if key == "Down":
            self.cursor = min(self.cursor + 1, len(rows) - 1)
        elif key == "Up":
            self.cursor = max(self.cursor - 1, 0)
        elif self.screen_name == "confirm" and key == "Escape":
            # "No, go back": the picker shows again.
            self.pending, self.screen_name = None, "models"
        elif key == "Escape":
            self.escaped_at_prompt = self.screen_name == "prompt"
            self.screen_name = "prompt"
        elif (self.flavor == "claude" and self.screen_name == "models" and key == "s"
              and self.ask_cache is not None):
            self.pending = self.ask_cache
            self.screen_name = "confirm"
        elif self.screen_name == "confirm" and key == "Enter":
            self.model = self.pending
            self.pending, self.screen_name = None, "prompt"
        elif self.flavor == "claude" and self.screen_name == "models" and key in ("s", "Enter"):
            self.model = rows[self.cursor]
            self.saved_default = key == "Enter"
            self.screen_name = "prompt"
        elif self.flavor == "codex" and self.screen_name == "models" and key == "Enter":
            self.picked = rows[self.cursor]
            self.screen_name = "effort"
            self.cursor = 1
        elif self.flavor == "codex" and self.screen_name == "effort" and key in ("s", "Enter"):
            self.model = self.picked
            self.effort = rows[self.cursor].split(" ")[0].lower()
            self.saved_default = key == "Enter"
            self.screen_name = "prompt"
        if self.window:
            self.top = min(max(self.top, self.cursor - self.window + 1), self.cursor)
        return nodes.Result("ok")

    def rows(self):
        if self.screen_name == "effort":
            return ["Low", "Medium (default)", "High"]
        return CLAUDE_ROWS + ["▸ More models"] if self.flavor == "claude" else CODEX_ROWS

    def current_row(self):
        return next(r for r in self.rows() if r.startswith(self.model))

    def render(self):
        lines = ["some conversation"]
        titles = {"claude": "Select model", "codex": "Select Model and Effort"}
        claude = self.flavor == "claude"
        if claude and self.screen_name != "prompt":
            lines.append("▔" * 40)
        if self.screen_name in ("models", "effort"):
            lines.append("  " + (titles[self.flavor] if self.screen_name == "models" else ms.CODEX_EFFORT_TITLE))
            if claude:
                lines.append("  Your pick is the default for new sessions. For other models, use --model.")
            mark = "❯" if claude else "›"
            rows = self.rows()
            shown = range(len(rows))
            if self.window and self.screen_name == "models":
                shown = range(self.top, min(self.top + self.window, len(rows)))
            if shown.start:
                lines.append(f"    ↑ {shown.start} more")
            for i in shown:
                lead = mark if i == self.cursor else " "
                if rows[i].startswith("▸"):
                    lines.append(f"  {lead} {rows[i]}")
                else:
                    lines.append(f"  {lead} {i + 1}. {rows[i]}   description")
                if self.window and i == 0:
                    lines.append("                              that wraps")
            if (hidden := len(rows) - shown.stop) > 0:
                lines.append(f"    ↓ {hidden} more")
            lines.append("  enter select · esc back")
        elif self.screen_name == "confirm":
            lines += [
                "  " + ms.CACHE_CONFIRM_TITLE,
                "  Your next response will be slower and use more tokens",
                "",
                "  This conversation is cached for the current model. Switching to"
                f" {self.pending} means the full history gets re-read.",
                "",
                f"  ❯ 1. Yes, switch to {self.pending}",
                "    2. No, go back",
                "",
                "  enter to confirm · esc to cancel",
            ]
        elif claude:
            lines += ["─" * 40, "❯ ", "─" * 40, f"  /home/x  [{self.model} | wk:95%]"]
        else:
            lines += ["› Ask Codex", f"  {self.model} {self.effort} · ~/x · Context 0% used"]
        # A dialog is drawn from its top; a short pane cuts off the rest.
        # (The real subtitle takes two lines of a 56-column pane.)
        keep = self.height - 2 if claude and self.screen_name != "prompt" else None
        return "\n".join(lines[:keep]) + "\n"


def _pane(fake):
    return ms.Pane(fake, "%9", None, "Enter", fake.flavor)


def no_sleep(_):
    pass


def test_claude_switch_moves_the_cursor_and_applies_for_this_session_only():
    fake = FakeHarness("claude", "Sonnet 5.5")
    assert ms.switch(_pane(fake), "opus", sleep=no_sleep) == "claude-opus-5-5"
    assert fake.typed == [("/model", "command")]
    assert fake.keys == ["Up", "Up", "s"]
    assert not fake.saved_default


def test_claude_switch_scrolls_down_to_a_folded_row():
    # The owner's case: Opus is current, the pane shows rows 1-2 and folds
    # "… +4 models", and Sonnet (row 4) is hidden below.
    fake = FakeHarness("claude", "Opus 5.5", window=2)
    fake.screen_name, fake.cursor = "models", 1
    assert "↓ 4 more" in fake.render() and "Sonnet" not in fake.render()
    fake.screen_name = "prompt"
    assert ms.switch(_pane(fake), "sonnet", sleep=no_sleep) == "claude-sonnet-5-5"
    assert fake.keys == ["Down", "Down", "s"]
    assert not fake.saved_default


def test_cache_confirm_names_the_model_it_would_switch_to():
    # Captured from Claude Code 2.1.327 after `/model`, a pick, then `s`.
    screen = ("  Switch model?\n"
              "  Your next response will be slower and use more tokens\n"
              "  This conversation is cached for the current model. Switching to Sonnet 5.5\n"
              "  means the full history gets re-read.\n"
              "  ❯ 1. Yes, switch to Sonnet 5.5\n"
              "    2. No, go back\n"
              "  Enter to confirm · Esc to cancel\n")
    assert ms.cache_confirm_model(screen) == "Sonnet 5.5"
    # An overwritten line: the row is gone, the sentence above still names it.
    assert ms.cache_confirm_model(screen.replace("  ❯ 1. Yes, switch to Sonnet 5.5\n", "")) == "Sonnet 5.5"
    assert ms.cache_confirm_model("❯ \n  /home/x  [Sonnet 5.5 | wk:95%]\n") is None
    # Conversation text that mentions the dialog is not the dialog.
    assert ms.cache_confirm_model("Switch model? I once saw that prompt\n") is None


def test_cache_confirm_reads_one_line_and_wrapped_sentences():
    # Captured from Claude Code 2.1.341. A wide pane keeps the sentence on
    # one line, full stop included; a 56-column pane wraps inside it.
    wide = ("  Switch model?\n  Your next response will be slower and use more tokens\n\n"
            "  This conversation is cached for the current model. Switching to Opus 5.5 means the full"
            " history gets re-read.\n\n")
    narrow = ("  Switch model?\n  Your next response will be slower and use more\n  tokens\n\n"
              "  This conversation is cached for the current model.\n"
              "  Switching to Opus 5.5 means the full history gets\n  re-read.\n\n")
    row = "  ❯ 1. Yes, switch to Opus 5.5\n    2. No, go back\n"
    for screen in (wide, wide + row, narrow, narrow + row):
        assert ms.cache_confirm_model(screen) == "Opus 5.5"
    # Cut off above the sentence (a 56x6 pane): the dialog names no model.
    assert ms.cache_confirm_model("  Switch model?\n  Your next response will be slower and use more\n") is None


def test_open_dialog_knows_a_cut_off_dialog_from_a_quoted_one():
    rule = "▔" * 56 + "\n"
    # A 56x6 pane shows the picker's first lines and no row.
    short = "\n  ⎿  Kept model as Opus 5.5\n" + rule + ("  Select model\n  Your pick is the default for new "
             "sessions. For other\n  models, use --model.                                 ↓\n")
    assert ms.open_dialog("claude", short) == "Select model"
    assert ms.open_dialog("claude", "✻ Crunched\n" + rule + "  Switch model?\n  Your next response\n") == "Switch model?"
    # The same lines in an agent's conversation have its input box under them.
    quoted = short + "● that was the picker\n" + "─" * 56 + "\n❯ \n" + "─" * 56 + "\n  ⏵⏵ auto mode on\n"
    assert ms.open_dialog("claude", quoted) is None
    assert ms.open_dialog("claude", "  Select model\n  ❯ 1. Opus 5.5\n") is None  # no rule above
    assert ms.open_dialog("claude", "❯ \n  /home/x  [Opus 5.5 | wk:1%]\n") is None


def test_claude_switch_grows_a_short_pane_and_puts_it_back():
    # cormorant's pane: 6 rows, in a window with 10 more to borrow.
    fake = FakeHarness("claude", "Fable 5.2")
    fake.height, fake.spare = 6, 10
    fake.screen_name = "models"
    assert "1." not in fake.render() and "Select model" in fake.render()  # no row fits in 6 rows
    fake.screen_name = "prompt"
    assert ms.switch(_pane(fake), "claude-opus-5-5", sleep=no_sleep) == "claude-opus-5-5"
    assert fake.layouts == [("grown from", 6), ("restored to", 6)]
    assert fake.keys == ["Up", "s"] and not fake.saved_default


def test_claude_switch_in_a_window_with_no_room_fails_before_it_types():
    fake = FakeHarness("claude", "Fable 5.2")
    fake.height, fake.spare = 6, 3
    with pytest.raises(ms.SwitchFailed, match="9 rows high.*need 12"):
        ms.switch(_pane(fake), "opus", sleep=no_sleep)
    assert fake.typed == [] and fake.keys == []
    assert fake.layouts == [("grown from", 6), ("restored to", 6)]


def test_claude_switch_closes_a_picker_left_open_before_it_types():
    fake = FakeHarness("claude", "Fable 5.2", ask_cache="Opus 5.5")
    fake.screen_name, fake.pending = "confirm", "Sonnet 5.5"  # an earlier switch stopped here
    assert ms.switch(_pane(fake), "opus", sleep=no_sleep) == "claude-opus-5-5"
    # Escape left the confirmation, Escape closed the picker, then a fresh /model.
    assert fake.keys[:2] == ["Escape", "Escape"] and fake.typed == [("/model", "command")]
    assert not getattr(fake, "escaped_at_prompt", False)


def test_a_switch_that_cannot_close_its_dialog_says_so(monkeypatch):
    monkeypatch.setattr(ms, "STEP_TIMEOUT", 0.0)
    fake = FakeHarness("claude", "Sonnet 5.5")
    press = fake.send_key
    fake.send_key = lambda op_id, pane, server, key, **kw: nodes.Result("ok") if key == "Escape" else press(
        op_id, pane, server, key)
    with pytest.raises(ms.SwitchFailed, match="nonsense is not in the picker.*'Select model' is still open"):
        ms.switch(_pane(fake), "nonsense", sleep=no_sleep)


def test_claude_refused_full_model_id_suggests_restart():
    fake = FakeHarness("claude", "Opus 5.5")
    with pytest.raises(
        ms.SwitchFailed,
        match=(
            r"claude-opus-5-6 is not in the picker .*"
            r"this agent's Claude Code is older than that model; restart the agent first"
        ),
    ):
        ms.switch(_pane(fake), "claude-opus-5-6", sleep=no_sleep)


def test_the_switch_reads_its_result_over_a_stale_banner():
    # The banner names the model the session started with; the last
    # "Set model to" line names the one it runs now.
    screen = ("▝▜██████▀  Opus 5.5 · Claude Ultra\n❯ /model\n"
              "  ⎿  Set model to Fable 5.2 for this session only\n" + "─" * 40 + "\n❯ \n" + "─" * 40 + "\n")
    assert ms._shows("claude", "fable", screen) == "claude-fable-5-2"
    assert ms._shows("claude", "opus", screen) == "claude-opus-5-5"  # nothing newer says otherwise
    assert ms._shows("claude", "sonnet", screen) is None


def test_claude_switch_accepts_the_confirmation_for_the_model_it_asked_for():
    fake = FakeHarness("claude", "Opus 5.5", ask_cache="Sonnet 5.5")
    assert ms.switch(_pane(fake), "sonnet", sleep=no_sleep) == "claude-sonnet-5-5"
    # "Yes, switch to Sonnet 5.5" was focused, so Enter accepted it, once.
    assert fake.keys == ["Down", "Down", "s", "Enter"]
    assert fake.model == "Sonnet 5.5" and not fake.saved_default


def test_claude_switch_never_accepts_a_confirmation_for_another_model():
    # A stale dialog from a previous pick must not switch to the wrong model.
    fake = FakeHarness("claude", "Opus 5.5", ask_cache="Fable 5.2")
    with pytest.raises(ms.SwitchFailed, match=r"confirm switching to Fable 5.2, not sonnet"):
        ms.switch(_pane(fake), "sonnet", sleep=no_sleep)
    assert "Enter" not in fake.keys and fake.model == "Opus 5.5"
    # It backed out: the confirmation, then the picker behind it.
    assert fake.keys[-2:] == ["Escape", "Escape"] and fake.screen_name == "prompt"
    assert not getattr(fake, "escaped_at_prompt", False)


def test_claude_switch_takes_a_confirmation_for_the_default_model():
    fake = FakeHarness("claude", "Sonnet 5.5", ask_cache="Opus 5.5")
    assert ms.switch(_pane(fake), "default", sleep=no_sleep) == "claude-opus-5-5"
    assert fake.keys[-1] == "Enter"


def test_claude_switch_scrolls_up_to_a_row_hidden_above():
    # Haiku is current; Opus sits above the visible rows. The switch looks
    # below first, finds only "More models", then walks up.
    fake = FakeHarness("claude", "Haiku 5.5", window=2)
    assert ms.switch(_pane(fake), "opus", sleep=no_sleep) == "claude-opus-5-5"
    assert fake.keys == ["Down", "Up", "Up", "Up", "Up", "s"]


def test_claude_switch_never_picks_more_models():
    fake = FakeHarness("claude", "Opus 5.5", window=2)
    with pytest.raises(ms.SwitchFailed, match=r"it lists: Default, Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5\)$") as failed:
        ms.switch(_pane(fake), "nonsense", sleep=no_sleep)
    assert "More" not in str(failed.value)
    assert fake.keys[-1] == "Escape" and "s" not in fake.keys and "Enter" not in fake.keys
    assert fake.model == "Opus 5.5"


def test_codex_switch_keeps_the_agents_reasoning_level_for_this_session_only():
    fake = FakeHarness("codex", "GPT-6.1-Sol", effort="high")
    assert ms.switch(_pane(fake), "gpt-6-luna", sleep=no_sleep) == "gpt-6-luna"
    # The level screen opens on the model's default (Medium); High is kept.
    assert fake.keys == ["Down", "Down", "Down", "Enter", "Down", "s"]
    assert (fake.effort, fake.saved_default) == ("high", False)


def test_codex_takes_the_models_default_level_when_the_old_one_is_not_offered():
    fake = FakeHarness("codex", "GPT-6.1-Sol", effort="ultra")
    assert ms.switch(_pane(fake), "gpt-6-astra", sleep=no_sleep) == "gpt-6-astra"
    assert fake.keys == ["Down", "Enter", "s"]
    assert fake.effort == "medium"


class FakePi:
    """Pi's /model picker: saved models first, Tab for the whole catalog.

    Like Pi's command autocomplete, the first Enter after "/model" can be
    taken by the completion menu instead of running the command.
    """

    flavor = "pi"

    def __init__(self, model, saved, catalog, autocomplete=True):
        self.model, self.saved, self.catalog = model, saved, catalog
        self.autocomplete = autocomplete
        self.open, self.scope, self.query, self.cursor = False, "scoped", "", 0
        self.keys, self.typed = [], []

    def capture(self, pane, tmux_server, colors=False):
        return self.render(), None

    def deliver(self, op_id, pane, tmux_server, text, **kw):
        self.typed.append((text, kw.get("purpose")))
        if text == "/model" and not self.autocomplete:
            self.open_picker()
        return nodes.Result("ok")

    def open_picker(self):
        self.open, self.scope, self.query = True, "scoped", ""
        self.cursor = max(0, self.rows().index(self.model)) if self.model in self.rows() else 0

    def send_key(self, op_id, pane, tmux_server, key, literal=False, **kw):
        self.keys.append(("text", key) if literal else key)
        rows = self.rows()
        if literal:
            self.query += key
            self.cursor = 0
        elif not self.open:
            if key == "Enter":
                self.open_picker()
        elif key == "Tab":
            self.scope = "all" if self.scope == "scoped" else "scoped"
            self.cursor = 0
        elif key == "Down":
            self.cursor = min(self.cursor + 1, len(rows) - 1)
        elif key == "Up":
            self.cursor = max(self.cursor - 1, 0)
        elif key == "Escape":
            self.open = False
        elif key == "Enter" and rows:
            self.model, self.open = rows[self.cursor], False
        return nodes.Result("ok")

    def rows(self):
        pool = self.saved if self.scope == "scoped" else self.catalog
        words = self.query.lower().replace("/", " ").split()
        return [m for m in pool if all(w in m.lower() for w in words)]

    def render(self):
        provider, model = self.model.split("/", 1)
        lines = ["earlier output"]
        if self.open:
            lines += ["Scope: all | scoped", "tab scope (all/scoped)", "", f"> {self.query}", ""]
            rows = self.rows()
            for i, row in enumerate(rows):
                p, m = row.split("/", 1)
                lines.append(f"{'→' if i == self.cursor else ' '} {'✓ ' if row == self.model else '  '}{m} [{p}]")
            if not rows:
                lines.append("  No matching models")
            lines += ["", "  Enter to select · Ctrl+S to set as default · Escape/Ctrl+C to cancel"]
        lines += ["~/x", f"0.0%/1.0M (auto)      ({provider}) {model} • high"]
        return "\n".join(lines) + "\n"


PI_SAVED = ["openai-codex/gpt-6.1-sol", "openrouter/meta/muse-spark-1.3", "openrouter/thinkingmachines/inkling-2-small"]
PI_CATALOG = PI_SAVED + ["openrouter/thinkingmachines/inkling-small", "openrouter/thinkingmachines/inkling-small:batch"]


def test_pi_switch_picks_the_exact_saved_model_in_the_picker():
    fake = FakePi("openai-codex/gpt-6.1-sol", PI_SAVED, PI_CATALOG)
    wanted = "openrouter/thinkingmachines/inkling-2-small"
    assert ms.switch(_pane(fake), wanted, sleep=no_sleep) == wanted
    # No automatic resubmit: the Enter that autocomplete took is pressed once more.
    assert fake.typed == [("/model", "command")]
    assert fake.keys == ["Enter", ("text", wanted), "Enter"]


def test_pi_switch_looks_in_the_whole_catalog_for_a_model_that_is_not_saved():
    # Pi's /model autocomplete would have swapped in the saved near match
    # inkling-2-small; the picker only takes an exact row.
    fake = FakePi("openai-codex/gpt-6.1-sol", PI_SAVED, PI_CATALOG, autocomplete=False)
    wanted = "openrouter/thinkingmachines/inkling-small"
    assert ms.switch(_pane(fake), wanted, sleep=no_sleep) == wanted
    assert fake.keys == [("text", wanted), "Tab", "Enter"]


def test_pi_switch_moves_past_near_matches_to_the_exact_row():
    catalog = ["openrouter/thinkingmachines/inkling-small:batch", "openrouter/thinkingmachines/inkling-small"]
    fake = FakePi("openai-codex/gpt-6.1-sol", [], catalog, autocomplete=False)
    assert ms.switch(_pane(fake), "openrouter/thinkingmachines/inkling-small", sleep=no_sleep)
    assert fake.keys[-2:] == ["Down", "Enter"]


def test_pi_switch_to_an_unknown_model_closes_the_picker_and_says_to_restart():
    fake = FakePi("openai-codex/gpt-6.1-sol", PI_SAVED, PI_CATALOG, autocomplete=False)
    with pytest.raises(ms.SwitchFailed, match="does not list openrouter/x/new.*restart the agent"):
        ms.switch(_pane(fake), "openrouter/x/new", sleep=no_sleep)
    assert fake.keys[-1] == "Escape" and not fake.open
    assert fake.model == "openai-codex/gpt-6.1-sol"


def test_pi_switch_closes_a_picker_left_open_first():
    fake = FakePi("openai-codex/gpt-6.1-sol", PI_SAVED, PI_CATALOG, autocomplete=False)
    fake.open_picker()
    fake.query = "inkling"
    wanted = "openrouter/meta/muse-spark-1.3"
    assert ms.switch(_pane(fake), wanted, sleep=no_sleep) == wanted
    assert fake.keys == ["Escape", ("text", wanted), "Enter"]


def test_pi_picker_reads_local_models_with_a_display_name():
    screen = ("tab scope (all/scoped)\n\n> \n\n"
              "    gpt-6.1-sol [openai-codex] · default\n"
              "→ ✓ thinkingmachines/inkling-2-small [openrouter]\n"
              "    /mnt/m/b.gguf (Ternary Bonsai 2 27B Local) [local-llama]\n  (10/11)\n")
    query, rows = ms.pi_picker(screen)
    assert query == ""
    assert [(r.label, r.cursor) for r in rows] == [
        ("openai-codex/gpt-6.1-sol", False),
        ("openrouter/thinkingmachines/inkling-2-small", True), ("local-llama//mnt/m/b.gguf", False)]


def test_a_model_missing_from_the_picker_closes_it_and_says_what_is_there():
    fake = FakeHarness("claude", "Sonnet 5.5")
    with pytest.raises(ms.SwitchFailed, match="nonsense is not in the picker .*Opus 5.5"):
        ms.switch(_pane(fake), "nonsense", sleep=no_sleep)
    assert fake.keys == ["Escape"] and fake.model == "Sonnet 5.5"


def test_no_picker_means_no_escape(monkeypatch):
    # Escape would interrupt a working agent; only an open picker gets one.
    monkeypatch.setattr(ms, "STEP_TIMEOUT", 0.0)
    fake = FakeHarness("claude", "Sonnet 5.5", open_picker=False)
    with pytest.raises(ms.SwitchFailed, match="Select model.* picker") as failed:
        ms.switch(_pane(fake), "opus", sleep=no_sleep)
    assert fake.keys == []
    assert "Sonnet 5.5" in failed.value.screen


# --- the endpoint ---------------------------------------------------------

@pytest.fixture()
def switched(monkeypatch):
    calls = []

    def fake_change(pane, wanted, effort=None, sleep=None):
        calls.append((pane.pane, pane.flavor, wanted) + ((effort,) if effort else ()))
        return ms.Changed(f"seen-{wanted}" if wanted else None, effort)

    monkeypatch.setattr(ms, "change", fake_change)
    return calls


def _team_of_two(client):
    queen = register(client, "0:0.0", flavor="claude")
    worker = register(client, "0:1.0", flavor="codex")
    team = client.post("/teams", json={"name": "hive"}).json()["team"]
    for user in (queen, worker):
        client.post(f"/agents/{user}/team", json={"team_id": team["id"]})
    client.patch(f"/teams/{team['id']}", json={"queen": queen})
    return queen, worker


def test_owner_switches_an_agent_and_the_label_follows(client, switched):
    _, worker = _team_of_two(client)
    r = client.post(f"/agents/{worker}/switch-model", json={"model": "gpt-6-luna"})
    assert r.status_code == 200, r.text
    assert switched == [("0:1.0", "codex", "gpt-6-luna")]
    assert r.json()["model"] == "seen-gpt-6-luna"
    worker_row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == worker)
    assert worker_row["model"] == "seen-gpt-6-luna"


def test_a_queen_switches_its_team_but_nobody_else_can(client, switched):
    queen, worker = _team_of_two(client)
    as_queen = {"model": "gpt-6-luna", "tmux_pane": "0:0.0", "pane_verified": True, "pane_in_tree": True}
    # Only from inside the queen's own pane, not a host that names it.
    r = client.post(f"/agents/{worker}/switch-model", json={**as_queen, "pane_in_tree": None})
    assert r.status_code == 403 and "own pane" in r.json()["detail"]["error"]
    assert client.post(f"/agents/{worker}/switch-model", json=as_queen).status_code == 200
    as_worker = {"model": "opus", "tmux_pane": "0:1.0", "pane_verified": True, "pane_in_tree": True}
    assert client.post(f"/agents/{queen}/switch-model", json=as_worker).status_code == 403
    # A queen switching itself would type into its own turn.
    assert client.post(f"/agents/{queen}/switch-model", json={**as_queen, "model": "opus"}).status_code == 403
    assert switched == [("0:1.0", "codex", "gpt-6-luna")]


def test_switch_refuses_unsupported_harnesses_dead_panes_and_reports_failures(client, monkeypatch):
    hermes = register(client, "0:0.0", flavor="hermes")
    assert client.post(f"/agents/{hermes}/switch-model", json={"model": "x"}).status_code == 422
    pi = register(client, "0:1.0", flavor="pi")
    assert client.post(f"/agents/{pi}/switch-model", json={"model": "sonnet"}).status_code == 422
    client.delete(f"/recipients/{pi}")
    shell = register(client, "0:2.0", flavor="claude")
    assert client.post(f"/agents/{shell}/switch-model", json={"model": "opus"}).status_code == 409
    assert client.post("/agents/ghost/switch-model", json={"model": "opus"}).status_code == 404

    warned = []
    monkeypatch.setattr(agents_routes.log, "warning", lambda msg, *args: warned.append(msg % args))

    def broken(pane, wanted, effort=None, sleep=None):
        raise ms.SwitchFailed("timed out waiting for the /model picker", "line 1\nline 2")

    monkeypatch.setattr(ms, "change", broken)
    claude = register(client, "0:1.0", flavor="claude")
    r = client.post(f"/agents/{claude}/switch-model", json={"model": "opus"})
    assert r.status_code == 502
    assert r.json()["detail"] == {"error": "timed out waiting for the /model picker", "screen": "line 1\nline 2"}
    # The hub's log says why, without the agent's screen.
    assert len(warned) == 1 and claude in warned[0] and "/model picker" in warned[0] and "line 1" not in warned[0]


def test_monitor_keeps_the_label_in_step_with_the_screen(client, monkeypatch):
    user = register(client, "0:1.0", flavor="claude", model="claude-opus-5-5")
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: ("❯ \n  /x  [Haiku 5.5 | wk:1%]\n", None))
    import asyncio
    asyncio.run(client.app.state.hub.monitor_tick())
    row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == user)
    assert row["model"] == "claude-haiku-5-5"


def test_monitor_reads_the_session_log_when_the_screen_shows_no_status_line(client, monkeypatch, tmp_path):
    # cormorant's 56x6 pane: a spinner and the input box, no status line.
    import asyncio
    monkeypatch.setattr(ms.harnesses, "home", lambda flavor: tmp_path)
    session = "0f0f0f0f-fake-4000-8000-000000000002"
    user = register(client, "0:1.0", flavor="claude", model="claude-fable-5-2", agent_id=session)
    screen = "▝▜██████▀  Fable 5.2 · Claude Ultra\n✢ Mustering…\n" + "─" * 30 + "\n❯ \n"
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (screen, None))

    def stored():
        asyncio.run(client.app.state.hub.monitor_tick())
        return next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == user)["model"]

    assert stored() == "claude-fable-5-2"
    # The owner switches by hand; the banner still names the old model.
    write_log(tmp_path, session, reply("claude-fable-5-2"),
              command_output("Set model to `Opus 5.5` and saved as your default for new sessions"))
    assert stored() == "claude-opus-5-5"


@pytest.fixture()
def slow_switch(monkeypatch):
    """A switch that stays in the picker until the test lets it finish."""
    import threading

    opened, finish = threading.Event(), threading.Event()

    def fake_change(pane, wanted, effort=None, sleep=None):
        opened.set()
        assert finish.wait(10)
        return ms.Changed(f"seen-{wanted}", None)

    monkeypatch.setattr(ms, "change", fake_change)
    return opened, finish


def _switch_in_background(client, worker, opened):
    import threading

    results = []
    thread = threading.Thread(
        target=lambda: results.append(client.post(f"/agents/{worker}/switch-model", json={"model": "gpt-6-luna"}))
    )
    thread.start()
    assert opened.wait(10)
    return thread, results


def test_a_message_waits_for_an_open_model_picker(client, slow_switch):
    """A paste into the picker is dropped and its Enter picks a model."""
    import threading

    opened, finish = slow_switch
    queen, worker = _team_of_two(client)
    switching, switched = _switch_in_background(client, worker, opened)
    before = len(client._calls)
    sent = []
    sending = threading.Thread(target=lambda: sent.append(client.post(
        "/owner/send", json={"recipient": worker, "content": "hello"})))
    sending.start()
    sending.join(0.5)
    assert sending.is_alive() and len(client._calls) == before
    finish.set()
    switching.join(10)
    sending.join(10)
    assert switched[0].status_code == 200, switched[0].text
    assert sent[0].json()["status"] == "delivered"
    assert [call[0] for call in client._calls[before:]] == ["0:1.0"]


def test_a_message_is_held_while_the_model_picker_stays_open(client, slow_switch, monkeypatch):
    monkeypatch.setattr(ms, "PANE_HOLD_SECONDS", 0.2)
    opened, finish = slow_switch
    queen, worker = _team_of_two(client)
    switching, switched = _switch_in_background(client, worker, opened)
    before = len(client._calls)
    try:
        r = client.post("/owner/send", json={"recipient": worker, "content": "hello", "client_id": "c1"})
        assert r.json()["status"] == "held"
        assert "another input to its pane" in r.json()["delivery_error"]
        assert len(client._calls) == before
        # A message to another agent is not held.
        assert client.post("/owner/send", json={"recipient": queen, "content": "hi"}).json()["status"] == "delivered"
    finally:
        finish.set()
        switching.join(10)
    again = client.post("/owner/send", json={"recipient": worker, "content": "hello", "client_id": "c1"})
    assert again.json()["status"] == "delivered"
