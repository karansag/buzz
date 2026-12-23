"""Pure tests for snapshot capture, the restore plan, and resume commands."""

import dataclasses
import json
import os
import shutil
import subprocess
import time
import uuid
from types import SimpleNamespace

import pytest

from agent_swarm import harnesses, restore

SERVER = "100:1700000000"


@pytest.fixture(autouse=True)
def no_harness_probe(monkeypatch):
    # harness_accepts runs the installed binary; codex's --no-daemon counts as supported.
    monkeypatch.setattr(harnesses, "harness_accepts", lambda binary, flag: True)


def row(session, window, pane, pane_id, command="bash", cwd="/w", layout="L1"):
    return {"session": session, "window": window, "window_name": f"w{window}", "layout": layout,
            "pane": pane, "pane_id": pane_id, "cwd": cwd, "command": command}


def recipient(handle, pane, agent_id, flavor="claude", server=SERVER, node="n1", model=None):
    return {"user_id": handle, "tmux_pane": pane, "tmux_server": server, "node": node,
            "agent_id": agent_id, "flavor": flavor, "model": model}


def test_capture_names_only_live_agents_bound_in_this_server():
    rows = [
        row("a", 0, 0, "%1", "claude", "/repo"),
        row("a", 0, 1, "%2", "node", "/repo"),
        row("a", 1, 0, "%3", "bash", "/repo"),   # registration left on a shell
        row("b", 2, 0, "%4", "claude", "/other"),
    ]
    recipients = [
        recipient("otter", "%1", "s-otter"),
        recipient("tapir", "%2", "s-tapir", flavor="codex"),
        recipient("gone", "%3", "s-gone"),
        recipient("stale", "%4", "s-stale", server="1:1"),   # bound in an older server
        recipient("elsewhere", "%1", "s-x", node="n2"),
    ]
    snap = restore.capture(rows, recipients, "n1", SERVER)
    assert [s["name"] for s in snap["sessions"]] == ["a", "b"]
    assert [w["index"] for w in snap["sessions"][0]["windows"]] == [0, 1]
    assert {a["handle"] for a in restore.agents_in(snap)} == {"otter", "tapir"}
    assert snap["sessions"][0]["windows"][0]["panes"][1]["agent"] == {
        "handle": "tapir", "flavor": "codex", "agent_id": "s-tapir", "model": None,
        "effort": None, "effort_pinned": None}


def test_save_skips_an_unchanged_snapshot_and_pick_skips_the_running_server(tmp_path):
    snap = restore.capture([row("a", 0, 0, "%1")], [], "n1", SERVER)
    first = restore.save(snap, tmp_path)
    assert first is not None
    assert restore.save({**snap, "taken_at": "later"}, tmp_path) is None
    assert restore.pick(tmp_path, SERVER) is None
    assert restore.pick(tmp_path, "200:1800000000") == first


def test_resume_commands_match_spawn_flags():
    cmd = restore.resume_command
    assert cmd({"flavor": "claude", "agent_id": "abc", "model": "claude-opus-5-5[1m]"}) == (
        "claude --resume abc --model 'claude-opus-5-5[1m]' --permission-mode auto")
    assert cmd({"flavor": "claude", "agent_id": "abc", "model": "claude-code"}) == (
        "claude --resume abc --permission-mode auto")
    assert cmd({"flavor": "codex", "agent_id": "t1", "model": "astra"}) == (
        "codex resume t1 -c check_for_update_on_startup=false -c notice.hide_rate_limit_model_nudge=true --model astra --yolo --no-daemon")
    assert cmd({"flavor": "pi", "agent_id": "p1", "model": "/m/bonsai.gguf"}) == "pi --session p1"
    assert cmd({"flavor": "hermes", "agent_id": "h1", "model": None}) == (
        "hermes --resume h1 --yolo --accept-hooks")
    assert cmd({"flavor": "unknown", "agent_id": "x", "model": None}) is None


def test_codex_restore_always_uses_yolo(monkeypatch):
    monkeypatch.setitem(
        harnesses.HARNESSES, "codex", dataclasses.replace(harnesses.HARNESSES["codex"], launch_args=""))
    command = restore.resume_command({"flavor": "codex", "agent_id": "saved-session"})
    assert command == (
        "codex resume saved-session -c check_for_update_on_startup=false -c notice.hide_rate_limit_model_nudge=true --yolo --no-daemon")


def snapshot_of(rows, recipients):
    return restore.capture(rows, recipients, "n1", SERVER)


