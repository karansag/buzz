"""Dashboard, health, and proxied tab routes."""

from __future__ import annotations

import hashlib
import re
import secrets
import sys
import time
from urllib.parse import parse_qs
from pathlib import Path

import anyio
import httpx
import orjson
from pydantic import BaseModel, Field, StrictBool
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from .. import boards, db, stuck
from . import shell
from ..db import unblock
from ..hub import Hub, json_bytes, OWNER
from ..tab_frames import FRAME_SCRIPT, extra_tabs, known_tab, own_sources, tab_rights, with_frame_script

PORTAL_PATH = Path(__file__).parent.parent / "portal.html"
PORTAL_STATIC_PATH = Path(__file__).parent.parent / "static"

# /api/state carries done tasks closed within this many seconds, and at least
# this many of the newest done ones (the task board shows the latest few).
STATE_DONE_TASK_AGE = 24 * 3600
STATE_MIN_DONE_TASKS = 20


# /api/state carries this many status lines per agent (plus its current one);
# GET /api/summaries has the rest.
STATE_SUMMARIES = 3

# Hashed bundle URLs (/static/portal.js?v=<digest>) never change, so a browser
# may keep them for a year. The page itself is no-store and names the digest.
PORTAL_ASSETS = ("portal.js", "portal.css")
IMMUTABLE = "public, max-age=31536000, immutable"
_digests: dict[str, tuple[int, int, str]] = {}


def asset_digest(name: str) -> str:
    return _digest(PORTAL_STATIC_PATH / name)


def _digest(path: Path) -> str:
    """The first 16 hex digits of a file's sha256, cached by mtime and size."""
    name = str(path)
    st = path.stat()
    cached = _digests.get(name)
    if cached is None or cached[:2] != (st.st_mtime_ns, st.st_size):
        cached = (st.st_mtime_ns, st.st_size, hashlib.sha256(path.read_bytes()).hexdigest()[:16])
        _digests[name] = cached
    return cached[2]


def _files_digest(paths) -> str | None:
    """One digest for several files, or None while one is being replaced."""
    try:
        return hashlib.sha256(" ".join(map(_digest, paths)).encode()).hexdigest()[:16]
    except OSError:
        return None


def page_digest() -> str | None:
    return _files_digest([PORTAL_PATH, *(PORTAL_STATIC_PATH / name for name in PORTAL_ASSETS)])


def hub_files() -> list[Path]:
    """The source files of this package that the running hub has loaded."""
    package = __name__.split(".")[0]
    return sorted({Path(m.__file__) for name, m in list(sys.modules.items())
                   if name.split(".")[0] == package and (getattr(m, "__file__", None) or "").endswith(".py")})


# How often the hub compares its own code with the files on disk.
CODE_CHECK_S = 30.0


class Landing:
    """Compares the files on disk with those this hub started with, by content.
    A landing changes them, and the hub runs the old ones until it restarts."""

    def __init__(self):
        self._code = hub_files()
        self._page, self._hub = page_digest(), _files_digest(self._code)
        self._since: float | None = None
        self._same_code, self._checked = True, time.monotonic()

    def look(self, now: float) -> tuple[str | None, float | None]:
        """The page's digest, or None while it is not the one this hub started
        with (new page code must not run against the old hub); and since when
        an update waits for a restart, or None."""
        # On every poll: an open page must not be offered files that the hub does not match.
        same_page = page_digest() == self._page
        if time.monotonic() - self._checked >= CODE_CHECK_S:
            self._same_code, self._checked = _files_digest(self._code) == self._hub, time.monotonic()
        if same_page and self._same_code:
            self._since = None
        elif self._since is None:
            self._since = now
        return (self._page if same_page else None), self._since


class PortalStatic(StaticFiles):
    """Static files; the bundle at its current hashed URL is cached as immutable."""

    def file_response(self, full_path, stat_result, scope, status_code=200):
        response = super().file_response(full_path, stat_result, scope, status_code)
        name = Path(full_path).name
        if name in PORTAL_ASSETS and parse_qs(scope.get("query_string", b"").decode(), keep_blank_values=True).get("v") == [asset_digest(name)]:
            response.headers["Cache-Control"] = IMMUTABLE
        return response


_HAVE_VALUE = {"boot": re.compile(r"[0-9a-f]{8}"), "rev": re.compile(r"[0-9]{1,15}")}
_STAMP = re.compile(r"[0-9a-f]{16}")


