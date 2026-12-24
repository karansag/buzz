"""Idle compaction (agent_swarm/idle_compact.py), with fake panes and logs.
Screens are made-up copies of what agy 1.6.1 and 1.6.2 showed in the scratch
tests on #1063 and #1088."""

import time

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




class Panes:
    """What each fake pane shows; a typed /compact can change it."""

    def __init__(self, monkeypatch, client):
        self.screens: dict[str, str] = {}
        self.after: dict[str, callable] = {}
        self.typed: list[tuple] = []
        monkeypatch.setattr(tmux, "capture_pane", lambda pane, colors=False: (self.screens[pane], None))

        def deliver(pane, text, message_prefix=None, submit_key=None, flavor=None, *, purpose, expect_argv=None):
            self.typed.append((pane, text, purpose))
            if pane in self.after:
                self.after[pane]()
            return True, None
        monkeypatch.setattr(tmux, "deliver", deliver)


@pytest.fixture()
def setup(client, monkeypatch):
    hub = client.app.state.hub
    panes = Panes(monkeypatch, client)
    compactor = hub.idle_compactor
    monkeypatch.setattr(compactor, "version", lambda pane: (1, 6, 1))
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
    assert panes.typed == [("0:0.0", "/compact", "command")]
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
    (agy(footer=AGY_FOOTER + " · 1 task(s) · /tasks"), "a task, job or subagent shows under agy's input box"),
    (agy(footer=AGY_FOOTER + " · 1 subagent · /agents"), "a task, job or subagent shows under agy's input box"),
    (agy(panel="[12:41:51] ./job.sh running"), "a task, job or subagent shows under agy's input box"),
    (agy(prompt="> half a thought"), "its input box is not empty"),
    (agy().replace("ctx [██░░░░░░░░] 51.2% (512k / 1.0M)", ""), "agy shows something unexpected under its input box"),
    (agy().replace("ctx [██░░░░░░░░] 51.2% (512k / 1.0M)", "ctx [██░░░░░░░░] 51.2% (/ 1.0M)"), "context unknown"),
    (agy(footer=AGY_FOOTER + " · accept edits"), "agy shows something unexpected under its input box"),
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
        (lambda: monkeypatch.setattr(compactor, "width", lambda pane: 55), "pane is 55 columns, under 56"),
        (lambda: monkeypatch.setattr(compactor, "width", lambda pane: 79),
         "pane is 79 columns; under 80 it needs agy 1.6.4 or newer"),
        (lambda: monkeypatch.setattr(compactor, "version", lambda p: (1, 6, 0)), "agy 1.6.0 is older than 1.6.1"),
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


def test_claude_is_native_and_codex_and_pi_off(setup):
    hub, panes, compactor, agent, later, settle = setup
    agent("claw", flavor="claude")
    assert compactor.tick(later) is None
    assert reason(compactor, "claw") == "native"
    db.update_team(hub.conn, db.list_teams(hub.conn)[0]["id"], queen=None)
    agent("pika", flavor="pi")
    assert compactor.tick(later) is None
    assert reason(compactor, "pika") == "off for pi"
    db.update_team(hub.conn, db.list_teams(hub.conn)[0]["id"], queen=None)
    agent("owl", flavor="codex")
    assert compactor.tick(later) is None
    assert reason(compactor, "owl") == "off for codex"
    assert panes.typed == []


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


# ---- agy versions (#1088) --------------------------------------------------------

@pytest.mark.parametrize("version, why", [
    ((1, 6, 1), None),
    ((1, 6, 2), None),
    ((1, 10, 0), None),
    ((2, 0, 0), None),
    ((1, 6, 0), "agy 1.6.0 is older than 1.6.1"),
    ((1, 5, 30), "agy 1.5.30 is older than 1.6.1"),
    (None, "agy version unknown"),
])
def test_agy_1_6_1_or_newer_is_covered(setup, monkeypatch, version, why):
    hub, panes, compactor, agent, later, settle = setup
    monkeypatch.setattr(compactor, "version", lambda pane: version)
    agent("gnu")
    panes.after["0:0.0"] = lambda: panes.screens.update({"0:0.0": agy(done=1)})
    assert compactor.tick(later) == (None if why else "gnu")
    assert reason(compactor, "gnu") == why


