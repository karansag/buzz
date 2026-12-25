from __future__ import annotations

from argparse import Namespace
from types import SimpleNamespace

import httpx
import pytest

from agent_swarm import client, config, harnesses, tmux


def test_unregister_defaults_to_current_pane(monkeypatch, fake_hub):
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: None)
    monkeypatch.setattr(client, "current_pane", lambda: "marin:1.2")
    monkeypatch.setattr(
        client, "whoami_lookup", lambda who: {"user_id": "marten" if who["pane"] == "marin:1.2" else None}
    )
    monkeypatch.setattr(client, "base_url", lambda: "http://localhost:8765")
    fake_hub.handler = lambda method, path, kwargs: (200, {"ok": True})
    assert client.main(["unregister"]) == 0
    assert [(m, p, k["timeout"]) for m, p, k in fake_hub.calls] == [("DELETE", "/recipients/marten", 60)]


def test_unregister_explicit_handle_propagates_failure(monkeypatch, fake_hub, capsys):
    monkeypatch.setattr(client, "current_pane", lambda: None)
    fake_hub.handler = lambda method, path, kwargs: (404, {"detail": "not registered"})
    assert client.main(["unregister", "--user", "marten"]) == 1
    assert [(m, p) for m, p, _ in fake_hub.calls] == [("DELETE", "/recipients/marten")]
    assert capsys.readouterr().err == "buzz: not registered (HTTP 404)\n"


def test_unregister_without_identity_does_not_delete(monkeypatch, capsys):
    monkeypatch.setattr(client, "current_pane", lambda: None)
    assert client.main(["unregister"]) == 2
    assert "pass --user HANDLE" in capsys.readouterr().err


def test_current_pane_targets_tmux_pane_env(monkeypatch):
    calls = []

    def fake_run(cmd, capture_output, text, check, timeout):
        calls.append(cmd)
        return SimpleNamespace(stdout="%177\n")

    monkeypatch.setenv("TMUX_PANE", "%177")
    monkeypatch.setattr(tmux.subprocess, "run", fake_run)

    # The stable pane id, not the positional session:window.pane.
    assert tmux.current_pane() == "%177"
    assert calls == [
        ["tmux", "display-message", "-p", "-t", "%177", "#{pane_id}"]
    ]


def test_current_pane_without_tmux_pane_env_uses_tmux_current_target(monkeypatch):
    calls = []

    def fake_run(cmd, capture_output, text, check, timeout):
        calls.append(cmd)
        return SimpleNamespace(stdout="%5\n")

    monkeypatch.delenv("TMUX_PANE", raising=False)
    monkeypatch.setattr(tmux.subprocess, "run", fake_run)

    assert tmux.current_pane() == "%5"
    assert calls == [["tmux", "display-message", "-p", "#{pane_id}"]]


def test_flavor_defaults_cover_pi_and_hermes():
    assert harnesses.submit_key_for_flavor("pi") == "Enter"
    assert harnesses.submit_key_for_flavor("hermes") == "C-m"
    assert harnesses.infer_flavor("pi") == "pi"
    assert harnesses.infer_flavor("pi-coding-agent") == "pi"
    assert harnesses.infer_flavor("hermes-agent") == "hermes"
    assert harnesses.infer_flavor("github-copilot/gpt-5.5") == "generic"


def test_cmd_register_uses_detected_current_pane(monkeypatch, capsys, fake_hub):
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane: None)
    fake_hub.handler = lambda method, path, kwargs: (200, '{"ok": true}')
    monkeypatch.setattr(client, "current_pane", lambda: "session-a:9.0")
    monkeypatch.setenv("AGENT_SWARM_NODE", "testbox")

    args = Namespace(
        pane=None,
        name=None,
        agent_id=None,
        model=None,
        flavor=None,
        instructions=None,
        message_prefix=None,
        submit_key=None,
    )

    assert client.cmd_register(args) == 0
    # The node travels with every registration and is stored on the row.
    (method, path, kwargs), = fake_hub.calls
    assert (method, path) == ("POST", "/register")
    assert kwargs["json"] == {"tmux_pane": "session-a:9.0", "node": "testbox"}
    assert capsys.readouterr().out == '{"ok": true}\n'


def test_cmd_task_update_records_worktree(monkeypatch, capsys, fake_hub):
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane: None)
    fake_hub.handler = lambda method, path, kwargs: (200, '{"ok": true}')
    monkeypatch.setattr(client, "current_pane", lambda: "%3")
    monkeypatch.setattr(client, "local_node", lambda: "testbox")
    args = Namespace(
        id=7,
        status="picked_up",
        assignee=None,
        worktree="/tmp/repo-task-7",
        depends_on=None,
        note=None,
    )

    assert client.cmd_task_update(args) == 0
    (method, path, kwargs), = fake_hub.calls
    assert (method, path) == ("PATCH", "/tasks/7")
    # A path only means something on the machine it is on, and the update is
    # signed by the pane it came from.
    assert kwargs["json"] == {
        "status": "picked_up",
        "worktree": "/tmp/repo-task-7",
        "worktree_node": "testbox",
        "tmux_pane": "%3",
        "node": "testbox",
    }
    assert capsys.readouterr().out == '{"ok": true}\n'


