"""A switch into agy gives it the conversation as its first message (#1198)."""

import json
import re
import shlex
import threading
from types import SimpleNamespace

import pytest

from agent_swarm.agy_session import Open
from agent_swarm import db, first_delivery, first_message, handoff, input_guard, nodes, occupant, tmux
from tests.test_handoff import (  # noqa: F401 - fixture
    OK, fake_homes, message_session, recipient)
from tests.test_input_guard import RULE, view

SAID = [("user", "remember 4417"), ("assistant", "I will."), ("user", "and the blue door")]
STATUS = "? for shortcuts        Gemini 4 Neon · high"


def switched(homes, messages, session="first-src", **options):
    """Plan and apply a switch from claude into agy; the plan and its launch command."""
    message_session("claude", homes, session, messages)
    item = handoff.plan(recipient(agent_id=session), "agy", **{"give_message": True, "max_chars": 900_000, **options})
    assert item.skip is None
    calls = []
    assert handoff.apply(item, lambda cwd, command: calls.append(command) or OK)[0] == "ok"
    return item, calls[0]


def texts(turns):
    return [(turn.role, turn.text) for turn in turns]


def test_the_whole_conversation_is_in_the_message_and_not_in_the_command(fake_homes):  # noqa: F811
    item, command = switched(fake_homes, SAID)
    assert item.given == 3 and item.older_files == 0
    assert "the whole conversation as its first message" in item.describe()["given_note"]
    # The process list is readable: no text and no file is in the command.
    assert "-i" not in shlex.split(command) and "4417" not in command and "handoffs" not in command
    said = json.loads(handoff.first_message_path(item.session_id).read_text())
    assert all(text in said["message"] for _, text in SAID)
    assert said["message"].endswith(f"\n{first_message.end_line(item.marker)}")
    assert "4417" not in json.dumps(item.describe())
    assert handoff._seeded_turns(said["files"]) and len(said["files"]) < 2000


@pytest.mark.parametrize("log", ["whole", "compact", "no files"])
def test_the_next_switch_reads_the_history_back_in_full(fake_homes, log):  # noqa: F811
    item, _ = switched(fake_homes, SAID)
    message = item.message
    if log == "compact":  # agy's short log keeps only the start
        message = message[:1200] + "\n<truncated 900 bytes>"
    if log == "no files":
        handoff._turns_path(item.session_path).unlink()
    message_session("agy", fake_homes, "next", [("user", message), ("assistant", "On it.")])
    back = handoff.plan(recipient(flavor="agy", agent_id="next"), "pi")
    if log == "no files":  # at least its text
        assert "4417" in back.kept[0].text and texts(back.kept)[1:] == [("assistant", "On it.")]
    else:
        assert texts(back.kept) == [*SAID, ("assistant", "On it.")]


def test_a_history_that_quotes_agys_own_tag_comes_back(fake_homes):  # noqa: F811
    said = [("user", "why does </USER_REQUEST> end it?\n<USER_REQUEST>\nand this"), ("assistant", "It is a tag.")]
    item, _ = switched(fake_homes, said)
    message_session("agy", fake_homes, "next", [("user", item.message)])
    assert texts(handoff.plan(recipient(flavor="agy", agent_id="next"), "pi").kept) == said


def test_only_a_message_buzz_wrote_is_replaced(fake_homes):  # noqa: F811
    item, _ = switched(fake_homes, SAID)
    first, rest = item.message.split("\n", 1)
    assert texts(handoff._seeded_turns(item.message)) == SAID
    assert texts(handoff._seeded_turns(f"{item.message}\nalso this")) == [*SAID, ("user", "also this")]
    other = item.marker[:-1] + ("0" if item.marker[-1] != "0" else "1")
    for text in (f"{first} And more.\n{rest}", item.message.replace(item.marker, other), f"See: {item.message}"):
        assert handoff._seeded_turns(text) is None


def test_a_wait_is_kept(fake_homes, monkeypatch):  # noqa: F811
    monkeypatch.setattr(handoff, "_review", lambda *a: "1 image was left out")
    item, _ = switched(fake_homes, SAID)
    assert handoff.WAIT in item.message.split("\n", 1)[0]
    assert handoff._seeded_turns(item.message)[-1] == handoff._WAITING


