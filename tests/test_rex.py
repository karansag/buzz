"""Rex blocks as panes, beside tmux.

`FakeRex` answers the `rex` CLI calls rex.py makes, so these tests never
need Rex installed and never reach a real Rex server.
"""

import json
import re
import subprocess

import pytest

from agent_swarm import client as buzz, db, handoff, harnesses, input_guard, nodes, rex, tmux

HOST = "8f89052d-0000-0000-0000-000000000001"
B1 = "block:01a27a90-0000-7000-8000-000000000001"
B2 = "block:01a27a90-0000-7000-8000-000000000002"
B3 = "block:01a27a90-0000-7000-8000-000000000003"
B4 = "block:01a27a90-0000-7000-8000-000000000004"  # never existed
RULE = "─" * 40
NEW = "block:01a27a90-0000-7000-8000-0000000000ff"


class FakeRex:
    """Sessions and blocks of one Rex server, and every call made to it."""

    def __init__(self):
        self.calls = []
        self.writes = []
        self.keys = []
        self.fail_keys = False
        self.closed = []
        self.renamed = []
        self.bracketed = True
        self.fail_write = None
        self.sessions = [{"session_id": "session:s1", "label": "agents"}]
        self.blocks = {
            B1: {"session": "session:s1", "label": "otter", "flavor": "com.superlogical.terminal.shell",
                 "child": "bash", "fg": "claude", "exit": None, "cwd": "/work"},
            B2: {"session": "session:s1", "label": "shell", "flavor": "com.superlogical.terminal.shell",
                 "child": "bash", "fg": "bash", "exit": None, "cwd": "/home"},
            # A block kept open after its program ended: no agent can be in it.
            B3: {"session": "session:s1", "label": "done", "flavor": "com.superlogical.terminal.shell",
                 "child": None, "fg": None, "exit": {"exit_code": 0}, "cwd": ""},
        }
        # A Claude Code at rest: its input box between two rules. A paste
        # fills the box; Enter submits it, unless `sticky` Enters are taken
        # by something else first.
        self.above = ["line one"]
        self.box = ""
        self.sticky = 0
        self.drawn = None  # rows a test draws itself, in place of the input box

    @property
    def screen(self):
        if self.drawn is not None:
            return self.drawn
        return [*self.above, RULE, "❯\xa0" + self.box.replace("\n", " ").replace("\r", " "), RULE]

    @screen.setter
    def screen(self, rows):
        self.drawn = rows

    @property
    def cursor(self):
        return 2 + len(self.box), len(self.above) + 1

    def run(self, *args, input=None, timeout=5):
        self.calls.append((args, input))
        if args[:3] == ("api", "call", "server.status"):
            return json.dumps({"host_id": HOST})
        if args == ("ls", "--json"):
            return json.dumps({"sessions": self.sessions})
        if args[:2] == ("block", "ls"):
            sid = args[3]
            return json.dumps({"blocks": [
                {"block_id": b, "label": v["label"], "flavor": v["flavor"]}
                for b, v in self.blocks.items() if v["session"] == sid
            ]})
        if args[:2] == ("block", "inspect"):
            b = self.blocks.get(args[2])
            if b is None:
                raise rex._Failed(f'block target "{args[2]}" not found')
            return json.dumps({"session_id": b["session"],
                               "block": {"block_id": args[2], "label": b["label"], "window_id": "window:w1"}})
        if args[:2] == ("block", "call"):
            return json.dumps(self.method(args[3], args[4], json.loads(input or "{}")))
        if args[0] == "send-key":
            self.keys.append((args[2], *args[3:]))
            if self.fail_keys:
                raise rex._Failed("no such key")
            if args[3:] == ("enter",):
                if self.sticky:
                    self.sticky -= 1
                elif self.box:
                    self.above.append("❯ " + self.box)
                    self.box = ""
            return ""
        if args[:2] == ("block", "close"):
            self.closed.append(args[2])
            self.blocks.pop(args[2], None)
            return ""
        if args[:2] == ("block", "rename"):
            self.renamed.append((args[2], args[3]))
            self.blocks[args[2]]["label"] = args[3]
            return ""
        if args[:2] == ("window", "rename"):
            return ""
        raise AssertionError(f"unexpected rex call {args}")

    def method(self, block, name, data):
        b = self.blocks.get(block)
        if b is None:
            raise rex._Failed(f'block target "{block}" not found')
        if name == "process":
            proc = {"last_exit": b["exit"]}
            if b["child"]:
                proc["child"] = {"pid": 100, "name": b["child"], "cwd": b["cwd"]}
                proc["foreground"] = {"pid": 101, "name": b["fg"], "cwd": b["cwd"]}
            return proc
        if name == "title":
            return {"title": "✳ Rex trial"}
        if name == "size":
            return {"columns": 80, "rows": len(self.screen)}
        if name == "modes":
            return {"modes": [{"name": "bracketed_paste", "set": self.bracketed}]}
        if name == "format":
            if data.get("format") == "vt":
                x, y = self.cursor
                return {"content": "\r\n".join(self.screen) + f"\x1b[{y + 1};{x + 1}H"}
            rows = [re.sub(r"\x1b\[[0-9;]*m", "", r) for r in self.screen]  # text has no colors
            while data.get("trim") and rows and not rows[-1]:
                rows.pop()  # as Rex does: trimmed output drops blank rows at the bottom
            return {"content": "scrollback\n" + "\n".join(rows) + "\n"}
        if name == "write":
            if self.fail_write:
                raise self.fail_write
            self.writes.append((block, data["data"]))
            self.box += data["data"].replace(rex.PASTE_START, "").replace(rex.PASTE_END, "")
            return {"bytes_written": len(data["data"].encode())}
        if name == "resize":
            return {}
        raise AssertionError(f"unexpected method {name}")