def _have(header: str, sections) -> dict[str, str | int]:
    """Parse X-State-Have: "boot:…,rev:…,key:stamp,…".

    Anything unexpected (an unknown or repeated key, a value of the wrong
    shape, an oversized header) yields {}: the page gets a full snapshot.
    rev comes back as an int.
    """
    out: dict[str, str | int] = {}
    if len(header) > 4096:
        return {}
    for part in header.split(","):
        key, sep, value = part.strip().partition(":")
        pattern = _HAVE_VALUE.get(key) or (_STAMP if key in sections else None)
        if not sep or pattern is None or key in out or not pattern.fullmatch(value):
            return {}
        out[key] = int(value) if key == "rev" else value
    return out


def _etag_matches(header: str, etag: str) -> bool:
    return etag in (token.strip() for token in header.split(","))


class UnblockReq(BaseModel):
    enabled: StrictBool


class IdleCompactReq(BaseModel):
    enabled: bool | None = None
    min_tokens: int | None = Field(default=None, ge=1_000)
    idle_minutes: int | None = Field(default=None, ge=1, le=24 * 60)


def register_routes(app: FastAPI, hub: Hub) -> None:
    app.mount("/static", PortalStatic(directory=PORTAL_STATIC_PATH), name="portal-static")
    # Changes on every start: a page that saw another boot takes a full snapshot.
    boot = secrets.token_hex(4)
    landing = Landing()

    @app.get("/unblock")
    def unblock_view(_: None = Depends(hub.require_owner)):
        return {"enabled": bool(unblock.setting(hub.conn)), "looks": unblock.history(hub.conn)}

    @app.put("/unblock")
    def unblock_change(req: UnblockReq, _: None = Depends(hub.require_owner)):
        unblock.enable(hub.conn, req.enabled)
        return unblock_view(None)

    @app.get("/idle-compact")
    def idle_compact_view(_: None = Depends(hub.require_owner)):
        """The settings, what each harness gets, and each queen's and the
        supervisor's state at the last check."""
        return hub.idle_compactor.view()

    @app.put("/idle-compact")
    def idle_compact_change(req: IdleCompactReq, _: None = Depends(hub.require_owner)):
        changes = req.model_dump(exclude_none=True)
        if not changes:
            raise HTTPException(status_code=422, detail={"error": "nothing to change"})
        db.set_idle_compact_settings(hub.conn, **changes)
        return hub.idle_compactor.view()

    @app.get("/health")
    def health():
        return {"ok": True, "db": str(hub.db_path)}

    @app.get("/", response_class=HTMLResponse)
    def portal(_: None = Depends(hub.require_owner)):
        # The page knows its own digest, and compares it with the state's.
        page = PORTAL_PATH.read_text().replace('name="buzz-page" content=""', f'name="buzz-page" content="{page_digest() or ""}"')
        # Asset filenames are stable across builds. Version their URLs by
        # content so a normal refresh cannot reuse an older JS/CSS bundle.
        for name in PORTAL_ASSETS:
            page = page.replace(f'"/static/{name}"', f'"/static/{name}?v={asset_digest(name)}"')
        # Its frames show only the hub's own addresses: a tab's page cannot put
        # another website in its place.
        return HTMLResponse(page, headers={"Cache-Control": "no-store", "Content-Security-Policy": "frame-src 'self'"})

    @app.get("/api/state")
    def state(request: Request, _: None = Depends(hub.require_owner)):
        """The dashboard's poll: everything it shows, by section.

        Each section carries a stamp (a hash of its JSON). The page names the
        stamps it holds in X-State-Have ("recipients:ab12,...", plus "boot:"
        and "rev:"), and the body leaves out every section it already has.
        Messages come as a delta when the page has an older copy: the rows
        changed since its newest rev, and the window's [id, rev] pairs, so it
        can rebuild the list and check it. A page from another boot, or one
        that sends nothing, gets every section. The whole body has an ETag:
        a poll that sends it back gets 304 when nothing changed. "now" is
        left out of both; it changes every time.
        """
        now = time.time()
        summaries, totals = db.latest_summaries(hub.conn, STATE_SUMMARIES)
        recipients = hub.recipients_with_activity(summaries)
        # Activity changes every few seconds; as its own section it does not
        # resend the roster.
        activity = {}
        for r in recipients:
            activity[r["user_id"]] = r.pop("activity")
            r["summary_total"] = totals.get(r["user_id"], 0)
        msgs = db.fetch_messages(hub.conn, None, 300)
        msgs.reverse()  # oldest first for thread rendering
        enrolled = db.list_nodes(hub.conn)
        for n in enrolled:
            live = hub.fleet.get(n["name"])
            n["connected"] = live is not None
            n["spawn_dirs"] = live.spawn_dirs if live is not None else []
            n["outdated"] = hub.node_outdated(n)
        local = {"name": hub.fleet.local.name, "local": True, "connected": True,
                 "spawn_dirs": hub.fleet.local.spawn_dirs}
        teams = db.list_teams(hub.conn)
        for team in teams:
            team["board_unread"] = boards.unread_count(hub.conn, team["id"], OWNER)
        sections = {
            "recipients": recipients,
            "activity": activity,
            "retired_agents": [
                {"archive_id": r["archive_id"], "original_id": r["original_id"],
                 "retired_at": r["retired_at"], "summaries": summaries.get(r["archive_id"], []),
                 "summary_total": totals.get(r["archive_id"], 0)}
                for r in db.retired_agents(hub.conn)
            ],
            "nodes": [local, *enrolled],
            "messages": msgs,
            "pins": db.list_pins(hub.conn),
            # Unfinished tasks and recently closed ones; the history view
            # fetches the rest from GET /tasks. Counts cover every task.
            "tasks": db.current_tasks(hub.conn, now - STATE_DONE_TASK_AGE, STATE_MIN_DONE_TASKS),
            "task_counts": db.task_counts(hub.conn),
            "teams": teams,
            "supervisor": db.get_supervisor(hub.conn),
            "stuck": db.stuck_agents(hub.conn, stuck.LINE_AFTER, stuck.NOT_RUNNING),
            "waiting": db.waiting(hub.conn),
            "tabs": [t["name"] for t in extra_tabs()],
            "shell": shell.enabled(),
        }
        encoded = {key: json_bytes(value) for key, value in sections.items()}
        stamps = {key: hashlib.blake2b(raw, digest_size=8).hexdigest() for key, raw in encoded.items()}
        page, restart_since = landing.look(now)
        etag = '"' + hashlib.blake2b(boot.encode() + orjson.dumps([stamps, page, restart_since]), digest_size=12).hexdigest() + '"'
        headers = {"ETag": etag, "Cache-Control": "no-store"}
        claims = request.headers.getlist("x-state-have")
        claim = claims[0] if claims else None
        # More than one claim is ambiguous: answer as if the page held nothing.
        have = _have(claim, stamps) if len(claims) == 1 else {}
        if have.get("boot") != boot:
            have = {}
        newest = max((m["rev"] for m in msgs), default=0)
        # With X-State-Have, 304 also needs the page to hold every section
        # as it is now; an ETag alone could pair with a stale claim.
        holds_all = have.get("rev") == newest and all(have.get(k) == v for k, v in stamps.items())
        if _etag_matches(request.headers.get("if-none-match", ""), etag) and (claim is None or holds_all):
            return Response(status_code=304, headers=headers)
        parts = [b'{"now":' + orjson.dumps(now), b'"boot":' + orjson.dumps(boot),
                 b'"page":' + orjson.dumps(page), b'"restart_since":' + orjson.dumps(restart_since),
                 b'"stamps":' + orjson.dumps(stamps)]
        # A rev that contradicts the messages it claims (newer than any row,
        # or not the newest of a current copy) gets the messages whole.
        rev_ok = "rev" in have and (have["rev"] == newest or (have["rev"] < newest and have.get("messages") != stamps["messages"]))
        for key, raw in encoded.items():
            if have.get(key) == stamps[key] and (key != "messages" or rev_ok):
                continue
            if key == "messages" and "messages" in have and rev_ok:
                after = have["rev"]
                delta = {"window": [[m["id"], m["rev"]] for m in msgs],
                         "items": [m for m in msgs if m["rev"] > after]}
                parts.append(b'"messages_delta":' + json_bytes(delta))
                continue
            parts.append(orjson.dumps(key) + b":" + raw)
        return Response(b",".join(parts) + b"}", media_type="application/json", headers=headers)

    @app.get("/api/summaries")
    def summaries(user: str | None = None, _: None = Depends(hub.require_owner)):
        """Every kept status line, newest first, by agent (or one agent's)."""
        lines = db.summaries_by_user(hub.conn, db.SUMMARY_HISTORY)
        return {"summaries": {user: lines.get(user, [])} if user is not None else lines}

    # Response headers worth passing back from a tab's page. The body arrives
    # decoded, so length and encoding are the hub's to set. A page's own content
    # rules only make it stricter (the browser applies them beside the hub's);
    # `'self'` in them becomes the opening's address (own_sources).
    # X-Frame-Options stays out: a page that forbids foreign frames would forbid
    # its own tab, as `frame-ancestors 'none'` in its rules would.
    tab_headers = ("content-type", "cache-control", "etag", "last-modified", "location",
                   "content-security-policy", "x-content-type-options")

    @app.post("/api/tabs/{name}/open")
    def tab_open(name: str, _: None = Depends(hub.require_owner)):
        """A new opening of a tab: the address for its frame, and what the
        dashboard may do for it."""
        if known_tab(name) is None:
            raise HTTPException(status_code=404, detail={"error": "no such tab"})
        return JSONResponse({"src": hub.tab_frames.open(name), **tab_rights(name)},
                            headers={"Cache-Control": "no-store"})

    @app.get("/tabs/{name}")
    @app.get("/tabs/{name}/")
    def tab_alone(name: str, _: None = Depends(hub.require_owner)):
        """An address without a secret shows no page: it leads to the tab in Buzz."""
        if known_tab(name) is None:
            raise HTTPException(status_code=404, detail={"error": "no such tab"})
        return RedirectResponse(f"/#/alone/{name}", status_code=307)

    @app.api_route("/tabs/{name}/{path:path}", methods=["GET", "HEAD"])
    async def tab_page(name: str, path: str, request: Request, _: None = Depends(hub.require_owner)):
        opened, tab = hub.tab_frames.page_path(request.scope["path"]), known_tab(name)
        if opened is None or tab is None:
            raise HTTPException(status_code=404, detail={"error": "no such page; open the tab from Buzz"})
        root, path = opened
        if path == FRAME_SCRIPT:
            return FileResponse(PORTAL_STATIC_PATH / "tab-frame.js", media_type="text/javascript",
                                headers={"Cache-Control": "no-store"})
        base = tab["url"].rstrip("/") + "/"
        url = base + path + (f"?{request.url.query}" if request.url.query else "")
        # Only content negotiation goes along: never the caller's identity.
        sent = {k: v for k, v in request.headers.items() if k in ("accept", "accept-language")}
        try:
            async with httpx.AsyncClient(timeout=30) as http:
                r = await http.request(request.method, url, headers=sent)
        except httpx.HTTPError as e:
            return Response(f"{name} is unreachable at {base}: {e}", status_code=502, media_type="text/plain")
        headers = {k: v for k, v in r.headers.items() if k in tab_headers}
        if "location" in headers and headers["location"].startswith(base):
            headers["location"] = root + headers["location"][len(base):]
        if rule := headers.get("content-security-policy"):
            headers["content-security-policy"] = own_sources(rule, request.state.address, root)
        body = r.content
        if body and headers.get("content-type", "").lower().startswith("text/html"):
            body = with_frame_script(body, root)
        return Response(body, status_code=r.status_code, headers=headers)

    # Peeking should still work when slow sends or switches occupy the
    # default worker pool. Bound captures separately so repeated polls
    # cannot create an unbounded number of workers.
    peek_workers = anyio.CapacityLimiter(8)

    def _capture_peek(user_id: str) -> dict:
        recipient = hub.agent_or_404(user_id)
        node = hub.node_of(recipient)
        pane = recipient["tmux_pane"]
        if node is None:
            text, err = None, f"node {recipient['node']} is not connected"
        else:
            text, err = node.capture(pane, recipient.get("tmux_server"), colors=True)
        return {
            "user_id": user_id,
            "tmux_pane": pane,
            "pane_label": recipient.get("pane_label") or pane,
            "text": text,
            "error": err,
        }

    @app.get("/api/peek/{user_id}")
    async def peek(user_id: str, request: Request):
        # The owner check is in-memory. A sync dependency would still queue
        # behind the same default workers before reaching the capture pool.
        hub.require_owner(request)
        return await anyio.to_thread.run_sync(_capture_peek, user_id, limiter=peek_workers)