def test_cmd_task_create_files_task(monkeypatch, capsys, fake_hub):
    fake_hub.handler = lambda method, path, kwargs: (200, '{"ok": true, "task": {"id": 8}}')
    monkeypatch.setattr(client, "current_pane", lambda: None)  # outside tmux: no acting pane
    args = Namespace(
        title="Investigate flaky build",
        description="CI failed twice",
        assignee="stoat",
        depends_on="3,5",
    )

    assert client.cmd_task_create(args) == 0
    (method, path, kwargs), = fake_hub.calls
    assert (method, path) == ("POST", "/tasks")
    assert kwargs["json"] == {
        "title": "Investigate flaky build",
        "description": "CI failed twice",
        "assignee": "stoat",
        "depends_on": [3, 5],
    }
    assert capsys.readouterr().out == '{"ok": true, "task": {"id": 8}}\n'


def test_cmd_register_sends_requested_name(monkeypatch, capsys, fake_hub):
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane: None)
    monkeypatch.setattr(client, "current_pane", lambda: "session-a:9.0")
    monkeypatch.setenv("AGENT_SWARM_NODE", "testbox")

    args = Namespace(
        pane=None,
        name="jax",
        agent_id=None,
        model=None,
        flavor=None,
        instructions=None,
        message_prefix=None,
        submit_key=None,
    )

    assert client.cmd_register(args) == 0
    assert fake_hub.calls[0][2]["json"] == {
        "tmux_pane": "session-a:9.0",
        "node": "testbox",
        "requested_user": "jax",
    }
    capsys.readouterr()


def test_pane_table_reads_every_pane(monkeypatch):
    def fake_run(cmd, capture_output, text, check, timeout):
        return SimpleNamespace(stdout=(
            "%1\ta:0.0\tclaude\tt\n%2\ta:0.1\tbash\tt\n%3\tb:2.0\tnode\tt\n%4\tc:0.0\tzsh\tt\n"
        ))

    monkeypatch.setattr(tmux.subprocess, "run", fake_run)
    assert tmux.pane_table()["%3"] == {"label": "b:2.0", "command": "node", "title": "t", "cwd": ""}


def test_offline_reason_distinguishes_gone_from_shell():
    existing, live = {"a:0.0", "a:0.1"}, {"a:0.0"}
    assert tmux.offline_reason("a:0.0", existing, live) is None
    assert "bare shell" in tmux.offline_reason("a:0.1", existing, live)
    assert "no longer exists" in tmux.offline_reason("z:9.9", existing, live)


def test_base_url_comes_from_the_environment(monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_URL", "http://new.example:8765")
    assert client.base_url() == "http://new.example:8765"


def test_cmd_task_update_forwards_the_closing_note(monkeypatch, capsys, fake_hub):
    monkeypatch.setattr(client, "current_pane", lambda: None)  # outside tmux: no acting pane
    args = Namespace(
        id=42,
        status="done",
        assignee=None,
        worktree=None,
        depends_on=None,
        note="Run the suite; see tests/test_server.py.",
    )

    assert client.cmd_task_update(args) == 0
    assert fake_hub.calls[0][:2] == ("PATCH", "/tasks/42")
    assert fake_hub.calls[0][2]["json"] == {
        "status": "done",
        "note": "Run the suite; see tests/test_server.py.",
    }
    capsys.readouterr()


@pytest.mark.parametrize(
    "title, summary",
    [
        ("✳ PR 9130 review", "PR 9130 review"),
        ("⠐ Naming variety", "Naming variety"),
        ("Summarize open pull requests | marin", "Summarize open pull requests"),
        ("✳ Claude Code", None),
        ("", None),
    ],
)
def test_title_summary_reads_harness_titles(title, summary):
    assert tmux.title_summary(title) == summary


def test_title_summary_ignores_the_default_host_title():
    assert tmux.title_summary(tmux.socket.gethostname()) is None


def _fake_tree(monkeypatch, pane_pid, parents):
    """A fake process table: `parents` maps pid -> ppid."""
    monkeypatch.setattr(tmux, "_tmux_out", lambda *a, **k: f"{pane_pid}\n")
    ps_out = "".join(f"{pid} {ppid}\n" for pid, ppid in parents.items())
    monkeypatch.setattr(
        tmux.subprocess, "run",
        lambda cmd, **k: SimpleNamespace(stdout=ps_out, returncode=0),
    )


def test_a_process_under_the_pane_is_in_it(monkeypatch):
    _fake_tree(monkeypatch, pane_pid=100, parents={300: 200, 200: 100, 100: 1})
    assert tmux.process_in_pane("%5", pid=300) is True


def test_a_shared_daemon_is_not_in_the_pane_its_env_names(monkeypatch):
    # The Codex daemon hangs off launchd, not off the pane that started it.
    _fake_tree(monkeypatch, pane_pid=100, parents={400: 390, 390: 1, 100: 1})
    assert tmux.process_in_pane("%5", pid=400) is False


def test_process_in_pane_is_unknown_without_tmux(monkeypatch):
    monkeypatch.setattr(tmux, "_tmux_out", lambda *a, **k: None)
    assert tmux.process_in_pane("%5", pid=1) is None


@pytest.fixture
def fake_server(monkeypatch, fake_hub):
    """Stub /whoami (answering `fake_server.answer`) and every POST; GET
    params and POST bodies are recorded in `get` and `post`."""
    server = SimpleNamespace(answer={}, get=[], post=[])

    def handler(method, path, kwargs):
        if method == "GET":
            assert path == "/whoami"
            server.get.append(kwargs["params"])
            return 200, server.answer
        server.post.append(kwargs["json"])
        return 200, {"ok": True}

    fake_hub.handler = handler
    monkeypatch.setattr(client, "local_node", lambda: "laptop")
    return server


def test_harness_session_comes_from_the_environment(monkeypatch):
    assert client.harness_session() == (None, None)
    monkeypatch.setenv("CODEX_THREAD_ID", "codex-thread")
    assert client.harness_session()[1] == "codex-thread"
    monkeypatch.delenv("CODEX_THREAD_ID")
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "claude-session")
    assert client.harness_session()[1] == "claude-session"