@pytest.fixture
def fake_rex(monkeypatch):
    fake = FakeRex()
    monkeypatch.setattr(rex, "installed", lambda: True)
    monkeypatch.setattr(rex, "_run", fake.run)
    monkeypatch.setattr(input_guard, "argv_of", lambda pid: (["claude"], True))
    monkeypatch.setattr(rex.input_guard.time, "sleep", lambda s: None)
    return fake


def test_tmux_key_names_become_rex_keys():
    assert [rex.rex_key(k) for k in ("Enter", "C-m", "Escape", "Up", "C-c", "C-b", "M-x", "BTab")] == [
        "enter", "enter", "escape", "up", "ctrl+c", "ctrl+b", "alt+x", "shift+tab"]


def test_send_key_presses_a_chord_in_one_call(fake_rex):
    assert rex.send_key(B1, "C-x C-s") == (True, None)
    assert rex.send_key(B1, "M-m") == (True, None)
    assert fake_rex.keys == [(B1, "ctrl+x", "ctrl+s"), (B1, "alt+m")]


def test_a_failed_chord_is_uncertain_but_a_failed_key_is_not(fake_rex):
    fake_rex.fail_keys = True
    assert rex.send_key(B1, "C-c") == (False, "no such key")
    with pytest.raises(rex.Uncertain, match="in part"):
        rex.send_key(B1, "C-x C-s")


def test_terminal_is_picked_by_the_address():
    assert rex.terminal_for("%12") is tmux
    assert rex.terminal_for("0:1.0") is tmux
    # A tmux target in a session named "block" is not a Rex block id.
    assert rex.terminal_for("block:0.0") is tmux
    assert rex.terminal_for("block:1") is tmux
    assert rex.terminal_for(B1) is rex


def test_without_rex_installed_nothing_calls_it(monkeypatch):
    monkeypatch.setattr(rex, "_run", lambda *a, **k: pytest.fail("rex was called"))
    assert rex.pane_table() == {}
    assert rex.server_id() is None


def test_pane_table_lists_live_terminal_blocks(fake_rex):
    table = rex.pane_table()
    assert set(table) == {B1, B2}  # B3's program exited
    assert table[B1] == {
        "label": "agents:00000001", "command": "claude", "title": "✳ Rex trial",
        "cwd": "/work", "agent_swarm": "otter", "server": f"rex:{HOST}",
    }


def test_no_rex_server_is_an_empty_table(fake_rex, monkeypatch):
    def down(*args, **kwargs):
        raise rex._Failed("Error: no Rex server is running at /run/rex/server.sock, and autostart is disabled")

    monkeypatch.setattr(rex, "_run", down)
    assert rex.pane_table() == {}


def test_snapshot_merges_tmux_panes_and_rex_blocks(fake_rex, monkeypatch):
    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    monkeypatch.setattr(tmux, "pane_table", lambda: {"%1": {"label": "a:0.0", "command": "codex", "title": ""}})
    snap = nodes.LocalNode("here").snapshot()
    assert snap.server == "srv-1"
    assert snap.existing == {"%1", B1, B2}
    assert snap.live == {"%1", B1}  # B2 runs a bare shell
    assert snap.epoch("%1") == "srv-1"
    assert snap.epoch(B1) == f"rex:{HOST}"
    assert snap.epoch(B3) is None  # gone: nothing to compare against


