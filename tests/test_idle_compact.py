"""Idle compaction (agent_swarm/idle_compact.py), with fake panes and logs.
Screens are made-up copies of what agy 1.6.1 and Codex 0.177.4 showed in the
scratch tests on #1063."""

import json
import os
import time
from pathlib import Path

import pytest

from agent_swarm import activity, db, idle_compact, tmux

RULE = "─" * 100
AGY_FOOTER = "? for shortcuts                                                       Gemini Neon · medium"


def agy(tokens="512k", footer=AGY_FOOTER, prompt=">", panel=None, done=0):
    lines = ["  ▄▀▀      ▀▀▄", "● Ran (./build.sh)", "  ok"]
    lines += [RULE + " Conversation compacted " + RULE] * done
    lines += [RULE, prompt, RULE]
    if panel:
        lines += [f"  ● {panel}", RULE]
    lines += [footer, f"ctx [██░░░░░░░░] 51.2% ({tokens} / 1.0M)"]
    return "\n".join(lines) + "\n"


def codex(prompt="\x1b[1m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m", busy=False):
    lines = ["• Done: the parser is fixed."]
    if busy:
        lines.append("  1 background terminal running · /ps to view · /stop to close")
    lines += [RULE, prompt, RULE,
              "  GPT-6.2-Sol medium · ~/repo · Context 51% used · weekly 80% left · 01a1 · repo · karans-linux",
              "  ← for agents · ? for shortcuts"]
    return "\n".join(lines) + "\n"


class Panes:
    """What each fake pane shows; a typed /compact can change it."""

    def __init__(self, monkeypatch, client):
        self.screens: dict[str, str] = {}
        self.after: dict[str, callable] = {}
        self.typed: list[tuple] = []
        monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (self.screens[pane], None))

        def deliver(pane, text, message_prefix=None, submit_key=None, flavor=None, retry_submit=True):
            self.typed.append((pane, text, retry_submit))
            if pane in self.after:
                self.after[pane]()
            return True, None
        monkeypatch.setattr(tmux, "deliver", deliver)


@pytest.fixture()
def setup(client, monkeypatch):
    hub = client.app.state.hub
    panes = Panes(monkeypatch, client)
    compactor = hub.idle_compactor
    monkeypatch.setattr(compactor, "version", lambda flavor, pane: {"agy": "1.6.1", "codex": "0.177.4"}[flavor])
    monkeypatch.setattr(compactor, "width", lambda pane: 120)
    monkeypatch.setattr(idle_compact, "CONFIRM_POLL", 0.0)
    monkeypatch.setattr(idle_compact, "CONFIRM_WAIT", 0.2)
    db.set_idle_compact_settings(hub.conn, enabled=True)
    team = db.create_team(hub.conn, "Buzz")

    def agent(user_id, flavor="agy", pane="0:0.0", screen=None, queen=True, agent_id=None):
        db.register(hub.conn, user_id, pane, agent_id=agent_id, flavor=flavor, tmux_server="srv-1",
                    node=hub.fleet.local.name)
        if queen:
            db.set_agent_team(hub.conn, user_id, team["id"])
            db.update_team(hub.conn, team["id"], queen=user_id)
        panes.screens[pane] = screen if screen is not None else agy()
        hub.registry[user_id] = {"status": "idle", "changed_at": time.time(), "error": None, "context": None}
        settle(user_id, pane)
        return db.get_recipient(hub.conn, user_id)

    def settle(user_id, pane="0:0.0"):
        """What the monitor does: note the screen it last saw."""
        hub.registry[user_id]["hash"] = activity.snapshot_hash(activity.strip_colors(panes.screens[pane]))

    later = time.time() + 55 * 60
    return hub, panes, compactor, agent, later, settle


def reason(compactor, user_id):
    return compactor.seen[user_id].get("reason")


