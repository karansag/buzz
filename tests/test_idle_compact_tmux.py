"""Idle compaction against a real tmux pane, on the test's own tmux server.

The pane runs a small compiled `agy` that answers --version and otherwise
runs tests/fixtures/fake_agy_tui.py as its child. The hub's capture, width,
version gate and typing are all real.
"""
import os
import shutil
import signal
import subprocess
import sys
import time
import uuid
from pathlib import Path

import pytest

from agent_swarm import activity, db, idle_compact, server, tmux

FAKE = Path(__file__).parent / "fixtures" / "fake_agy_tui.py"


def build(tmp_path, version="1.6.1\\n", code=0, child=True):
    """A binary named agy: `--version` prints `version` and exits `code`;
    otherwise it runs the fake screen as its child and waits."""
    source = tmp_path / "agy.c"
    source.write_text(f"""
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include <sys/wait.h>
int main(int argc, char **argv) {{
  if (argc > 1 && !strcmp(argv[1], "--version")) {{ printf("{version}"); return {code}; }}
  if (!{int(child)}) {{ sleep(30); return 0; }}
  pid_t pid = fork();
  if (pid == 0) {{
    char *args[] = {{"{sys.executable}", "{FAKE}", argc > 1 ? argv[1] : "512k", argc > 2 ? argv[2] : NULL, NULL}};
    execv(args[0], args); return 127;
  }}
  int status; waitpid(pid, &status, 0); return 0;
}}
""")
    binary = tmp_path / "agy"
    subprocess.run(["cc", "-o", str(binary), str(source)], check=True)
    return binary


@pytest.fixture
def pane(monkeypatch, tmp_path):
    if not shutil.which("tmux") or not shutil.which("cc"):
        pytest.skip("needs tmux and a C compiler")
    monkeypatch.delenv("TMUX", raising=False)
    monkeypatch.delenv("TMUX_PANE", raising=False)
    sock = "idle-compact-test-" + uuid.uuid4().hex
    original = subprocess.run

    def run(argv, **kwargs):
        if argv[0] == "tmux":
            argv = ["tmux", "-L", sock, "-f", "/dev/null", *argv[1:]]
        return original(argv, **kwargs)

    monkeypatch.setattr(tmux.subprocess, "run", run)
    monkeypatch.setattr(idle_compact, "CONFIRM_POLL", 0.1)
    monkeypatch.setattr(idle_compact, "CONFIRM_WAIT", 5.0)

    def out(*args):
        return run(["tmux", *args], capture_output=True, text=True, check=True, timeout=10).stdout.strip()

    agy = build(tmp_path)

    def start(*args, width=120, command=None):
        for attempt in range(20):  # the last kill-server may still be exiting
            try:
                out("new-session", "-d", "-s", "t", "-x", str(width), "-y", "30",
                    command or " ".join([str(agy), *args]))
                break
            except subprocess.CalledProcessError:
                if attempt == 19:
                    raise
                time.sleep(0.1)
        found = out("display-message", "-p", "-t", "t", "#{pane_id}")
        deadline = time.monotonic() + 5
        while "ctx [" not in out("capture-pane", "-p", "-t", found) and time.monotonic() < deadline:
            time.sleep(0.05)
        hub = server.create_app(tmp_path / "db.sqlite", monitor=False).state.hub
        db.set_idle_compact_settings(hub.conn, enabled=True)
        db.register(hub.conn, "gnu", found, flavor="agy", tmux_server=tmux.server_id(), node=hub.fleet.local.name)
        db.set_supervisor(hub.conn, "gnu", "watch", 0)
        hub.registry["gnu"] = {"status": "idle", "changed_at": time.time(), "error": None, "context": None}
        hub.registry["gnu"]["hash"] = activity.snapshot_hash(out("capture-pane", "-p", "-t", found) + "\n")
        return hub, found

    try:
        yield start, out
    finally:
        run(["tmux", "kill-server"], capture_output=True)


def test_an_idle_agy_pane_gets_one_compact_and_it_is_confirmed(pane):
    start, out = pane
    hub, found = start("512k")
    assert hub.idle_compactor.tick(time.time() + 55 * 60) == "gnu"
    screen = out("capture-pane", "-p", "-t", found)
    assert screen.count("Conversation compacted") == 1
    assert db.last_idle_compaction(hub.conn, "gnu")["result"] == "compacted"
    # The input box is empty again: the command went in once, with one Enter.
    assert any(line.strip() == ">" for line in screen.splitlines())


def test_a_job_in_the_panel_or_a_narrow_pane_is_left_alone(pane):
    start, out = pane
    hub, found = start("512k", "./job.sh")
    assert hub.idle_compactor.tick(time.time() + 55 * 60) is None
    assert hub.idle_compactor.seen["gnu"]["reason"] == "a task, job or subagent shows under agy's input box"
    out("kill-server")
    hub, found = start("512k", width=70)
    assert hub.idle_compactor.tick(time.time() + 55 * 60) is None
    assert hub.idle_compactor.seen["gnu"]["reason"] == "pane is 70 columns, under 80"
    assert "Conversation compacted" not in out("capture-pane", "-p", "-t", found)