@pytest.mark.parametrize("broken", [("block", "ls"), ("block", "call")])
def test_a_rex_that_answers_badly_leaves_tmux_alone(fake_rex, monkeypatch, broken):
    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    monkeypatch.setattr(tmux, "pane_table", lambda: {"%1": {"label": "a:0.0", "command": "codex", "title": ""}})
    real = fake_rex.run

    def slow(*args, **kwargs):
        if args[:2] == broken:
            raise subprocess.TimeoutExpired("rex", 5)
        return real(*args, **kwargs)

    monkeypatch.setattr(rex, "_run", slow)
    snap = nodes.LocalNode("here").snapshot()
    # tmux is observed as usual; Rex blocks are unknown, never "gone".
    assert snap.existing == {"%1"} and snap.live == {"%1"}
    assert "Rex did not answer" in snap.rex_unavailable
    assert snap.known("%1") and not snap.known(B1)


def test_a_block_that_closed_after_the_listing_is_absent(fake_rex):
    real = fake_rex.method

    def method(block, name, data):
        if block == B2 and name == "process":
            raise rex._Failed(f'block target "{block}" not found')
        return real(block, name, data)

    fake_rex.method = method
    assert set(rex.pane_table()) == {B1}


def test_hub_reads_rex_agents_as_unobserved_when_rex_fails(client, fake_rex, monkeypatch):
    monkeypatch.setattr(rex, "tag_pane", lambda pane, handle: (True, None))
    monkeypatch.setattr(rex, "rename_window", lambda pane, name: (True, None))
    assert client.post("/register", json={"tmux_pane": B1, "requested_user": "otter"}).status_code == 200
    assert client.post("/register", json={"tmux_pane": "0:0.0", "requested_user": "ibis"}).status_code == 200

    def down(*args, **kwargs):
        raise subprocess.TimeoutExpired("rex", 5)

    monkeypatch.setattr(rex, "_run", down)
    rows = {row["user_id"]: row for row in client.get("/recipients").json()["recipients"]}
    assert "cannot observe Rex" in rows["otter"]["offline_reason"]
    assert rows["ibis"]["alive"]


def test_deliver_pastes_with_markers_and_presses_enter(fake_rex):
    ok, err = rex.deliver(B1, "two\nlines", purpose="message", message_prefix="[agent-msg] ",
                          submit_key="Enter", flavor="claude")
    assert (ok, err) == (True, None)
    assert fake_rex.writes == [(B1, "\x1b[200~[agent-msg] two\nlines\x1b[201~")]
    assert fake_rex.keys == [(B1, "enter")]
    # The text goes on stdin, never on a command line that ps shows.
    assert all("two" not in " ".join(args) for args, _ in fake_rex.calls)


def test_deliver_without_bracketed_paste_types_returns(fake_rex):
    fake_rex.bracketed = False
    rex.deliver(B1, "a\nb", purpose="message", flavor="claude")
    assert fake_rex.writes == [(B1, "a\rb")]


def test_deliver_refuses_a_block_whose_harness_has_exited(fake_rex):
    fake_rex.blocks[B1]["fg"] = "bash"  # the harness exited back to its shell
    ok, err = rex.deliver(B1, "rm -rf ~", purpose="message", flavor="claude")
    assert ok is False and "bash is in front" in err
    assert fake_rex.writes == [] and fake_rex.keys == []


def test_a_command_is_refused_while_a_draft_is_in_the_box(fake_rex):
    fake_rex.box = "half a thought"
    ok, err = rex.deliver(B1, "/compact", purpose="command", flavor="claude")
    assert ok is False and "already holds text" in err and fake_rex.writes == []


@pytest.mark.parametrize("box, refused", [("\x1b[2mAsk Codex to do anything\x1b[0m", None),
                                          ("half a thought", "already holds text")])
def test_codex_between_rules_in_a_rex_block(fake_rex, box, refused):
    # Codex 0.177 under Rex: a rule above and below the box, then the footer.
    fake_rex.blocks[B1]["fg"] = "codex"
    fake_rex.screen = ["line one", RULE, "› " + box, RULE, "  GPT-6.3 medium · ~/work", "  ? for shortcuts"]
    view, err = rex.look(B1)
    assert err is None and view.cursor == (2, 2)
    why = input_guard.refusal(view, "codex", "command")
    assert why == refused or (refused and refused in why), why


def test_deliver_refuses_when_the_paste_mode_is_unknown(fake_rex):
    real = fake_rex.method

    def method(block, name, data):
        if name == "modes":
            raise rex._Failed("timeout")
        return real(block, name, data)

    fake_rex.method = method
    ok, err = rex.deliver(B1, "a\nb", purpose="message", flavor="claude")
    assert ok is False and "paste mode" in err
    assert fake_rex.writes == []


