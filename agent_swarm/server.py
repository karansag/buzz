"""FastAPI server. Endpoints: /register, /send, /messages, /recipients, /health,
plus the live web portal at / (backed by /api/state and /api/peek).

The shared state and helpers live on a Hub (agent_swarm/hub.py); this module
builds the app around it: authentication, middleware, background loops, and
the routes in agent_swarm/routes.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import re
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from . import apns, db, service_credentials
from .db import scan, services
from .hub import Hub, SnapshotScopeMiddleware
from .tab_frames import SANDBOX, hide_secrets_in_log

DB_PATH = Path(os.environ.get("AGENT_SWARM_DB", "~/.agent-swarm/db.sqlite")).expanduser()

# Where a request comes from decides what it may do. The owner is whoever
# reaches the server over loopback (the dashboard, the CLI on the hub
# machine). A node is a machine that presents its enrolment token; it may do
# what an agent does, on its own behalf, and nothing the owner does.
@dataclass(frozen=True)
class Principal:
    kind: str  # owner, node, service or scan
    node: str | None = None  # node name or the owner's Tailscale login
    service: str | None = None


LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})
# The same, as a Host header writes them.
LOOPBACK_NAMES = frozenset({"127.0.0.1", "[::1]", "localhost"})

# Tailscale Serve proxies to the hub from loopback and adds these headers,
# stripping any the client sent, so from the loopback peer they are the
# proxy's word about who is on the other end.
TAILSCALE_LOGIN_HEADER = "tailscale-user-login"
FORWARDED_HEADERS = ("x-forwarded-for", "forwarded")

_AUTHORITY = re.compile(r"(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(?::([0-9]{1,5}))?")
_PORTS = {"http": 80, "https": 443}


def _authority(text: str, scheme: str) -> tuple[str, int] | None:
    """The name and port in "name:port", or None when it is anything else."""
    found = _AUTHORITY.fullmatch(text.lower())
    return (found[1], int(found[2] or _PORTS[scheme])) if found else None


def own_address(request: Request, proxied: bool) -> tuple[str, str, int] | None:
    """The hub's address as this request names it: scheme, name and port. None
    for a name that is not the hub's own (see foreign_website)."""
    hosts = request.headers.getlist("host")
    scheme = "https" if proxied and request.headers.get("x-forwarded-proto") != "http" else "http"
    host = _authority(hosts[0], scheme) if len(hosts) == 1 else None
    if host is None or not (host[0] in LOOPBACK_NAMES or (proxied and host[0].endswith(".ts.net"))):
        return None
    return scheme, *host


def foreign_website(request: Request, proxied: bool, sandboxed_tab: bool = False) -> str | None:
    """Why a request that would count as the owner may come from a website that
    is not this dashboard, or None. A browser on the owner's machine sends what
    any page tells it to, so where a request comes from does not prove who sent it.

    - Host: a website can point its own name at 127.0.0.1, and may then also set
      headers, Tailscale's included. It cannot take the names allowed here:
      loopback's own, and for a proxied request a name under ts.net.
    - Origin: the page that sent the request. Another port is another page.
      A page in a sandbox says "null": only a tab's page may, reading below its
      own secret path (`sandboxed_tab`, see tab_frames.py).
    - Sec-Fetch-Site: says the same where a browser leaves Origin out.

    The command line and other programs send neither of the last two.
    """
    address = own_address(request, proxied)
    if address is None:
        return "this address is not one of the hub's own"
    origins = request.headers.getlist("origin")
    if origins == ["null"] and sandboxed_tab:
        return None
    if origins:
        site, _, rest = origins[0].partition("://")
        if len(origins) > 1 or site not in _PORTS or _authority(rest, site) != address[1:]:
            return "another website sent this request"
    elif request.method not in ("GET", "HEAD", "OPTIONS") and (
            request.headers.get("sec-fetch-site", "none") not in ("same-origin", "none")):
        return "another website sent this request"
    return None


