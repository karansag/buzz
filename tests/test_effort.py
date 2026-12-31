"""Reasoning effort: at spawn, read off each harness, and changed in a session.

Screens are trimmed copies of what Claude Code 2.1.341, Codex 0.169.1 (and
0.177.3 for gpt-6.3-astra) and Pi 1.6.0 drew in scratch sessions.
"""
import json
import sqlite3

import pytest

from agent_swarm import db, handoff, harnesses, nodes, restore
from agent_swarm import model_switch as ms
from tests.helpers import register

LEVELS = ["low", "medium", "high", "xhigh", "max"]
CODEX_MODELS = [
    {"slug": "gpt-6.2-sol", "display_name": "GPT-6.2-Sol", "visibility": "list",
     "supported_reasoning_levels": [{"effort": e} for e in ("low", "medium", "high", "xhigh", "max", "ultra")]},
    {"slug": "gpt-6-luna", "display_name": "GPT-6-Luna", "visibility": "list",
     "supported_reasoning_levels": [{"effort": e} for e in ("low", "medium", "high")]},
]
AGY_CATALOG = (
    "gemini-4-neon-high\tGemini 4 Neon (High)\n"
    "gemini-4-neon-medium\tGemini 4 Neon (Medium)\n"
    "gemini-4-carbon-medium\tGemini 4 Carbon (Medium)\n"
    "gemini-4-carbon-high\tGemini 4 Carbon (High)\n"
)


@pytest.fixture(autouse=True)
def harness_homes(tmp_path, monkeypatch):
    """Each harness reads its catalog from a folder of the test's own."""
    codex = tmp_path / "codex-home"
    codex.mkdir()
    (codex / "models_cache.json").write_text(json.dumps({"models": CODEX_MODELS}))
    monkeypatch.setenv("CODEX_HOME", str(codex))
    monkeypatch.setattr(ms, "_codex_names", None)
    agy = tmp_path / "agy-home"
    agy.mkdir()
    (agy / "settings.json").write_text(json.dumps({"model": "Gemini 4 Neon (Medium)"}))
    monkeypatch.setenv("ANTIGRAVITY_APP_DATA_DIR", str(agy))
    monkeypatch.setattr(harnesses, "_agy_models_output", lambda: AGY_CATALOG)
    monkeypatch.setattr(harnesses, "_agy_models", None)
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude-home"))
    monkeypatch.setattr(harnesses, "harness_accepts", lambda binary, flag: False)
    # A step that never shows up is waited for in real time.
    monkeypatch.setattr(ms, "STEP_TIMEOUT", 0.3)


def no_sleep(_):
    pass


# --- the table: levels and launch flags -----------------------------------

def test_each_harness_sets_the_level_at_launch_in_its_own_way():
    assert harnesses.spawn_launch_command("claude", "opus", effort="low") == (
        "claude --model opus --effort low --permission-mode auto")
    assert "-c model_reasoning_effort=high --yolo" in harnesses.spawn_launch_command("codex", effort="high")
    assert harnesses.spawn_launch_command("pi", effort="minimal") == "pi --thinking minimal"
    # agy's level is the end of its model id; --effort beside an id of another level drops the model.
    assert "--effort" not in harnesses.spawn_launch_command("agy", "gemini-4-carbon-high", effort="high")
    assert harnesses.spawn_launch_command("hermes", effort="high") == "hermes --yolo --accept-hooks"


def test_levels_come_from_the_model_where_the_harness_lists_them():
    assert harnesses.effort_levels("claude") == LEVELS
    assert harnesses.effort_levels("codex", "gpt-6-luna") == ["low", "medium", "high"]
    assert "ultra" in harnesses.effort_levels("codex", "a-model-not-in-the-cache")
    assert harnesses.effort_levels("agy", "gemini-4-carbon-medium") == ["medium", "high"]
    assert harnesses.effort_levels("hermes") == []


def test_codex_with_no_model_named_is_checked_against_its_configured_model(tmp_path):
    assert "ultra" in harnesses.effort_levels("codex")
    (tmp_path / "codex-home" / "config.toml").write_text('model = "gpt-6-luna"\nmodel_reasoning_effort = "medium"\n')
    assert harnesses.effort_levels("codex") == ["low", "medium", "high"]
    with pytest.raises(harnesses.EffortRefused, match="gpt-6-luna on codex has no effort 'ultra'"):
        harnesses.check_effort("codex", "ultra")


def test_a_level_the_model_lacks_is_refused_with_the_valid_ones():
    harnesses.check_effort("codex", "ultra", "gpt-6.2-sol")
    with pytest.raises(harnesses.EffortRefused, match=r"gpt-6-luna on codex has no effort 'max' \(it offers: low") as e:
        harnesses.check_effort("codex", "max", "gpt-6-luna")
    assert e.value.levels == ["low", "medium", "high"]
    with pytest.raises(harnesses.EffortRefused, match="claude has no effort 'ultra'"):
        harnesses.check_effort("claude", "ultra")
    with pytest.raises(harnesses.EffortRefused, match="no reasoning levels"):
        harnesses.check_effort("hermes", "high")


