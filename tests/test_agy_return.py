"""An agent that comes back to agy goes on in a copy that agy made of its conversation (agy_return)."""

import fcntl
import itertools
import json
import shlex

import pytest

from agent_swarm import agy_fork, agy_return, first_delivery, handoff, handoff_return, harnesses, nodes, occupant
from tests.test_handoff import CWD, fake_homes, recipient  # noqa: F401 - fixture
from tests.test_first_message import given  # noqa: F401 - fixture
from tests.test_handoff_return import OK, OUTPUT, origin, room, say, texts, whose  # noqa: F401 - fixture

IDS = [f"{n:08x}-2222-4333-8444-555555555555" for n in range(1, 40)]
FIRST = "aaaaaaaa-2222-4333-8444-555555555555"


@pytest.fixture
def agy(fake_homes, monkeypatch):  # noqa: F811
    return Agy(fake_homes, monkeypatch)


class Agy:
    """agy's folder, and a fork as agy makes it: a new database, and no log before the first turn."""

    def __init__(self, homes, monkeypatch):
        self.homes, self.forks, self.fails, self.ids = homes, [], None, iter(IDS)
        (homes["agy"] / "conversations").mkdir(parents=True, exist_ok=True)
        (homes["agy"] / "presence").mkdir(exist_ok=True)
        monkeypatch.setattr(agy_fork, "fork", self.fork)
        monkeypatch.setattr(harnesses, "agy_default_model", lambda: "gemini-4-neon-medium")

    def fork(self, conversation, cwd, command=None):
        self.command = command
        if self.fails:
            raise agy_fork.Failed(self.fails)
        new = next(self.ids)
        self.forks.append((conversation, new))
        agy_fork.database(new).write_bytes(agy_fork.database(conversation).read_bytes())
        return new

    def log(self, conversation):
        return self.homes["agy"] / "brain" / conversation / ".system_generated" / "logs" / "transcript_full.jsonl"

    def says(self, conversation, *messages):
        """Messages at the end of its log: (role, text), or a whole record."""
        log = self.log(conversation)
        log.parent.mkdir(parents=True, exist_ok=True)
        agy_fork.database(conversation).touch()
        with log.open("a") as file:
            for each in messages:
                if not isinstance(each, dict):
                    role, text = each
                    each = {"source": "USER_EXPLICIT", "type": "USER_INPUT", "content": f"<USER_REQUEST>\n{text}\n</USER_REQUEST>"} \
                        if role == "user" else {"source": "MODEL", "type": "PLANNER_RESPONSE", "content": text}
                file.write(json.dumps(each) + "\n")
        return conversation

    def start(self):
        return self.says(FIRST, ("user", "Count the crates."),
                         {"source": "MODEL", "type": "PLANNER_RESPONSE", "content": "",
                          "tool_calls": [{"name": "run_command", "args": {"CommandLine": "cat crates"}}]},
                         {"source": "MODEL", "type": "GENERIC", "status": "DONE", "content": OUTPUT},
                         ("assistant", "Counted."), ("user", "[tool result] is what I typed"))


BEGUN = [("owner", "Count the crates."), ("tool", '[called run_command {"CommandLine": "cat '[:40]),
         ("tool", ("[tool result] " + OUTPUT)[:40]), ("self", "Counted."), ("owner", "[tool result] is what I typed")]


def switch(flavor, session, to, respawn=OK, **options):
    item = handoff.plan(recipient(flavor=flavor, agent_id=session), to, **{"give_message": True, **options})
    assert item.skip is None, item.skip
    commands = []
    item.done = handoff.apply(item, lambda cwd, command: commands.append(command) or respawn)
    return item, commands[0]