# What agy 1.6.2 showed in the #1088 scratch run: a banner above the input
# box, otherwise the 1.6.1 layout.
AGY_162_IDLE = """ ┃ Introducing Gemini Helium
 ┃ The next evolution of Gemini models for efficient, fast tasks.
 ┃ esc to dismiss
{rule}
>
{rule}
? for shortcuts                                                            Gemini Neon · medium
ctx [██░░░░░░░░] 51.2% (512k / 1.0M)
""".format(rule=RULE)
AGY_162_JOB = """● Running (./job.sh) (ctrl+o to expand)
  started.
{rule}
>
{rule}
  ● [09:37:50] ./job.sh running
{rule}
? for shortcuts                                           Gemini Neon · medium · 1 task(s) · /tasks
ctx [░░░░░░░░░░] 3.5% (13k / 1.0M)
""".format(rule=RULE)
AGY_162_DONE = """{rule} Conversation compacted {rule}
                    5 steps summarized · context 14.0k → ~18.2k (598 summary) · took 7s
{rule}
>
{rule}
? for shortcuts                                                            Gemini Neon · medium
ctx [░░░░░░░░░░] 3.5% (13k / 1.0M)
""".format(rule=RULE)


def test_agy_1_6_2_screens_read_as_before():
    idle = idle_compact.read_agy(AGY_162_IDLE)
    assert (idle.input_empty, idle.busy, idle.unclear, idle.tokens) == (True, None, None, 512_000)
    job = idle_compact.read_agy(AGY_162_JOB)
    assert job.busy == "a task, job or subagent shows under agy's input box"
    assert idle_compact.read_agy(AGY_162_DONE).compactions == 1


def test_agy_1_6_4_is_read_at_56_columns(setup, monkeypatch):
    """Recorded at 56x40: the footer has no room for the counts of what runs, the panel shows it."""
    hub, panes, compactor, agent, later, settle = setup
    monkeypatch.setattr(compactor, "width", lambda pane: 56)
    monkeypatch.setattr(compactor, "version", lambda pane: (1, 6, 4))
    rule, footer = "─" * 56, "? for shortcuts                     Gemini Neon · medium\nctx [███░░░░░░░] 34.0% (340k / 1.0M)\n"
    idle = f"  OK\n\n{rule}\n>\n{rule}\n{footer}"
    for item in ("  ● [10:01:33] sleep 400 running", "  ● Agent(self: Sleep Runner)  Waiting for 1 b... · 1m1s"):
        agent("gnu", screen=f"  OK\n\n{rule}\n>\n{rule}\n{item}\n{rule}\n{footer}")
        assert compactor.tick(later) is None and panes.typed == []
        assert "input box" in reason(compactor, "gnu")
    panes.screens["0:0.0"] = idle
    settle("gnu")
    # At 56x7 only the second line of the compaction is in sight.
    panes.after["0:0.0"] = lambda: panes.screens.update({"0:0.0": f"                  4 steps summarized\n\n{idle[6:]}"})
    assert compactor.tick(later) == "gnu"
    assert compactor.seen["gnu"]["state"] == "compacted"


@pytest.mark.parametrize("screen, why", [
    (AGY_162_IDLE.replace("? for shortcuts", "/ for commands"), "agy shows something unexpected under its input box"),
    (AGY_162_IDLE.replace("\n>\n", "\n❯\n"), "cannot find agy's input box"),
])
def test_a_new_agy_layout_is_not_read(screen, why):
    found = idle_compact.read_agy(screen)
    assert why in (found.unclear, found.busy)

















def test_an_agent_on_another_machine_is_skipped(setup, monkeypatch):
    hub, panes, compactor, agent, later, settle = setup
    agent("owl")
    monkeypatch.setattr(hub, "node_of", lambda r: object())
    assert compactor.tick(later) is None
    assert reason(compactor, "owl") == "on another machine: the hub cannot check its agy version"


# ---- The panel's routes ------------------------------------------------------------

def test_the_owner_sets_it_and_agents_may_not(setup, client):
    hub, panes, compactor, agent, later, settle = setup
    view = client.put("/idle-compact", json={"min_tokens": 250_000, "idle_minutes": 90}).json()
    assert view["settings"]["min_tokens"] == 250_000 and view["settings"]["idle_minutes"] == 90
    assert {h["flavor"]: h["mode"] for h in view["harnesses"]} == {
        "agy": "on", "claude": "native", "codex": "off", "pi": "off"}
    assert any("Jobs started outside agy are not visible to Buzz." in h["note"] for h in view["harnesses"])
    assert client.put("/idle-compact", json={"idle_minutes": 0}).status_code == 422
    assert client.put("/idle-compact", json={}).status_code == 422
    remote = client.__class__(client.app, client=("10.0.0.9", 5000))
    assert remote.put("/idle-compact", json={"enabled": False}).status_code in (401, 403)
    assert remote.get("/idle-compact").status_code in (401, 403)