def test_plan_recreates_a_missing_session_with_panes_layout_and_agents():
    snap = snapshot_of(
        [row("a", 3, 0, "%1", "claude", "/r1", "LAYOUT"), row("a", 3, 1, "%2", "bash", "/r2", "LAYOUT")],
        [recipient("otter", "%1", "s1")],
    )
    steps = restore.plan(snap, live=[])
    assert [s.argv[0] if s.argv else "launch" for s in steps] == [
        "new-session", "set-window-option", "split-window", "select-layout", "select-layout", "launch"]
    assert steps[0].place == ("a", 3)
    assert steps[2].argv == ["split-window", "-d", "-t", "=a:3.0", "-c", "/r2"]
    assert steps[4].argv[-1] == "LAYOUT"
    assert steps[5].target == "=a:3.0"
    assert (steps[5].cwd, steps[5].launch) == ("/r1", "claude --resume s1 --permission-mode auto")
    assert steps[5].shown == f"cd /r1 && {steps[5].launch}"


def test_plan_adds_a_missing_window_to_an_existing_session():
    snap = snapshot_of([row("a", 0, 0, "%1"), row("a", 2, 0, "%2", "claude")],
                       [recipient("otter", "%2", "s1")])
    steps = restore.plan(snap, live=[row("a", 0, 0, "%9")])
    assert steps[0].argv[:4] == ["new-window", "-d", "-t", "=a:2"]
    assert steps[2].target == "=a:2.0"


def test_plan_reuses_only_a_bare_shell_at_the_old_position():
    snap = snapshot_of(
        [row("a", 0, 0, "%1", "claude"), row("a", 0, 1, "%2", "claude"), row("a", 0, 2, "%3", "claude")],
        [recipient("otter", "%1", "s1"), recipient("tapir", "%2", "s2"), recipient("mole", "%3", "s3")],
    )
    # After tmux-resurrect: same positions, new ids; one pane runs vim, one is missing.
    live = [row("a", 0, 0, "%7", "bash"), row("a", 0, 1, "%8", "vim")]
    steps = restore.plan(snap, live)
    assert steps[0].launch.endswith("claude --resume s1 --permission-mode auto")
    assert steps[0].target == "=a:0.0"
    assert "running vim" in steps[1].describe and steps[1].launch is None
    assert "without that pane" in steps[2].describe and steps[2].launch is None


def test_snapshot_round_trips_through_json(tmp_path):
    snap = snapshot_of([row("a", 0, 0, "%1", "claude")], [recipient("otter", "%1", "s1")])
    path = restore.save(snap, tmp_path)
    assert restore.plan(json.loads(path.read_text()), []) == restore.plan(snap, [])


def test_plan_never_starts_a_session_that_is_already_running():
    snap = snapshot_of([row("a", 0, 0, "%1", "claude"), row("a", 1, 0, "%2", "claude")],
                       [recipient("otter", "%1", "s1"), recipient("tapir", "%2", "s2")])
    steps = restore.plan(snap, live=[], running={"s1"})
    assert [s.describe for s in steps if s.launch is None and s.argv is None] == [
        "skip otter (claude) at a:0.0: its session is already running"]
    assert [s.target for s in steps if s.launch] == ["=a:1.0"]


def test_running_sessions_reads_the_hub_and_the_process_list(monkeypatch):
    class Done:
        stdout = "claude --resume s3 --permission-mode auto\nbash\n"
    monkeypatch.setattr(restore.subprocess, "run", lambda *a, **k: Done())
    recipients = [
        {"agent_id": "s1", "alive": True},
        {"agent_id": "s2", "alive": False},
        {"agent_id": "s3", "alive": False},
        {"agent_id": None, "alive": True},
    ]
    assert restore.running_sessions(recipients) == {"s1", "s3"}


def test_running_sessions_includes_snapshot_agents_no_longer_registered(monkeypatch):
    monkeypatch.setattr(restore.subprocess, "run", lambda *a, **k: SimpleNamespace(
        stdout="claude --resume forgotten --permission-mode auto\n"))
    assert restore.running_sessions([], [{"agent_id": "forgotten"}]) == {"forgotten"}


def test_plan_resumes_a_linked_session_only_once():
    snap = snapshot_of([row("a", 0, 0, "%1", "claude"), row("b", 0, 0, "%1", "claude")],
                       [recipient("otter", "%1", "s1")])
    assert len([s for s in restore.plan(snap, []) if s.launch]) == 1