def test_deliver_presses_submit_again_only_while_the_box_holds_our_text(fake_rex):
    fake_rex.sticky = 1  # the first Enter is taken before the paste settles
    assert rex.deliver(B1, "hello", purpose="message", flavor="claude") == (True, None)
    assert fake_rex.keys == [(B1, "enter"), (B1, "enter")]


def test_deliver_outcomes_follow_the_tmux_contract(fake_rex):
    fake_rex.fail_write = rex._Failed("block is closing")
    assert rex.deliver(B1, "x", purpose="message", flavor="claude") == (False, "block is closing")
    fake_rex.fail_write = subprocess.TimeoutExpired("rex", 10)
    with pytest.raises(tmux.Uncertain):
        rex.deliver(B1, "x", purpose="message", flavor="claude")
    assert rex.deliver(B4, "x", purpose="message", flavor="claude")[0] is False  # no such block: nothing sent


def test_capture_is_the_visible_screen_only(fake_rex):
    text, err = rex.capture_pane(B1)
    assert err is None
    assert text == f"line one\n{RULE}\n❯\xa0\n{RULE}\n"


def test_node_routes_each_pane_to_its_terminal(fake_rex, monkeypatch):
    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    monkeypatch.setattr(tmux, "send_key", lambda pane, key, literal=False: pytest.fail("tmux was used"))
    node = nodes.LocalNode("here")
    assert node.send_key("op", B1, f"rex:{HOST}", "C-c", purpose="owner").ok
    assert fake_rex.keys == [(B1, "ctrl+c")]
    # A block id from another Rex server is never acted on.
    stale = node.send_key("op", B1, "rex:other-host", "C-c", purpose="owner")
    assert stale.status == "failed" and "Rex server changed" in stale.error
    assert node.kill("op", B1, f"rex:{HOST}").ok and fake_rex.closed == [B1]


def test_node_resolves_a_block_with_its_epoch(fake_rex):
    assert nodes.LocalNode("here").resolve(B1) == nodes.Resolved(B1, "agents:00000001", f"rex:{HOST}")
    assert nodes.LocalNode("here").resolve(B4) is None


def test_spawn_options_say_whether_rex_can_take_a_new_agent(client, monkeypatch):
    local = client.app.state.hub.fleet.local.name
    options = lambda: {t["name"]: t for t in client.get("/api/spawn-options").json()["terminals"][local]}
    assert options()["tmux"] == {"name": "tmux", "available": True, "reason": None}
    # conftest points AGENT_SWARM_REX at a missing file.
    assert options()["rex"] == {"name": "rex", "available": False, "reason": "rex is not installed"}
    monkeypatch.setattr(rex, "installed", lambda: True)
    monkeypatch.setattr(rex, "_run", lambda *a, **k: (_ for _ in ()).throw(rex._Failed("no Rex server is running")))
    assert options()["rex"] == {"name": "rex", "available": False, "reason": "no Rex server answers"}
    monkeypatch.setattr(rex, "_run", FakeRex().run)
    assert options()["rex"] == {"name": "rex", "available": True, "reason": None}


def test_spawn_in_rex_refused_when_rex_cannot_take_it(client, monkeypatch):
    monkeypatch.setattr(rex, "spawn_window", lambda **k: pytest.fail("made a block"))
    r = client.post("/agents/spawn", json={"flavor": "claude", "terminal": "rex"})
    assert r.status_code == 422 and "rex is not installed" in r.json()["detail"]["error"]
    assert client._spawns == []
    # The node checks again: a Rex server that went away between the two.
    assert nodes.LocalNode("here").spawn("op", "claude", None, terminal="rex").error == (
        "cannot start in Rex: rex is not installed")
    assert client.post("/agents/spawn", json={"flavor": "claude", "terminal": "screen"}).status_code == 422


def test_a_tmux_spawn_never_asks_rex(client, monkeypatch):
    monkeypatch.setattr(rex, "spawn_unavailable", lambda: pytest.fail("asked Rex"))
    monkeypatch.setattr(rex, "_run", lambda *a, **k: pytest.fail("called rex"))
    assert client.post("/agents/spawn", json={"flavor": "claude"}).status_code == 200
    assert client.post("/agents/spawn", json={"flavor": "claude", "terminal": "tmux"}).status_code == 200
    assert len(client._spawns) == 2