class Agent:
    """One agent that moves between harnesses and says a few words in each."""

    def __init__(self, agy):
        self.agy, self.flavor, self.session, self.path, self.said, self.turn = agy, "agy", agy.start(), None, list(BEGUN), 0

    def move(self, to, **options):
        item, command = switch(self.flavor, self.session, to, **options)
        assert item.done == ("ok", None)
        self.flavor, self.session, self.path = to, item.copied or item.session_id, item.session_path
        if to == "agy":
            if not item.copied:
                self.session = next(self.agy.ids)
            self.agy.says(self.session, ("user", item.message or handoff._files_prompt(item)))
        else:
            say(to, self.path, self.session, ("user", shlex.split(command)[-1]))
        self.talk()
        return item, command

    def talk(self):
        self.turn += 1
        new = [("user", f"Load {self.turn}."), ("assistant", f"Loaded {self.turn}."),
               ("user", f"[agent-msg from otter] Ship {self.turn} came."), ("assistant", f"Good {self.turn}.")]
        if self.flavor == "agy":
            self.agy.says(self.session, *new)
        else:
            say(self.flavor, self.path, self.session, *new)
        self.said += zip(("owner", "self", "agent", "self"), (text for _, text in new))

    def heard(self):
        source = handoff.find_source(self.flavor, self.session)
        return whose(handoff.read_turns(self.flavor, source))


def test_it_opens_agys_copy_and_gives_it_only_what_is_new(agy):
    agent = Agent(agy)
    before = agy.log(FIRST).read_bytes()
    agent.move("claude")
    plan = handoff.plan(recipient(flavor="claude", agent_id=agent.session), "agy", give_message=True)
    assert agy.forks == [] and plan.describe()["returns"]  # a plan makes no copy
    assert plan.return_note == "it was on agy before and continues a copy of that session (0.1 MB), plus the 4 turns since then"
    item, command = agent.move("agy")
    assert agy.forks == [(FIRST, IDS[0])] and item.describe()["copied"] == IDS[0]
    # A copy falls back to another model when none is named.
    words = shlex.split(command)
    assert words[words.index("--conversation") + 1] == IDS[0] and words[words.index("--model") + 1] == "gemini-4-neon-medium"
    assert item.session_id not in command + item.shown and "-i" not in words and "Load 1" not in command
    assert "Load 1." in item.message and "Counted." not in item.message and "back on agy" in item.message
    assert item.given == 4 and item.given_note.startswith("agy gets what is new as its first message (")
    assert agy.log(FIRST).read_bytes() == before
    assert agent.heard() == agent.said


@pytest.mark.parametrize("order", itertools.permutations(("claude", "codex", "pi", "agy")))
def test_every_order_keeps_every_turn_once_with_its_voice(agy, order):
    agent = Agent(agy)
    for number, to in enumerate([*order, *order]):
        if to == agent.flavor:
            continue
        item, _ = agent.move(to)
        assert agent.heard() == agent.said, (number, to)
        assert (item.back is not None) == (number >= 4 or to == "agy"), item.return_note
    assert len(agy.forks) >= 1


def test_a_copy_of_a_copy_is_read_from_the_first_log_on(agy):
    agent = Agent(agy)
    for _ in range(3):
        agent.move("pi")
        agent.move("agy")
    assert [new for _, new in agy.forks] == IDS[:3] and agy.forks[2][0] == IDS[1]
    assert agent.heard() == agent.said
    # The one it was made from may go on; what came later there is not in the copy.
    agy.says(FIRST, ("user", "Only in the first."))
    assert agent.heard() == agent.said


@pytest.mark.parametrize("what", ["changed", "gone", "damaged note", "circle", "no note", "no handoffs", "no note, files"])
def test_a_copy_whose_older_log_is_not_there_says_so(agy, what):
    agent = Agent(agy)
    agent.move("claude")
    item, _ = agent.move("agy")
    note = handoff.handoff_dir() / "forks" / f"{IDS[0]}.json"
    if what == "changed":
        agy.log(FIRST).write_text(agy.log(FIRST).read_text().replace("Counted", "Guessed"))
    elif what == "gone":
        agy.log(FIRST).unlink()
    elif what == "damaged note":
        note.write_text("{}")
    elif what == "no note":
        note.unlink()
    elif what == "no handoffs":  # only the message itself says it
        handoff.handoff_dir().rename(handoff.handoff_dir().with_name("away"))
    elif what == "no note, files":  # agy was told to read files
        note.unlink()
        agy.log(IDS[0]).unlink()
        agy.says(IDS[0], ("user", handoff._files_prompt(item)), ("user", "Load 2."))
    else:
        log = agy.log(IDS[0])
        note.write_text(json.dumps({"before": [{"of": IDS[0], "log": log.name, "size": log.stat().st_size,
                                                "sha256": handoff._file_digest(log)}]}))
    plan = handoff.plan(recipient(flavor="agy", agent_id=agent.session), "claude")
    assert plan.back is None and plan.lost and plan.review_note and "Load 2." in texts(plan.kept)


