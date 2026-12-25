"""Pure tests for the harness spawn command builder."""

import pytest

from agent_swarm import harnesses, input_guard, tmux


CODEX_STARTUP = "codex -c check_for_update_on_startup=false -c notice.hide_rate_limit_model_nudge=true"


def test_each_harness_has_one_launch_and_no_permission_choice():
    # claude runs in auto mode, codex gets --yolo (its sandbox would block
    # the tmux socket and the agent-swarm API), and the default model passes
    # no model flag at all.
    assert harnesses.spawn_launch_command("claude") == "claude --permission-mode auto"
    assert harnesses.spawn_launch_command("codex") == f"{CODEX_STARTUP} --yolo"
    assert harnesses.spawn_launch_command("pi") == "pi"
    assert harnesses.spawn_launch_command("hermes") == "hermes --yolo --accept-hooks"


def test_known_model_appends_harness_flag(codex_catalog):
    assert (
        harnesses.spawn_launch_command("claude", "opus")
        == "claude --model opus --permission-mode auto"
    )
    assert (
        harnesses.spawn_launch_command("codex", "gpt-6-astra")
        == f"{CODEX_STARTUP} --model gpt-6-astra --yolo"
    )
    # hermes uses -m rather than --model.
    harnesses.HARNESSES["hermes"].models.append("_probe")
    try:
        assert (
            harnesses.spawn_launch_command("hermes", "_probe")
            == "hermes -m _probe --yolo --accept-hooks"
        )
    finally:
        harnesses.HARNESSES["hermes"].models.remove("_probe")


def test_pi_pattern_is_shell_quoted():
    # Leading ~ must be quoted so the shell does not tilde-expand it.
    cmd = harnesses.spawn_launch_command("pi", "~anthropic/claude-opus-latest")
    assert cmd == "pi --model '~anthropic/claude-opus-latest'"


def test_unknown_model_falls_back_to_bare_binary():
    assert harnesses.spawn_launch_command("claude", "not-a-real-model") == "claude --permission-mode auto"
    assert harnesses.spawn_launch_command("claude", "") == "claude --permission-mode auto"


def test_unspawnable_flavor_returns_none():
    assert harnesses.spawn_launch_command("generic") is None
    assert harnesses.spawn_launch_command("nonsense") is None


def test_spawn_options_shape(codex_catalog):
    opts = {o["flavor"]: o["models"] for o in harnesses.spawn_options()}
    assert set(opts) == {"claude", "codex", "pi", "agy", "hermes"}
    assert opts["claude"] == ["opus", "sonnet", "haiku", "fable"]
    # Codex's own picker list, in its priority order, hidden models left out.
    assert opts["codex"] == codex_catalog


def test_codex_models_without_a_cache_offer_only_the_default():
    assert harnesses.codex_models() == []
    assert harnesses.spawn_launch_command("codex", "gpt-6-astra") == f"{CODEX_STARTUP} --yolo"


def test_codex_models_survive_a_malformed_cache(codex_catalog, tmp_path):
    import os
    from pathlib import Path

    cache = Path(os.environ["CODEX_HOME"]) / "models_cache.json"
    for text in ("not json", "[]", '{"models": 3}', '{"models": [1]}'):
        cache.write_text(text)
        assert harnesses.codex_models() == []


