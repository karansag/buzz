"""An applied switch is the one its preview showed."""
# ruff: noqa: F811
import json

import pytest

from agent_swarm import db, handoff, tmux
from helpers import in_front, register
from test_switch_outcome import agent  # noqa: F401


@pytest.fixture
def seen(agent, monkeypatch, tmp_path):
    """The agent with `seen.fingerprint` from a preview of a switch to pi."""
    in_front(monkeypatch, "0:1.0", "pi")
    agent.respawned, replace = [], tmux.respawn_pane
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: (agent.respawned.append(k["launch"]), replace(*a))[1])
    agent.source = tmp_path / "claude" / "projects" / "work" / "switch-src.jsonl"
    agent.written = lambda: [f for f in (tmp_path / "pi").rglob("*.jsonl")]
    agent.ask = lambda **body: agent.client.post(f"/agents/{agent.user}/switch", json={"to": "pi", **body})
    agent.preview = lambda **body: agent.ask(dry_run=True, **body).json()["plan"]["fingerprint"]
    agent.fingerprint = agent.preview()
    return agent


def turn(text):
    return json.dumps({"type": "user", "message": {"role": "user", "content": text}}) + "\n"


def refused(agent, why, **body):
    """Nothing is written or launched, and the answer has the plan for now."""
    before = agent.row
    r = agent.ask(**{"fingerprint": agent.fingerprint, **body})
    assert r.status_code == 409, r.text
    detail = r.json()["detail"]
    assert why in detail["error"] and "nothing was switched" in detail["error"] and detail["changed"]
    assert agent.respawned == [] and agent.written() == [] and agent.launch is None and agent.row == before
    return detail["plan"]


def test_the_plan_that_was_seen_is_applied(seen):
    assert seen.preview() == seen.fingerprint  # what a plan makes up is not in it
    r = seen.ask(fingerprint=seen.fingerprint)
    assert r.status_code == 200, r.text
    assert len(seen.respawned) == 1 and "remember 4417" in seen.written()[0].read_text()


def test_another_session_in_the_pane_is_not_switched(seen):
    """trogon: preview session A, the agent then has session B, and B was switched."""
    (seen.source.parent / "other.jsonl").write_text(turn("another conversation"))
    row = seen.row
    db.register(seen.hub.conn, seen.user, "0:1.0", "other", None, "claude", tmux_server=row["tmux_server"],
                node=row["node"])
    plan = refused(seen, f"{seen.user} has another session now since the plan")
    assert plan["from_agent_id"] == "other"
    assert seen.ask(fingerprint=plan["fingerprint"]).status_code == 200
    assert "another conversation" in seen.written()[0].read_text()


def test_another_agent_under_the_handle_is_not_switched(seen):
    row = seen.row
    db.register(seen.hub.conn, seen.user, "0:1.0", "switch-src", None, "claude", tmux_server=row["tmux_server"],
                node=row["node"], lineage="new")
    refused(seen, "registration changed since the plan")


def test_the_same_agent_registering_again_changes_nothing(seen):
    register(seen.client, "0:1.0", flavor="claude", agent_id="switch-src")
    with seen.source.open("a") as f:  # nor does a record that is no part of the conversation
        f.write('{"type":"file-history-snapshot","messageId":"m"}\n')
    assert seen.ask(fingerprint=seen.fingerprint).status_code == 200


@pytest.mark.parametrize("over", [
    {"to": "agy"}, {"model": "openrouter/z-ai/glm-5.3"}, {"max_chars": 2000}, {"force": True}, {"rewrite": True}, {"over_window": True}])
def test_other_options_need_their_own_plan(seen, monkeypatch, over):
    refused(seen, "the options are not those of the plan", **over)
    in_front(monkeypatch, "0:1.0", over.get("to", "pi"))
    assert seen.ask(**over, fingerprint=seen.preview(**over)).status_code == 200


