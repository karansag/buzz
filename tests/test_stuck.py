"""The owner and the queen hear, once, about an agent that cannot take messages."""

import re
import stat
import sys

import pytest

from agent_swarm import db, stuck, tmux
from test_lost_panes import Swarm

BOX = "no claude input box is under the cursor"
PROMPT = "waiting at a prompt (❯ 1. Yes, and SECRET words)"


class Crew(Swarm):
    """heron is the queen of otter and vole. blocked[pane]: why nothing can be typed there."""

    def __init__(self, client, monkeypatch, db_path):
        super().__init__(client, monkeypatch, db_path)
        self.blocked, self.screens = {}, {}
        typed = tmux.deliver
        monkeypatch.setattr(tmux, "deliver", lambda pane, *a, **kw: (
            (False, self.blocked[pane]) if pane in self.blocked else typed(pane, *a, **kw)))
        monkeypatch.setattr(tmux, "capture_pane", lambda pane, *a, **kw: (self.screens.get(pane, "a screen"), None))
        for pane, name in zip(("%1", "%2", "%3"), ("heron", "otter", "vole")):
            self.agent(pane, name)
        self.team("heron", "otter", "vole")
        self.tick()

    def tick(self, n=1, seconds=5):
        for _ in range(n):
            for user_id in db.held.held_recipients(self.hub.conn):
                self.hub.drain(user_id, wait=0.01)
            super().tick(1, seconds)

    def minutes(self, n):
        self.tick(int(n * 4), 15)

    def write(self, to, text="please look"):
        return self.client.post("/owner/send", json={"recipient": to, "content": text}).json()

    def told(self, recipient):
        messages = self.client.get("/messages", params={"user": recipient, "limit": 200}).json()["messages"]
        return [m for m in reversed(messages) if m["recipient"] == recipient and m["context"] == stuck.CONTEXT]

    def lines(self):
        return self.client.get("/api/state").json()["stuck"]


@pytest.fixture
def crew(client, monkeypatch, tmp_path):
    return Crew(client, monkeypatch, tmp_path / "db.sqlite")


def block(crew, pane="%2", to="otter", why=BOX):
    crew.blocked[pane] = why
    assert crew.write(to)["status"] == "held"


def test_after_ten_minutes_the_owner_and_the_queen_hear_it_once(crew):
    block(crew)
    crew.minutes(9)
    assert crew.told("owner") == [] and crew.lines() == []
    crew.write("otter", "and this")
    crew.minutes(2)
    [to_owner], [to_queen] = crew.told("owner"), crew.told("heron")
    assert to_owner["content"] == ("otter has not taken messages for 10 min: its screen shows something that Buzz "
                                   "does not know. 2 waiting.")
    assert (to_owner["sender"], to_owner["notify"], to_owner["status"]) == ("otter", stuck.FROM_HUB, "delivered")
    assert (to_queen["sender"], to_queen["content"], to_queen["status"]) == ("hub", to_owner["content"], "delivered")
    [line] = crew.lines()
    assert (line["user_id"], line["why"], line["waiting"]) == ("otter", stuck.UNKNOWN_SCREEN, 2)
    crew.write("otter", "a third")
    crew.minutes(20)
    assert len(crew.told("owner")) == len(crew.told("heron")) == 1


def test_it_ends_when_a_message_goes_in_and_a_new_one_is_told_again(crew):
    block(crew)
    crew.minutes(11)
    del crew.blocked["%2"]
    crew.tick()
    assert crew.lines() == [] and len(crew.told("owner")) == 1
    block(crew, why=PROMPT)
    crew.minutes(9)
    assert len(crew.told("owner")) == 1
    crew.minutes(2)
    assert len(crew.told("owner")) == 2


def test_a_message_went_in_between_two_looks_starts_the_time_again(crew):
    block(crew)
    crew.minutes(8)
    del crew.blocked["%2"]
    crew.hub.drain("otter")
    block(crew)
    crew.minutes(8)
    assert crew.told("owner") == []


