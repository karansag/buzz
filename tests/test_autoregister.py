"""`buzz autoregister`: registering from a harness startup hook."""

from __future__ import annotations

import io
import json
import os
import shlex
import shutil
import subprocess

import httpx
import pytest
from pathlib import Path
from types import SimpleNamespace

from agent_swarm import client, tmux

PANE_SHELL = 100


@pytest.fixture(autouse=True)
def _start_times(monkeypatch):
    """The made-up processes here start at ten times their pid."""
    monkeypatch.setattr(client.occupant, "_start", lambda pid: (f"{pid}0", 1.0))


def _tree(monkeypatch, *chain, pane_pid=PANE_SHELL):
    """This process's ancestry, nearest first, as (pid, command) pairs."""
    monkeypatch.setattr(tmux, "ancestors", lambda pid=None: [(9, "python agent-swarm"), (8, "/bin/sh -c x"), *chain])
    monkeypatch.setattr(tmux, "pane_process", lambda pane: pane_pid)


def test_harness_straight_in_its_pane_shell_is_its_own(monkeypatch):
    _tree(monkeypatch, (7, "claude --model opus"), (PANE_SHELL, "-zsh"), (1, "tmux"))
    assert client.own_pane_harness("%5") == ("claude", "")


def test_npm_codex_with_its_node_launcher_is_its_own(monkeypatch):
    _tree(monkeypatch, (7, "/n/lib/node_modules/@openai/codex/vendor/bin/codex --yolo --no-daemon"),
          (6, "node /n/bin/codex --yolo --no-daemon"), (PANE_SHELL, "bash"))
    assert client.own_pane_harness("%5") == ("codex", "")


def test_harness_launched_as_the_pane_process_is_its_own(monkeypatch):
    _tree(monkeypatch, (PANE_SHELL, "pi"), (1, "tmux"))
    assert client.own_pane_harness("%5") == ("pi", "")


def test_harness_inside_an_editor_is_not(monkeypatch):
    _tree(monkeypatch, (7, "claude"), (6, "/bin/bash"), (5, "emacs -nw"), (PANE_SHELL, "zsh"))
    harness, why = client.own_pane_harness("%5")
    assert harness is None and "emacs" in why


def test_harness_nested_in_another_agent_is_not(monkeypatch):
    # A codex started from a shell command of a codex agent shares its pane.
    _tree(monkeypatch, (7, "/x/codex/bin/codex --yolo"), (6, "/bin/bash -c codex"),
          (5, "/x/codex/bin/codex --yolo"), (PANE_SHELL, "zsh"))
    harness, why = client.own_pane_harness("%5")
    assert harness is None and "inside codex" in why


def test_one_shot_runs_are_not(monkeypatch):
    for command in ("claude -p hello", "claude --print x", "/x/codex/bin/codex exec hi",
                    "node /n/bin/codex exec hi", "/x/codex/bin/codex app-server --listen x"):
        _tree(monkeypatch, (7, command), (PANE_SHELL, "zsh"))
        harness, why = client.own_pane_harness("%5")
        assert harness is None and "not an interactive" in why, command


@pytest.mark.parametrize("command", [
    "codex -m gpt-6.1-sol exec hello",
    "codex --config model=gpt-6.1-sol --no-daemon exec hello",
    "codex --model=gpt-6.1-sol e hello",
    "codex -mgpt-6.1-sol review",
    "node /n/bin/codex --profile work app-server --listen x",
    "codex --future-option unknown exec hello",
])
def test_one_shot_global_options_cannot_hide_the_subcommand(monkeypatch, command):
    _tree(monkeypatch, (7, command), (PANE_SHELL, "zsh"))
    assert client.own_pane_harness("%5")[0] is None


