"""Pure step() tests with fabricated observations; no loop, no tmux."""

import json
from pathlib import Path

from agent_swarm import activity
from agent_swarm.activity import Observation

INTERVAL = 5.0
GRACE = 15.0

CLAUDE_DIALOG = "Do you want to proceed?\n❯ 1. Yes\n  2. No\nEsc to cancel"


def obs(user_id="otter", flavor="claude", pane_alive=True, capture="hello"):
    return Observation(user_id, flavor, pane_alive, capture)


def run(reg, observations, now):
    return activity.step(reg, observations, now, INTERVAL, GRACE)


def test_snapshot_hash_ignores_trailing_whitespace():
    assert activity.snapshot_hash("a   \nb\n\n") == activity.snapshot_hash("a\nb")
    assert activity.snapshot_hash("a") != activity.snapshot_hash("b")


def test_changed_capture_reads_working():
    reg = {}
    run(reg, [obs(capture="screen 1")], now=0)
    run(reg, [obs(capture="screen 2")], now=INTERVAL)
    assert reg["otter"]["status"] == "working"
    assert reg["otter"]["changed_at"] == INTERVAL


def test_static_short_keeps_previous_status():
    reg = {}
    run(reg, [obs(capture="B")], now=0)
    run(reg, [obs(capture="A")], now=INTERVAL)  # working
    run(reg, [obs(capture="A")], now=2 * INTERVAL)  # < 2*interval static
    assert reg["otter"]["status"] == "working"


def test_the_first_look_is_not_known_until_a_later_one_tells():
    for later, when, status in (("A", INTERVAL, "unknown"), ("A", 2 * INTERVAL, "idle"), ("B", INTERVAL, "working")):
        reg = {}
        run(reg, [obs(capture="A")], now=0)
        assert reg["otter"]["status"] == "unknown"
        run(reg, [obs(capture=later)], now=when)
        assert reg["otter"]["status"] == status


def test_static_long_reads_idle():
    reg = {}
    run(reg, [obs(capture="A")], now=0)
    run(reg, [obs(capture="A")], now=3 * INTERVAL)
    assert reg["otter"]["status"] == "idle"
    assert reg["otter"]["detail"] is None


def test_static_long_with_dialog_reads_needs_attention():
    reg = {}
    run(reg, [obs(capture=CLAUDE_DIALOG)], now=0)
    run(reg, [obs(capture=CLAUDE_DIALOG)], now=3 * INTERVAL)
    assert reg["otter"]["status"] == "needs_attention"
    assert reg["otter"]["detail"] == "Do you want to proceed?"


def test_capture_failure_reads_unknown():
    reg = {}
    run(reg, [obs(capture=None)], now=0)
    assert reg["otter"]["status"] == "unknown"


def test_dead_pane_reads_stopped():
    reg = {}
    run(reg, [obs(pane_alive=False, capture=None)], now=0)
    assert reg["otter"]["status"] == "stopped"


def test_dead_pane_beats_capture():
    reg = {}
    run(reg, [obs(pane_alive=False, capture="whatever")], now=0)
    assert reg["otter"]["status"] == "stopped"


def test_notification_emitted_once_then_rearmed():
    reg = {}
    # Establish the static dialog and let it become needs_attention.
    run(reg, [obs(capture=CLAUDE_DIALOG)], now=0)
    run(reg, [obs(capture=CLAUDE_DIALOG)], now=3 * INTERVAL)
    assert reg["otter"]["status"] == "needs_attention"
    since = reg["otter"]["since"]

    # Before grace elapses: no notification.
    assert run(reg, [obs(capture=CLAUDE_DIALOG)], now=since + GRACE - 1) == []
    # At/after grace: exactly one.
    notes = run(reg, [obs(capture=CLAUDE_DIALOG)], now=since + GRACE)
    assert notes == [activity.Notification("otter", "Do you want to proceed?")]
    # Still attention, already notified: silent.
    assert run(reg, [obs(capture=CLAUDE_DIALOG)], now=since + GRACE + INTERVAL) == []

    # Recovery re-arms: agent works, then a fresh dialog fires again.
    run(reg, [obs(capture="back to work")], now=since + GRACE + 2 * INTERVAL)
    assert reg["otter"]["status"] == "working"
    assert reg["otter"]["notified"] is False
    base = since + GRACE + 10 * INTERVAL
    run(reg, [obs(capture=CLAUDE_DIALOG)], now=base)
    run(reg, [obs(capture=CLAUDE_DIALOG)], now=base + 3 * INTERVAL)
    new_since = reg["otter"]["since"]
    notes2 = run(reg, [obs(capture=CLAUDE_DIALOG)], now=new_since + GRACE)
    assert notes2 == [activity.Notification("otter", "Do you want to proceed?")]