def test_pi_reports_its_session_so_it_can_be_resumed(monkeypatch):
    # Pi exports PI_SESSION_ID; without it a Pi agent registered with no session
    # id and could not be resumed or handed to another harness.
    monkeypatch.setenv("PI_SESSION_ID", "01a1c7e7-ff1d-779b-a95f-21b72e4789c0")
    assert client.harness_session() == ("pi", "01a1c7e7-ff1d-779b-a95f-21b72e4789c0")


def test_with_both_ids_set_the_nearest_harness_wins(monkeypatch):
    # A Codex agent that launched `claude -p`: inside it, Claude is the caller.
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "claude-session")
    monkeypatch.setenv("CODEX_THREAD_ID", "codex-thread")
    monkeypatch.setattr(tmux, "ancestors", lambda pid=None: [
        (3, "/bin/zsh -c x"), (2, "claude -p hi"), (1, "codex --no-daemon --yolo"),
    ])
    assert client.harness_session()[1] == "claude-session"
    monkeypatch.setattr(tmux, "ancestors", lambda pid=None: [
        (3, "/bin/zsh -c x"), (2, "codex exec hi"), (1, "/Users/k/.local/share/claude/versions/2.1.280"),
    ])
    assert client.harness_session()[1] == "codex-thread"


def test_attached_command_sends_its_session_and_verified_pane(monkeypatch, fake_server):
    # A harness whose commands run inside its own pane.
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "sess-a")
    monkeypatch.setattr(client, "current_pane", lambda: "%5")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: True)
    fake_server.answer = {"user_id": "otter", "identified_by": "session"}
    assert client.main(["send", "--to", "owner", "--message", "hi"]) == 0
    assert fake_server.get[0] == {"node": "laptop", "tmux_pane": "%5", "agent_id": "sess-a", "pane_verified": True,
                               "pane_in_tree": True, "harness": "claude"}
    assert fake_server.post[0]["agent_id"] == "sess-a" and fake_server.post[0]["pane_verified"] is True
    # Inside its own pane: the hub may move the registration to this session.
    assert fake_server.post[0]["pane_in_tree"] is True and fake_server.post[0]["harness"] == "claude"


def test_daemon_command_sends_by_session_without_a_pane(monkeypatch, capsys, fake_server):
    # A Claude Code background host or Codex app-server: no TMUX_PANE, so the
    # pane is tmux's active-pane guess and unverified. The session id decides.
    monkeypatch.delenv("TMUX_PANE", raising=False)
    monkeypatch.setenv("CODEX_THREAD_ID", "thread-b")
    monkeypatch.setattr(client, "current_pane", lambda: "%49")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: False)
    fake_server.answer = {"user_id": "stoat", "identified_by": "session"}
    assert client.main(["send", "--to", "owner", "--message", "hi"]) == 0
    assert fake_server.post[0]["agent_id"] == "thread-b" and fake_server.post[0]["pane_verified"] is False
    assert "pane_in_tree" not in fake_server.post[0]


def test_daemon_command_with_an_unregistered_session_is_refused(monkeypatch, capsys, fake_server):
    monkeypatch.setenv("CODEX_THREAD_ID", "thread-unknown")
    monkeypatch.setattr(client, "current_pane", lambda: "%98")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: False)
    fake_server.answer = {"user_id": None, "detail": "this session is not registered"}
    assert client.main(["send", "--to", "owner", "--message", "hi"]) == 2
    assert fake_server.post == []  # nothing sent as the agent in %98
    assert "not registered" in capsys.readouterr().err


def test_without_a_session_id_a_borrowed_pane_is_refused(monkeypatch, capsys, fake_server):
    monkeypatch.setenv("TMUX_PANE", "%98")
    monkeypatch.setattr(client, "current_pane", lambda: "%98")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: False)
    fake_server.answer = {"user_id": None, "detail": "x"}
    assert client.main(["send", "--to", "owner", "--message", "hi"]) == 2
    assert fake_server.post == []
    assert "not running inside tmux pane %98" in capsys.readouterr().err


def test_register_refuses_a_pane_the_caller_is_not_in(monkeypatch, capsys, fake_server):
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "sess-c")
    monkeypatch.setattr(client, "current_pane", lambda: "%49")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: False)
    assert client.main(["register", "--name", "explainer"]) == 2
    assert fake_server.post == []
    assert "--pane" in capsys.readouterr().err


def test_register_with_an_explicit_pane_binds_it_and_the_session(monkeypatch, fake_server):
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "sess-c")
    monkeypatch.setattr(client, "current_pane", lambda: "%49")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: False)
    assert client.main(["register", "--name", "explainer", "--pane", "%64"]) == 0
    assert fake_server.post[0]["tmux_pane"] == "%64" and fake_server.post[0]["agent_id"] == "sess-c"


def test_explicit_agent_id_beats_the_environment(monkeypatch, fake_server):
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "from-env")
    monkeypatch.setattr(client, "current_pane", lambda: "%5")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: True)
    assert client.main(["register", "--agent-id", "explicit"]) == 0
    assert fake_server.post[0]["agent_id"] == "explicit"


