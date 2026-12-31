"""Extra dashboard tabs: pages named in AGENT_SWARM_TABS, served below
/tabs/<name>/<secret>/ in a sandbox."""

import http.server
import json
import logging
import threading

import pytest
from fastapi.testclient import TestClient

from agent_swarm import server, tab_frames

# These tests run their own page server on a free local port.
pytestmark = pytest.mark.real_network


PAGE = b"<!doctype html><html><head><title>Usage</title><script>first()</script></head></html>"


@pytest.fixture()
def upstream():
    """A stand-in for a page like the usage page; it echoes what it was asked."""
    seen, sends = [], {}

    class Page(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}})
            if self.path == "/moved":
                self.send_response(302)
                self.send_header("Location", f"http://127.0.0.1:{self.server.server_port}/there")
                self.end_headers()
                return
            kind = "text/html; charset=utf-8" if self.path.endswith(".html") else "application/json"
            body = PAGE if self.path.endswith(".html") else json.dumps({"path": self.path}).encode()
            self.send_response(200)
            self.send_header("Content-Type", kind)
            for name, value in sends.items():
                self.send_header(name, value)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Secret", "upstream-only")
            self.end_headers()
            self.wfile.write(body)

        do_HEAD = do_GET

        def log_message(self, *args):
            pass

    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_port}", seen, sends
    httpd.shutdown()


@pytest.fixture()
def tabs_client(tmp_path):
    return TestClient(server.create_app(tmp_path / "db.sqlite", monitor=False), client=("127.0.0.1", 40000))


def test_state_lists_tab_names_and_skips_bad_entries(tabs_client, monkeypatch):
    assert tabs_client.get("/api/state").json()["tabs"] == []
    monkeypatch.setenv(
        "AGENT_SWARM_TABS",
        " Usage = https://box.example:8447/ , bad name=https://x, ftp=ftp://x,"
        " usage=https://dup, grafana=http://127.0.0.1:3000/d/abc,,",
    )
    # Names only: the page urls stay on the hub.
    assert tabs_client.get("/api/state").json()["tabs"] == ["usage", "grafana"]


def opened(client, name="usage"):
    r = client.post(f"/api/tabs/{name}/open")
    assert r.status_code == 200, r.text
    return r.json()["src"]


def rules(response):
    return response.headers.get_list("content-security-policy")


SANDBOX = f"sandbox {tab_frames.SANDBOX}"
NULL = {"Origin": "null"}


@pytest.fixture()
def usage(tabs_client, upstream, monkeypatch):
    """An open tab: the client, its address, what the page was asked, and what it sends."""
    url, seen, sends = upstream
    monkeypatch.setenv("AGENT_SWARM_TABS", f"usage={url}/,iris={url}/iris")
    return tabs_client, opened(tabs_client), seen, sends


def test_a_tab_serves_its_page_paths_and_queries(usage):
    client, src, seen, _ = usage
    r = client.get(src, headers={"Tailscale-User-Login": "me@example.com", "Accept": "text/html"})
    assert r.status_code == 200 and r.json() == {"path": "/"}
    assert r.headers["content-type"] == "application/json"
    assert "x-secret" not in r.headers
    # The caller's identity never reaches the page, nor does the secret.
    assert "tailscale-user-login" not in seen[-1]["headers"] and seen[-1]["headers"]["accept"] == "text/html"
    assert client.get(f"{src}api/usage?fresh=1").json() == {"path": "/api/usage?fresh=1"}
    r = client.get(f"{src}moved", follow_redirects=False)
    assert r.status_code == 302 and r.headers["location"] == f"{src}there"
    assert src.split("/")[3] not in json.dumps(seen)


def test_an_address_without_a_secret_shows_no_page(usage):
    client, src, seen, _ = usage
    for path in ("/tabs/usage", "/tabs/usage/"):
        r = client.get(path, follow_redirects=False)
        assert r.status_code == 307 and r.headers["location"] == "/#/alone/usage"
    for path in ("/tabs/usage/api/usage", f"/tabs/usage/{'x' * 32}/", f"{src[:-2]}{'a' if src[-2] != 'a' else 'b'}/"):
        assert client.get(path).status_code == 404
    assert client.get("/tabs/none/", follow_redirects=False).status_code == 404
    assert client.post("/api/tabs/none/open").status_code == 404
    assert seen == []


def test_an_opening_is_for_one_tab_and_each_is_new(usage):
    client, src, seen, _ = usage
    other = opened(client)
    assert other != src and client.get(src).status_code == client.get(other).status_code == 200
    # The page can read its own secret. It opens no other tab.
    count = len(seen)
    assert client.get(src.replace("/usage/", "/iris/")).status_code == 404 and len(seen) == count