def test_unregistered_users_dropped():
    reg = {}
    run(reg, [obs(user_id="otter"), obs(user_id="tapir")], now=0)
    assert set(reg) == {"otter", "tapir"}
    run(reg, [obs(user_id="otter")], now=INTERVAL)
    assert set(reg) == {"otter"}


# Real screens (trimmed) the detector has to get right.
BADGER_PROSE = """\
• Noted. #9131 is already approved, and my pass found no additional blocker. I updated Agent Swarm task
  #12 accordingly.

  Remaining recommendations:

  - Approve #9130.
  - Hold #9128 and #9129 for the identified fixes.

─────────────────────────────────────────────────────────────────────

› Ask a follow-up question

  gpt-5.6-sol medium · ~/marin · main"""

CODEX_APPROVAL = """\
• I need to run the test suite.

  Would you like to run the following command?

  $ uv run pytest -q

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for this command in this session (a)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel"""

CLAUDE_PROSE = """\
⏺ Cleanup is on master and pushed. Do you want to restart the launchd service now?

❯ 
  ? for shortcuts"""


def detail(flavor, capture):
    return activity._attention_detail(flavor, capture)


def test_agent_prose_is_not_a_prompt():
    assert detail("codex", BADGER_PROSE) is None
    assert detail("claude", CLAUDE_PROSE) is None
    assert detail("codex", "I'd answer y/n here, and Approve the PR.") is None


def test_codex_approval_prompt_reports_its_question():
    assert detail("codex", CODEX_APPROVAL) == "Would you like to run the following command?"
    # Without the question on screen, the option line still flags it.
    options_only = CODEX_APPROVAL.split("› 1.")[1]
    assert detail("codex", "› 1." + options_only) == "› 1. Yes, proceed (y)"


def test_claude_dialog_reports_its_question():
    assert detail("claude", CLAUDE_DIALOG) == "Do you want to proceed?"


def test_generic_prompts():
    assert detail("generic", "[sudo] password for karan: ") == "[sudo] password for karan:"
    assert detail("pi", "Overwrite file? [y/N]") == "Overwrite file? [y/N]"
    assert detail("generic", "set the password: in config.yaml first") is None


def test_badger_screen_reads_idle_not_attention():
    reg = {}
    run(reg, [obs(flavor="codex", capture=BADGER_PROSE)], now=0)
    run(reg, [obs(flavor="codex", capture=BADGER_PROSE)], now=3 * INTERVAL)
    assert reg["otter"]["status"] == "idle"


CODEX_QUESTION = """\
  └ {"ok":true,"message_id":751,"delivered_to_pane":null,"delivery_error":null}


  Question 1/2 (2 unanswered)
  Which Pi package should task #20 install?

  › 1. Current official (Recommended)  Install @earendil-works/pi-coding-agent.
    2. Deprecated legacy               Install @mariozechner/pi-coding-agent.
    3. None of the above               Optionally, add details in notes (tab).

  tab to add notes | enter to submit answer | ←/→ to navigate questions | esc to interrupt"""