def test_whoami_lookup_asks_the_server_for_this_pane_on_this_node(monkeypatch, fake_hub):
    # Matching the pane id alone would confuse this pane with one of the same
    # id on another machine, so the CLI hands the full address to the server.
    monkeypatch.setattr(client, "base_url", lambda: "http://localhost:8765")
    monkeypatch.setattr(client, "local_node", lambda: "laptop")
    fake_hub.handler = lambda method, path, kwargs: (200, {"user_id": "laptop-agent"})
    who = {"pane": "%1", "agent_id": None, "pane_verified": True, "pane_in_tree": True, "harness": None}
    assert client.whoami_lookup(who)["user_id"] == "laptop-agent"
    (method, path, kwargs), = fake_hub.calls
    assert (method, path) == ("GET", "/whoami")
    assert kwargs["params"] == {"tmux_pane": "%1", "node": "laptop", "pane_verified": True, "pane_in_tree": True}
    # A hub that refuses the lookup is an error, not an unregistered caller.
    fake_hub.handler = lambda method, path, kwargs: (500, "boom")
    with pytest.raises(client.HubError, match=r"boom \(HTTP 500\)"):
        client.whoami_lookup(who)


def test_settings_come_from_env_then_file_then_defaults(monkeypatch, tmp_path):
    from agent_swarm import config

    monkeypatch.setenv("AGENT_SWARM_CONFIG", str(tmp_path / "node.toml"))
    monkeypatch.setattr(config.socket, "gethostname", lambda: "laptop.local")
    assert config.load() == config.Settings("http://127.0.0.1:8765", None, "laptop")
    path = config.write("http://workstation:8765/", "s3cret", "macbook")
    assert oct(path.stat().st_mode & 0o777) == "0o600"
    assert config.load() == config.Settings("http://workstation:8765", "s3cret", "macbook")
    assert client.base_url() == "http://workstation:8765"
    assert client._headers() == {"Authorization": "Bearer s3cret"}
    assert tmux.local_node() == "macbook"
    monkeypatch.setenv("AGENT_SWARM_URL", "http://other:1")
    monkeypatch.setenv("AGENT_SWARM_NODE", "override")
    assert config.load().hub == "http://other:1" and config.load().node == "override"


def test_join_writes_settings_and_checks_the_hub(monkeypatch, tmp_path, capsys, fake_hub):
    from agent_swarm import config

    monkeypatch.setenv("AGENT_SWARM_CONFIG", str(tmp_path / "node.toml"))
    fake_hub.handler = lambda method, path, kwargs: (200, {"kind": "node", "node": "macbook"})
    assert client.main(["join", "http://hub:8765", "--token", "tok", "--node", "macbook"]) == 0
    headers = {path: kwargs["headers"] for _, path, kwargs in fake_hub.calls}
    assert headers["/nodes/me"] == {"Authorization": "Bearer tok"}
    assert config.load() == config.Settings("http://hub:8765", "tok", "macbook")
    assert '"hub_reachable": true' in capsys.readouterr().out


def test_node_token_asks_the_hub_and_prints_the_join_command(monkeypatch, capsys, fake_hub):
    monkeypatch.setattr(client, "base_url", lambda: "http://hub:8765")
    fake_hub.handler = lambda method, path, kwargs: (200, {"ok": True, "name": "macbook", "token": "tok"})
    assert client.main(["node-token", "macbook"]) == 0
    assert [(m, p) for m, p, _ in fake_hub.calls] == [("POST", "/nodes/macbook/token")]
    out, err = capsys.readouterr()
    assert '"token": "tok"' in out
    assert "buzz join http://hub:8765 --token tok --node macbook" in err


def test_node_token_guesses_a_reachable_hub_address_for_a_loopback_hub(monkeypatch, capsys, fake_hub):
    from agent_swarm import config

    monkeypatch.setattr(client, "base_url", lambda: "http://127.0.0.1:8765")
    monkeypatch.setattr(config.socket, "gethostname", lambda: "workstation.local")
    fake_hub.handler = lambda method, path, kwargs: (200, {"ok": True, "name": "macbook", "token": "t k"})
    assert client.main(["node-token", "macbook"]) == 0
    err = capsys.readouterr().err
    assert "buzz join http://workstation:8765 --token 't k' --node macbook" in err
    assert "guessed" in err


def test_join_verifies_the_token_names_this_node(monkeypatch, tmp_path, capsys, fake_hub):
    from agent_swarm import config

    monkeypatch.setenv("AGENT_SWARM_CONFIG", str(tmp_path / "node.toml"))
    answers = {"/health": (200, {"ok": True})}
    fake_hub.handler = lambda method, path, kwargs: answers[path]
    answers["/nodes/me"] = (401, {"detail": "bad token"})
    assert client.main(["join", "http://hub:8765", "--token", "bad", "--node", "macbook"]) == 1
    assert "rejected the token" in capsys.readouterr().err
    answers["/nodes/me"] = (200, {"kind": "node", "node": "laptop"})
    assert client.main(["join", "http://hub:8765", "--token", "tok", "--node", "macbook"]) == 1
    assert "belongs to node 'laptop'" in capsys.readouterr().err
    answers["/nodes/me"] = (200, {"kind": "node", "node": "macbook"})
    assert client.main(["join", "http://hub:8765", "--token", "tok", "--node", "macbook"]) == 0
    assert '"enrolled": true' in capsys.readouterr().out
    assert config.load() == config.Settings("http://hub:8765", "tok", "macbook")