def test_save_keeps_changes_made_in_the_same_second(tmp_path):
    snap = snapshot_of([row("a", 0, 0, "%1")], [])
    first = restore.save(snap, tmp_path)
    snap["sessions"][0]["windows"][0]["panes"][0]["cwd"] = "/other"
    second = restore.save(snap, tmp_path)
    assert first != second
    assert len(list(tmp_path.glob("*.json"))) == 2
    assert not list(tmp_path.glob("*.tmp"))


def test_apply_stops_a_failed_window_but_continues_other_windows(monkeypatch):
    calls = []

    def run(argv, **kwargs):
        calls.append(argv)
        if "new-session" in argv:
            raise subprocess.CalledProcessError(1, argv, stderr="bad directory")
        return SimpleNamespace(stdout="")

    monkeypatch.setattr(restore.subprocess, "run", run)
    steps = [
        restore.Step("create", argv=["new-session"], window="=a:0"),
        restore.Step("launch", target="=a:0.0", launch="should not run", window="=a:0"),
        restore.Step("other", argv=["select-layout"], window="=b:0"),
    ]
    assert restore.apply(steps, 0).failed == 1
    assert calls == [["tmux", "new-session"], ["tmux", "select-layout"]]


def test_apply_checks_shell_again_and_uses_immutable_pane_id(monkeypatch):
    calls = []

    def run(argv, **kwargs):
        calls.append(argv)
        return SimpleNamespace(stdout="%42\tbash\n")

    monkeypatch.setattr(restore.subprocess, "run", run)
    assert restore.apply([restore.Step("launch", target="=a:0.0", launch="echo ok")], 0).failed == 0
    assert calls[-2:] == [
        ["tmux", "send-keys", "-t", "%42", "-l", "echo ok"],
        ["tmux", "send-keys", "-t", "%42", "C-m"],
    ]
    calls.clear()
    monkeypatch.setattr(restore.subprocess, "run", lambda *a, **k: SimpleNamespace(stdout="%42\tvim\n"))
    assert restore.apply([restore.Step("launch", target="=a:0.0", launch="echo ok")], 0).failed == 1


@pytest.fixture
def isolated_tmux(monkeypatch, tmp_path):
    if not shutil.which("tmux"):
        pytest.skip("tmux is not installed")
    sock = "restore-test-" + uuid.uuid4().hex
    original = subprocess.run

    def t(*args):
        return original(["tmux", "-L", sock, "-f", "/dev/null", *args],
                        capture_output=True, text=True, check=True, timeout=10).stdout

    def run(argv, **kwargs):
        if argv[0] == "tmux":
            argv = ["tmux", "-L", sock, "-f", "/dev/null", *argv[1:]]
        return original(argv, **kwargs)

    monkeypatch.setattr(restore.subprocess, "run", run)
    try:
        # Plain sh in every pane: a login shell would run this user's startup
        # files, which take over ten seconds on a busy host. No home either:
        # ~/.bashrc would put the real harnesses first in PATH again.
        t("start-server", ";", "set-option", "-g", "default-command", "exec /bin/sh", ";",
          "set-environment", "-g", "HOME", str(tmp_path / "no-home"), ";",
          "new-session", "-d", "-s", "keeper")
        yield t
    finally:
        t("kill-server")


@pytest.mark.parametrize("pane_base", [0, 1])
def test_restore_nine_panes_with_saved_numbering_and_directories(isolated_tmux, tmp_path, pane_base):
    t = isolated_tmux
    t("set-option", "-g", "base-index", "1")
    t("new-session", "-d", "-s", "saved", "-x", "220", "-y", "80", "-c", str(tmp_path))
    t("set-window-option", "-t", "=saved:1", "pane-base-index", str(pane_base))
    for _ in range(8):
        t("split-window", "-d", "-t", "=saved:1", "-c", str(tmp_path))
        t("select-layout", "-t", "=saved:1", "tiled")
    before = [r for r in restore.read_layout() if r["session"] == "saved"]
    snap = restore.capture(before, [], "test", SERVER)
    t("kill-session", "-t", "=saved")
    t("set-window-option", "-g", "pane-base-index", str(1 - pane_base))
    t("set-option", "-g", "base-index", "0")
    assert restore.apply(restore.plan(snap, restore.read_layout()), 0).failed == 0
    after = [r for r in restore.read_layout() if r["session"] == "saved"]
    assert len(after) == 9
    assert [(r["window"], r["pane"], r["cwd"]) for r in after] == [
        (r["window"], r["pane"], r["cwd"]) for r in before]
    assert restore.plan(snap, restore.read_layout()) == []


HUNG = 60


def wait_until(ready, what):
    """Wait for a real process to get somewhere. The limit only ends a hung test."""
    deadline = time.monotonic() + HUNG
    while not ready():
        assert time.monotonic() < deadline, f"timed out waiting for {what}"
        time.sleep(0.02)