def test_spawn_options_list_the_levels_each_harness_and_model_accepts(client, tmp_path):
    def options():
        return {o["flavor"]: o for o in harnesses.spawn_options()}

    opts = options()
    assert opts["claude"]["efforts"] == LEVELS and opts["claude"]["model_efforts"] == {}
    assert opts["pi"]["efforts"] == list(harnesses.HARNESSES["pi"].efforts)
    assert opts["hermes"]["efforts"] == [] and opts["hermes"]["model_efforts"] == {}
    # Codex with no default model in its config: every level it knows, and
    # each cached model with its own list.
    assert opts["codex"]["efforts"] == list(harnesses.HARNESSES["codex"].efforts)
    # gpt-6.2-sol lacks "persistent" (gpt-6.3-astra's level), so it has its own list.
    assert opts["codex"]["model_efforts"] == {
        "gpt-6.2-sol": ["low", "medium", "high", "xhigh", "max", "ultra"],
        "gpt-6-luna": ["low", "medium", "high"]}
    (tmp_path / "codex-home" / "config.toml").write_text('model = "gpt-6-luna"\n')
    opts = options()
    assert opts["codex"]["efforts"] == ["low", "medium", "high"]
    assert list(opts["codex"]["model_efforts"]) == ["gpt-6.2-sol"]
    # agy: the family of its default model, and no per-model list that equals it.
    assert opts["agy"]["efforts"] == ["high", "medium"]
    assert opts["agy"]["model_efforts"] == {
        "gemini-4-carbon-medium": ["medium", "high"], "gemini-4-carbon-high": ["medium", "high"]}
    # Every level the menu offers is one the spawn takes.
    for flavor, o in opts.items():
        for model, levels in [(None, o["efforts"]), *o["model_efforts"].items()]:
            for level in levels:
                r = client.post("/agents/spawn", json={"flavor": flavor, "model": model, "effort": level})
                assert r.status_code == 200, (flavor, model, level, r.text)
    # agy's default model cannot be read: a spawn with no model takes no level, so none is offered.
    (tmp_path / "agy-home" / "settings.json").unlink()
    agy = options()["agy"]
    assert agy["efforts"] == []
    assert agy["model_efforts"]["gemini-4-neon-medium"] == ["high", "medium"]
    assert client.post("/agents/spawn", json={"flavor": "agy", "effort": "high"}).status_code == 422


def test_agy_takes_the_level_as_the_model_id_of_the_same_family():
    assert harnesses.agy_with_effort("gemini-4-carbon-medium", "high") == "gemini-4-carbon-high"
    # No model named: the family of the model agy's settings start it on.
    assert harnesses.agy_with_effort(None, "high") == "gemini-4-neon-high"
    with pytest.raises(harnesses.EffortRefused, match="offers: medium, high"):
        harnesses.agy_with_effort("gemini-4-carbon-medium", "max")


def test_a_resume_passes_only_a_level_that_was_set_for_the_agent():
    agent = {"flavor": "claude", "agent_id": "s-1", "model": "opus", "effort": "low", "effort_pinned": 1}
    assert restore.resume_command(agent) == "claude --resume s-1 --model opus --effort low --permission-mode auto"
    # A level that only came from the owner's default follows that default.
    assert "--effort" not in restore.resume_command({**agent, "effort_pinned": 0})
    # Codex and Pi sessions keep their own level.
    assert "reasoning_effort" not in restore.resume_command({**agent, "flavor": "codex", "effort": "high"})
    assert "--thinking" not in restore.resume_command({**agent, "flavor": "pi", "effort": "high"})


# --- reading the level ------------------------------------------------------

def test_the_level_is_read_off_each_harnesss_screen():
    codex = "› Ask Codex\n  GPT-6.2-Sol max · ~/x · Context 1% used · weekly 96% left\n"
    assert ms.screen_effort("codex", codex) == "max"
    pi = "~/x\n0.0%/1.0M (auto)      (openrouter) meta/muse-spark-1.3 • xhigh\nLSP Inactive\n"
    assert ms.screen_effort("pi", pi) == "xhigh"
    assert ms.screen_model("pi", pi) == "openrouter/meta/muse-spark-1.3"
    agy = "─────\n>\n─────\n? for shortcuts" + " " * 40 + "Gemini 4 Neon · high\n"
    assert ms.screen_effort("agy", agy) == "high"
    assert ms.screen_effort("pi", "~/x\n0.0%/1.0M (auto)      (local) a-model-with-no-thinking\n") is None
    assert ms.screen_effort("codex", "nothing here") is None


def test_claude_shows_the_level_in_what_effort_printed_else_in_its_banner():
    banner = "▝▜██████▀  Opus 5.5 with low effort · Claude Ultra\n"
    assert ms.screen_effort("claude", banner + "❯ \n") == "low"
    after = banner + "❯ /effort\n  ⎿  Set effort level to high (this session only): Comprehensive\n❯ \n"
    assert ms.screen_effort("claude", after) == "high"
    assert ms.screen_effort("claude", "● the user said: with max effort\n❯ \n") is None
    # A 40-column pane wraps the line after the level.
    assert ms.confirmed_effort("  ⎿  Set effort level to low (this\n     session only): Quick,\n") == "low"


def write_log(tmp_path, session, *entries):
    project = tmp_path / "claude-home" / "projects" / "-home-x"
    project.mkdir(parents=True, exist_ok=True)
    with (project / f"{session}.jsonl").open("a") as log:
        for entry in entries:
            log.write(json.dumps(entry) + "\n")


def reply(effort, model="claude-opus-5-5"):
    return {"type": "assistant", "effort": effort, "message": {"model": model, "content": []}}


def effort_command(text):
    return {"type": "user", "message": {"role": "user", "content": f"<local-command-stdout>{text}</local-command-stdout>"}}


def test_claudes_session_log_gives_the_level_and_how_it_was_set(tmp_path):
    # Only replies: the level is known, how it was set is not.
    write_log(tmp_path, "s-default", reply("high"))
    assert ms.claude_session_effort("s-default") == ("high", None)
    write_log(tmp_path, "s-session", reply("high"),
              effort_command("Set effort level to low (this session only): Quick"), reply("low"))
    assert ms.claude_session_effort("s-session") == ("low", True)
    assert ms.claude_session_model("s-session") == "claude-opus-5-5"
    # Saved as the owner's default: the session follows the default, so it is not pinned.
    write_log(tmp_path, "s-saved", effort_command("Set effort level to low (this session only): Quick"),
              effort_command("Set effort level to max (saved as your default for new sessions): Deep"))
    assert ms.claude_session_effort("s-saved") == ("max", False)
    assert ms.claude_session_effort("s-missing") == (None, None)