def test_resume_refuses_a_window_in_the_wrong_terminal(client, monkeypatch):
    # An older node following AGENT_SWARM_SPAWN_TERMINAL=rex: asked for tmux, made a block.
    monkeypatch.setattr(tmux, "spawn_window", lambda **k: (tmux.Created(NEW, "agents:000000ff", f"rex:{HOST}"), None))
    closed = []
    monkeypatch.setattr(rex, "kill_pane", lambda pane: closed.append(pane) or (True, None))
    monkeypatch.setattr(rex, "server_id", lambda: f"rex:{HOST}")
    assert client.post("/register", json={
        "tmux_pane": "0:2.0", "requested_user": "otter", "agent_id": "00000000-0000-4000-8000-000000000001",
        "flavor": "claude",
    }).status_code == 200
    hub = client.app.state.hub
    db.set_cwd(hub.conn, "otter", "/work")
    hub.conn.commit()
    r = client.post("/agents/otter/resume", json={})
    assert r.status_code == 502, r.text
    detail = r.json()["detail"]
    assert detail["status"] == "failed" and "made a rex window" in detail["detail"]
    assert "AGENT_SWARM_SPAWN_TERMINAL" in detail["detail"]
    assert closed == [NEW]
    row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == "otter")
    assert row["tmux_pane"] == "0:2.0"  # not bound to the stray block


def test_a_spawn_picks_its_terminal(client, fake_rex, monkeypatch):
    made = []

    def spawn_window(command=None, cwd=None):
        made.append(command)
        return tmux.Created(NEW, "agents:000000ff", f"rex:{HOST}"), None

    monkeypatch.setattr(rex, "spawn_window", spawn_window)
    monkeypatch.setattr(rex, "tag_pane", lambda pane, handle: (True, None))
    monkeypatch.setattr(rex, "rename_window", lambda pane, name: (True, None))
    r = client.post("/agents/spawn", json={"flavor": "claude", "terminal": "rex"}).json()
    assert r["tmux_pane"] == NEW and r["pane_label"] == "agents:000000ff"
    assert len(made) == 1 and client._spawns == []
    # No terminal named is tmux.
    r = client.post("/agents/spawn", json={"flavor": "claude"}).json()
    assert not rex.is_block(r["tmux_pane"]) and len(made) == 1 and len(client._spawns) == 1


def test_resume_starts_an_agent_in_the_terminal_it_ran_in(client, fake_rex, monkeypatch):
    made = []

    def spawn_window(command=None, cwd=None):
        made.append((command, cwd))
        return tmux.Created(NEW, "agents:000000ff", f"rex:{HOST}"), None

    monkeypatch.setattr(rex, "spawn_window", spawn_window)
    monkeypatch.setattr(rex, "tag_pane", lambda pane, handle: (True, None))
    monkeypatch.setattr(rex, "rename_window", lambda pane, name: (True, None))
    assert client.post("/register", json={
        "tmux_pane": B1, "requested_user": "otter", "agent_id": "00000000-0000-4000-8000-000000000001",
        "flavor": "claude",
    }).status_code == 200
    hub = client.app.state.hub
    db.set_cwd(hub.conn, "otter", "/work")
    hub.conn.commit()
    fake_rex.blocks[B1].update(fg="bash")  # the harness exited; its shell is left
    r = client.post("/agents/otter/resume", json={})
    assert r.status_code == 200, r.text
    assert r.json()["tmux_pane"] == NEW and client._spawns == []
    assert made and made[0][1] == "/work"
    # Where Rex cannot take it, resume says why and makes nothing (not a tmux window).
    monkeypatch.setattr(rex, "spawn_unavailable", lambda: "no Rex server answers")
    r = client.post("/agents/otter/resume", json={})
    assert r.status_code == 409 and r.json()["detail"]["error"] == "cannot resume otter in rex: no Rex server answers"
    assert len(made) == 1 and client._spawns == []


def test_spawn_window_makes_a_block_and_types_the_command(fake_rex, tmp_path, monkeypatch):
    real = fake_rex.run

    def run(*args, **kwargs):
        if args[0] == "run":
            assert args[1:5] == ("-s", "session:s1", "--cwd", str(tmp_path))
            fake_rex.blocks[NEW] = {**fake_rex.blocks[B2], "label": "shell"}
            return json.dumps({"window_id": "window:w2", "block_ids": [NEW]})
        return real(*args, **kwargs)

    monkeypatch.setattr(rex, "_run", run)
    created, err = rex.spawn_window(command="claude", cwd=str(tmp_path))
    assert err is None
    assert created == tmux.Created(NEW, "agents:000000ff", f"rex:{HOST}")
    assert fake_rex.writes == [(NEW, "claude\r")]