def clock_that_waits_for(monkeypatch, ready):
    """Give restore a clock that moves only when it sleeps, and only once
    `ready()`: its limits then never run out on a pane that is merely slow.
    Before anything is typed, it only waits for a new pane's shell."""
    deadline = time.monotonic() + HUNG
    now, typed, type_launch = [0.0], [], restore._type_launch

    def typing(*args):
        restore._bare_shell(args[0])
        typed.append(True)
        type_launch(*args)

    monkeypatch.setattr(restore, "_type_launch", typing)

    def sleep(seconds):
        if not typed:
            assert time.monotonic() < deadline, "timed out waiting for the new pane's shell"
            time.sleep(0.02)
            return
        wait_until(ready, "the launched commands")
        now[0] += seconds

    monkeypatch.setattr(restore, "time", SimpleNamespace(monotonic=lambda: now[0], sleep=sleep, time=time.time))


def pane_command(t, pane):
    return t("display-message", "-p", "-t", pane, "#{pane_current_command}").strip()


def test_apply_registers_each_resumed_agent_once_its_harness_runs(isolated_tmux, monkeypatch, tmp_path):
    t = isolated_tmux
    t("new-session", "-d", "-s", "work")
    t("split-window", "-d", "-t", "=work:0")
    registered = []

    def register(pane, agent, token, process):
        registered.append((pane, agent["handle"]))
        return None

    exited = tmp_path / "exited"
    # Made-up commands only: a real resume here would start a second copy of
    # a live session.
    steps = [
        restore.Step("resume a", target="=work:0.0", launch="exec sleep 30", agent={"handle": "a"}),
        restore.Step("resume b", target="=work:0.1", launch=f"true; : > {exited}", agent={"handle": "b"}),
    ]
    panes = t("list-panes", "-t", "=work:0", "-F", "#{pane_id}").split()
    wait_until(lambda: all(pane_command(t, p) == "sh" for p in panes), "the panes' shells")
    clock_that_waits_for(monkeypatch, lambda: pane_command(t, panes[0]) == "sleep" and exited.exists())
    lines = []
    assert restore.apply(steps, 0, register=register, wait=10, log=lines.append, settle=1).failed == 1
    # b's command exits at once and leaves a shell, so it is not registered:
    # the hub would paste messages into that shell as commands.
    assert registered == [(panes[0], "a")]
    assert any(line.startswith(f"FAILED b at {panes[1]}") for line in lines)


# What Claude Code 2.1 draws when it starts in a folder it has no saved trust
# for, such as the home folder (whose trust it never saves).
CLAUDE_TRUST_SCREEN = """\
 Accessing workspace:
 /home/karan
 Quick safety check: Is this a project you created or one you trust?
 Claude Code'll be able to read, edit, and execute files here.
 ❯ No, exit
   Yes, I trust this folder
 Enter to confirm · Esc to cancel
"""


def test_apply_reports_an_agent_held_at_a_trust_prompt_and_still_registers_it(isolated_tmux, monkeypatch, tmp_path):
    t = isolated_tmux
    t("new-session", "-d", "-s", "work")
    screen = tmp_path / "screen.txt"
    screen.write_text(CLAUDE_TRUST_SCREEN)
    registered = []
    steps = [restore.Step("resume a", target="=work:0.0", agent={"handle": "a"},
                          launch=f"cat {screen}; exec sleep 30")]
    lines = []
    wait_until(lambda: pane_command(t, "=work:0.0") == "sh", "the pane's shell")
    clock_that_waits_for(monkeypatch, lambda: pane_command(t, "=work:0.0") == "sleep"
                         and "Esc to cancel" in t("capture-pane", "-p", "-t", "=work:0.0"))
    outcome = restore.apply(steps, 0, register=lambda pane, agent, *_: registered.append(agent["handle"]),
                            wait=10, log=lines.append, settle=3)
    assert (outcome.failed, outcome.blocked) == (0, 1)
    assert outcome.summary() == "done, 1 waiting at a trust prompt"
    # Registered, so the dashboard shows it waiting; the hub holds messages back.
    assert registered == ["a"]
    blocked = next(line for line in lines if line.startswith("BLOCKED a"))
    assert "Claude's workspace trust prompt for /home/karan" in blocked


def hub_row(handle="smew-claude-opus-karanslinux", **kw):
    return {"user_id": handle, "node": "here", "flavor": "claude", "agent_id": "sid-1",
            "model": None, "tmux_pane": "%5", "tmux_server": "srv", **kw}