# --- Claude Code's effort slider -------------------------------------------

RULE = "▔" * 60
SLIDER_HIGH = f"""● ok
{RULE}
  Effort

                             Faster                             Smarter
                             ────────────────────▲─────────────────────      Ultracode  off
                             low     medium     high     xhigh      max      tab to toggle

                                    ~1.5x the estimated cost of medium (the default)

  ←/→ to adjust · s to use this session only · enter to save · esc to cancel
"""
SLIDER_NARROW = f"""{RULE[:40]}
  Effort

                ‹ xhigh ›

   ~1.5x the estimated cost of medium

  ←/→ to adjust · s to use this
  session only · enter to save · esc
"""


def test_the_slider_is_read_wide_and_narrow():
    assert ms.claude_effort_slider(SLIDER_HIGH) == (LEVELS, "high")
    low = SLIDER_HIGH.replace("────────────────────▲─────────────────────", "─▲────────────────────────────────────────")
    assert ms.claude_effort_slider(low) == (LEVELS, "low")
    top = SLIDER_HIGH.replace("────────────────────▲─────────────────────", "────────────────────────────────────────▲─")
    assert ms.claude_effort_slider(top) == (LEVELS, "max")
    assert ms.claude_effort_slider(SLIDER_NARROW) == (LEVELS, "xhigh")
    # The narrow slider drops the arrow on the side where it ends.
    assert ms.claude_effort_slider(SLIDER_NARROW.replace("‹ xhigh ›", "  low ›")) == (LEVELS, "low")
    assert ms.claude_effort_slider(SLIDER_NARROW.replace("‹ xhigh ›", "‹ max")) == (LEVELS, "max")
    assert ms.open_dialog("claude", SLIDER_HIGH) == "Effort"
    # Conversation that quotes the slider, above the input box, is not a slider.
    quoted = SLIDER_HIGH + "─" * 40 + "\n❯ \n" + "─" * 40 + "\n"
    assert ms.claude_effort_slider(quoted) is None