def owner_logins() -> frozenset[str]:
    """Tailscale logins allowed to act as the owner through the proxy. Empty
    means any login Serve vouches for, which on a single-user tailnet is
    the one person; name logins here on a shared tailnet."""
    raw = os.environ.get("AGENT_SWARM_OWNER_LOGINS", "")
    return frozenset(x.strip().lower() for x in raw.split(",") if x.strip())




def create_app(
    db_path: Path = DB_PATH, monitor: bool = True, trust_loopback: bool | None = None
) -> FastAPI:
    hub = Hub(db_path, monitor)
    hub.push = apns.configured() if monitor else None
    hub.conn.push_enabled = hub.push is not None
    if trust_loopback is None:
        trust_loopback = os.environ.get("AGENT_SWARM_TRUST_LOOPBACK", "1") != "0"

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        # Background work (monitor, daily cleanup) is off in tests.
        tasks = (
            [asyncio.create_task(hub.monitor_loop()), asyncio.create_task(hub.cleanup_loop()),
             asyncio.create_task(hub.idle_compact_loop())]
            if monitor else []
        )
        if hub.push:
            tasks.append(asyncio.create_task(hub.push.run(hub.conn)))
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task
            if hub.push:
                await hub.push.close()

    app = FastAPI(title="agent-swarm", version="0.1.0", lifespan=lifespan)
    # Tests reach the hub's state (activity registry, nodes, monitor tick) here.
    app.state.hub = hub
    app.add_middleware(SnapshotScopeMiddleware)
    # The page bundle (~520 KB) shrinks to about 190 KB and a full /api/state
    # to about 130 KB. Level 6 is as small as 9 here, for about 2/3 the CPU.
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=6)

    logins = owner_logins()
    hide_secrets_in_log()

    def tab_read(request: Request) -> bool:
        """Whether this reads a tab's page below its secret path."""
        return request.method in ("GET", "HEAD") and hub.tab_frames.page_path(request.scope["path"]) is not None

    async def _authenticate(request: Request, call_next):
        """Attach a Principal, or refuse.

        A service bearer only authorizes service delivery. Other bearer tokens
        name nodes, wherever they come from. Otherwise the
        real socket peer decides (the server runs without proxy-header
        rewriting, so it is never a forwarded address):

        - loopback, not forwarded: the owner, while AGENT_SWARM_TRUST_LOOPBACK
          is not 0 (the dashboard and CLI on the hub machine)
        - loopback, forwarded by Tailscale Serve with its identity header:
          the owner (any login unless AGENT_SWARM_OWNER_LOGINS names who).
          Serve is tailnet-only and vouches for the login; Serve strips
          client-supplied identity headers, so from loopback the header is
          the proxy's word, and its presence alone marks a proxied request
        - loopback, forwarded without an identity: refused, whatever the
          proxy; an identity from a non-loopback peer is refused too

        The owner's requests must also come from no other website
        (foreign_website). A token needs no such check: no page has one.

        Health stays open so a node can check the hub is up.
        """
        auth = request.headers.get("authorization", "")
        bearer = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        if request.url.path == scan.PATH or bearer.startswith(scan.PREFIX):
            local = request.client and request.client.host in LOOPBACK_HOSTS
            via_proxy = any(h in ("forwarded", "x-real-ip") or h.startswith(("x-forwarded-", "tailscale-"))
                            for h in request.headers)
            if (not local or via_proxy or request.url.path != scan.PATH or request.method not in ("GET", "POST")
                    or len(request.headers.getlist("authorization")) != 1 or not scan.authorized(hub.conn, bearer)):
                return JSONResponse({"detail": "local scan credential required"}, status_code=403)
            request.state.principal = Principal("scan")
            request.state.scan_token = bearer
            return await call_next(request)
        if request.url.path == "/health":
            return await call_next(request)
        if auth.lower().startswith("bearer "):
            token = bearer
            if token.startswith(service_credentials.TOKEN_PREFIX):
                if request.method != "POST" or request.url.path != service_credentials.DELIVERY_PATH:
                    return JSONResponse({"detail": "service credentials only allow sending"},
                                        status_code=403)
                name = services.name_for_token(hub.conn, token)
                if name is None:
                    return JSONResponse({"detail": "invalid or revoked service token"}, status_code=401)
                request.state.principal = Principal("service", service=name)
                return await call_next(request)
            node = db.node_for_token(hub.conn, token)
            if node is None:
                return JSONResponse(
                    {"detail": {"error": "unknown token; enrol the machine with `buzz node-token`"}},
                    status_code=401,
                )
            request.state.principal = Principal("node", node)
            return await call_next(request)
        peer_is_loopback = bool(request.client) and request.client.host in LOOPBACK_HOSTS
        login = request.headers.get(TAILSCALE_LOGIN_HEADER, "").strip().lower()
        # An identity header is itself a sign of the proxy: it never falls
        # through to the plain-loopback owner path.
        proxied = bool(login) or any(h in request.headers for h in FORWARDED_HEADERS)
        if peer_is_loopback and proxied:
            if not login:
                return JSONResponse(
                    {"detail": {"error": "forwarded request without a Tailscale identity",
                                "hint": "the hub accepts proxied requests only from Tailscale Serve"}},
                    status_code=401,
                )
            if logins and login not in logins:
                return JSONResponse(
                    {"detail": {"error": f"{login} is not an owner login", "hint": "AGENT_SWARM_OWNER_LOGINS"}},
                    status_code=403,
                )
            request.state.principal = Principal("owner", login)
        elif peer_is_loopback and trust_loopback:
            request.state.principal = Principal("owner")
        else:
            return JSONResponse(
                {"detail": {"error": "authentication required", "hint": "set AGENT_SWARM_TOKEN or run `buzz join`"}},
                status_code=401,
            )
        request.state.address = own_address(request, proxied)
        if why := foreign_website(request, proxied, tab_read(request)):
            return JSONResponse(
                {"detail": {"error": why, "hint": "open the dashboard at http://127.0.0.1, http://localhost "
                                                  "or its https://….ts.net address"}},
                status_code=403,
            )
        return await call_next(request)

    @app.middleware("http")
    async def _guard(request: Request, call_next):
        """Check who asks, and let no other website show the answer in a frame:
        it could lead the owner's click onto a button. The hub's own tabs are
        frames of its own page. A tab's page may bring rules of its own: the
        browser applies them and this one."""
        tab = (request.scope["path"] + "/").startswith("/tabs/")
        if tab and "service-worker" in request.headers:
            # It would stay in the browser and answer for the hub, without the sandbox.
            response = JSONResponse({"detail": "a tab's page cannot have a service worker"}, status_code=403)
        else:
            response = await _authenticate(request, call_next)
        response.headers.append("Content-Security-Policy", "frame-ancestors 'self'")
        if tab:  # every answer: one without the sandbox, opened by itself, would be the hub's own page
            response.headers.append("Content-Security-Policy", f"sandbox {SANDBOX}")
            response.headers["Referrer-Policy"] = "no-referrer"  # the path holds a secret
            if request.headers.get("origin") == "null" and tab_read(request):
                response.headers["Access-Control-Allow-Origin"] = "null"
        return response

    from .routes import agents, dashboard, messages, nodes, push, shell, tasks, teams, usage, voice, waiting

    from .routes import scan as scan_routes

    push.register_routes(app, hub, logins)
    for routes in (dashboard, nodes, tasks, teams, messages, agents, usage, voice, waiting, shell, scan_routes):
        routes.register_routes(app, hub)
    return app


def _run() -> None:
    """Console-script entry: `buzz-server` starts uvicorn on 127.0.0.1:8765.

    The app is built here, not at import: building it opens the database and
    runs the startup reconciliation, which must happen in the one process
    that serves it, never in a test or a tool that merely imports this module.
    """
    import uvicorn

    port = int(os.environ.get("AGENT_SWARM_PORT", "8765"))
    host = os.environ.get("AGENT_SWARM_HOST", "127.0.0.1")
    # No proxy-header rewriting: request.client must be the real socket peer,
    # since the auth middleware decides trust by it.
    uvicorn.run(create_app(), host=host, port=port, reload=False, proxy_headers=False)