def test_find_agent_takes_a_full_handle_or_an_unambiguous_first_part():
    rows = [hub_row(), hub_row("smewlet"), hub_row("otter-codex-a"), hub_row("otter-codex-b"), hub_row("otter")]
    assert restore.find_agent(rows, "smew")[0]["user_id"] == "smew-claude-opus-karanslinux"
    assert restore.find_agent(rows, "smew-claude-opus-karanslinux")[0]["user_id"] == "smew-claude-opus-karanslinux"
    assert restore.find_agent(rows, "otter")[0]["user_id"] == "otter"  # exact beats a prefix
    assert restore.find_agent(rows, "otter-codex") == (None, "otter-codex could mean otter-codex-a, otter-codex-b; give the full handle")
    assert restore.find_agent(rows, "smewl") == (None, "no agent named smewl")


def write_snapshot(directory, cwd="/work/dir", agent_id="sid-1"):
    directory.mkdir(exist_ok=True)
    snap = {"version": 1, "node": "here", "tmux_server": "old", "taken_at": "t", "sessions": [
        {"name": "system", "windows": [{"index": 0, "name": "agents", "layout": "x", "panes": [
            {"index": 0, "cwd": cwd, "command": "claude",
             "agent": {"handle": "smew", "flavor": "claude", "agent_id": agent_id, "model": None}}]}]}]}
    (directory / "20261101T000000000000.json").write_text(json.dumps(snap))


def live_pane(pane_id="%5", command="bash", cwd="/elsewhere", session="system"):
    return {"session": session, "window": 0, "window_name": "agents", "layout": "x", "pane": 0,
            "pane_id": pane_id, "cwd": cwd, "command": command}


def test_plan_one_resumes_into_its_own_pane_once_it_is_back_at_a_shell(tmp_path):
    write_snapshot(tmp_path)
    steps, why = restore.plan_one(hub_row(), [live_pane()], "here", "srv", set(), tmp_path)
    assert why is None and len(steps) == 1
    # The folder the session ran in (from the snapshot), not where the shell is now.
    assert steps[0].target == "%5"
    assert steps[0].shown.startswith("cd /work/dir && claude --resume sid-1")
    assert steps[0].agent["handle"] == "smew-claude-opus-karanslinux"


def test_plan_one_refuses_what_it_must_not_touch(tmp_path):
    write_snapshot(tmp_path)
    plan = lambda r, live=(), running=frozenset(): restore.plan_one(r, list(live), "here", "srv", set(running), tmp_path)
    assert plan(hub_row(), [live_pane(command="vim")]) == ([], "its pane %5 is running vim; restore leaves it alone")
    assert plan(hub_row(), running={"sid-1"})[1].startswith("smew-claude-opus-karanslinux is already running")
    assert plan(hub_row(node="mac"))[1] == "smew-claude-opus-karanslinux runs on mac; run restore there"
    assert plan(hub_row(agent_id=None))[1] == "smew-claude-opus-karanslinux has no saved session to resume"
    assert plan(hub_row(flavor="generic"))[1] == "no resume command for generic"
    steps, why = restore.plan_one(hub_row(), [], "here", "srv", set(), tmp_path / "none")
    assert steps == [] and "knows its folder" in why


def test_plan_one_puts_an_agent_whose_pane_is_gone_in_a_new_window_where_it_ran(tmp_path):
    write_snapshot(tmp_path)
    # Its pane id is from an earlier tmux server, so a live %5 is someone else's.
    steps, why = restore.plan_one(hub_row(tmux_server="old"), [live_pane(command="vim")], "here", "srv", set(), tmp_path)
    assert why is None
    assert steps[0].argv[:5] == ["new-window", "-d", "-P", "-F", "#{pane_id}"]
    assert steps[0].argv[-2:] == ["-c", "/work/dir"]
    assert steps[1].target is None and steps[1].shown.startswith("cd /work/dir && claude --resume sid-1")
    steps, _ = restore.plan_one(hub_row(tmux_server="old"), [], "here", "srv", set(), tmp_path)
    assert steps[0].argv[:7] == ["new-session", "-d", "-P", "-F", "#{pane_id}", "-s", "system"]


