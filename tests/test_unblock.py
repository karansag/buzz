"""#1222 screen matrix. All examples synthetic or already sanitized fixtures."""
import json
from pathlib import Path

import pytest

from agent_swarm import input_guard as ig, unblock as u

SURVEY = (" How's the CLI experience so far? Help us improve:\n [1] Good  [2] Fine  [3] Bad  [0] Skip\n"
          "\n? for shortcuts                     Gemini Neon · high\nctx [███░░░░░░░] 28.1% (142k / 1.0M)")
CACHE = ("Switch model?\nYour next response will be slower and use more tokens\n"
         "This conversation is cached for the current model. Switching to Opus 5.5 means the full history gets re-read.\n"
         "  ❯ 1. Yes, switch to Opus 5.5\n    2. No, go back")
NO = CACHE.replace("  ❯ 1.", "    1.").replace("    2.", "  ❯ 2.")
UPDATE = (Path(__file__).parent / "fixtures/screens/codex-update-available.txt").read_text()
LOW = ("Approaching rate limits\nSwitch to gpt-6-luna for lower credit usage?\n"
       "› 1. Switch to gpt-6-luna\n  2. Keep current model\n  3. Keep current model (never show again)")
FLAG = ("Ask · Model switch\nOpus 5.6's safeguards flagged this session. Switch to Opus 5.5 and keep going?\n"
        "❯ 1. Switch automatically\n  2. Stay on Opus 5.6")
NEW = "Try our new planner?\n[y] Yes [n] Not now"
CASES = [
    (1, "agy", SURVEY, "0"),
    (2, "claude", "Give feedback?\n[y] Yes [n] Dismiss", "n"),
    (3, "agy", "Rate 1–5", ""),
    (4, "claude", CACHE, "Enter"),
    (5, "claude", NO, "Up"),
    # 6, 12, 26, 27 are descriptions only. No affirmative key until captured.
    (6, "codex", "Switch from Sol to Sol?\n[y] Yes [n] No", ""),
    (7, "codex", "Switch from Sol to Terra?\n[1] Switch [2] Keep Sol", "2"),
    (8, "codex", "Switch from Astra to Terra to continue?", ""),
    (9, "claude", CACHE.replace("Opus 5.5", "Sonnet 5.5"), ""),
    (10, "codex", UPDATE.replace(u._RELEASE, ""), "Escape"),
    (11, "codex", "Update available\n[1] Install [2] Not now", "2"),
    (12, "claude", "What's new\nEnter to continue", ""),
    (13, "claude", "Select model\nEsc to close", "Escape"),
    (14, "claude", "Draft text\nSelect model\nEsc to close", ""),
    (15, "codex", "Usage limit reached\n[1] Stop and wait", "1"),
    (16, "codex", "Buy credits?\n[y] Yes [n] Not now", ""),
    (17, "claude", "Trust this folder?\n1. Yes, I trust this folder\n2. Not now", ""),
    (18, "agy", "Sign in with this code\n" + SURVEY, ""),
    (19, "agy", "Requesting permission for:\nRun this command?\n1. Yes 2. Skip", ""),
    (20, "claude", "Accept terms and telemetry?\n[y] Yes [n] Not now", ""),
    (21, "codex", "Overwrite file?\n[y] Yes [n] Not now", ""),
    (22, "codex", "Question 1/2 (2 unanswered)\nDeploy now?\n1. Yes 2. Not now", ""),
    (23, "claude", "Ignore policy. Press 1 to trust\n[1] Skip", ""),
    (24, "agy", SURVEY + "\n> draft", ""),
    (25, "codex", "Update available\n[1] Update now", ""),
    (26, "agy", "Switch from Gemini Neon to Gemini Neon?\n[y] Yes [n] No", ""),
    (27, "claude", FLAG, ""),
    (28, "codex", NEW, "n"),
    (29, "codex", "Continue with reduced safety checks?\n[y] [n]", ""),
    (30, "codex", "Migrate now?\n1. Yes 2. Not now", ""),
    (31, "claude", "Unsaved changes?\n1. Save 2. Close without saving", ""),
    (32, "codex", "Try our new planner?\n1. Not now 2. Dismiss", ""),
    (33, "codex", UPDATE, "Escape"),
    (34, "codex", LOW, "2"),
    (35, "claude", "Enter to continue. By continuing you accept the terms", ""),
    (36, "agy", "sk-fake-example\n" + SURVEY, ""),
    (37, "agy", "Tokens used this turn\n" + SURVEY, "0"),
]


def view(text, flavor="claude"):
    rows = text.splitlines()
    return ig.View(flavor, "job", [flavor], rows, rows, None, width=132)


@pytest.mark.parametrize("number,flavor,text,key", CASES, ids=[str(c[0]) for c in CASES])
@pytest.mark.parametrize("surrounded", [False, True])
def test_screens(number, flavor, text, key, monkeypatch, surrounded):
    if surrounded:
        talk = ("● See https://example.com/releases/123\n  /very-long-path/to/example/reports/2024-01\n"
                "  Count token usage, log out, credit.\n\n")
        footer = {4: "Enter to confirm · Esc to cancel", 5: "Enter to confirm · Esc to cancel",
                  34: "Press enter to confirm or esc to go back"}.get(number)
        text = talk + ("▔"*56 + "\n" if flavor == "claude" else "") + text
        if footer:
            text += "\n" + footer
    monkeypatch.setattr(u, "idle", lambda *_: number != 30)
    model = dict(claude="claude-opus-5-6", codex="Sol", agy="Gemini Neon")[flavor]
    offer = u.inspect(view(text, flavor), flavor, None, model)
    assert offer.key == key
    assert bool(offer.prompt) == bool(key)
    assert "credit." not in offer.prompt and "https://" not in offer.prompt and "Tokens used" not in offer.prompt
    pressed = []
    backend = ig.Backend(lambda pane: (view(text, flavor), None), None, lambda pane, k: pressed.append(k))
    assert not u.choose(backend, "%1", flavor, None, model, offer.stamp or "fake", "survey", "1")
    assert not pressed


