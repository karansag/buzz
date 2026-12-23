"""Asking Codex which model provider a launch in a pane would use.

A fake `codex` answers in a private tmux server with its own HOME. No real
Codex, session or setting is touched.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
import uuid

import pytest

from agent_swarm import codex_launch, tmux
from agent_swarm.codex_launch import Unresolved

# The autouse stub in conftest replaces the module's own function.
resolve = codex_launch.resolve

FAKE = """#!{node}
import json, os, sys
with open(os.environ["HOME"] + "/calls", "a") as calls:
    calls.write(json.dumps([sys.argv[1:], os.getcwd(), os.environ.get("MARK"), os.environ.get("TMUX_PANE")]) + "\\n")
if "app-server" not in sys.argv or os.environ.get("MODE") == "dead":
    sys.exit(2)
home = os.environ.get("CODEX_HOME") or os.environ["HOME"] + "/.codex"
for line in sys.stdin:
    message = json.loads(line)
    if message.get("id") == 1:
        print(json.dumps({{"id": 1, "result": {{"userAgent": "buzz/0.177.4 (Test; x) (buzz; 1)", "codexHome": home}}}}), flush=True)
    if message.get("id") == 2:
        mode = os.environ.get("MODE")
        answer = {{"error": {{"message": "bad settings: SECRET"}}}} if mode == "broken" else {{"result": {{"config": {{
            "model_provider": os.environ.get("PROVIDER"), "key": "SECRET"}}}}}} if mode != "old" else {{"result": {{"config": {{}}}}}}
        print(json.dumps({{"id": 2, **answer}}), flush=True)
with open(os.environ["HOME"] + "/closed", "w") as closed:
    closed.write("yes")
if os.environ.get("MODE") == "stays":
    import time; time.sleep(60)
