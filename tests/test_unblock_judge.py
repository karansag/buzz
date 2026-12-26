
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




def test_pi_requires_its_own_unexpired_oauth(tmp_path, monkeypatch):
    import json
    package = tmp_path / "pi-coding-agent"
    (package / "node_modules/@earendil-works/pi-ai/dist").mkdir(parents=True)
    cli = package / "dist/bundle/cli.js"
    cli.parent.mkdir(parents=True)
    cli.touch(mode=0o700)
    (tmp_path / "pi").symlink_to(cli)
    (tmp_path / "node").touch()
    monkeypatch.setenv("PATH", str(tmp_path))
    auth = tmp_path / ".pi/agent/auth.json"
    auth.parent.mkdir(parents=True)
    calls = []
    def run(argv, home, data, extra):
        assert b"do-not-send" not in data and "fake-access" not in str(argv)
        assert json.loads(data)["access"] == "fake-access"
        assert extra["PI_OFFLINE"] == "1"
        calls.append(argv)
        return 0, b"test result"
    monkeypatch.setattr(judge, "_run", run)
    row = dict(access="fake-access", refresh="do-not-send", expires=9999999999999, type="oauth")
    for bad in [{"type":"api_key"}, {"expires":1}]:
        auth.write_text(json.dumps({"openai-codex":{**row, **bad}}))
        assert judge.pi(b"question") == judge.Failure("login")
    auth.write_text(json.dumps({"openai-codex":row}))
    assert judge.pi(b"question") == "test result" and len(calls) == 1


def test_fallback_wire(tmp_path):
    import json
    import shutil
    import subprocess
    from pathlib import Path
    node = shutil.which("node")
    if not node:
        pytest.skip("requires Node")
    (tmp_path / "package.json").write_text('{"type":"module"}')
    (tmp_path / "api").mkdir()
    (tmp_path / "providers").mkdir()
    (tmp_path / "providers/openai-codex.models.js").write_text("""
export const OPENAI_CODEX_MODELS = {"gpt-6-luna": {
  provider:"openai-codex",api:"openai-codex-responses",baseUrl:"https://chatgpt.com/backend-api",id:"gpt-6-luna"
}};
""")
    (tmp_path / "api/openai-codex-responses.js").write_text("""
import zlib from 'node:zlib';
export function stream(model, context, options) {
  return { result: async () => {
    const json = JSON.stringify({model:model.id,store:false});
    const body = zlib.zstdCompressSync?.(json) ?? json;
    const answer = await options.fetch(context.messages[0].content,{method:"POST",body});
    return {stopReason:"stop",content:[{type:"text",text:answer}]};
  }};
}
""")
    stub = tmp_path / "fake.mjs"
    stub.write_text('globalThis.fetch = async (url, opts) => opts.redirect === "error" ? "OK" : "bad";')
    script = Path(judge.__file__).with_name("unblock_pi.mjs")
    for url, allowed in [("https://chatgpt.com/backend-api/codex/responses", True), ("https://wrong.invalid", False)]:
        result = subprocess.run([node, "--import", str(stub), str(script), str(tmp_path)],
                                input=json.dumps(dict(access="fake",system="test",data=url)), text=True,
                                capture_output=True, timeout=10)
        assert (result.returncode == 0 and result.stdout == "OK") == allowed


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
    assert judge.claude(b"") == judge.pi(b"") == judge.Failure("no program")
    assert waits == [1] * 10
