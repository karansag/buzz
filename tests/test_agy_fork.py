"""agy copies its own conversation (agy_fork), against a program that talks like `agy acp`."""

import json
import os
import sys
import time

import pytest

from agent_swarm import agy_fork, harnesses

OLD, NEW = "11111111-2222-3333-4444-555555555555", "99999999-2222-3333-4444-555555555555"
FAKE = '''#!{python}
import json, os, sys, time
how, log = {how!r}, open({log!r}, "a")
print(os.getpid(), os.environ.get("TMUX_PANE"), os.environ["AGENT_SWARM_AUTOREGISTER"], sys.argv[1:], file=log, flush=True)
def say(**fields): print(json.dumps({{"jsonrpc": "2.0", **fields}}), flush=True)
for line in sys.stdin:
    asked = json.loads(line); method = asked["method"]
    print(json.dumps(asked), file=log, flush=True)
    result = {{}}
    if method == "initialize":
        result = {{"agentCapabilities": {{"sessionCapabilities": {{}} if how == "cannot" else {{"fork": {{}}}}}}}}
    if method == "session/fork":
        if how == "ends": sys.exit(1)
        if how == "hangs":
            import signal; signal.signal(signal.SIGTERM, signal.SIG_IGN); time.sleep(60)
        if how == "asks": say(id=7, method="session/request_permission", params={{}}); continue
        if how == "refuses": say(id=asked["id"], error={{"code": -32000, "message": "secret text"}}); continue
        print("not json"); say(method="session/update", params={{}}); say(id=999, result={{"sessionId": "other"}})
        new = {{"same": {old!r}, "odd": "../x"}}.get(how, {new!r})
        if how != "no file": open(os.path.join({folder!r}, new.replace("/", "_") + ".db"), "w").close()
        result = {{"sessionId": new}}
    if method == "session/close":
        if how == "close fails": say(id=asked["id"], error={{"code": -1}}); continue
        if how == "close hangs": time.sleep(60)
        if how == "close ends": sys.exit(1)
        if how == "close asks": say(id=7, method="session/request_permission", params={{}}); continue
    say(id=asked["id"], result=result)
'''


@pytest.fixture
def agy(tmp_path, monkeypatch):
    folder = tmp_path / "agy" / "conversations"
    folder.mkdir(parents=True)
    (folder / f"{OLD}.db").write_text("old")
    monkeypatch.setattr(harnesses, "home", lambda flavor: tmp_path / "agy")
    monkeypatch.setenv("TMUX_PANE", "%1")

    def start(how="works"):
        program = tmp_path / "agy-program"
        program.write_text(FAKE.format(python=sys.executable, how=how, log=str(tmp_path / "log"), old=OLD, new=NEW,
                                       folder=str(folder)))
        program.chmod(0o755)
        (tmp_path / "bin").mkdir()
        (tmp_path / "bin" / "agy").symlink_to(program)
        monkeypatch.setenv("PATH", f"{tmp_path / 'bin'}:{os.environ['PATH']}")
        return lambda: agy_fork.fork(OLD, str(tmp_path))

    start.log = lambda: (tmp_path / "log").read_text().splitlines()
    return start


def gone(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False


def test_it_forks_with_three_requests_and_ends(agy, tmp_path):
    assert agy()() == NEW
    first, *asked = agy.log()
    pid, pane, registers, arguments = first.split(" ", 3)
    assert (pane, registers, arguments) == ("None", "0", "['acp']") and gone(int(pid))
    assert [json.loads(line)["method"] for line in asked] == ["initialize", "session/fork", "session/close"]
    assert json.loads(asked[1])["params"] == {"sessionId": OLD, "cwd": str(tmp_path), "mcpServers": []}
    assert agy_fork.database(OLD).read_text() == "old"


@pytest.mark.parametrize("how, why", [
    ("cannot", "this agy cannot copy"), ("ends", "agy ended"), ("asks", "asked for something"),
    ("refuses", r"refused session/fork \(error -32000\)$"), ("same", "no new conversation"), ("odd", "no new conversation"),
    ("no file", f"the copy {NEW} is not where agy keeps")])
def test_any_doubt_is_a_failure_with_its_reason(agy, how, why):
    with pytest.raises(agy_fork.Failed, match=why):
        agy(how)()
    assert gone(int(agy.log()[0].split()[0]))


@pytest.mark.parametrize("how", ["close fails", "close hangs", "close ends"])
def test_a_copy_that_agy_did_not_close_is_used(agy, how, monkeypatch):
    monkeypatch.setattr(agy_fork, "SECONDS", 2.0)
    assert agy(how)() == NEW and gone(int(agy.log()[0].split()[0]))


def test_a_question_after_the_copy_ends_it_and_names_the_copy(agy):
    with pytest.raises(agy_fork.Failed, match=f"asked for something.*unused copy.*{NEW}"):
        agy("close asks")()
    assert gone(int(agy.log()[0].split()[0]))


def test_one_that_hangs_is_stopped(agy, monkeypatch):
    monkeypatch.setattr(agy_fork, "SECONDS", 1.0)
    started = time.monotonic()
    with pytest.raises(agy_fork.Failed, match="within 1 seconds"):
        agy("hangs")()
    assert time.monotonic() - started < 12 and gone(int(agy.log()[0].split()[0]))


@pytest.mark.parametrize("command, program", [
    (None, "agy"), ("/opt/x/agy --no-server", "/opt/x/agy"), ("A=1 /opt/x/agy", "/opt/x/agy"), ("wrap agy", "agy"), ("'/a b/agy' -x", "/a b/agy"), ("agy; ls", "agy")])
def test_it_is_the_agy_of_the_owners_command(command, program):
    assert agy_fork.program(command) == program


def test_nothing_is_started_for_a_conversation_that_is_not_there(agy, tmp_path, monkeypatch):
    agy()
    for unknown in (NEW, "../x", ""):
        with pytest.raises(agy_fork.Failed, match="no such conversation"):
            agy_fork.fork(unknown, str(tmp_path))
    assert not (tmp_path / "log").exists()
    monkeypatch.setenv("PATH", "/nonexistent")
    with pytest.raises(agy_fork.Failed, match="could not be started"):
        agy_fork.fork(OLD, str(tmp_path))