# ---- The screen readers on their own ------------------------------------------------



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
    agy().replace("● Ran (./build.sh)", "Compacting conversation… (3s · esc to cancel)"),
    agy(prompt=">  first line of a draft\n   second line"),
])
def test_a_screen_that_changed_or_holds_a_draft_is_not_typed_into(setup, monkeypatch, second):
    hub, panes, compactor, agent, later, settle = setup
    agent("owl")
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






@pytest.mark.parametrize("screen, why", [
    (agy(footer=AGY_FOOTER + "\n                 · 1 task(s) · /tasks"), "a task, job or subagent shows under agy's input box"),
    (agy(prompt=">  first line\n   second"), "agy shows something unexpected under its input box"),
    (agy().replace("● Ran (./build.sh)", "Compacting conversation… (3s · esc to cancel)"), "agy is working"),
])
def test_agy_reads_every_footer_line_and_wants_one_empty_row(screen, why):
    found = idle_compact.read_agy(screen)
    assert found.busy == why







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
        assert idle_compact.harness_process("%1") == 20
    else:
        with pytest.raises(idle_compact.Unready, match=why):
            idle_compact.harness_process("%1")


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







# ---- Layouts nobody has seen: unknown means skip (serval on e8380c9) ------------------

def _job_162():
    """AGY_162_JOB at 512k with the panel bullet and the counter changed."""
    return (AGY_162_JOB.replace("(13k / 1.0M)", "(512k / 1.0M)").replace("  ● [09:37:50]", "  ▶ [09:37:50]")
            .replace("1 task(s)", "1 task"))


@pytest.mark.parametrize("screen", [
    # 1. The footer's count wraps onto its own line.
    AGY_162_IDLE.replace("Gemini Neon · medium\n", "Gemini Neon · medium · 1\n task(s) · /tasks\n"),
    # 2. Another panel bullet and "1 task".
    _job_162(),
    # 3. The job row below ctx, and the counter says "jobs".
    AGY_162_JOB.replace("(13k / 1.0M)", "(512k / 1.0M)").replace("  ● [09:37:50] ./job.sh running\n" + RULE + "\n", "")
    .replace("1 task(s) · /tasks", "2 jobs") + "  ● [09:37:50] ./job.sh running\n",
    # And plain text nobody expects, anywhere under the box.
    AGY_162_IDLE + "  something new\n",
    AGY_162_IDLE.replace("? for shortcuts", "  queued: fix the parser\n? for shortcuts"),
])
def test_an_unknown_layout_under_the_box_types_nothing(setup, screen):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu", screen=screen)
    assert compactor.tick(later) is None
    assert panes.typed == []
    assert reason(compactor, "gnu") in ("a task, job or subagent shows under agy's input box",
                                        "agy shows something unexpected under its input box")


@pytest.mark.parametrize("footer", [
    "? for shortcuts                                    Gemini Neon · medium",
    "                                                   Gemini Neon · medium",
    "                                                   Gemini 4 Hydrogen · high",
    "? for shortcuts                   Gemini Helium · medium",
])
def test_the_idle_footers_seen_on_live_agy_panes_are_read_as_idle(setup, footer):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu", screen=agy(footer=footer))
    panes.after["0:0.0"] = lambda: panes.screens.update({"0:0.0": agy(footer=footer, done=1)})
    assert compactor.tick(later) == "gnu"



@pytest.mark.parametrize("footer, why", [
    ("? for shortcuts                 Gemini Neon 1 task · medium", "a task, job or subagent shows under agy's input box"),
    ("                                Background task · running", "a task, job or subagent shows under agy's input box"),
    ("? for shortcuts                 Gemini Neon · working", "agy shows something unexpected under its input box"),
    ("                                Gemini Neon · fast", "agy shows something unexpected under its input box"),
])
def test_a_footer_with_a_count_or_an_unknown_effort_types_nothing(setup, footer, why):
    hub, panes, compactor, agent, later, settle = setup
    agent("gnu", screen=agy(footer=footer))
    assert compactor.tick(later) is None
    assert panes.typed == []
    assert reason(compactor, "gnu") == why


@pytest.mark.parametrize("effort", ["none", "low", "medium", "high", "xhigh", "max"])
def test_every_known_agy_effort_reads_as_idle(effort):
    screen = idle_compact.read_agy(agy(footer=f"? for shortcuts        Gemini Neon · {effort}"))
    assert (screen.busy, screen.input_empty, screen.tokens) == (None, True, 512_000)
