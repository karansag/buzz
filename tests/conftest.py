"""Shared fixtures. Every test gets isolated settings and no real hub;
`client` and `hub` give a test app with a faked tmux."""

import json
import os
import re
import tempfile
from contextlib import ExitStack
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import tmux_guard

# The hub lets the owner in only by its own names; "testserver" is none.
_make_client = TestClient.__init__


def _client_at_loopback(self, *args, base_url="http://127.0.0.1:8765", **kwargs):
    _make_client(self, *args, base_url=base_url, **kwargs)


TestClient.__init__ = _client_at_loopback

# Before importing Buzz: several modules bind paths at import, and collection
# and session fixtures run before the per-test environment is in place.
_suite = pytest.MonkeyPatch()
_roots = ExitStack()
_home = tempfile.TemporaryDirectory(prefix="buzz-home-")
_suite.setenv("HOME", _home.name)
for _var in ("AGENT_SWARM_DB", "AGENT_SWARM_NODE_HOME", "AGENT_SWARM_HANDOFF_DIR",
             "AGENT_SWARM_APNS_KEY", "AGENT_SWARM_APNS_TEAM", "AGENT_SWARM_APNS_KEY_ID",
             "AGENT_SWARM_CONFIG", "CLAUDE_CONFIG_DIR", "CODEX_HOME",
             "PI_CODING_AGENT_DIR", "ANTIGRAVITY_APP_DATA_DIR"):
    _suite.delenv(_var, raising=False)
_refused = tmux_guard.isolate(_roots.enter_context(tmux_guard.short_root()), _suite)

from agent_swarm import client as buzz, handoff, harnesses, names, occupant, server, tmux
from agent_swarm.routes import agents as agents_routes


def pytest_unconfigure(config):
    try:
        tmux_guard.check(_refused)
    finally:
        _suite.undo()
        _roots.close()
        _home.cleanup()


@pytest.fixture(autouse=True)
def _private_tmux():
    with tmux_guard.short_root() as root, pytest.MonkeyPatch.context() as patch:
        refused = tmux_guard.isolate(root, patch)
        yield refused
        tmux_guard.check(refused)