@pytest.mark.parametrize("change", ["grew", "was edited", "was replaced", "has a line that is cut off"])
def test_a_conversation_that_changed_since_the_preview_needs_a_new_one(seen, change):
    text = seen.source.read_text()
    seen.source.write_text({"grew": text + turn("and stop"), "was edited": text.replace("4417", "4418"),
                            "was replaced": turn("something else") + turn("entirely"),
                            "has a line that is cut off": text + '{"type":"us'}[change])
    plan = refused(seen, "conversation changed since the plan")
    assert seen.ask(fingerprint=plan["fingerprint"]).status_code == 200


@pytest.mark.parametrize("change, status", [
    ("grew", 200), ("was edited", 409), ("grew and was edited", 409), ("lost its end", 409)])
def test_a_forced_switch_allows_only_that_the_conversation_went_on(seen, change, status):
    """--force is for an agent at work, so its transcript grows between the two."""
    seen.source.write_text(turn("one") + turn("two"))
    seen.hub.registry[seen.user] = {"status": "working"}
    fingerprint = seen.preview(force=True)
    seen.source.write_text({"grew": turn("one") + turn("two") + turn("three"), "was edited": turn("one") + turn("2"),
                            "grew and was edited": turn("one") + turn("2") + turn("three"),
                            "lost its end": turn("one")}[change])
    r = seen.ask(force=True, fingerprint=fingerprint)
    assert r.status_code == status, r.text
    if status == 200:
        assert "three" in seen.written()[0].read_text()  # read again for the apply, and checked


@pytest.mark.parametrize("what", ["window", "command", "provider"])
def test_what_starts_must_be_what_the_plan_showed(seen, monkeypatch, what):
    if what == "provider":
        Launch = handoff.codex_launch.Launch
        monkeypatch.setattr(handoff.codex_launch, "resolve", lambda pane, cwd: Launch((0, 177, 4), "mine"))
        seen.fingerprint = seen.preview(to="codex")
        monkeypatch.setattr(handoff.codex_launch, "resolve", lambda pane, cwd: Launch((0, 177, 4), "other"))
    elif what == "window":
        monkeypatch.setattr(handoff, "PI_WINDOW", handoff.PI_WINDOW + 1000)
        monkeypatch.setattr(handoff, "MAX_BUDGET_CHARS", 1000)
        seen.fingerprint = seen.preview()
        monkeypatch.setattr(handoff, "PI_WINDOW", handoff.PI_WINDOW + 1000)
    else:
        monkeypatch.setenv("AGENT_SWARM_PI_COMMAND", "pi --other-option")
    refused(seen, "starts with changed since the plan", to="codex" if what == "provider" else "pi")


@pytest.mark.parametrize("fingerprint, why", [
    (None, "none was sent"), ("", "none was sent"), ("x", "not the fingerprint of a plan"),
    ("a.b.c.d.e.f.g", "registration changed")])
def test_a_switch_without_a_plan_is_refused(seen, fingerprint, why):
    refused(seen, why, fingerprint=fingerprint)


@pytest.mark.parametrize("force", [False, True])
def test_a_message_taken_in_while_the_plan_is_made_is_not_left_behind(seen, monkeypatch, force):
    """#1137: with force, the message came after the plan had read the
    transcript and before the check did. The check found it, so it counted as
    seen, and the new session did not have it."""
    body = seen.send()
    words = seen.hub.conn.execute("SELECT typed_text FROM messages WHERE id=?", (body["message_id"],)).fetchone()[0]
    fingerprint, real = seen.preview(force=force), handoff.plan

    def plan(*a, **k):
        item = real(*a, **k)
        with seen.source.open("a") as f:
            f.write(turn(words))
        return item

    monkeypatch.setattr(handoff, "plan", plan)
    r = seen.ask(force=force, fingerprint=fingerprint)
    assert r.status_code == 409 and f"message {body['message_id']} is not in" in r.json()["detail"]["error"], r.text
    assert seen.respawned == [] and seen.written() == []
    # It is in the transcript now, so the next switch carries it.
    monkeypatch.setattr(handoff, "plan", real)
    r = seen.ask(force=force, fingerprint=seen.preview(force=force))
    assert r.status_code == 200 and json.dumps(words)[1:-1] in seen.written()[0].read_text(), r.text


