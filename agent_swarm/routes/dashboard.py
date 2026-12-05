"""Dashboard, health, and proxied tab routes."""

from __future__ import annotations

import hashlib
import time
from pathlib import Path

import anyio
import httpx
import orjson
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from .. import boards, db
from ..hub import extra_tabs, Hub, json_bytes, OWNER

PORTAL_PATH = Path(__file__).parent.parent / "portal.html"
PORTAL_STATIC_PATH = Path(__file__).parent.parent / "static"

# /api/state carries done tasks closed within this many seconds, and at least
# this many of the newest done ones (the task board shows the latest few).
STATE_DONE_TASK_AGE = 24 * 3600
STATE_MIN_DONE_TASKS = 20


def register_routes(app: FastAPI, hub: Hub) -> None:
    app.mount("/static", StaticFiles(directory=PORTAL_STATIC_PATH), name="portal-static")

    @app.get("/health")
    def health():
        return {"ok": True, "db": str(hub.db_path)}

    @app.get("/", response_class=HTMLResponse)
    def portal(_: None = Depends(hub.require_owner)):
        # Asset filenames are stable across builds. Version their URLs by
        # content so a normal refresh cannot reuse an older JS/CSS bundle.
        page = PORTAL_PATH.read_text()
        for name in ("portal.js", "portal.css"):
            digest = hashlib.sha256((PORTAL_STATIC_PATH / name).read_bytes()).hexdigest()[:16]
            page = page.replace(f'"/static/{name}"', f'"/static/{name}?v={digest}"')
        return HTMLResponse(page, headers={"Cache-Control": "no-store"})

    @app.get("/api/state")
    def state(request: Request, _: None = Depends(hub.require_owner)):
        """The dashboard's poll: everything it shows, by section.

        Each section carries a stamp (a hash of its JSON), so the page can
        keep an unchanged section as it was, and the whole body has an ETag:
        a poll that sends it back gets 304 when nothing changed. "now" is
        left out of both; it changes every time.
        """
        now = time.time()
        # All summaries that are kept, so the history search finds older lines too.
        summaries = db.summaries_by_user(hub.conn, db.SUMMARY_HISTORY)
        recipients = hub.recipients_with_activity(summaries)
        msgs = db.fetch_messages(hub.conn, None, 300)
        msgs.reverse()  # oldest first for thread rendering
        enrolled = db.list_nodes(hub.conn)
        for n in enrolled:
            live = hub.fleet.get(n["name"])
            n["connected"] = live is not None
            n["spawn_dirs"] = live.spawn_dirs if live is not None else []
        local = {"name": hub.fleet.local.name, "local": True, "connected": True,
                 "spawn_dirs": hub.fleet.local.spawn_dirs}
        teams = db.list_teams(hub.conn)
        for team in teams:
            team["board_unread"] = boards.unread_count(hub.conn, team["id"], OWNER)
        sections = {
            "recipients": recipients,
            "retired_agents": [
                {"archive_id": r["archive_id"], "original_id": r["original_id"],
                 "retired_at": r["retired_at"], "summaries": summaries.get(r["archive_id"], [])}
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
            "tabs": [t["name"] for t in extra_tabs()],
        }
        encoded = {key: json_bytes(value) for key, value in sections.items()}
        stamps = {key: hashlib.blake2b(raw, digest_size=8).hexdigest() for key, raw in encoded.items()}
        etag = '"' + hashlib.blake2b(orjson.dumps(stamps), digest_size=12).hexdigest() + '"'
        headers = {"ETag": etag, "Cache-Control": "no-store"}
        if etag in request.headers.get("if-none-match", ""):
            return Response(status_code=304, headers=headers)
        body = b",".join(
            [b'{"now":' + orjson.dumps(now), b'"stamps":' + orjson.dumps(stamps)]
            + [orjson.dumps(key) + b":" + raw for key, raw in encoded.items()]
        ) + b"}"
        return Response(body, media_type="application/json", headers=headers)

    # Response headers worth passing back from a tab's page. The body arrives
    # decoded, so length and encoding are the hub's to set.
    tab_headers = ("content-type", "cache-control", "etag", "last-modified", "location")

    @app.get("/tabs/{name}")
    def tab_root(name: str, _: None = Depends(hub.require_owner)):
        # The page's relative links need the trailing slash.
        return RedirectResponse(f"/tabs/{name}/", status_code=307)

    @app.api_route("/tabs/{name}/{path:path}", methods=["GET", "HEAD"])
    async def tab_page(name: str, path: str, request: Request, _: None = Depends(hub.require_owner)):
        tab = next((t for t in extra_tabs() if t["name"] == name), None)
        if tab is None:
            raise HTTPException(status_code=404, detail={"error": "no such tab"})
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
            headers["location"] = f"/tabs/{name}/" + headers["location"][len(base):]
        return Response(r.content, status_code=r.status_code, headers=headers)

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
