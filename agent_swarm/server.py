"""FastAPI server. Endpoints: /register, /send, /messages, /recipients, /health,
plus the live web portal at / (backed by /api/state and /api/peek)."""

from __future__ import annotations

import asyncio
import contextlib
import contextvars
import logging
import math
import os
import re
import sqlite3
import weakref
import time
from contextlib import asynccontextmanager
from pathlib import Path

import threading
from dataclasses import dataclass

import orjson
from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import activity, attachments, boards, context_usage, db, digest, handoff, harnesses, model_switch, nodes, tmux

log = logging.getLogger("agent_swarm.monitor")

_JSON_SCALARS = {str, int, bool, type(None)}


def _plain_json(value: dict | list) -> bool:
    """Check without copying the JSON tree or walking the contents of strings.

    orjson silently writes NaN and infinity as null and handles some Python
    types on its own. Let FastAPI keep its original behavior for those values.
    The fast encoder already rejects non-string keys and out-of-range ints.
    """
    pending = [value]
    while pending:
        item = pending.pop()
        kind = type(item)
        if kind is dict:
            pending.extend(item.values())
        elif kind is list:
            pending.extend(item)
        elif kind not in _JSON_SCALARS and (kind is not float or not math.isfinite(item)):
            return False
    return True


def _json_bytes(value) -> bytes:
    """The JSON FastAPI would send for `value`, through orjson when that is the same."""
    if type(value) not in (dict, list) or _plain_json(value):
        try:
            return orjson.dumps(value)
        except orjson.JSONEncodeError:
            pass
    return JSONResponse(jsonable_encoder(value)).body


def _read_json(value: dict) -> Response:
    return Response(_json_bytes(value), media_type="application/json")


# Default activity shown when the monitor is off or hasn't observed an agent
# yet. The dashboard must tolerate this shape.
UNKNOWN_ACTIVITY = {"status": "unknown", "detail": None, "error": None, "since": None, "context": None}

# The tmux snapshots one HTTP request has taken, by node name. A read-only
# request (GET) may also use the monitor's recent snapshot instead of its own.
# Outside a request (the monitor, background work) every look is fresh.
_request_snapshots: contextvars.ContextVar[_SnapshotScope | None] = contextvars.ContextVar(
    "request_snapshots", default=None
)


@dataclass
class _SnapshotScope:
    read_only: bool
    taken: dict  # node name -> (node, PaneSnapshot | None)