def test_codex_question_form_needs_attention_and_shows_the_question():
    assert detail("codex", CODEX_QUESTION) == "Which Pi package should task #20 install?"
    reg = {}
    run(reg, [obs(flavor="codex", capture=CODEX_QUESTION)], now=0)
    run(reg, [obs(flavor="codex", capture=CODEX_QUESTION)], now=3 * INTERVAL)
    assert reg["otter"]["status"] == "needs_attention"


def test_prose_about_questions_is_not_a_question_form():
    assert detail("codex", "I answered question 3 and moved on.") is None


CLAUDE_TRUST = """\
 Accessing workspace:

 /home/user

 Quick safety check: Is this a project you created or one you trust?
 ❯ No, exit
   Yes, I trust this folder

 Enter to confirm · Esc to cancel
"""

CLAUDE_HOME_TRUST = """\
────────────────────────────────────────────────────────────────────────────────────────────────────
 Trust this folder?

 /home/user

 This is your home folder, so Yes lasts for this session only.
 Files here can run code without asking. Learn more

 ❯ No, exit
   Yes, I trust this folder

 enter to confirm · esc to cancel
"""

CODEX_TRUST = """\
  Trust this folder?
  Codex can read, edit, and run files here, subject to your permission settings.
› 1. Trust and continue
  2. Open restricted
"""


def test_trust_prompts_are_recognized_with_their_folder():
    assert activity.trust_prompt(CLAUDE_TRUST) == "Claude's workspace trust prompt for /home/user"
    assert activity.trust_prompt(CLAUDE_HOME_TRUST) == "Claude's workspace trust prompt for /home/user"
    assert activity.trust_prompt(CODEX_TRUST) == "Codex's workspace trust prompt"


def test_quoting_a_trust_prompt_is_not_one():
    # An agent's own prose can mention the words; only the title with its answer counts.
    assert activity.trust_prompt("● It stopped at Accessing workspace: and I said Yes, I trust this folder.") is None
    assert activity.trust_prompt("● It asked Trust this folder? Yes, I trust this folder.") is None
    assert activity.trust_prompt("Accessing workspace:\n/home/user\n") is None
    assert activity.trust_prompt("Trust this folder?\n/home/user\n") is None
    assert activity.trust_prompt("") is None


def test_a_trust_prompt_shows_as_needing_attention_with_a_clear_reason():
    for prompt in (CLAUDE_TRUST, CLAUDE_HOME_TRUST):
        registry = {}
        obs = [activity.Observation("smew", "claude", True, prompt)]
        for now in (0.0, 2.0, 4.0, 6.0):
            activity.step(registry, obs, now, interval=2.0, grace=0.0)
        assert registry["smew"]["status"] == "needs_attention"
        assert registry["smew"]["detail"] == (
            "waiting at Claude's workspace trust prompt for /home/user: answer it in the pane")


def test_registry_carries_the_footer_context_and_drops_it_with_the_pane():
    reg = {}
    shown = "work\n  GPT-6 medium · ~/r · Context 55% used · weekly 24% left\n"
    run(reg, [obs(flavor="codex", capture=shown)], now=0)
    assert reg["otter"]["context"] == {"percent": 55.0, "window": None}
    run(reg, [obs(flavor="codex", capture="no footer")], now=INTERVAL)
    assert reg["otter"]["context"] is None
    run(reg, [obs(flavor="codex", capture=shown)], now=2 * INTERVAL)
    run(reg, [obs(flavor="codex", pane_alive=False, capture=None)], now=3 * INTERVAL)
    assert reg["otter"]["context"] is None


CODEX_RATE_LIMIT_SWITCH = (
    "Approaching rate limits\n"
    "Switch to gpt-6-luna for lower credit usage?\n"
    "› 1. Switch to gpt-6-luna\n"
    "  2. Keep current model\n"
    "  3. Keep current model (never show again)\n"
)

CODEX_LUNA_RESERVE = (
    "Your included usage is exhausted. Choose an option below to continue.\n"
    "› 1. Continue with Luna Reserve\n"
    "  2. Switch to API key\n"
)


