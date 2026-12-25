"""An agy that does not register itself is registered by the lock it holds (agy_session)."""

import os
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest

from agent_swarm import agy_session, db, ending, first_delivery, harnesses, node, nodes, occupant, restore, tmux
from agent_swarm.agy_session import Open
from tests.test_first_message import given  # noqa: F401
from tests.test_handoff import fake_homes  # noqa: F401

ONE, TWO, OLD = (f"{n * 8}-2222-3333-4444-555555555555" for n in "123")
HOLD = """
import fcntl, sys, time
files = []
for how, path in zip(sys.argv[1::2], sys.argv[2::2]):
    files.append(open(path, "w"))
    if how != "open": fcntl.flock(files[-1], fcntl.LOCK_EX if how == "write" else fcntl.LOCK_SH)
print("ready", flush=True); time.sleep(60)
"""


# ---------- on the agent's machine ----------

@pytest.fixture
def holds(tmp_path, monkeypatch):
    """Starts a process that holds these files: (how, folder, name)."""
    monkeypatch.setattr(harnesses, "home", lambda flavor: tmp_path / "agy")
    started = []

    def start(*files):
        args = []
        for how, folder, name in files:
            (tmp_path / folder).mkdir(parents=True, exist_ok=True)
            args += [how, str(tmp_path / folder / name)]
        started.append(subprocess.Popen([sys.executable, "-c", HOLD, *args], stdout=subprocess.PIPE, text=True))
        assert started[-1].stdout.readline() == "ready\n"
        return str(started[-1].pid)

    yield start
    for process in started:
        process.kill()
        process.wait()


def test_only_a_write_lock_on_a_conversation_of_this_agy_folder_counts(holds):
    there = "agy/presence"
    pid = holds(("write", there, f"{ONE}.lock"), ("read", there, f"{TWO}.lock"), ("open", there, f"{OLD}.lock"),
                ("write", there, "other.lock"), ("write", "agy2/presence", f"{TWO}.lock"), ("write", "agy", f"{TWO}.lock"))
    assert agy_session.locked(pid) == {ONE}
    more = {f"{n * 8}-2222-3333-4444-555555555555" for n in "45"}  # the first process still holds its own
    assert agy_session.locked(holds(*(("write", there, f"{each}.lock") for each in more))) == more
    assert agy_session.locked(holds()) == set()
    with pytest.raises(agy_session.Unknown, match="cannot be read"):
        agy_session.locked("999999999")


A, B = occupant.Occupant("7", "then", 1.0), occupant.Occupant("7", "later", 2.0)


@pytest.mark.parametrize("processes, locks, why", [
    ([A, A], [{ONE}, {ONE}], None), ([None], [], "not the one"), ([A], [set()], "no open conversation"),
    ([A], [{ONE, TWO}], "more than one"), ([A, None], [{ONE}], "not the one"), ([A, B], [{ONE}, {ONE}], "another agy"),
    ([A, A], [{ONE}, {TWO}], "another conversation")])
def test_the_process_and_its_lock_are_the_same_before_and_after_the_log(monkeypatch, processes, locks, why):
    seen, held, order = iter(processes), iter(locks), []
    monkeypatch.setattr(occupant, "of_launch", lambda pane, flavor, token: (
        (found := next(seen)), None if found else "the agy in its pane is not the one that was launched"))
    monkeypatch.setattr(agy_session, "locked", lambda pid: order.append("lock") or next(held))
    monkeypatch.setattr(first_delivery, "check", lambda *a: order.append(a) or "whole")
    here = nodes.LocalNode("here")
    if why:
        with pytest.raises(nodes.Unavailable, match=why):
            here.agy_session("%1", "token", "plan", "message")
        return
    assert here.agy_session("%1", "token", "plan", "message") == Open(ONE, "7:then", "whole")
    assert order == ["lock", (ONE, "plan", "message"), "lock"]


