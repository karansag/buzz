"""Custom launch commands survive config updates and all launch paths."""

import dataclasses
import shlex
import subprocess
import tomllib

import pytest

from agent_swarm import config, harnesses, restore, tmux


def write_commands(text):
    config.config_path().write_text(text)


@pytest.mark.parametrize("flavor", harnesses.SPAWNABLE_FLAVORS)
def test_env_overrides_file_and_defaults_for_every_harness(monkeypatch, flavor):
    startup = harnesses.HARNESSES[flavor].startup_args
    expect = lambda command: f"{command} {startup}" if startup else command
    write_commands(f'[harness_commands]\n{flavor} = "/file/wrapper --flag"\n')
    assert harnesses.spawn_launch_command(flavor) == expect("/file/wrapper --flag")
    monkeypatch.setenv(f"AGENT_SWARM_{flavor.upper()}_COMMAND", " /env/wrapper --other ")
    assert harnesses.spawn_launch_command(flavor) == expect("/env/wrapper --other")
    monkeypatch.setenv(f"AGENT_SWARM_{flavor.upper()}_COMMAND", "  ")
    assert harnesses.spawn_launch_command(flavor) == expect("/file/wrapper --flag")
    write_commands(f'[harness_commands]\n{flavor} = "/edited/wrapper"\n')
    assert harnesses.spawn_launch_command(flavor) == expect("/edited/wrapper")


@pytest.mark.parametrize("text", [
    '', '[harness_commands]\nclaude = "  "', '[harness_commands]\nclaude = 123',
    'harness_commands = "wrong type"', 'invalid toml [',
])
def test_missing_blank_or_invalid_file_values_use_defaults(text):
    write_commands(text)
    assert harnesses.spawn_launch_command("claude") == "claude --permission-mode auto"


def test_config_rewrites_keep_commands_without_persisting_env_overrides(monkeypatch):
    write_commands('[harness_commands]\nclaude = "/path with spaces/wrapper"\ncodex = "my-codex"\n')
    monkeypatch.setenv("AGENT_SWARM_CLAUDE_COMMAND", "/environment/wrapper")
    config.load()  # remembers the hostname in a file with no node yet
    expected = {"claude": "/path with spaces/wrapper", "codex": "my-codex"}
    assert tomllib.loads(config.config_path().read_text())["harness_commands"] == expected
    config.write("http://hub:8765", "token", "laptop")  # buzz join
    saved = tomllib.loads(config.config_path().read_text())
    assert saved["harness_commands"] == expected
    assert saved["token"] == "token"
    assert config.config_path().stat().st_mode & 0o777 == 0o600