def test_local_node_prefers_the_node_override(monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_NODE", "hub")
    assert tmux.local_node() == "hub"
    monkeypatch.delenv("AGENT_SWARM_NODE")
    monkeypatch.setattr(tmux.socket, "gethostname", lambda: "workstation.local")
    assert tmux.local_node() == "workstation"


def test_codex_spawn_skips_the_shared_daemon_when_codex_supports_it(monkeypatch):
    monkeypatch.setattr(harnesses, "harness_accepts", lambda binary, flag: (binary, flag) == ("codex", "--no-daemon"))
    assert harnesses.spawn_launch_command("codex").endswith(" --no-daemon")
    assert "--no-daemon" not in harnesses.spawn_launch_command("claude")


def test_codex_spawn_leaves_out_flags_an_older_codex_rejects():
    # The autouse fixture reports every optional flag as unsupported.
    assert "--no-daemon" not in harnesses.spawn_launch_command("codex")


def test_harness_accepts_probes_the_binary(monkeypatch):
    calls = []

    def fake_run(cmd, capture_output, text, timeout):
        calls.append(cmd)
        return type("R", (), {"returncode": 0 if "--new" in cmd[2] else 2})()

    monkeypatch.undo()  # drop the autouse stub; test the real probe
    monkeypatch.setenv("SHELL", "/bin/zsh")
    monkeypatch.setattr(tmux.subprocess, "run", fake_run)
    harnesses.harness_accepts.cache_clear()
    assert harnesses.harness_accepts("fakeharness", "--new") is True
    assert harnesses.harness_accepts("fakeharness", "--old") is False
    assert harnesses.harness_accepts("fakeharness", "--new") is True  # cached
    # Through the login shell, so the binary is found on the user's PATH even
    # when the server itself runs with launchd's bare one.
    assert calls == [
        ["/bin/zsh", "-lc", "fakeharness --new --help"],
        ["/bin/zsh", "-lc", "fakeharness --old --help"],
    ]
    harnesses.harness_accepts.cache_clear()


def _run_sequence(monkeypatch, outcomes):
    """Fake subprocess.run for tmux.paste and tmux.press: one outcome per
    tmux call, in order."""
    import subprocess

    calls = []
    outcomes = iter(outcomes)

    def run(cmd, **kw):
        calls.append(cmd[1])
        outcome = next(outcomes)
        if isinstance(outcome, Exception):
            raise outcome
        return subprocess.CompletedProcess(cmd, 0, "", "")

    monkeypatch.setattr(tmux.subprocess, "run", run)
    return calls


def test_paste_is_failed_only_while_nothing_reached_the_pane(monkeypatch):
    import subprocess

    calls = _run_sequence(monkeypatch, [subprocess.CalledProcessError(1, "tmux", stderr="no server")])
    assert tmux.paste("%1", "hi") == (False, "no server")
    assert calls == ["load-buffer"]
    calls = _run_sequence(monkeypatch, [None, subprocess.CalledProcessError(1, "tmux", stderr="can't find pane"), None])
    assert tmux.paste("%1", "hi") == (False, "can't find pane")
    assert calls == ["load-buffer", "paste-buffer", "delete-buffer"]


def test_paste_and_press_are_uncertain_once_input_may_have_landed(monkeypatch):
    import subprocess

    import pytest

    _run_sequence(monkeypatch, [None, subprocess.TimeoutExpired("tmux", 5)])
    with pytest.raises(tmux.Uncertain, match="paste did not report back"):
        tmux.paste("%1", "hi")
    _run_sequence(monkeypatch, [subprocess.TimeoutExpired("tmux", 5)])
    with pytest.raises(tmux.Uncertain, match="may have been pressed"):
        tmux.press("%1", "Enter")
    calls = _run_sequence(monkeypatch, [None, None])
    assert tmux.paste("%1", "hi") == (True, None)
    assert calls == ["load-buffer", "paste-buffer"]


def test_spawn_window_is_uncertain_when_tmux_does_not_report_back(monkeypatch):
    import subprocess

    import pytest

    outcomes = iter([
        subprocess.CompletedProcess([], 0, "", ""),  # has-session
        subprocess.CompletedProcess([], 0, "%7\tagents:3.0\t4242:1700000000\n", ""),  # new-window
        subprocess.TimeoutExpired("tmux", 5),  # send-keys
    ])
    monkeypatch.setattr(tmux.subprocess, "run", lambda cmd, **kw: _raise_or(next(outcomes)))
    with pytest.raises(tmux.Uncertain) as info:
        tmux.spawn_window(command="claude")
    # The window's identity comes from the creating command itself.
    assert info.value.created == tmux.Created("%7", "agents:3.0", "4242:1700000000")
    outcomes = iter([
        subprocess.CompletedProcess([], 0, "", ""),
        subprocess.CalledProcessError(1, "tmux", stderr="no space"),
    ])
    assert tmux.spawn_window(command="claude") == (None, "no space")


def _raise_or(outcome):
    if isinstance(outcome, Exception):
        raise outcome
    return outcome


def test_spawn_window_reports_the_pane_with_the_server_that_made_it(monkeypatch):
    import subprocess

    outcomes = iter([
        subprocess.CompletedProcess([], 0, "", ""),
        subprocess.CompletedProcess([], 0, "%8\tagents:4.0\t4242:1700000000\n", ""),
        subprocess.CompletedProcess([], 0, "", ""),
    ])
    monkeypatch.setattr(tmux.subprocess, "run", lambda cmd, **kw: _raise_or(next(outcomes)))
    assert tmux.spawn_window(command="claude") == (tmux.Created("%8", "agents:4.0", "4242:1700000000"), None)
    outcomes = iter([
        subprocess.CompletedProcess([], 0, "", ""),
        subprocess.CompletedProcess([], 0, "garbage\n", ""),
    ])
    assert tmux.spawn_window(command="claude") == (None, "tmux did not report the new pane")


def test_login_shell_falls_back_to_the_account_shell(monkeypatch):
    monkeypatch.delenv("SHELL", raising=False)  # launchd gives none
    assert harnesses.login_shell().startswith("/")


def test_spawn_window_starts_in_the_home_directory(monkeypatch):
    # A node under launchd runs in /, and tmux would start the window there.
    import subprocess
    from pathlib import Path

    calls = []
    outcomes = iter([
        subprocess.CompletedProcess([], 1, "", ""),  # has-session: no session yet
        subprocess.CompletedProcess([], 0, "%9\tagents:0.0\t4242:1700000000\n", ""),
        subprocess.CompletedProcess([], 0, "", ""),
        subprocess.CompletedProcess([], 0, "%10\tagents:1.0\t4242:1700000000\n", ""),
    ])
    def run(cmd, **kw):
        calls.append(cmd)
        return next(outcomes)
    monkeypatch.setattr(tmux.subprocess, "run", run)
    home = str(Path.home())
    tmux.spawn_window()
    tmux.spawn_window()
    created = [c for c in calls if c[1] in ("new-session", "new-window")]
    assert [c[1] for c in created] == ["new-session", "new-window"]
    assert all(c[c.index("-c") + 1] == home for c in created)


def test_spawn_window_starts_in_a_named_folder_and_refuses_a_missing_one(monkeypatch, tmp_path):
    import subprocess

    monkeypatch.setenv("HOME", str(tmp_path))
    (tmp_path / "agents").mkdir()
    calls = []
    outcomes = iter([
        subprocess.CompletedProcess([], 0, "", ""),  # has-session: the session exists
        subprocess.CompletedProcess([], 0, "%9\tagents:3.0\t4242:1700000000\n", ""),
    ])
    def run(cmd, **kw):
        calls.append(cmd)
        return next(outcomes)
    monkeypatch.setattr(tmux.subprocess, "run", run)
    tmux.spawn_window(cwd="~/agents")
    window = next(c for c in calls if c[1] == "new-window")
    assert window[window.index("-c") + 1] == str(tmp_path / "agents")
    calls.clear()
    assert tmux.spawn_window(cwd="~/gone") == (None, "start folder ~/gone does not exist")
    assert calls == []


def test_pi_offers_the_owners_shortlist():
    import json
    import os
    from pathlib import Path

    assert harnesses.HARNESSES["pi"].models == harnesses.PI_ALIASES
    home = Path(os.environ["PI_CODING_AGENT_DIR"])
    home.mkdir(parents=True)
    shortlist = ["openai-codex/gpt-6.1-sol", "openrouter/z-ai/glm-5.3", "local-llama//m/bonsai.gguf"]
    (home / "settings.json").write_text(json.dumps({"enabledModels": shortlist + [7, ""]}))
    opts = {o["flavor"]: o["models"] for o in harnesses.spawn_options()}
    assert opts["pi"] == shortlist
    assert harnesses.spawn_launch_command("pi", "openrouter/z-ai/glm-5.3") == "pi --model openrouter/z-ai/glm-5.3"
    # Not shortlisted: no model flag.
    assert harnesses.spawn_launch_command("pi", "~openai/gpt-latest") == "pi"
    for text in ("not json", "[]", '{"enabledModels": 3}', '{"enabledModels": []}'):
        (home / "settings.json").write_text(text)
        assert harnesses.HARNESSES["pi"].models == harnesses.PI_ALIASES


@pytest.fixture()
def scratch_tmux(monkeypatch, tmp_path):
    """A real tmux server of its own, so targets and buffers behave as tmux does."""
    import shutil
    import subprocess

    if not shutil.which("tmux"):
        pytest.skip("tmux is not installed")
    original = subprocess.run

    def named(argv, **kwargs):
        if argv[0] == "tmux":
            argv = ["tmux", "-L", "spawn", "-f", "/dev/null", *argv[1:]]
        return original(argv, **kwargs)

    monkeypatch.setattr(subprocess, "run", named)

    def run(*args):
        return named(["tmux", *args], capture_output=True, text=True, timeout=5)

    assert run("new-session", "-d", "-s", "agents-old", "-c", str(tmp_path)).returncode == 0
    yield run
    run("kill-server")


def test_spawn_window_does_not_use_a_session_whose_name_only_starts_the_same(scratch_tmux, tmp_path):
    """tmux matches a bare `-t agents` to a session named agents-old."""
    spawned, err = tmux.spawn_window(session="agents", cwd=str(tmp_path))
    assert err is None and spawned.label.startswith("agents:")
    assert scratch_tmux("list-windows", "-t", "=agents-old:", "-F", "x").stdout.count("x") == 1
    again, err = tmux.spawn_window(session="agents", cwd=str(tmp_path))
    assert err is None and again.label.startswith("agents:")
    assert scratch_tmux("list-windows", "-t", "=agents:", "-F", "x").stdout.count("x") == 2


def test_a_refused_paste_leaves_no_message_in_a_tmux_buffer(scratch_tmux):
    ok, err = tmux.paste("%999", "a private message")
    assert not ok and "can't find pane" in err
    assert scratch_tmux("list-buffers").stdout == ""


COMPOSER_SCRIPT = r"""
import sys, time
above, draft = sys.argv[1], sys.argv[2]
rule = "─" * 80
# The cursor stays at the end of the draft, as Claude Code leaves it.
sys.stdout.write(above + "\n\n" + rule + "\n❯\xa0" + draft + "\x1b7\n" + rule + "\x1b8")
sys.stdout.flush()
time.sleep(60)
"""


@pytest.mark.parametrize("above, draft, refused", [
    ("x" * 4, "", None),
    ("x" * 175, "", None),  # wraps over three rows above the box
    ("x" * 4, "y" * 175, "already holds text"),  # a draft that wraps inside the box
])
def test_the_input_check_reads_wrapped_rows_where_the_terminal_drew_them(scratch_tmux, tmp_path, above, draft, refused):
    import sys
    import time

    claude = tmp_path / "claude"
    claude.symlink_to(sys.executable)
    script = tmp_path / "composer.py"
    script.write_text(COMPOSER_SCRIPT)
    assert scratch_tmux("new-session", "-d", "-s", "w", "-x", "80", "-y", "14",
                        str(claude), str(script), above, draft).returncode == 0
    pane = scratch_tmux("display-message", "-p", "-t", "=w:", "#{pane_id}").stdout.strip()
    deadline = time.monotonic() + 10
    view = None
    while time.monotonic() < deadline:
        view, err = tmux.look(pane)
        if view and view.stable and view.foreground == "claude" and any(r.startswith("❯") for r in view.rows):
            break
        time.sleep(0.1)
    assert view is not None and view.stable and len(view.rows) == 14
    why = input_guard.refusal(view, "claude", "command")
    if refused is None:
        assert why is None, (why, view.cursor, view.rows)
    else:
        assert why is not None and refused in why, (why, view.cursor, view.rows)