@pytest.mark.parametrize("force", [False, True])
def test_what_changes_while_the_switch_is_prepared(seen, monkeypatch, force):
    """trogon: the source was replaced between plan and write, and the new
    content was written without a word. Now what was checked is written."""
    fingerprint, real = seen.preview(force=force), handoff.write
    monkeypatch.setattr(handoff, "write", lambda item: (seen.source.write_text(turn("something else")), real(item))[1])
    r = seen.ask(force=force, fingerprint=fingerprint)
    if force:
        assert r.status_code == 200 and "remember 4417" in seen.written()[0].read_text()
    else:
        assert r.status_code == 502 and "conversation changed while the switch was prepared" in r.text
        assert seen.respawned == [] and seen.launch is None and seen.row["flavor"] == "claude"


def test_a_fingerprint_does_not_depend_on_configured_values(seen, monkeypatch):
    """They can be keys, and the plan does not show them."""
    monkeypatch.setenv("AGENT_SWARM_PI_COMMAND", "KEY=one pi")
    one = seen.preview()
    monkeypatch.setenv("AGENT_SWARM_PI_COMMAND", "KEY=two pi")
    assert seen.preview() == one


@pytest.mark.parametrize("to", ["pi", "agy"])
def test_the_command_that_was_checked_is_the_one_that_runs(seen, monkeypatch, to):
    """serval: the setting changed as the write began, and the new command ran."""
    fingerprint, real = seen.preview(to=to), handoff.write

    def write(item):
        monkeypatch.setenv(f"AGENT_SWARM_{to.upper()}_COMMAND", f"{to} --different-option")
        return real(item)

    monkeypatch.setattr(handoff, "write", write)
    in_front(monkeypatch, "0:1.0", to)
    launched, replace = [], tmux.respawn_pane
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: (launched.append(k["launch"]), replace(*a))[1])
    r = seen.ask(to=to, fingerprint=fingerprint)
    assert r.status_code == 200, r.text
    assert len(launched) == 1 and f"{to} " in launched[0] and "--different-option" not in launched[0]


def test_results_linked_to_other_calls_are_another_conversation(seen):
    """serval: the links decide which result is kept, so other text travelled."""
    call = lambda cid: json.dumps({"type": "assistant", "message": {"content": [
        {"type": "tool_use", "id": cid, "name": "Bash", "input": {}}]}}) + "\n"
    result = lambda cid, text: json.dumps({"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": cid, "content": text}]}}) + "\n"
    session = lambda one, two: call("a") + call("b") + result(one, "x" * 800) + result(two, "y" * 800) + turn("z" * 704)
    seen.source.write_text(session("a", "b"))
    seen.fingerprint = seen.preview(max_chars=2000)
    seen.source.write_text(session("b", "a"))
    refused(seen, "conversation changed since the plan", max_chars=2000)


@pytest.mark.parametrize("to", ["pi", "agy"])
def test_a_forced_switch_allows_long_growth_on_every_route(seen, monkeypatch, to):
    """serval: agy's prompt counts its files, so growth looked like another command."""
    fingerprint = seen.preview(to=to, force=True)
    with seen.source.open("a") as f:
        f.write(turn("more words " * 5_000))
    in_front(monkeypatch, "0:1.0", to)
    r = seen.ask(to=to, force=True, fingerprint=fingerprint)
    assert r.status_code == 200, r.text
    assert to == "pi" or len(r.json()["plan"]["parts"]) > 1


@pytest.mark.parametrize("to", ["pi", "agy"])
def test_growth_that_makes_the_new_session_wait_is_shown_first(seen, to):
    fingerprint = seen.preview(to=to, force=True)
    with seen.source.open("a") as f:
        f.write('{"type":"us')
    plan = refused(seen, "waits for you after the switch changed", to=to, force=True, fingerprint=fingerprint)
    assert plan["review_note"] == "1 transcript line could not be read"
