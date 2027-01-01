"""A worker's question for the owner goes to its queen first. A real hub
database, fake agents and fake panes: vole is a worker of team hive, galago its
queen, heron the supervisor, mole in no team."""

import hashlib
from concurrent.futures import ThreadPoolExecutor

import pytest

from agent_swarm import db, deaths, hub as hub_module, stuck, tmux
from agent_swarm.db import questions, scan
from tests.test_supervisor_admin import GALAGO, HERON, MOLE, PANES, acting, swarm  # noqa: F401

VOLE, QUEEN = acting("0:1.0"), "0:3.0"
TO_QUEEN = "(Buzz gives you this question for the owner."


def send(c, who=VOLE, **kw):
    r = c.post("/send", json={**who, "recipient": "owner", **kw})
    assert r.status_code == 200, r.text
    return r.json()


def ask(c, who=VOLE, **kw):
    return send(c, who, **{"asks": "Start run 7?", "content": "Run 6 is done.", **kw})


def owner_writes(c, to="vole", **kw):
    r = c.post("/owner/send", json={"recipient": to, "content": "How is run 6?", **kw})
    assert r.json()["ok"], r.text
    return r.json()["message_id"]


def cards(c):
    return [(w["user_id"], w["why"], w["message"]["id"]) for w in c.get("/api/state").json()["waiting"]]


def typed(c):
    return [text for pane, text, *_ in c._calls if pane == QUEEN and TO_QUEEN in text]


def to_owner(c, sender="vole"):
    return [r[0] for r in c.app.state.hub.conn.execute(
        "SELECT content FROM messages WHERE sender=? AND recipient='owner' ORDER BY id", (sender,))]


@pytest.mark.parametrize("path", ["/send", "/notify"])
def test_the_queen_gets_the_whole_message_and_the_owner_nothing(swarm, path):
    body = {**VOLE, "content": "Run 6 is done.", "asks": "Start run 7?", "context": "task #5"}
    r = swarm.post(path, json={**body, **({"recipient": "owner"} if path == "/send" else {})}).json()
    assert (r["ok"], r["status"], r["recipient"]) == (True, "delivered", "galago")
    assert "Your queen galago has this question, not the owner" in r["hint"] and "--reply-to" not in r["hint"]
    [text] = typed(swarm)
    assert text.startswith("[agent-msg from vole · question for the owner from vole · task #5] Run 6 is done.\n\n"
                           "**Question: Start run 7?**\n\n" + TO_QUEEN + " Answer vole, or ask the owner")
    assert cards(swarm) == to_owner(swarm) == [] and not swarm.get("/waiting").json()["items"]
    # An ordinary message to the queen has no such line.
    swarm.post("/send", json={**VOLE, "recipient": "galago", "content": "Start run 7?"})
    assert len(typed(swarm)) == 1


def test_queen_supervisor_and_an_agent_without_a_queen_ask_the_owner(swarm):
    for who in (GALAGO, HERON, MOLE):
        assert "recipient" not in ask(swarm, who)
    hive = swarm.get("/teams").json()["teams"][0]["id"]
    # Also a supervisor that is in the team, and a worker of a team without a queen.
    assert swarm.post("/agents/heron/team", json={"team_id": hive}).is_success
    assert "recipient" not in ask(swarm, HERON, asks="Start run 8?")
    assert swarm.patch(f"/teams/{hive}", json={"queen": None}).is_success
    assert "recipient" not in ask(swarm)
    assert sorted(c[0] for c in cards(swarm)) == ["galago", "heron", "heron", "mole", "vole"] and not typed(swarm)


@pytest.mark.parametrize("change", ["shell", "gone"])
def test_a_queen_that_is_not_running_leaves_it_to_the_owner(swarm, monkeypatch, change):
    panes = {k: dict(v) for k, v in PANES.items()}
    if change == "gone":
        del panes[QUEEN]
    else:
        panes[QUEEN]["command"] = "bash"
    monkeypatch.setattr(tmux, "pane_table", lambda: panes)
    r = ask(swarm)
    assert r["ok"] and "recipient" not in r
    assert r["hint"].startswith("This went to the owner: your queen galago cannot be reached (")
    assert cards(swarm) == [("vole", "asked", r["message_id"])] and not typed(swarm)
    r = swarm.post("/notify", json={**VOLE, "content": "Done", "asks": "Start run 8?"}).json()
    assert "cannot be reached" in r["hint"] and len(cards(swarm)) == 2


