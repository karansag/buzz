"""Large responses go out gzipped to clients that accept it."""

import gzip

from fastapi.testclient import TestClient

from agent_swarm import server
from agent_swarm.routes import dashboard


def _client(tmp_path):
    return TestClient(server.create_app(tmp_path / "db.sqlite", monitor=False), client=("127.0.0.1", 50000))


def test_the_page_bundle_and_state_are_gzipped(tmp_path):
    c = _client(tmp_path)
    for i in range(40):
        c.post("/tasks", json={"title": f"task {i} " + "words " * 20})
    for path in ("/static/portal.js", "/api/state"):
        with c.stream("GET", path, headers={"Accept-Encoding": "gzip"}) as r:
            sent = b"".join(r.iter_raw())
        assert r.status_code == 200 and r.headers["content-encoding"] == "gzip", path
        assert len(sent) < len(gzip.decompress(sent)) / 2, path


def test_no_gzip_without_accept_encoding_and_304_still_works(tmp_path):
    c = _client(tmp_path)
    raw = c.get("/static/portal.js", headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in raw.headers
    assert raw.content == (dashboard.PORTAL_STATIC_PATH / "portal.js").read_bytes()
    etag = c.get("/api/state", headers={"Accept-Encoding": "gzip"}).headers["etag"]
    again = c.get("/api/state", headers={"Accept-Encoding": "gzip", "If-None-Match": etag})
    assert again.status_code == 304 and again.content == b""