def test_a_large_idle_agy_queen_is_compacted_once(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    panes.after["0:0.0"] = lambda: panes.screens.update({"0:0.0": agy(done=1)})
    assert compactor.tick(later) == "gnu"
    assert panes.typed == [("0:0.0", "/compact", False)]
    row = db.last_idle_compaction(hub.conn, "gnu")
    assert (row["result"], row["tokens"]) == ("compacted", 512_000)
    # The compaction changed the screen; that is not a new idle period.
    hub.registry["gnu"]["changed_at"] = time.time()
    assert compactor.tick(later + 3600) is None
    assert reason(compactor, "gnu") == "already tried this idle period (compacted)"
    assert len(panes.typed) == 1


def test_new_activity_starts_a_new_idle_period(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    panes.after["0:0.0"] = lambda: panes.screens.update({"0:0.0": agy(done=1)})
    compactor.tick(later)
    time.sleep(0.01)
    db.record_message(hub.conn, sender="owner", recipient="gnu", context=None, content="hi", status="delivered")
    assert compactor.tick(time.time() + 60) is None
    assert reason(compactor, "gnu").startswith("idle 1 of 54")
    panes.after["0:0.0"] = lambda: panes.screens.update({"0:0.0": agy(done=2)})
    settle("gnu")
    assert compactor.tick(later + 60) == "gnu"
    assert len(panes.typed) == 2


@pytest.mark.parametrize("screen, why", [
    (agy(tokens="150k"), "context 150,000 tokens, under 200,000"),
    (agy(footer=AGY_FOOTER + " · 1 task(s) · /tasks"), "a task or subagent runs (agy's footer)"),
    (agy(footer=AGY_FOOTER + " · 1 subagent · /agents"), "a task or subagent runs (agy's footer)"),
    (agy(panel="[12:41:51] ./job.sh running"), "a job shows in agy's panel"),
    (agy(prompt="> half a thought"), "its input box is not empty"),
    (agy(footer="Gemini Neon · medium"), "cannot see agy's footer"),
    (agy().replace("ctx [██░░░░░░░░] 51.2% (512k / 1.0M)", ""), "context unknown"),
    ("$ \n", "cannot find agy's input box"),
])
def test_agy_is_skipped_unless_its_screen_is_clear(setup, screen, why):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu", screen=screen)
    assert compactor.tick(later) is None
    assert reason(compactor, "gnu") == why
    assert panes.typed == []


def test_other_reasons_to_skip(setup, monkeypatch):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    for change, why in [
        (lambda: monkeypatch.setattr(compactor, "width", lambda pane: 56), "pane is 56 columns, under 80"),
        (lambda: monkeypatch.setattr(compactor, "version", lambda f, p: "1.7.0"), "agy 1.7.0 is not tested"),
        (lambda: monkeypatch.setattr(compactor, "version", lambda f, p: None), "agy version unknown is not tested"),
        (lambda: hub.registry["gnu"].update(status="working"), "not idle (working)"),
        (lambda: hub.registry["gnu"].update(status="needs_attention"), "not idle (needs attention)"),
        (lambda: hub.registry["gnu"].update(error="boom"), "an error shows on its screen"),
    ]:
        saved = (compactor.width, compactor.version, dict(hub.registry["gnu"]))
        change()
        assert compactor.tick(later) is None
        assert reason(compactor, "gnu") == why
        monkeypatch.setattr(compactor, "width", saved[0])
        monkeypatch.setattr(compactor, "version", saved[1])
        hub.registry["gnu"] = saved[2]
    assert compactor.tick(later - 2 * 60) is None
    assert reason(compactor, "gnu").startswith("idle 52 of 54")
    assert panes.typed == []


def test_a_message_still_in_flight_blocks_it(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    db.record_message(hub.conn, sender="owner", recipient="gnu", context=None, content="hi", status="pending")
    hub.registry["gnu"]["changed_at"] = time.time()
    assert compactor.tick(later) is None
    assert reason(compactor, "gnu") == "a message to it is pending"


def test_only_queens_and_the_supervisor_are_covered(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu", queen=False)
    assert compactor.tick(later) is None
    assert "gnu" not in compactor.seen
    db.set_supervisor(hub.conn, "gnu", "watch", 0)
    assert compactor.tick(later) == "gnu"


def test_claude_is_native_and_pi_off(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("claw", flavor="claude")
    assert compactor.tick(later) is None
    assert reason(compactor, "claw") == "native"
    db.update_team(hub.conn, db.list_teams(hub.conn)[0]["id"], queen=None)
    agent("pika", flavor="pi")
    assert compactor.tick(later) is None
    assert reason(compactor, "pika") == "off for pi"


def test_agents_idle_from_before_it_was_turned_on_wait(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    db.set_idle_compact_settings(hub.conn, enabled=False)
    time.sleep(0.01)
    db.set_idle_compact_settings(hub.conn, enabled=True)
    assert compactor.tick(later) is None
    assert reason(compactor, "gnu") == "idle since before this was turned on; waits for its next activity"


def test_off_by_default_and_off_types_nothing(setup):
    hub, panes, compactor, agent, later, settle = setup
    assert db.IDLE_COMPACT_DEFAULTS["enabled"] is False
    agent("gnu")
    db.set_idle_compact_settings(hub.conn, enabled=False)
    assert compactor.tick(later) is None
    assert compactor.seen["gnu"]["reason"] == "idle compaction is off"
    assert panes.typed == []


def test_a_change_before_the_lock_means_nothing_is_typed(setup, monkeypatch):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    looks = []
    real = compactor.look

    def look(r, node):
        looks.append(1)
        if len(looks) == 2:  # the check under the pane lock
            panes.screens["0:0.0"] = agy(prompt="> owner typing")
        return real(r, node)
    monkeypatch.setattr(compactor, "look", look)
    assert compactor.tick(later) == "gnu"
    assert panes.typed == []
    row = db.last_idle_compaction(hub.conn, "gnu")
    assert (row["result"], row["detail"]) == ("not sent", "its screen changed since the monitor's last look")
    # Never tried again in the same idle period.
    assert compactor.tick(later + 3600) is None


def test_no_end_seen_is_not_confirmed_and_not_retried(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    assert compactor.tick(later) == "gnu"
    assert db.last_idle_compaction(hub.conn, "gnu")["result"] == "not confirmed"
    assert compactor.tick(later + 3600) is None
    assert len(panes.typed) == 1


def test_one_agent_per_check_longest_idle_first(setup, monkeypatch):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu", pane="0:0.0")
    agent("yak", pane="0:1.0", queen=False)
    db.set_supervisor(hub.conn, "yak", "watch", 0)
    hub.registry["gnu"]["changed_at"] -= 600
    assert compactor.tick(later) == "gnu"
    assert compactor.tick(later) == "yak"
    assert [t[0] for t in panes.typed] == ["0:0.0", "0:1.0"]


# ---- Codex -----------------------------------------------------------------------

SESSION = "01a1aaaa-0000-7000-8000-000000000001"


def rollout(*entries):
    path = Path(os.environ["CODEX_HOME"]) / "sessions" / "2026" / "12" / "22" / f"rollout-x-{SESSION}.jsonl"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a") as f:
        for e in entries:
            f.write(json.dumps({"type": "event_msg", "payload": e}) + "\n")
    return path


def tokens(n):
    return {"type": "token_count", "info": {"last_token_usage": {"total_tokens": n}, "model_context_window": 475000}}


def item(type_, **more):
    return {"type": "item_completed", "item": {"type": type_, **more}}


def test_a_large_idle_codex_queen_is_compacted_and_confirmed_by_its_log(setup):
    hub, panes, compactor, agent, later, settle = setup
    rollout(tokens(300_000))
    agent("owl", flavor="codex", screen=codex(), agent_id=SESSION)
    panes.after["0:0.0"] = lambda: rollout(item("ContextCompaction"), tokens(40_000))
    assert compactor.tick(later) == "owl"
    assert panes.typed == [("0:0.0", "/compact", False)]
    assert db.last_idle_compaction(hub.conn, "owl")["result"] == "compacted"


@pytest.mark.parametrize("log, screen, why", [
    ([tokens(300_000), item("SubAgentActivity", kind="started", agent_thread_id="t1")], codex(),
     "a subagent runs (Codex session log)"),
    ([tokens(300_000)], codex(busy=True), "a background terminal runs"),
    ([tokens(300_000)], codex(prompt="\x1b[1m›\x1b[0m fix the parser"), "its input box is not empty"),
    ([tokens(120_000)], codex(), "context 120,000 tokens, under 200,000"),
    ([], codex(), "context unknown"),
])
def test_codex_is_skipped_unless_screen_and_log_are_clear(setup, log, screen, why):
    hub, panes, compactor, agent, later, settle = setup
    rollout(*log)
    agent("owl", flavor="codex", screen=screen, agent_id=SESSION)
    assert compactor.tick(later) is None
    assert reason(compactor, "owl") == why


def test_a_finished_codex_subagent_does_not_block(setup):
    hub, panes, compactor, agent, later, settle = setup
    rollout(tokens(300_000), item("SubAgentActivity", kind="started", agent_thread_id="t1"),
            item("SubAgentActivity", kind="completed", agent_thread_id="t1"))
    agent("owl", flavor="codex", screen=codex(), agent_id=SESSION)
    assert compactor.tick(later) == "owl"


def test_codex_without_a_readable_log_is_skipped(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("owl", flavor="codex", screen=codex(), agent_id="01a1bbbb-0000-7000-8000-000000000009")
    assert compactor.tick(later) is None
    assert reason(compactor, "owl") == "cannot read its Codex session log"


def test_an_agent_on_another_machine_is_skipped(setup, monkeypatch):
    hub, panes, compactor, agent, later, settle = setup
    agent("owl", flavor="codex", screen=codex(), agent_id=SESSION)
    monkeypatch.setattr(hub, "node_of", lambda r: object())
    assert compactor.tick(later) is None
    assert reason(compactor, "owl") == "on another machine: the hub cannot check its harness version or session log"


# ---- The panel's routes ------------------------------------------------------------

def test_the_owner_sets_it_and_agents_may_not(setup, client):
    hub, panes, compactor, agent, later, settle = setup
    view = client.put("/idle-compact", json={"min_tokens": 250_000, "idle_minutes": 90}).json()
    assert view["settings"]["min_tokens"] == 250_000 and view["settings"]["idle_minutes"] == 90
    assert {h["flavor"]: h["mode"] for h in view["harnesses"]} == {
        "agy": "on", "codex": "on", "claude": "native", "pi": "off"}
    assert "Jobs started outside agy are not visible to Buzz." in [h["note"] for h in view["harnesses"]]
    assert client.put("/idle-compact", json={"idle_minutes": 0}).status_code == 422
    assert client.put("/idle-compact", json={}).status_code == 422
    remote = client.__class__(client.app, client=("10.0.0.9", 5000))
    assert remote.put("/idle-compact", json={"enabled": False}).status_code in (401, 403)
    assert remote.get("/idle-compact").status_code in (401, 403)


# ---- The screen readers on their own ------------------------------------------------

def test_codex_placeholder_is_an_empty_input_box_and_typed_text_is_not():
    assert idle_compact.read_codex(codex()).input_empty
    assert idle_compact.read_codex(codex(prompt="\x1b[1m›\x1b[0m ")).input_empty
    assert not idle_compact.read_codex(codex(prompt="\x1b[1m›\x1b[0m half \x1b[2mdim\x1b[0m")).input_empty


def test_agy_counts_the_compaction_lines_and_reads_tokens():
    screen = idle_compact.read_agy(agy(tokens="1.2M", done=2))
    assert (screen.compactions, screen.tokens, screen.busy, screen.unclear) == (2, 1_200_000, None, None)


def test_the_command_line_shows_and_changes_it(fake_hub, capsys):
    from agent_swarm import client as buzz
    view = {"settings": {"enabled": True, "min_tokens": 200_000, "idle_minutes": 54, "enabled_at": 1.0},
            "harnesses": [{"flavor": "agy", "mode": "on", "note": "Jobs started outside agy are not visible to Buzz."}],
            "agents": [{"user_id": "gnu", "state": "skipped", "reason": "context unknown"}], "recent": []}
    fake_hub.handler = lambda method, path, kwargs: (200, view)
    assert buzz.main(["idle-compact", "on", "--idle-minutes", "90"]) == 0
    assert fake_hub.calls[-1][:2] == ("PUT", "/idle-compact")
    assert fake_hub.calls[-1][2]["json"] == {"idle_minutes": 90, "enabled": True}
    out = capsys.readouterr().out
    assert "idle compaction is on: from 200,000 tokens, after 54 min idle" in out
    assert "gnu: skipped (context unknown)" in out
    assert buzz.main(["idle-compact"]) == 0
    assert fake_hub.calls[-1][:2] == ("GET", "/idle-compact")


def test_the_codex_log_is_read_in_whole_lines_however_long(setup, monkeypatch):
    hub, panes, compactor, agent, later, settle = setup
    monkeypatch.setattr(idle_compact, "LOG_CHUNK", 64)
    path = rollout(tokens(300_000), {"type": "note", "text": "x" * 1000},
                   item("SubAgentActivity", kind="started", agent_thread_id="t1"))
    with path.open("a") as f:
        f.write('{"type": "event_msg", "payload": {"type": "half')  # still being written
    state = compactor.codex.read(SESSION)
    assert (state.tokens, state.open, state.unclear) == (300_000, {"t1"}, "its Codex session log is being written")
    with path.open("a") as f:
        f.write('"}}\n')
    rollout(item("SubAgentActivity", kind="completed", agent_thread_id="t1"), tokens(250_000))
    state = compactor.codex.read(SESSION)
    assert (state.tokens, state.open, state.unclear) == (250_000, set(), None)



# ---- What changes between the check and the typing (serval on 01c5c8a) --------------

@pytest.mark.parametrize("change, why", [
    (lambda hub: db.set_idle_compact_settings(hub.conn, enabled=False), "turned off"),
    (lambda hub: db.set_idle_compact_settings(hub.conn, min_tokens=600_000), "context 512,000 tokens, under 600,000"),
    (lambda hub: db.update_team(hub.conn, db.list_teams(hub.conn)[0]["id"], queen=None),
     "no longer a queen or the supervisor"),
])
def test_settings_and_roles_are_read_again_under_the_lock(setup, monkeypatch, change, why):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    real = hub.type_into

    def type_into(r, node, send, check=None):
        change(hub)  # after the check chose it, before the lock is held
        return real(r, node, send, check)
    monkeypatch.setattr(hub, "type_into", type_into)
    assert compactor.tick(later) == "gnu"
    assert panes.typed == []
    row = db.last_idle_compaction(hub.conn, "gnu")
    assert (row["result"], row["detail"]) == ("not sent", why)


@pytest.mark.parametrize("second", [
    codex().replace("• Done: the parser is fixed.", "• Working (2s • esc to interrupt)"),
    codex(prompt="\x1b[1m›\x1b[0m first line of a draft\n  second line"),
])
def test_a_codex_screen_that_changed_or_holds_a_draft_is_not_typed_into(setup, monkeypatch, second):
    hub, panes, compactor, agent, later, settle = setup
    rollout(tokens(300_000))
    agent("owl", flavor="codex", screen=codex(), agent_id=SESSION)
    looks = []
    real = compactor.look

    def look(r, node, settled=True):
        looks.append(1)
        if len(looks) == 2:  # under the lock; the registry still says idle
            panes.screens["0:0.0"] = second
        return real(r, node, settled)
    monkeypatch.setattr(compactor, "look", look)
    assert compactor.tick(later) == "owl"
    assert panes.typed == []
    assert db.last_idle_compaction(hub.conn, "owl")["detail"] == "its screen changed since the monitor's last look"


@pytest.mark.parametrize("screen, empty, busy", [
    (codex().replace("• Done: the parser is fixed.", "• Working (2s • esc to interrupt)"), True, "Codex is working"),
    (codex(prompt="\x1b[1m›\x1b[0m first line of a draft\n  second line"), False, None),
    (codex(prompt="\x1b[1m›\x1b[0m \x1b[2mAsk Codex\x1b[0m\n  more"), False, None),
])
def test_the_codex_reader_wants_one_empty_row_and_an_idle_screen(screen, empty, busy):
    found = idle_compact.read_codex(screen)
    assert (found.input_empty, found.busy) == (empty, busy)


def test_codex_without_its_footer_is_unclear():
    screen = idle_compact.read_codex(codex().replace("  ← for agents · ? for shortcuts", ""))
    assert screen.unclear == "cannot see Codex's footer"


@pytest.mark.parametrize("screen, why", [
    (agy(footer=AGY_FOOTER + "\n                 · 1 task(s) · /tasks"), "a task or subagent runs (agy's footer)"),
    (agy(prompt=">  first line\n   second"), None),
    (agy().replace("● Ran (./build.sh)", "Compacting conversation… (3s · esc to cancel)"), "agy is working"),
])
def test_agy_reads_every_footer_line_and_wants_one_empty_row(screen, why):
    found = idle_compact.read_agy(screen)
    assert found.busy == why
    if why is None:
        assert not found.input_empty


@pytest.mark.parametrize("log, why", [
    ([tokens(300_000), item("SubAgentActivity", kind="started", agent_thread_id="t1"),
      item("SubAgentActivity", kind="completed", agent_thread_id="t1"),
      item("SubAgentActivity", kind="started", agent_thread_id="t1")], "a subagent runs (Codex session log)"),
    ([tokens(300_000), item("SubAgentActivity", kind="started")], "its Codex session log has a line that does not parse"),
])
def test_codex_subagents_follow_the_log_in_order(setup, log, why):
    hub, panes, compactor, agent, later, settle = setup
    rollout(*log)
    agent("owl", flavor="codex", screen=codex(), agent_id=SESSION)
    assert compactor.tick(later) is None
    assert reason(compactor, "owl") == why


def test_a_broken_or_half_written_codex_log_means_skip(setup):
    hub, panes, compactor, agent, later, settle = setup
    path = rollout(tokens(300_000))
    with path.open("a") as f:
        f.write('{"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "SubAgentActivity", "kind": "sta')
    agent("owl", flavor="codex", screen=codex(), agent_id=SESSION)
    assert compactor.tick(later) is None
    assert reason(compactor, "owl") == "its Codex session log is being written"
    with path.open("a") as f:
        f.write("rted\n")  # now whole, but not JSON
    assert compactor.tick(later) is None
    assert reason(compactor, "owl") == "its Codex session log has a line that does not parse"



# ---- The version gate: only the harness plainly in front (serval on 01c5c8a) ----------

@pytest.fixture
def procs(monkeypatch):
    """A fake /proc: pid -> (exe, state, pgrp, tpgid, parent)."""
    table = {}
    monkeypatch.setattr(idle_compact, "_children", lambda: {
        parent: [p for p, row in table.items() if row[4] == parent] for parent in {row[4] for row in table.values()}})
    monkeypatch.setattr(idle_compact, "_stat", lambda pid: (
        [table[pid][1], str(table[pid][4]), str(table[pid][2]), "0", "0", str(table[pid][3])] + ["0"] * 14 + ["7"]
        if pid in table else None))

    def readlink(path):
        pid = int(path.split("/")[2])
        if pid not in table:
            raise OSError
        return table[pid][0]
    monkeypatch.setattr(idle_compact.os, "readlink", readlink)
    return table


@pytest.mark.parametrize("command, rows, why", [
    ("agy", {10: ("/bin/bash", "S", 20, 20, 1), 20: ("/x/agy.17.old (deleted)", "S", 20, 20, 10)}, None),
    ("bash", {10: ("/bin/bash", "S", 10, 10, 1), 20: ("/x/agy", "T", 20, 10, 10)}, "the program in front is bash, not agy"),
    ("agy", {10: ("/bin/bash", "S", 30, 30, 1), 20: ("/x/agy", "S", 20, 30, 10), 30: ("/x/agy", "S", 30, 30, 10)},
     "2 agy processes in its pane, not one"),
    ("agy", {10: ("/bin/bash", "S", 30, 30, 1), 20: ("/x/agy", "S", 20, 30, 10)}, "agy is not the program in front of its pane"),
    ("agy", {10: ("/bin/bash", "S", 20, 20, 1), 20: ("/x/agy", "T", 20, 20, 10)}, "agy is stopped"),
    ("agy", {10: ("/bin/bash", "S", 10, 10, 1)}, "0 agy processes in its pane, not one"),
])
def test_the_harness_must_be_the_one_program_in_front(procs, monkeypatch, command, rows, why):
    procs.update(rows)
    monkeypatch.setattr(tmux, "_tmux_out", lambda *a: f"10 {command}\n")
    if why is None:
        assert idle_compact.harness_process("agy", "%1") == 20
    else:
        with pytest.raises(idle_compact.Unready, match=why):
            idle_compact.harness_process("agy", "%1")


# ---- Claims (serval on 01c5c8a) ------------------------------------------------

def test_a_nested_check_cannot_claim_the_same_idle_period(setup, monkeypatch):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    real = db.claim_idle_compaction
    inner = []

    def claim(*args, **kwargs):
        if not inner:
            inner.append(None)
            inner[0] = compactor.tick(later)  # a second check between selection and claim
        return real(*args, **kwargs)
    monkeypatch.setattr(db, "claim_idle_compaction", claim)
    assert compactor.tick(later) is None  # its claim was refused
    assert inner == ["gnu"]
    assert len(panes.typed) == 1
    assert [c["user_id"] for c in db.recent_idle_compactions(hub.conn)] == ["gnu"]


def test_a_claim_is_refused_when_one_exists_since_the_last_activity(setup):
    hub, panes, compactor, agent, later, settle = setup
    first = db.claim_idle_compaction(hub.conn, "gnu", "agy", 100.0, 1, 50.0)
    assert first is not None
    assert db.claim_idle_compaction(hub.conn, "gnu", "agy", 100.0, 1, 50.0) is None
    db.finish_idle_compaction(hub.conn, first, "not confirmed")
    assert db.claim_idle_compaction(hub.conn, "gnu", "agy", 100.0, 1, 50.0) is None
    assert db.claim_idle_compaction(hub.conn, "gnu", "agy", 100.0, 1, time.time() + 1) is not None


def test_a_rename_carries_the_idle_compaction_history(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu")
    db.claim_idle_compaction(hub.conn, "gnu", "agy", 100.0, 1, 50.0)
    db.rename_recipient(hub.conn, "gnu", "gnu2")
    assert db.last_idle_compaction(hub.conn, "gnu2") is not None
    assert db.last_idle_compaction(hub.conn, "gnu") is None


@pytest.mark.parametrize("bad", [
    {"type": "token_count", "info": {"last_token_usage": [1]}},
    {"type": "token_count", "info": {"last_token_usage": {"total_tokens": "300000"}}},
    item("SubAgentActivity", kind="started", agent_thread_id=7),
    item("SubAgentActivity", agent_thread_id="t2"),
    {"type": "item_completed", "item": "ContextCompaction"},
])
def test_an_odd_log_entry_keeps_the_agent_skipped_on_every_later_check(setup, bad):
    """All in one chunk, so a reader that moved past it would miss t1."""
    hub, panes, compactor, agent, later, settle = setup
    rollout(tokens(300_000), bad, item("SubAgentActivity", kind="started", agent_thread_id="t1"))
    agent("owl", flavor="codex", screen=codex(), agent_id=SESSION)
    for _ in range(2):
        assert compactor.tick(later) is None
        assert reason(compactor, "owl") == "its Codex session log has a line that does not parse"
    assert panes.typed == []
    assert compactor.codex.read(SESSION).open == {"t1"}


def test_a_token_count_with_no_info_yet_is_fine(setup):
    hub, panes, compactor, agent, later, settle = setup
    rollout({"type": "token_count", "info": None}, tokens(300_000))
    state = compactor.codex.read(SESSION)
    assert (state.tokens, state.unclear) == (300_000, None)