def test_only_the_first_answer_goes_to_the_owner(swarm):
    mine = owner_writes(swarm)
    first = ask(swarm)
    assert "recipient" not in first and cards(swarm) == [("vole", "asked", first["message_id"])]
    second = ask(swarm, asks="Delete run 5?")
    assert second["recipient"] == "galago" and len(typed(swarm)) == 1
    assert (f"If this answers the owner's message {mine}, send it again with buzz send --to owner --reply-to {mine}, "
            "and tell galago that it is settled.") in second["hint"]
    # A day later the hub does not name it.
    swarm.app.state.hub.conn.execute("UPDATE messages SET ts=ts-90000 WHERE id<?", (second["message_id"],))
    swarm.app.state.hub.conn.commit()
    assert "--reply-to" not in ask(swarm, asks="Delete run 4?")["hint"]


@pytest.mark.parametrize("plain", [False, True])
def test_a_reply_to_the_owners_newest_message_answers_it(swarm, plain):
    old = owner_writes(swarm)
    send(swarm, content="On it.")
    new = owner_writes(swarm, content="And run 7?")
    send(swarm, content="On it.")
    words = {"content": "Run 6 is done.\n\nStart run 7?"} if plain else {"content": "Run 6 is done.", "asks": "Start run 7?"}
    r = send(swarm, reply_to=new, **words)
    assert "recipient" not in r and not typed(swarm)
    assert cards(swarm) == [("vole", "question" if plain else "asked", r["message_id"])]
    late = send(swarm, reply_to=old, **{**words, **({} if plain else {"asks": "Start run 8?"})})
    assert cards(swarm) == [("vole", "question" if plain else "asked", r["message_id"])]
    if plain:
        assert "The owner's list does not show this question" in late["hint"]
        assert late["hint"].endswith(f"If this answers the owner's message {new}, send it again with buzz send "
                                     f"--to owner --reply-to {new}.")
    else:
        assert late["recipient"] == "galago" and len(typed(swarm)) == 1


def test_a_reply_to_another_agents_message_is_no_answer(swarm):
    owner_writes(swarm)
    send(swarm, content="On it.")
    other = owner_writes(swarm, "mole")
    assert ask(swarm, reply_to=other)["recipient"] == "galago"


def test_a_comment_of_the_owner_counts_and_what_the_hub_writes_for_them_does_not(swarm):
    owner_writes(swarm, "mole")  # from here the hub can tell the owner's own words
    task = swarm.post("/tasks", json={"title": "Run 6", "assignee": "vole"}).json()["task"]["id"]
    swarm.patch(f"/tasks/{task}", json={**VOLE, "status": "picked_up"})
    assert swarm.post(f"/tasks/{task}/ping").is_success
    conn = swarm.app.state.hub.conn
    assert ask(swarm)["recipient"] == "galago"
    assert swarm.post(f"/tasks/{task}/comments", json={"body": "Which run is next?"}).is_success
    assert "recipient" not in ask(swarm, asks="Start run 8?")
    last = db.questions.owners_last(conn, "vole")
    assert "recipient" not in ask(swarm, asks="Start run 9?", reply_to=last["id"])


def test_a_message_that_did_not_reach_the_worker_starts_no_talk(swarm):
    mine = owner_writes(swarm)
    db.set_message_status(swarm.app.state.hub.conn, mine, "failed")
    assert ask(swarm)["recipient"] == "galago"


def test_plain_words_of_a_worker_wait_only_as_an_answer(swarm):
    r = send(swarm, content="Run 6 is done. Start run 7?")
    assert cards(swarm) == [] and to_owner(swarm) == ["Run 6 is done. Start run 7?"]
    team = swarm.get("/teams").json()["teams"][0]["id"]
    assert r["hint"] == ("The owner's list does not show this question. Ask your queen: "
                         f'buzz send --to-queen {team} --message "..."')
    assert "hint" not in send(swarm, content="Run 6 is done.") and cards(swarm) == []
    told = swarm.post("/notify", json={**VOLE, "content": "Start run 7?"}).json()
    assert "--to-queen" in told["hint"] and cards(swarm) == []
    owner_writes(swarm)
    answer = send(swarm, content="It is done. Start run 7?")
    assert "--to-queen" not in answer["hint"] and cards(swarm) == [("vole", "question", answer["message_id"])]
    # It waits for the owner, also when the worker writes on.
    send(swarm, content="I also cleaned up.")
    assert cards(swarm) == [("vole", "question", answer["message_id"])]
    owner_writes(swarm, seen_message_id=answer["message_id"], reply_to=answer["message_id"])
    assert ("vole", "question", answer["message_id"]) not in cards(swarm)


def test_a_plain_answer_is_the_last_word_until_the_worker_writes_on(swarm):
    owner_writes(swarm)
    answer = send(swarm, content="It is done.")
    assert cards(swarm) == [("vole", "last", answer["message_id"])]
    send(swarm, content="I also cleaned up.")
    assert cards(swarm) == []