def test_a_hub_restart_neither_forgets_nor_repeats(crew):
    block(crew)
    crew.minutes(6)
    crew.restart_hub()
    crew.minutes(5)
    assert len(crew.told("owner")) == 1
    crew.restart_hub()
    crew.minutes(15)
    assert len(crew.told("owner")) == 1 and len(crew.lines()) == 1


def test_a_withdrawn_message_does_not_start_it_again(crew):
    block(crew)
    first = crew.told("owner"), db.held_heads(crew.hub.conn)["otter"]["head"]
    crew.write("otter", "and this")
    crew.minutes(11)
    db.held.cancel(crew.hub.conn, first[1])
    crew.minutes(20)
    assert len(crew.told("owner")) == 1 and crew.lines()[0]["waiting"] == 1


def test_time_away_does_not_count_and_does_not_reset(crew):
    block(crew)
    crew.minutes(8)
    crew.panes["%2"] = "bash"
    crew.minutes(20)
    assert crew.told("owner") == [] and [line["running"] for line in crew.lines()] == [False]
    crew.panes["%2"] = "claude"
    crew.minutes(1)
    assert crew.told("owner") == []
    crew.minutes(2)
    assert "for 10 min" in crew.told("owner")[0]["content"]
    crew.panes["%2"] = "bash"
    crew.tick(2)
    assert crew.lines() == []
    crew.panes["%2"] = "claude"
    crew.minutes(20)
    assert len(crew.lines()) == 1 and len(crew.told("owner")) == 1  # the same blockage


def test_the_line_can_come_before_the_push(crew, monkeypatch):
    monkeypatch.setattr(stuck, "PUSH_AFTER", 1200.0)
    block(crew)
    crew.minutes(11)
    assert len(crew.lines()) == 1 and crew.told("owner") == crew.told("heron") == []
    crew.minutes(10)
    assert len(crew.lines()) == len(crew.told("owner")) == len(crew.told("heron")) == 1


@pytest.mark.parametrize("pane_stays", [True, False])
def test_an_agent_that_ended_alone_gets_a_line_and_no_message(crew, pane_stays):
    if pane_stays:
        crew.panes["%2"] = "bash"
    else:
        del crew.panes["%2"]
    crew.tick(3)
    assert crew.write("otter")["status"] == "held"
    crew.minutes(9)
    assert crew.lines() == []
    crew.restart_hub()
    crew.minutes(2)
    [line] = crew.lines()
    assert (line["why"], line["running"], line["waiting"]) == (stuck.NOT_RUNNING, False, 1)
    crew.minutes(20)
    assert crew.told("owner") == crew.told("heron") == []
    crew.panes["%2"] = "claude"
    crew.tick(2)
    assert crew.lines() == []


def test_an_agent_that_buzz_stopped_gets_no_line(crew):
    crew.hub.expect_end("otter")
    crew.panes["%2"] = "bash"
    crew.hub.end_settled("otter")
    crew.tick(2)
    crew.write("otter")
    crew.minutes(20)
    assert crew.lines() == []


def test_another_input_counts_only_when_it_does_not_end(crew):
    lock = crew.hub.pane_lock("otter")
    block(crew)
    with lock:
        crew.minutes(25)
    crew.tick()
    with lock:
        crew.minutes(25)
        assert crew.told("owner") == []
        crew.minutes(6)
    [report] = crew.told("owner")
    assert report["content"] == "otter has not taken messages for 30 min: another input to its terminal does not end. 1 waiting."


def test_a_stop_takes_the_line_away(crew):
    crew.panes["%2"] = "bash"
    crew.write("otter")
    crew.minutes(11)
    assert len(crew.lines()) == 1
    with crew.hub.ending("otter"):
        pass
    crew.minutes(1)
    assert crew.lines() == []


