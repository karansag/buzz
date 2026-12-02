"""Context figures read from a harness footer; screens here are fabricated."""

from agent_swarm import context_usage as cu

CLAUDE = "❯ \n" + "─" * 40 + "\n  /home/x/repo  [Opus 5.5 | ctx:6% | wk:33%]\n  ⏵⏵ auto mode on (shift+tab to cycle)\n"
CODEX = ("› Ask Codex to do anything\n\n  GPT-6.2-Sol medium · ~/repo · Context 55% used · weekly 24% left · 01a1 · repo\n"
         "  ← for agents · ? for shortcuts\n")
PI = "─" * 40 + "\n~/agents\n↑11M ↓490k R322M CH93.2% $0.97 13.1%/1.0M (auto)    (openrouter) deepseek/v4 • high\n"
# agy's own line, then the status line command's line under it. Both captured
# from a real agy 1.5.21 session in an isolated tmux, pre-turn and after one
# turn (see ~/.gemini/antigravity-cli/statusline.sh).
AGY_BEFORE_FIRST_TURN = (
    "? for shortcuts" + " " * 40 + "Gemini 4 Neon · medium\n"
    "ctx [░░░░░░░░░░] 0.0% (/ 1.0M)\n"
)
AGY = (
    "? for shortcuts" + " " * 40 + "Gemini 4 Neon · medium\n"
    "ctx [░░░░░░░░░░] 1.4% (10k / 1.0M)\n"
)


def test_each_harness_footer_gives_percent_used_and_window():
    assert cu.parse("claude", CLAUDE) == {"percent": 6.0, "window": None}
    assert cu.parse("codex", CODEX) == {"percent": 55.0, "window": None}
    assert cu.parse("pi", PI) == {"percent": 13.1, "window": "1.0M"}
    assert cu.parse("pi", "↑16k ↓1.5k 7.1%/131k (auto)  local/model\n") == {"percent": 7.1, "window": "131K"}
    assert cu.parse("agy", AGY) == {"percent": 1.4, "window": "1.0M"}


def test_codex_older_context_left_wording_becomes_percent_used():
    assert cu.parse("codex", "  GPT-6 medium · ~/r · 41% context left\n") == {"percent": 59.0, "window": None}


def test_agy_before_the_first_turn_shows_a_window_and_no_used_figure():
    assert cu.parse("agy", AGY_BEFORE_FIRST_TURN) == {"percent": 0.0, "window": "1.0M"}


def test_agy_status_line_colors_do_not_hide_the_figure():
    # tmux keeps the SGR codes for the dashboard's terminal view; the monitor's
    # capture is plain, but the pattern should not depend on that.
    colored = "\x1b[32mctx [█░░░░░░░░░] 14.2%\x1b[0m \x1b[2m(148k / 1.0M)\x1b[0m\n"
    assert cu.parse("agy", colored) == {"percent": 14.2, "window": "1.0M"}


def test_agy_without_a_window_in_the_payload_still_gives_the_percent():
    assert cu.parse("agy", "ctx [█░░░░░░░░░] 14.2%\n") == {"percent": 14.2, "window": None}
    assert cu.parse("agy", "ctx [█░░░░░░░░░] 14.2% ()\n") == {"percent": 14.2, "window": None}


def test_pi_unknown_percent_keeps_the_window():
    assert cu.parse("pi", "↑1k ↓1k ?/131k (auto)  local/model\n") == {"percent": None, "window": "131K"}


def test_no_figure_when_the_screen_has_none_or_the_harness_does_not_print_one():
    assert cu.parse("claude", "❯ \n  /home/x/repo\n  ⏵⏵ auto mode on\n") is None
    # agy's own status line carries no figure; only the command's line does.
    assert cu.parse("agy", "? for shortcuts        Gemini 4 Neon · high\n") is None
    assert cu.parse("codex", None) is None and cu.parse(None, CLAUDE) is None and cu.parse("claude", "") is None


def test_a_figure_in_the_conversation_does_not_count():
    talk = "I said ctx:99% and Context 98% used\n" + "\n".join(f"line {i}" for i in range(12)) + "\n"
    assert cu.parse("claude", talk) is None and cu.parse("codex", talk) is None
    # Another harness's pattern is ignored, too.
    assert cu.parse("codex", CLAUDE) is None and cu.parse("claude", CODEX) is None
    # Claude's "ctx:N%" is not agy's bar form, and vice versa.
    assert cu.parse("agy", CLAUDE) is None and cu.parse("claude", AGY) is None


def test_impossible_percentages_are_dropped():
    assert cu.parse("claude", "[Opus 5.5 | ctx:140%]\n") is None
    assert cu.parse("codex", "Context 120% used\n") is None


def test_agy_transcript_fallback_uses_latest_call_and_stops_at_compaction(tmp_path):
    import json

    sid = "00000000-0000-0000-0000-000000000001"
    log = tmp_path / "brain" / sid / ".system_generated/logs/transcript.jsonl"
    log.parent.mkdir(parents=True)
    step = {"type": "PLANNER_RESPONSE", "model": "gemini-4-neon-high",
            "input_tokens": 2000, "cache_read_tokens": 218000}
    log.write_text(json.dumps(step) + '\n{"type":"USER_INPUT"}\n')
    assert cu.agy_transcript_context(tmp_path, sid) == {"percent": 22, "window": "1.0M", "estimated": True}
    with log.open("a") as stream:
        stream.write('{"type":"CHECKPOINT"}\n')
    assert cu.agy_transcript_context(tmp_path, sid) is None
    assert cu.agy_transcript_context(tmp_path, "../outside") is None