def test_other_agents_wait_as_before(swarm):
    asked = send(swarm, MOLE, content="Start run 7?")
    said = send(swarm, GALAGO, content="Run 6 is done.")
    assert cards(swarm) == [("galago", "last", said["message_id"]), ("mole", "question", asked["message_id"])]


@pytest.mark.parametrize("context", [deaths.CONTEXT, stuck.CONTEXT])
def test_an_alert_of_the_hub_shows_and_is_not_the_workers_answer(swarm, context):
    conn = swarm.app.state.hub.conn
    owner_writes(swarm)
    alert = db.record_message(conn, "vole", "owner", context, "vole needs you.", "delivered", notify=stuck.FROM_HUB)
    conn.commit()
    assert cards(swarm) == [("vole", "last", alert)]
    answer = send(swarm, content="It is done. Start run 7?")
    assert cards(swarm) == [("vole", "question", answer["message_id"])]
    assert ask(swarm)["recipient"] == "galago"


@pytest.mark.parametrize("path", ["/send", "/notify"])
@pytest.mark.parametrize("context", questions.ALERTS)
def test_an_agent_cannot_send_the_owner_an_alert_of_the_hub(swarm, path, context):
    owner_writes(swarm)
    for asks in ({}, {"asks": "Start run 7?"}):
        r = swarm.post(path, json={**VOLE, "content": "May I?", "context": context, **asks,
                                   **({"recipient": "owner"} if path == "/send" else {})})
        assert r.status_code == 422 and "Send it again with another --context" in r.text
    assert to_owner(swarm) == [] and not typed(swarm)


@pytest.mark.parametrize("path", ["/send", "/notify"])
def test_a_retry_goes_where_the_first_attempt_went(swarm, monkeypatch, path):
    def post(key, **kw):
        body = {**VOLE, "content": "Run 6 is done.", "asks": "Start run 7?", **kw}
        return swarm.post(path, headers={"X-Buzz-Client-Id": key},
                          json={**body, **({"recipient": "owner"} if path == "/send" else {})})

    first = post("a").json()
    # Now a first attempt would go to the owner.
    owner_writes(swarm)
    panes = {k: v for k, v in PANES.items() if k != QUEEN}
    with monkeypatch.context() as gone:
        gone.setattr(tmux, "pane_table", lambda: panes)
        again = post("a").json()
        assert (again["message_id"], again["recipient"], again["status"]) == (first["message_id"], "galago", "delivered")
    assert len(typed(swarm)) == 1 and to_owner(swarm) == []
    assert post("a", asks="Other?").status_code == 409 and post("a", content="Other").status_code == 422
    # And the other way round: this one answered the owner, the retry would not.
    first = post("b", asks="Start run 8?").json()
    send(swarm, content="On it.")
    again = post("b", asks="Start run 8?").json()
    assert again["message_id"] == first["message_id"] and "recipient" not in again
    assert len(typed(swarm)) == 1 and len(cards(swarm)) == 1


def test_the_same_send_twice_at_once_reaches_the_queen_once(swarm):
    body = {**VOLE, "recipient": "owner", "content": "Run 6 is done.", "asks": "Start run 7?"}
    with ThreadPoolExecutor(4) as pool:
        got = list(pool.map(lambda _: swarm.post("/send", headers={"X-Buzz-Client-Id": "x"}, json=body).json(), range(4)))
    assert len({r["message_id"] for r in got}) == len(typed(swarm)) == 1 and to_owner(swarm) == []


def test_a_question_waits_for_a_busy_queen(swarm, monkeypatch):
    hub = swarm.app.state.hub
    with monkeypatch.context() as busy:
        busy.setattr(hub_module.Hub, "blocking_prompt_error", lambda *a: "held: a question on its screen")
        r = ask(swarm)
        assert (r["ok"], r["status"]) == (False, "held") and "do not send it again" in r["hint"]
        assert not typed(swarm)
    hub.drain("galago")
    assert len(typed(swarm)) == 1 and cards(swarm) == []


@pytest.mark.parametrize("result, said", [("unknown", "does not know if it arrived"), ("failed", "NOT delivered to your queen")])
def test_the_worker_hears_when_it_may_not_have_arrived(swarm, monkeypatch, result, said):
    monkeypatch.setattr(hub_module.Hub, "enqueue", lambda *a, **kw: (1, result, "no answer"))
    r = ask(swarm)
    assert (r["ok"], r["status"]) == (False, result) and said in r["hint"] and "has this question" not in r["hint"]