def test_a_hostname_derived_node_name_is_remembered(monkeypatch):
    # macOS renames the host with the network; agents must keep one node name.
    monkeypatch.setattr(config.socket, "gethostname", lambda: "Karans-MBP.local")
    assert config.load().node == "karans-mbp"
    monkeypatch.setattr(config.socket, "gethostname", lambda: "Karans-MacBook-Pro.local")
    assert config.load().node == "karans-mbp"
    assert 'node = "karans-mbp"' in config.config_path().read_text()


def test_remembering_the_name_keeps_the_file_and_ignores_env_overrides(monkeypatch):
    config.config_path().write_text('hub = "http://hub.example:8765"\ntoken = "t0k"\n')
    monkeypatch.setenv("AGENT_SWARM_URL", "http://override.example:9")
    monkeypatch.setattr(config.socket, "gethostname", lambda: "box")
    assert config.load().node == "box"
    saved = config.config_path().read_text()
    assert 'hub = "http://hub.example:8765"' in saved and 'token = "t0k"' in saved
    assert "override" not in saved


def test_an_explicit_node_name_is_not_written(monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_NODE", "pinned")
    assert config.load().node == "pinned"
    assert not config.config_path().exists()


def test_an_unwritable_settings_file_does_not_break_the_cli(monkeypatch, tmp_path):
    monkeypatch.setenv("AGENT_SWARM_CONFIG", str(tmp_path / "ro" / "node.toml"))
    (tmp_path / "ro").mkdir()
    (tmp_path / "ro").chmod(0o500)
    monkeypatch.setattr(config.socket, "gethostname", lambda: "box")
    try:
        assert config.load().node == "box"
    finally:
        (tmp_path / "ro").chmod(0o700)


def test_ambiguous_nested_sessions_are_an_error_not_a_guess(monkeypatch, capsys, fake_server):
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "claude-session")
    monkeypatch.setenv("CODEX_THREAD_ID", "codex-thread")
    monkeypatch.setattr(tmux, "ancestors", lambda pid=None: [(3, "/bin/zsh -c x"), (1, "launchd")])
    monkeypatch.setattr(client, "current_pane", lambda: "%5")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: True)
    fake_server.answer = {"user_id": "otter", "identified_by": "session"}
    assert client.main(["send", "--to", "owner", "--message", "hi"]) == 2
    assert fake_server.post == []
    assert "--agent-id" in capsys.readouterr().err
    # An explicit id bypasses detection.
    assert client.main(["register", "--agent-id", "chosen"]) == 0
    assert fake_server.post[-1]["agent_id"] == "chosen"


def test_task_commands_keep_unverified_identity_for_server_refusal(monkeypatch):
    # Not in the pane and no session: crediting tmux's active agent would be wrong.
    monkeypatch.setattr(client, "current_pane", lambda: "%49")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: False)
    assert client._acting_fields()["pane_verified"] is False
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "sess-x")
    fields = client._acting_fields()
    assert fields["agent_id"] == "sess-x" and fields["pane_verified"] is False


def test_process_in_pane_refuses_a_dead_pane_on_a_reachable_server(monkeypatch):
    monkeypatch.setattr(tmux, "_tmux_out", lambda *args: None)
    monkeypatch.setattr(tmux, "server_id", lambda: "running-server")
    assert tmux.process_in_pane("%115") is False


def test_harness_of_names_each_harness_process():
    assert harnesses.of_command("claude --permission-mode bypassPermissions") == "claude"
    assert harnesses.of_command("/home/k/.local/share/claude/versions/2.1.280") == "claude"
    assert harnesses.of_command(
        "/n/lib/node_modules/@openai/codex/node_modules/@openai/codex-linux-x64/vendor/x/bin/codex --yolo"
    ) == "codex"
    assert harnesses.of_command("pi") == "pi"
    assert harnesses.of_command("node /n/bin/pip install x") is None
    assert harnesses.of_command("/bin/bash -c buzz register") is None


def _register_under(monkeypatch, *ancestry):
    monkeypatch.setattr(tmux, "pane_process", lambda pane: None)
    monkeypatch.setattr(tmux, "ancestors", lambda pid=None: [(9, "/bin/bash -c x"), *enumerate(ancestry)])
    monkeypatch.setattr(client, "current_pane", lambda: "%5")
    monkeypatch.setattr(tmux, "process_in_pane", lambda pane, pid=None: True)


def test_register_takes_flavor_and_model_from_pi(monkeypatch, fake_server):
    monkeypatch.setenv("PI_MODEL", "gpt-6.1-sol")
    _register_under(monkeypatch, "pi", "tmux")
    assert client.main(["register"]) == 0
    assert fake_server.post[0]["flavor"] == "pi" and fake_server.post[0]["model"] == "gpt-6.1-sol"


def test_register_takes_codex_model_from_its_config(monkeypatch, tmp_path, fake_server):
    home = tmp_path / "codex"
    home.mkdir()
    (home / "config.toml").write_text('model = "gpt-6-sol"\n\n[profiles.x]\nmodel = "other"\n')
    monkeypatch.setenv("CODEX_HOME", str(home))
    _register_under(monkeypatch, "/x/codex/bin/codex --yolo")
    assert client.main(["register"]) == 0
    assert fake_server.post[0]["flavor"] == "codex" and fake_server.post[0]["model"] == "gpt-6-sol"


def test_register_under_pi_inside_claude_is_pi(monkeypatch, fake_server):
    # A pi started from a Claude Code pane: the nearest harness is the caller.
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "outer-claude")
    _register_under(monkeypatch, "pi", "claude --model opus")
    assert client.main(["register", "--model", "x-1"]) == 0
    assert fake_server.post[0]["flavor"] == "pi" and fake_server.post[0]["model"] == "x-1"