@pytest.mark.parametrize("letter", ["x", "é", "漢", "🙂"])
@pytest.mark.parametrize("count, size", [(4, 49_000), (40, 3_700), (500, 700)])
def test_the_message_never_passes_the_limit(fake_homes, letter, count, size):  # noqa: F811
    """agy cuts the end of a longer one, and nothing on its screen says so."""
    width = len(letter.encode())
    said = [(("user", "assistant")[n % 2], f"turn {n} " + letter * (size // width)) for n in range(count)]
    item, _ = switched(fake_homes, said)
    total = len(item.message.encode())
    assert total <= first_message.LIMIT == 150_000
    older = count - item.given
    # As full as it can be, with the newest turns.
    assert older > 0 and total + size + 200 > first_message.LIMIT
    assert said[-1][1] in item.message and said[older][1] in item.message and said[older - 1][1] not in item.message
    # The older turns, and only those, are in the first files.
    bodies = [path.read_text() for path in item.parts]
    wrote = "".join(bodies[:item.older_files])
    assert f"turn {older - 1} " in wrote and f"turn {older} " not in wrote
    assert f"turn {older} " in bodies[item.older_files]
    first = item.message.split("\n", 1)[0]
    assert f"The {older} older turn" in first and str(handoff.index_path(item.session_path)) in first
    assert texts(handoff._seeded_turns(item.message)) == said


@pytest.mark.parametrize("why", ["old hub", "last turn too long", "macOS"])
def test_without_a_first_message_agy_reads_files_as_before(fake_homes, monkeypatch, why):  # noqa: F811
    said, options = SAID, {}
    if why == "old hub":
        options = {"give_message": False}
    elif why == "macOS":
        real = handoff.Path.exists
        monkeypatch.setattr(handoff.Path, "exists", lambda self: str(self) != "/proc/self" and real(self))
    else:
        said = [*SAID[:2], ("user", "z" * 150_000)]
    item, command = switched(fake_homes, said, **options)
    assert item.given == 0 and not handoff.first_message_path(item.session_id).exists()
    assert shlex.split(command)[-2] == "-i" and texts(handoff._seeded_turns(shlex.split(command)[-1])) == said
    note = item.describe()["given_note"]
    assert note is None if why == "old hub" else "reads its conversation from files" in note


def test_nothing_in_the_history_can_end_the_paste(fake_homes):  # noqa: F811
    item, _ = switched(fake_homes, [("user", "a\x1b[201~\x03rm\r\nb\x9b200~\tc"), ("assistant", "ok")])
    assert not re.search(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]", item.message)
    assert "a[201~rm\nb200~\tc" in item.message


# ---------- typing it, on the agent's machine ----------

@pytest.fixture
def pane(fake_homes, monkeypatch):  # noqa: F811
    item, _ = switched(fake_homes, SAID)
    here = SimpleNamespace(item=item, typed=[], rows=["● hello", RULE, ">", RULE, STATUS], cursor=(2, 2), launch=None)
    monkeypatch.setattr(occupant, "of_launch", lambda pane, flavor, token: (None, here.launch))
    monkeypatch.setattr(input_guard, "steady_look", lambda backend, pane: (view(here.rows, here.cursor, fg="agy"), None))
    monkeypatch.setattr(tmux, "deliver", lambda pane, text, **k: here.typed.append((text, k["purpose"])) or (True, None))
    here.give = lambda plan=item.session_id, which="message": first_delivery.give("%1", "token", plan, which)
    return here


def test_it_is_typed_into_the_empty_box_of_the_launched_agy(pane):
    assert pane.give() == (True, None) and pane.typed == [(pane.item.message, "message")]


@pytest.mark.parametrize("rows, cursor, why", [
    (["● hello", RULE, "> half a sent", RULE, STATUS], (13, 2), "already holds text"),
    ([" Do you trust the contents of this project?", "", " /home/user", "", " > Yes, I trust this folder", "   No, exit"],
     (1, 4), ""),
    ([" Welcome to Antigravity CLI", "", " Sign in with Google", " > Continue"], (1, 3), ""),
    ([" Help improve the product", " > [x] Share my data", "   Continue"], (1, 1), ""),
    ([""] * 5, (0, 0), "blank"),
])
def test_nothing_is_typed_into_any_other_screen(pane, rows, cursor, why):
    pane.rows, pane.cursor = rows, cursor
    ok, said = pane.give()
    assert not ok and why in said and pane.typed == []


def test_nothing_is_typed_into_another_process_or_for_another_plan(pane, tmp_path):
    pane.launch = "the agy in its pane is not the one that was launched"
    assert pane.give() == (False, pane.launch)
    pane.launch = None
    for plan in ("../../x", "", None, "00000000-0000-4000-8000-000000000000"):
        assert pane.give(plan)[0] is False
    assert pane.give(which="turns")[0] is False
    path = handoff.first_message_path(pane.item.session_id)
    path.write_text(json.dumps({"message": "x" * 150_001}))
    assert "150,001 bytes" in pane.give()[1]
    path.rename(tmp_path / "moved")
    path.symlink_to(tmp_path / "moved")
    assert pane.give()[0] is False and pane.typed == []


def test_agys_log_says_whether_it_arrived_whole(pane, fake_homes):  # noqa: F811
    def check(which="message"):
        return first_delivery.check("next", pane.item.session_id, which)

    message = pane.item.message
    assert check() == "missing"
    for logged, found in (("hello", "missing"), (message, "whole"), (message[:-3], "cut"),
                          (message[:-300] + "\n<truncated 220 bytes>\n" + message[-80:], "cut")):
        message_session("agy", fake_homes, "next", [("user", logged)])
        assert check() == found, logged[-40:]
    assert check("files") == "missing"
    message_session("agy", fake_homes, "next", [("user", message[:-3]), ("user", handoff._files_prompt(pane.item))])
    assert (check(), check("files")) == ("cut", "whole")


# ---------- the hub's side ----------

class Given:
    """An agent switched into agy, whose machine answers as told."""

    def __init__(self, client, monkeypatch, tmp_path, homes):
        from tests.test_switch_outcome import Switching
        message_session("claude", homes, "switch-src", SAID)
        self.agent = Switching(client, monkeypatch, tmp_path)
        self.hub, self.user, self.typed = self.agent.hub, self.agent.user, []
        self.gives, self.sees = nodes.Result("ok"), "whole"
        self.open, self.asked = None, []  # the conversation its agy has open
        monkeypatch.setattr(self.hub, "FIRST_LOG_WAIT", 0.0)
        monkeypatch.setattr("agent_swarm.routes.agents.RESTART_WAIT", 0.0)

        def give(node, op, pane, server, token, plan, which):
            assert token == self.agent.launch["token"]
            if self.gives.status != "failed":
                self.typed.append(which)
            return self.gives

        def check(node, pane, session, plan, which):
            if isinstance(self.sees, Exception):
                raise self.sees
            return self.sees

        def agy_session(node, pane, token, plan=None, which=None):
            assert token == self.agent.launch["token"]
            self.asked.append(which)
            if self.open is None:
                raise nodes.Unavailable("its agy shows no open conversation")
            return Open(self.open, "77:start", check(node, pane, self.open, plan, which) if plan else None)

        monkeypatch.setattr(nodes.LocalNode, "agy_session", agy_session)
        monkeypatch.setattr(nodes.LocalNode, "first_give", give)
        monkeypatch.setattr(nodes.LocalNode, "first_check", check)
        deliver = nodes.LocalNode.deliver
        monkeypatch.setattr(nodes.LocalNode, "deliver", lambda *a, **k: self.typed.append("held") or deliver(*a, **k))
        # Only the steps a test asks for.
        self.drain = self.hub.drain
        self.hub.drain_stop.set()

    def switch(self):
        r = self.agent.switch(to="agy", front="agy")
        assert r.status_code == 200, r.text
        return r.json()

    def registers(self):
        assert self.agent.register(flavor="agy", agent_id="agy-1").status_code == 200

    def step(self, times=1):
        for _ in range(times):
            self.drain(self.user)

    @property
    def page(self):
        return next(r for r in self.hub.recipients_with_activity() if r["user_id"] == self.user)["conversation_note"]


@pytest.fixture
def given(client, monkeypatch, tmp_path, fake_homes):  # noqa: F811
    monkeypatch.setenv("AGENT_SWARM_HANDOFF_DIR", str(tmp_path / "handoffs"))
    return Given(client, monkeypatch, tmp_path, fake_homes)


def test_the_conversation_goes_first_and_the_held_messages_after_it(given):
    given.gives = nodes.Result("failed", "waiting at a trust prompt")
    said = given.switch()
    assert said["status"] == "registering" and "not handed over yet" in said["warning"]
    assert given.agent.send()["status"] == "held"
    given.step(3)
    assert given.typed == [] and given.page == "the conversation is not handed over yet: waiting at a trust prompt"
    given.gives = nodes.Result("ok")
    given.step(3)
    assert given.typed == ["message"] and "looks for it" in given.page
    given.registers()
    given.step()
    assert given.typed == ["message", "held"] and given.page is None and given.agent.launch["first"] is None


def test_an_owner_who_types_first_still_gets_the_conversation_before_held_messages(given):
    given.gives = nodes.Result("failed", "its input box already holds text")
    given.switch()
    given.registers()
    assert given.agent.send()["status"] == "held"
    given.gives = nodes.Result("ok")
    given.step(2)
    assert given.typed == ["message", "held"]


@pytest.mark.parametrize("sees, sent, typed, note", [
    ("cut", "ok", ["message", "files", "held"], "agy cut the first message"),
    ("missing", "unknown", ["message", "files", "held"], "ask it"),
    (nodes.Unavailable("no log"), "unknown", ["message", "files", "held"], "ask it"),
    (nodes.Unavailable("no log"), "ok", ["message", "held"], "ask it"),
])
def test_a_message_that_did_not_arrive_whole_is_followed_by_the_files(given, sees, sent, typed, note):
    given.gives, given.sees = nodes.Result(sent), sees
    given.switch()
    given.step()
    given.registers()
    given.agent.send()
    given.step()
    if sees == "cut":
        given.sees = "whole"
    given.step(4)
    assert given.typed == typed and note in given.page
    assert given.agent.launch["first"]["state"] == "done"


def test_a_late_log_line_is_waited_for(given, monkeypatch):
    given.switch()
    given.step()
    given.registers()
    given.sees = "missing"
    monkeypatch.setattr(given.hub, "FIRST_LOG_WAIT", 60.0)
    given.step(3)
    assert given.typed == ["message"]
    given.sees = "whole"
    given.step()
    assert given.page is None


def test_a_hub_that_stopped_while_typing_does_not_type_it_again(given):
    given.switch()
    launch = given.agent.launch
    db.held.set_first(given.hub.conn, launch["token"], launch["first"], state="typing")
    given.step(3)
    assert given.typed == [] and "does not know" in given.page
    given.registers()
    given.step()
    assert given.typed == [] and given.page is None


def test_a_restart_of_the_same_agy_keeps_what_did_not_arrive_and_a_new_switch_does_not(given):
    given.gives = nodes.Result("failed", "busy")
    given.switch()
    given.registers()
    row = given.agent.row
    where = {"node": row["node"], "tmux_pane": row["tmux_pane"], "tmux_server": row["tmux_server"]}
    db.held.begin_launch(given.hub.conn, given.user, "restart", flavor="agy", **where)
    assert given.agent.launch["first"]["state"] == "waiting"
    db.held.begin_launch(given.hub.conn, given.user, "switch", flavor="agy", **where)
    assert given.agent.launch["first"] is None


@pytest.mark.parametrize("state", ["typed", "done"])
def test_after_a_restart_agy_still_gets_the_message_that_makes_it_register(given, monkeypatch, state):
    """agy registers at its first turn, so nothing may wait for that first."""
    given.switch()
    given.step()
    given.registers()
    launch, row = given.agent.launch, given.agent.row
    db.held.set_first(given.hub.conn, launch["token"], launch["first"], state=state)
    started = db.held.begin_launch(
        given.hub.conn, given.user, "restart", node=row["node"], tmux_pane=row["tmux_pane"], flavor="agy",
        tmux_server=row["tmux_server"], expected_session="agy-1", expected_argv=["--conversation", "agy-1"])
    db.held.mark_respawned(given.hub.conn, started.token)
    given.agent.send()
    given.step(2)
    assert given.typed == ["message", "held"] and given.agent.launch["state"] == "launching"


@pytest.mark.parametrize("first_text", ["cut", "whole"])
def test_a_history_given_twice_comes_back_once(fake_homes, first_text):  # noqa: F811
    """The message did not arrive, as far as Buzz could see, so agy also got the files prompt."""
    item, _ = switched(fake_homes, SAID)
    message = item.message if first_text == "whole" else item.message[:-9]
    message_session("agy", fake_homes, "next", [
        ("user", message), ("user", "wait"), ("user", handoff._files_prompt(item)), ("assistant", "On it.")])
    assert texts(handoff.plan(recipient(flavor="agy", agent_id="next"), "pi").kept) == [
        *SAID, ("user", "wait"), ("assistant", "On it.")]
    # Another handoff of the same words is another one.
    again, _ = switched(fake_homes, SAID, session="second-src")
    message_session("agy", fake_homes, "both", [("user", item.message), ("user", again.message)])
    assert texts(handoff.plan(recipient(flavor="agy", agent_id="both"), "pi").kept) == SAID * 2


def test_a_first_message_sent_again_with_another_end_comes_back_once_with_both_ends(fake_homes):  # noqa: F811
    """The owner can take it back into the input box, change its end and send it again."""
    item, _ = switched(fake_homes, SAID)
    message_session("agy", fake_homes, "next", [
        ("user", f"{item.message}\nfirst the door"), ("assistant", "On it."), ("user", f"{item.message}\nno, the window")])
    back = handoff.plan(recipient(flavor="agy", agent_id="next"), "pi")
    assert back.skip is None and texts(back.kept) == [
        *SAID, ("user", "first the door"), ("assistant", "On it."), ("user", "no, the window")]


def test_a_restart_that_does_not_start_keeps_the_conversation(given, monkeypatch):
    given.gives = nodes.Result("failed", "its input box already holds text")
    given.switch()
    given.registers()
    tried = []
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: tried.append(a) or (False, "no such pane"))
    r = given.agent.client.post(f"/agents/{given.user}/restart", json={"force": True, "dry_run": False})
    assert tried and r.json().get("status") != "restarted", r.text
    assert given.agent.launch["first"]["state"] == "waiting", r.text
    assert "not handed over yet" in given.page
    given.agent.send()
    given.gives = nodes.Result("ok")
    given.step(2)
    assert given.typed == ["message", "held"]


def test_a_file_without_its_end_marker_is_refused(pane):
    path = handoff.first_message_path(pane.item.session_id)
    path.write_text(json.dumps({"message": "hello", "files": "hello"}))
    assert pane.give()[0] is False and pane.typed == []
    with pytest.raises(handoff.Unreadable):
        first_delivery.check("next", pane.item.session_id, "message")


def test_an_error_while_it_is_given_does_not_reach_a_sender(given, monkeypatch, caplog):
    given.switch()
    monkeypatch.setattr(nodes.LocalNode, "first_give", lambda *a: 1 / 0)
    assert given.agent.send()["status"] == "held"
    given.step()
    assert "ZeroDivisionError" in caplog.text and given.typed == []


def test_an_error_for_one_agent_does_not_stop_the_round_for_the_others(client, monkeypatch, caplog):
    hub, seen = client.app.state.hub, []

    def drain(user_id, wait=None):
        seen.append(user_id)
        if user_id == "heron":
            raise RuntimeError("broken")
        if user_id == "wren":
            hub.drain_stop.set()

    monkeypatch.setattr(hub, "drain", drain)
    monkeypatch.setattr(hub, "drain_interval", 0.01)
    hub.drain_stop.clear()
    hub.drain_wanted = {"wren", "heron", "gannet"}
    # A round that ends at heron never sees wren: do not wait for it for ever.
    timer = threading.Timer(5, hub.drain_stop.set)
    timer.start()
    hub.drain_loop()
    timer.cancel()
    assert seen == ["gannet", "heron", "wren"] and "messages of heron failed" in caplog.text


@pytest.mark.parametrize("to", ["agy", "claude", "pi"])
def test_only_agy_is_told_how_to_answer_on_buzz(fake_homes, to):  # noqa: F811
    """The others hear it from their start hook; asked after a switch, agy knew its name but no command."""
    source = "claude" if to != "claude" else "pi"
    message_session(source, fake_homes, "src", SAID)
    item = handoff.plan(recipient(flavor=source, agent_id="src"), to, give_message=True)
    said = handoff.preamble(item).text
    assert item.skip is None and ("buzz send --to NAME" in said) is (to == "agy")
    if to == "agy":
        assert "buzz send --to NAME" in item.message and f"as the agent {item.handle}" in item.message