def test_a_queen_that_stops_after_the_check_leaves_it_to_the_next_send(swarm, monkeypatch):
    real = hub_module.Hub.enqueue

    def stops(self, *a, **kw):
        monkeypatch.setattr(tmux, "pane_table", lambda: {k: v for k, v in PANES.items() if k != QUEEN})
        return real(self, *a, **kw)

    monkeypatch.setattr(hub_module.Hub, "enqueue", stops)
    r = ask(swarm)
    assert (r["ok"], r["status"]) == (False, "cancelled") and "the owner did not get it. Send it again" in r["hint"]
    assert "recipient offline" in r["delivery_error"]
    assert db.get_message(swarm.app.state.hub.conn, r["message_id"])["delivery_error"] == r["delivery_error"]
    assert "recipient" not in ask(swarm) and len(cards(swarm)) == 1
    monkeypatch.setattr(tmux, "pane_table", lambda: PANES)
    swarm.app.state.hub.drain("galago")
    assert not typed(swarm)


def test_a_question_on_the_owners_list_stays_there(swarm, monkeypatch):
    owner_writes(swarm)
    ask(swarm)
    [old] = swarm.get("/waiting").json()["items"]
    assert "recipient" not in ask(swarm, asks="start run 7")  # the same words again
    [old] = swarm.get("/waiting").json()["items"]
    assert "recipient" not in ask(swarm, asks="Start run 7 on two nodes?", replaces=old["id"])
    [new] = swarm.get("/waiting").json()["items"]
    assert new["action_needed"] == "Start run 7 on two nodes?" and not typed(swarm)
    # The worker sees and closes its own one as before; then its number is no way around the queen.
    assert [i["id"] for i in swarm.post("/waiting/list", json=VOLE).json()["items"]] == [new["id"]]
    assert swarm.post(f"/waiting/{new['id']}/withdraw", json={**VOLE, "reason": "Settled"}).is_success
    r = ask(swarm, replaces=new["id"])
    assert r["recipient"] == "galago" and f"Question {new['id']} was not replaced" in r["hint"]


def test_the_brief_adds_no_card_for_a_workers_plain_words(swarm):
    token = scan.PREFIX + "q" * 43
    assert swarm.post("/waiting/token", json={"token_hash": hashlib.sha256(token.encode()).hexdigest()}).is_success
    plain = [send(swarm, content=f"Run {n} is done. Shall I go on?")["message_id"] for n in (5, 6)]
    other = send(swarm, MOLE, content="Shall I go on?")["message_id"]
    owner_writes(swarm)
    answer = send(swarm, content="It is done. Shall I go on?")["message_id"]

    def brief(run, cursor, *found):
        through = swarm.app.state.hub.conn.execute("SELECT value FROM counters WHERE name='message_rev'").fetchone()[0]
        r = swarm.post(scan.PATH, headers={"Authorization": "Bearer " + token}, json={
            "run_id": run, "expected_cursor": cursor, "through": through, "answered": [], "still_open": [],
            "found": [{"message_id": m, "key": "k", "action_needed": "Go on?"} for m in found]})
        assert r.status_code == 200 and r.json()["cursor"] == through, r.text
        return through

    first = brief("one", 0, *plain, other, answer)
    send(swarm, content="More news.")
    brief("two", first, *plain)  # found again
    assert sorted(i["message_id"] for i in swarm.get("/waiting").json()["items"]) == [other, answer]


def test_questions_to_the_queen_use_up_no_notification(swarm):
    for n in range(db.messages.DAILY_LIMIT + 2):
        r = swarm.post("/notify", json={**VOLE, "content": "Blocked", "asks": f"Start run {n}?"})
        assert r.status_code == 200 and r.json()["recipient"] == "galago"
    assert "recipient" not in swarm.post("/notify", json={**VOLE, "content": "The job has finished."}).json()


def test_each_role_reads_its_own_rule(swarm):
    def brief(pane, name):
        return swarm.post("/register", json={"tmux_pane": pane, "requested_user": name}).json()["protocol_brief"]

    team = swarm.get("/teams").json()["teams"][0]["id"]
    worker, queen, alone = brief("0:1.0", "vole"), brief(QUEEN, "galago"), brief("0:4.0", "mole")
    assert f"ask your queen: `buzz send --to-queen {team} --message" in worker
    assert "blocking you" not in worker and "--replaces" not in worker
    for text in (queen, alone):
        assert "add --asks" in text and "blocking you" in text and "ask your queen" not in text
    assert "questions for the owner come to you first" in queen and "come to you first" not in alone
    assert any("has for the owner comes to you first" in text for pane, text, *_ in swarm._calls if pane == QUEEN)