def test_register_flag_beats_detection_and_claude_sends_no_guessed_model(monkeypatch, fake_server):
    _register_under(monkeypatch, "claude")
    assert client.main(["register"]) == 0
    assert fake_server.post[0]["flavor"] == "claude" and "model" not in fake_server.post[0]
    assert client.main(["register", "--flavor", "hermes"]) == 0
    assert fake_server.post[1]["flavor"] == "hermes"


def test_send_passes_reply_reference(monkeypatch, fake_server):
    monkeypatch.setattr(client, 'caller', lambda pane=None: {'pane':'%1'})
    monkeypatch.setattr(client, '_identify_or_explain', lambda who: True)
    monkeypatch.setattr(client, '_identity_payload', lambda who: {'tmux_pane':'%1'})
    assert client.main(['send','--to','owner','--message','answer','--reply-to','42']) == 0
    assert fake_server.post[0]['reply_to'] == 42
    assert fake_server.post[0]['content'] == 'answer'


def _as_agent(monkeypatch):
    monkeypatch.setattr(client, 'caller', lambda pane=None: {'pane': '%1'})
    monkeypatch.setattr(client, '_identify_or_explain', lambda who: True)
    monkeypatch.setattr(client, '_identity_payload', lambda who: {'tmux_pane': '%1'})


def test_send_attach_uploads_each_file_then_sends_the_names(monkeypatch, fake_hub, tmp_path):
    _as_agent(monkeypatch)
    files = [tmp_path / "a b.png", tmp_path / "notes.txt"]
    for i, f in enumerate(files):
        f.write_bytes(bytes([i]) * 4)

    def handler(method, path, kwargs):
        if path == "/attachments":
            return 200, {"name": f"{len(kwargs['content']):064x}-{kwargs['headers']['x-attachment-filename']}"}
        return 200, {"ok": True}

    fake_hub.handler = handler
    assert client.main(['send', '--to', 'owner', '--attach', str(files[0]), '--attach', str(files[1])]) == 0
    uploads = [c for c in fake_hub.calls if c[1] == "/attachments"]
    assert [c[2]['content'] for c in uploads] == [b"\0" * 4, b"\1" * 4]
    assert [c[2]['headers']['x-attachment-filename'] for c in uploads] == ["a%20b.png", "notes.txt"]
    sent = fake_hub.calls[-1]
    assert sent[1] == "/send"
    assert sent[2]['json']['content'] == ""
    assert sent[2]['json']['attachments'] == [f"{4:064x}-a%20b.png", f"{4:064x}-notes.txt"]


def test_send_attach_explains_that_node_machines_cannot_upload(monkeypatch, fake_hub, tmp_path, capsys):
    _as_agent(monkeypatch)
    image = tmp_path / "x.png"
    image.write_bytes(b"x")
    fake_hub.handler = lambda method, path, kwargs: (
        403, {"detail": {"error": "owner only", "detail": "a node token cannot do this"}})
    assert client.main(['send', '--to', 'owner', '--message', 'hi', '--attach', str(image)]) != 0
    assert "only on the hub machine" in capsys.readouterr().err
    assert [c[1] for c in fake_hub.calls] == ["/attachments"]


def test_send_needs_a_message_or_an_attachment(monkeypatch, fake_hub, tmp_path, capsys):
    _as_agent(monkeypatch)
    assert client.main(['send', '--to', 'owner']) != 0
    assert client.main(['send', '--to', 'owner', '--attach', str(tmp_path / 'missing.png')]) != 0
    assert "cannot read" in capsys.readouterr().err
    assert fake_hub.calls == []


def test_send_to_queen_asks_the_hub_to_resolve_the_team(monkeypatch, fake_server):
    monkeypatch.setattr(client, 'caller', lambda pane=None: {'pane':'%1'})
    monkeypatch.setattr(client, '_identify_or_explain', lambda who: True)
    monkeypatch.setattr(client, '_identity_payload', lambda who: {'tmux_pane':'%1'})
    assert client.main(['send','--to-queen','hive mind','--message','status?']) == 0
    assert fake_server.post[0]['recipient'] == 'queen:hive mind'
    with pytest.raises(SystemExit):
        client.main(['send','--to','x','--to-queen','y','--message','m'])
    with pytest.raises(SystemExit):
        client.main(['send','--message','m'])


def test_notify_sends_text_context_and_registered_identity(monkeypatch, fake_server):
    monkeypatch.setattr(client, 'caller', lambda pane=None: {'pane': '%1'})
    monkeypatch.setattr(client, '_identify_or_explain', lambda who: True)
    monkeypatch.setattr(client, '_identity_payload', lambda who: {'tmux_pane': '%1'})
    assert client.main(['notify', 'Fake job done', '--context', 'fake-job']) == 0
    assert fake_server.post[0] == {'tmux_pane': '%1', 'content': 'Fake job done', 'context': 'fake-job'}


def test_notify_reports_rate_limit_without_retrying(monkeypatch, capsys, fake_hub):
    monkeypatch.setattr(client, 'caller', lambda pane=None: {})
    monkeypatch.setattr(client, '_identify_or_explain', lambda who: True)
    monkeypatch.setattr(client, '_identity_payload', lambda who: {'agent_id': 'fake-session'})
    fake_hub.handler = lambda method, path, kwargs: (
        429, {'detail': 'notification limit reached; send a normal message instead'})
    assert client.main(['notify', 'Fake result']) == 1
    assert [(m, p) for m, p, _ in fake_hub.calls] == [('POST', '/notify')]
    out, err = capsys.readouterr()
    assert out == ''
    assert err == 'buzz: notification limit reached; send a normal message instead (HTTP 429)\n'


