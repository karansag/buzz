"""`buzz switch a b c --to <harness>`: several agents in one call."""

from __future__ import annotations

import shlex
from types import SimpleNamespace

import pytest

from agent_swarm import client


@pytest.fixture()
def switch_hub(monkeypatch, fake_hub):
    """Recipients on the hub, and a record of what the switch posted."""
    recipients = [
        {"user_id": "otter", "team_id": 7, "flavor": "claude"},
        {"user_id": "stoat", "team_id": 7, "flavor": "claude"},
        {"user_id": "marten", "team_id": 7, "flavor": "codex"},
        {"user_id": "loner", "team_id": None, "flavor": "claude"},
    ]
    posts: list[tuple[str, dict]] = []
    failing: set[str] = set()
    monkeypatch.setattr(client, "caller", lambda *a, **k: {
        "pane": "%1", "pane_verified": True, "pane_in_tree": False, "agent_id": None, "harness": None})
    monkeypatch.setattr(client, "local_node", lambda: "laptop")
    monkeypatch.setattr(client, "whoami_lookup", lambda who: {"user_id": "otter"})

    def answer(method, path, kwargs):
        if method == "GET":
            assert path == "/recipients"
            return 200, {"recipients": recipients}
        handle = path.rsplit("/", 2)[-2]
        body = kwargs["json"]
        posts.append((handle, body))
        if handle in failing:
            return 409, {"detail": {"error": "otter is not running"}}
        return 200, {"ok": True, "applied": body.get("dry_run") is False,
                     "plan": {"handle": handle, "to": body["to"], "route": "native",
                              "session_id": f"session-{handle}", "turns": 3, "chars": 900,
                              "fingerprint": f"plan-{handle}"}}

    fake_hub.handler = answer
    return SimpleNamespace(posts=posts, failing=failing, applied=lambda: [p for p in posts if not p[1]["dry_run"]])


def run(*handles, to="codex", apply=False, team=False) -> int:
    return client.main(["switch", *handles, "--to", to]
                       + (["--apply"] if apply else []) + (["--team"] if team else []))


def test_several_handles_switch_one_after_another(switch_hub, capsys):
    assert run("stoat", "marten", to="codex", apply=True) == 0
    # Each is planned and then switched as in that plan, before the next one.
    assert [(h, p["dry_run"], p.get("fingerprint")) for h, p in switch_hub.posts] == [
        ("stoat", True, None), ("stoat", False, "plan-stoat"), ("marten", True, None), ("marten", False, "plan-marten")]
    assert all(p["to"] == "codex" for _, p in switch_hub.posts)
    # Who is acting, so the hub can check the caller may switch each agent.
    assert all((p["tmux_pane"], p["pane_verified"], p["node"]) == ("%1", True, "laptop")
               for _, p in switch_hub.posts)
    out = capsys.readouterr()
    assert "stoat: now codex (session session-stoat)" in out.out
    assert "marten: now codex (session session-marten)" in out.out


def test_one_line_per_agent_names_the_session(switch_hub, capsys):
    assert run("stoat", apply=True) == 0
    assert capsys.readouterr().out.strip() == "stoat: now codex (session session-stoat)"


def test_a_dry_run_keeps_printing_the_plan(switch_hub, capsys):
    assert run("stoat", "marten") == 0
    assert [h for h, _ in switch_hub.posts] == ["stoat", "marten"]
    assert all(p["dry_run"] is True for _, p in switch_hub.posts)
    out = capsys.readouterr().out
    assert out.count('"plan"') == 2 and '"applied": false' in out


def test_an_unknown_handle_switches_nothing(switch_hub, capsys):
    assert run("stoat", "nobody", apply=True) == 2
    assert switch_hub.posts == []
    assert "unknown agent(s): nobody" in capsys.readouterr().err


def test_a_failure_does_not_stop_the_rest_and_exits_one(switch_hub, capsys):
    switch_hub.failing.add("stoat")
    assert run("stoat", "marten", apply=True) == 1
    assert [h for h, _ in switch_hub.posts] == ["stoat", "marten", "marten"]
    err = capsys.readouterr().err
    # switch reads its own failures: one line per agent, and no "buzz:" abort.
    assert "stoat: failed: otter is not running" in err and "buzz:" not in err


def test_team_switches_the_members_but_not_the_caller(switch_hub, capsys):
    assert run(team=True, apply=False) == 0
    # otter is the caller, so it is not part of --team; loner is on no team.
    assert [h for h, _ in switch_hub.posts] == ["stoat", "marten"]