"""


@pytest.fixture
def pane(tmp_path, monkeypatch):
    """A pane in a private tmux server whose shell finds the fake codex."""
    if shutil.which("tmux") is None:
        pytest.skip("tmux is not installed")
    home, tools, cwd = tmp_path / "home", tmp_path / "bin", tmp_path / "work dir"
    package = tmp_path / "lib" / "node_modules" / "@openai" / "codex"
    for folder in (home / ".codex", tools, cwd, package / "bin"):
        folder.mkdir(parents=True)
    # Laid out as npm installs Codex, with Python in place of node.
    (package / "package.json").write_text(json.dumps({"name": "@openai/codex", "bin": {"codex": "bin/codex.js"}}))
    fake = package / "bin" / "codex.js"
    fake.write_text(FAKE.format(node=sys.executable))
    fake.chmod(0o755)
    (tools / "codex").symlink_to(fake)
    monkeypatch.setenv("CODEX_HOME", str(home / ".codex"))
    monkeypatch.delenv("AGENT_SWARM_CODEX_COMMAND", raising=False)
    monkeypatch.setenv("AGENT_SWARM_CONFIG", str(tmp_path / "node.toml"))
    base = ["tmux", "-L", f"codex-launch-{uuid.uuid4().hex[:8]}", "-f", "/dev/null"]
    path = f"{tools}:/usr/bin:/bin"
    sockets = {"TMUX_TMPDIR": os.environ["TMUX_TMPDIR"]} if "TMUX_TMPDIR" in os.environ else {}
    start = subprocess.run([*base, "new-session", "-d", "-x", "91", "-y", "33", "-P", "-F", "#{pane_id}", "sleep 300"],
                           check=True, text=True, capture_output=True,
                           env={"HOME": str(home), "PATH": path, "SHELL": "/bin/bash", **sockets})

    def run(*args, timeout=2):
        out = subprocess.run([*base, *args], capture_output=True, text=True, timeout=5)
        return out.stdout if out.returncode == 0 else None

    monkeypatch.setattr(tmux, "_tmux_out", run)
    setup = type("Pane", (), {"id": start.stdout.strip(), "home": home, "tools": tools, "fake": fake, "cwd": cwd, "tmux": staticmethod(run)})
    # /etc/profile may reset PATH, so the shell's own file sets it.
    setup.profile = lambda text="": (home / ".bash_profile").write_text(f"export PATH={path}\necho welcome\n{text}\n")
    setup.profile()
    setup.ask = lambda: resolve(setup.id, str(cwd))
    setup.calls = lambda: [json.loads(line) for line in (home / "calls").read_text().splitlines()]
    yield setup
    subprocess.run([*base, "kill-server"], capture_output=True)


def test_it_asks_in_the_panes_environment_shell_and_folder(pane, monkeypatch):
    monkeypatch.setenv("MARK", "from the hub")
    pane.tmux("set-environment", "-g", "MARK", 'a "b"\n$c `d` \\e \\$f $1 \x1b[1m')
    assert pane.ask() == codex_launch.Launch((0, 177, 4), "openai")
    args, cwd, mark, pane_id = pane.calls()[0]
    assert args[-1] == "app-server" and (cwd, mark, pane_id) == (str(pane.cwd), 'a "b"\n$c `d` \\e \\$f $1 \x1b[1m', pane.id)
    # The session's environment wins over the server's, and the profile over both.
    pane.tmux("set-environment", "-g", "PROVIDER", "from-server")
    assert pane.ask().provider == "from-server"
    pane.tmux("set-environment", "-t", pane.id, "PROVIDER", "from-session")
    assert pane.ask().provider == "from-session"
    pane.tmux("set-environment", "-r", "-t", pane.id, "PROVIDER")
    assert pane.ask().provider == "openai"
    pane.profile("export PROVIDER=from-profile")
    assert pane.ask().provider == "from-profile"


def test_the_configured_command_is_the_one_asked(pane, monkeypatch):
    command = f"PROVIDER=mine MARK='a b' {pane.tools}/codex -c 'model_provider=\"mine\"' --yolo -m x --enable=y"
    monkeypatch.setenv("AGENT_SWARM_CODEX_COMMAND", command)
    assert pane.ask() == codex_launch.Launch((0, 177, 4), "mine", command)
    args, _, mark, _ = pane.calls()[0]
    # Every option is passed on, so Codex itself refuses a wrong one here.
    assert args[:6] == ["-c", 'model_provider="mine"', "--yolo", "-m", "x", "--enable=y"] and mark == "a b"
    assert args[-1] == "app-server" and len(pane.calls()) == 1


@pytest.mark.parametrize("command", [
    "codex --oss", "codex --profile work", "codex --profile=work", "codex -p work", "codex -pwork",
    "codex --remote ws://x", "codex --local-provider=ollama", "codex --cd /x", "codex --unknown", "codex --yolo=1",
    "codex exec", "codex --yolo exec", "codex resume x", "codex -- x", "codex -c", "codex '-c x'", "codex -ca=b",
    "codex # comment", "codex #", "codex --yolo #x", "codex; true", "codex && true", "codex | cat", "codex > x",
    "codex &", "codex\ntrue", "true && codex", "(codex)", "codex $FLAGS", "codex `x`", 'codex -c "$X"', "codex -c a*",
    "codex -m --oss", "codex --sandbox --profile", "codex --model=abc --add-dir --remote", "codex -c -m", "codex -m '-x'",
    "codex -a", "codex --add-dir", "codex -c {a,b}", "codex -c ~", "codex \\--oss", "codex 'open", "codex !!", "my-codex", "./codex", "bin/codex",
    "sh -c codex", "env codex", "command codex", "PATH=/x codex", "A=1", "A=$X codex", "SECRET-TOKEN"])
def test_a_command_that_is_not_plainly_codex_is_refused_before_anything_runs(monkeypatch, command):
    monkeypatch.setenv("AGENT_SWARM_CODEX_COMMAND", command)
    ran = []
    for step in ("_pane_environment", "_look", "_ask"):
        monkeypatch.setattr(codex_launch, step, lambda *args: ran.append(args))
    with pytest.raises(Unresolved, match="configured Codex command") as refused:
        resolve("%1", "/")
    assert "SECRET" not in str(refused.value) and ran == []


def test_options_codex_itself_rejects_are_refused(pane, monkeypatch):
    # What clap does with a wrong value, a repeated option or a conflict.
    monkeypatch.setenv("AGENT_SWARM_CODEX_COMMAND", "MODE=dead codex --sandbox SECRET")
    with pytest.raises(Unresolved, match="did not start") as refused:
        pane.ask()
    assert "SECRET" not in str(refused.value) and pane.calls()[0][0][:2] == ["--sandbox", "SECRET"]


def _replace(pane, text, name="codex"):
    (pane.tools / "codex").unlink()
    (pane.tools / name).write_text(text)
    (pane.tools / name).chmod(0o755)


def _native_shim(pane):
    """A native program under another name, as version managers install."""
    (pane.tools / "codex").unlink()
    (pane.tools / "codex").symlink_to("/bin/sh")


def _other_package(pane):
    about = pane.fake.parent.parent / "package.json"
    about.write_text(about.read_text().replace("@openai/codex", "codex-wrapper"))


@pytest.mark.parametrize("change", [
    lambda p: p.profile("alias codex='codex --oss'"),
    lambda p: p.profile("alias codex='codex --oss\n}\n'"),
    lambda p: p.profile('codex() { command codex --oss "$@"; }'),
    lambda p: _replace(p, f'#!/bin/sh\nexec {p.fake} --oss "$@"\n'),
    lambda p: _replace(p, f"#!{p.fake}\n// node\n"),
    _native_shim, _other_package,
])
def test_an_alias_or_a_wrapper_is_refused_and_never_runs(pane, change):
    change(pane)
    with pytest.raises(Unresolved, match="alias, a function, a wrapper"):
        pane.ask()
    assert not (pane.home / "calls").exists()


@pytest.mark.parametrize("change,reason,runs", [
    (lambda p: (p.tools / "codex").unlink(), "does not find", False),
    (lambda p: p.profile("exit 0"), "does not find", False),
    (lambda p: p.tmux("kill-server"), "tmux environment", False),
    (lambda p: p.profile("export MODE=dead"), "did not start", True),
    (lambda p: p.profile("export MODE=broken"), "could not say", True),
    (lambda p: p.profile("export MODE=old"), "could not say", True),
    (lambda p: p.profile("export CODEX_HOME=/elsewhere"), "another CODEX_HOME", True),
])
def test_an_unknown_launch_is_refused_without_repeating_what_codex_said(pane, change, reason, runs):
    change(pane)
    with pytest.raises(Unresolved, match=reason) as refused:
        pane.ask()
    assert "SECRET" not in str(refused.value) and (pane.home / "calls").exists() == runs


def test_the_profile_sees_the_terminal_a_real_launch_has(pane, tmp_path):
    # A profile can choose by the terminal, so the probe's shell has one too.
    pane.profile("""
        if test -t 0 && test -t 1 && test -t 2 && ( : < /dev/tty ); then t=tty; else t=none; fi
        export PROVIDER="$t-$(stty size | tr ' ' x)-$TERM-$(case $- in *i*) echo interactive;; esac)"
        export PROVIDER="$PROVIDER-$(shopt -q login_shell && echo login)-$(ps -o tpgid= -p $$ | tr -d ' ' | grep -qx $$ && echo front)"
    """)
    provider = pane.ask().provider
    assert provider.startswith("tty-33x91-") and provider.endswith("-interactive-login-front")
    seen = tmp_path / "seen"
    launch = f'cd {pane.cwd.as_posix()!r} && printf %s "$PROVIDER" > {seen}.new && mv {seen}.new {seen}'
    pane.tmux("respawn-pane", "-k", "-t", pane.id, "/bin/bash", "-l", "-i", "-c", launch)
    deadline = time.monotonic() + 10
    while not seen.exists() and time.monotonic() < deadline:
        time.sleep(0.05)
    assert seen.read_text() == provider


def test_a_job_the_profile_leaves_running_does_not_hold_it_up(pane):
    pane.profile("sleep 30 &")
    began = time.monotonic()
    assert pane.ask().provider == "openai" and time.monotonic() - began < 10


def test_a_shell_that_hangs_is_stopped(pane, monkeypatch):
    monkeypatch.setattr(codex_launch, "SHELL_TIMEOUT", 0.5)
    pane.profile("sleep 60")
    with pytest.raises(Unresolved, match="did not start within 0.5 s"):
        pane.ask()


def test_codex_may_close_its_files_and_is_stopped_if_it_stays(pane, monkeypatch):
    assert pane.ask().provider == "openai"
    assert (pane.home / "closed").read_text() == "yes"
    monkeypatch.setattr(codex_launch, "EXIT_TIMEOUT", 0.3)
    pane.profile("export MODE=stays")
    began = time.monotonic()
    assert pane.ask().provider == "openai" and time.monotonic() - began < 10
