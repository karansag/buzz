"""Switching an agent's model through its harness's own /model UI."""
import json

import pytest

from agent_swarm import model_switch as ms
from agent_swarm import nodes, tmux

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

    # The Node calls model_switch makes.
    def capture(self, pane, tmux_server, colors=False):
        return self.render(), None

    def deliver(self, op_id, pane, tmux_server, text, **kw):
        self.typed.append((text, kw.get("retry_submit")))
        if text == "/model" and self.open_picker:
            self.screen_name = "models"
            self.cursor = self.rows().index(self.current_row())
            if self.window:
                self.top = max(0, self.cursor - self.window + 1)
        return nodes.Result("ok")

    def send_key(self, op_id, pane, tmux_server, key):
        self.keys.append(key)
        rows = self.rows()
        if key == "Down":
            self.cursor = min(self.cursor + 1, len(rows) - 1)
        elif key == "Up":
            self.cursor = max(self.cursor - 1, 0)
        elif key == "Escape":
            self.screen_name = "prompt"
        elif (self.flavor == "claude" and self.screen_name == "models" and key == "s"
              and self.ask_cache is not None):
            self.pending = self.ask_cache
            self.screen_name = "confirm"
        elif self.screen_name == "confirm" and key == "Enter":
            self.model = self.pending
            self.pending, self.screen_name = None, "prompt"
        elif self.screen_name == "confirm" and key == "Escape":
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
        if self.screen_name in ("models", "effort"):
            lines.append("  " + (titles[self.flavor] if self.screen_name == "models" else ms.CODEX_EFFORT_TITLE))
            mark = "❯" if self.flavor == "claude" else "›"
            rows = self.rows()
            shown = range(len(rows))
            if self.window and self.screen_name == "models":
                shown = range(self.top, min(self.top + self.window, len(rows)))
            for i in shown:
                lead = mark if i == self.cursor else "↑" if i == self.top and self.top > 0 else " "
                if rows[i].startswith("▸"):
                    lines.append(f"  {lead} {rows[i]}")
                else:
                    lines.append(f"  {lead} {i + 1}. {rows[i]}   description")
                if self.window and i == 0:
                    lines.append("                              that wraps")
            if (hidden := len(rows) - shown.stop) > 0:
                lines.append(f"     … +{hidden} model{'s' if hidden > 1 else ''}")
            lines.append("  enter select · esc back")
        elif self.screen_name == "confirm":
            lines += [
                "  " + ms.CACHE_CONFIRM_TITLE,
                "  Your next response will be slower and use more tokens",
                "  This conversation is cached for the current model. Switching to",
                f"  {self.pending} means the full history gets re-read.",
                f"  ❯ 1. Yes, switch to {self.pending}",
                "    2. No, go back",
                "  Enter to confirm · Esc to cancel",
            ]
        elif self.flavor == "claude":
            lines += ["❯ ", f"  /home/x  [{self.model} | wk:95%]"]
        else:
            lines += ["› Ask Codex", f"  {self.model} {self.effort} · ~/x · Context 0% used"]
        return "\n".join(lines) + "\n"


def _pane(fake):
    return ms.Pane(fake, "%9", None, "Enter", fake.flavor)


def no_sleep(_):
    pass


def test_claude_switch_moves_the_cursor_and_applies_for_this_session_only():
    fake = FakeHarness("claude", "Sonnet 5.5")
    assert ms.switch(_pane(fake), "opus", sleep=no_sleep) == "claude-opus-5-5"
    assert fake.typed == [("/model", False)]
    assert fake.keys == ["Up", "Up", "s"]
    assert not fake.saved_default


def test_claude_switch_scrolls_down_to_a_folded_row():
    # The owner's case: Opus is current, the pane shows rows 1-2 and folds
    # "… +4 models", and Sonnet (row 4) is hidden below.
    fake = FakeHarness("claude", "Opus 5.5", window=2)
    fake.screen_name, fake.cursor = "models", 1
    assert "… +4 models" in fake.render() and "Sonnet" not in fake.render()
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
        self.typed.append((text, kw.get("retry_submit")))
        if text == "/model" and not self.autocomplete:
            self.open_picker()
        return nodes.Result("ok")

    def open_picker(self):
        self.open, self.scope, self.query = True, "scoped", ""
        self.cursor = max(0, self.rows().index(self.model)) if self.model in self.rows() else 0

    def send_key(self, op_id, pane, tmux_server, key, literal=False):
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
    assert fake.typed == [("/model", False)]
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

    def fake_switch(pane, wanted, sleep=None):
        calls.append((pane.pane, pane.flavor, wanted))
        return f"seen-{wanted}"

    monkeypatch.setattr(ms, "switch", fake_switch)
    return calls