@pytest.mark.parametrize("command", [
    "codex -m gpt-6.1-sol --no-daemon",
    "codex -c model=gpt-6.1-sol resume session-id",
    "node /n/bin/codex --model=gpt-6.1-sol fork session-id",
    "codex -- exec is part of my prompt",
    "codex --no-daemon explain exec",
])
def test_interactive_codex_options_resume_and_prompts_remain_allowed(monkeypatch, command):
    _tree(monkeypatch, (7, command), (PANE_SHELL, "zsh"))
    assert client.own_pane_harness("%5") == ("codex", "")


def test_harness_outside_this_pane_is_not(monkeypatch):
    # A stale TMUX_PANE inherited from elsewhere: the pane's shell is no ancestor.
    _tree(monkeypatch, (7, "claude"), (6, "zsh"), (1, "systemd"), pane_pid=4242)
    assert client.own_pane_harness("%5")[0] is None


BRIEF = "You are registered as 'otter'.\nCurrently registered peers:\n  - a (x)\n  - b (y)\nPeers tagged OFFLINE are ...\nEnd."


@pytest.fixture
def register_hub(monkeypatch, fake_hub):
    """A hub that registers anyone and answers with BRIEF; `hub.posts` holds each /register body."""
    register_hub = SimpleNamespace(posts=[], fake=fake_hub)

    def register(method, path, kwargs):
        assert (method, path) == ("POST", "/register")
        register_hub.posts.append(kwargs["json"])
        return 200, {"protocol_brief": BRIEF}

    fake_hub.handler = register
    monkeypatch.setattr(client, "local_node", lambda: "laptop")
    return register_hub


def _run(monkeypatch, capsys, hook: dict | None):
    monkeypatch.setattr("sys.stdin", io.StringIO(json.dumps(hook) if hook is not None else ""))
    args = ["autoregister", "--verbose"] + (["--hook"] if hook is not None else [])
    assert client.main(args) == 0
    return capsys.readouterr()


def test_antigravity_hook_injects_its_brief_and_registers_its_conversation(monkeypatch, capsys, register_hub):
    # Antigravity CLI names the session and model differently from the others,
    # and it reads the brief from injectSteps instead of hookSpecificOutput.
    monkeypatch.setenv("TMUX_PANE", "%5")
    monkeypatch.setattr(client, "own_pane_harness", lambda pane: ("agy", ""))
    out = _run(monkeypatch, capsys, {"conversationId": "agy-session", "modelName": "gemini-3-agy"})
    assert register_hub.posts == [{"tmux_pane": "%5", "node": "laptop", "flavor": "agy",
                      "agent_id": "agy-session", "model": "gemini-3-agy"}]
    brief = ("You are registered as 'otter'.\nCurrently registered peers:\n"
             "  (2 registered)\nEnd.")
    assert json.loads(out.out) == {"injectSteps": [{"systemMessage": {"systemMessage": brief}}]}


def test_allow_model_switch_answers_a_pre_model_switch_hook(capsys):
    # Claude Code reads permissionDecision from hookSpecificOutput; "allow"
    # is what lets a pick apply without the "cached for the current model"
    # question.
    assert client.main(["allow-model-switch"]) == 0
    assert json.loads(capsys.readouterr().out) == {
        "hookSpecificOutput": {"hookEventName": "PreModelSwitch", "permissionDecision": "allow"}}


def test_hook_registers_with_the_hooks_session_and_model(monkeypatch, capsys, register_hub):
    # The env holds an outer session's id; the hook input names the new one.
    monkeypatch.setenv("TMUX_PANE", "%5")
    monkeypatch.setenv("CODEX_THREAD_ID", "outer-thread")
    _tree(monkeypatch, (7, "/x/codex/bin/codex"), (PANE_SHELL, "zsh"))
    out = _run(monkeypatch, capsys, {"session_id": "new-thread", "model": "gpt-6-sol"})
    assert register_hub.posts == [{"tmux_pane": "%5", "node": "laptop", "flavor": "codex",
                      "agent_id": "new-thread", "harness_process": "7:70", "model": "gpt-6-sol"}]
    context = json.loads(out.out)["hookSpecificOutput"]["additionalContext"]
    # The roster stays out of every session's context.
    assert "  - a" not in context and "(2 registered)" in context and "OFFLINE" not in context