def test_a_hub_that_is_down_is_one_line_not_a_traceback(monkeypatch, capsys, fake_hub):
    monkeypatch.setattr(client, "base_url", lambda: "http://hub.test:8765")

    def down(method, path, kwargs):
        raise httpx.ConnectError("[Errno 111] Connection refused")

    fake_hub.handler = down
    assert client.main(["recipients"]) == 1
    out, err = capsys.readouterr()
    assert out == ""
    assert err.startswith("buzz: cannot reach the hub at http://hub.test:8765")
    assert err.count("\n") == 1 and "Traceback" not in err and "Connection refused" in err


def test_a_refusal_prints_the_hubs_reason_and_exits_one(monkeypatch, capsys, fake_hub):
    monkeypatch.setattr(client, 'caller', lambda pane=None: {'pane': '%1'})
    monkeypatch.setattr(client, '_identify_or_explain', lambda who: True)
    monkeypatch.setattr(client, '_identity_payload', lambda who: {'tmux_pane': '%1'})
    fake_hub.handler = lambda method, path, kwargs: (409, {"detail": {"error": "recipient offline"}})
    assert client.main(['send', '--to', 'stoat', '--message', 'hi']) == 1
    assert [(m, p) for m, p, _ in fake_hub.calls] == [('POST', '/send')]
    out, err = capsys.readouterr()
    assert out == ''
    assert err == 'buzz: recipient offline (HTTP 409)\n'


def test_a_command_that_reads_its_own_failures_still_gets_them(monkeypatch, capsys, fake_hub, tmp_path):
    # restore --from-hub asks for a 404 back: it means "no copy yet", not an error.
    monkeypatch.setattr(client, "local_node", lambda: "macbook")
    answers = {"/recipients": (200, {"recipients": [], "retired_sessions": []}),
               "/nodes/snapshot": (404, {"detail": "no snapshot"})}
    fake_hub.handler = lambda method, path, kwargs: answers[path]
    assert client.main(["restore", "--from-hub", "--dir", str(tmp_path)]) == 1
    assert [p for _, p, _ in fake_hub.calls] == ["/recipients", "/nodes/snapshot"]
    err = capsys.readouterr().err
    assert err == "the hub has no snapshot for this machine yet\n"


def test_switch_and_resume_send_who_is_acting(monkeypatch, capsys):
    monkeypatch.setattr(client, "current_pane", lambda: None)
    # The hub decides from the actor whether the caller may manage the
    # target (owner, its queen, or the swarm supervisor).
    sent = []

    def fake_request(method, path, **kwargs):
        if method == "GET":
            return httpx.Response(200, json={"recipients": [{"user_id": "vole"}, {"user_id": "heron"}]})
        sent.append((path, kwargs["json"]))
        body = ({"ok": True, "node": "linux", "pane_label": "agents:1.0", "cwd": "/w", "launch": "ok"}
                if path.endswith("/resume") else {"ok": True, "plan": {"to": "pi"}})
        return httpx.Response(200, json=body)

    monkeypatch.setattr(client, "hub_request", fake_request)
    monkeypatch.setattr(client, "whoami_lookup", lambda who: {"user_id": "heron"})
    monkeypatch.setattr(client, "_acting_fields", lambda: {"tmux_pane": "%5", "pane_verified": True})
    assert client.main(["switch", "vole", "--to", "pi", "--apply"]) == 0
    assert client.main(["resume", "vole"]) == 0
    assert [(p, b["tmux_pane"], b["pane_verified"]) for p, b in sent] == [
        ("/agents/vole/switch", "%5", True), ("/agents/vole/switch", "%5", True),
        ("/agents/vole/resume", "%5", True)]
    assert "vole: resumed on linux in agents:1.0 (/w)" in capsys.readouterr().out


@pytest.fixture
def mac_clock(monkeypatch):
    monkeypatch.setattr(client, "local_node", lambda: "macbook")
    monkeypatch.setattr(client, "caller", lambda pane=None: {
        "pane": "%1", "agent_id": "my-session", "pane_verified": True, "pane_in_tree": True,
    })
    seconds = [0]
    monkeypatch.setattr(client, "time", SimpleNamespace(
        monotonic=lambda: seconds[0], sleep=lambda s: seconds.__setitem__(0, seconds[0] + s)))
    return seconds


DISCONNECTED = {"detail": {"code": "node_disconnected", "node": "macbook",
                           "error": "macbook is not connected at the moment"}}


@pytest.mark.parametrize("args", [
    ["send", "--to", "owner", "--message", "report"],
    ["send", "--to", "owner", "--message", "reply", "--reply-to", "42"],
    ["board", "reply", "--team", "7", "42", "agreed"],
    ["task-create", "new"],
    ["task-update", "7", "--status", "picked_up"],
    ["task-comment", "7", "--message", "report"],
])
def test_disconnected_write_keeps_one_id_and_identity(args, mac_clock, fake_hub):
    def answer(method, path, kwargs):
        if path == "/whoami":
            return 200, {"user_id": "puffin"}
        return (503, DISCONNECTED) if mac_clock[0] < 40 else (200, {"ok": True, "id": 1})

    fake_hub.handler = answer
    assert client.main(args) == 0
    writes = [k for m, _, k in fake_hub.calls if m != "GET"]
    assert len(writes) > 1 and 40 <= mac_clock[0] <= 60
    key = writes[0]["headers"]["X-Buzz-Client-Id"]
    assert key and all(w["headers"]["X-Buzz-Client-Id"] == key for w in writes)
    assert all(w["json"] == writes[0]["json"] for w in writes)
    assert writes[0]["json"]["pane_in_tree"] and writes[0]["json"]["agent_id"] == "my-session"
    if args[0] == "board":
        assert writes[0]["json"]["client_id"] == key