def test_reasons_that_alternate_are_one_blockage(crew):
    block(crew)
    for i in range(130):
        crew.blocked["%2"] = (BOX, "the screen kept changing while it was read", "pane too small to see the input box")[i % 3]
        crew.tick()
    [report] = crew.told("owner")
    assert "for 10 min" in report["content"]


def test_a_blockage_keeps_its_id_and_a_new_one_gets_another(crew):
    def now():
        return db.blockages(crew.hub.conn)
    block(crew)
    crew.tick()
    first = now()["otter"]["id"]
    crew.blocked["%2"] = PROMPT
    crew.tick()
    crew.panes["%2"] = "bash"
    crew.restart_hub()
    crew.tick(2)
    crew.panes["%2"] = "claude"
    db.rename_recipient(crew.hub.conn, "otter", "marten")
    crew.tick()
    assert now()["marten"]["id"] == first
    del crew.blocked["%2"]
    crew.tick()
    assert now() == {}
    block(crew, to="marten")
    crew.tick()
    assert now()["marten"]["id"] > first


@pytest.mark.parametrize("asleep", [True, False])
def test_hours_without_a_look_do_not_count(crew, asleep):
    """The hub's machine slept, or only its clock was set."""
    block(crew)
    crew.minutes(2)
    crew.now += 8 * 3600
    crew.mono += 8 * 3600 if asleep else 0
    crew.minutes(7)
    assert crew.told("owner") == []
    crew.minutes(2)
    assert len(crew.told("owner")) == 1


def test_a_hub_that_stops_as_it_reports_tells_the_owner_once(crew, monkeypatch):
    block(crew)
    crew.minutes(9)
    module = sys.modules["agent_swarm.db.blockages"]
    real, deaths = module.record_message, []

    def stops(*a, **kw):
        deaths.append(1)
        raise RuntimeError("the hub stops here")

    monkeypatch.setattr(module, "record_message", stops)
    with pytest.raises(RuntimeError):
        crew.minutes(2)
    assert deaths and crew.told("owner") == [] and len(crew.lines()) == 1
    monkeypatch.setattr(module, "record_message", real)
    crew.restart_hub()
    crew.minutes(5)
    assert len(crew.told("owner")) == 1 and len(crew.lines()) == 1


def test_a_removed_agent_takes_its_line_along(crew):
    block(crew)
    crew.minutes(11)
    assert len(crew.lines()) == 1
    assert crew.client.delete("/recipients/otter").status_code == 200
    assert crew.lines() == []
    crew.tick()
    assert db.blockages(crew.hub.conn) == {}


def test_old_blockages_on_the_first_day_are_one_notification(crew):
    for pane, name in (("%1", "heron"), ("%2", "otter"), ("%3", "vole")):
        block(crew, pane, name)
    crew.hub.conn.execute("UPDATE messages SET ts=ts-40000, held_since=held_since-40000 WHERE status='held'")
    crew.hub.conn.commit()
    crew.restart_hub()
    crew.minutes(15)
    [report] = crew.told("owner")
    assert report["content"].startswith("3 agents cannot take messages.") and len(crew.lines()) == 3


def test_several_agents_make_one_notification(crew):
    block(crew)
    crew.minutes(1)
    block(crew, "%3", "vole", PROMPT)
    crew.minutes(20)
    [to_owner], [to_queen] = crew.told("owner"), crew.told("heron")
    assert to_owner["content"].splitlines()[0] == "2 agents cannot take messages."
    assert "- otter has not taken messages for 10 min" in to_owner["content"]
    assert "- vole has not taken messages for 9 min: a question on its screen waits for an answer. 1 waiting." in to_owner["content"]
    assert to_queen["content"] == to_owner["content"] and "SECRET" not in to_owner["content"]
    assert [line["user_id"] for line in crew.lines()] == ["otter", "vole"]