def test_restart_and_switch_refuse_rex_agents(client, fake_rex, monkeypatch):
    monkeypatch.setattr(rex, "tag_pane", lambda pane, handle: (True, None))
    monkeypatch.setattr(rex, "rename_window", lambda pane, name: (True, None))
    monkeypatch.setattr(tmux, "respawn_pane", lambda *a, **k: pytest.fail("respawned"))
    written = []
    monkeypatch.setattr(handoff, "plan", lambda *a, **k: written.append(a) or pytest.fail("planned"))
    assert client.post("/register", json={
        "tmux_pane": B1, "requested_user": "otter", "agent_id": "00000000-0000-4000-8000-000000000001",
    }).status_code == 200
    r = client.post("/agents/otter/restart", json={"force": True, "dry_run": False}).json()
    assert r["status"] == "skipped" and "not supported for agents in Rex blocks" in r["reason"]
    r = client.post("/agents/otter/switch", json={"to": "codex"})
    assert r.status_code == 409 and "Rex blocks" in r.json()["detail"]["error"]
    assert written == []
    result = nodes.LocalNode("here").respawn("op", B1, f"rex:{HOST}", "/work", "claude --resume x", None)
    assert result.status == "failed" and "Rex blocks" in result.error


@pytest.mark.parametrize("change", [
    {"model": "gemini-4-argon-high"}, {"effort": "high"}, {"model": "argon", "effort": "medium"},
])
def test_agy_in_a_block_is_never_quit_for_a_model_or_effort_change(client, fake_rex, monkeypatch, change):
    monkeypatch.setattr(harnesses, "_agy_models_output", lambda: (
        "gemini-4-argon-medium\tGemini 4 Argon (Medium)\ngemini-4-argon-high\tGemini 4 Argon (High)\n"
        "gemini-4-neon-medium\tGemini 4 Neon (Medium)\ngemini-4-neon-high\tGemini 4 Neon (High)\n"))
    monkeypatch.setattr(rex, "tag_pane", lambda pane, handle: (True, None))
    monkeypatch.setattr(rex, "rename_window", lambda pane, name: (True, None))
    # Idle, and able to be resumed: only the block stands in the way.
    fake_rex.blocks[B1]["fg"] = "agy"
    rule = "─" * 60
    fake_rex.screen = [rule, ">", rule, "? for shortcuts" + " " * 20 + "Gemini 4 Neon · medium"]
    assert client.post("/register", json={
        "tmux_pane": B1, "requested_user": "otter", "flavor": "agy", "model": "gemini-4-neon-medium",
        "agent_id": "00000000-0000-4000-8000-000000000001",
    }).status_code == 200
    r = client.post("/agents/otter/switch-model", json=change)
    assert r.status_code == 409, r.text
    assert "cannot restart an agent in a Rex block" in r.json()["detail"]["error"]
    assert fake_rex.writes == []
    assert fake_rex.keys == []


def test_remote_rex_screen_uses_the_blocks_own_epoch():
    node = nodes.RemoteNode("mac", 1, None, None, None, interval=1.0)
    node._last = {
        "tmux_server": "tmux-srv",
        "table": {B1: {"label": "agents:00000001", "command": "codex", "title": "", "server": f"rex:{HOST}"}},
        "screens": {B1: "Do you trust the files in this folder?", "%3": "tmux screen"},
    }
    node._last_at = __import__("time").monotonic()
    # The hub's prompt guard reads this; None would let a send past the prompt.
    assert node.screen(B1, f"rex:{HOST}") == "Do you trust the files in this folder?"
    assert node.screen(B1, "tmux-srv") is None
    assert node.screen("%3", "tmux-srv") == "tmux screen"
    assert node.capture(B1, f"rex:{HOST}") == ("Do you trust the files in this folder?", None)


def test_unverified_rex_block_never_identifies_a_caller(monkeypatch, fake_rex):
    monkeypatch.delenv("TMUX_PANE", raising=False)
    monkeypatch.setenv("REX_BLOCK", B1)
    # The block's process is not among ours (a stale REX_BLOCK).
    monkeypatch.setattr(tmux, "ancestors", lambda pid=None: [(500, "bash"), (1, "init")])
    who = buzz.caller()
    assert who["pane"] == B1 and who["pane_verified"] is False
    # No rex at all, so nothing can be checked: still refused, never "unknown".
    monkeypatch.setattr(rex, "installed", lambda: False)
    monkeypatch.setattr(rex, "_run", lambda *a, **k: (_ for _ in ()).throw(FileNotFoundError("rex")))
    assert buzz.caller()["pane_verified"] is False
    # Its own block's process among its ancestors: verified.
    monkeypatch.setattr(rex, "_run", fake_rex.run)
    monkeypatch.setattr(tmux, "ancestors", lambda pid=None: [(4242, "python"), (100, "bash"), (1, "init")])
    assert buzz.caller()["pane_verified"] is True