def test_env_session_of_another_harness_is_not_used(monkeypatch, capsys, register_hub):
    monkeypatch.setenv("TMUX_PANE", "%5")
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "the-claude-that-made-the-pane")
    monkeypatch.setenv("PI_MODEL", "m-1")
    _tree(monkeypatch, (PANE_SHELL, "pi"))
    _run(monkeypatch, capsys, None)
    assert register_hub.posts[0]["flavor"] == "pi" and "agent_id" not in register_hub.posts[0] and register_hub.posts[0]["model"] == "m-1"


def test_skips_quietly_outside_tmux_or_when_turned_off(monkeypatch, capsys, register_hub):
    monkeypatch.delenv("TMUX_PANE", raising=False)
    assert "not inside tmux" in _run(monkeypatch, capsys, {}).err
    monkeypatch.setenv("TMUX_PANE", "%5")
    monkeypatch.setenv("AGENT_SWARM_AUTOREGISTER", "0")
    assert "AGENT_SWARM_AUTOREGISTER=0" in _run(monkeypatch, capsys, {}).err
    assert register_hub.fake.calls == []


def test_hub_down_never_fails_the_harness(monkeypatch, capsys, register_hub):
    monkeypatch.setenv("TMUX_PANE", "%5")
    _tree(monkeypatch, (7, "claude"), (PANE_SHELL, "zsh"))

    def down(method, path, kwargs):
        raise httpx.ConnectError("refused")

    register_hub.fake.handler = down
    out = _run(monkeypatch, capsys, {"session_id": "s"})
    assert out.out == "" and "skipped: cannot reach the hub at" in out.err


def test_a_refusal_never_fails_the_harness(monkeypatch, capsys, register_hub):
    monkeypatch.setenv("TMUX_PANE", "%5")
    _tree(monkeypatch, (7, "claude"), (PANE_SHELL, "zsh"))
    register_hub.fake.handler = lambda method, path, kwargs: (409, {"detail": {"error": "name taken"}})
    out = _run(monkeypatch, capsys, {"session_id": "s"})
    assert out.out == "" and "skipped: name taken (HTTP 409)" in out.err


# Raw JSON text: a list, null, a bare string, an empty object, a null brief.
@pytest.mark.parametrize("body", ["[]", "null", '"not an object"', "{}", '{"protocol_brief": null}'])
def test_unexpected_hub_response_never_fails_the_harness(monkeypatch, capsys, register_hub, body):
    monkeypatch.setenv("TMUX_PANE", "%5")
    _tree(monkeypatch, (7, "claude"), (PANE_SHELL, "zsh"))
    register_hub.fake.handler = lambda method, path, kwargs: (200, body)
    out = _run(monkeypatch, capsys, {"session_id": "s"})
    assert not out.out and "no protocol brief" in out.err


def test_invalid_hub_json_never_fails_the_harness(monkeypatch, capsys, register_hub):
    monkeypatch.setenv("TMUX_PANE", "%5")
    _tree(monkeypatch, (7, "claude"), (PANE_SHELL, "zsh"))
    register_hub.fake.handler = lambda method, path, kwargs: (200, "<html>not JSON</html>")
    out = _run(monkeypatch, capsys, {"session_id": "s"})
    assert not out.out and "invalid JSON" in out.err


INSTALL = Path(__file__).parents[1] / "hooks/install"


def _install(home: Path, *args: str) -> None:
    env = {k: v for k, v in os.environ.items() if k not in ("CODEX_HOME", "PI_CODING_AGENT_DIR")}
    subprocess.run([str(INSTALL), *args], check=True, capture_output=True, env=env | {"HOME": str(home)})