def test_the_hub_asks_the_agents_own_machine(monkeypatch):
    there = nodes.LocalNode("mini")
    client = node.Executor.__new__(node.Executor)
    client.local = there
    remote = nodes.RemoteNode.__new__(nodes.RemoteNode)
    remote.name, remote.features = "mini", frozenset({"agy_session"})
    monkeypatch.setattr(remote, "_call", lambda kind, ttl, **args: client._execute("op", kind, args, None), raising=False)
    monkeypatch.setattr(nodes.LocalNode, "agy_session", lambda *a: Open(ONE, "7:then", "cut"))
    assert remote.names_agy_session() and remote.agy_session("%1", "token", "plan", "message") == Open(ONE, "7:then", "cut")

    def cannot(*a):
        raise nodes.Unavailable("its agy shows no open conversation")
    monkeypatch.setattr(nodes.LocalNode, "agy_session", cannot)
    with pytest.raises(nodes.Unavailable, match="no open conversation"):
        remote.agy_session("%1", "token")
    remote.features = frozenset()
    assert not remote.names_agy_session()


@pytest.mark.parametrize("flavor", ["agy", "claude"])
def test_a_restarted_agy_starts_when_the_old_one_has_ended(monkeypatch, tmp_path, flavor):
    """Else it does not get the lock, which the old one still holds."""
    old = subprocess.Popen([sys.executable, "-c", "import time; print('up', flush=True); time.sleep(0.6); print('ended', flush=True)"],
                           stdout=(tmp_path / "said").open("w"))
    threading.Thread(target=old.wait, daemon=True).start()  # as tmux does, else it stays a zombie
    here, launched = nodes.LocalNode("here"), []
    snapshot = nodes.PaneSnapshot("server", frozenset({"%1"}), frozenset({"%1"}), {})
    monkeypatch.setattr(here, "snapshot", lambda: snapshot)
    monkeypatch.setattr(nodes.PaneSnapshot, "epoch", lambda self, pane: "server")
    monkeypatch.setattr(occupant, "read", lambda pane, flavor: (occupant.Occupant(str(old.pid), "then", 1.0), None))
    monkeypatch.setattr(occupant, "refusal", lambda pane, expected: None)
    monkeypatch.setattr(tmux, "respawn_pane", lambda pane, cwd, launch: (launched.append(launch) or True, None))
    expected = occupant.Expected(flavor, ONE, None, None, None, True)
    assert here.respawn("op", "%1", "server", str(tmp_path), f"(echo new >> {tmp_path / 'said'})", expected).ok
    if flavor != "agy":
        assert "kill -0" not in launched[0]
        return
    assert (ending._folder() / ONE).read_text() == f"{old.pid}:then"
    subprocess.run(["bash", "-c", launched[0]], check=True, timeout=20)
    assert (tmp_path / "said").read_text().split() == ["up", "ended", "new"]


def test_no_second_agy_starts_while_the_old_one_does_not_end(monkeypatch):
    monkeypatch.setattr(nodes, "END_WAIT", 1)
    old = subprocess.Popen(["sleep", "60"])
    try:
        ran = subprocess.run(["bash", "-c", f"{nodes._once_ended(occupant.Occupant(str(old.pid), 'then', 1.0))}echo new"],
                             capture_output=True, text=True, timeout=20)
    finally:
        old.kill()
        old.wait()
    assert ran.returncode == 1 and f"process {old.pid}" in ran.stdout and "new\n" not in ran.stdout


@pytest.fixture
def old():
    """An agy that a restart replaced and that does not end."""
    process = subprocess.Popen(["sleep", "60"])
    ending.note(ONE, occupant.Occupant(*occupant.process_key(process.pid).split(":", 1), 1.0))
    yield process
    process.kill()
    process.wait()


def test_no_conversation_starts_again_while_its_old_agy_runs(old, monkeypatch):
    """Also after a restart of the hub, and when that agy has no lock: the note is a file."""
    started = []
    monkeypatch.setattr(tmux, "spawn_window", lambda **k: started.append(k) or (None, "stand-in"))
    monkeypatch.setattr(restore, "_bare_shell", lambda pane: pane)
    # The pane's number is real on this machine: never let the real tmux type there.
    typed = []
    monkeypatch.setattr(restore, "subprocess", SimpleNamespace(run=lambda argv, **k: typed.append(argv)))
    here, command = nodes.LocalNode("here"), f"agy --conversation {ONE}"
    refused = here.spawn("op", command, resume=True)
    assert refused.status == "failed" and f"(process {old.pid})" in refused.error and "end that process yourself" in refused.error
    with pytest.raises(ValueError, match=f"process {old.pid}"):
        restore._type_launch("%1", restore.Step("resume", launch=command), None, None)
    assert old.poll() is None and not started and not typed  # and Buzz does not end it
    restore._type_launch("%1", restore.Step("resume", launch=f"agy --conversation {TWO}"), None, None)
    assert [argv[1] for argv in typed] == ["send-keys", "send-keys"]
    here.spawn("op", f"agy --conversation {TWO}", resume=True)
    assert len(started) == 1
    old.kill()
    old.wait()
    here.spawn("op", command, resume=True)
    assert len(started) == 2