def test_nothing_new_still_gives_agy_a_first_message(agy):
    there, prompt = switch("agy", agy.start(), "claude")
    say("claude", there.session_path, there.session_id, ("user", shlex.split(prompt)[-1]))
    item, _ = switch("claude", there.session_id, "agy")
    assert item.copied and item.given == 1 and "Nothing was said" in item.message
    assert item.return_note.endswith("with nothing new since then")
    agy.says(item.copied, ("user", item.message), ("assistant", "Here."))
    assert whose(handoff.read_turns("agy", agy.log(item.copied))) == [*BEGUN, ("self", "Here.")]
    back, _ = switch("agy", item.copied, "claude")
    assert whose(back.kept) == [("self", "Here.")]


def test_more_than_one_message_holds_leaves_the_older_new_turns_in_files(agy):
    agent = Agent(agy)
    agent.move("claude")
    long = [(("user", "assistant")[n % 2], f"long {n} " + "x" * 9_000) for n in range(30)]
    say("claude", agent.path, agent.session, *long)
    item, _ = switch("claude", agent.session, "agy", max_chars=900_000)
    assert item.copied and 0 < item.given < item.turns == 34 and item.older_files
    assert "of the 34 new turns" in item.given_note and "long 29 " in item.message and "long 0 " not in item.message
    assert "Counted." not in "".join(path.read_text() for path in item.parts)


@pytest.mark.parametrize("why", ["agy cannot", "open since the plan"])
def test_without_a_copy_the_same_switch_converts_and_says_why(agy, why, caplog):
    agent = Agent(agy)
    agent.move("claude")
    lock = (agy.homes["agy"] / "presence" / f"{FIRST}.lock").open("w")
    item = handoff.plan(recipient(flavor="claude", agent_id=agent.session), "agy", give_message=True)
    assert item.back
    if why == "agy cannot":
        agy.fails = why
    else:
        fcntl.flock(lock, fcntl.LOCK_EX)
        why = "is open in another agy"
    commands = []
    assert handoff.apply(item, lambda cwd, command: commands.append(command) or OK) == ("ok", None)
    said = item.describe()
    assert not said["returns"] and why in said["return_note"] and said["copied"] is None and not agy.forks
    assert "--conversation" not in commands[0] and why in caplog.text
    assert whose(handoff._seeded_turns(item.message)) == agent.said and "whole conversation" in item.given_note
    # Only the files of the way that was taken are left.
    assert len(list(handoff.handoff_dir().glob("*-index.md"))) == 1


@pytest.mark.parametrize("what, why", [
    ("open", "is open in another agy"), ("no list", "is open in another agy, or this machine cannot"),
    ("large", "over the"), ("gone", "conversation is gone"), ("changed", "has changed since")])
def test_a_conversation_in_doubt_is_not_copied(agy, what, why, monkeypatch):
    agent = Agent(agy)
    agent.move("claude")
    lock = (agy.homes["agy"] / "presence" / f"{FIRST}.lock").open("w")
    if what == "open":
        fcntl.flock(lock, fcntl.LOCK_EX)
    if what == "no list":
        monkeypatch.setattr(agy_return, "in_use", lambda conversation: None)
    if what == "large":
        monkeypatch.setattr(handoff_return, "MAX_BYTES", -1)
    if what == "gone":
        agy_fork.database(FIRST).unlink()
    if what == "changed":
        agy.says(FIRST, ("user", "The owner went on by hand."))
    item, _ = switch("claude", agent.session, "agy")
    assert item.back is None and why in item.return_note and not agy.forks
    assert whose(handoff._seeded_turns(item.message))[:5] == BEGUN