def test_install_adds_each_hook_once_and_remove_undoes_it(tmp_path):
    settings = tmp_path / ".claude/settings.json"
    settings.parent.mkdir()
    settings.write_text(json.dumps({"model": "opus", "hooks": {"Stop": [{"hooks": [{"command": "x"}]}]}}))
    _install(tmp_path)
    _install(tmp_path)
    claude = json.loads(settings.read_text())
    assert claude["model"] == "opus" and claude["hooks"]["Stop"]
    commands = [h["command"] for g in claude["hooks"]["SessionStart"] for h in g["hooks"]]
    assert len(commands) == 1
    assert shlex.split(commands[0]) == [os.path.abspath(shutil.which("buzz")), "autoregister", "--hook"]
    # Claude Code asks before switching models mid-conversation; our hook
    # answers allow, and installing twice keeps one handler.
    allowed = [h["command"] for g in claude["hooks"]["PreModelSwitch"] for h in g["hooks"]]
    assert len(allowed) == 1
    assert shlex.split(allowed[0]) == [os.path.abspath(shutil.which("buzz")), "allow-model-switch"]
    codex = json.loads((tmp_path / ".codex/hooks.json").read_text())
    assert len(codex["hooks"]["SessionStart"]) == 1
    ext = tmp_path / ".pi/agent/extensions/agent-swarm"
    assert ext.is_symlink() and (ext / "index.ts").exists()
    agy = json.loads((tmp_path / ".gemini/config/hooks.json").read_text())
    handlers = [h for group in agy.values() for h in group.get("SessionStart", [])]
    assert len(handlers) == 1
    assert shlex.split(handlers[0]["command"]) == [os.path.abspath(shutil.which("buzz")), "autoregister", "--hook"]
    assert handlers[0]["timeout"] == 15
    assert list(tmp_path.glob(".claude/settings.json.bak-*"))
    _install(tmp_path, "--remove")
    assert json.loads(settings.read_text()) == {"model": "opus", "hooks": {"Stop": [{"hooks": [{"command": "x"}]}]}}
    assert not ext.exists() and not ext.is_symlink()
    assert "PreModelSwitch" not in json.loads(settings.read_text())["hooks"]
    agy = json.loads((tmp_path / ".gemini/config/hooks.json").read_text())
    assert "agent-swarm" not in agy


def test_install_and_remove_preserve_handlers_sharing_our_group(tmp_path):
    settings = tmp_path / ".claude/settings.json"
    settings.parent.mkdir()
    other = {"type": "command", "command": "echo keep-me"}
    settings.write_text(json.dumps({"hooks": {"SessionStart": [{
        "matcher": "startup|resume", "hooks": [
            other, {"type": "command", "command": "/old/bin/agent-swarm autoregister --hook"},
        ],
    }]}}))
    _install(tmp_path)
    groups = json.loads(settings.read_text())["hooks"]["SessionStart"]
    assert groups[0] == {"matcher": "startup|resume", "hooks": [other]}
    _install(tmp_path, "--remove")
    assert json.loads(settings.read_text()) == {"hooks": {"SessionStart": [groups[0]]}}


def test_installed_hook_works_without_cli_on_path(tmp_path):
    launcher_dir = tmp_path / "tool launchers"
    launcher_dir.mkdir()
    cli = launcher_dir / "buzz"
    cli.write_text("#!/bin/sh\nprintf 'hook-ran\\n'\n")
    cli.chmod(0o755)
    monkey_env = {"PATH": str(launcher_dir) + os.pathsep + os.environ["PATH"], "HOME": str(tmp_path)}
    env = {k: v for k, v in os.environ.items() if k not in ("CODEX_HOME", "PI_CODING_AGENT_DIR")}
    subprocess.run([str(INSTALL)], check=True, capture_output=True, env=env | monkey_env)
    config = json.loads((tmp_path / ".codex/hooks.json").read_text())
    command = config["hooks"]["SessionStart"][0]["hooks"][0]["command"]
    result = subprocess.run(["/bin/sh", "-c", command], capture_output=True, text=True, env={"PATH": "/usr/bin:/bin"}, check=True)
    assert result.stdout == "hook-ran\n"