def test_restore_one_agent_into_a_new_window_end_to_end(isolated_tmux, monkeypatch, tmp_path):
    t = isolated_tmux
    t("new-session", "-d", "-s", "system")
    folder = tmp_path / "project"
    folder.mkdir()
    write_snapshot(tmp_path / "snaps", cwd=str(folder))
    steps, why = restore.plan_one(hub_row(tmux_server="old"), restore.read_layout(), "here", "srv", set(), tmp_path / "snaps")
    assert why is None
    # Made-up command in place of the real resume: never resume a real session in a test.
    # It only carries Claude's name.
    steps[1].launch = "exec bash -c 'exec -a claude sleep 30'"
    registered = []
    clock_that_waits_for(monkeypatch, lambda: "claude" in t(
        "list-panes", "-s", "-t", "=system", "-F", "#{pane_current_command}").split())
    outcome = restore.apply(steps, 0, register=lambda pane, agent, *_: registered.append(pane), wait=10,
                            log=lambda line: None, settle=1)
    assert (outcome.failed, outcome.blocked) == (0, 0)
    panes = t("list-panes", "-s", "-t", "=system", "-F", "#{pane_id} #{pane_current_path} #{pane_current_command}").splitlines()
    assert len(panes) == 2
    new = panes[1].split()
    assert registered == [new[0]] and new[1:] == [str(folder), "claude"]


def test_a_harness_name_is_a_stand_in_even_in_an_interactive_bash(isolated_tmux, _harness_stand_ins, tmp_path):
    """Only looked up, never run: if this fails, the name is the real program."""
    found = tmp_path / "found"
    pane = isolated_tmux("new-session", "-d", "-P", "-F", "#{pane_id}", "exec bash -i").strip()
    isolated_tmux("send-keys", "-t", pane, f"command -v claude > {found}; echo end >> {found}", "C-m")
    wait_until(lambda: found.exists() and "end" in found.read_text(), "the lookup")
    assert found.read_text().split() == [str(_harness_stand_ins[0] / "claude"), "end"]


def test_a_stand_in_notes_that_it_was_run(_harness_stand_ins, _no_real_harness):
    subprocess.run([_harness_stand_ins[0] / "claude", "--resume", "sid-1"])
    assert _no_real_harness.read_text() == "claude --resume sid-1\n"
    _no_real_harness.write_text("")  # this once it was meant


def shows(monkeypatch, *commands, then="%7"):
    """Restore into =work:0.0, which is pane %7 at the first look and `then`
    after it. tmux answers with these commands, the last one for good."""
    now, left, typed, looks = [0.0], list(commands), [], []

    def run(argv, **kwargs):
        pane = argv[argv.index("-t") + 1]
        if argv[1] == "send-keys":
            typed.append((pane, argv[-1]))
            return subprocess.CompletedProcess(argv, 0, "", "")
        if pane == "=work:0.0":
            pane = then if looks else "%7"
        looks.append(pane)
        command = left.pop(0) if len(left) > 1 else left[0]
        return subprocess.CompletedProcess(argv, 0, f"{pane}\t{command}\n", "")

    monkeypatch.setattr(restore.subprocess, "run", run)
    monkeypatch.setattr(restore, "time", SimpleNamespace(
        monotonic=lambda: now[0], sleep=lambda seconds: now.__setitem__(0, now[0] + seconds)))
    step = restore.Step("resume a", target="=work:0.0", launch="claude --resume s", agent={"handle": "a"})
    lines = []
    return restore.apply([step], 0, log=lines.append), typed, lines, now[0]


def test_a_new_pane_that_still_shows_tmux_is_waited_for(monkeypatch):
    outcome, typed, _, waited = shows(monkeypatch, "tmux", "tmux", "tmux", "bash")
    assert outcome.failed == 0 and typed == [("%7", "claude --resume s"), ("%7", "C-m")] and 0 < waited < 1


def test_only_the_pane_seen_first_is_waited_for(monkeypatch):
    """serval: it moved during the wait, and the pane now at its position got the keys."""
    _, typed, _, _ = shows(monkeypatch, "tmux", "bash", then="%99")
    assert {pane for pane, _ in typed} == {"%7"}


def test_a_pane_that_closes_during_the_wait_is_refused(isolated_tmux, monkeypatch):
    t = isolated_tmux
    first = t("new-session", "-d", "-P", "-F", "#{pane_id}", "-s", "work").strip()
    other = t("split-window", "-d", "-P", "-F", "#{pane_id}", "-t", first).strip()
    wait_until(lambda: pane_command(t, other) == "sh", "the other pane's shell")
    run, looks = restore.subprocess.run, []

    def closing(argv, **kwargs):
        out = run(argv, **kwargs)
        if argv[:2] == ["tmux", "display-message"] and not looks:
            looks.append(out.stdout.split("\t")[0])
            out.stdout = f"{first}\ttmux\n"  # as if its shell had not started yet
            t("kill-pane", "-t", first)
        return out

    monkeypatch.setattr(restore.subprocess, "run", closing)
    step = restore.Step("resume a", target="=work:0.0", launch="echo typed", agent={"handle": "a"})
    outcome = restore.apply([step], 0, log=lambda line: None)
    assert looks == [first] and outcome.failed == 1
    assert t("display-message", "-p", "-t", "=work:0.0", "#{pane_id}").strip() == other
    assert "typed" not in t("capture-pane", "-p", "-t", other)


