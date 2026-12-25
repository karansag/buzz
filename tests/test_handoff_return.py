"""An agent that comes back to a harness continues a copy of its old session there (handoff_return)."""

import hashlib
import itertools
import json
import re
import shlex

import pytest

from agent_swarm import handoff, handoff_return, nodes
from tests.test_handoff import (  # noqa: F401 - fake_homes is a fixture
    CWD, agy_session, claude_session, codex_fork, codex_message, codex_session, fake_homes, pi_session, recipient)

OK = nodes.Result("ok")
TARGETS = ("claude", "codex", "pi")
# Longer than a tool note may be, so a conversion shortens it.
OUTPUT = "crate 16: 6054 " + "y" * 5_000 + " THE END"


@pytest.fixture(autouse=True)
def room(monkeypatch):
    monkeypatch.setattr(handoff_return.shutil, "disk_usage", lambda path: type("Disk", (), {"free": 10**12}))


def rows(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


def write_rows(path, records):
    path.write_text("".join(json.dumps(each) + "\n" for each in records))


def claude_file(home, session, records):
    """As Claude writes it: only the records of the conversation have an id, and follow each other."""
    path = claude_session(home, session, CWD, [])
    parent = None
    for number, record in enumerate(records):
        if record["type"] in ("user", "assistant"):
            record |= {"uuid": f"u{number}", "parentUuid": parent}
            parent = record["uuid"]
    write_rows(path, records)
    return path


def origin(flavor, homes, session="origin", *, answered=True):
    """A session of `flavor` with a tool call, its whole output and hidden thinking."""
    if flavor == "claude":
        return claude_file(homes["home"], session, [
            {"type": "mode", "mode": "normal", "sessionId": session},
            {"type": "queue-operation", "operation": "enqueue", "content": "UNREAD", "sessionId": session},
            {"type": "user", "sessionId": session, "message": {"role": "user", "content": "Count the crates."}},
            {"type": "assistant", "sessionId": session, "message": {"id": "m1", "role": "assistant", "content": [
                {"type": "thinking", "thinking": "", "signature": "SIGNED"},
                {"type": "tool_use", "id": "call1", "name": "Bash", "input": {"command": "cat crates"}}]}},
            *([{"type": "user", "sessionId": session, "message": {"role": "user", "content": [
                {"type": "tool_result", "tool_use_id": "call1", "content": OUTPUT}]}},
               {"type": "assistant", "sessionId": session, "message": {"id": "m2", "role": "assistant", "content": [
                   {"type": "text", "text": "Counted."}]}}] if answered else []),
            {"type": "cost-state", "sessionId": session}])
    if flavor == "codex":
        path = codex_session(homes["codex"], session, CWD, [
            codex_message("Count the crates."),
            {"type": "reasoning", "summary": [], "encrypted_content": "SIGNED"},
            {"type": "custom_tool_call", "call_id": "call1", "name": "exec", "input": "cat crates"},
            *([{"type": "custom_tool_call_output", "call_id": "call1", "output": OUTPUT},
               codex_message("Counted.", "assistant")] if answered else [])])
        records = rows(path)
        records[0]["payload"]["model_provider"] = "openai"
        write_rows(path, records)
        return path
    return pi_session(homes["pi"], session, CWD, [
        {"role": "user", "content": [{"type": "text", "text": "Count the crates."}]},
        {"role": "assistant", "content": [
            {"type": "thinking", "thinking": "", "thinkingSignature": "SIGNED"},
            {"type": "toolCall", "id": "call1", "name": "bash", "arguments": {"command": "cat crates"}}]},
        *([{"role": "toolResult", "toolCallId": "call1", "toolName": "bash", "content": [{"type": "text", "text": OUTPUT}]},
           {"role": "assistant", "content": [{"type": "text", "text": "Counted."}]}] if answered else [])])


def say(flavor, path, session, *messages):
    """The harness goes on in its session: (role, text) messages at its end."""
    records = rows(path)
    for role, text in messages:
        if flavor == "claude":
            parent = next((r["uuid"] for r in reversed(records) if r.get("uuid")), None)
            records.append({"type": role, "uuid": f"n{len(records)}", "parentUuid": parent, "sessionId": session,
                            "message": {"role": role, "content": text}})
        elif flavor == "codex":
            number = {"ordinal": len(records)} if "ordinal" in records[-1] else {}
            records.append({"type": "response_item", **number, "payload": codex_message(text, role)})
        else:
            records.append({"type": "message", "id": f"n{len(records)}", "parentId": records[-1]["id"],
                            "message": {"role": role, "content": [{"type": "text", "text": text}]}})
    write_rows(path, records)


def switch(flavor, session, to, **options):
    item = handoff.plan(recipient(flavor=flavor, agent_id=session), to, **options)
    assert item.skip is None, item.skip
    calls = []
    assert handoff.apply(item, lambda cwd, command: calls.append(command) or OK) == ("ok", None)
    return item, shlex.split(calls[0])[-1]


def away(flavor, to, homes, *messages, **options):
    """Leave an origin session for `to`, where these messages follow; returns (its file, the switch)."""
    path = origin(flavor, homes, **options)
    item, prompt = switch(flavor, "origin", to)
    say(to, item.session_path, item.session_id, ("user", prompt), *messages)
    return path, item


def texts(turns):
    return [turn.text for turn in turns]


@pytest.mark.parametrize("home, middle", itertools.permutations(TARGETS, 2))
def test_an_agent_that_comes_back_continues_a_copy_of_its_session(home, middle, fake_homes):
    old, there = away(home, middle, fake_homes, ("user", "[agent-msg from owner] They go to Tellin Bay."),
                      ("assistant", "Noted: Tellin Bay."))
    before, left = old.read_bytes(), there.session_path.read_bytes()
    back, prompt = switch(middle, there.session_id, home)
    assert back.describe()["returns"] and back.review_note is None and back.dropped == 0
    assert back.return_note == (f"it was on {home} before and continues a copy of that session (0.1 MB), plus the 2 turns since then")
    # The old files are as they were; the copy has its own id and holds everything of the harness's own.
    assert old.read_bytes() == before and there.session_path.read_bytes() == left
    assert back.session_id != "origin" and back.session_path != old
    copy = back.session_path.read_text()
    assert OUTPUT in copy and "SIGNED" in copy and '"origin"' not in copy.replace('"id": "origin", "via"', "")
    # Only what came since is added, once, without the prompt that started the other harness.
    assert texts(back.kept) == ["[agent-msg from owner] They go to Tellin Bay.", "Noted: Tellin Bay."]
    assert copy.count("They go to Tellin Bay.") == (2 if home == "codex" else 1)  # Codex: also as an event for the screen
    assert copy.count("Count the crates.") == 1
    note = handoff.preamble(back).text
    assert f"your own earlier {home} session" in note and f"worked on {middle}." in note and "may have changed" in note
    assert note in texts(handoff.read_turns(home, back.session_path)) and prompt == handoff.continue_prompt(home)
    assert handoff.find_source(home, back.session_id) == back.session_path


@pytest.mark.parametrize("order", itertools.permutations(TARGETS))
def test_a_return_over_several_switches_adds_every_later_turn_once_and_in_order(order, fake_homes):
    first, second, third = order
    origin(first, fake_homes)
    at, session, said = first, "origin", []
    # first, second, third, first, second, third, first: each return starts from the newest copy.
    for number, to in enumerate((second, third, first, second, third, first)):
        item, prompt = switch(at, session, to)
        assert (item.back is not None) == (number >= 2), item.return_note
        if item.back:
            assert texts(item.kept) == said[-2:] and item.back.through == [each for each in (to, at) if each != to] \
                or item.back.through == [order[(order.index(to) + 1) % 3], at]
        say(to, item.session_path, item.session_id, ("user", prompt), ("user", f"order {number}"))
        said.append(f"order {number}")
        at, session = to, item.session_id
    final = [text for text in texts(handoff.read_turns(at, item.session_path)) if text.startswith("order ")]
    assert final == said


@pytest.mark.parametrize("home", TARGETS)
def test_a_call_the_switch_cut_off_is_closed(home, fake_homes):
    middle = "pi" if home != "pi" else "claude"
    _, there = away(home, middle, fake_homes, ("user", "go on"), answered=False)
    back, _ = switch(middle, there.session_id, home)
    turns = handoff.read_turns(home, back.session_path)
    closed = next(index for index, turn in enumerate(turns) if handoff_return.STOPPED in turn.text)
    assert turns[closed].result_ids == turns[closed - 1].call_ids == ("call1",)
    assert handoff._voice(turns[closed + 1]) == "notice" and turns[-1].text == "go on"


def test_claudes_records_of_one_process_stay_behind(fake_homes):
    old, there = away("claude", "pi", fake_homes, ("user", "go on"))
    # Claude writes lines without a turn after it was stopped: that is no change.
    with old.open("a") as f:
        for each in ({"type": "last-prompt", "lastPrompt": "x"}, {"type": "mode", "mode": "normal"},
                     {"type": "permission-mode", "permissionMode": "acceptEdits"}, {"type": "worktree-state"},
                     {"type": "derived-from", "v": 1, "sessions": []}, {"type": "api-request-blob", "hash": "h"}):
            f.write(json.dumps({**each, "sessionId": "origin"}) + "\n")
    back, _ = switch("pi", there.session_id, "claude")
    copy = rows(back.session_path)
    assert [r["type"] for r in copy] == [
        "user", "assistant", "user", "assistant", "derived-from", "user", "user"]
    assert {r["sessionId"] for r in copy} == {back.session_id} and "UNREAD" not in back.session_path.read_text()
    assert copy[4]["sessions"] == [{"type": "claude_code_session", "id": "origin", "via": "fork"}]
    # The new turns follow the last record of the conversation, not the last line.
    assert copy[5]["parentUuid"] == copy[3]["uuid"] and copy[6]["parentUuid"] == copy[5]["uuid"]


def test_a_numbered_codex_file_is_numbered_on(fake_homes):
    old, there = away("codex", "pi", fake_homes, ("user", "go on"))
    back, _ = switch("pi", there.session_id, "codex")
    copy = rows(back.session_path)
    assert [r["ordinal"] for r in copy] == list(range(len(copy))) and len(copy) > len(rows(old))
    assert copy[0]["payload"]["id"] == copy[0]["payload"]["session_id"] == back.session_id


def test_a_pi_copy_names_the_session_it_came_from(fake_homes):
    old, there = away("pi", "codex", fake_homes, ("user", "go on"))
    back, _ = switch("codex", there.session_id, "pi")
    copy = rows(back.session_path)
    assert (copy[0]["id"], copy[0]["parentSession"]) == (back.session_id, str(old))
    assert all(later["parentId"] == earlier["id"] for earlier, later in zip(copy[1:], copy[2:]))


def compact(flavor, path, session):
    records = rows(path)
    last = records[-1]
    records += {
        "claude": [{"type": "system", "subtype": "compact_boundary", "uuid": "b", "parentUuid": None, "sessionId": session},
                   {"type": "user", "uuid": "s", "parentUuid": "b", "sessionId": session, "isCompactSummary": True,
                    "message": {"role": "user", "content": "we counted"}}],
        "pi": [{"type": "compaction", "id": "c", "parentId": last.get("id"), "summary": "we counted",
                "firstKeptEntryId": last.get("id")}],
        "codex": [{"type": "compacted", "payload": {"message": "", "replacement_history": [
            {"type": "compaction", "encrypted_content": "opaque"}]}, "ordinal": len(records)}]}[flavor]
    write_rows(path, records)


@pytest.mark.parametrize("home", TARGETS)
def test_an_old_session_that_was_compacted_is_continued_from_there(home, fake_homes):
    middle = "codex" if home != "codex" else "pi"
    path = origin(home, fake_homes)
    compact(home, path, "origin")
    say(home, path, "origin", ("user", "after the summary"))
    item, prompt = switch(home, "origin", middle)
    say(middle, item.session_path, item.session_id, ("user", prompt), ("user", "new"))
    back, _ = switch(middle, item.session_id, home)
    assert back.back and texts(back.kept) == ["new"]
    turns = handoff.read_turns(home, back.session_path)
    assert turns[0].summary == (home != "codex") and texts(turns)[-1] == "new" and "after the summary" in texts(turns)


def test_a_compaction_on_codex_in_between_does_not_matter(fake_homes):
    _, there = away("claude", "codex", fake_homes, ("user", "one"))
    compact("codex", there.session_path, there.session_id)
    say("codex", there.session_path, there.session_id, ("user", "two"))
    back, _ = switch("codex", there.session_id, "claude")
    assert back.back and texts(back.kept) == ["one", "two"]


def grow(old, there, homes, monkeypatch):
    say("claude", old, "origin", ("user", "one more order"))


def edit(old, there, homes, monkeypatch):
    old.write_text(old.read_text().replace("SIGNED", "ALTERED"))


def remove(old, there, homes, monkeypatch):
    old.unlink()


def middle_compacted(old, there, homes, monkeypatch):
    compact("pi", there.session_path, there.session_id)


def no_note(old, there, homes, monkeypatch):
    handoff._session_note(there.session_path).unlink()


def older_note(old, there, homes, monkeypatch):
    note = handoff._session_note(there.session_path)
    note.write_text("\n".join(note.read_text().split("\n")[:2]) + "\n")


def odd_note(old, there, homes, monkeypatch):
    note = handoff._session_note(there.session_path)
    note.write_text("\n".join(note.read_text().split("\n")[:2]) + '\n{"base": 1}\n')


def no_ids(old, there, homes, monkeypatch):
    # The first Claude files had none. The note names the file as it is now.
    write_rows(old, [{k: v for k, v in each.items() if k not in ("uuid", "parentUuid")} for each in rows(old)])
    note = handoff._session_note(there.session_path)
    about, turns, link = note.read_text().splitlines()
    link = json.loads(link)
    link["from"] |= {"size": old.stat().st_size, "sha256": hashlib.sha256(old.read_bytes()).hexdigest()}
    note.write_text("\n".join([about, turns, json.dumps(link)]) + "\n")


def torn(old, there, homes, monkeypatch):
    with there.session_path.open("a") as f:
        f.write("{torn\n")


def big(old, there, homes, monkeypatch):
    monkeypatch.setattr(handoff_return, "MAX_BYTES", 1_000)


def full(old, there, homes, monkeypatch):
    monkeypatch.setattr(handoff_return.shutil, "disk_usage", lambda path: type("Disk", (), {"free": 5_000_000_001}))


def window(old, there, homes, monkeypatch):
    monkeypatch.setattr(handoff, "window", lambda *_: 1_600)


@pytest.mark.parametrize("spoil, why", [
    (grow, "the claude session origin has changed since the agent left it"),
    (edit, "the claude session origin has changed since the agent left it"),
    (remove, "the file of the claude session origin is gone"),
    (middle_compacted, "its pi session was compacted or taken back, so what is new there is not certain"),
    (no_note, "Buzz knows no earlier claude session of this agent"),
    (older_note, "Buzz knows no earlier claude session of this agent"),
    (odd_note, "an earlier session, or Buzz's note of it, is not in a form Buzz knows"),
    (no_ids, "its earlier claude session has no record that new turns could follow"),
    (torn, "its pi session does not say with certainty what is new"),
    (big, "its earlier claude session is 0.1 MB, over the 0.1 MB that Buzz copies"),
    (full, "a copy of 0.1 MB would leave less than 5 GB free on the disk"),
    (window, "is over three quarters of claude's 1,600-token window"),
])
def test_when_it_is_not_certain_the_conversation_is_converted_and_the_plan_says_why(spoil, why, fake_homes, monkeypatch):
    old, there = away("claude", "pi", fake_homes, ("user", "new"))
    spoil(old, there, fake_homes, monkeypatch)
    item, _ = switch("pi", there.session_id, "claude", max_chars=3_900)
    assert item.back is None and not item.describe()["returns"]
    assert item.return_note.startswith("the conversation is converted for claude, because ") and item.return_note.endswith(why)
    assert texts(item.kept)[-1] == "new" and OUTPUT not in item.session_path.read_text()


def test_a_large_old_session_is_continued_when_that_is_allowed(fake_homes, monkeypatch):
    old, there = away("claude", "pi", fake_homes, ("user", "new"))
    window(old, there, fake_homes, monkeypatch)
    assert switch("pi", there.session_id, "claude", over_window=True)[0].back


def test_what_fills_the_window_is_what_the_harness_counted(fake_homes):
    path = origin("claude", fake_homes)
    records = rows(path)
    records[5]["message"]["usage"] = {"input_tokens": 1, "cache_read_input_tokens": 70_000, "output_tokens": 9}
    write_rows(path, records)
    assert handoff_return._survey_claude(path).tokens == 70_010
    compact("claude", path, "origin")
    assert handoff_return._survey_claude(path).tokens < 100


def test_another_codex_provider_converts(fake_homes):
    old = origin("codex", fake_homes)
    records = rows(old)
    records[0]["payload"]["model_provider"] = "elsewhere"
    write_rows(old, records)
    there, prompt = switch("codex", "origin", "pi")
    say("pi", there.session_path, there.session_id, ("user", prompt), ("user", "new"))
    item, _ = switch("pi", there.session_id, "codex")
    assert item.back is None and "another model provider (elsewhere, now " in item.return_note


def test_a_stay_on_agy_that_read_files_is_told_apart(fake_homes):
    old = origin("claude", fake_homes)
    there, prompt = switch("claude", "origin", "agy")
    agy_session(fake_homes["agy"], "in-agy", [
        {"source": "USER_EXPLICIT", "type": "USER_INPUT", "content": f"<USER_REQUEST>\n{prompt}\n</USER_REQUEST>"},
        {"source": "MODEL", "type": "PLANNER_RESPONSE", "content": "Read it all."}])
    item, _ = switch("agy", "in-agy", "claude")
    assert item.back.path == old and texts(item.kept) == ["Read it all."]
    assert "knows no earlier agy session" in handoff.plan(recipient(agent_id="origin"), "agy").return_note


def test_the_owner_can_ask_for_the_conversion_and_the_plan_is_bound_to_it(fake_homes):
    old, there = away("claude", "pi", fake_homes, ("user", "new"))
    agent = recipient(flavor="pi", agent_id=there.session_id)
    returns, converts = handoff.plan(agent, "claude"), handoff.plan(agent, "claude", convert=True)
    assert returns.back and converts.back is None and converts.return_note.endswith("because that is what was asked for")
    assert "options" in handoff.changed_since(converts, returns.fingerprint)
    # The old session changes after the plan was shown: the owner sees the new plan first.
    grow(old, there, fake_homes, None)
    assert handoff.changed_since(handoff.plan(agent, "claude"), returns.fingerprint) == (
        "otter's conversation changed since the plan")
    # The harness it is on already has no earlier session to go back to.
    assert handoff.plan(agent, "pi", rewrite=True).return_note is None


def test_nothing_new_is_said_and_the_order_to_wait_stays(fake_homes):
    path = origin("claude", fake_homes)
    there, prompt = switch("claude", "origin", "pi")
    say("pi", there.session_path, there.session_id, ("user", prompt))
    back, _ = switch("pi", there.session_id, "claude")
    assert back.back and back.kept == [] and back.turns == 0 and back.return_note.endswith("with nothing new since then")
    assert "Nothing was said there." in handoff.preamble(back).text
    # A message with an image that came in between is told, and the agent waits.
    records = rows(there.session_path)
    records.append({"type": "message", "id": "img", "parentId": records[-1]["id"],
                    "message": {"role": "user", "content": [{"type": "text", "text": "see"}, {"type": "image"}]}})
    write_rows(there.session_path, records)
    back, prompt = switch("pi", there.session_id, "claude")
    assert back.review_note == "1 image was left out" and handoff.WAIT in prompt
    assert handoff.WAIT in handoff.preamble(back).text
    # Two switches later nobody answered yet.
    onward = handoff.plan(recipient(agent_id=back.session_id), "codex")
    assert "an earlier switch still waits for the owner" in onward.review_note


def test_a_copy_that_does_not_read_back_the_same_is_taken_away_and_nothing_starts(fake_homes, monkeypatch):
    old, there = away("claude", "pi", fake_homes, ("user", "new"))
    item = handoff.plan(recipient(flavor="pi", agent_id=there.session_id), "claude")
    make = handoff_return._COPIES["claude"]
    monkeypatch.setitem(handoff_return._COPIES, "claude", lambda *a: (lambda path, lines: (path, list(lines)[3:]))(*make(*a)))
    before = sorted(old.parent.iterdir())
    status, why = handoff.apply(item, lambda *_: pytest.fail("launched"))
    assert status == "failed" and "could not write the claude session" in why
    assert sorted(old.parent.iterdir()) == before


def test_the_old_session_is_named_by_what_it_was_when_the_agent_left(fake_homes):
    old, there = away("claude", "pi", fake_homes)
    link = handoff.session_link(there.session_path)
    assert link["from"]["session"] == "origin" and link["from"]["size"] == old.stat().st_size
    assert link["from"]["sha256"] == hashlib.sha256(old.read_bytes()).hexdigest()
    note = handoff._session_note(there.session_path)
    assert "crates" not in note.read_text() and note.stat().st_mode & 0o777 == 0o600


# ---------- whose words the turns are ----------


def work(flavor, path, session, number):
    """The owner asks, a tool runs with the same output as always, the agent answers."""
    records = rows(path)
    asked, call, output = f"[agent-msg from owner] Job {number}.", f"c{number}-{len(records)}", "ok"
    parent = next((r.get("uuid") or r.get("id") for r in reversed(records) if r.get("uuid") or r.get("id")), None)
    if flavor == "claude":
        blocks = [("user", asked), ("assistant", [{"type": "tool_use", "id": call, "name": "bash", "input": {"command": "x"}}]),
                  ("user", [{"type": "tool_result", "tool_use_id": call, "content": output}]),
                  ("assistant", [{"type": "text", "text": f"Did {number}."}])]
        new = [{"type": role, "sessionId": session, "message": {"id": f"{call}-{n}", "role": role, "content": content}}
               for n, (role, content) in enumerate(blocks)]
        keys = ("uuid", "parentUuid")
    elif flavor == "codex":
        new = [{"type": "response_item", "payload": each} for each in (
            codex_message(asked), {"type": "custom_tool_call", "call_id": call, "name": "bash", "input": '{"command": "x"}'},
            {"type": "custom_tool_call_output", "call_id": call, "output": output}, codex_message(f"Did {number}.", "assistant"))]
        if "ordinal" in records[-1]:
            new = [{**each, "ordinal": records[-1]["ordinal"] + 1 + n} for n, each in enumerate(new)]
        keys = ()
    else:
        new = [{"type": "message", "message": each} for each in (
            {"role": "user", "content": [{"type": "text", "text": asked}]},
            {"role": "assistant", "content": [{"type": "toolCall", "id": call, "name": "bash", "arguments": {"command": "x"}}]},
            {"role": "toolResult", "toolCallId": call, "toolName": "bash", "content": [{"type": "text", "text": output}]},
            {"role": "assistant", "content": [{"type": "text", "text": f"Did {number}."}]})]
        keys = ("id", "parentId")
    for n, each in enumerate(new):
        if keys:
            each |= {keys[0]: f"{call}-{n}", keys[1]: parent}
            parent = each[keys[0]]
    write_rows(path, records + new)


def voices(flavor, path):
    """(voice, words) of the conversation, without what switches say; each call is linked to its result."""
    turns = [turn for turn in handoff.read_turns(flavor, path) if not handoff._is_notice(turn)]
    calls = [turn.call_ids for turn in turns if turn.text.startswith("[called ")]
    assert all(calls) and calls == [turn.result_ids for turn in turns if turn.text.startswith("[tool result]")]
    return [(handoff._voice(turn), "note" if turn.text.startswith("[") and "agent-msg" not in turn.text else turn.text)
            for turn in turns]


def expected(count):
    return [("owner", "Count the crates."), ("tool", "note"), ("tool", "note"), ("self", "Counted."), *(
        each for number in range(count) for each in (
            ("owner", f"[agent-msg from owner] Job {number}."), ("tool", "note"), ("tool", "note"), ("self", f"Did {number}.")))]


@pytest.mark.parametrize("home, middle", itertools.permutations(TARGETS, 2))
def test_tool_output_never_becomes_the_owners_words_however_often_the_agent_returns(home, middle, fake_homes):
    path, flavor, session = origin(home, fake_homes), home, "origin"
    for number in range(8):
        work(flavor, path, session, number)
        assert voices(flavor, path) == expected(number + 1)
        to = middle if flavor == home else home
        item, prompt = switch(flavor, session, to)
        assert bool(item.back) == (number > 0)
        flavor, path, session = to, item.session_path, item.session_id
        say(flavor, path, session, ("user", prompt))
        assert voices(flavor, path) == expected(number + 1), number


@pytest.mark.parametrize("buzz_wrote_the_root", [False, True])
@pytest.mark.parametrize("middle", ["claude", "pi"])
def test_a_return_to_a_forked_codex_session_keeps_whose_words_they_are(middle, buzz_wrote_the_root, fake_homes):
    if buzz_wrote_the_root:
        origin(middle, fake_homes, "first")
        item, _ = switch(middle, "first", "codex")
        root, thread = item.session_path, item.session_id
        # Codex points only into a numbered rollout.
        write_rows(root, [{**each, "ordinal": n} for n, each in enumerate(rows(root))])
    else:
        root, thread = origin("codex", fake_homes, "root"), "root"
    count = len(rows(root))
    path = codex_fork(fake_homes["codex"], "fork", {"thread_id": thread, "end_ordinal_exclusive": count}, [], first=count)
    records = rows(path)
    records[0]["payload"]["model_provider"] = "openai"
    write_rows(path, records)
    flavor, session = "codex", "fork"
    for number in range(6):
        work(flavor, path, session, number)
        assert voices(flavor, path) == expected(number + 1)
        item, prompt = switch(flavor, session, middle if flavor == "codex" else "codex")
        assert bool(item.back) == (number > 0), item.return_note
        flavor, path, session = item.to, item.session_path, item.session_id
        say(flavor, path, session, ("user", prompt))
        assert voices(flavor, path) == expected(number + 1), number


@pytest.mark.parametrize("damage", ["not json\n", None])
def test_without_a_sound_note_a_tool_note_is_not_the_owners(damage, fake_homes):
    path = origin("claude", fake_homes)
    item, prompt = switch("claude", "origin", "pi")
    say("pi", item.session_path, item.session_id, ("user", prompt), ("user", "typed"))
    note = handoff._session_note(item.session_path)
    note.write_text(damage) if damage else note.unlink()
    turns = handoff.read_turns("pi", item.session_path)
    assert {handoff._voice(turn) for turn in turns if turn.text.startswith(("[called ", "[tool result]"))} == {"tool"}
    assert "typed" in [turn.text for turn in turns if handoff._voice(turn) == "owner"]
    assert path.exists()


@pytest.mark.parametrize("damage, why", [("not json\n", "note"), (None, "Buzz knows no earlier|Buzz has no note")])
def test_an_old_session_whose_own_note_is_gone_or_damaged_is_converted(damage, why, fake_homes):
    # The agent came to pi by a switch, went on to codex, and comes back to pi.
    origin("claude", fake_homes)
    pi, prompt = switch("claude", "origin", "pi")
    say("pi", pi.session_path, pi.session_id, ("user", prompt), ("user", "more"))
    codex, prompt = switch("pi", pi.session_id, "codex")
    say("codex", codex.session_path, codex.session_id, ("user", prompt), ("user", "and more"))
    note = handoff._session_note(pi.session_path)
    note.write_text(damage) if damage else note.unlink()
    item = handoff.plan(recipient(flavor="codex", agent_id=codex.session_id), "pi")
    assert not item.back and re.search(why, item.return_note), item.return_note


# ---------- scheduled jobs ----------


def test_scheduled_jobs_stay_behind_and_the_agent_is_told(fake_homes):
    path = origin("claude", fake_homes)
    records = rows(path)
    last = [each for each in records if each.get("uuid")][-1]["uuid"]
    records += [
        {"type": "attachment", "uuid": "a1", "parentUuid": last, "sessionId": "origin",
         "attachment": {"type": "session_cron_carry", "tasks": [{"id": "t", "cron": "* * * * *", "prompt": "JOB"}]}},
        {"type": "attachment", "uuid": "a2", "parentUuid": "a1", "sessionId": "origin",
         "attachment": {"type": "session_cron_carry", "tasks": [], "wakeup": {"prompt": "JOB"}}},
        {"type": "user", "uuid": "after", "parentUuid": "a2", "sessionId": "origin", "message": {"role": "user", "content": "After."}}]
    write_rows(path, records)
    before = path.read_bytes()
    there, prompt = switch("claude", "origin", "codex")
    say("codex", there.session_path, there.session_id, ("user", prompt), ("user", "new"))
    back, _ = switch("codex", there.session_id, "claude")
    copy = back.session_path.read_text()
    assert "session_cron_carry" not in copy and "JOB" not in copy and path.read_bytes() == before
    assert next(each for each in rows(back.session_path) if each.get("uuid") == "after")["parentUuid"] == last
    assert "Count the crates." in texts(handoff.read_turns("claude", back.session_path))
    assert "scheduled jobs it had set up there do not start again" in back.return_note
    assert "they do not run now" in handoff.preamble(back).text


@pytest.mark.parametrize("name, given, told", [
    ("CronCreate", {"cron": "* * * * *"}, True), ("ScheduleWakeup", {"delaySeconds": 60}, True),
    ("ScheduleWakeup", {"stop": True}, False), ("Monitor", {"command": "ls"}, False), ("Bash", {"command": "ls"}, False)])
def test_a_job_set_up_by_a_tool_call_is_named_too(name, given, told, fake_homes):
    path = origin("claude", fake_homes)
    records = rows(path)
    call = next(each for each in records if each["type"] == "assistant")["message"]["content"][1]
    call |= {"name": name, "input": given}
    next(each for each in records if each["type"] == "user" and isinstance(each["message"]["content"], list))["toolUseResult"] = {}
    write_rows(path, records)
    there, prompt = switch("claude", "origin", "codex")
    say("codex", there.session_path, there.session_id, ("user", prompt), ("user", "new"))
    item = handoff.plan(recipient(flavor="codex", agent_id=there.session_id), "claude")
    assert item.back and ("scheduled jobs" in item.return_note) == told


def job(home, *more):
    """An origin session in which Claude scheduled a job; its result has Claude's own record of it."""
    path = origin("claude", home)
    records = rows(path)
    calls = [("CronCreate", {"cron": "* * * * *", "prompt": "JOB"}, {"id": "b332b0cd", "recurring": True}), *more]
    parent = [each for each in records if each.get("uuid")][-1]["uuid"]
    for number, (name, given, done) in enumerate(calls):
        for kind, message, extra in (
                ("assistant", {"id": f"j{number}", "role": "assistant", "content": [
                    {"type": "tool_use", "id": f"job{number}", "name": name, "input": given}]}, {}),
                ("user", {"role": "user", "content": [
                    {"type": "tool_result", "tool_use_id": f"job{number}", "content": "Done."}]}, {"toolUseResult": done})):
            records.append({"type": kind, "uuid": f"{kind}{number}", "parentUuid": parent, "sessionId": "origin", "message": message, **extra})
            parent = records[-1]["uuid"]
    write_rows(path, records)
    there, prompt = switch("claude", "origin", "codex")
    say("codex", there.session_path, there.session_id, ("user", prompt), ("user", "new"))
    return handoff.plan(recipient(flavor="codex", agent_id=there.session_id), "claude"), there


def test_claude_finds_nothing_to_build_a_job_from_and_the_model_sees_the_same(fake_homes):
    # Seen with Claude Code 2.1.358: it started the job of a copy again, from the call and `toolUseResult`.
    item, there = job(fake_homes)
    assert "scheduled jobs" in item.return_note
    back, _ = switch("codex", there.session_id, "claude")
    copy, old = rows(back.session_path), rows(fake_homes["home"] / ".claude/projects" / back.session_path.parent.name / "origin.jsonl")
    assert any("toolUseResult" in each for each in old) and not any("toolUseResult" in each for each in copy)
    said = [each["message"] for each in old if "message" in each]
    assert [each["message"] for each in copy if "message" in each][:len(said)] == said


def test_a_job_that_was_deleted_is_not_named(fake_homes):
    item, _ = job(fake_homes, ("CronDelete", {"id": "b332b0cd"}, {"id": "b332b0cd"}))
    assert item.back and "scheduled jobs" not in item.return_note


def test_a_tool_that_may_schedule_in_an_unknown_way_converts(fake_homes):
    item, _ = job(fake_homes, ("TimerCreate", {}, {}))
    assert not item.back and "used TimerCreate, and Buzz does not know" in item.return_note


def test_a_projects_own_job_file_is_named_and_left(tmp_path, fake_homes):
    folder = tmp_path / "project"
    (folder / ".claude").mkdir(parents=True)
    jobs = folder / ".claude/scheduled_tasks.json"
    jobs.write_text("{}")
    _, there = away("claude", "pi", fake_homes, ("user", "new"))
    who = recipient(flavor="pi", agent_id=there.session_id)
    assert "scheduled_tasks.json" not in handoff.plan(who, "claude").return_note
    item = handoff.plan({**who, "cwd": str(folder)}, "claude")
    assert item.back and "scheduled_tasks.json of its folder are the project's and may run" in item.return_note
    assert jobs.read_text() == "{}"


@pytest.mark.parametrize("modes, planning", [
    (["bypassPermissions", "acceptEdits"], False), (["auto", "plan"], True), (["plan", "auto"], False)])
def test_a_copy_brings_no_rights_of_the_old_session(modes, planning, fake_homes):
    path = origin("claude", fake_homes)
    records = rows(path)
    parent = [each for each in records if each.get("uuid")][-1]["uuid"]
    for number, mode in enumerate(modes):
        records.append({"type": "attachment", "uuid": f"p{number}", "parentUuid": parent, "sessionId": "origin", "attachment": {
            "type": "command_permissions", "allowedTools": ["Bash(rm:*)"], "disallowedTools": []}})
        records.append({"type": "user", "uuid": f"m{number}", "parentUuid": f"p{number}", "sessionId": "origin",
                        "permissionMode": mode, "permissionDecision": "once",
                        "message": {"role": "user", "content": f"In {mode}."}})
        parent = f"m{number}"
    records.append({"type": "attachment", "uuid": "limit", "parentUuid": parent, "sessionId": "origin", "attachment": {
        "type": "command_permissions", "allowedTools": [], "disallowedTools": ["Write"]}})
    write_rows(path, records)
    there, prompt = switch("claude", "origin", "codex")
    say("codex", there.session_path, there.session_id, ("user", prompt), ("user", "new"))
    back, _ = switch("codex", there.session_id, "claude")
    copy = rows(back.session_path)
    assert "permissionMode" not in back.session_path.read_text()
    assert "permissionDecision" not in back.session_path.read_text()
    assert ("that session was in plan mode" in back.return_note) == planning
    assert ("You are not in plan mode now" in handoff.preamble(back).text) == planning
    assert [each["attachment"]["disallowedTools"] for each in copy if "attachment" in each] == [["Write"]]
    ids = {each["uuid"] for each in copy if each.get("uuid")}
    assert all(each["parentUuid"] in ids for each in copy if each.get("parentUuid"))


def test_a_job_that_ended_with_a_switch_is_named_only_once(fake_homes):
    _, there = job(fake_homes)
    back, prompt = switch("codex", there.session_id, "claude")
    assert "scheduled jobs" in back.return_note
    say("claude", back.session_path, back.session_id, ("user", prompt), ("user", "on"))
    away, prompt = switch("claude", back.session_id, "codex")
    say("codex", away.session_path, away.session_id, ("user", prompt), ("user", "and on"))
    again = handoff.plan(recipient(flavor="codex", agent_id=away.session_id), "claude")
    assert again.back and "scheduled jobs" not in again.return_note


def on_agy(homes, session, item, *messages):
    """agy was given the conversation as its first message, and these followed; its session's id."""
    record = {"user": ("USER_EXPLICIT", "USER_INPUT", "<USER_REQUEST>\n{}\n</USER_REQUEST>"),
              "assistant": ("MODEL", "PLANNER_RESPONSE", "{}")}
    agy_session(homes["agy"], session, [
        {"source": source, "type": kind, "content": form.format(text)}
        for role, text in (("user", item.message), *messages) for source, kind, form in [record[role]]])
    return session


def whose(turns):
    """Every turn that is not a switch's own, with whose words it is."""
    return [(handoff._voice(turn), turn.text.split("\n")[0][:40]) for turn in turns if not handoff._is_notice(turn)]


BEGUN = [("owner", "Count the crates."), ("tool", '[called Bash {"command": "cat crates"}]'),
         ("tool", "[tool result] " + OUTPUT[:26]), ("self", "Counted."),
         ("owner", "[tool result] is what I typed")]
TAGGED = "[agent-msg from otter · task #7] They go to Tellin Bay."


def test_a_first_message_and_copies_in_one_chain_keep_the_voices(fake_homes):
    """claude > agy (first message) > claude (a copy) > codex > claude (a copy of the copy)."""
    say("claude", origin("claude", fake_homes), "origin", ("user", "[tool result] is what I typed"))
    there, _ = switch("claude", "origin", "agy", give_message=True)
    assert there.given == 5
    first = on_agy(fake_homes, "in-agy", there, ("user", TAGGED), ("assistant", "Noted."))

    back, prompt = switch("agy", first, "claude")
    since = [("agent", TAGGED[:40]), ("self", "Noted.")]
    assert back.back.session == "origin" and whose(back.kept) == since
    say("claude", back.session_path, back.session_id, ("user", prompt), ("assistant", "Going on."))

    codex, prompt = switch("claude", back.session_id, "codex")
    say("codex", codex.session_path, codex.session_id, ("user", prompt), ("user", "Load them."), ("assistant", "Loaded."))
    copy, _ = switch("codex", codex.session_id, "claude")
    assert copy.back and copy.back.session == back.session_id
    whole = BEGUN + since + [("self", "Going on."), ("owner", "Load them."), ("self", "Loaded.")]
    # What the next switch reads from the copy: all of it, once, in its voices.
    assert whose(handoff.read_turns("claude", copy.session_path)) == whole
    again, _ = switch("claude", copy.session_id, "agy", give_message=True)
    # `given` counts the notes of the switches as well.
    assert again.given == again.turns and whose(handoff._seeded_turns(again.message)) == whole


def test_agy_claude_agy_claude_brings_everything_back_once(fake_homes):
    agy_session(fake_homes["agy"], "start", [
        {"source": "USER_EXPLICIT", "type": "USER_INPUT", "content": "<USER_REQUEST>\nCount the crates.\n</USER_REQUEST>"},
        {"source": "MODEL", "type": "GENERIC", "status": "DONE", "content": "6054 crates"},
        {"source": "MODEL", "type": "PLANNER_RESPONSE", "content": "Counted."}])
    one, prompt = switch("agy", "start", "claude")
    said = whose(one.kept)
    assert [voice for voice, _ in said] == ["owner", "tool", "self"]
    say("claude", one.session_path, one.session_id, ("user", prompt), ("user", TAGGED), ("assistant", "Noted."))
    two, _ = switch("claude", one.session_id, "agy", give_message=True)
    assert "its earlier agy conversation is gone" in two.return_note and "first message" in two.given_note
    said += [("agent", TAGGED[:40]), ("self", "Noted.")]
    last = on_agy(fake_homes, "second", two, ("user", "Load them."), ("assistant", "Loaded."))
    three, _ = switch("agy", last, "claude")
    assert three.back.session == one.session_id
    assert whose(three.kept) == [("owner", "Load them."), ("self", "Loaded.")]
    assert whose(handoff.read_turns("claude", three.session_path)) == said + [("owner", "Load them."), ("self", "Loaded.")]
