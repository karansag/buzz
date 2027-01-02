"""A private hub for BuzzKit's tests: the real server, with invented agents and
no terminals. A text "typed" into an agent is only kept in a list.

    python ios/BuzzKit/Tests/hub.py            prints {"url": ...} and serves until stopped

POST /_test changes how it behaves, with any of these:
  {"lose": 1}                        the next POSTs are done, but their answer is lost
  {"refuse": true}                   typing into a terminal fails
  {"say": ["stoat", "text", "Question?"]}  that agent writes to the owner; the question is optional
  {"comment": [ID, "stoat", "text"]} that agent comments on a task
  {"gone": "stoat"}                  its terminal is gone; {"back": "stoat"}
  {"deaf": 1}                        speech to text fails that many times
GET /_test shows what was typed and how many requests came, by path.
"""

import atexit
import collections
import json
import os
import shutil
import signal
import socket
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
folder = Path(tempfile.mkdtemp(prefix="buzzkit-hub-"))
atexit.register(shutil.rmtree, folder, ignore_errors=True)
signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))  # else nothing is cleaned up

how = {"lose": 0, "refuse": False, "deaf": 0}


class Whisper(BaseHTTPRequestHandler):
    """Stands in for the speech server. It "hears" what file came."""

    def answer(self, status, body=b""):
        self.send_response(status)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.answer(200)

    def do_POST(self):
        form = self.rfile.read(int(self.headers["content-length"]))
        head, _, rest = form.partition(b'name="file"')[2].partition(b"\r\n\r\n")
        sound = rest.rpartition(b"\r\n--")[0]
        if how["deaf"] > 0:
            how["deaf"] -= 1
            return self.answer(500)
        name = head.partition(b'filename="')[2].partition(b'"')[0].decode()
        self.answer(200, json.dumps({"text": f" heard {name}, {len(sound)} bytes "}).encode())

    def log_message(self, *args):
        pass


whisper = ThreadingHTTPServer(("127.0.0.1", 0), Whisper)
threading.Thread(target=whisper.serve_forever, daemon=True).start()

# Before importing Buzz: nothing may reach the user's settings or terminals.
for name in list(os.environ):
    if name.startswith(("AGENT_SWARM_", "TMUX", "CLAUDE", "CODEX", "REX_", "XAI_")):
        del os.environ[name]
(folder / "bin").mkdir()
(folder / "bin/tmux").write_text("#!/bin/sh\nexit 97\n")
(folder / "bin/tmux").chmod(0o755)
os.environ.update(HOME=str(folder), TMUX_TMPDIR=str(folder), PATH=f"{folder}/bin:{os.environ['PATH']}",
                  AGENT_SWARM_CONFIG=str(folder / "none.toml"), AGENT_SWARM_NODE_HOME=str(folder / "node"),
                  AGENT_SWARM_NODE="testnode", AGENT_SWARM_REX=str(folder / "none"),
                  AGENT_SWARM_WHISPER_URL=f"http://127.0.0.1:{whisper.server_port}/v1/audio/transcriptions",
                  AGENT_SWARM_XAI_KEY_FILE=str(folder / "none"), AGENT_SWARM_SUMMARY_URL="http://127.0.0.1:9")

import uvicorn  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from agent_swarm import occupant, tmux  # noqa: E402
from agent_swarm.server import create_app  # noqa: E402

PEOPLE = ["stoat", "ferret", "otter", "tapir"]
panes = {f"%{i + 1}": name for i, name in enumerate(PEOPLE)}
pane_of = {name: pane for pane, name in panes.items()}
gone, typed, seen = set(), [], collections.Counter()


def table():
    return {p: {"label": f"test:{p[1:]}.0", "command": "claude", "title": ""} for p, n in panes.items() if n not in gone}


def deliver(pane, text, *args, **kwargs):
    if how["refuse"]:
        return False, "the screen is blank"
    typed.append({"agent": panes[pane], "text": text})
    return True, None


