"""The owner's shell (routes/shell.py), against a real tmux on the test's own
server, with a private HOME. SECRET stands for a typed password: apart from
the program that reads it, nothing may have it."""

import fcntl
import logging
import os
import pty
import shutil
import signal
import struct
import subprocess
import termios
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from agent_swarm import db, restore, server, service_credentials
from agent_swarm.db import scan, services
from agent_swarm.routes import shell

SECRET = "correct-horse-§-battery"
real_run = subprocess.run


@pytest.fixture
def made(monkeypatch, tmp_path):
    if not shutil.which("tmux"):
        pytest.skip("needs tmux")
    sock = "shell-test-" + uuid.uuid4().hex
    commands = []

    def run(argv, **kwargs):
        if argv[0] == "tmux":
            commands.append(argv)
            argv = ["tmux", "-L", sock, "-f", "/dev/null", *argv[1:]]
        return real_run(argv, **kwargs)

    monkeypatch.setattr(subprocess, "run", run)
    monkeypatch.setattr(shell, "OWN_SCOPE", ("no-such-command",))
    monkeypatch.setattr(shell.pwd, "getpwuid", lambda uid: type("P", (), {"pw_shell": "/bin/bash"}))
    monkeypatch.setenv("CLAUDE_CODE_SESSION_ID", "an-agent")
    monkeypatch.setenv("AGENT_SWARM_TOKEN", "a-node")
    monkeypatch.setenv("SOME_API_KEY", "of-the-hub")
    (tmp_path / ".bash_profile").write_text("PS1='$ '\n")
    (tmp_path / ".sudo_as_admin_successful").touch()  # no greeting of Ubuntu's bash
    app = server.create_app(tmp_path / "db.sqlite", monitor=False)
    client = TestClient(app, client=("127.0.0.1", 5000), base_url="http://127.0.0.1:8765")
    try:
        yield Shell(client, app, commands, run, tmp_path)
    finally:
        run(["tmux", "kill-server"], capture_output=True)


class Shell:
    def __init__(self, client, app, commands, run, home):
        self.client, self.app, self.commands, self.run, self.home = client, app, commands, run, home

    def post(self, what, body, **kwargs):
        return self.client.post(f"/api/shell/{what}", json=body, **kwargs)

    def start(self):
        assert self.post("start", {}).json() == {"ok": True}
        self.until(lambda: self.screen()["text"].strip() == "$", "a prompt")

    def type(self, text):
        assert self.post("type", {"text": text, "id": str(uuid.uuid4())}).json() == {"ok": True}

    def key(self, key):
        assert self.post("type", {"key": key, "id": str(uuid.uuid4())}).json() == {"ok": True}

    def screen(self):
        return self.client.get("/api/shell").json()

    def until(self, test, what):
        deadline = time.monotonic() + 8
        while not test():
            assert time.monotonic() < deadline, (what, self.screen())
            time.sleep(0.05)

    def shows(self, text):
        self.until(lambda: text in self.screen()["text"], text)

    def out(self, *args):
        return self.run(["tmux", *args], capture_output=True, text=True, timeout=5).stdout


def test_a_shell_starts_runs_and_ends(made):
    assert made.screen() == {"running": False, "text": ""}
    assert made.post("type", {"text": "echo lost", "id": str(uuid.uuid4())}).status_code == 409
    made.start()
    made.type("echo $((40+2)) $PWD")
    made.shows(f"42 {made.home}"[:45])
    made.type("shopt -q login_shell && echo it-is-a-'login'-shell")
    made.shows("it-is-a-login-shell")
    # A second start, or a hub that starts again, finds the same shell.
    made.type("kept=still-here")
    assert made.post("start", {}).json() == {"ok": True}
    again = TestClient(server.create_app(made.home / "db.sqlite", monitor=False),
                       client=("127.0.0.1", 5000), base_url="http://127.0.0.1")
    again.post("/api/shell/type", json={"text": "echo $kept$kept", "id": str(uuid.uuid4())})
    made.shows("still-herestill-here")
    made.type("exit")
    made.until(lambda: not made.screen()["running"], "it ended")
    made.start()