class FakeClaude:
    """A Claude Code pane that answers /effort with its slider."""

    def __init__(self, level="high", levels=LEVELS, narrow=False, opens=True):
        self.level, self.levels, self.narrow, self.opens = level, list(levels), narrow, opens
        self.at, self.open = self.levels.index(level), False
        self.keys, self.typed, self.printed = [], [], []
        self.saved_default = False
        self.height, self.spare, self.layouts = 40, 0, []

    def capture(self, pane, tmux_server, colors=False):
        return self.render(), None

    def deliver(self, op_id, pane, tmux_server, text, **kw):
        self.typed.append((text, kw.get("purpose")))
        if text == "/effort" and self.opens:
            self.open, self.at = True, self.levels.index(self.level)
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

    def send_key(self, op_id, pane, tmux_server, key, literal=False, **kw):
        self.keys.append(key)
        if not self.open:
            return nodes.Result("ok")
        if key == "Left":
            self.at = max(0, self.at - 1)
        elif key == "Right":
            self.at = min(len(self.levels) - 1, self.at + 1)
        elif key in ("s", "Enter"):
            self.level, self.open = self.levels[self.at], False
            self.saved_default = key == "Enter"
            how = "this session only" if key == "s" else "saved as your default for new sessions"
            self.printed.append(f"  ⎿  Set effort level to {self.level} ({how}): words")
        elif key == "Escape":
            self.open = False
            self.printed.append("  ⎿  Cancelled")
        return nodes.Result("ok")

    def render(self):
        lines = ["● ok", *self.printed]
        if not self.open:
            return "\n".join(lines + ["─" * 40, "❯ ", "─" * 40, "  ⏵⏵ auto mode on"]) + "\n"
        lines += [RULE, "  Effort", ""]
        if self.narrow:
            left = "‹ " if self.at else "  "
            right = " ›" if self.at < len(self.levels) - 1 else ""
            lines += [f"                {left}{self.levels[self.at]}{right}"]
        else:
            labels, columns = "   ", []
            for name in self.levels:
                columns.append(len(labels) + len(name) // 2)
                labels += name + "     "
            track = ["─"] * (len(labels) - 5)
            track[columns[self.at]] = "▲"
            lines += ["   " + "".join(track)[3:] + "      Ultracode  off", labels.rstrip() + "      tab to toggle"]
        lines += ["", "  ←/→ to adjust · s to use this session only · enter to save · esc to cancel"]
        return "\n".join(lines[:self.height - 2]) + "\n"


def _pane(fake, flavor="claude"):
    return ms.Pane(fake, "%9", None, "Enter", flavor)


def test_claude_effort_moves_the_slider_and_applies_it_for_this_session_only():
    fake = FakeClaude("high")
    assert ms.change(_pane(fake), None, "low", sleep=no_sleep) == ms.Changed(None, "low")
    # Never "/effort low", which would save the level as the owner's default, and never Enter.
    assert fake.typed == [("/effort", "command")]
    assert fake.keys == ["Left", "Left", "s"]
    assert (fake.level, fake.saved_default) == ("low", False)


def test_claude_effort_works_on_a_narrow_slider_and_upward():
    fake = FakeClaude("medium", narrow=True)
    assert ms.change(_pane(fake), None, "max", sleep=no_sleep).effort == "max"
    assert fake.keys == ["Right", "Right", "Right", "s"]


def test_claude_effort_already_at_the_level_is_still_applied_to_the_session():
    fake = FakeClaude("high")
    assert ms.change(_pane(fake), None, "high", sleep=no_sleep).effort == "high"
    assert fake.keys == ["s"]


def test_a_level_the_slider_lacks_closes_it_and_changes_nothing():
    fake = FakeClaude("high", levels=["low", "medium", "high"])
    with pytest.raises(ms.SwitchFailed, match=r"no level max \(it shows: low, medium, high\)"):
        ms.change(_pane(fake), None, "max", sleep=no_sleep)
    assert fake.keys == ["Escape"] and not fake.open
    assert fake.level == "high"


def test_a_slider_that_never_opens_fails_without_pressing_a_key():
    fake = FakeClaude(opens=False)
    with pytest.raises(ms.SwitchFailed, match="effort slider"):
        ms.change(_pane(fake), None, "low", sleep=no_sleep)
    assert fake.keys == []


def test_a_short_claude_pane_is_grown_for_the_slider_and_put_back():
    fake = FakeClaude("high")
    fake.height, fake.spare = 6, 30
    assert ms.change(_pane(fake), None, "medium", sleep=no_sleep).effort == "medium"
    assert fake.layouts == [("grown from", 6), ("restored to", 6)]
    stuck = FakeClaude("high")
    stuck.height, stuck.spare = 6, 2
    with pytest.raises(ms.SwitchFailed, match="8 rows high"):
        ms.change(_pane(stuck), None, "medium", sleep=no_sleep)
    assert stuck.typed == []


# --- Codex's level screens -------------------------------------------------

class FakeCodex:
    """Codex's /model: the model list, the level screen, and "More reasoning…"."""

    MODELS = ["GPT-6.2-Sol", "GPT-6-Luna"]
    LEVELS = ["Low (default)", "Medium", "High", "Extra high", "More reasoning…"]
    ADVANCED = ["Max", "Ultra"]

    def __init__(self, model="GPT-6.2-Sol", effort="medium"):
        self.model, self.effort = model, effort
        self.screen_name, self.cursor = "prompt", 0
        self.keys, self.typed, self.saved_default = [], [], False

    def capture(self, pane, tmux_server, colors=False):
        return self.render(), None

    def deliver(self, op_id, pane, tmux_server, text, **kw):
        self.typed.append(text)
        if text == "/model":
            self.screen_name, self.cursor = "models", self.MODELS.index(self.model)
        return nodes.Result("ok")

    def rows(self):
        return {"models": self.MODELS, "levels": self.LEVELS, "advanced": self.ADVANCED}.get(self.screen_name, [])

    def send_key(self, op_id, pane, tmux_server, key, literal=False, **kw):
        self.keys.append(key)
        rows = self.rows()
        if key == "Down":
            self.cursor = min(self.cursor + 1, len(rows) - 1)
        elif key == "Up":
            self.cursor = max(self.cursor - 1, 0)
        elif key == "Escape":
            self.screen_name = "prompt"
        elif self.screen_name == "models" and key == "Enter":
            self.picked, self.screen_name, self.cursor = rows[self.cursor], "levels", 0
        elif self.screen_name == "levels" and rows[self.cursor].startswith("More") and key == "Enter":
            self.screen_name, self.cursor = "advanced", 0
        elif self.screen_name in ("levels", "advanced") and key in ("s", "Enter"):
            name = rows[self.cursor].replace(" (default)", "").lower()
            self.model, self.effort = self.picked, "xhigh" if name == "extra high" else name
            self.saved_default, self.screen_name = key == "Enter", "prompt"
        return nodes.Result("ok")

    def render(self):
        lines = ["• earlier"]
        titles = {"models": "Select Model and Effort", "levels": f"Select Reasoning Level for {self.model}",
                  "advanced": "Advanced Reasoning"}
        if self.screen_name == "prompt":
            lines += ["› Ask Codex", f"  {self.model} {self.effort} · ~/x · Context 0% used"]
        else:
            lines.append("  " + titles[self.screen_name])
            for i, row in enumerate(self.rows()):
                lines.append(f"{'›' if i == self.cursor else ' '} {i + 1}. {row}  description")
            lines.append("  enter default · s session · esc back")
        return "\n".join(lines) + "\n"


def test_codex_effort_goes_through_the_model_picker_and_applies_for_this_session():
    fake = FakeCodex(effort="medium")
    assert ms.change(_pane(fake, "codex"), None, "high", sleep=no_sleep) == ms.Changed("gpt-6.2-sol", "high")
    # Enter keeps the current model; `s` on the level, never Enter (which saves it to config.toml).
    assert fake.typed == ["/model"]
    assert fake.keys == ["Enter", "Down", "Down", "s"]
    assert (fake.effort, fake.saved_default) == ("high", False)


def test_codex_max_and_ultra_are_behind_more_reasoning():
    fake = FakeCodex(effort="medium")
    assert ms.change(_pane(fake, "codex"), None, "ultra", sleep=no_sleep).effort == "ultra"
    assert fake.keys == ["Enter", "Down", "Down", "Down", "Down", "Enter", "Down", "s"]
    assert fake.saved_default is False


class FakeCodex63(FakeCodex):
    """Codex 0.177.3 on gpt-6.3-astra: Persistent sits on the first level screen."""

    MODELS = ["GPT-6.3-Astra", "GPT-6.2-Sol"]
    LEVELS = ["Low", "Medium (default)", "High", "Extra high", "Persistent", "More reasoning…"]


def test_codex_persistent_is_on_the_first_level_screen():
    fake = FakeCodex63(model="GPT-6.3-Astra", effort="medium")
    assert ms.change(_pane(fake, "codex"), None, "persistent", sleep=no_sleep) == ms.Changed("gpt-6.3-astra", "persistent")
    assert fake.keys == ["Enter", "Down", "Down", "Down", "Down", "s"]
    assert fake.saved_default is False


def test_codex_reads_the_persistent_level_off_its_status_line():
    # Codex 0.177.3 after picking Persistent for the session.
    screen = ("• Model changed to gpt-6.3-astra persistent for this session only\n"
              "› Ask Codex to do anything\n"
              "  GPT-6.3-Astra persistent · ~/agent-swarm\n"
              "  ← for agents · ? for shortcuts\n")
    assert ms.screen_model("codex", screen) == "gpt-6.3-astra"
    assert ms.screen_effort("codex", screen) == "persistent"


def test_codex_persistent_is_offered_only_where_the_cache_lists_it(tmp_path, monkeypatch):
    models = CODEX_MODELS + [{"slug": "gpt-6.3-astra", "display_name": "GPT-6.3-Astra", "visibility": "list",
                              "supported_reasoning_levels": [{"effort": e} for e in (
                                  "low", "medium", "high", "xhigh", "max", "ultra", "persistent")]}]
    (tmp_path / "codex-home" / "models_cache.json").write_text(json.dumps({"models": models}))
    assert harnesses.effort_levels("codex", "gpt-6.3-astra")[-1] == "persistent"
    harnesses.check_effort("codex", "persistent", "gpt-6.3-astra")
    with pytest.raises(harnesses.EffortRefused, match="gpt-6.2-sol on codex has no effort 'persistent'"):
        harnesses.check_effort("codex", "persistent", "gpt-6.2-sol")
    assert "-c model_reasoning_effort=persistent" in harnesses.spawn_launch_command(
        "codex", "gpt-6.3-astra", effort="persistent")


def test_codex_at_the_level_already_types_nothing():
    fake = FakeCodex(effort="high")
    assert ms.change(_pane(fake, "codex"), None, "high", sleep=no_sleep).effort == "high"
    assert fake.typed == [] and fake.keys == []


def test_codex_takes_a_model_and_a_level_in_one_pass():
    fake = FakeCodex(effort="medium")
    assert ms.change(_pane(fake, "codex"), "gpt-6-luna", "low", sleep=no_sleep) == ms.Changed("gpt-6-luna", "low")
    assert fake.keys == ["Down", "Enter", "s"]


def test_a_codex_model_change_keeps_a_max_level():
    fake = FakeCodex(effort="max")
    assert ms.change(_pane(fake, "codex"), "gpt-6-luna", None, sleep=no_sleep) == ms.Changed("gpt-6-luna", "max")


def test_a_codex_level_missing_from_the_screens_closes_them():
    fake = FakeCodex(effort="medium")
    fake.ADVANCED = ["Max"]
    with pytest.raises(ms.SwitchFailed, match="reasoning level ultra is not in the picker"):
        ms.change(_pane(fake, "codex"), None, "ultra", sleep=no_sleep)
    assert fake.screen_name == "prompt" and fake.effort == "medium"


# --- Pi's /thinking ----------------------------------------------------------

class FakePi:
    """Pi: `/thinking <level>` typed into its input. The autocomplete menu
    takes the first Enter and leaves the command in the input."""

    AVAILABLE = ["minimal", "low", "medium", "high", "xhigh", "max"]

    def __init__(self, level="low", autocomplete=True, completes_to=None):
        self.level, self.autocomplete, self.completes_to = level, autocomplete, completes_to
        self.input, self.menu, self.said = "", False, []
        self.keys = []

    def capture(self, pane, tmux_server, colors=False):
        lines = ["earlier output", *self.said, "─" * 30, self.input, "─" * 30, "~/x",
                 f"0.0%/1.0M (auto)      (openrouter) meta/muse-spark-1.3 • {self.level}"]
        return "\n".join(lines) + "\n", None

    def send_key(self, op_id, pane, tmux_server, key, literal=False, **kw):
        self.keys.append(("text", key) if literal else key)
        if literal:
            self.input += key
            self.menu = self.autocomplete
        elif key == "Enter" and self.menu:
            self.menu = False
            if self.completes_to:
                self.input = self.completes_to
        elif key == "Enter" and self.input.startswith("/thinking "):
            level, self.input = self.input.removeprefix("/thinking "), ""
            if level in self.AVAILABLE:
                self.level = level
                self.said.append(f" Thinking level: {level}")
            else:
                self.said.append(f' Error: Unknown thinking level "{level}". Available levels: '
                                 f'{", ".join(self.AVAILABLE)}.')
        return nodes.Result("ok")


def test_pi_thinking_is_typed_and_the_enter_autocomplete_took_is_pressed_again():
    fake = FakePi("low")
    assert ms.change(_pane(fake, "pi"), None, "high", sleep=no_sleep).effort == "high"
    assert fake.keys == [("text", "/thinking high"), "Enter", "Enter"]
    plain = FakePi("low", autocomplete=False)
    assert ms.change(_pane(plain, "pi"), None, "high", sleep=no_sleep).effort == "high"
    assert plain.keys == [("text", "/thinking high"), "Enter"]


def test_pi_at_the_level_already_types_nothing():
    fake = FakePi("high")
    assert ms.change(_pane(fake, "pi"), None, "high", sleep=no_sleep).effort == "high"
    assert fake.keys == []


def test_pi_refusing_a_level_is_reported_with_the_levels_it_lists():
    fake = FakePi("low")
    with pytest.raises(ms.SwitchFailed, match="no thinking level off for this model. Available levels: minimal, low"):
        ms.change(_pane(fake, "pi"), None, "off", sleep=no_sleep)
    assert fake.level == "low"


def test_pi_input_that_autocomplete_changed_is_not_submitted():
    fake = FakePi("low", completes_to="/thinking xhigh")
    with pytest.raises(ms.SwitchFailed, match="Pi's footer to show high"):
        ms.change(_pane(fake, "pi"), None, "high", sleep=no_sleep)
    # One Enter only: the second would have set xhigh.
    assert fake.keys == [("text", "/thinking high"), "Enter"]
    assert fake.level == "low"


# --- agy: the level is the model id ------------------------------------------

class FakeAgy:
    def __init__(self, model="Gemini 4 Carbon · medium"):
        self.model, self.running, self.typed = model, True, []

    def capture(self, pane, tmux_server, colors=False):
        if self.running:
            return f"─────\n>\n─────\n? for shortcuts{' ' * 40}{self.model}\n", None
        return "karan@host:~$ \n", None

    def snapshot(self):
        return nodes.PaneSnapshot(None, frozenset({"%9"}), frozenset({"%9"}) if self.running else frozenset(), {})

    def deliver(self, op_id, pane, tmux_server, text, **kw):
        self.typed.append(text)
        if text == "/quit":
            self.running = False
        elif text.startswith("agy --conversation"):
            words = text.split()
            family, _, effort = words[words.index("--model") + 1].rpartition("-")
            self.model, self.running = f"{family.replace('-', ' ').title()} · {effort}", True
        return nodes.Result("ok")


def test_agy_effort_restarts_into_the_same_family_at_the_new_level():
    fake = FakeAgy()
    pane = ms.Pane(fake, "%9", None, "Enter", "agy", session="c-1")
    assert ms.change(pane, None, "high", sleep=no_sleep) == ms.Changed("gemini-4-carbon-high", "high")
    assert fake.typed == ["/quit", "agy --conversation c-1 --model gemini-4-carbon-high --dangerously-skip-permissions"]


def test_agy_refuses_a_level_its_family_lacks_before_it_quits():
    fake = FakeAgy()
    pane = ms.Pane(fake, "%9", None, "Enter", "agy", session="c-1")
    with pytest.raises(ms.SwitchFailed, match="has no effort 'max'"):
        ms.change(pane, None, "max", sleep=no_sleep)
    assert fake.typed == []


# --- model and effort together -------------------------------------------------

def test_a_failed_effort_after_a_model_change_says_which_model_runs_now(monkeypatch):
    fake = FakeClaude("high", opens=False)
    monkeypatch.setattr(ms, "_pick", lambda pane, wanted, sleep: "claude-sonnet-5-5")
    with pytest.raises(ms.SwitchFailed, match="effort slider") as e:
        ms.change(_pane(fake), "sonnet", "low", sleep=no_sleep)
    assert e.value.model == "claude-sonnet-5-5"


def test_nothing_to_change_is_refused():
    with pytest.raises(ms.SwitchFailed, match="nothing to change"):
        ms.change(_pane(FakeClaude()), None, None, sleep=no_sleep)


# --- the hub ---------------------------------------------------------------------

@pytest.fixture()
def changes(monkeypatch):
    calls = []

    def fake_change(pane, wanted, effort=None, sleep=None):
        calls.append((pane.flavor, wanted, effort))
        return ms.Changed(wanted, effort)

    monkeypatch.setattr(ms, "change", fake_change)
    return calls


def row(client, handle):
    return next(r for r in client.get("/recipients").json()["recipients"] if r["user_id"] == handle)


def test_spawn_takes_an_effort_and_remembers_it_for_resumes(client):
    r = client.post("/agents/spawn", json={"flavor": "claude", "model": "opus", "effort": "low"})
    assert r.status_code == 200, r.text
    assert "--model opus --effort low" in client._spawns[-1][1]
    spawned = row(client, r.json()["user_id"])
    assert (spawned["effort"], spawned["effort_pinned"]) == ("low", 1)
    plain = client.post("/agents/spawn", json={"flavor": "claude"}).json()
    assert "--effort" not in client._spawns[-1][1]
    assert (row(client, plain["user_id"])["effort"], row(client, plain["user_id"])["effort_pinned"]) == (None, 0)


def test_spawn_refuses_a_level_before_it_makes_a_window(client):
    r = client.post("/agents/spawn", json={"flavor": "claude", "effort": "ultra"})
    assert r.status_code == 422
    assert r.json()["detail"]["efforts"] == LEVELS
    r = client.post("/agents/spawn", json={"flavor": "codex", "model": "gpt-6-luna", "effort": "max"})
    assert r.status_code == 422 and r.json()["detail"]["efforts"] == ["low", "medium", "high"]
    # A model the harness does not list would launch the default model at this level.
    r = client.post("/agents/spawn", json={"flavor": "codex", "model": "nonsense", "effort": "low"})
    assert r.status_code == 422
    assert client.post("/agents/spawn", json={"flavor": "hermes", "effort": "high"}).status_code == 422
    assert client._spawns == []


def test_spawn_gives_agy_the_model_id_of_the_level_and_tells_pi_users_to_check(client):
    r = client.post("/agents/spawn", json={"flavor": "agy", "model": "gemini-4-carbon-medium", "effort": "high"})
    assert r.status_code == 200, r.text
    assert "--model gemini-4-carbon-high" in client._spawns[-1][1] and "--effort" not in client._spawns[-1][1]
    assert r.json()["model"] == "gemini-4-carbon-high"
    r = client.post("/agents/spawn", json={"flavor": "pi", "effort": "max"})
    assert "--thinking max" in client._spawns[-1][1]
    assert "nearest level" in r.json()["effort_note"]


def test_the_owner_sets_an_effort_alone_or_with_a_model(client, changes):
    worker = register(client, "0:1.0", flavor="codex", model="gpt-6.2-sol")
    r = client.post(f"/agents/{worker}/switch-model", json={"effort": "ultra"})
    assert r.status_code == 200, r.text
    assert (r.json()["model"], r.json()["effort"]) == ("gpt-6.2-sol", "ultra")
    assert (row(client, worker)["effort"], row(client, worker)["effort_pinned"]) == ("ultra", 1)
    r = client.post(f"/agents/{worker}/switch-model", json={"model": "gpt-6-luna", "effort": "low"})
    assert (r.json()["model"], r.json()["effort"], r.json()["previous_effort"]) == ("gpt-6-luna", "low", "ultra")
    assert changes == [("codex", None, "ultra"), ("codex", "gpt-6-luna", "low")]


def test_a_level_is_checked_against_the_model_asked_for_before_anything_is_typed(client, changes):
    worker = register(client, "0:1.0", flavor="codex", model="gpt-6.2-sol")
    r = client.post(f"/agents/{worker}/switch-model", json={"model": "gpt-6-luna", "effort": "ultra"})
    assert r.status_code == 422
    assert r.json()["detail"] == {"error": "gpt-6-luna on codex has no effort 'ultra' (it offers: low, medium, high)",
                                  "efforts": ["low", "medium", "high"]}
    assert client.post(f"/agents/{worker}/switch-model", json={}).status_code == 422
    assert changes == []


def test_a_model_change_reports_the_level_the_new_model_left(client, monkeypatch):
    worker = register(client, "0:1.0", flavor="codex", model="gpt-6.2-sol")
    monkeypatch.setattr(ms, "change", lambda pane, wanted, effort=None, sleep=None: ms.Changed(wanted, effort or "ultra"))
    client.post(f"/agents/{worker}/switch-model", json={"effort": "ultra"})
    monkeypatch.setattr(ms, "change", lambda pane, wanted, effort=None, sleep=None: ms.Changed(wanted, "medium"))
    r = client.post(f"/agents/{worker}/switch-model", json={"model": "gpt-6-luna"})
    assert (r.json()["effort"], r.json()["previous_effort"]) == ("medium", "ultra")
    # It was pinned by the earlier request, and a model change does not unpin it.
    assert row(client, worker)["effort_pinned"] == 1


def test_a_model_that_changed_before_the_effort_failed_is_recorded_and_reported(client, monkeypatch):
    worker = register(client, "0:1.0", flavor="claude", model="claude-opus-5-5")

    def half(pane, wanted, effort=None, sleep=None):
        failed = ms.SwitchFailed("timed out waiting for Claude Code's effort slider", "line 1")
        failed.model = "claude-sonnet-5-5"
        raise failed

    monkeypatch.setattr(ms, "change", half)
    r = client.post(f"/agents/{worker}/switch-model", json={"model": "sonnet", "effort": "low"})
    assert r.status_code == 502
    assert r.json()["detail"]["error"].startswith(
        "the model is now claude-sonnet-5-5, but the effort was not changed: timed out")
    assert r.json()["detail"]["model"] == "claude-sonnet-5-5"
    assert (row(client, worker)["model"], row(client, worker)["effort"]) == ("claude-sonnet-5-5", None)


# --- the stored level ---------------------------------------------------------------

def test_a_seen_level_is_stored_without_changing_how_it_was_set(tmp_path):
    conn = db.connect(tmp_path / "db.sqlite")
    db.register(conn, "otter", "%1", "s-1", None, "claude")
    seen = db.get_recipient(conn, "otter")
    db.record_observed_effort(conn, seen, "high")
    assert (db.get_recipient(conn, "otter")["effort"], db.get_recipient(conn, "otter")["effort_pinned"]) == ("high", 0)
    db.set_recipient_effort(conn, "otter", "low", pinned=True)
    db.record_observed_effort(conn, seen, "low")
    assert db.get_recipient(conn, "otter")["effort_pinned"] == 1
    # "Saved as your default" in the session: it follows the default again.
    db.record_observed_effort(conn, seen, "max", pinned=False)
    assert (db.get_recipient(conn, "otter")["effort"], db.get_recipient(conn, "otter")["effort_pinned"]) == ("max", 0)


def test_another_harness_or_session_in_the_pane_forgets_the_level(tmp_path):
    conn = db.connect(tmp_path / "db.sqlite")
    db.register(conn, "otter", "%1", "s-1", None, "claude")
    db.set_recipient_effort(conn, "otter", "low", pinned=True)
    # The same session registers again (a restart): kept.
    db.register(conn, "otter", "%1", "s-1", None, "claude")
    assert db.get_recipient(conn, "otter")["effort"] == "low"
    db.register(conn, "otter", "%1", "s-2", None, "claude")
    assert (db.get_recipient(conn, "otter")["effort"], db.get_recipient(conn, "otter")["effort_pinned"]) == (None, 0)
    db.set_recipient_effort(conn, "otter", "low", pinned=True)
    db.register(conn, "otter", "%1", "s-2", None, "codex")
    assert db.get_recipient(conn, "otter")["effort"] is None


def test_a_database_from_before_the_effort_columns_gets_them_on_open(tmp_path):
    from agent_swarm.db import schema

    # The recipients table as it was before the two columns.
    before, marker, rest = schema.SCHEMA.partition("    reserved    INTEGER NOT NULL DEFAULT 0,\n")
    assert marker and "effort" not in before
    old_schema = before + "    reserved    INTEGER NOT NULL DEFAULT 0\n" + rest[rest.index(");"):]
    path = tmp_path / "db.sqlite"
    old = sqlite3.connect(path)
    old.executescript(old_schema)
    old.execute("INSERT INTO recipients(user_id, tmux_pane, model, flavor, registered_at) "
                "VALUES('otter', '%1', 'opus', 'claude', 1.0)")
    old.commit()
    assert "effort" not in {r[1] for r in old.execute("PRAGMA table_info(recipients)")}
    old.close()
    upgraded = db.get_recipient(db.connect(path), "otter")
    assert (upgraded["model"], upgraded["effort"], upgraded["effort_pinned"]) == ("opus", None, 0)
    # Opening it again changes nothing.
    assert db.get_recipient(db.connect(path), "otter")["effort_pinned"] == 0


def test_a_harness_switch_says_the_level_is_not_carried_over():
    item = handoff.plan({"user_id": "otter", "flavor": "claude", "effort": "high"}, "codex")
    assert item.describe()["effort_note"] == "effort high is not carried over"
    assert handoff.plan({"user_id": "otter", "flavor": "claude"}, "codex").describe()["effort_note"] is None


# --- the monitor --------------------------------------------------------------

def test_the_monitor_records_the_level_a_screen_shows_without_pinning_it(client, monkeypatch):
    import asyncio

    from agent_swarm import tmux

    worker = register(client, "0:1.0", flavor="codex", model="gpt-6.2-sol")
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (
        "› Ask Codex\n  GPT-6.2-Sol xhigh · ~/x · Context 0% used\n", None))
    asyncio.run(client.app.state.hub.monitor_tick())
    assert (row(client, worker)["effort"], row(client, worker)["effort_pinned"]) == ("xhigh", 0)