def test_the_waiting_clock_ends_for_a_pane_that_never_gets_a_shell(monkeypatch):
    monkeypatch.setitem(globals(), "HUNG", 0.1)
    monkeypatch.setattr(restore.subprocess, "run",
                        lambda argv, **kwargs: subprocess.CompletedProcess(argv, 0, "%7\ttmux\n", ""))
    clock_that_waits_for(monkeypatch, lambda: True)
    with pytest.raises(AssertionError, match="new pane's shell"):
        restore.apply([restore.Step("resume a", target="%7", launch="x", agent={"handle": "a"})], 0)


@pytest.mark.parametrize("command, waits", [("tmux", True), ("vim", False)])
def test_a_pane_that_is_not_at_a_shell_is_left_alone(monkeypatch, command, waits):
    outcome, typed, lines, waited = shows(monkeypatch, command)
    assert outcome.failed == 1 and typed == [] and "no longer a bare shell" in lines[0]
    assert (restore.PANE_WAIT <= waited < restore.PANE_WAIT + 1) if waits else waited == 0


def test_plan_one_uses_the_hub_recorded_folder_without_a_snapshot(tmp_path):
    steps, why = restore.plan_one(hub_row(cwd="/work/smew"), [], "here", "srv", set(), tmp_path / "none")
    assert why is None
    assert steps[0].argv[:2] == ["new-session", "-d"] and "/work/smew" in steps[0].argv
    assert steps[1].shown.startswith("cd /work/smew && ")


class SlowShell:
    """A pane whose bash sits in its startup file until released."""

    def __init__(self, t, folder, name, helper=None):
        self.t, self.name, self.gate, self.end = t, name, folder / f"{name}.gate", folder / f"{name}.end"
        os.mkfifo(self.gate)
        os.mkfifo(self.end)
        rc = folder / f"{name}.rc"
        # `read` is a builtin: the pane keeps showing bash. With `set -m` it
        # then shows the helper, as for any command typed at a prompt.
        rc.write_text(f"read line < {self.gate}\n" + (f"set -m\n{helper}\n" if helper else ""))
        self.pane, self.tty = t("new-session", "-d", "-P", "-F", "#{pane_id} #{pane_tty}", "-s", name,
                                f"exec bash --rcfile {rc} -i").split()
        wait_until(lambda: self.runs("bash"), "the pane's shell")

    def runs(self, command):
        return pane_command(self.t, self.pane) == command

    def step(self, launch=None):
        """Resume a made-up agent here: one that runs until `exit`, by default."""
        return restore.Step(f"resume {self.name}", target=self.pane, launch=launch or f"cat {self.end}",
                            agent={"handle": self.name})

    # Each returns what to do and when it is done, for `at` below.
    def start(self):
        return lambda: self.gate.write_text("go\n"), lambda: self.runs("cat")

    def start_with_nothing_to_run(self):
        return lambda: self.gate.write_text("go\n"), lambda: not restore._shell_starting(self.tty)

    def exit(self):
        return lambda: self.end.write_text(""), lambda: self.runs("bash")


@pytest.fixture
def slow(isolated_tmux, monkeypatch, tmp_path):
    """Slow shells, and a clock for restore that moves only when it sleeps.

    `at(seconds, what)` does `what` once that much of its time has passed and
    holds the clock until it is done, so nothing depends on this machine's speed.
    """
    now, events = [0.0], []

    def sleep(seconds):
        now[0] += seconds
        while events and now[0] >= events[0][0]:
            _, (act, done) = events.pop(0)
            act()
            wait_until(done, "the pane")

    monkeypatch.setattr(restore, "time", SimpleNamespace(monotonic=lambda: now[0], sleep=sleep, time=time.time))

    def restored(*steps, stagger=0):
        registered, lines = {}, []
        outcome = restore.apply(list(steps), stagger, log=lines.append,
                                register=lambda _, agent, *_more: registered.update({agent["handle"]: now[0]}))
        assert not events
        return outcome.failed, registered, "\n".join(line for line in lines if "FAILED" in line)

    return SimpleNamespace(now=now, restored=restored, shell=lambda name, **kw: SlowShell(isolated_tmux, tmp_path, name, **kw),
                           at=lambda seconds, what: events.append((seconds, what)))