def test_it_keeps_its_size_beside_the_owners_other_terminals(made):
    size = lambda: made.out("display-message", "-p", "-t", "=buzz-shell:", "#{window_width}x#{window_height}").strip()  # noqa: E731
    made.out("new-session", "-d", "-s", "work", "cat")
    server = made.out("display-message", "-p", "#{b:socket_path}").strip()
    pid, terminal = pty.fork()
    if pid == 0:
        os.environ.update(TERM="xterm")
        os.execvp("tmux", ["tmux", "-L", server, "-f", "/dev/null", "attach", "-t", "=work"])
    try:
        def resize(columns, rows):
            fcntl.ioctl(terminal, termios.TIOCSWINSZ, struct.pack("HHHH", rows, columns, 0, 0))
            os.kill(pid, signal.SIGWINCH)
            made.until(lambda: made.out("list-clients", "-F", "#{client_width}").strip() == str(columns), "the terminal's size")

        # A phone in another session: tmux would give the new window its size.
        resize(56, 17)
        made.post("start", {})
        assert size() == "50x40"
        resize(120, 30)
        assert size() == "50x40"
        # One that got another size gets its own back when the page looks, and keeps it.
        made.out("resize-window", "-t", "=buzz-shell:", "-x", "56", "-y", "16")
        made.type("echo " + "0123456789" * 5)
        assert size() == "56x16"
        made.until(lambda: made.screen()["running"] and size() == "50x40", "its own size")
        assert made.out("show-options", "-wv", "-t", "=buzz-shell:", "window-size").strip() == "manual"
        assert max(map(len, made.screen()["text"].split("\n"))) <= 50
        assert made.out("display-message", "-p", "-t", "=work:", "#{window_width}").strip() == "120"
    finally:
        os.kill(pid, signal.SIGKILL)
        os.waitpid(pid, 0)
        os.close(terminal)


def test_it_is_not_an_agent_and_has_nothing_of_the_hub(made):
    made.start()
    made.type("env > env.txt; echo written")
    made.shows("\nwritten")
    env = (made.home / "env.txt").read_text()
    assert "AGENT_SWARM_AUTOREGISTER=0" in env
    for name in ("CLAUDE_CODE_SESSION_ID", "AGENT_SWARM_TOKEN", "SOME_API_KEY"):
        assert name not in env
    pane = made.out("display-message", "-p", "-t", "=buzz-shell:", "#{pane_id}").strip()
    refused = made.client.post("/register", json={"tmux_pane": pane, "flavor": "claude", "agent_id": "s-1"})
    assert refused.status_code == 409 and "not an agent" in refused.text
    state = made.client.get("/api/state").json()
    assert state["recipients"] == [] and state["shell"] is True
    assert made.client.post("/owner/send", json={"to": "buzz-shell", "content": "hello"}).status_code >= 400
    assert restore.read_layout() == []


def test_a_password_is_nowhere_but_in_its_program(made, caplog, monkeypatch):
    caplog.set_level(logging.DEBUG)
    made.start()
    made.type("read -rs -p 'Password: ' p; echo; printf %s \"$p\" | sha256sum; printf %s \"$p\" > got")
    made.shows("Password: ")
    seen, done = [], threading.Event()

    def watch():
        while not done.is_set():
            for path in Path("/proc").glob("[0-9]*/cmdline"):
                try:
                    if SECRET.encode() in path.read_bytes():
                        seen.append(str(path))
                except OSError:
                    pass

    watcher = threading.Thread(target=watch)
    watcher.start()
    try:
        answer = made.post("type", {"text": SECRET, "id": str(uuid.uuid4())})
        made.until(lambda: (made.home / "got").exists() and (made.home / "got").read_text(), "the program has it")
    finally:
        done.set()
        watcher.join()
    assert (made.home / "got").read_text() == SECRET
    (made.home / "got").unlink()
    assert seen == [] and SECRET not in answer.text
    assert SECRET not in str(made.commands) and SECRET not in caplog.text
    assert SECRET not in made.screen()["text"]
    assert made.out("list-buffers") == ""
    made.app.state.hub.conn.commit()
    for path in made.home.rglob("*"):
        if path.is_file():
            assert SECRET.encode() not in path.read_bytes(), path


@pytest.mark.parametrize("fails", ["timeout", "error"])
def test_a_fault_of_tmux_says_not_clear_and_leaves_no_buffer(made, monkeypatch, caplog, fails):
    made.start()
    run = subprocess.run

    def broken(argv, **kwargs):
        if "load-buffer" in argv:
            run(["tmux", *argv[6:10]], **kwargs)  # the text is in tmux, then it stops
            assert SECRET in run(["tmux", "show-buffer", "-b", argv[8]], capture_output=True, text=True).stdout
            if fails == "timeout":
                raise subprocess.TimeoutExpired(argv, 5, output=SECRET)
            return subprocess.CompletedProcess(argv, 1, "", f"strange: {SECRET}")
        return run(argv, **kwargs)

    monkeypatch.setattr(subprocess, "run", broken)
    body = {"text": SECRET, "id": str(uuid.uuid4())}
    answer = made.post("type", body)
    assert answer.status_code == 504 and answer.json()["detail"]["why"] == "unclear"
    assert SECRET not in answer.text + caplog.text
    assert made.out("list-buffers") == ""
    # Sent again as the same press, it is not typed a second time.
    monkeypatch.setattr(subprocess, "run", run)
    assert made.post("type", body).json() == {"ok": True, "repeated": True}