def test_custom_command_keeps_shell_syntax_and_model_is_quoted(monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_PI_COMMAND", 'env ACCOUNT="personal account" "/path with spaces/pi"')
    command = harnesses.spawn_launch_command("pi", "~anthropic/claude-opus-latest")
    assert shlex.split(command) == [
        "env", "ACCOUNT=personal account", "/path with spaces/pi",
        "--model", "~anthropic/claude-opus-latest",
    ]
    assert harnesses.spawn_launch_command("pi", "bogus; touch /tmp/unwanted") == (
        'env ACCOUNT="personal account" "/path with spaces/pi"')


@pytest.mark.parametrize("flavor, flag", [("claude", "--model"), ("codex", "--model"),
                                           ("pi", "--model"), ("hermes", "-m")])
def test_custom_command_only_appends_model_and_never_probes(monkeypatch, flavor, flag):
    monkeypatch.setenv(f"AGENT_SWARM_{flavor.upper()}_COMMAND", "/custom/wrapper --own-flag")
    monkeypatch.setitem(
        harnesses.HARNESSES, flavor, dataclasses.replace(harnesses.HARNESSES[flavor], model_list=["test-model"]))
    def unexpected_probe(*args):
        pytest.fail("custom commands must not be probed or get optional flags")
    monkeypatch.setattr(harnesses, "harness_accepts", unexpected_probe)
    startup = f" {harnesses.HARNESSES[flavor].startup_args}" if harnesses.HARNESSES[flavor].startup_args else ""
    assert harnesses.spawn_launch_command(flavor, "test-model") == (
        f"/custom/wrapper --own-flag{startup} {flag} test-model")


def test_custom_codex_command_still_turns_off_the_update_menu(monkeypatch):
    # Without the flag Codex opens its update menu, where a delivered
    # message's Enter picks "Update now" (task #936).
    monkeypatch.setenv("AGENT_SWARM_CODEX_COMMAND", "env CODEX_HOME=/scratch/codex-home codex")
    for command in (harnesses.spawn_launch_command("codex"),
                    restore.resume_command({"flavor": "codex", "agent_id": "sid"})):
        assert "check_for_update_on_startup=false" in shlex.split(command)


@pytest.mark.parametrize("flavor, args", [
    ("claude", ["--resume", "session; id", "--model", "model; name"]),
    ("codex", ["resume", "session; id", "-c", "check_for_update_on_startup=false",
               "-c", "notice.hide_rate_limit_model_nudge=true", "--model", "model; name"]),
    ("pi", ["--session", "session; id"]),
    ("hermes", ["--resume", "session; id", "-m", "model; name"]),
])
def test_restore_and_restart_use_custom_command(monkeypatch, flavor, args):
    # restart also builds its launch through restore.resume_command.
    monkeypatch.setenv(f"AGENT_SWARM_{flavor.upper()}_COMMAND", '"/custom wrapper" --own-flag')
    command = restore.resume_command({"flavor": flavor, "agent_id": "session; id", "model": "model; name"})
    assert shlex.split(command) == ["/custom wrapper", "--own-flag", *args]


def test_absolute_command_bypasses_shell_account_picker(monkeypatch, tmp_path):
    wrapper = tmp_path / "fake claude"
    wrapper.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
    wrapper.chmod(0o700)
    monkeypatch.setenv("AGENT_SWARM_CLAUDE_COMMAND", f"{shlex.quote(str(wrapper))} --custom")
    command = harnesses.spawn_launch_command("claude", "opus")
    result = subprocess.run(
        ["/bin/sh", "-c", 'claude() { echo "ACCOUNT PICKER"; }; ' + command],
        capture_output=True, text=True, check=True,
    )
    assert result.stdout.splitlines() == ["--custom", "--model", "opus"]


def test_each_harness_row_answers_for_itself(monkeypatch, tmp_path):
    """Callers read the table; no module keeps its own list of harnesses."""
    assert harnesses.SPAWNABLE_FLAVORS == ("claude", "codex", "pi", "agy", "hermes")
    assert harnesses.MODEL_SWITCHABLE == harnesses.HANDOFF_TARGETS == ("claude", "codex", "pi", "agy")
    assert [harnesses.submit_key_for_flavor(f) for f in ("claude", "codex", "Pi", None, "new")] == [
        "C-m", "Enter", "Enter", "C-m", "C-m"]
    assert harnesses.submit_delay_for_flavor("codex") == 0.2 and harnesses.submit_delay_for_flavor("pi") == 0
    assert harnesses.compact_command_for_flavor("hermes") == "/compress"
    assert harnesses.compact_command_for_flavor("generic") is None
    monkeypatch.setenv("HOME", str(tmp_path))
    for var in ("CLAUDE_CONFIG_DIR", "CODEX_HOME", "PI_CODING_AGENT_DIR", "ANTIGRAVITY_APP_DATA_DIR"):
        monkeypatch.delenv(var, raising=False)
    assert harnesses.home("pi") == tmp_path / ".pi" / "agent"
    monkeypatch.setenv("CODEX_HOME", "/elsewhere")
    assert str(harnesses.home("codex")) == "/elsewhere"
    assert harnesses.runs_in_pane("claude", "2.1.280") and not harnesses.runs_in_pane("claude", "vim")
    assert harnesses.runs_in_pane("codex", "codex-x86") and harnesses.runs_in_pane("hermes", "anything")
    assert ("codex", "CODEX_SESSION_ID") in harnesses.SESSION_ENV