@pytest.mark.parametrize("call, told", [
    ({"name": "schedule", "args": {"CronExpression": "* * * * *"}}, True),
    ({"name": "run_command", "args": {"CommandLine": "x", "IsDaemon": True}}, True),
    ({"name": "run_command", "args": {"CommandLine": "x"}}, False)])
def test_the_agent_is_told_that_its_timers_are_gone(agy, call, told):
    agent = Agent(agy)
    agy.says(FIRST, {"source": "MODEL", "type": "PLANNER_RESPONSE", "content": "", "tool_calls": [call]})
    agent.move("claude")
    item, _ = switch("claude", agent.session, "agy")
    assert item.copied and ("scheduled jobs it had set up there do not start again" in item.return_note) == told
    assert ("You had scheduled jobs there" in item.message) == told


def test_the_copy_is_made_by_the_agy_that_is_started(agy, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_AGY_COMMAND", "/opt/x/agy --no-server")
    agent = Agent(agy)
    agent.move("claude")
    _, command = agent.move("agy")
    assert command.startswith("/opt/x/agy --no-server") and agy_fork.program(agy.command) == "/opt/x/agy"


def test_an_unused_copy_is_named(agy, caplog):
    agent = Agent(agy)
    agent.move("claude")
    item, _ = switch("claude", agent.session, "agy", respawn=nodes.Result("failed", "no such pane"))
    assert item.done[0] == "failed" and IDS[0] in caplog.text and agy_fork.database(IDS[0]).exists()
    assert not list((handoff.handoff_dir() / "forks").iterdir())
    done = nodes._with_unused_copy(item.done, item.describe())
    assert done[0] == "failed" and "no such pane" in done[1] and IDS[0] in done[1]
    assert nodes._with_unused_copy(("ok", None), item.describe()) == ("ok", None)


def test_notes_of_deleted_conversations_go(agy):
    agent = Agent(agy)
    agent.move("claude")
    agent.move("agy")
    note = handoff.handoff_dir() / "forks" / f"{IDS[0]}.json"
    agent.move("claude")
    agy_fork.database(IDS[0]).unlink()
    agy.says(FIRST)
    assert note.exists()
    agy_return.note_fork(IDS[5], agy.log(FIRST), [])
    assert not note.exists()


def test_a_copy_keeps_its_history_when_the_one_between_is_deleted(agy):
    """The owner cleans up agy's list; the log stays, and so does all that was said."""
    agent = Agent(agy)
    for _ in range(2):
        agent.move("claude")
        agent.move("agy")
    agy_fork.database(IDS[0]).unlink()
    agent.move("claude")
    agent.move("agy")  # this removes the note of the deleted one
    assert not (handoff.handoff_dir() / "forks" / f"{IDS[0]}.json").exists()
    assert agent.heard() == agent.said and agent.said[0] == ("owner", "Count the crates.")


def test_words_the_owner_added_to_the_first_message_are_new(agy):
    agent = Agent(agy)
    agent.move("claude")
    item, _ = switch("claude", agent.session, "agy")
    agy.says(item.copied, ("user", f"{item.message}\nand the blue door"), ("assistant", "Yes."), ("user", f"{item.message}\nno, red"))
    back, _ = switch("agy", item.copied, "claude")
    assert whose(back.kept) == [("owner", "and the blue door"), ("self", "Yes."), ("owner", "no, red")]


def test_a_copy_needs_a_first_message(agy):
    """agy does not register one, so without a message nothing would show that it runs."""
    agent = Agent(agy)
    agent.move("claude")
    item, command = switch("claude", agent.session, "agy", give_message=False)
    assert item.back is None and "cannot give agy a first message" in item.return_note and "-i" in shlex.split(command)
    say("claude", agent.path, agent.session, ("user", "z" * 150_000))
    item, _ = switch("claude", agent.session, "agy", max_chars=900_000)
    assert item.back is None and "its last turn alone is over" in item.return_note and not agy.forks


@pytest.fixture
def back(agy, given):  # noqa: F811
    """The agent of `given`, on a Claude session that came from agy."""
    agent = Agent(agy)
    agent.move("claude")
    conn = given.hub.conn
    conn.execute("UPDATE recipients SET agent_id=? WHERE user_id=?", (agent.session, given.user))
    conn.commit()
    return given


def test_the_message_in_the_copys_log_completes_the_switch(back):
    """agy's start hook runs only for a new conversation, so the copy never registers."""
    said = back.switch()
    assert said["plan"]["copied"] == IDS[0] and said["status"] == "registering"
    assert back.agent.row["agent_id"] == IDS[0] == back.agent.launch["expected_session"]
    assert back.agent.send()["status"] == "held"  # this is a step too
    assert back.typed == ["message"] and back.agent.launch["state"] == "launching"
    back.step()
    assert back.agent.launch["state"] == "registered" and back.agent.launch["first"] is None and back.page is None
    assert back.typed == ["message", "held"]
    assert back.agent.send()["status"] == "delivered"


@pytest.mark.parametrize("sees", ["missing", nodes.Unavailable("its log cannot be read")])
def test_without_proof_the_launch_stays_open_and_one_message_goes_with_the_check_of_a_restart(back, sees, monkeypatch):
    back.sees = sees
    back.switch()
    back.agent.send()
    asked = []
    deliver = nodes.LocalNode.deliver
    monkeypatch.setattr(nodes.LocalNode, "deliver", lambda *a, **k: asked.append(k["expect_argv"]) or deliver(*a, **k))
    back.step(6)
    assert back.agent.launch["state"] == "launching" and "Buzz cannot see" in back.page
    assert asked[0] == ["--conversation", IDS[0]] and back.typed[0] == "message" and back.typed[-1] == "held"


def test_a_switch_that_fell_back_waits_for_a_new_agy(back, agy):
    agy.fails = "agy cannot"
    said = back.switch()
    assert said["plan"]["copied"] is None and "agy cannot" in said["plan"]["return_note"]
    assert back.agent.row["agent_id"] is None and back.agent.launch["expected_session"] is None
    back.step(3)
    assert back.typed == ["message"] and back.agent.launch["state"] == "launching"
    back.registers()
    assert back.agent.launch["state"] == "registered"


def test_the_hubs_answer_names_an_unused_copy(back, monkeypatch):
    monkeypatch.setattr(nodes.LocalNode, "respawn", lambda *a, **k: nodes.Result("failed", "no such pane"))
    r = back.agent.switch(to="agy", front="agy")
    assert r.status_code == 502 and f"unused copy of its conversation, {IDS[0]}" in r.json()["detail"]["error"], r.text
    assert back.agent.row["flavor"] == "claude"


def test_what_the_first_conversation_did_after_the_copy_is_not_the_copys(agy):
    agent = Agent(agy)
    agent.move("claude")
    agent.move("agy")
    tokens, jobs = agy_return.survey(agy.log(IDS[0]))
    agy.says(FIRST, {"source": "MODEL", "type": "PLANNER_RESPONSE", "content": "",
                     "tool_calls": [{"name": "schedule", "args": {"CronExpression": "* * * * *"}}]})
    assert not jobs and agy_return.survey(agy.log(IDS[0])) == (tokens, False)
    assert agy_return.survey(agy.log(FIRST))[1] is True


def test_the_proof_asks_for_the_process_of_the_launch(back):
    back.sees = "missing"
    back.switch()
    token = back.agent.launch["token"]
    back.step(2)
    assert back.tokens and set(back.tokens) == {token}


NOT_IT = (None, "the agy in its pane is not the one that was launched")


@pytest.mark.parametrize("seen, why", [
    ([NOT_IT], "not the one"), ([("a", None), NOT_IT], "not the one"), ([("a", None), ("b", None)], "another agy"),
    ([("a", None), ("a", None)], None)])
def test_the_process_is_looked_at_before_and_after_the_log(monkeypatch, seen, why):
    looks = iter(seen)
    monkeypatch.setattr(occupant, "of_launch", lambda pane, flavor, token: next(looks))
    monkeypatch.setattr(first_delivery, "check", lambda *a: "whole")
    node = nodes.LocalNode("here")
    if why is None:
        assert node.first_check("%1", "s", "p", "message", "token") == "whole"
    else:
        with pytest.raises(nodes.Unavailable, match=why):
            node.first_check("%1", "s", "p", "message", "token")
    assert next(looks, "none left") == "none left"