@pytest.mark.parametrize("loaded,lost", [(False, False), (True, False), (True, True)])
def test_a_tmux_that_hangs_keeps_no_password_when_it_goes_on(made, monkeypatch, caplog, loaded, lost):
    made.start()
    server_pid = int(made.out("display-message", "-p", "#{pid}"))
    monkeypatch.setattr(shell, "ANSWER_WITHIN", 0.5)
    run, deleted = subprocess.run, []

    def hang(argv, **kwargs):
        if "load-buffer" in argv:
            if loaded:  # it stops just after it took the text
                run(["tmux", *argv[6:10]], **kwargs)
            os.kill(server_pid, signal.SIGSTOP)
        if lost and "delete-buffer" in argv and not deleted:  # it never reaches tmux
            deleted.append(argv)
            raise subprocess.TimeoutExpired(argv, 0.5)
        return run(argv, **kwargs)

    monkeypatch.setattr(subprocess, "run", hang)
    try:
        answer = made.post("type", {"text": SECRET, "id": str(uuid.uuid4())})
    finally:
        os.kill(server_pid, signal.SIGCONT)
    assert answer.status_code == 504 and answer.json()["detail"]["why"] == "unclear"
    assert SECRET not in answer.text + caplog.text
    if loaded:
        made.until(lambda: "buzz-shell-" not in made.out("list-buffers"), "no buffer is left")
    time.sleep(1.2)
    assert made.out("list-buffers") == ""


def test_many_presses_at_once_stay_whole(made):
    made.start()
    made.type("cat > all")
    lines = [f"{n}-" + "x" * 30 for n in range(12)]
    with ThreadPoolExecutor(12) as pool:
        list(pool.map(made.type, lines))
    made.key("C-d")
    made.until(lambda: sorted((made.home / "all").read_text().splitlines()) == sorted(lines), "every line, once")


def test_one_press_is_typed_once(made):
    made.start()
    body = {"text": "echo x >> times", "id": str(uuid.uuid4())}
    assert made.post("type", body).json() == {"ok": True}
    assert made.post("type", body).json() == {"ok": True, "repeated": True}
    made.type("echo done-$(wc -l < times)-done")
    made.shows("done-1-done")


def test_keys_lines_and_long_output(made):
    made.start()
    made.type("sleep 60; echo not-reached")
    time.sleep(0.3)
    made.key("C-c")
    made.type("echo Grüße-🐝-你好 'a  b'")
    made.shows("Grüße-🐝-你好 a  b")
    made.type("cat > lines <<'END'\none\n\ttwo; $x `y`\n-t\nEND\n")
    made.until(lambda: (made.home / "lines").exists() and (made.home / "lines").read_text() == "one\n\ttwo; $x `y`\n-t\n", "lines")
    made.type("seq 1 150")
    made.shows("\n150\n")
    assert "\n40\n" in made.screen()["text"]
    made.key("Up")
    made.key("Enter")
    made.type("less lines")
    made.shows("lines (END)")
    assert "\n150\n" not in made.screen()["text"]
    made.key("y")
    made.type("q")
    for key in shell.KEYS:
        if key not in ("C-d", "C-c"):
            made.key(key)
    made.key("C-c")
    made.until(lambda: made.screen()["text"].rstrip().endswith("$"), "a prompt after Ctrl-C")
    made.key("C-d")
    made.until(lambda: not made.screen()["running"], "Ctrl-D ends it")


def test_other_windows_keep_their_size(made):
    made.out("new-session", "-d", "-s", "buzz-shell-mine", "-x", "200", "-y", "60")
    assert made.screen()["running"] is False  # a longer name is another session
    made.start()
    sizes = made.out("list-windows", "-a", "-F", "#{session_name} #{window_width}x#{window_height}").splitlines()
    assert sorted(sizes) == ["buzz-shell 50x40", "buzz-shell-mine 200x60"]


def bad_requests():
    ok = {"id": "0" * 8}
    yield 422, {"json": {**ok, "text": [SECRET]}}
    yield 422, {"json": {**ok, "text": SECRET, "key": "Enter"}}
    yield 422, {"json": {**ok, "key": SECRET}}
    yield 422, {"json": {**ok, "key": [SECRET]}}
    yield 422, {"json": {"text": SECRET}}
    yield 422, {"json": {"text": SECRET, "id": SECRET}}
    yield 422, {"json": {**ok, "text": SECRET + "\x1b[201~"}}
    yield 422, {"content": b'{"id":"00000000","text":"' + SECRET.encode() + b'\\ud800"}', "headers": {"content-type": "application/json"}}
    yield 413, {"json": {**ok, "text": SECRET * 2000}}
    yield 413, {"json": {**ok, "text": SECRET * 20000}}
    yield 422, {"json": [SECRET]}
    yield 422, {"content": SECRET.encode(), "headers": {"content-type": "application/json"}}
    yield 422, {"content": b"\xff" + SECRET.encode(), "headers": {"content-type": "application/json"}}
    yield 415, {"content": '{"id":"00000000","text":"' + SECRET + '"}', "headers": {"content-type": "text/plain"}}