def test_a_stuck_queen_goes_to_the_supervisor_and_hears_nothing_herself(crew):
    crew.agent("%4", "raven")
    assert crew.client.put("/supervisor", json={"user_id": "raven"}).status_code == 200
    block(crew, "%1", "heron")
    block(crew)
    crew.minutes(11)
    [to_supervisor] = crew.told("raven")
    assert "heron" in to_supervisor["content"] and "otter" not in to_supervisor["content"]
    assert crew.told("heron") == [] and len(crew.told("owner")) == 1


def test_the_report_does_not_use_up_the_agents_own_notification(crew):
    block(crew)
    crew.minutes(11)
    assert db.record_notification(crew.hub.conn, "otter", "done")  # the first one may come at once


def test_a_rename_keeps_what_was_told(crew):
    block(crew)
    crew.minutes(11)
    db.rename_recipient(crew.hub.conn, "otter", "marten")
    crew.minutes(20)
    assert [line["user_id"] for line in crew.lines()] == ["marten"]
    assert len(crew.told("owner")) == 1


def test_an_unknown_screen_is_saved_once_and_only_for_this_user(crew):
    folder = crew.hub.screens_root
    crew.screens["%2"] = "\n".join(f"\x1b[31mrow {i}\x1b[0m" for i in range(100)) + "\n\n"
    block(crew)
    crew.tick(4)
    assert not folder.exists()
    crew.minutes(20)
    [saved] = folder.iterdir()
    rows = saved.read_text().split("\n")
    assert len(rows) == stuck.SCREEN_ROWS and rows[-1] == "\x1b[31mrow 99\x1b[0m"
    assert re.fullmatch(r"\d{8}-\d{6}-claude-otter\.ansi", saved.name)
    assert stat.S_IMODE(saved.stat().st_mode) == 0o600 and stat.S_IMODE(folder.stat().st_mode) == 0o700


def test_a_known_prompt_is_not_saved(crew):
    block(crew, why=PROMPT)
    crew.minutes(20)
    assert not crew.hub.screens_root.exists()


@pytest.mark.parametrize("text", ["Open https://example.com/device to go on", "Enter the \x1b[1mverification\x1b[0m code",
                                  "Sign\x1b[2m in\x1b[0m again", "Your code: AB-12", "Paste your API key"])
def test_a_login_screen_is_never_saved(tmp_path, text):
    assert stuck.save_screen(tmp_path / "screens", "otter", "agy", f"above\n{text}\nbelow", 1_000_000) is None
    assert not (tmp_path / "screens").exists()


KEY = "sk-ant-" + "a1B2c3" * 8
SURVEY = ("\x1b[2m" + "─" * 60 + "\x1b[0m\n How's the CLI experience so far? Help us improve:\n"
          " \x1b[36m[1]\x1b[0m Good  [2] Fine  [3] Bad  [0] Skip\n" + "─" * 60 + "\n? for shortcuts        Gemini 3.8 Pro")


def saved(tmp_path, screen):
    path = stuck.save_screen(tmp_path / "screens", "otter", "agy", screen, 1_000_000)
    return path and path.read_text()


@pytest.mark.parametrize("link", [
    "https://example.com/notes/7", "ssh://git@github.com/bee/hive", "http://localhost:8765", "http://localhost:8765/@bee/hive"])
def test_a_screen_with_a_plain_link_is_kept_whole(tmp_path, link):
    screen = f"● The notes are at {link} now.\n  max tokens: 4096\n\n{SURVEY}"
    assert saved(tmp_path, screen) == screen


@pytest.mark.parametrize("above", [
    f"● The key is {KEY}", f"● The key is {KEY[:30]}\n{KEY[30:]}\n  and it works", f"{KEY}\n\nmore talk\n\npassword:\n  hunter22",
    f"\x1b[31msk-\x1b[0m{KEY[3:]}", "postgres://bee:honey@db.example.com/hive", "redis://:honey@db.example.com"])
def test_of_a_screen_with_a_secret_only_the_question_is_kept(tmp_path, above):
    assert saved(tmp_path, f"first\n{above}\n{SURVEY}\n\n") == SURVEY