def test_a_suspended_agy_or_another_program_in_front_is_left_alone(pane, tmp_path):
    start, out = pane
    # agy suspended with Ctrl+Z: the shell is in front, agy stopped behind it.
    hub, found = start(command="bash --norc --noprofile -i")
    out("send-keys", "-t", found, f"{tmp_path / 'agy'} 512k", "Enter")
    deadline = time.monotonic() + 5
    while "ctx [" not in out("capture-pane", "-p", "-t", found) and time.monotonic() < deadline:
        time.sleep(0.05)
    # The fake reads keys raw, so suspend it the way the terminal does on ^Z.
    agy = idle_compact.harness_process(found)
    os.killpg(os.getpgid(agy), signal.SIGTSTP)
    deadline = time.monotonic() + 5
    while "Stopped" not in out("capture-pane", "-p", "-t", found) and time.monotonic() < deadline:
        time.sleep(0.05)
    assert idle_compact._stat(agy)[0] == "T"
    with pytest.raises(idle_compact.Unready, match="the program in front is bash, not agy"):
        idle_compact.harness_process(found)
    os.killpg(os.getpgid(agy), signal.SIGKILL)
    out("kill-server")
    # agy in the background, another program in front.
    hub, found = start(command=f"sh -c '{tmp_path / 'agy'} 512k & exec sleep 30'")
    assert hub.idle_compactor.tick(time.time() + 55 * 60) is None
    assert hub.idle_compactor.seen["gnu"]["reason"] == "the program in front is sleep, not agy"


def test_off_means_no_program_in_a_pane_is_run(pane, monkeypatch):
    start, out = pane
    hub, found = start("512k")
    db.set_idle_compact_settings(hub.conn, enabled=False)
    ran = []
    monkeypatch.setattr(idle_compact, "_version", lambda *a: ran.append(a))
    assert hub.idle_compactor.tick(time.time() + 55 * 60) is None
    assert hub.idle_compactor.seen["gnu"]["reason"] == "idle compaction is off"
    assert ran == []


@pytest.mark.parametrize("printed, code, found", [
    ("1.6.1\\n", 0, (1, 6, 1)),
    ("1.6.2\\n", 0, (1, 6, 2)),
    ("1.10.0\\n", 0, (1, 10, 0)),
    ("1.6.1-alpha.1\\n", 0, None),
    ("1.6.1\\n", 1, None),
    ("agy 1.6.1\\n", 0, None),
    ("1.6\\n", 0, None),
])
def test_only_the_exact_version_output_of_a_clean_run_counts(tmp_path, printed, code, found):
    """Read from the running binary, even after an update deleted its file."""
    if not shutil.which("cc"):
        pytest.skip("needs a C compiler")
    binary = build(tmp_path, printed, code, child=False)
    process = subprocess.Popen([str(binary)])
    try:
        time.sleep(0.2)
        binary.unlink()  # as an update does
        idle_compact._version.cache_clear()
        assert idle_compact._version(process.pid, "x", idle_compact._exe_id(process.pid)) == found
    finally:
        process.kill()
        process.wait()


def test_a_new_binary_under_the_same_pid_is_asked_again(tmp_path, monkeypatch):
    """exec keeps the pid and start time; the file it runs changes."""
    if not shutil.which("cc"):
        pytest.skip("needs a C compiler")
    new = build(tmp_path, "1.7.0\\n", child=False)
    new = new.rename(tmp_path / "agy-new")
    source = tmp_path / "old.c"
    source.write_text(f"""
#include <stdio.h>
#include <string.h>
#include <unistd.h>
int main(int c, char **v) {{
  if (c > 1 && !strcmp(v[1], "--version")) {{ printf("1.6.1\\n"); return 0; }}
  char line[8]; fgets(line, sizeof line, stdin);
  execl("{new}", "{new}", (char *)0); return 127;
}}
""")
    old = tmp_path / "agy"
    subprocess.run(["cc", "-o", str(old), str(source)], check=True)
    process = subprocess.Popen([str(old)], stdin=subprocess.PIPE)
    try:
        time.sleep(0.2)
        idle_compact._version.cache_clear()
        first = idle_compact._exe_id(process.pid)
        assert idle_compact._version(process.pid, "s", first) == (1, 6, 1)
        process.stdin.close()  # now it execs the new binary
        deadline = time.monotonic() + 5
        while idle_compact._exe_id(process.pid) == first and time.monotonic() < deadline:
            time.sleep(0.02)
        second = idle_compact._exe_id(process.pid)
        assert second != first
        assert idle_compact._version(process.pid, "s", second) == (1, 7, 0)
        # The file changes while it is asked: no answer.
        idle_compact._version.cache_clear()
        monkeypatch.setattr(idle_compact, "_exe_id", lambda pid: (0, 0))
        assert idle_compact._version(process.pid, "s", second) is None
    finally:
        process.kill()
        process.wait()