@pytest.fixture(autouse=True)
def _isolated_settings(monkeypatch, tmp_path):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("AGENT_SWARM_CONFIG", str(tmp_path / "no-such-node.toml"))
    monkeypatch.setenv("AGENT_SWARM_NODE_HOME", str(tmp_path / "node-home"))
    for flavor in harnesses.SPAWNABLE_FLAVORS:
        monkeypatch.delenv(f"AGENT_SWARM_{flavor.upper()}_COMMAND", raising=False)
    # The harness session ids too: tests run inside Claude Code or Codex.
    for var in ("AGENT_SWARM_URL", "AGENT_SWARM_TOKEN", "AGENT_SWARM_NODE",
                "AGENT_SWARM_TABS",
                "CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID", "CODEX_SESSION_ID", "PI_SESSION_ID",
                "ANTIGRAVITY_CONVERSATION_ID",
                "CLAUDE_MODEL", "ANTHROPIC_MODEL", "CODEX_MODEL", "PI_MODEL"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("ANTIGRAVITY_APP_DATA_DIR", str(tmp_path / "no-agy-home"))
    # `agy models` asks Google's servers; tests get no catalog unless they fake one.
    monkeypatch.setattr(harnesses, "_agy_models_output", lambda: "")
    monkeypatch.setattr(harnesses, "_agy_models", None)
    monkeypatch.setenv("CODEX_HOME", str(tmp_path / "no-codex-home"))
    monkeypatch.setenv("PI_CODING_AGENT_DIR", str(tmp_path / "no-pi-home"))
    # And the process tree: `register` reads its harness from the ancestry.
    monkeypatch.setattr(tmux, "ancestors", lambda pid=None: [])
    # No Rex: a machine with rex installed must not have its server read.
    for var in ("REX_BLOCK", "REX_SERVER", "REX_SESSION"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("AGENT_SWARM_REX", str(tmp_path / "no-rex"))
    # No voice keys or services: the hub must not read the real xAI key.
    monkeypatch.delenv("XAI_API_KEY", raising=False)
    monkeypatch.setenv("AGENT_SWARM_XAI_KEY_FILE", str(tmp_path / "no-xai.key"))
    monkeypatch.delenv("AGENT_SWARM_WHISPER_URL", raising=False)
    # Nor use the real local LLM: nothing listens on the discard port.
    monkeypatch.setenv("AGENT_SWARM_SUMMARY_URL", "http://127.0.0.1:9")


# The pool names that no test file mentions. Read when the tests start, so a new test counts too.
_TESTS = "\n".join(path.read_text(encoding="utf-8") for path in Path(__file__).parent.glob("*.py"))
_FREE_NAMES = [name for name in names.POOL if not re.search(rf"\b{name}\b", _TESTS)]


@pytest.fixture(autouse=True)
def _random_names_are_free(monkeypatch):
    """An agent that registers without a name gets a random one. In a test it
    is never one that the test gives to another agent, and not the same one
    twice while others are left, though a removed agent's name is free again."""
    pick, given = names.pick, set()

    def pick_new(taken, rng=None):
        if rng is not None:  # the test chose the order
            return pick(taken, rng)
        name = pick(taken | given)
        if name not in names.POOL:  # all were given: the real choice
            name = pick(taken)
        given.add(name)
        return name

    monkeypatch.setattr(names, "POOL", _FREE_NAMES)
    monkeypatch.setattr(names, "pick", pick_new)


@pytest.fixture(autouse=True)
def _fake_tmux_answers(monkeypatch):
    """An empty pane table in a test means no tmux, not a tmux too slow to
    answer; the check would otherwise ask this machine's own tmux."""
    monkeypatch.setattr(tmux, "no_server", lambda: True)


@pytest.fixture(scope="session")
def _harness_stand_ins(tmp_path_factory):
    """A folder with a program for each harness that only notes it was run, and that note."""
    folder = tmp_path_factory.mktemp("harnesses")
    ran = folder / "ran"
    for name in {harnesses.get(flavor).binary for flavor in harnesses.SPAWNABLE_FLAVORS}:
        program = folder / name
        program.write_text(f"#!/bin/sh\necho {name} \"$@\" >> '{ran}'\nexit 1\n")
        program.chmod(0o755)
    return folder, ran


@pytest.fixture(autouse=True)
def _no_real_harness(_harness_stand_ins, monkeypatch):
    """No test may start a real harness by its name: it could resume a real
    session or update itself. The test that tries fails."""
    folder, ran = _harness_stand_ins
    ran.write_text("")
    monkeypatch.setenv("PATH", f"{folder}{os.pathsep}{os.environ['PATH']}")
    yield ran
    if os.path.getsize(ran):  # the test's own fakes are still in place, some for Path
        with open(ran) as lines:
            pytest.fail(f"the test started a harness by its real name: {lines.read()}")


def pytest_configure(config):
    config.addinivalue_line("markers", "real_network: the test may open real HTTP connections")


@pytest.fixture(autouse=True)
def _no_real_network(request, monkeypatch):
    """No test may open a real HTTP connection.

    The CLI's default hub is the live one on 127.0.0.1:8765, and this file
    clears AGENT_SWARM_URL, so a CLI test whose fake misses a call would
    otherwise act on the live hub as its owner. TestClient uses its own
    transport and is unaffected. A test that runs its own server marks
    itself real_network.
    """
    if request.node.get_closest_marker("real_network"):
        return
    import httpx

    def refuse(self, request, *args, **kwargs):
        raise AssertionError(f"test reached a real network: {request.method} {request.url}")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", refuse)
    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", refuse)


def hub_response(status: int = 200, body=None, method: str = "GET", url: str = "http://hub.test/") -> httpx.Response:
    """A real httpx.Response from the hub: a str body is sent as text, anything else as JSON."""
    content = {"text": body} if isinstance(body, str) else {"json": body}
    return httpx.Response(status, **content, request=httpx.Request(method, url))


@pytest.fixture
def fake_hub(monkeypatch):
    """The hub behind client.hub_request, faked at httpx.request.

    Each call is kept in `fake_hub.calls` as (method, path, kwargs), where path
    is the URL without base_url(). `fake_hub.handler(method, path, kwargs)`
    answers it: with an httpx.Response, a (status, body) pair for hub_response,
    or by raising (httpx.ConnectError for a hub that is down). The default
    answers 200 {}.
    """
    hub = SimpleNamespace(calls=[], handler=lambda method, path, kwargs: (200, {}))

    def request(method, url, **kwargs):
        base = buzz.base_url()
        assert url.startswith(base), f"{url} is not on the hub at {base}"
        path = url[len(base):]
        hub.calls.append((method, path, kwargs))
        answer = hub.handler(method, path, kwargs)
        return answer if isinstance(answer, httpx.Response) else hub_response(*answer, method=method, url=url)

    monkeypatch.setattr(buzz.httpx, "request", request)
    return hub


@pytest.fixture(autouse=True)
def _no_optional_harness_flags(monkeypatch):
    """Tests that care about optional harness flags opt in by patching harness_accepts."""
    monkeypatch.setattr(harnesses, "harness_accepts", lambda binary, flag: False)


@pytest.fixture(autouse=True)
def _codex_release(monkeypatch):
    """The Codex `buzz switch` finds in a pane; never this machine's own binary."""
    monkeypatch.setattr(handoff.codex_launch, "resolve",
                        lambda pane, cwd: handoff.codex_launch.Launch((0, 177, 3), "openai"))


@pytest.fixture
def codex_catalog():
    """A Codex model cache in the test's CODEX_HOME, as Codex writes it."""
    home = Path(os.environ["CODEX_HOME"])
    home.mkdir(parents=True, exist_ok=True)
    models = [
        {"slug": "gpt-5.6-luna", "visibility": "list", "priority": 9},
        {"slug": "gpt-6.1-sol", "visibility": "list", "priority": 1},
        {"slug": "gpt-reserve", "visibility": "hide", "priority": 4},
        {"slug": "gpt-6-astra", "visibility": "list", "priority": 2},
    ]
    (home / "models_cache.json").write_text(json.dumps({"models": models}))
    return ["gpt-6.1-sol", "gpt-6-astra", "gpt-5.6-luna"]


@pytest.fixture()
def client(tmp_path, monkeypatch):
    calls = []
    purposes = []

    def fake_deliver(
        pane,
        text,
        message_prefix=None,
        submit_key=harnesses.DEFAULT_SUBMIT_KEY,
        flavor=None,
        *,
        purpose,
        expect_argv=None,
    ):
        calls.append((pane, text, message_prefix, submit_key, flavor))
        purposes.append(purpose)
        return True, None

    window_names = []
    pane_tags = []

    def fake_tag_pane(pane, handle):
        pane_tags.append((pane, handle))
        return True, None

    def fake_rename_window(pane, name):
        window_names.append((pane, name))
        return True, None

    monkeypatch.setattr(tmux, "deliver", fake_deliver)
    monkeypatch.setattr(tmux, "rename_window", fake_rename_window)
    monkeypatch.setattr(tmux, "tag_pane", fake_tag_pane)
    # Fake panes are their own ids, all from one tmux server; an unknown
    # target resolves to nothing, as tmux would.
    monkeypatch.setattr(
        tmux, "resolve_pane",
        lambda target: (target, target) if target in tmux.pane_table() else None,
    )
    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    # Existing and live panes derive from this one table.
    monkeypatch.setattr(
        tmux, "pane_table",
        lambda: {
            "0:0.0": {"label": "0:0.0", "command": "claude", "title": ""},
            "0:1.0": {"label": "0:1.0", "command": "claude", "title": ""},
            "0:2.0": {"label": "0:2.0", "command": "bash", "title": ""},
        },
    )
    monkeypatch.setattr(
        tmux, "capture_pane", lambda pane, colors=False: (f"screen of {pane}\n$ ", None)
    )

    # A switch looks at the pane's real process and screen (occupant): here
    # it is always the agent's harness, idle. test_occupant.py has the rest.
    monkeypatch.setattr(occupant, "read", lambda pane, flavor: (occupant.Occupant("100", "1", 0.0), None))
    monkeypatch.setattr(occupant, "not_idle", lambda pane, flavor, idle_hash: None)
    monkeypatch.setattr(occupant, "launch_ended", lambda pane, token: False)
    # No harness is started here, so there is nothing to wait for.
    monkeypatch.setattr(agents_routes, "RESTART_WAIT", 0.0)

    spawns = []
    spawn_cwds = []

    def fake_spawn_window(session=tmux.AGENTS_SESSION, command=None, cwd=None):
        spawns.append((session, command))
        spawn_cwds.append(cwd)
        pane = f"agents:{len(spawns)}.0"
        return tmux.Created(pane, pane, "srv-1"), None

    monkeypatch.setattr(tmux, "spawn_window", fake_spawn_window)
    kills = []

    def fake_kill_pane(pane):
        kills.append(pane)
        return True, None

    monkeypatch.setattr(tmux, "kill_pane", fake_kill_pane)
    app = server.create_app(tmp_path / "db.sqlite", monitor=False)
    c = TestClient(app, client=("127.0.0.1", 50000))
    c._calls = calls
    c._purposes = purposes
    c._spawns = spawns
    c._spawn_cwds = spawn_cwds
    c._kills = kills
    c._window_names = window_names
    c._pane_tags = pane_tags
    return c


@pytest.fixture()
def hub(tmp_path, monkeypatch):
    monkeypatch.setattr(tmux, "capture_pane", lambda pane, **kw: ("", None))
    monkeypatch.setattr(tmux, "server_id", lambda: "srv-1")
    monkeypatch.setattr(tmux, "resolve_pane", lambda t: (t, t))
    monkeypatch.setattr(
        tmux, "pane_table",
        lambda: {"%1": {"label": "a:0.0", "command": "claude", "title": ""}},
    )
    monkeypatch.setattr(tmux, "deliver", lambda *a, **k: (True, None))
    monkeypatch.setattr(tmux, "tag_pane", lambda *a: (True, None))
    return server.create_app(tmp_path / "db.sqlite", monitor=False)