def test_install_keeps_the_stable_symlink_path(tmp_path):
    target = tmp_path / "tool-version" / "buzz"
    target.parent.mkdir()
    target.write_text("#!/bin/sh\nexit 0\n")
    target.chmod(0o755)
    launchers = tmp_path / "bin"
    launchers.mkdir()
    (launchers / "buzz").symlink_to(target)
    env = {k: v for k, v in os.environ.items() if k not in ("CODEX_HOME", "PI_CODING_AGENT_DIR")}
    subprocess.run([str(INSTALL)], check=True, capture_output=True, env=env | {
        "HOME": str(tmp_path), "PATH": str(launchers) + os.pathsep + os.environ["PATH"],
    })
    config = json.loads((tmp_path / ".codex/hooks.json").read_text())
    command = config["hooks"]["SessionStart"][0]["hooks"][0]["command"]
    assert shlex.split(command)[0] == str(launchers / "buzz")


def test_a_registration_names_the_process_in_front(monkeypatch):
    # The node launcher, not the binary under it, leads the pane's foreground job.
    _tree(monkeypatch, (7, "/n/lib/node_modules/@openai/codex/vendor/bin/codex --yolo --no-daemon"),
          (6, "node /n/bin/codex --yolo --no-daemon"), (PANE_SHELL, "bash"))
    payload = {}
    client._add_process(payload, "%5")
    assert payload == {"harness_process": "6:60"}


def test_an_older_hub_that_refuses_the_process_still_registers(fake_hub):
    fake_hub.handler = lambda method, path, kwargs: (
        (422, {"detail": "extra"}) if "harness_process" in kwargs["json"] else (200, {"ok": True}))
    assert client._post_registration({"tmux_pane": "%5", "harness_process": "6:60"}).status_code == 200
    assert [k["json"] for _, _, k in fake_hub.calls] == [
        {"tmux_pane": "%5", "harness_process": "6:60"}, {"tmux_pane": "%5"}]


def test_a_registration_refused_for_another_reason_still_fails(fake_hub):
    fake_hub.handler = lambda method, path, kwargs: (422, {"detail": "bad pane"})
    with pytest.raises(client.HubError, match="bad pane"):
        client._post_registration({"tmux_pane": ""})


def test_a_registration_whose_agent_changed_meanwhile_is_sent_once_more(monkeypatch, capsys, register_hub):
    """The hub decides on a new request; without it the new agent would stay unregistered."""
    monkeypatch.setenv("TMUX_PANE", "%5")
    monkeypatch.setattr(client, "own_pane_harness", lambda pane: ("claude", ""))
    register, changed = register_hub.fake.handler, (409, {"detail": {"error": "changed meanwhile", "retry": True}})
    answers = [changed]
    register_hub.fake.handler = lambda *a: answers.pop() if answers else register(*a)
    assert BRIEF.splitlines()[0] in _run(monkeypatch, capsys, {"session_id": "s1"}).out
    assert len(register_hub.fake.calls) == 2
    # Only once, and it never fails the harness.
    answers += [changed] * 3
    assert "changed meanwhile" in _run(monkeypatch, capsys, {"session_id": "s1"}).err
    assert len(register_hub.fake.calls) == 4


def test_a_registration_refused_for_good_is_not_sent_again(fake_hub):
    fake_hub.handler = lambda method, path, kwargs: (409, {"detail": {"error": "name already taken by another agent"}})
    with pytest.raises(client.HubError, match="already taken"):
        client._post_registration({"tmux_pane": "%5"})
    assert len(fake_hub.calls) == 1
