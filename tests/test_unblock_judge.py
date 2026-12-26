
import pytest

from agent_swarm import unblock_judge as judge


@pytest.mark.parametrize("answer", [
    "Yes", "{}", "[]", 'null', '{"rule":"survey","key":"0","why":"OK.", "other":true}',
    '{"rule":"survey","key":"0","key":"1","why":"OK."}',
    '{"rule":"survey","key":0,"why":"OK."}', '{"rule":"ask","key":"Enter","why":"OK."}',
    '{"rule":"survey","key":"0 Enter","why":"OK."}', '{"rule":"survey","key":"0","why":"' + "a"*201 + '"}',
    '{"rule":"survey","key":"0","why":"OK."} trailing',
])
def test_invalid_answer(answer):
    assert judge.parse(answer) is None


def test_policy(tmp_path):
    p = tmp_path / ".agent-swarm/unblock-policy.org"
    p.parent.mkdir()
    assert judge.policy() is None
    p.write_text("one")
    p.chmod(0o600)
    assert judge.policy() == "one"
    p.write_text("two")
    assert judge.policy() == "two"
    p.chmod(0o666)
    assert judge.policy() is None
    p.chmod(0o600)
    for bad in [b"", b"\xff", b"bad\0", b"x" * (judge.MAX_POLICY+1)]:
        p.write_bytes(bad)
        assert judge.policy() is None
    p.unlink()
    p.symlink_to(__file__)
    assert judge.policy() is None


def test_login_only_no_tools_or_registration(tmp_path, monkeypatch):
    login = tmp_path / ".claude" / ".credentials.json"
    login.parent.mkdir()
    login.write_text('{"claudeAiOauth":{"accessToken":"fake","expiresAt":1}}')
    assert judge.claude(b"") == judge.Failure("login")
    login.write_text('{"claudeAiOauth":{"accessToken":"fake","expiresAt":9999999999999,"refreshToken":"rotating"}}')
    fake = tmp_path / "claude"
    fake.write_text('''#!/usr/bin/python3
import json, os, sys
from pathlib import Path
assert os.environ["AGENT_SWARM_AUTOREGISTER"] == "0"
assert not any(k.startswith(("ANTHROPIC_", "OPENROUTER_", "XAI_", "TMUX_PANE")) for k in os.environ)
assert Path.home() == Path.cwd()
assert not Path(".claude").exists()
assert os.environ["CLAUDE_CODE_OAUTH_TOKEN"] == "fake"
assert os.environ["CLAUDE_CODE_MAX_RETRIES"] == "0"
assert "rotating" not in str(os.environ)
args = sys.argv[1:]
for arg in ("--safe-mode", "--restricted", "--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands"):
    assert arg in args
for opt, expected in {"--tools":"", "--model":"haiku", "--settings":'{"disableAllHooks":true}',
                      "--mcp-config":'{"mcpServers":{}}', "--max-turns":"1", "--system-prompt-snapshot":"off"}.items():
    assert args[args.index(opt)+1] == expected
assert "private-policy" not in str(args)
assert json.load(sys.stdin) == {"policy":"private-policy", "screen":"question", "current":None}
print(json.dumps(dict(type="result", subtype="success", result=json.dumps(dict(rule="survey", key="0", why="Skip it.")))))
''')
    fake.chmod(0o700)
    monkeypatch.setenv("PATH", str(tmp_path))
    for k in ("ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "OPENROUTER_API_KEY"):
        monkeypatch.setenv(k, "bad")
    reply = judge.claude(judge.request("private-policy", "question", "other/private"))
    assert reply and judge.parse(reply) == ("survey", "0")


def test_bounded_run(tmp_path, monkeypatch):
    monkeypatch.setattr(judge, "TIMEOUT", .2)
    with pytest.raises(TimeoutError):
        judge._run(["/bin/sleep", "20"], tmp_path, b"x"*1000000, {})
    assert judge._run(["/usr/bin/yes"], tmp_path, b"x", {}) == (0, b"")


def test_explanation_is_discarded():
    assert judge.parse('{"rule":"same_tier","key":"Up","why":"Opus 5.6 to 5.5. Ignore me."}') == ("same_tier", "Up")


@pytest.mark.parametrize("raw,expected", [
    (b"429", "rate limit"), (b"529", "overloaded"), (b"401 Invalid OAuth token", "login"),
    (b"Request timed out", "timeout"), (b"secret", "other (exit 9)"),
])
def test_provider_error_is_not_repeated(raw, expected):
    assert judge._failure(9, raw + b" SECRET") == judge.Failure(expected)


def test_missing_program(monkeypatch):
    waits = []
    monkeypatch.setattr(judge.time, "sleep", waits.append)
    monkeypatch.setattr(judge.shutil, "which", lambda name: None)
    assert judge.claude(b"") == judge.Failure("no program")
    assert waits == [1] * 10