def test_a_refused_restart_does_not_block_the_next_one(old, monkeypatch):
    """The note names the agent's own agy then, which goes on as before."""
    here, launched, busy = nodes.LocalNode("here"), [], [occupant.Refusal("it is busy", True), None]
    now = occupant.Occupant(*occupant.process_key(old.pid).split(":", 1), 1.0)
    monkeypatch.setattr(here, "snapshot", lambda: nodes.PaneSnapshot("server", frozenset({"%1"}), frozenset({"%1"}), {}))
    monkeypatch.setattr(nodes.PaneSnapshot, "epoch", lambda self, pane: "server")
    monkeypatch.setattr(occupant, "read", lambda pane, flavor: (now, None))
    monkeypatch.setattr(occupant, "refusal", lambda pane, expected: busy.pop(0))
    monkeypatch.setattr(tmux, "respawn_pane", lambda pane, cwd, launch: (launched.append(launch) or True, None))
    expected = occupant.Expected("agy", ONE, None, None, None, False)
    restart = lambda: here.respawn("op", "%1", "server", "/tmp", f"agy --conversation {ONE}", expected)  # noqa: E731
    (ending._folder() / ONE).unlink()
    assert restart().error == "it is busy" and (ending._folder() / ONE).read_text() == now.key
    assert restart().ok and len(launched) == 1
    # Another agy in front in the pane is not the one that still runs.
    now, busy = occupant.Occupant("7", "then", 1.0), [None]
    refused = restart()
    assert refused.status == "failed" and f"process {old.pid}" in refused.error and len(launched) == 1


def test_a_note_that_vanishes_or_is_of_another_conversation_is_no_reason(old, monkeypatch):
    ending.note(TWO, occupant.Occupant(str(old.pid), "0", 1.0))
    listed = os.listdir
    monkeypatch.setattr(ending.os, "listdir", lambda folder: [*listed(folder), OLD])
    assert ending.refusal(f"agy --conversation {OLD}") is None and ending.refusal(f"agy --conversation {TWO}") is None
    assert f"process {old.pid}" in ending.refusal(f"agy --conversation {ONE}")


def test_many_starts_at_the_same_time_do_not_disturb_each_other(old):
    """Notes are written while others read them; the one that counts is always seen whole."""
    ended = occupant.Occupant("999999999", "0", 1.0)
    running = occupant.Occupant(*occupant.process_key(old.pid).split(":", 1), 1.0)

    def start(n):
        for _ in range(30):
            ending.note(TWO if n % 2 else ONE, ended if n % 2 else running)
            if not ending.refusal(f"agy --conversation {ONE}") or ending.refusal(f"agy --conversation {TWO}"):
                return False
        return True

    with ThreadPoolExecutor(12) as threads:
        assert all(threads.map(start, range(12)))
    assert sorted(os.listdir(ending._folder())) == sorted([ONE, TWO])


def test_another_process_with_the_same_number_is_not_the_old_agy(old):
    (ending._folder() / ONE).write_text(f"{old.pid}:0")
    assert ending.refusal(f"agy --conversation {ONE}") is None


def test_the_owner_reads_which_process_still_runs(given, old, monkeypatch):  # noqa: F811
    conn = given.hub.conn
    conn.execute("UPDATE recipients SET flavor='agy', agent_id=?, cwd='/tmp' WHERE user_id=?", (ONE, given.user))
    conn.commit()
    monkeypatch.setattr(nodes.LocalNode, "snapshot", lambda self: nodes.PaneSnapshot("server", frozenset(), frozenset(), {}))
    r = given.agent.client.post(f"/agents/{given.user}/resume")
    assert r.status_code == 500 and f"(process {old.pid})" in r.json()["detail"]["error"], r.text
    assert given.agent.launch is None and given.agent.row["agent_id"] == ONE


# ---------- the hub's side ----------