def test_the_monitor_pins_a_claude_level_set_for_this_session_only(client, monkeypatch, tmp_path):
    import asyncio

    session = "0f0f0f0f-fake-4000-8000-000000000842"
    worker = register(client, "0:1.0", flavor="claude", agent_id=session)

    def stored():
        asyncio.run(client.app.state.hub.monitor_tick())
        found = row(client, worker)
        return found["effort"], found["effort_pinned"]

    # Replies only: the level came from the owner's default, so it is shown and not pinned.
    write_log(tmp_path, session, reply("high"))
    assert stored() == ("high", 0)
    write_log(tmp_path, session, effort_command("Set effort level to low (this session only): Quick"))
    assert stored() == ("low", 1)
    assert "--effort low" in restore.resume_command(row(client, worker))
    write_log(tmp_path, session,
              effort_command("Set effort level to max (saved as your default for new sessions): Deep"))
    assert stored() == ("max", 0)
    assert "--effort" not in restore.resume_command(row(client, worker))


# --- the command line -------------------------------------------------------------

@pytest.fixture()
def model_hub(monkeypatch, fake_hub):
    from agent_swarm import client as cli

    recipients = [
        {"user_id": "otter", "team_id": 7, "flavor": "claude", "model": "claude-opus-5-5", "effort": "high"},
        {"user_id": "stoat", "team_id": 7, "flavor": "pi", "model": "openrouter/x/y", "effort": None},
    ]
    posts = []
    monkeypatch.setattr(cli, "caller", lambda *a, **k: {"pane": None, "agent_id": None, "pane_verified": None})

    def answer(method, path, kwargs):
        if method == "GET":
            return 200, {"recipients": recipients}
        handle, body = path.split("/")[2], kwargs["json"]
        posts.append((handle, body))
        if body.get("effort") == "ultra":
            return 422, {"detail": {"error": "claude has no effort 'ultra' (it offers: low, medium, high, xhigh, max)"}}
        if handle == "stoat":
            return 502, {"detail": {"error": "the model is now openrouter/a/b, but the effort was not changed: "
                                             "Pi has no thinking level off for this model."}}
        return 200, {"ok": True, "model": body.get("model") or "claude-opus-5-5",
                     "effort": body.get("effort") or "medium", "previous_effort": "high"}

    fake_hub.handler = answer
    return posts