def test_the_least_recently_used_opening_ends_first(monkeypatch):
    monkeypatch.setattr(tab_frames, "OPENINGS", 2)
    frames = tab_frames.TabFrames()
    first, second = frames.open("usage"), frames.open("usage")
    assert frames.page_path(first)  # used, so the second is now the oldest
    third = frames.open("usage")
    assert [bool(frames.page_path(p)) for p in (first, second, third)] == [True, False, True]


def test_a_page_in_the_sandbox_reads_its_own_path_and_nothing_else(usage):
    client, src, _, _ = usage
    r = client.get(f"{src}api/usage", headers=NULL)
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == "null"
    assert client.head(f"{src}api/usage", headers=NULL).status_code == 200
    # Buzz itself is on the same origin: it needs no permission.
    assert "access-control-allow-origin" not in client.get(src).headers
    for method, path in [("GET", "/api/state"), ("GET", "/tasks"), ("GET", "/"), ("GET", "/api/shell"), ("POST", "/send"),
                         ("GET", "/tabs/usage/"), ("GET", f"/tabs/usage/{'x' * 32}/"), ("POST", src), ("OPTIONS", src),
                         ("POST", "/api/tabs/iris/open"), ("GET", src.replace("/usage/", "/iris/"))]:
        r = client.request(method, path, headers=NULL)
        assert r.status_code == 403 and "access-control-allow-origin" not in r.headers, (method, path)
    # Another website stays outside, also with the secret.
    assert client.get(src, headers={"Origin": "https://evil.example"}).status_code == 403


def test_every_answer_below_tabs_is_in_the_sandbox(usage, monkeypatch):
    client, src, _, _ = usage
    assert "allow-same-origin" not in SANDBOX and "allow-top" not in SANDBOX and "allow-modals" not in SANDBOX
    # The page, its files, a redirect, HEAD, a wrong secret, no tab, no secret.
    for method, path in [("GET", src), ("GET", f"{src}a.html"), ("GET", f"{src}a.svg"), ("GET", f"{src}moved"), ("HEAD", src),
                         ("GET", f"{src}{tab_frames.FRAME_SCRIPT}"), ("GET", "/tabs/usage/x"), ("GET", "/tabs/none/"),
                         ("GET", "/tabs/usage"), ("GET", "/tabs/usage/"), ("POST", src)]:
        r = client.request(method, path, follow_redirects=False)
        assert SANDBOX in rules(r) and "frame-ancestors 'self'" in rules(r), (method, path)
        assert r.headers["referrer-policy"] == "no-referrer", (method, path)
    monkeypatch.setenv("AGENT_SWARM_TABS", "usage=http://127.0.0.1:9")
    r = client.get(src)
    assert r.status_code == 502 and "usage is unreachable" in r.text and SANDBOX in rules(r)
    with TestClient(client.app, client=("100.64.0.9", 40001)) as stranger:
        r = stranger.get(src)
        assert r.status_code == 401 and SANDBOX in rules(r)
    # Buzz's own pages are not.
    assert not any("sandbox" in rule for rule in rules(client.get("/")))


def test_a_tab_keeps_its_pages_own_rules_beside_the_hubs(usage):
    client, src, _, sends = usage
    rule = "default-src 'none'; base-uri 'none'"
    sends.update({"Content-Security-Policy": rule, "X-Content-Type-Options": "nosniff",
                  "Referrer-Policy": "unsafe-url", "X-Frame-Options": "DENY"})
    r = client.get(src)
    # Three rules, not one: the browser applies them all.
    assert rules(r) == [rule, "frame-ancestors 'self'", SANDBOX]
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "x-frame-options" not in r.headers  # it would leave the tab empty
    assert r.headers["referrer-policy"] == "no-referrer"  # the path holds a secret


@pytest.mark.parametrize("base, headers, origin", [
    ("http://127.0.0.1:8765", {}, "http://127.0.0.1:8765"),
    ("http://127.0.0.1:8765", {"X-Forwarded-Host": "evil.example"}, "http://127.0.0.1:8765"),
    ("https://box.meadow.ts.net", {"Tailscale-User-Login": "a@b.example", "X-Forwarded-Host": "evil.example"}, "https://box.meadow.ts.net"),
    ("https://box.meadow.ts.net:8445", {"Tailscale-User-Login": "a@b.example"}, "https://box.meadow.ts.net:8445"),
])
def test_a_pages_own_self_is_this_opening_only(usage, base, headers, origin):
    """In the sandbox 'self' allows nothing in Safari, and the whole hub in Chrome."""
    client, src, _, sends = usage
    sends["Content-Security-Policy"] = ("default-src 'self'; connect-src 'SELF' https://box.example:8456; img-src 'self' data:; "
                                        "frame-ancestors 'self', script-src 'self'; style-src 'unsafe-inline'")
    r = client.get(base + src, headers=headers)
    own = origin + src
    assert rules(r)[0] == (f"default-src {own}; connect-src {own} https://box.example:8456; img-src {own} data:; "
                           f"frame-ancestors 'self', script-src {own}; style-src 'unsafe-inline'")