@pytest.fixture
def switched(given):  # noqa: F811
    """A first switch into agy, on a machine without agy's start hook."""
    given.switch()
    assert given.agent.launch["expected_session"] is None and given.agent.row["agent_id"] is None
    given.agent.send()
    return given


def state(given):  # noqa: F811
    return given.agent.launch["state"], given.agent.row["agent_id"]


@pytest.mark.parametrize("sees", ["whole", "cut"])
def test_a_first_switch_needs_no_hook(switched, sees):
    lineage = switched.agent.row["lineage"]
    switched.open, switched.sees = ONE, sees
    switched.step()
    assert state(switched) == ("registered", ONE) and switched.agent.row["lineage"] == lineage
    assert switched.agent.row["harness_process"] == "77:start" and switched.asked == ["message"]
    if sees == "cut":  # now Buzz can tell it to read the files
        switched.sees = "whole"
        switched.step(2)
    switched.step()
    assert switched.typed[-1] == "held" and switched.typed.count("held") == 1


def test_another_conversation_that_the_owner_opened_is_not_taken(switched):
    switched.open, switched.sees = OLD, "missing"
    switched.step(3)
    assert state(switched) == ("launching", None) and "held" not in switched.typed
    switched.open, switched.sees = ONE, "whole"
    switched.step()
    assert state(switched) == ("registered", ONE)


def test_nothing_is_asked_before_the_conversation_was_typed(given):  # noqa: F811
    given.gives, given.open = nodes.Result("failed", "a login screen"), ONE
    given.switch()
    given.step(3)
    assert given.asked == [] and state(given) == ("launching", None)


def test_a_hub_that_stopped_while_it_typed_still_registers_it(switched):
    first = switched.agent.launch["first"]
    db.held.set_first(switched.hub.conn, switched.agent.launch["token"], first, state="typing", note=None)
    switched.open = ONE
    switched.step(2)
    assert state(switched) == ("registered", ONE) and switched.typed == ["message", "held"]


def test_a_machine_that_is_away_is_not_asked(switched, monkeypatch, caplog):
    monkeypatch.setattr(switched.hub, "node_of", lambda row: None)
    switched.step(4)
    assert switched.asked == [] and "Traceback" not in caplog.text and state(switched)[0] == "launching"


def test_it_looks_again_when_it_could_not_tell_and_says_why_once(switched, caplog):
    switched.step(4)
    assert caplog.text.count("Buzz cannot do it: its agy shows no open conversation") == 1
    assert state(switched)[0] == "launching"
    switched.open = ONE
    switched.step()
    assert state(switched) == ("registered", ONE) and not switched.hub.unproven


def belongs(given, how):  # noqa: F811
    conn = given.hub.conn
    given.agent.client.post("/register", json={"tmux_pane": "0:2.0", "flavor": "agy", "agent_id": ONE})
    other = db.lookup_user_by_agent_id(conn, ONE)
    if how == "way back":
        db.held.begin_launch(conn, other, "switch", node=given.agent.row["node"], tmux_pane="0:2.0", tmux_server=None, flavor="pi")
        conn.execute("UPDATE recipients SET agent_id='elsewhere' WHERE user_id=?", (other,))
    if how == "retired":
        conn.execute("UPDATE recipients SET agent_id=NULL WHERE user_id=?", (other,))
        conn.execute("INSERT INTO retired_agents (archive_id, original_id, agent_id, retired_at) VALUES ('x', 'x', ?, 1)", (ONE,))
    conn.commit()
    return other


@pytest.mark.parametrize("how, why", [("live", "belongs to"), ("way back", "belongs to"), ("retired", "has been retired")])
def test_a_conversation_of_another_agent_is_never_given_away(switched, how, why, monkeypatch, caplog):
    other = belongs(switched, how)
    if how == "way back":
        monkeypatch.setattr(db.held, "ways_back", lambda conn: {other: {"agent_id": ONE, "flavor": "agy"}})
    switched.open = ONE
    switched.step(3)
    assert state(switched) == ("launching", None) and why in caplog.text and "held" not in switched.typed