def test_whoami_and_send_share_the_minute(mac_clock, fake_hub, capsys):
    def answer(method, path, kwargs):
        if path == "/whoami" and mac_clock[0] >= 36:
            return 200, {"user_id": "puffin"}
        return 503, DISCONNECTED

    fake_hub.handler = answer
    assert client.main(["send", "--to", "owner", "--message", "hi"]) == 1
    assert fake_hub.calls[-1][1] == "/send"
    assert 55 <= mac_clock[0] <= 60 and "NOT sent" in capsys.readouterr().err


@pytest.mark.parametrize("status, body", [
    (422, DISCONNECTED), (403, DISCONNECTED), (503, {"detail": "busy"}),
    (503, {"detail": {"code": "node_disconnected", "node": "another"}}),
])
def test_no_retry_on_other_refusals(status, body, mac_clock, fake_hub):
    fake_hub.handler = lambda *args: (status, body)
    assert client.main(["task-comment", "7", "--message", "news"]) == 1
    assert len(fake_hub.calls) == 1 and mac_clock[0] == 0


@pytest.mark.parametrize("args, paths", [
    (["send", "--to", "owner", "--message", "report"], ["/whoami", "/send"]),
    (["task-create", "new"], ["/tasks"]),
    (["task-update", "7", "--status", "picked_up"], ["/tasks/7"]),
    (["task-comment", "7", "--message", "news"], ["/tasks/7/comments"]),
])
def test_a_lost_write_answer_is_never_retried(args, paths, mac_clock, fake_hub, capsys):
    def answer(method, path, kwargs):
        if path == "/whoami":
            return 200, {"user_id": "puffin"}
        raise httpx.ReadTimeout("lost reply")

    fake_hub.handler = answer
    assert client.main(args) == 1
    assert [p for _, p, _ in fake_hub.calls] == paths
    err = capsys.readouterr().err
    assert "NOT sent" not in err and "may have been sent; check before you send it again" in err


def test_board_timeout_then_disconnect_does_not_claim_the_post_was_lost(mac_clock, fake_hub, capsys):
    def answer(method, path, kwargs):
        if len(fake_hub.calls) == 1:
            raise httpx.ReadTimeout("lost reply")
        return 503, DISCONNECTED

    fake_hub.handler = answer
    assert client.main(["board", "reply", "--team", "7", "42", "thanks"]) == 1
    err = capsys.readouterr().err
    assert "NOT sent" not in err and "check the board" in err


@pytest.mark.parametrize("args, local_timeout", [
    (["send", "--to", "owner", "--message", "x"], 10),
    (["task-create", "new"], 5),
    (["task-update", "7", "--status", "picked_up"], 5),
    (["task-comment", "7", "--message", "news"], 5),
])
@pytest.mark.parametrize("node_token", [True, False])
def test_only_node_writes_allow_time_for_the_hub_to_resolve_the_pane(
        args, local_timeout, node_token, mac_clock, fake_hub, monkeypatch, capsys):
    monkeypatch.setattr(client, "_headers", lambda: {"Authorization": "Bearer fake"} if node_token else {})
    limits = []

    def answer(method, path, kwargs):
        if path == "/whoami":
            assert kwargs["timeout"] == 5
            if mac_clock[0] < 7:
                return 503, DISCONNECTED
            return 200, {"user_id": "puffin"}
        limits.append(mac_clock[0] + kwargs["timeout"])
        assert kwargs["timeout"] == (23 if node_token else local_timeout)
        return 503, DISCONNECTED

    fake_hub.handler = answer
    assert client.main(args) == 1
    assert max(limits) <= 80 and 54 <= mac_clock[0] <= 60
    err = capsys.readouterr().err
    assert err.count("No answer yet, trying again") == 1 and "NOT sent" in err


@pytest.mark.parametrize("board", [True, False], ids=["stdin", "attachment"])
def test_a_slow_input_before_the_first_failure_does_not_use_the_retry_budget(
        board, mac_clock, fake_hub, monkeypatch, tmp_path):
    def read():
        mac_clock[0] += 61
        return "report"

    def answer(method, path, kwargs):
        if path == "/whoami":
            return 200, {"user_id": "puffin"}
        if path == "/recipients":
            return 200, {"recipients": [{"user_id": "puffin", "team_id": 7}]}
        if path == "/attachments":
            mac_clock[0] += 61
            return 200, {"name": "attached"}
        return 200, {"ok": True, "id": 42}

    fake_hub.handler = answer
    if board:
        monkeypatch.setattr(client.sys, "stdin", SimpleNamespace(read=read))
        assert client.main(["board", "post", "-"]) == 0
        expected = ["/whoami", "/recipients", "/teams/7/board"]
    else:
        file = tmp_path / "report"
        file.write_text("words")
        assert client.main(["send", "--to", "owner", "--attach", str(file)]) == 0
        expected = ["/whoami", "/attachments", "/send"]
    assert [path for _, path, _ in fake_hub.calls] == expected and mac_clock[0] == 61