tmux.pane_table = table
tmux.no_server = lambda: False
tmux.server_id = lambda: "test"
tmux.resolve_pane = lambda target: (target, target) if target in table() else None
tmux.deliver = deliver
tmux.rename_window = tmux.tag_pane = lambda *a, **k: (True, None)
tmux.capture_pane = lambda pane, *a, **k: ((f"\x1b[1;32mok\x1b[0m {panes[pane]}\n\n", None) if pane in table() else (None, "no such pane"))
tmux.ancestors = lambda pid=None: []
occupant.read = lambda pane, flavor: (occupant.Occupant("100", "1", 0.0), None)
occupant.not_idle = lambda pane, flavor, idle_hash: None

app = create_app(folder / "db.sqlite", monitor=False)
hub = app.state.hub
client = TestClient(app, client=("127.0.0.1", 50000), base_url="http://127.0.0.1:8765")


def post(path, method="POST", **body):
    r = client.request(method, path, json=body)
    assert r.status_code < 300, (path, r.text)
    return r.json()


for pane, name in panes.items():
    post("/register", tmux_pane=pane, requested_user=name, agent_id=f"session-{name}", flavor="claude", model="claude-opus-5-6")
    hub.registry[name] = {"flavor": "claude", "status": "idle", "detail": None, "since": time.time(), "context": {"percent": 41.0, "window": "1.0M"}}
made = post("/teams", name="Meadow")
team = (made.get("team") or made)["id"]
for name in PEOPLE[:3]:
    post(f"/agents/{name}/team", team_id=team)
post(f"/teams/{team}", method="PATCH", queen="ferret")
now = time.time()
for i in range(150):
    mine = i % 3 == 0
    hub.conn.execute("INSERT INTO messages(ts,sender,recipient,content,status) VALUES(?,?,?,?,'delivered')",
                     (now - (150 - i) * 60, "owner" if mine else "stoat", "stoat" if mine else "owner", f"Message {i}"))
for i in range(1, 6):
    hub.conn.execute("INSERT INTO tasks(id,title,description,assignee,status,created_at,updated_at,team_id,note) VALUES(?,?,?,?,?,?,?,?,?)",
                     (i, f"Task {i}", "A **description**.", "stoat", "done" if i < 3 else "picked_up", now, now - i * 86400 * 3, team, "It works." if i < 3 else None))
for i in range(75):
    hub.conn.execute("INSERT INTO task_comments(task_id,author,body,created_at,kind) VALUES(5,?,?,?,'comment')",
                     (["stoat", "ferret", "owner"][i % 3], f"Comment {i}", now - (75 - i) * 60))
hub.conn.commit()


@app.get("/_test")
def test_seen():
    return {"typed": typed, "requests": seen}


@app.post("/_test")
def test_change(change: dict):
    for key, value in change.items():
        if key in how:
            how[key] = value
        elif key == "gone":
            gone.add(value)
        elif key == "back":
            gone.discard(value)
        elif key == "say":
            name, text, *asks = value
            post("/send", tmux_pane=pane_of[name], recipient="owner", content=text, **({"asks": asks[0]} if asks else {}))
        elif key == "comment":
            task, name, text = value
            post(f"/tasks/{task}/comments", tmux_pane=pane_of[name], body=text)
    return how


async def outer(scope, receive, send):
    """The hub, losing answers as /_test asked."""
    if scope["type"] != "http" or scope["path"] == "/_test" or scope["client"][0] == "testclient":
        return await app(scope, receive, send)
    seen[scope["path"]] += 1
    if scope["method"] == "POST" and how["lose"] > 0:
        how["lose"] -= 1

        async def nothing(_message):
            pass
        await app(scope, receive, nothing)
        raise ConnectionAbortedError("the test asked to lose this answer")
    await app(scope, receive, send)


# A port of its own, so never the one of a hub in use.
listener = socket.socket()
listener.bind(("127.0.0.1", 0))
listener.listen()  # A test can connect as soon as it sees the URL, before uvicorn starts.
print(json.dumps({"url": f"http://127.0.0.1:{listener.getsockname()[1]}"}), flush=True)
uvicorn.Server(uvicorn.Config(outer, log_level="critical", lifespan="off")).run(sockets=[listener])