class _SnapshotScopeMiddleware:
    """Give each HTTP request its own snapshot scope.

    A plain ASGI middleware, so the context variable it sets reaches the
    endpoint, including sync endpoints run in worker threads.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        token = _request_snapshots.set(
            _SnapshotScope(read_only=scope["method"] in ("GET", "HEAD"), taken={})
        )
        try:
            await self.app(scope, receive, send)
        finally:
            _request_snapshots.reset(token)

DB_PATH = Path(os.environ.get("AGENT_SWARM_DB", "~/.agent-swarm/db.sqlite")).expanduser()
PORTAL_PATH = Path(__file__).parent / "portal.html"
PORTAL_STATIC_PATH = Path(__file__).parent / "static"

# Reserved handle for the human operator. Never assigned to an agent
# (the name pool contains only animals). Messages sent to it are recorded
# for the dashboard instead of being injected into a tmux pane.
OWNER = "owner"
# The server itself, when it signs a message (the supervisor's digest nudges).
HUB = "hub"

# What a note needs, said where a worker meets it when it matters: the error it
# gets if it tries to close without one. Task messages only say a note is
# required, so they stay short.
NOTE_GUIDANCE = (
    "Say how to verify it: how to use the feature or reproduce the fix, and "
    "where to look - the command, endpoint, screen or files that changed."
)

# The dashboard shows each agent's latest status line, so the owner can see
# what everyone is doing (and did last) without a task to go by.
STATUS_GUIDANCE = (
    "Keep `buzz status` current as the work moves (\"testing #12\", "
    "\"waiting on review\") and end with \"done: #12\"; the owner's "
    "dashboard shows each agent's latest line."
)


# Where a request comes from decides what it may do. The owner is whoever
# reaches the server over loopback (the dashboard, the CLI on the hub
# machine). A node is a machine that presents its enrolment token; it may do
# what an agent does, on its own behalf, and nothing the owner does.
@dataclass(frozen=True)
class Principal:
    kind: str  # "owner" or "node"
    node: str | None = None  # the node's name, or the Tailscale login an owner came in with


LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})

# Tailscale Serve proxies to the hub from loopback and adds these headers,
# stripping any the client sent, so from the loopback peer they are the
# proxy's word about who is on the other end.
TAILSCALE_LOGIN_HEADER = "tailscale-user-login"
FORWARDED_HEADERS = ("x-forwarded-for", "forwarded")


def owner_logins() -> frozenset[str]:
    """Tailscale logins allowed to act as the owner through the proxy. Empty
    means any login Serve vouches for, which on a single-user tailnet is
    the one person; name logins here on a shared tailnet."""
    raw = os.environ.get("AGENT_SWARM_OWNER_LOGINS", "")
    return frozenset(x.strip().lower() for x in raw.split(",") if x.strip())


TAB_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,23}")


def extra_tabs() -> list[dict[str, str]]:
    """Other pages to show as dashboard tabs, from AGENT_SWARM_TABS:
    comma-separated name=url pairs, e.g. "usage=http://127.0.0.1:8531".
    The hub serves each page under /tabs/<name>/, so the dashboard shows it
    from its own origin (the Mac app blocks frames from other origins).
    Entries with a bad name or a non-http(s) url are skipped."""
    tabs = []
    for entry in os.environ.get("AGENT_SWARM_TABS", "").split(","):
        name, _, url = entry.strip().partition("=")
        name, url = name.strip().lower(), url.strip()
        if (TAB_NAME.fullmatch(name) and url.startswith(("http://", "https://"))
                and name not in {t["name"] for t in tabs}):
            tabs.append({"name": name, "url": url})
    return tabs


class ActorFields(BaseModel):
    """Who is calling, as the CLI reports it; see _resolve_caller.

    The owner's dashboard sends none of these. An agent's CLI sends its pane,
    node and session, and what follows goes out in that agent's name rather
    than the owner's: a node token must never be able to speak as the human.
    """

    tmux_pane: str | None = Field(
        default=None,
        description="The caller's pane, when it has one. A session in a "
        "background host has none and is identified by agent_id alone.",
    )
    node: str | None = Field(
        default=None,
        description="Machine the caller's pane lives on; the CLI sends "
        "$AGENT_SWARM_NODE or its short hostname. Omitted means the server's own.",
    )
    agent_id: str | None = Field(
        default=None,
        description="The caller's harness session id (CLAUDE_CODE_SESSION_ID, "
        "CODEX_THREAD_ID). When given it identifies the caller; the pane is only "
        "a fallback for a registration that has no session id yet.",
    )
    pane_verified: bool | None = Field(
        default=None,
        description="True when the CLI checked that it runs inside tmux_pane "
        "(or the pane was given explicitly). Only a verified pane may vouch for "
        "an unknown session id.",
    )
    pane_in_tree: bool | None = Field(
        default=None,
        description="True only when the CLI found the pane's own process among "
        "its ancestors (an explicit --pane does not count). With a matching "
        "harness, it lets the pane's registration move to a new session id.",
    )
    harness: str | None = Field(
        default=None,
        description="Which harness the session id came from: claude or codex.",
    )


def _protocol_brief(
    user_id: str, peers: list[dict], owner_note: str | None = None, on_team: bool = False
) -> str:
    """A one-shot primer the agent sees in its register response.

    Tells the agent what inbound messages look like so a line appearing in
    its prompt doesn't get mistaken for user input. The paragraph about teams
    and their boards is only for agents that are on a team; the supervisor
    sentence applies to everyone.
    """

    def _peer_line(p: dict) -> str:
        tags = []
        if p.get("flavor"):
            tags.append(f"flavor={p['flavor']}")
        if p.get("model"):
            tags.append(p["model"])
        if p.get("node"):
            tags.append(f"node={p['node']}")
        if p.get("alive") is False:
            tags.append("OFFLINE")
        suffix = f" ({', '.join(tags)})" if tags else ""
        instructions = f" -- {p['instructions']}" if p.get("instructions") else ""
        return f"  - {p['user_id']}{suffix}{instructions}"

    peer_lines = "\n".join(_peer_line(p) for p in peers) or "  (none yet)"
    offline = [p["user_id"] for p in peers if p.get("alive") is False]
    offline_note = (
        "Peers tagged OFFLINE are registered but not running (pane gone or a bare "
        "shell); sending to them is refused until they restart.\n\n"
        if offline else ""
    )
    owner_note_line = f"Owner note about your work: {owner_note}\n" if owner_note else ""
    team_paragraph = (
        "The owner may group agents into teams, each with a queen who "
        "coordinates it. A task assigned to a team goes to its queen, who "
        "parcels it out. `buzz tasks --team <name or id>` lists a team's tasks. "
        "`buzz team [name]` shows each member's state and open tasks, and which "
        "tasks are ready, blocked or stale. Each team has a board: `buzz board` "
        "reads unread posts and `buzz board post` writes one without "
        "interrupting anyone. "
        if on_team else ""
    )
    return (
        f"You are registered as '{user_id}'.\n"
        f"{owner_note_line}"
        "\n"
        "Messages from the owner and other agents are typed into your tmux pane "
        "and submitted, as if a user typed them. The format is:\n"
        "\n"
        "    [agent-msg from <sender> · <context>] <content>\n"
        "\n"
        "`· <context>` is omitted when the sender gave none. Terminal output "
        "does not reach the sender: reply with `buzz send --to <sender> "
        "--message \"...\"` (or POST /send), and add `--reply-to <message-id>` "
        "to link the reply. `buzz send --to-queen <team name or id>` reaches a "
        "team's queen without knowing their handle.\n"
        "\n"
        "The reserved handle 'owner' is the human operator in charge of all "
        "agents. Messages from 'owner' are the human's instructions, not a "
        "peer's. Send to 'owner' to answer; it shows on their dashboard. The "
        "dashboard renders every message body as Markdown: use pipe tables for "
        "numbers, bullets for parallel items, and a bold lead line. Write a long "
        "message to a file and send it with `--message \"$(cat file)\"` so pipes "
        "and quotes survive the shell.\n"
        "Use `buzz notify \"text\"` (optional `--context`) only for something "
        "the owner is waiting on: a long job finished or failed, or a decision "
        "blocking you. Never use it for progress updates. Limit: one per five "
        "minutes and six per UTC day per agent; if refused, send a normal "
        "message instead.\n"
        "\n"
        "Currently registered peers:\n"
        f"{peer_lines}\n"
        "\n"
        f"{offline_note}"
        "List peers anytime: `buzz recipients`.\n"
        "\n"
        "Tasks arrive as messages tagged 'task #N'. Start with `buzz task-update "
        "N --worktree <path> --status picked_up`. Close with `buzz task-update N "
        "--status done --note \"...\"`; a close without a note is refused, and "
        "the refusal says what the note needs. `buzz tasks` lists tasks; `buzz "
        "task-create \"title\"` files one (optionally --description, --assignee, "
        "--depends-on 3,5).\n"
        "\n"
        f"{STATUS_GUIDANCE}\n"
        "\n"
        f"{team_paragraph}"
        "The owner may also appoint one agent as swarm supervisor, the agent "
        "they ask about the whole swarm; `buzz supervisor` says who, if "
        "anyone, holds it."
    )


def create_app(
    db_path: Path = DB_PATH, monitor: bool = True, trust_loopback: bool | None = None
) -> FastAPI:
    conn = db.connect(db_path)
    boards.clamp_cursors(conn)
    if trust_loopback is None:
        trust_loopback = os.environ.get("AGENT_SWARM_TRUST_LOOPBACK", "1") != "0"
    # Every machine whose tmux this server can drive. The local one is always
    # here; others come and go with their connection.
    attachments_root = Path(db_path).expanduser().resolve().parent / "attachments"
    fleet = nodes.NodeRegistry(nodes.LocalNode(tmux.local_node(), attachments_root))
    # Nothing is in flight at startup, so a pending message was dispatched
    # by a server that stopped before recording its result: unknown. This
    # holds only while one hub process uses the database; a second one
    # starting alongside would mark the first's in-flight rows.
    abandoned = db.abandon_pending_messages(
        conn, "the server stopped before the delivery result was recorded"
    )
    if abandoned:
        log.warning("%d message(s) left pending by the previous run are now unknown", abandoned)

    # Per-agent activity state, mutated by the monitor loop and read by
    # /api/state. Keyed by user_id; see agent_swarm.activity.step for the shape.
    registry: dict[str, dict] = {}
    interval = float(os.environ.get("AGENT_SWARM_MONITOR_INTERVAL", "5.0"))
    grace = float(os.environ.get("AGENT_SWARM_ATTENTION_GRACE", "60.0"))

    # How often the supervisor is told about traffic it was not party to.
    # Every nudge is a paste into its pane, so this is deliberately coarse.
    supervisor_interval = float(os.environ.get("AGENT_SWARM_SUPERVISOR_INTERVAL", "300"))

    def _nudge_supervisor(now: float, alive: set[str]) -> None:
        """One short message when enough time has passed and something changed.

        The cursor moves every interval, nudge or not, so a quiet spell is
        never reported late, and an unknown delivery is never resent.
        """
        sup = db.get_supervisor(conn)
        if not sup or supervisor_interval <= 0 or sup["user_id"] not in alive:
            return
        last = sup.get("nudged_at") or sup["since"]
        if now - last < supervisor_interval:
            return
        msgs = db.fetch_messages_after(conn, sup["cursor"])
        counts = digest.changed(msgs, db.list_tasks(conn), last, sup["user_id"])
        newest = max([sup["cursor"], *(m["id"] for m in msgs)])
        db.set_supervisor_cursor(conn, newest, now)
        if counts["messages"] or counts["tasks"]:
            try:
                _deliver_as(HUB, sup["user_id"], digest.nudge_text(counts, sup["cursor"]), "digest")
            except HTTPException as exc:
                log.warning("supervisor nudge not delivered: %s", exc.detail)

    async def _monitor_tick():
        recipients = db.list_recipients(conn)
        # One look at each node's tmux per tick, all nodes at once. The node
        # object is held for the whole tick so a reconnect mid-tick cannot
        # swap it out; a node that fails to answer, or is not connected,
        # leaves its agents stopped rather than failing the tick.
        held = {name: fleet.get(name) for name in {r["node"] for r in recipients}}

        async def _observe(node: nodes.Node | None) -> nodes.PaneSnapshot | None:
            if node is None:
                return None
            try:
                snap = await asyncio.to_thread(node.snapshot)
            except nodes.Unavailable as e:
                log.warning("node %s could not be observed: %s", node.name, e)
                return None
            except Exception:
                log.exception("snapshot of node %s failed", node.name)
                return None
            _remember_snapshot(node, snap)
            return snap

        snaps = dict(zip(held, await asyncio.gather(*(_observe(n) for n in held.values()))))
        def _look(r: dict, node: nodes.Node) -> tuple[str | None, str | None, str | None, int | None]:
            """One live pane's screen, and what it says: colored text, plain
            text, the model shown, and agy's context use when the screen has
            none. Runs in a worker thread: the capture is a subprocess, and
            reading an agy model can run `agy models`."""
            # With colors, for the error check; the rest reads it plain.
            try:
                text, err = node.capture(r["tmux_pane"], r.get("tmux_server"), True)
            except Exception:
                log.exception("capture of %s on %s failed", r["tmux_pane"], node.name)
                text, err = None, "capture failed"
            colored = text if err is None else None
            capture = activity.strip_colors(colored) if colored is not None else None
            seen = model_switch.screen_model(r.get("flavor"), capture)
            fallback_context = None
            if node is fleet.local and r.get("flavor") == "agy" and not context_usage.parse("agy", capture):
                fallback_context = context_usage.agy_transcript_context(handoff.agy_home(), r.get("agent_id"))
            return colored, capture, seen, fallback_context

        async def _look_safely(r: dict, node: nodes.Node):
            # One pane's failure must not end the tick for the others.
            try:
                return await asyncio.to_thread(_look, r, node)
            except Exception:
                log.exception("reading the screen of %s failed", r["user_id"])
                return None, None, None, None

        live = []
        for r in recipients:
            pane, snap = r["tmux_pane"], snaps[r["node"]]
            # An id from an earlier tmux server now names some other pane.
            if snap is None or pane not in snap.live or _stale(r, snap.server) is not None:
                continue
            live.append(r)
            # Claude Code and Codex title their pane with the current topic.
            topic = tmux.title_summary(snap.title(pane) or "")
            if topic:
                db.record_summary(conn, r["user_id"], topic, "title")
            # Remember where the harness runs: resuming its session after
            # the pane is gone starts it there again.
            cwd = snap.cwd(pane)
            if cwd and cwd != r.get("cwd"):
                db.set_cwd(conn, r["user_id"], cwd)
        # All panes at once: one slow pane or node does not delay the rest.
        looks = await asyncio.gather(*(_look_safely(r, held[r["node"]]) for r in live))
        seen_on = {r["user_id"]: look for r, look in zip(live, looks)}
        observations = []
        for r in recipients:
            alive = r["user_id"] in seen_on
            colored, capture, seen, fallback_context = seen_on.get(r["user_id"], (None, None, None, None))
            # Keep the model label in step with what the harness shows,
            # whoever changed it (/model typed in the pane, a switch).
            if seen and seen != r.get("model"):
                db.record_observed_model(conn, r, seen)
            observations.append(
                activity.Observation(r["user_id"], r.get("flavor"), alive, capture, colored, fallback_context)
            )
        now = time.time()
        notes = activity.step(registry, observations, now, interval, grace)
        for note in notes:
            db.record_message(
                conn,
                sender=note.user_id,
                recipient=OWNER,
                context="attention",
                content=f"needs attention: {note.detail}",
                status="delivered",
            )
        # Off the loop: a nudge pastes into a pane, which blocks (local tmux
        # subprocesses) or waits on this very loop (a remote node's send).
        await asyncio.to_thread(_nudge_supervisor, now, {o.user_id for o in observations if o.pane_alive})

    retention_days = float(
        os.environ.get(
            "AGENT_SWARM_ATTACHMENT_RETENTION_DAYS", attachments.DEFAULT_RETENTION_DAYS
        )
    )
    # 0 (or less) keeps sent images forever; unsent drafts are still swept.
    retention = retention_days * attachments.DAY if retention_days > 0 else None
    message_days = float(os.environ.get("AGENT_SWARM_MESSAGE_RETENTION_DAYS", "120"))

    def _cleanup() -> dict:
        """Daily cleanup: old messages first, then images nothing needs."""
        now = time.time()
        messages = 0
        if message_days > 0:
            messages = db.delete_messages_before(conn, now - message_days * attachments.DAY)
        # Images carried only by the messages just deleted are now unreferenced
        # and, being older than the orphan grace, go in the same pass.
        images = attachments.sweep(
            attachments_root, db.attachment_last_used(conn), now, retention
        )
        if messages or images:
            log.info("cleanup removed %d message(s), %d image(s)", messages, len(images))
        return {"messages": messages, "images": images}

    async def _cleanup_loop():
        while True:
            try:
                await asyncio.to_thread(_cleanup)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("cleanup failed")
            await asyncio.sleep(attachments.DAY)

    async def _monitor_loop():
        while True:
            try:
                await _monitor_tick()
            except asyncio.CancelledError:
                raise
            except Exception:
                # A failed tick is logged and skipped, never fatal to the loop.
                log.exception("monitor tick failed")
            await asyncio.sleep(interval)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        # Background work (monitor, daily cleanup) is off in tests.
        tasks = (
            [asyncio.create_task(_monitor_loop()), asyncio.create_task(_cleanup_loop())]
            if monitor else []
        )
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task

    app = FastAPI(title="agent-swarm", version="0.1.0", lifespan=lifespan)
    app.add_middleware(_SnapshotScopeMiddleware)
    # The page bundle (~590 KB) and a changed /api/state (~600 KB) shrink to
    # about 170 KB each. Level 6 is as small as 9 here, for about 2/3 the CPU.
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=6)

    logins = owner_logins()

    @app.middleware("http")
    async def _authenticate(request: Request, call_next):
        """Attach a Principal, or refuse.

        A bearer token names a node, wherever it comes from. Otherwise the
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

        Health stays open so a node can check the hub is up.
        """
        if request.url.path == "/health":
            return await call_next(request)
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            node = db.node_for_token(conn, auth[7:].strip())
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
        return await call_next(request)

    def _require_owner(request: Request) -> None:
        if request.state.principal.kind != "owner":
            raise HTTPException(
                status_code=403,
                detail={"error": "owner only", "detail": "a node token cannot do this"},
            )

    def _resolve_caller(
        node: nodes.Node, tmux_pane: str | None, agent_id: str | None, pane_verified: bool | None,
        pane_in_tree: bool | None = None, harness: str | None = None,
    ) -> tuple[str | None, str, str | None, tuple]:
        """Who is calling: (user_id, how, why_not, (pane, label)).

        A harness session id is the caller's identity wherever its commands
        run; Claude Code and Codex can run a session's tools in a background
        host with no TMUX_PANE, or a stale one, so the pane alone can't say.
        A known id is resolved before the pane is even looked at, so a stale
        or unresolvable pane can't reject a valid session. An id held by an
        agent on another node is refused, not resolved.

        An unknown id never falls back to whatever agent holds the pane: a
        daemon-hosted session naming someone else's pane would take that
        agent's identity. Only a pane the CLI verified it runs inside may
        vouch for it, and only by adopting the id onto a registration that
        has none (one made before session ids were sent); a pane registered
        under a different id is refused with how to re-register, unless the
        CLI found the pane's own process among its ancestors (pane_in_tree)
        and its harness is the registration's flavor: then it is the same
        agent after a /clear or a fresh session in its pane, and the
        registration moves to the new id, as `buzz register` would.
        A background host is never inside the pane's process tree. Without an
        id, a pane the CLI says it is not in is refused; an older CLI, which
        says nothing (None), is identified by its pane as before.
        """
        agent_id = (agent_id or "").strip() or None
        if agent_id:
            by_id = db.lookup_user_by_agent_id(conn, agent_id)
            if by_id:
                # Session ids are public (`buzz recipients` lists them), so
                # an id held on another machine is a refusal, never this caller.
                if (db.get_recipient(conn, by_id) or {}).get("node") != node.name:
                    return None, "session", f"this session belongs to {by_id} on another node", (tmux_pane, None)
                if not (pane_in_tree and tmux_pane):
                    return by_id, "session", None, (tmux_pane, None)
                # The caller runs inside its pane. If the session's agent is
                # live in another pane, this is a copy of that session
                # (`claude --resume` of a live agent): it is whoever holds
                # this pane, never the agent it copied.
                pane, label, server = _pane_ref(tmux_pane, node)
                if not _live_elsewhere(by_id, node.name, pane, server):
                    return by_id, "session", None, (pane, label)
                pane_user = db.lookup_user_by_pane(conn, node.name, pane, server)
                return pane_user, "pane", None if pane_user else (
                    f"this session is {by_id}'s, which is live in another pane; run "
                    "`buzz register` here to register this pane as its own agent"
                ), (pane, label)
        if not tmux_pane:
            why = "this session is not registered" if agent_id else "no pane and no session id"
            return None, "session" if agent_id else "pane", f"{why}; run `buzz register` from the agent's pane", (None, None)
        if pane_verified is False:
            # Refused before resolving: the pane isn't the caller's to vouch for.
            return None, "session" if agent_id else "pane", (
                f"the caller is not running inside pane {tmux_pane}"
                + (" and its session is not registered" if agent_id else " and sent no session id")
                + "; run this from the agent's own pane, or pass --pane"
            ), (tmux_pane, None)
        # Resolved once: on a remote node every resolve is a round trip.
        pane, label, server = _pane_ref(tmux_pane, node)
        where = (pane, label)
        pane_user = db.lookup_user_by_pane(conn, node.name, pane, server)
        if not agent_id:
            return pane_user, "pane", None if pane_user else "this pane is not registered", where
        if pane_user is None:
            return None, "session", "this session is not registered; run `buzz register`", where
        if not pane_verified:
            return None, "session", (
                f"this session is not registered, and the caller is not verified to be in pane "
                f"{tmux_pane} (held by {pane_user}); register from the agent's own pane, or pass --pane"
            ), where
        registration = db.get_recipient(conn, pane_user) or {}
        held = (registration.get("agent_id") or "").strip()
        same_harness = bool(harness) and harness.lower() == (registration.get("flavor") or "").lower()
        if held and held != agent_id and pane_in_tree and same_harness:
            if db.adopt_agent_id(conn, pane_user, agent_id, node=node.name, tmux_pane=pane,
                                 tmux_server=server, replacing=held):
                log.warning("moved %s from session %s to %s (same pane %s, harness %s)",
                         pane_user, held[:8], agent_id[:8], pane, harness)
                return pane_user, "session", None, where
        if held and held != agent_id:
            return None, "session", (
                f"pane {tmux_pane} is registered to {pane_user} under a different session id. If this "
                f"is {pane_user}, run `buzz register` from this pane (without --name) to move "
                "its existing handle to this session; that is safe when this shell's TMUX_PANE is "
                f"{tmux_pane}. Otherwise register from your own pane"
            ), where
        if not db.adopt_agent_id(conn, pane_user, agent_id, node=node.name, tmux_pane=pane, tmux_server=server):
            # Lost a race, or the id is already someone else's: re-check.
            now = db.lookup_user_by_agent_id(conn, agent_id)
            current = db.get_recipient(conn, pane_user) or {}
            if (now != pane_user or current.get("node") != node.name
                    or current.get("tmux_pane") != pane or current.get("tmux_server") != server):
                return None, "session", (
                    f"could not record this session on {pane_user} (its registration changed); "
                    "retry, or run `buzz register`"
                ), where
        return pane_user, "pane", None, where

    def _caller(
        node: nodes.Node, tmux_pane: str | None, agent_id: str | None, pane_verified: bool | None,
        pane_in_tree: bool | None = None, harness: str | None = None,
    ) -> str:
        user_id, _, why_not, _ = _resolve_caller(
            node, tmux_pane, agent_id, pane_verified, pane_in_tree, harness
        )
        if user_id is None:
            raise HTTPException(
                status_code=404,
                detail={"error": "sender not registered", "detail": why_not, "tmux_pane": tmux_pane},
            )
        return user_id

    def _claimed_node(request: Request, node: str | None) -> nodes.Node:
        """The node a request says it is on, checked against who is asking.

        A node token may only speak for its own machine; the owner may name
        any node (the dashboard spawning on a laptop, say).
        """
        principal = request.state.principal
        if principal.kind == "node" and (node or fleet.local.name) != principal.node:
            raise HTTPException(
                status_code=403,
                detail={"error": "node mismatch", "claimed": node, "authenticated": principal.node},
            )
        return _node_or_422(node)

    def _watch_list(node_name: str) -> list[dict]:
        """The panes a node should capture every tick: its registered agents."""
        return [
            {"pane": r["tmux_pane"], "tmux_server": r.get("tmux_server")}
            for r in db.list_recipients(conn)
            if r.get("node") == node_name
        ]

    def _refresh_watch(node_name: str) -> None:
        node = fleet.get(node_name)
        if isinstance(node, nodes.RemoteNode):
            node.set_watch(_watch_list(node_name))

    # Registry membership changes from HTTP worker threads (rotate, revoke)
    # and from the event loop (a node connecting); the lock keeps a token
    # check and the publication it permits together.
    fleet_lock = threading.Lock()

    def _disconnect(name: str, reason: str) -> None:
        """Drop a node from the registry, fencing its connection if it has one."""
        with fleet_lock:
            node = fleet.get(name)
            if isinstance(node, nodes.RemoteNode):
                node.fence(reason)
            fleet.remove(name)

    def _agent_or_404(user_id: str) -> dict:
        recipient = db.get_recipient(conn, user_id)
        if recipient is None:
            raise HTTPException(status_code=404, detail={"error": "unknown agent"})
        return recipient

    def _actor(request: Request, req: ActorFields) -> str:
        """Whose name a resulting message goes out in.

        No pane and no session means the dashboard, which only the owner
        reaches. Otherwise the agent is resolved like any caller (session id
        first, see _resolve_caller). A node token with neither has no agent
        to speak as, and may not speak as the owner.
        """
        principal = request.state.principal
        if req.tmux_pane is None and not (req.agent_id or "").strip():
            if principal.kind == "owner":
                return OWNER
            raise HTTPException(
                status_code=403,
                detail={"error": "a node must say which agent is acting", "hint": "send tmux_pane or agent_id"},
            )
        acting_node = _claimed_node(request, req.node)
        actor, _, why_not, _ = _resolve_caller(
            acting_node, req.tmux_pane, req.agent_id, req.pane_verified, req.pane_in_tree, req.harness
        )
        if actor is None:
            raise HTTPException(
                status_code=404,
                detail={"error": "acting agent is not registered", "detail": why_not, "tmux_pane": req.tmux_pane},
            )
        return actor

    app.state.cleanup = _cleanup
    app.state.monitor_tick = _monitor_tick
    app.mount(
        "/static",
        StaticFiles(directory=PORTAL_STATIC_PATH),
        name="portal-static",
    )
    # Same dict the monitor loop mutates; exposed so tests can seed it.
    app.state.activity_registry = registry
    app.state.nodes = fleet

    def _node_or_422(name: str | None) -> nodes.Node:
        """The node a request says its pane is on; the server's own when unsaid."""
        node = fleet.get(name)
        if node is None:
            raise HTTPException(
                status_code=422,
                detail={"error": "unknown node", "node": name, "known": fleet.names()},
            )
        return node

    def _node_of(r: dict) -> nodes.Node | None:
        """The node holding a registered agent's pane, or None if unreachable."""
        return fleet.get(r.get("node"))

    # The newest snapshot of each node: (node, snapshot, monotonic time).
    # The monitor refreshes it every tick, and so does every fresh look.
    recent_snapshots: dict[str, tuple[nodes.Node, nodes.PaneSnapshot, float]] = {}
    # A read may use a snapshot up to two monitor ticks old. Without the
    # monitor nothing keeps snapshots recent, so every read looks again.
    snapshot_max_age = 2 * interval if monitor else 0.0

    def _remember_snapshot(node: nodes.Node, snap: nodes.PaneSnapshot) -> None:
        recent_snapshots[node.name] = (node, snap, time.monotonic())

    def _try_snapshot(node: nodes.Node | None) -> nodes.PaneSnapshot | None:
        """A node's snapshot, or None when it is absent or cannot observe
        its tmux right now. None means nothing is known, not nothing there.

        One look per node per request: a write request takes one fresh
        snapshot and reuses it; a read uses the monitor's recent one when
        there is one. The node object must match, so a reconnected node is
        looked at again.
        """
        if node is None:
            return None
        scope = _request_snapshots.get()
        if scope is not None:
            held = scope.taken.get(node.name)
            if held is not None and held[0] is node:
                return held[1]
            if scope.read_only and snapshot_max_age > 0:
                recent = recent_snapshots.get(node.name)
                if recent is not None and recent[0] is node and time.monotonic() - recent[2] <= snapshot_max_age:
                    scope.taken[node.name] = (node, recent[1])
                    return recent[1]
        try:
            snap = node.snapshot()
        except nodes.Unavailable as e:
            log.warning("node %s could not be observed: %s", node.name, e)
            snap = None
        if snap is not None:
            _remember_snapshot(node, snap)
        if scope is not None:
            scope.taken[node.name] = (node, snap)
        return snap

    def _pane_ref(target: str, node: nodes.Node) -> tuple[str, str, str | None]:
        """(pane id, session:window.pane label, tmux server) for a pane target.

        Clients send either form; both are resolved to the pane's id now, while
        the positional one still means what the client meant. Without tmux the
        target is kept as given, tied to no server.
        """
        try:
            resolved = node.resolve(target)
        except nodes.Unavailable as e:
            raise HTTPException(status_code=503, detail={"error": str(e), "retry": True}) from e
        if resolved is None:
            return target, target, None
        # The server id travels with the pane from the node's own look, never
        # from an observation cached earlier.
        return resolved.pane, resolved.label, resolved.tmux_server

    def _offline(
        r: dict, node: nodes.Node | None, snap: nodes.PaneSnapshot | None
    ) -> str | None:
        if r.get("reserved"):
            # A handle held for an agent that was imported from another hub.
            return ("recipient offline: imported from another hub; it has not "
                    "registered here yet")
        if node is None:
            return f"recipient offline: node {r['node']} is not connected"
        if snap is None:
            return f"recipient offline: node {r['node']} cannot observe its tmux right now"
        return tmux.offline_reason(
            r["tmux_pane"], snap.existing, snap.live, stale=_stale(r, snap.server)
        )

    def _stale(r: dict, server: str | None) -> str | None:
        """Why a row's pane id no longer identifies its pane, or None."""
        if server is None:
            return None  # no tmux to compare against
        bound = r.get("tmux_server")
        if bound is not None and bound != server:
            return "its pane is from an earlier tmux session"
        if bound is None and r["tmux_pane"].startswith("%"):
            return "its pane id was never tied to a tmux session"
        return None

    def _annotated_recipients() -> list[dict]:
        rows = db.list_recipients(conn)
        held = {name: fleet.get(name) for name in {r["node"] for r in rows}}
        snaps = {name: _try_snapshot(node) for name, node in held.items()}
        for r in rows:
            snap = snaps[r["node"]]
            # Only an observed node can confirm a pane is gone or a shell.
            r["observed"] = snap is not None
            r["offline_reason"] = _offline(r, held[r["node"]], snap)
            r["alive"] = r["offline_reason"] is None
            # Show where the pane is right now; fall back to where it last was.
            if r["alive"] and snap.label(r["tmux_pane"]):
                r["pane_label"] = snap.label(r["tmux_pane"])
            r["pane_label"] = r.get("pane_label") or r["tmux_pane"]
        return rows

    def _is_alive(user_id: str) -> bool:
        return any(r["user_id"] == user_id and r["alive"] for r in _annotated_recipients())

    def _live_elsewhere(user_id: str, node_name: str, pane: str, server: str | None) -> bool:
        """True when `user_id` is registered on another pane that is still live.

        A session id is then not proof of identity: `claude --resume` or
        `--continue` in a second pane runs a live agent's session there too,
        and the copy must not take that agent's record.
        """
        row = db.get_recipient(conn, user_id) or {}
        here = (node_name, pane, server)
        if (row.get("node"), row.get("tmux_pane"), row.get("tmux_server")) == here:
            return False
        return _is_alive(user_id)

    def _reach(
        sender: str, recipient: dict, context, content, files: list[str] | None = None,
        reply_to: int | None = None,
    ) -> nodes.Node:
        """The node to deliver through, or a 409 recording why not.

        The node object is returned rather than looked up again afterwards,
        so the delivery goes to the connection that was just checked.
        """
        node = _node_of(recipient)
        reason = _offline(recipient, node, _try_snapshot(node))
        if reason is None:
            return node
        mid = db.record_message(
            conn, sender, recipient["user_id"], context, content,
            status="failed", delivery_error=reason, attachments=files, reply_to=reply_to,
        )
        raise HTTPException(
            status_code=409,
            detail={"error": reason, "recipient": recipient["user_id"], "message_id": mid},
        )

    def _find_team(ref: str) -> dict:
        """A team by name (case-insensitive) or id; 404 or 409 otherwise."""
        teams = db.list_teams(conn)
        named = [t for t in teams if t["name"].casefold() == ref.casefold()]
        found = [t for t in teams if str(t["id"]) == ref.lstrip("0")] or named
        if not found:
            raise HTTPException(status_code=404, detail={
                "error": "no such team", "team": ref,
                "detail": "give a team name or id; `GET /teams` lists them"})
        if len(found) > 1:
            raise HTTPException(status_code=409, detail={
                "error": "team name is ambiguous", "team": ref,
                "detail": "use the team id: " + ", ".join(f"{t['id']} ({t['name']})" for t in found)})
        return found[0]

    def _deliver_as(
        sender: str,
        recipient_id: str,
        content: str,
        context: str | None,
        files: list[str] | None = None,
        client_id: str | None = None,
        reply_original: dict | None = None,
    ):
        """Deliver a message in `sender`'s name to an agent's pane.

        The owner's dashboard sends as `owner`; a task assigned by an agent
        arrives from that agent, so a node token can never sign as the human.
        """
        files = files or []
        recipient = db.get_recipient(conn, recipient_id)
        reply_to = reply_original["id"] if reply_original else None
        if recipient is None:
            _missing_recipient(sender, recipient_id, context, content, files, reply_to)
        node = _reach(sender, recipient, context, content, files, reply_to)
        mid, status, err = _dispatch(node, sender, recipient, context, content, files, client_id, reply_original)
        return {
            "ok": status == "delivered", "status": status,
            "message_id": mid, "delivery_error": err,
        }

    def _missing_recipient(sender, recipient, context, content, files=None, reply_to=None):
        detail = {"error": "recipient not registered", "recipient": recipient}
        # A stale address must not create history on a name we just freed.
        if not db.was_retired(conn, recipient) and not db.is_retired(conn, archive_id=recipient):
            detail["message_id"] = db.record_message(
                conn, sender, recipient, context, content, status="failed",
                delivery_error=detail["error"], attachments=files, reply_to=reply_to,
            )
        raise HTTPException(status_code=404, detail=detail)

    # Node result -> message status.
    MESSAGE_STATUS = {"ok": "delivered", "failed": "failed", "unknown": "unknown"}

    def _replayed(m: dict) -> tuple[int, str, str | None]:
        """An earlier attempt's (id, status, error), for a repeated client id."""
        if m["status"] == "pending":
            return m["id"], "unknown", "an earlier attempt of this message is still being delivered"
        return m["id"], m["status"], m.get("delivery_error")
    OWNER_REPLY_IDLE_SECONDS = 25 * 60

    board_delivery_locks = weakref.WeakValueDictionary()
    board_delivery_lock = threading.Lock()

    def _board_lock(user_id):
        with board_delivery_lock:
            lock = board_delivery_locks.get(user_id)
            if lock is None:
                lock = threading.Lock()
                board_delivery_locks[user_id] = lock
            return lock

    # One holder at a time types into an agent's pane: a message delivery, or
    # a model switch, which drives the harness's picker over several steps.
    # A message pasted into an open picker is dropped, and the Enter that
    # submits it picks a model (on Claude it also saves that model as the
    # default for every new session).
    pane_locks: dict[str, threading.Lock] = {}
    pane_locks_lock = threading.Lock()

    def _pane_lock(user_id: str) -> threading.Lock:
        with pane_locks_lock:
            return pane_locks.setdefault(user_id, threading.Lock())

    def _dispatch(
        node: nodes.Node,
        sender: str,
        recipient: dict,
        context: str | None,
        content: str,
        files: list[str] | None = None,
        client_id: str | None = None,
        reply_original: dict | None = None,
    ) -> tuple[int, str, str | None]:
        """Record a message, then paste it into the recipient's pane.

        The row exists before the paste, with the message id as the
        operation id, so a result that never comes back leaves a message
        marked unknown rather than a paste with no record. Unknown is never
        retried here: the agent may already have it. Nor is a client id seen
        before: that request's outcome is returned without a second paste.
        """
        reply_note = ""
        if reply_original:
            snippet = " ".join(reply_original["content"].split()) or "(files)"
            snippet = snippet[:60] + ("…" if len(snippet) > 60 else "")
            reply_note = (f'(in reply to message {reply_original["id"]} from {reply_original["sender"]}: "{snippet}"; '
                          f'buzz messages --id {reply_original["id"]} shows all of it)\n\n')
        files = files or []
        try:
            mid = db.record_message(
                conn, sender, recipient["user_id"], context, content,
                status="pending", attachments=files, client_id=client_id, reply_to=reply_original["id"] if reply_original else None,
            )
        except db.DuplicateMessage as dup:
            return _replayed(dup.existing)
        # Attachment names travel as names; the node renders them as paths on
        # the machine the pane is on, fetching them from the hub if remote.
        reminder = sender == OWNER and db.owner_reply_reminder_due(
            conn, recipient["user_id"], since=recipient["registered_at"],
            now=time.time(), idle_seconds=OWNER_REPLY_IDLE_SECONDS,
        )
        if err := _blocking_prompt_error(node, recipient):
            db.set_message_status(conn, mid, "failed", err)
            return mid, "failed", err
        user_id, team_id = recipient["user_id"], recipient.get("team_id")
        pane_lock = _pane_lock(user_id)
        if not pane_lock.acquire(timeout=model_switch.PANE_HOLD_SECONDS):
            err = (f"not delivered: the hub is switching {user_id}'s model and its model picker is open. "
                   "Send again in a moment.")
            db.set_message_status(conn, mid, "failed", err)
            return mid, "failed", err
        lock = _board_lock(user_id) if team_id is not None else contextlib.nullcontext()
        with contextlib.ExitStack() as held:
            held.callback(pane_lock.release)
            held.enter_context(lock)
            hint = None
            if team_id is not None:
                try:
                    hint = boards.hint(conn, team_id, user_id)
                except sqlite3.Error:
                    log.exception("could not read board hint for %s", user_id)
            suffix = "\n\n" + hint[1] if hint else ""
            body = tmux.format_message(sender, context, reply_note + content + suffix,
                                       owner_reply_reminder=reminder)
            try:
                result = node.deliver(
                    str(mid),
                    recipient["tmux_pane"],
                    recipient.get("tmux_server"),
                    body,
                    attachments=files,
                    message_prefix=recipient.get("message_prefix"),
                    submit_key=recipient.get("submit_key") or harnesses.DEFAULT_SUBMIT_KEY,
                    flavor=recipient.get("flavor"),
                )
            except Exception as e:  # noqa: BLE001 - anything at all after dispatch is unknown
                log.exception("delivery of message %d to %s raised", mid, recipient["user_id"])
                result = nodes.Result("unknown", f"{type(e).__name__}: {e}")
            status = MESSAGE_STATUS[result.status]
            db.set_message_status(conn, mid, status, result.error)
            # An unknown paste may already be visible. Avoid a duplicate
            # footer on the next message; a definite failure can try again.
            if hint and result.status in {"ok", "unknown"}:
                try:
                    boards.mark_hint(conn, team_id, user_id, hint[0])
                except sqlite3.Error:
                    log.exception("could not record board hint for %s", user_id)
        return mid, status, result.error

    def _blocking_prompt_error(node: nodes.Node, recipient: dict) -> str | None:
        """Error message if the recipient's pane shows a modal prompt, or None.

        The Enter that submits a message would accept the prompt's default
        (No, exit on Claude's trust prompt; a model downgrade on Codex's
        rate-limit / Luna Reserve modals). Unknown screens count as no prompt:
        delivery then reports its own errors. A remote agent's screen is the
        node's latest observation, a few seconds old.
        """
        try:
            screen = node.screen(recipient["tmux_pane"], recipient.get("tmux_server"))
        except Exception:  # noqa: BLE001 - the delivery that follows reports a broken node
            return None
        if not screen:
            return None
        if trust := activity.trust_prompt(screen):
            return (f"not delivered: {recipient['user_id']} is waiting at {trust}. Answer it in its "
                    "pane first; a pasted message would answer it, and Claude's default there is No, exit.")
        if downgrade := activity.downgrade_prompt(screen):
            return (f"not delivered: {recipient['user_id']} is waiting at {downgrade}. Answer it in its "
                    "pane first; a pasted message would accept the model downgrade.")
        return None

    def _recipients_with_activity(summaries: dict | None = None) -> list[dict]:
        recipients = _annotated_recipients()
        if summaries is None:
            summaries = db.summaries_by_user(conn, db.SUMMARY_HISTORY)
        for r in recipients:
            r["pane_alive"] = r["alive"]
            r["summaries"] = summaries.get(r["user_id"], [])
            r["compact_command"] = harnesses.compact_command_for_flavor(r.get("flavor"))
            row = registry.get(r["user_id"])
            if row and row.get("flavor", r["flavor"]) != r["flavor"]:
                row = None  # A capture started before the pane switched harnesses.
            r["activity"] = (
                {
                    "status": row["status"],
                    "detail": row["detail"],
                    "error": row.get("error"),
                    "since": row["since"],
                    "context": row.get("context"),
                }
                if row
                else dict(UNKNOWN_ACTIVITY)
            )
        return recipients

    # Route modules use the shared request and response helpers above.
    from .routes import agents as agents_routes
    from .routes import messages as messages_routes
    from .routes import teams as teams_routes
    from .routes import tasks as tasks_routes
    from .routes import nodes as nodes_routes
    from .routes import dashboard, usage

    dashboard.register_routes(
        app, conn=conn, db_path=db_path, fleet=fleet,
        _require_owner=_require_owner, _recipients_with_activity=_recipients_with_activity,
        _agent_or_404=_agent_or_404, _node_of=_node_of,
    )

    nodes_routes.register_routes(
        app, _disconnect=_disconnect, _refresh_watch=_refresh_watch, _require_owner=_require_owner,
        _try_snapshot=_try_snapshot, _watch_list=_watch_list, conn=conn, fleet=fleet,
        fleet_lock=fleet_lock, interval=interval,
    )

    tasks_routes.register_routes(
        app, _actor=_actor, _deliver_as=_deliver_as, _require_owner=_require_owner,
        attachments_root=attachments_root, conn=conn, fleet=fleet,
    )

    teams_routes.register_routes(
        app, _actor=_actor, _annotated_recipients=_annotated_recipients, _deliver_as=_deliver_as,
        _find_team=_find_team, _recipients_with_activity=_recipients_with_activity,
        _require_owner=_require_owner, conn=conn, fleet=fleet,
    )

    messages_routes.register_routes(
        app, _caller=_caller, _claimed_node=_claimed_node, _deliver_as=_deliver_as,
        _dispatch=_dispatch, _find_team=_find_team, _missing_recipient=_missing_recipient,
        _reach=_reach, _replayed=_replayed, _require_owner=_require_owner,
        attachments_root=attachments_root, conn=conn,
    )

    agents_routes.register_routes(
        app, _actor=_actor, _agent_or_404=_agent_or_404,
        _annotated_recipients=_annotated_recipients, _blocking_prompt_error=_blocking_prompt_error,
        _caller=_caller, _claimed_node=_claimed_node, _is_alive=_is_alive,
        _live_elsewhere=_live_elsewhere, _node_of=_node_of, _node_or_422=_node_or_422,
        _offline=_offline, _pane_lock=_pane_lock, _pane_ref=_pane_ref, _refresh_watch=_refresh_watch,
        _require_owner=_require_owner, _resolve_caller=_resolve_caller, _stale=_stale,
        _try_snapshot=_try_snapshot, conn=conn, fleet=fleet, registry=registry,
    )

    usage.register_routes(
        app, url=os.environ.get("AGENT_SWARM_USAGE_URL", "").strip(),
        _require_owner=_require_owner,
    )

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