def test_a_rule_keeps_self_where_no_rule_can_name_the_address():
    assert tab_frames.own_sources("default-src 'self'", ("http", "[::1]", 8765), "/tabs/a/b/") == "default-src 'self'"


def test_a_tabs_page_gets_no_service_worker(usage):
    client, src, seen, _ = usage
    for path in (src, f"{src}sw.js", "/tabs/usage/", "/tabs/usage/sw.js"):
        r = client.get(path, headers={"Service-Worker": "script"}, follow_redirects=False)
        assert r.status_code == 403, path
    assert seen == []


def test_buzzs_own_page_shows_no_other_website_in_its_frames(usage):
    assert "frame-src 'self'" in rules(usage[0].get("/"))


def test_the_secret_is_not_in_the_access_log(usage, caplog):
    _, src, _, _ = usage
    secret = src.split("/")[3]
    log = logging.getLogger("uvicorn.access")
    with caplog.at_level(logging.INFO, logger="uvicorn.access"):
        log.addHandler(caplog.handler)
        try:
            for path in (src, f"{src}api/x?y=1", f"{src[:-1]}?z"):
                log.info('%s - "%s %s HTTP/%s" %d', "127.0.0.1:1", "GET", path, "1.1", 200)
        finally:
            log.removeHandler(caplog.handler)
    assert secret not in caplog.text and "/tabs/usage/…/api/x?y=1" in caplog.text


def test_the_frame_script_comes_before_the_pages_own(usage):
    client, src, seen, _ = usage
    tag = f'<script src="{src}{tab_frames.FRAME_SCRIPT}"></script>'
    page = client.get(f"{src}a.html").text
    assert page.index(tag) < page.index("first()")
    count = len(seen)
    script = client.get(f"{src}{tab_frames.FRAME_SCRIPT}", headers=NULL)
    assert script.status_code == 200 and "javascript" in script.headers["content-type"] and len(seen) == count
    for html, want in [(b"<!DOCTYPE html>\n<p>", b"<!DOCTYPE html>@\n<p>"), (b"<p>", b"@<p>"),
                       (b"<header>", b"@<header>"), (b"<HEAD lang=en><p>", b"<HEAD lang=en>@<p>")]:
        made = tab_frames.with_frame_script(html, "/r/")
        assert made == want.replace(b"@", b'<script src="/r/buzz-tab-frame.js"></script>')


def test_a_tabs_actions_are_exact_addresses(usage, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_TAB_ACTIONS",
                       " usage=https://box.example:8448/api/star repo  number,usage=copy,iris=https://box.example/status * site,usage=javascript:x,usage,")
    client = usage[0]
    answer = client.post("/api/tabs/usage/open")
    assert answer.json()["actions"] == [{"url": "https://box.example:8448/api/star", "fields": ["repo", "number"], "unpressed": False}]
    assert answer.json()["copy"] is True
    assert answer.headers["cache-control"] == "no-store"
    iris = client.post("/api/tabs/iris/open").json()
    assert iris["actions"] == [{"url": "https://box.example/status", "fields": ["site"], "unpressed": True}] and iris["copy"] is False


def test_multiple_tabs_keep_their_configured_base_paths(tabs_client, upstream, monkeypatch):
    url, seen, _ = upstream
    monkeypatch.setenv("AGENT_SWARM_TABS", f"usage={url}/metrics,prs={url}/dashboard")
    assert tabs_client.get("/api/state").json()["tabs"] == ["usage", "prs"]
    assert tabs_client.get(f"{opened(tabs_client)}api/usage").json()["path"] == "/metrics/api/usage"
    assert tabs_client.get(f"{opened(tabs_client, 'prs')}api/prs?repo=a%2Fb").json()["path"] == "/dashboard/api/prs?repo=a%2Fb"
    assert [r["path"] for r in seen] == ["/metrics/api/usage", "/dashboard/api/prs?repo=a%2Fb"]


def test_tab_pages_require_owner_access(usage):
    client, src, seen, _ = usage
    with TestClient(client.app, client=("100.64.0.9", 40001)) as remote:
        assert remote.get(src).status_code == remote.post("/api/tabs/usage/open").status_code == 401
        # Another machine of the swarm is not the owner either.
        token = client.post("/nodes/macbook/token").json()["token"]
        remote.headers["Authorization"] = f"Bearer {token}"
        assert remote.get("/nodes/me").status_code == 200
        assert remote.get(src).status_code == remote.post("/api/tabs/usage/open").status_code == 403
    assert seen == []