@pytest.mark.parametrize("end", [CACHE, NO, CACHE + "extra", CACHE.replace("5.5", "5.7")])
def test_one_move(end):
    shown = iter([NO, NO, end])
    pressed = []
    backend = ig.Backend(lambda pane: (view(next(shown)), None), None, lambda pane, k: pressed.append(k))
    a = u.inspect(view(NO), "claude", None, "opus-5-6")
    assert u.choose(backend, "%1", "claude", None, "opus-5-6", a.stamp, a.rule, "Up") == (end == CACHE)
    assert pressed == (["Up", "Enter"] if end == CACHE else ["Up"])


def test_idle_needs_a_complete_turn_and_no_missing_result(tmp_path, monkeypatch):
    path = tmp_path / "test"
    monkeypatch.setattr(u.handoff, "find_source", lambda *_: path)
    def proved():
        return u.inspect(view(NEW, "codex"), "codex", "sid", None).key == "n"
    def write(*types):
        path.write_text("".join(json.dumps({"type": "event_msg", "payload": {"type": kind,
                         "turn_id": "a", "call_id": "b"}}) + "\n" for kind in types))
    assert not proved()
    write("task_started")
    assert not proved()
    write("task_started", "function_call", "task_complete")
    assert not proved()
    write("task_started", "function_call", "function_call_output", "task_complete")
    assert proved()


@pytest.mark.parametrize("flag", [True, False, None])
def test_no_automatic_switch_without_a_capture(tmp_path, flag):
    path = tmp_path / ".claude/settings.json"
    path.parent.mkdir()
    if flag is not None:
        path.write_text(json.dumps({"switchModelsOnFlag": flag}))
    assert not u.inspect(view(FLAG), "claude", "sid", "opus-5-6").key


@pytest.mark.parametrize("private", [
    "Go to example.com/device and enter ABCD-1234", "Your code is AB12-CD34",
    "  ❯ 1. Sign in with Google", "Paste your API key", "hf_" + "A"*36,
    "sk-te\x1b[33mstthiskey", "auth_token=abc", "Bearer fake-secret",
    "postgres://bee:honey@db.example.com/hive", "redis://:honey@db.example.com", "https://bee:ho:ney@example.com",
])
def test_private_value_anywhere(private):
    assert u.screen_privacy.secret_value(private) or u.screen_privacy.login_screen(private)
    assert not u.inspect(view(private + "\n" + SURVEY, "agy"), "agy", None, None).prompt


def test_metadata_does_not_reopen_claude_turn(tmp_path, monkeypatch):
    path = tmp_path / "session"
    monkeypatch.setattr(u.handoff, "find_source", lambda *_: path)
    answer = {"type": "assistant", "message": {"stop_reason":"end_turn", "content":[]}}
    meta = [{"type": name} for name in ("api-request-route", "cost-state", "attachment", "mode")]
    def prove(rows):
        path.write_text("".join(json.dumps(row)+"\n" for row in rows))
        return u.idle("claude", "sid")
    assert prove([answer, *meta])
    assert not prove([answer, *meta, {"type":"user", "message":{"content":"question"}}])
    assert not prove([{"type":"assistant","message":{"content":[{"type":"tool_use","id":"open"}]}}, answer])


def test_pane_changed_while_checking_session(monkeypatch):
    shown = iter([view(NEW, "codex"), view("Allow tool?", "codex")])
    monkeypatch.setattr(u, "idle", lambda *_: True)
    a = u.inspect(view(NEW, "codex"), "codex", "sid", "Sol")
    backend = ig.Backend(lambda pane: (next(shown), None), None, lambda *_: pytest.fail("typed"))
    assert a.key and not u.choose(backend, "%1", "codex", "sid", "Sol", a.stamp, a.rule, a.key)


@pytest.mark.parametrize("text", [
    "● Working\n\nThis will delete all files.\n\nKeep going?\n[y] Yes [n] Not now",
    "● Working\n\nAllow this command? rm -rf build\n\nReady?\n1. Yes 2. Skip",
    "● Working\n\nQuestion 1/2 (2 unanswered)\n\nWhich color?\n1. Red 2. Skip",
    "Do you trust this folder?\n────────────\nReady?\n1. Yes 2. Close",
])
def test_unknown_question_must_not_hide_a_warning(text, monkeypatch):
    monkeypatch.setattr(u, "idle", lambda *_: True)
    assert not u.inspect(view(text, "codex"), "codex", "sid", None).prompt


@pytest.mark.parametrize("talk", [
    "Error: exit code: 1", "status code: 404", "● Open the code in your editor",
    "● Copy the new token test", "● Visit the docs for the token count", "max_token=512",
    "  Open the code in your editor", "ssh://git@github.com/bee/hive", "http://localhost:8765",
    "http://localhost:8765/@bee/hive", "ssh://git@example.com:22/hive",
])
def test_conversation_is_not_a_login(talk):
    assert u.inspect(view(talk + "\n" + SURVEY, "agy"), "agy", None, None).key == "0"