@pytest.mark.parametrize("status,sent", bad_requests())
def test_a_wrong_request_types_nothing_and_repeats_nothing(made, caplog, status, sent):
    made.start()
    before = len(made.commands)
    answer = made.client.post("/api/shell/type", **sent)
    assert answer.status_code == status
    assert SECRET[:12] not in answer.text + caplog.text
    assert len(made.commands) == before


def test_only_the_owner(made):
    made.start()
    asks = [("GET", "/api/shell", None), ("POST", "/api/shell/start", {}),
            ("POST", "/api/shell/type", {"text": "touch broken-in", "id": "0" * 8})]
    hub = made.app.state.hub
    service_token = service_credentials.TOKEN_PREFIX + "robot"
    services.register(hub.conn, "robot", db.nodes.hash_token(service_token))
    db.set_node_token(hub.conn, "other", "node-token")
    tokens = ["node-token", service_token, scan.PREFIX + "x", "wrong"]
    before = len(made.commands)
    for method, path, body in asks:
        def status(client=made.client, **headers):
            return client.request(method, path, json=body, headers={k.replace("_", "-"): v for k, v in headers.items()}).status_code
        for token in tokens:
            assert status(authorization=f"Bearer {token}") in (401, 403)
        away = TestClient(made.app, client=("100.64.0.9", 5000), base_url="http://127.0.0.1")
        assert status(away) == 401
        assert status(away, tailscale_user_login="me@example.com") in (401, 403)
    assert len(made.commands) == before
    # The phone, through Tailscale Serve.
    phone = {"host": "hub.tail1.ts.net:8445", "tailscale-user-login": "me@example.com"}
    assert made.client.get("/api/shell", headers=phone).json()["running"] is True


def test_another_website_does_not_reach_it(made):
    made.start()
    here, phone = {"host": "127.0.0.1:8765"}, {"host": "hub.tail1.ts.net:8445", "tailscale-user-login": "me@example.com"}
    foreign = [
        # A name of the website's own that points at this machine, also with a forged login.
        {"host": "evil.example:8765"},
        {"host": "evil.example", "tailscale-user-login": "me@example.com"},
        {"host": "127.0.0.1.evil.example"},
        {"host": "hub.tail1.ts.net"},
        # Another page, on another name or only on another port.
        {**here, "origin": "https://evil.example"},
        {**here, "origin": "http://127.0.0.1:8531"},
        {**here, "origin": "null"},
        {**phone, "origin": "https://other.tail2.ts.net"},
    ]
    before = len(made.commands)
    asks = [("GET", "/api/shell", None), ("POST", "/api/shell/start", {}),
            ("POST", "/api/shell/type", {"text": "touch broken-in", "id": "0" * 8})]
    for method, path, body in asks:
        for headers in foreign:
            answer = made.client.request(method, path, json=body, headers=headers)
            assert answer.status_code == 403, (method, path, headers)
            assert "running" not in answer.text
        if method == "POST":
            for site in ("cross-site", "same-site"):
                assert made.client.post(path, json=body, headers={**here, "sec-fetch-site": site}).status_code == 403
    assert len(made.commands) == before
    # The dashboard's own page, here and on the phone.
    for headers in ({**here, "origin": "http://127.0.0.1:8765"}, {**phone, "origin": "https://hub.tail1.ts.net:8445"}):
        press = {"key": "Enter", "id": str(uuid.uuid4())}
        assert made.client.post("/api/shell/type", json=press, headers=headers).json() == {"ok": True}
        assert made.client.get("/api/shell", headers=headers).json()["running"] is True


def test_one_switch_turns_it_off(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_SHELL", "0")
    client = TestClient(server.create_app(tmp_path / "db.sqlite", monitor=False),
                        client=("127.0.0.1", 5000), base_url="http://127.0.0.1")
    assert client.get("/api/shell").status_code == 404
    assert client.post("/api/shell/start", json={}).status_code in (404, 405)
    assert client.post("/api/shell/type", json={"text": "x", "id": "0" * 8}).status_code in (404, 405)
    assert client.get("/api/state").json()["shell"] is False