def test_buzz_model_lists_the_effort_next_to_the_model(model_hub, capsys):
    from agent_swarm import client as cli

    assert cli.main(["model", "otter", "stoat"]) == 0
    assert capsys.readouterr().out.splitlines() == [
        "otter: claude claude-opus-5-5, effort high", "stoat: pi openrouter/x/y, effort unknown"]
    assert model_hub == []


def test_buzz_model_sends_the_effort_alone_or_with_a_model(model_hub, capsys):
    from agent_swarm import client as cli

    assert cli.main(["model", "otter", "--effort", "low"]) == 0
    assert model_hub == [("otter", {"effort": "low"})]
    assert capsys.readouterr().out.strip() == "otter: now claude-opus-5-5, effort low"
    # A model change alone says so when it left the agent at another level.
    assert cli.main(["model", "otter", "--to", "haiku"]) == 0
    assert capsys.readouterr().out.strip() == "otter: now haiku, effort medium (was high)"


def test_buzz_model_reports_a_refused_level_and_a_half_done_change(model_hub, capsys):
    from agent_swarm import client as cli

    assert cli.main(["model", "otter", "--effort", "ultra"]) == 1
    assert "otter: failed: claude has no effort 'ultra' (it offers: low, medium, high, xhigh, max)" in capsys.readouterr().err
    assert cli.main(["model", "stoat", "--to", "openrouter/a/b", "--effort", "off"]) == 1
    assert "stoat: failed: the model is now openrouter/a/b, but the effort was not changed" in capsys.readouterr().err


def test_buzz_spawn_sends_the_effort(monkeypatch, fake_hub, capsys):
    from agent_swarm import client as cli

    sent = []
    fake_hub.handler = lambda method, path, kwargs: (sent.append(kwargs["json"]) or (200, {"ok": True}))
    assert cli.main(["spawn", "--flavor", "codex", "--effort", "high"]) == 0
    assert sent == [{"flavor": "codex", "effort": "high"}]