def test_team_and_handles_add_up(switch_hub):
    assert run("loner", team=True, apply=False) == 0
    assert [h for h, _ in switch_hub.posts] == ["loner", "stoat", "marten"]


def test_the_caller_is_switched_last(switch_hub, capsys):
    assert run("marten", "otter", "stoat", apply=True) == 0
    assert [h for h, _ in switch_hub.applied()] == ["marten", "stoat", "otter"]
    err = capsys.readouterr().err
    assert "otter: switching last" in err


def test_the_model_and_budget_reach_every_agent(switch_hub):
    assert client.main(["switch", "stoat", "marten", "--to", "codex",
                        "--model", "gpt-6.1-sol", "--max-chars", "5000", "--force"]) == 0
    assert {(p["model"], p["max_chars"], p["force"]) for _, p in switch_hub.posts} == {
        ("gpt-6.1-sol", 5000, True),
    }


def test_unset_budget_options_are_left_out_for_older_hubs(switch_hub):
    # A hub from before per-target budgets takes max_chars only as an int
    # and forbids unknown fields.
    assert client.main(["switch", "stoat", "--to", "pi"]) == 0
    assert all("max_chars" not in p and "over_window" not in p for _, p in switch_hub.posts)


def test_over_window_is_sent_apart_from_force(switch_hub):
    assert client.main(["switch", "stoat", "--to", "pi", "--over-window"]) == 0
    assert [(p["over_window"], p["force"]) for _, p in switch_hub.posts] == [(True, False)]


def test_the_conversion_is_asked_for_and_stays_in_the_command_that_applies_the_plan(switch_hub, capsys):
    assert client.main(["switch", "stoat", "--to", "pi"]) == 0
    assert client.main(["switch", "stoat", "--to", "pi", "--convert"]) == 0
    assert [p.get("convert") for _, p in switch_hub.posts] == [None, True]
    said = capsys.readouterr().err.strip().splitlines()
    assert "--convert" not in said[0] and "--convert --apply --plan" in said[-1]


def test_an_applied_switch_says_the_agent_waits_and_why(switch_hub, fake_hub, capsys):
    answer = fake_hub.handler

    def with_note(method, path, kwargs):
        status, body = answer(method, path, kwargs)
        if "stoat" in path:
            body["plan"]["review_note"] = "1 image was left out"
        return status, body

    fake_hub.handler = with_note
    assert run("stoat", "marten", apply=True) == 0
    out = capsys.readouterr().out
    assert "stoat: waits for you before going on: 1 image was left out" in out and "marten: waits" not in out


def test_a_dry_run_prints_the_command_that_applies_exactly_its_plan(switch_hub, capsys):
    options = ["--model", "a b", "--max-chars", "5000", "--force", "--rewrite", "--over-window"]
    assert client.main(["switch", "stoat", "--to", "pi", *options]) == 0
    command = capsys.readouterr().err.split("exactly this plan: ")[1]
    assert client.main(shlex.split(command)[1:]) == 0
    seen, done = (p for _, p in switch_hub.posts)  # no other plan is made
    assert done == {**seen, "dry_run": False, "fingerprint": "plan-stoat"}


@pytest.mark.parametrize("argv", [["stoat"], ["stoat", "marten", "--apply"], ["--team", "--apply"]])
def test_a_plan_is_applied_to_one_agent(switch_hub, capsys, argv):
    assert client.main(["switch", *argv, "--to", "pi", "--plan", "x"]) == 2
    assert switch_hub.posts == [] and "--plan goes with --apply and one agent" in capsys.readouterr().err


def test_a_refused_plan_prints_why_and_exits_one(switch_hub, fake_hub, capsys):
    fake_hub.handler = lambda method, path, kwargs, answer=fake_hub.handler: (
        (409, {"detail": {"error": "stoat has another session now", "changed": True}})
        if method == "POST" and not kwargs["json"]["dry_run"] else answer(method, path, kwargs))
    assert run("stoat", apply=True) == 1
    out = capsys.readouterr()
    assert "stoat: failed: stoat has another session now" in out.err and "now codex" not in out.out


@pytest.mark.parametrize("plan", ["", "  "])
@pytest.mark.parametrize("handles", [["stoat"], ["stoat", "marten"]])
def test_an_empty_plan_switches_nothing(switch_hub, capsys, plan, handles):
    """serval: `--plan "$PLAN"` with PLAN unset made a new plan and applied it."""
    assert client.main(["switch", *handles, "--to", "pi", "--apply", "--plan", plan]) == 2
    assert switch_hub.posts == [] and "--plan is empty" in capsys.readouterr().err