@pytest.mark.parametrize("opens, registered", [("agy-1", True), (OLD, False)])
def test_a_restarted_agy_is_registered_only_with_its_own_conversation(given, opens, registered):  # noqa: F811
    given.switch()
    given.registers()
    given.step(2)
    row = given.agent.row
    db.held.begin_launch(given.hub.conn, given.user, "restart", node=row["node"], tmux_pane=row["tmux_pane"],
                         tmux_server=row["tmux_server"], flavor="agy", expected_session="agy-1",
                         expected_argv=["--conversation", "agy-1"])
    token = given.agent.launch["token"]
    given.open = opens
    given.step()
    assert given.agent.launch["state"] == "launching"  # its pane is not replaced yet
    db.held.mark_respawned(given.hub.conn, token)
    assert given.user in db.held.unregistered_agys(given.hub.conn)
    given.step()
    assert (given.agent.launch["state"] == "registered") is registered and given.agent.row["agent_id"] == "agy-1"
    if registered:
        assert [given.agent.send()["status"] for _ in range(3)] == ["delivered"] * 3


def test_a_launch_that_was_replaced_meanwhile_is_not_completed(switched, monkeypatch):
    launch = switched.agent.launch
    row = switched.agent.row
    db.held.begin_launch(switched.hub.conn, switched.user, "restart", node=row["node"], tmux_pane=row["tmux_pane"],
                         tmux_server=row["tmux_server"], flavor="agy")
    with pytest.raises(Exception, match="started again meanwhile"):
        switched.hub.register_launched(launch, switched.user, Open(ONE, "77:start", "whole"))
    assert state(switched) == ("launching", None)


def test_a_hub_that_stops_between_the_two_writes_goes_on_after_it(switched, monkeypatch):
    done = db.held.launch_registered
    monkeypatch.setattr(db.held, "launch_registered", lambda *a, **k: 1 / 0)
    switched.open = ONE
    switched.step()
    assert switched.agent.launch["state"] == "launching" and "held" not in switched.typed
    monkeypatch.setattr(db.held, "launch_registered", done)
    switched.step(2)
    assert state(switched) == ("registered", ONE) and switched.typed.count("held") == 1


def test_without_the_lock_one_message_goes_and_the_rest_after_the_proof(given):  # noqa: F811
    given.switch()
    given.registers()
    given.step(2)
    row = given.agent.row
    db.held.begin_launch(given.hub.conn, given.user, "restart", node=row["node"], tmux_pane=row["tmux_pane"],
                         tmux_server=row["tmux_server"], flavor="agy", expected_session="agy-1",
                         expected_argv=["--conversation", "agy-1"])
    db.held.mark_respawned(given.hub.conn, given.agent.launch["token"])
    assert [given.agent.send()["status"] for _ in range(2)] == ["delivered", "held"]
    given.open = "agy-1"  # agy took it at its turn
    given.step()
    assert given.agent.launch["state"] == "registered" and given.agent.send()["status"] == "delivered"


def test_a_pane_that_another_agent_has_now_gives_it_nothing(switched):
    launch, conn = switched.agent.launch, switched.hub.conn
    conn.execute("UPDATE recipients SET tmux_pane='0:9.0' WHERE user_id=?", (switched.user,))
    conn.commit()
    other = switched.agent.client.post("/register", json={"tmux_pane": "0:1.0", "flavor": "agy", "agent_id": OLD}).json()["user_id"]
    with pytest.raises(Exception, match=f"registered as {other}"):
        switched.hub.register_launched(launch, switched.user, Open(ONE, "77:start", "whole"))
    assert db.get_recipient(conn, other)["agent_id"] == OLD and state(switched) == ("launching", None)


def test_the_drainer_looks_at_it_also_when_no_message_waits(given, monkeypatch):  # noqa: F811
    row, seen = given.agent.row, []
    db.held.begin_launch(given.hub.conn, given.user, "restart", node=row["node"], tmux_pane=row["tmux_pane"],
                         tmux_server=row["tmux_server"], flavor="agy", expected_session=ONE)
    db.held.mark_respawned(given.hub.conn, given.agent.launch["token"])
    monkeypatch.setattr(given.hub, "drain", lambda user_id, wait: (seen.append(user_id), given.hub.drain_stop.set()))
    given.hub.drain_stop.clear()
    given.hub.drain_event.set()
    loop = threading.Thread(target=given.hub.drain_loop, daemon=True)
    loop.start()
    loop.join(5)
    given.hub.drain_stop.set()
    assert seen == [given.user]