def test_an_agent_whose_shell_starts_late_is_registered(slow):
    a = slow.shell("a")
    slow.at(70, a.start())
    failed, registered, why = slow.restored(a.step())
    assert failed == 0, why
    # Watched from its late start for as long as any other.
    assert registered == {"a": 70 + restore.SETTLE}


def test_an_agent_that_starts_late_and_exits_is_not_registered(slow):
    a = slow.shell("a")
    slow.at(70, a.start())
    slow.at(73, a.exit())
    failed, registered, why = slow.restored(a.step())
    assert (failed, registered) == (1, {}) and "started and exited" in why


def test_each_late_agent_of_a_batch_is_watched_from_its_own_start(slow):
    a, b, c = (slow.shell(name) for name in "abc")
    slow.at(55, a.start())
    slow.at(67, b.start())
    slow.at(68, c.start())
    slow.at(69, b.exit())
    failed, registered, why = slow.restored(a.step(), b.step(), c.step())
    assert (failed, registered) == (1, {"a": 65, "c": 78})
    assert "FAILED b" in why and "started and exited" in why


def test_an_agent_that_starts_between_two_launches_is_watched_from_then(slow):
    a, b = slow.shell("a"), slow.shell("b")
    slow.at(40, a.start())
    slow.at(46, b.start())
    slow.at(48, a.exit())
    failed, registered, why = slow.restored(a.step(), b.step(), stagger=45)
    assert (failed, registered) == (1, {"b": 56}) and "FAILED a" in why


def test_an_agent_is_registered_while_later_ones_are_still_launched(slow):
    a, b = slow.shell("a"), slow.shell("b")
    slow.at(1, a.start())
    slow.at(46, b.start())
    assert slow.restored(a.step(), b.step(), stagger=45)[:2] == (0, {"a": 11, "b": 56})


def test_a_late_shell_that_starts_no_harness_is_reported(slow):
    a = slow.shell("a")
    slow.at(70, a.start_with_nothing_to_run())
    failed, registered, why = slow.restored(a.step("true"))
    assert (failed, registered) == (1, {}) and "did not start within" in why
    assert slow.now[0] <= 70 + restore.SHELL_GRACE + 1


def test_shells_that_never_finish_starting_share_one_wait(slow):
    shells = [slow.shell(name) for name in "abc"]
    failed, registered, why = slow.restored(*(s.step() for s in shells), stagger=5)
    assert (failed, registered) == (3, {}) and why.count("did not start within") == 3
    last_launch = 10
    assert restore.SHELL_WAIT <= slow.now[0] <= last_launch + restore.SHELL_WAIT + restore.SHELL_GRACE + 1
    # The hub was told to expect at least this long.
    assert slow.now[0] + restore.SETTLE < restore.time_limit(3, 5)


def test_a_ready_shell_that_starts_no_harness_is_reported_without_the_longer_wait(slow):
    a = slow.shell("a")
    slow.at(1, a.start_with_nothing_to_run())
    failed, registered, _ = slow.restored(a.step("true"))
    assert (failed, registered) == (1, {})
    assert slow.now[0] <= restore.WAIT + 1


def claude_step(shell):
    """Resume an agent known to be Claude; the program only carries its name."""
    step = shell.step(f"(exec -a claude cat {shell.end})")
    step.agent["flavor"] = "claude"
    return step


def test_a_program_run_by_the_shells_startup_is_not_taken_for_the_agent(slow, tmp_path):
    os.mkfifo(tmp_path / "helper")
    a = slow.shell("a", helper=f"tail -n 1 {tmp_path}/helper")
    slow.at(20, (lambda: a.gate.write_text("go\n"), lambda: a.runs("tail")))
    slow.at(60, (lambda: (tmp_path / "helper").write_text(""), lambda: a.runs("claude")))
    failed, registered, why = slow.restored(claude_step(a))
    assert failed == 0, why
    assert registered == {"a": 60 + restore.SETTLE}


def test_a_startup_program_that_never_ends_is_reported(slow, tmp_path):
    os.mkfifo(tmp_path / "helper")
    a = slow.shell("a", helper=f"tail -n 1 {tmp_path}/helper")
    slow.at(20, (lambda: a.gate.write_text("go\n"), lambda: a.runs("tail")))
    failed, registered, why = slow.restored(claude_step(a))
    assert (failed, registered) == (1, {}) and "expected claude, but the pane runs tail" in why
    assert slow.now[0] <= restore.SHELL_WAIT + restore.SHELL_GRACE + 1