@pytest.mark.parametrize("question", [f"Use this key? {KEY}\n1. Yes  2. No", f"Use this key?\n1. Yes  2. No\n{KEY}"])
def test_a_secret_in_the_question_keeps_nothing(tmp_path, question):
    assert saved(tmp_path, f"talk\n\n{question}\n\n") is None
    assert not (tmp_path / "screens").exists()


def test_what_the_screen_does_not_show_is_not_kept(tmp_path):
    link = f"\x1b]8;;https://example.com/x?key={KEY}\x1b\\notes\x1b]8;;\x1b\\"
    assert saved(tmp_path, f"\x1b[1mSee\x1b[0m {link}\n\n{SURVEY}") == f"\x1b[1mSee\x1b[0m notes\n\n{SURVEY}"


def test_old_screens_go(tmp_path):
    first, day = stuck.save_screen(tmp_path, "otter", "agy", "a", 1_000_000), 86400
    stuck.drop_old_screens(tmp_path, 1_000_000 + 13 * day)
    assert first.exists()
    stuck.drop_old_screens(tmp_path, 1_000_000 + 15 * day)
    assert not first.exists()
    stuck.drop_old_screens(tmp_path / "missing", 0)


@pytest.mark.parametrize("key", ["0", "9", "y", "n"])
def test_the_owner_answers_with_one_key(crew, monkeypatch, key):
    pressed = []
    monkeypatch.setattr(tmux, "send_key", lambda pane, k, **kw: (pressed.append((pane, k)), (True, None))[1])
    assert crew.client.post("/agents/otter/terminal", json={"key": key}).status_code == 200
    assert pressed == [("%2", key)]


def test_saved_screens_are_small_and_few(tmp_path):
    folder = tmp_path / "screens"
    for i in range(stuck.SCREENS_KEPT + 5):
        path = stuck.save_screen(folder, "../otter", "agy", "ü" * 50_000, 1_000_000 + i)
        assert path.parent == folder and path.stat().st_size <= stuck.SCREEN_BYTES
    kept = sorted(folder.iterdir())
    assert len(kept) == stuck.SCREENS_KEPT and kept[-1] == path


@pytest.mark.parametrize("reason, said", [
    ("held: no agy input box is under the cursor", stuck.UNKNOWN_SCREEN),
    ("held: otter is waiting at Claude's trust prompt. Answer it in its pane first", "a question on its screen waits for an answer"),
    ("held: a menu is open (❯ 1. Yes)", "a menu is open in its terminal"),
    ("held: the pane is in copy mode", "its terminal is scrolled back (copy mode)"),
    ("held: pane too small to see the input box (5 rows); enlarge it", "its pane is too small"),
    ("held: waiting for civet to register after its switch; if it runs in pane %51, type any prompt there, or run "
     "`buzz register` from inside it.", "it did not register after its switch"),
    ("held: vim is in front, not the agent's claude", "another program is in front in its terminal"),
    ("held: node pi runs an older Buzz that types without checking the screen first; update Buzz", "its machine runs an older Buzz"),
    ("held: agy asks for feedback; press 0 in its pane", "a question on its screen waits for an answer"),
    ("held: something nobody has seen before", "Buzz cannot type into its terminal"),
])
def test_each_reason_in_plain_words(reason, said):
    assert not stuck.away(reason) and not stuck.says_nothing(reason)
    assert stuck.why(reason) == said


@pytest.mark.parametrize("reason", [
    "held: recipient offline: node karans-mbp is not connected", "held: recipient offline: pane %5 is a bare shell (agent not running)",
    "held: otter is being started, replaced or stopped"])
def test_away(reason):
    assert stuck.away(reason)


@pytest.mark.parametrize("reason", [None, "held: not typed yet", "held: another input to its pane is still going on"])
def test_says_nothing(reason):
    assert stuck.says_nothing(reason)