def test_hub_refuses_a_rex_block_caller_that_is_not_verified(client, fake_rex, monkeypatch):
    monkeypatch.setattr(rex, "tag_pane", lambda pane, handle: (True, None))
    monkeypatch.setattr(rex, "rename_window", lambda pane, name: (True, None))
    assert client.post("/register", json={"tmux_pane": B1, "requested_user": "otter"}).status_code == 200
    for verified in (None, False):
        body = {"tmux_pane": B1, "text": "taking over"}
        if verified is not None:
            body["pane_verified"] = verified
        r = client.post("/status", json=body)
        assert r.status_code == 404 and "not verified to run inside Rex block" in r.json()["detail"]["detail"]
    r = client.post("/status", json={"tmux_pane": B1, "text": "mine", "pane_verified": True})
    assert r.status_code == 200, r.text


def test_client_reads_its_block_from_rex_block(monkeypatch):
    monkeypatch.delenv("TMUX_PANE", raising=False)
    monkeypatch.setenv("REX_BLOCK", B1)
    monkeypatch.setattr(tmux, "current_pane", lambda: pytest.fail("asked tmux"))
    assert buzz.current_pane() == B1
    assert buzz.own_pane_env() == B1


def test_client_prefers_tmux_pane_inside_tmux(monkeypatch):
    monkeypatch.setenv("REX_BLOCK", B1)
    monkeypatch.setenv("TMUX_PANE", "%7")
    monkeypatch.setattr(tmux, "current_pane", lambda: "%7")
    assert buzz.current_pane() == "%7"
    assert buzz.own_pane_env() == "%7"


def test_hub_registers_and_delivers_to_a_rex_block(client, fake_rex, monkeypatch):
    sent = []
    monkeypatch.setattr(rex, "deliver", lambda pane, text, **kw: sent.append((pane, text)) or (True, None))
    monkeypatch.setattr(rex, "tag_pane", lambda pane, handle: (True, None))
    monkeypatch.setattr(rex, "rename_window", lambda pane, name: (True, None))
    r = client.post("/register", json={"tmux_pane": B1, "requested_user": "otter"})
    assert r.status_code == 200, r.text
    assert client.post("/register", json={"tmux_pane": "0:0.0", "requested_user": "ibis"}).status_code == 200
    rows = {row["user_id"]: row for row in client.get("/recipients").json()["recipients"]}
    assert rows["otter"]["alive"] and rows["otter"]["tmux_server"] == f"rex:{HOST}"
    assert rows["otter"]["pane_label"] == "agents:00000001"
    assert rows["ibis"]["alive"]
    r = client.post("/send", json={"tmux_pane": "0:0.0", "recipient": "otter", "content": "hello rex"})
    assert r.status_code == 200, r.text
    assert [pane for pane, _ in sent] == [B1]
    assert "hello rex" in sent[0][1]
    assert all(pane != B1 for pane, *_ in client._calls)  # tmux delivered nothing to it
    # The block's program exits: the agent reads offline, the tmux one does not.
    fake_rex.blocks[B1]["exit"] = {"exit_code": 0}
    rows = {row["user_id"]: row for row in client.get("/recipients").json()["recipients"]}
    assert not rows["otter"]["alive"] and "no longer exists" in rows["otter"]["offline_reason"]
    assert rows["ibis"]["alive"]


def test_a_harness_that_hides_its_folder_gets_its_shells(fake_rex):
    real = fake_rex.method

    def method(block, name, data):
        out = real(block, name, data)
        if name == "process" and "foreground" in out:
            out["foreground"].pop("cwd")  # Codex makes /proc/<pid>/cwd unreadable
        return out

    fake_rex.method = method
    assert rex.pane_table()[B1]["cwd"] == "/work"


def test_blank_rows_at_the_bottom_keep_every_row_in_its_place(fake_rex):
    # Trimmed output drops them but keeps scrollback: taking its last rows
    # would shift the screen up and put the wrong row under the cursor.
    fake_rex.screen = ["one", "two", "", ""]
    text, err = rex.capture_pane(B1)
    assert err is None and text == "one\ntwo\n\n\n"


def test_colored_capture_keeps_only_color_codes(fake_rex):
    fake_rex.screen = ["\x1b]8;;http://x\x1b\\link\x1b]8;;\x1b\\ \x1b[1mbold\x1b[0m\x1b[2K", "› "]
    text, err = rex.capture_pane(B1, colors=True)
    assert err is None
    assert text == "link \x1b[1mbold\x1b[0m\n› \n"