def _team_of_two(client):
    queen = client.post("/register", json={"tmux_pane": "0:0.0", "flavor": "claude"}).json()["user_id"]
    worker = client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "codex"}).json()["user_id"]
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


def test_a_queen_switches_her_team_but_nobody_else_can(client, switched):
    queen, worker = _team_of_two(client)
    as_queen = {"model": "gpt-6-luna", "tmux_pane": "0:0.0", "pane_verified": True}
    assert client.post(f"/agents/{worker}/switch-model", json=as_queen).status_code == 200
    as_worker = {"model": "opus", "tmux_pane": "0:1.0", "pane_verified": True}
    assert client.post(f"/agents/{queen}/switch-model", json=as_worker).status_code == 403
    # A queen switching herself would type into her own turn.
    assert client.post(f"/agents/{queen}/switch-model", json={**as_queen, "model": "opus"}).status_code == 403
    assert switched == [("0:1.0", "codex", "gpt-6-luna")]


def test_switch_refuses_unsupported_harnesses_dead_panes_and_reports_failures(client, monkeypatch):
    hermes = client.post("/register", json={"tmux_pane": "0:0.0", "flavor": "hermes"}).json()["user_id"]
    assert client.post(f"/agents/{hermes}/switch-model", json={"model": "x"}).status_code == 422
    pi = client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "pi"}).json()["user_id"]
    assert client.post(f"/agents/{pi}/switch-model", json={"model": "sonnet"}).status_code == 422
    client.delete(f"/recipients/{pi}")
    shell = client.post("/register", json={"tmux_pane": "0:2.0", "flavor": "claude"}).json()["user_id"]
    assert client.post(f"/agents/{shell}/switch-model", json={"model": "opus"}).status_code == 409
    assert client.post("/agents/ghost/switch-model", json={"model": "opus"}).status_code == 404

    def broken(pane, wanted, sleep=None):
        raise ms.SwitchFailed("timed out waiting for the /model picker", "line 1\nline 2")

    monkeypatch.setattr(ms, "switch", broken)
    claude = client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "claude"}).json()["user_id"]
    r = client.post(f"/agents/{claude}/switch-model", json={"model": "opus"})
    assert r.status_code == 502
    assert r.json()["detail"] == {"error": "timed out waiting for the /model picker", "screen": "line 1\nline 2"}


def test_monitor_keeps_the_label_in_step_with_the_screen(client, monkeypatch):
    user = client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "claude", "model": "claude-opus-5-5"}).json()["user_id"]
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: ("❯ \n  /x  [Haiku 5.5 | wk:1%]\n", None))
    import asyncio
    asyncio.run(client.app.state.hub.monitor_tick())
    row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == user)
    assert row["model"] == "claude-haiku-5-5"


@pytest.fixture()
def slow_switch(monkeypatch):
    """A switch that stays in the picker until the test lets it finish."""
    import threading

    opened, finish = threading.Event(), threading.Event()

    def fake_switch(pane, wanted, sleep=None):
        opened.set()
        assert finish.wait(10)
        return f"seen-{wanted}"

    monkeypatch.setattr(ms, "switch", fake_switch)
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


def test_a_message_fails_when_the_model_picker_stays_open(client, slow_switch, monkeypatch):
    monkeypatch.setattr(ms, "PANE_HOLD_SECONDS", 0.2)
    opened, finish = slow_switch
    queen, worker = _team_of_two(client)
    switching, switched = _switch_in_background(client, worker, opened)
    before = len(client._calls)
    try:
        r = client.post("/owner/send", json={"recipient": worker, "content": "hello", "client_id": "c1"})
        assert r.json()["status"] == "failed"
        assert "switching" in r.json()["delivery_error"]
        assert len(client._calls) == before
        # A message to another agent is not held.
        assert client.post("/owner/send", json={"recipient": queen, "content": "hi"}).json()["status"] == "delivered"
    finally:
        finish.set()
        switching.join(10)
    again = client.post("/owner/send", json={"recipient": worker, "content": "hello", "client_id": "c1"})
    assert again.json()["status"] == "delivered"