def test_the_registry_tells_whether_a_message_is_queued_on_the_screen():
    screens = json.loads((Path(__file__).parent / "fixtures" / "screens" / "send-now.json").read_text(encoding="utf-8"))
    colored = "\n".join(next(s for s in screens if s["case"] == "claude-tool")["rows"])
    seen = obs(capture=activity.strip_colors(colored))._replace(colored=colored)
    reg = {}
    for look, queued in ((seen, True), (seen._replace(capture=None, colored=None), False), (seen, True),
                         (obs(), False), (seen._replace(pane_alive=False), False), (seen._replace(flavor="pi"), False)):
        run(reg, [look], now=0)
        assert reg["otter"]["queued"] is queued


def test_downgrade_prompts_are_recognized_and_prose_is_ignored():
    assert activity.downgrade_prompt(CODEX_RATE_LIMIT_SWITCH) == "Codex's low-quota model switch prompt"
    assert activity.downgrade_prompt(CODEX_LUNA_RESERVE) == "Codex's Luna Reserve recovery prompt"
    # Talking about the prompt in prose or without the menu option must not match.
    assert activity.downgrade_prompt("It showed Switch to gpt-6-luna for lower credit usage? and I chose Keep current model.") is None
    assert activity.downgrade_prompt("Switch to gpt-6-luna for lower credit usage?\n") is None
    assert activity.downgrade_prompt("") is None


CODEX_UPDATE = (Path(__file__).parent / "fixtures" / "screens" / "codex-update-available.txt").read_text()


def test_codex_update_prompt_is_recognized_and_prose_is_ignored():
    # Captured from Codex 0.177.4 with a cached newer version; no key was sent.
    assert activity.update_prompt(CODEX_UPDATE) == "Codex's update prompt"
    assert activity.update_prompt("✨ Update available! 0.150.0 -> 0.151.0\n› 1. Update now (runs `npm i`)\n") == (
        "Codex's update prompt")
    # Talking about it, or the title without the menu, must not match.
    assert activity.update_prompt("I saw Update available and picked 1. Update now earlier.") is None
    assert activity.update_prompt("Update available · 0.177.4 → 0.177.9\n") is None
    assert activity.update_prompt("") is None


def test_a_codex_update_prompt_shows_as_needing_attention():
    registry = {}
    observations = [activity.Observation("genet", "codex", True, CODEX_UPDATE)]
    for now in (0.0, 2.0, 4.0, 6.0):
        activity.step(registry, observations, now, interval=2.0, grace=0.0)
    assert registry["genet"]["status"] == "needs_attention"
    assert registry["genet"]["detail"] == "waiting at Codex's update prompt: answer it in the pane (choose Skip)"


def test_a_downgrade_prompt_shows_as_needing_attention():
    registry = {}
    observations = [activity.Observation("genet", "codex", True, CODEX_LUNA_RESERVE)]
    for now in (0.0, 2.0, 4.0, 6.0):
        activity.step(registry, observations, now, interval=2.0, grace=0.0)
    assert registry["genet"]["status"] == "needs_attention"
    assert registry["genet"]["detail"] == (
        "waiting at Codex's Luna Reserve recovery prompt: answer it in the pane")


def test_a_prompt_quoted_above_the_input_box_needs_no_attention():
    rule = "─" * 60
    quote = "● It asked:\n  Do you want to proceed?\n❯ 1. Yes\n  Esc to cancel\n"
    box = f"{rule}\n❯\xa0{{}}\n{rule}\n  ⏸ manual mode on\n"
    # Claude draws this row over its box when a real prompt waits for the draft to go.
    waiting = "  Send or clear your message to answer · ctrl+s to stash\n\n"
    for screen, status in ((quote + "\n" + box.format(""), "idle"),
                           (quote + "\n" + waiting + box.format("my draft"), "needs_attention")):
        reg = {}
        run(reg, [obs(capture=screen)], now=0)
        run(reg, [obs(capture=screen)], now=3 * INTERVAL)
        assert reg["otter"]["status"] == status