MISSING = object()


@pytest.mark.parametrize("sessions", [
    ["not-an-object"], {"session_id": "x"}, [{"session_id": 5}],
    MISSING, False, {}, None,  # falsy shapes must not read as "no sessions"
])
def test_malformed_rex_answers_leave_tmux_alone(fake_rex, monkeypatch, sessions):
    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    monkeypatch.setattr(tmux, "pane_table", lambda: {"%1": {"label": "a:0.0", "command": "codex", "title": ""}})
    real = fake_rex.run

    def run(*args, **kwargs):
        if args == ("ls", "--json"):
            return json.dumps({} if sessions is MISSING else {"sessions": sessions})
        return real(*args, **kwargs)

    monkeypatch.setattr(rex, "_run", run)
    snap = nodes.LocalNode("here").snapshot()
    assert snap.live == {"%1"}
    assert snap.rex_unavailable and not snap.known(B1)


def test_resume_stop_and_observed_wait_for_rex(client, fake_rex, monkeypatch):
    monkeypatch.setattr(rex, "tag_pane", lambda pane, handle: (True, None))
    monkeypatch.setattr(rex, "rename_window", lambda pane, name: (True, None))
    monkeypatch.setattr(rex, "kill_pane", lambda pane: pytest.fail("closed"))
    assert client.post("/register", json={
        "tmux_pane": B1, "requested_user": "otter", "agent_id": "00000000-0000-4000-8000-000000000001",
    }).status_code == 200

    def down(*args, **kwargs):
        raise subprocess.TimeoutExpired("rex", 5)

    monkeypatch.setattr(rex, "_run", down)
    spawned_before = list(client._spawns)
    r = client.post("/agents/otter/resume", json={})
    assert r.status_code == 409 and "cannot be observed" in r.json()["detail"]["error"]
    assert client._spawns == spawned_before  # no second copy
    r = client.post("/agents/otter/stop", json={})
    assert r.status_code == 409 and "cannot be observed" in r.json()["detail"]["error"]
    row = next(x for x in client.get("/recipients").json()["recipients"] if x["user_id"] == "otter")
    assert row["observed"] is False and row["alive"] is False



@pytest.mark.parametrize("blocks", [MISSING, False, {}, None])
def test_malformed_block_listing_is_unknown(fake_rex, monkeypatch, blocks):
    real = fake_rex.run

    def run(*args, **kwargs):
        if args[:2] == ("block", "ls"):
            return json.dumps({} if blocks is MISSING else {"blocks": blocks})
        return real(*args, **kwargs)

    monkeypatch.setattr(rex, "_run", run)
    with pytest.raises(rex._Failed):
        rex.pane_table()


def test_rex_empty_answers_are_lists(fake_rex):
    fake_rex.sessions = []  # what a Rex 1.0.1 server with no sessions sends
    assert rex.pane_table() == {}


def test_unobserved_rex_agent_keeps_its_session_and_handle(client, fake_rex, monkeypatch):
    monkeypatch.setattr(rex, "tag_pane", lambda pane, handle: (True, None))
    monkeypatch.setattr(rex, "rename_window", lambda pane, name: (True, None))
    session = "00000000-0000-4000-8000-000000000001"
    assert client.post("/register", json={
        "tmux_pane": B1, "requested_user": "otter", "agent_id": session,
    }).status_code == 200

    def down(*args, **kwargs):
        raise subprocess.TimeoutExpired("rex", 5)

    monkeypatch.setattr(rex, "_run", down)
    # A second pane running the same session is a copy, not the agent.
    r = client.post("/register", json={"tmux_pane": "0:1.0", "agent_id": session})
    assert r.status_code == 200 and r.json()["user_id"] != "otter"
    # And the handle is not free while the Rex agent may still run.
    r = client.post("/register", json={"tmux_pane": "0:2.0", "requested_user": "otter"})
    assert r.status_code == 409
    rows = {x["user_id"]: x for x in client.get("/recipients").json()["recipients"]}
    assert rows["otter"]["tmux_pane"] == B1 and rows["otter"]["agent_id"] == session


def test_buzz_spawn_sends_the_terminal(fake_hub):
    sent = []
    fake_hub.handler = lambda method, path, kwargs: (sent.append(kwargs["json"]) or (200, {"ok": True}))
    assert buzz.main(["spawn", "--terminal", "rex"]) == 0
    assert buzz.main(["spawn"]) == 0
    assert sent == [{"flavor": "claude", "terminal": "rex"}, {"flavor": "claude"}]
