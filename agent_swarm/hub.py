"""The hub's shared state and the helpers every route uses.

One Hub per server: the database, the connected nodes, the activity the
monitor tracks, and the locks around delivery. create_app builds it and hands
it to each route module; nothing here knows about FastAPI's app object.
"""

from __future__ import annotations

import asyncio
import contextlib
import contextvars
import logging
import math
import os
import re
import sqlite3
import threading
import time
import weakref
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import orjson
from fastapi import HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from . import activity, agy_session, attachments, boards, context_usage, db, deaths, digest, harnesses, idle_compact, input_guard, loaded_code, model_switch, nodes, occupant, rex, service_credentials, stuck, tmux, unblock_monitor, undelivered
from .db import services
from .tab_frames import TabFrames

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


def json_bytes(value) -> bytes:
    """The JSON FastAPI would send for `value`, through orjson when that is the same."""
    if type(value) not in (dict, list) or _plain_json(value):
        try:
            return orjson.dumps(value)
        except orjson.JSONEncodeError:
            pass
    return JSONResponse(jsonable_encoder(value)).body


def snippet(text: str, limit: int) -> str:
    """The start of a message on one line, to say which one is meant."""
    line = " ".join(text.split()) or "(files)"
    return line[:limit] + ("…" if len(line) > limit else "")


def read_json(value: dict) -> Response:
    return Response(json_bytes(value), media_type="application/json")


# Default activity shown when the monitor is off or hasn't observed an agent
# yet. The dashboard must tolerate this shape.
UNKNOWN_ACTIVITY = {"status": "unknown", "detail": None, "error": None, "since": None, "context": None,
                    "queued": False}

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


class SnapshotScopeMiddleware:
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

# Reserved handle for the human operator. Never assigned to an agent
# (the name pool contains only animals). Messages sent to it are recorded
# for the dashboard instead of being injected into a tmux pane.
OWNER = "owner"


class Caller(str):
    """An agent's handle, with the lineage and session of the registration
    that a request was resolved to. A message stores these: the handle can
    pass to another agent while the request is still being handled, so they
    are never looked up again by handle."""

    lineage: str | None = None
    session: str | None = None

    @classmethod
    def of(cls, user_id: str, row: dict | None, session: str | None = None) -> "Caller":
        """`row` is one read of the registration. A caller found by its
        `session` before that read is this row only if it still has it."""
        caller = cls(user_id)
        if row and session in (None, row["agent_id"]):
            caller.lineage, caller.session = row["lineage"], row["agent_id"]
        return caller


class Replayed(Exception):
    """A concurrent attempt already recorded this client id: report that one."""

    def __init__(self, existing: dict):
        super().__init__(f"message {existing['id']} already has this client id")
        self.existing = existing
# The server itself, when it signs a message (the supervisor's digest nudges,
# a queen's news of a lost pane, a sender's news of a failed message).
HUB = "hub"

# How often a running agent's last-seen time is written down.
SIGHTING_INTERVAL = 30.0
# How long after a deliberate stop or restart an agent counts as running again.
# Longer than the oldest look a remote node's snapshot may be.
END_SETTLE = 30.0

# Per node: (the node, when the look was asked for, the look). For one request.
Looks = dict[str, tuple[nodes.Node, float, nodes.PaneSnapshot]]

TRANSITION = "a restart, switch, resume or stop of {} is already in progress"


class Busy(HTTPException):
    """The agent cannot be replaced or stopped right now (Hub.transition)."""

    def __init__(self, reason: str):
        super().__init__(status_code=409, detail={"error": reason})
        self.reason = reason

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


class ActorFields(BaseModel):
    """Who is calling, as the CLI reports it; see Hub.resolve_caller.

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


def protocol_brief(
    user_id: str, peers: list[dict], owner_note: str | None = None, on_team: bool = False,
    asks_queen_of: int | None = None, leads: bool = False,
) -> str:
    """A one-shot primer the agent sees in its register response.

    Tells the agent what inbound messages look like so a line appearing in
    its prompt doesn't get mistaken for user input. The paragraph about teams
    and their boards is only for agents that are on a team; the supervisor
    sentence applies to everyone. `asks_queen_of` is a worker's team, whose
    queen gets its questions; `leads` says that the agent is a queen.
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
    if asks_queen_of is not None:
        decisions = (
            f"For a decision you need, ask your queen: `buzz send --to-queen {asks_queen_of} --message \"...\"`. "
            "The queen asks the owner what only the owner can decide. Ask the owner yourself only when you answer "
            "the owner's own message: `--to owner --reply-to <message-id> --asks \"One question?\"`.\n"
        )
        blocking = ""
    else:
        decisions = (
            "For a decision you need, add --asks \"One question?\" to buzz send --to owner or buzz notify; "
            "to reword one that is still open, add --replaces ID. Skip offers.\n"
        )
        blocking = ", or a decision blocking you"
    if leads:
        decisions += (
            "Your team's questions for the owner come to you first. Answer them, and pass on only what the owner "
            "must decide, with the background in your own message.\n"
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
        "and quotes survive the shell. To show a picture, add `--attach PATH` "
        "(repeatable; hub machine only); Markdown images do not render.\n"
        f"{decisions}"
        "Use `buzz notify \"text\"` (optional `--context`) only for something "
        f"the owner is waiting on: a long job finished or failed{blocking}. Never use it for progress updates. Limit: one per five "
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
        "N --status picked_up`, adding `--worktree <path>` where relevant. Close "
        "with `buzz task-update N "
        "--status done --note \"...\"`; a close without a note is refused, and "
        "the refusal says what the note needs. `buzz tasks` lists tasks; `buzz "
        "task-create \"title\"` files one (optionally --description, --assignee, "
        "--depends-on 3,5).\n"
        "\n"
        "Each task has a thread. Post progress, findings and questions there "
        "with `buzz task-comment N --message \"...\"`, and read it with `buzz "
        "task-comments N` (`--reply-to ID` answers one comment). The owner's comments on your task reach you tagged "
        "'task #N'; answer them on the thread, not in chat.\n"
        "\n"
        f"{STATUS_GUIDANCE}\n"
        "\n"
        f"{team_paragraph}"
        "The owner may also appoint one agent as swarm supervisor, the agent "
        "they ask about the whole swarm; `buzz supervisor` says who, if "
        "anyone, holds it."
    )


# Node result -> message status.
MESSAGE_STATUS = {"ok": "delivered", "failed": "failed", "unknown": "unknown"}
HELD_QUEUED = "held: not typed yet"
# How long a cancel waits for a message the hub is typing right now.
CANCEL_WAIT_SECONDS = 10.0


@dataclass
class Release:
    """Hub.release's answer. `blocker` set: hold. Else deliver through
    `node`; with `resume_token`, as the one message allowed before an
    agy resume registers, to the session `expect_argv` names."""

    blocker: str | None
    node: nodes.Node | None = None
    expect_argv: list[str] | None = None
    resume_token: str | None = None
    launch: dict | None = None  # the agent's launch row as checked
OWNER_REPLY_IDLE_SECONDS = 25 * 60


class Hub:
    """The server's state and the operations routes share."""

    def __init__(self, db_path: Path, monitor: bool = True):
        self.db_path = db_path
        self.conn = db.connect(db_path)
        boards.clamp_cursors(self.conn)
        # Every machine whose tmux this server can drive. The local one is always
        # here; others come and go with their connection.
        self.attachments_root = Path(db_path).expanduser().resolve().parent / "attachments"
        self.screens_root = self.attachments_root.with_name("unknown-screens")
        self.tab_frames = TabFrames()
        self.held_seen_at: float | None = None  # watch_held's last look, monotonic
        self.held_input: dict[str, float] = {}  # agent -> how long another input has had its pane
        self.drop_screens_at = 0.0
        self.fleet = nodes.NodeRegistry(nodes.LocalNode(tmux.local_node(), self.attachments_root))
        # Nothing is in flight at startup, so a pending message was dispatched
        # by a server that stopped before recording its result: unknown. This
        # holds only while one hub process uses the database; a second one
        # starting alongside would mark the first's in-flight rows.
        abandoned = db.abandon_pending_messages(
            self.conn, "the server stopped before the delivery result was recorded"
        )
        if abandoned:
            log.warning("%d message(s) left pending by the previous run are now unknown", abandoned)

        # Set by routes.agents: /register, for an agy that _register_agy found.
        self.register_launched: Callable[[dict, str, agy_session.Open], None]
        self.unproven: dict[str, tuple[str, str, float]] = {}  # (launch, why it could not, since when or inf once said)
        # The drainer thread delivers held messages (see drain_loop). Started
        # with the monitor; without it, tests call drain themselves.
        self.drain_lock = threading.Lock()
        self.drain_wanted: set[str] = set()
        self.drain_event = threading.Event()
        self.drain_stop = threading.Event()
        self.drain_interval = float(os.environ.get("AGENT_SWARM_DRAIN_INTERVAL", "5.0"))

        # Per-agent activity state, mutated by the monitor loop and read by
        # /api/state. Keyed by user_id; see agent_swarm.activity.step for the shape.
        self.registry: dict[str, dict] = {}
        self.code = loaded_code.HubCode()
        self.interval = float(os.environ.get("AGENT_SWARM_MONITOR_INTERVAL", "5.0"))
        self.grace = float(os.environ.get("AGENT_SWARM_ATTENTION_GRACE", "60.0"))
        # How often the supervisor is told about traffic it was not party to.
        # Every nudge is a paste into its pane, so this is deliberately coarse.
        self.supervisor_interval = float(os.environ.get("AGENT_SWARM_SUPERVISOR_INTERVAL", "300"))

        retention_days = float(
            os.environ.get(
                "AGENT_SWARM_ATTACHMENT_RETENTION_DAYS", attachments.DEFAULT_RETENTION_DAYS
            )
        )
        # 0 (or less) keeps sent images forever; unsent drafts are still swept.
        self.retention = retention_days * attachments.DAY if retention_days > 0 else None
        self.message_days = float(os.environ.get("AGENT_SWARM_MESSAGE_RETENTION_DAYS", "120"))

        # Registry membership changes from HTTP worker threads (rotate, revoke)
        # and from the event loop (a node connecting); the lock keeps a token
        # check and the publication it permits together.
        self.fleet_lock = threading.Lock()

        # The newest snapshot of each node: (node, snapshot, monotonic time).
        # The monitor refreshes it every tick, and so does every fresh look.
        self.recent_snapshots: dict[str, tuple[nodes.Node, nodes.PaneSnapshot, float]] = {}
        # A read may use a snapshot up to two monitor ticks old. Without the
        # monitor nothing keeps snapshots recent, so every read looks again.
        self.snapshot_max_age = 2 * self.interval if monitor else 0.0

        self.board_delivery_locks = weakref.WeakValueDictionary()
        self.board_delivery_lock = threading.Lock()
        # One holder at a time types into an agent's pane: a message delivery, or
        # a model switch, which drives the harness's picker over several steps.
        # A message pasted into an open picker is dropped, and the Enter that
        # submits it picks a model (on Claude it also saves that model as the
        # default for every new session).
        self.pane_locks: dict[str, threading.Lock] = {}
        self.pane_locks_lock = threading.Lock()
        # Agents being started, replaced, stopped or removed (transition), and
        # panes the dashboard's terminal input (or idle compaction) is typing
        # into. One may not start while the other runs; see type_into.
        self.restart_lock = threading.Lock()
        self.restarting: set[str] = set()
        self.pressing: set[str] = set()

        # Agents whose pane someone is ending or replacing on purpose, and
        # until when (monotonic) the monitor takes no note of them.
        self.expected_ends: dict[str, float] = {}
        self.sightings_lock = threading.Lock()
        # Agents whose pane was gone at the previous tick.
        self.gone_before: set[str] = set()
        self.unblock = unblock_monitor.Monitor(self)
        self.idle_compactor = idle_compact.IdleCompactor(self)

        if monitor:
            threading.Thread(target=self.drain_loop, name="buzz-drain", daemon=True).start()

    def nudge_supervisor(self, now: float, alive: set[str]) -> None:
        """One short message when enough time has passed and something changed.

        The cursor moves every interval, nudge or not, so a quiet spell is
        never reported late, and an unknown delivery is never resent. While
        a nudge is still held, there is no other one.
        """
        sup = db.get_supervisor(self.conn)
        if not sup or self.supervisor_interval <= 0 or sup["user_id"] not in alive:
            return
        last = sup.get("nudged_at") or sup["since"]
        if now - last < self.supervisor_interval:
            return
        if db.held.waiting(self.conn, sup["user_id"], HUB, "digest"):
            return  # it covers what is new since; a second one says nothing more
        msgs = db.fetch_messages_after(self.conn, sup["cursor"])
        counts = digest.changed(msgs, db.list_tasks(self.conn), last, sup["user_id"])
        newest = max([sup["cursor"], *(m["id"] for m in msgs)])
        db.set_supervisor_cursor(self.conn, newest, now)
        if counts["messages"] or counts["tasks"]:
            try:
                self.deliver_as(HUB, sup["user_id"], digest.nudge_text(counts, sup["cursor"]), "digest")
            except HTTPException as exc:
                log.warning("supervisor nudge not delivered: %s", exc.detail)

    def expect_end(self, user_id: str) -> None:
        """An agent's pane is about to end on purpose: nobody is told about it.

        Forgotten before the pane ends, so a hub restart in between does not
        report it either. Call end_settled when the operation is over.
        """
        with self.sightings_lock:
            self.expected_ends[user_id] = math.inf
            db.forget_sighting(self.conn, user_id)

    def end_settled(self, user_id: str) -> None:
        """The operation is over (see expect_end). A look taken before it may still show the
        old pane running (a remote node's is some seconds old), so the agent is
        noted as running again only after END_SETTLE."""
        self.expected_ends[user_id] = time.monotonic() + END_SETTLE

    @contextlib.contextmanager
    def ending(self, user_id: str):
        """The block ends or replaces the agent's process on purpose."""
        self.expect_end(user_id)
        try:
            yield
        finally:
            self.end_settled(user_id)

    def hold_deaths(self, user_ids: list[str], seconds: float) -> None:
        """A restore of these agents is running: say nothing about them until
        it is done. One that is still gone after that is reported as usual."""
        for user_id in user_ids:
            if self.expected_ends.get(user_id) != math.inf:
                self.expected_ends[user_id] = time.monotonic() + seconds

    def watch_panes(self, recipients: list[dict], snaps: dict[str, nodes.PaneSnapshot | None],
                    alive: set[str], now: float) -> None:
        """Note which agents are running, and tell the owner and the queens
        about agents that lost their pane while they held an open task.

        Gone means a node that answered does not have the pane. A node that is
        asleep or cannot read its tmux says nothing, and a pane back at a bare
        shell still exists.
        """
        running, gone = [], []
        # Locked, so a stop that starts now cannot have its agent noted as
        # running after expect_end forgot it.
        with self.sightings_lock:
            clock = time.monotonic()
            sightings = db.list_sightings(self.conn)
            for r in recipients:
                user_id, snap = r["user_id"], snaps[r["node"]]
                if self.expected_ends.get(user_id, 0) > clock or snap is None:
                    continue
                self.expected_ends.pop(user_id, None)
                seen = sightings.get(user_id)
                here = seen and all(seen[k] == r[k] for k in ("node", "tmux_pane", "tmux_server"))
                if user_id in alive:
                    if not here or seen["settled"] or now - seen["seen_at"] >= SIGHTING_INTERVAL:
                        running.append(r)
                elif here and not seen["settled"] and snap.known(r["tmux_pane"]) and (
                        r["tmux_pane"] not in snap.existing or self.stale(r, snap.epoch(r["tmux_pane"]))):
                    gone.append({**r, "seen_at": seen["seen_at"]})
            if running:
                db.record_sightings(self.conn, running, now)

        # Panes that end together can end on both sides of one look. Waiting
        # for a second look puts them in one message.
        due = any(r["user_id"] in self.gone_before for r in gone)
        self.gone_before = set() if due else {r["user_id"] for r in gone}
        if not due:
            return
        open_tasks: dict[str, list[dict]] = {}
        for t in db.list_tasks(self.conn):
            if t["assignee"] and t["status"] != "done":
                open_tasks.setdefault(t["assignee"], []).append(t)
        for r in gone:
            r["tasks"] = open_tasks.get(r["user_id"], [])

        def to_owner(settled: list[dict]) -> dict | None:
            held = [r for r in settled if r["tasks"]]
            if not held:
                return None
            # In the agent's own thread, like "needs attention": the dashboard
            # marks that agent unread, and its page has the resume button.
            return {"sender": held[0]["user_id"], "recipient": OWNER, "context": deaths.CONTEXT,
                    "content": deaths.message(held, now), "status": "delivered"}

        held = [r for r in db.settle_deaths(self.conn, gone, to_owner) if r["tasks"]]
        for team in db.list_teams(self.conn):
            lost = [r for r in held if r["team_id"] == team["id"]]
            if not lost or team["queen"] not in alive:
                continue
            try:
                self.deliver_as(HUB, team["queen"], deaths.message(lost, now), deaths.CONTEXT)
            except HTTPException as exc:
                log.warning("lost panes not reported to %s: %s", team["queen"], exc.detail)

    def watch_held(self, recipients: list[dict], alive: set[str], now: float) -> None:
        """Tell the owner and the queens, once, about each agent that has not
        been able to take its messages for a while (stuck.py)."""
        mono = time.monotonic()
        step = min(mono - self.held_seen_at, stuck.LONGEST_STEP) if self.held_seen_at is not None else 0.0
        self.held_seen_at = mono
        if mono >= self.drop_screens_at:
            self.drop_screens_at = mono + 3600
            stuck.drop_old_screens(self.screens_root, now)
        agents = {r["user_id"]: r for r in recipients}
        heads = db.held_heads(self.conn)
        for user_id, row in db.blockages(self.conn).items():
            if user_id not in heads or user_id not in agents or db.went_in(self.conn, row["head"]):
                db.end_blockage(self.conn, user_id)
        self.held_input = {u: s for u, s in self.held_input.items() if u in heads}
        for user_id, head in heads.items():
            if user_id not in agents:
                continue
            seconds = step
            if stuck.says_nothing(head["reason"]):
                before = self.held_input.get(user_id, 0.0)
                self.held_input[user_id] = lasted = before + step
                if lasted < stuck.LONGEST_INPUT:
                    continue
                if before < stuck.LONGEST_INPUT:
                    seconds = lasted
            else:
                self.held_input.pop(user_id, None)
            if stuck.away(head["reason"]):
                if stuck.not_running(head["reason"]) and db.ended_alone(self.conn, agents[user_id]):
                    db.note_down(self.conn, user_id, head["head"], stuck.NOT_RUNNING, step)
                else:
                    db.pause_blockage(self.conn, user_id)
            else:
                db.note_blockage(self.conn, user_id, head["head"], stuck.why(head["reason"]), seconds)
        now_stuck = {user_id: {**row, "waiting": heads[user_id]["waiting"]}
                     for user_id, row in db.blockages(self.conn).items()
                     if row["why"] not in (None, stuck.NOT_RUNNING) and user_id in heads}
        for user_id, row in now_stuck.items():
            if row["why"] == stuck.UNKNOWN_SCREEN and not row["screen_saved"] and row["blocked"] >= stuck.SAVE_AFTER:
                self._save_screen(agents[user_id], now)

        new = sorted((r for r in now_stuck.values() if r["told_at"] is None), key=lambda r: (-r["blocked"], r["user_id"]))
        new = self.unblock.due(agents, new, now)
        if not new or new[0]["blocked"] < stuck.PUSH_AFTER:
            return
        due = [r for r in new if r["blocked"] >= stuck.PUSH_AFTER - stuck.TOGETHER]
        # In the agent's own thread, like a lost pane: a click on the notification opens its page.
        db.report_blockages(self.conn, [r["user_id"] for r in due], now, {
            "sender": due[0]["user_id"], "recipient": OWNER, "context": stuck.CONTEXT,
            "content": stuck.message(due), "status": "delivered", "notify": stuck.FROM_HUB})
        queens = {t["id"]: t["queen"] for t in db.list_teams(self.conn)}
        supervisor = (db.get_supervisor(self.conn) or {}).get("user_id")
        told: dict[str, list[dict]] = {}
        for r in due:
            queen = queens.get(agents[r["user_id"]].get("team_id"))
            reader = supervisor if queen == r["user_id"] else queen
            if reader in alive and reader not in now_stuck:
                told.setdefault(reader, []).append(r)
        for reader, rows in told.items():
            try:
                self.deliver_as(HUB, reader, stuck.message(rows), stuck.CONTEXT)
            except HTTPException as exc:
                log.warning("stuck agents not reported to %s: %s", reader, exc.detail)

    def _save_screen(self, r: dict, now: float) -> None:
        node = self.node_of(r)
        try:
            text, err = node.capture(r["tmux_pane"], r.get("tmux_server"), True) if node else (None, "not connected")
            if err is None and text:
                path = stuck.save_screen(self.screens_root, r["user_id"], r.get("flavor"), text, now)
                db.screen_saved(self.conn, r["user_id"])
                log.warning("%s: Buzz sees no input box; its screen is %s", r["user_id"],
                            f"in {path}" if path else "not kept: it is a login screen or shows a secret value")
        except Exception:  # noqa: BLE001 - the report matters more
            log.exception("the screen of %s could not be saved", r["user_id"])

    def _model_seen(self, r: dict, node: nodes.Node, capture: str | None) -> str | None:
        """The model an agent runs now, from its screen or its session log.

        Claude Code's status line is current. Without one (a short pane, a
        dialog over it), a local session's log says what it last used or was
        switched to. The banner comes last: it names the model the session
        started with.
        """
        flavor = r.get("flavor")
        if flavor != "claude":
            return model_switch.screen_model(flavor, capture)
        seen = model_switch.screen_model(flavor, capture, banner=False)
        if seen is None and node is self.fleet.local:
            seen = model_switch.claude_session_model(r.get("agent_id"))
        return seen or model_switch.screen_model(flavor, capture)

    def _effort_seen(self, r: dict, node: nodes.Node, capture: str | None) -> tuple[str | None, bool | None]:
        """(level, pinned): the reasoning effort an agent runs at now, and
        whether it was set for this session only (None: not known).

        Codex, Pi and agy show the level on screen. Claude Code does not
        keep it on screen, so a local session's log is read first.
        """
        flavor = r.get("flavor")
        if flavor == "claude" and node is self.fleet.local:
            level, pinned = model_switch.claude_session_effort(r.get("agent_id"))
            if level is not None:
                return level, pinned
        return model_switch.screen_effort(flavor, capture), None

    async def monitor_tick(self):
        recipients = db.list_recipients(self.conn)
        # One look at each node's tmux per tick, all nodes at once. The node
        # object is held for the whole tick so a reconnect mid-tick cannot
        # swap it out; a node that fails to answer, or is not connected,
        # leaves its agents stopped rather than failing the tick.
        held = {name: self.fleet.get(name) for name in {r["node"] for r in recipients}}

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
            self.remember_snapshot(node, snap)
            return snap

        snaps = dict(zip(held, await asyncio.gather(*(_observe(n) for n in held.values()))))
        def _look(r: dict, node: nodes.Node) -> tuple:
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
            seen = self._model_seen(r, node, capture)
            effort = self._effort_seen(r, node, capture)
            fallback_context = None
            if node is self.fleet.local and r.get("flavor") == "agy" and not context_usage.parse("agy", capture):
                fallback_context = context_usage.agy_transcript_context(harnesses.home("agy"), r.get("agent_id"))
            return colored, capture, seen, fallback_context, effort

        async def _look_safely(r: dict, node: nodes.Node):
            # One pane's failure must not end the tick for the others.
            try:
                return await asyncio.to_thread(_look, r, node)
            except Exception:
                log.exception("reading the screen of %s failed", r["user_id"])
                return None, None, None, None, (None, None)

        live = []
        for r in recipients:
            pane, snap = r["tmux_pane"], snaps[r["node"]]
            # An id from an earlier tmux server now names some other pane.
            if snap is None or pane not in snap.live or self.stale(r, snap.epoch(r["tmux_pane"])) is not None:
                continue
            live.append(r)
            # Claude Code and Codex title their pane with the current topic.
            topic = tmux.title_summary(snap.title(pane) or "")
            if topic:
                db.record_summary(self.conn, r["user_id"], topic, "title")
            # Remember where the harness runs: resuming its session after
            # the pane is gone starts it there again.
            cwd = snap.cwd(pane)
            if cwd and cwd != r.get("cwd"):
                db.set_cwd(self.conn, r["user_id"], cwd)
        # All panes at once: one slow pane or node does not delay the rest.
        looks = await asyncio.gather(*(_look_safely(r, held[r["node"]]) for r in live))
        seen_on = {r["user_id"]: look for r, look in zip(live, looks)}
        observations = []
        for r in recipients:
            alive = r["user_id"] in seen_on
            colored, capture, seen, fallback_context, (level, pinned) = seen_on.get(
                r["user_id"], (None, None, None, None, (None, None)))
            # Keep the model label in step with what the harness shows,
            # whoever changed it (/model typed in the pane, a switch).
            if seen and seen != r.get("model"):
                db.record_observed_model(self.conn, r, seen)
            # The same for the reasoning effort. `pinned` None leaves the pin.
            if level and (level != r.get("effort")
                          or (pinned is not None and int(pinned) != r.get("effort_pinned"))):
                db.record_observed_effort(self.conn, r, level, pinned)
            observations.append(
                activity.Observation(r["user_id"], r.get("flavor"), alive, capture, colored, fallback_context)
            )
        now = time.time()
        notes = activity.step(self.registry, observations, now, self.interval, self.grace)
        for note in notes:
            db.record_message(
                self.conn,
                sender=note.user_id,
                recipient=OWNER,
                context="attention",
                content=f"needs attention: {note.detail}",
                status="delivered",
            )
        # Off the loop: these paste into a pane, which blocks (local tmux
        # subprocesses) or waits on this very loop (a remote node's send).
        alive = set(seen_on)
        await asyncio.to_thread(self.watch_panes, recipients, snaps, alive, now)
        await asyncio.to_thread(self.watch_held, recipients, alive, now)
        await asyncio.to_thread(self.nudge_supervisor, now, alive)

    def cleanup(self) -> dict:
        """Daily cleanup: old messages first, then images nothing needs."""
        now = time.time()
        messages = 0
        if self.message_days > 0:
            messages = db.delete_messages_before(self.conn, now - self.message_days * attachments.DAY)
        # Images carried only by the messages just deleted are now unreferenced
        # and, being older than the orphan grace, go in the same pass.
        images = attachments.sweep(
            self.attachments_root, db.attachment_last_used(self.conn), now, self.retention
        )
        attachments.sweep_thumbnails(self.attachments_root, now)
        if messages or images:
            log.info("cleanup removed %d message(s), %d image(s)", messages, len(images))
        return {"messages": messages, "images": images}

    async def cleanup_loop(self):
        while True:
            try:
                await asyncio.to_thread(self.cleanup)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("cleanup failed")
            await asyncio.sleep(attachments.DAY)

    async def idle_compact_loop(self):
        while True:
            # After the monitor has seen every pane at least twice.
            await asyncio.sleep(idle_compact.CHECK_EVERY)
            try:
                await asyncio.to_thread(self.idle_compactor.tick)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("idle compaction check failed")

    async def monitor_loop(self):
        while True:
            try:
                await self.monitor_tick()
            except asyncio.CancelledError:
                raise
            except Exception:
                # A failed tick is logged and skipped, never fatal to the loop.
                log.exception("monitor tick failed")
            await asyncio.sleep(self.interval)

    def require_owner(self, request: Request) -> None:
        if request.state.principal.kind != "owner":
            raise HTTPException(
                status_code=403,
                detail={"error": "owner only", "detail": "a node token cannot do this"},
            )

    def resolve_caller(
        self,
        node: nodes.Node, tmux_pane: str | None, agent_id: str | None, pane_verified: bool | None,
        pane_in_tree: bool | None = None, harness: str | None = None,
    ) -> tuple[Caller | None, str, str | None, tuple]:
        """Who is calling: (caller, how, why_not, (pane, label)).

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
            by_id = db.lookup_user_by_agent_id(self.conn, agent_id)
            if by_id:
                # Session ids are public (`buzz recipients` lists them), so
                # an id held on another machine is a refusal, never this caller.
                row = db.get_recipient(self.conn, by_id)
                if (row or {}).get("node") != node.name:
                    return None, "session", f"this session belongs to {by_id} on another node", (tmux_pane, None)
                by_id = Caller.of(by_id, row, session=agent_id)
                if not (pane_in_tree and tmux_pane):
                    return by_id, "session", None, (tmux_pane, None)
                # The caller runs inside its pane. If the session's agent is
                # live in another pane, this is a copy of that session
                # (`claude --resume` of a live agent): it is whoever holds
                # this pane, never the agent it copied.
                pane, label, server = self.pane_ref(tmux_pane, node, identifying=True)
                if not self.live_elsewhere(by_id, node.name, pane, server):
                    return by_id, "session", None, (pane, label)
                pane_user = self.caller_at(node, pane, server)
                return pane_user, "pane", None if pane_user else (
                    f"this session is {by_id}'s, which is live in another pane; run "
                    "`buzz register` here to register this pane as its own agent"
                ), (pane, label)
        if not tmux_pane:
            why = "this session is not registered" if agent_id else "no pane and no session id"
            return None, "session" if agent_id else "pane", f"{why}; run `buzz register` from the agent's pane", (None, None)
        if pane_verified is not True and rex.is_block(tmux_pane):
            # A Rex block is only an environment variable until the client has
            # seen the block's process among its own ancestors.
            return None, "session" if agent_id else "pane", (
                f"the caller is not verified to run inside Rex block {tmux_pane}; run this from "
                "the agent's own block"
            ), (tmux_pane, None)
        if pane_verified is False:
            # Refused before resolving: the pane isn't the caller's to vouch for.
            return None, "session" if agent_id else "pane", (
                f"the caller is not running inside pane {tmux_pane}"
                + (" and its session is not registered" if agent_id else " and sent no session id")
                + "; run this from the agent's own pane, or pass --pane"
            ), (tmux_pane, None)
        # Resolved once: on a remote node every resolve is a round trip.
        pane, label, server = self.pane_ref(tmux_pane, node, identifying=True)
        where = (pane, label)
        pane_user = self.caller_at(node, pane, server)
        if not agent_id:
            return pane_user, "pane", None if pane_user else "this pane is not registered", where
        if pane_user is None:
            return None, "session", "this session is not registered; run `buzz register`", where
        if not pane_verified:
            return None, "session", (
                f"this session is not registered, and the caller is not verified to be in pane "
                f"{tmux_pane} (held by {pane_user}); register from the agent's own pane, or pass --pane"
            ), where
        registration = db.get_recipient(self.conn, pane_user) or {}
        # Once the id is on the registration, the caller is this session in its lineage.
        adopted = Caller.of(pane_user, {**registration, "agent_id": agent_id} if registration else None)
        held = (registration.get("agent_id") or "").strip()
        same_harness = bool(harness) and harness.lower() == (registration.get("flavor") or "").lower()
        if held and held != agent_id and pane_in_tree and same_harness:
            if db.adopt_agent_id(self.conn, pane_user, agent_id, node=node.name, tmux_pane=pane,
                                 tmux_server=server, replacing=held):
                log.warning("moved %s from session %s to %s (same pane %s, harness %s)",
                         pane_user, held[:8], agent_id[:8], pane, harness)
                return adopted, "session", None, where
        if held and held != agent_id:
            return None, "session", (
                f"pane {tmux_pane} is registered to {pane_user} under a different session id. If this "
                f"is {pane_user}, run `buzz register` from this pane (without --name) to move "
                "its existing handle to this session; that is safe when this shell's TMUX_PANE is "
                f"{tmux_pane}. Otherwise register from your own pane"
            ), where
        if not db.adopt_agent_id(self.conn, pane_user, agent_id, node=node.name, tmux_pane=pane, tmux_server=server):
            # Lost a race, or the id is already someone else's: re-check.
            now = db.lookup_user_by_agent_id(self.conn, agent_id)
            current = db.get_recipient(self.conn, pane_user) or {}
            if (now != pane_user or current.get("node") != node.name
                    or current.get("tmux_pane") != pane or current.get("tmux_server") != server):
                return None, "session", (
                    f"could not record this session on {pane_user} (its registration changed); "
                    "retry, or run `buzz register`"
                ), where
            adopted = Caller.of(pane_user, current, session=agent_id)
        return adopted, "pane", None, where

    def caller_at(self, node: nodes.Node, pane: str, server: str | None) -> Caller | None:
        """The agent registered in this pane."""
        row = db.identity_at_pane(self.conn, node.name, pane, server)
        return Caller.of(row["user_id"], row) if row else None

    def caller(
        self,
        node: nodes.Node, tmux_pane: str | None, agent_id: str | None, pane_verified: bool | None,
        pane_in_tree: bool | None = None, harness: str | None = None,
    ) -> Caller:
        user_id, _, why_not, _ = self.resolve_caller(
            node, tmux_pane, agent_id, pane_verified, pane_in_tree, harness
        )
        if user_id is None:
            raise HTTPException(
                status_code=404,
                detail={"error": "sender not registered", "detail": why_not, "tmux_pane": tmux_pane},
            )
        return user_id

    def claimed_node(self, request: Request, node: str | None) -> nodes.Node:
        """The node a request says it is on, checked against who is asking.

        A node token may only speak for its own machine; the owner may name
        any node (the dashboard spawning on a laptop, say).
        """
        principal = request.state.principal
        if principal.kind == "node" and (node or self.fleet.local.name) != principal.node:
            raise HTTPException(
                status_code=403,
                detail={"error": "node mismatch", "claimed": node, "authenticated": principal.node},
            )
        return self.node_or_422(node)

    def watch_list(self, node_name: str) -> list[dict]:
        """The panes a node should capture every tick: its registered agents."""
        return [
            {"pane": r["tmux_pane"], "tmux_server": r.get("tmux_server")}
            for r in db.list_recipients(self.conn)
            if r.get("node") == node_name
        ]

    def refresh_watch(self, node_name: str) -> None:
        node = self.fleet.get(node_name)
        if isinstance(node, nodes.RemoteNode):
            node.set_watch(self.watch_list(node_name))

    def disconnect(self, name: str, reason: str) -> None:
        """Drop a node from the registry, fencing its connection if it has one."""
        with self.fleet_lock:
            node = self.fleet.get(name)
            if isinstance(node, nodes.RemoteNode):
                node.fence(reason)
            self.fleet.remove(name)

    def node_outdated(self, row: dict) -> bool:
        """Whether an enrolled machine runs, or last ran, other Buzz code than
        this hub. Takes the file hashes out of its db.list_nodes row: only the
        answer goes to the page. One that never connected is not out of date."""
        code = row.pop("code")
        return row["last_seen"] is not None and self.code.outdated(code)

    def agent_or_404(self, user_id: str) -> dict:
        recipient = db.get_recipient(self.conn, user_id)
        if recipient is None:
            raise HTTPException(status_code=404, detail={"error": "unknown agent"})
        return recipient

    def actor(self, request: Request, req: ActorFields) -> str:
        """Whose name a resulting message goes out in.

        No pane and no session means the dashboard, which only the owner
        reaches. Otherwise the agent is resolved like any caller (session id
        first, see resolve_caller). A node token with neither has no agent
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
        acting_node = self.claimed_node(request, req.node)
        actor, _, why_not, _ = self.resolve_caller(
            acting_node, req.tmux_pane, req.agent_id, req.pane_verified, req.pane_in_tree, req.harness
        )
        if actor is None:
            raise HTTPException(
                status_code=404,
                detail={"error": "acting agent is not registered", "detail": why_not, "tmux_pane": req.tmux_pane},
            )
        return actor

    def admin_actor(self, request: Request, req: ActorFields, target: str) -> str:
        """hub.actor, held to more for an admin command on another agent.

        A session id is public and a pane can be named by anyone, so an agent
        acting on another agent must run inside its own registered pane on
        the node its token is for: the CLI found that pane's process among
        its ancestors (pane_in_tree, never an explicit --pane). That is the
        client's word, so whoever holds a node's token can still forge it;
        it stops a background host or another pane from passing for the
        supervisor or a queen by naming its session. An agent acting on
        itself (`target`) is not held to it.
        """
        actor = self.actor(request, req)
        if actor in (OWNER, target):
            return actor
        if self.in_registered_pane(request, req, actor):
            return actor
        raise HTTPException(
            status_code=403,
            detail={"error": f"{actor} must run this from its own pane",
                    "detail": "an admin command on another agent is taken only from inside the "
                              "acting agent's registered pane, not a background host or --pane"},
        )

    def in_registered_pane(self, request, req, actor):
        if req.pane_in_tree is not True or not req.tmux_pane:
            return False
        row = db.get_recipient(self.conn, actor) or {}
        node = self.claimed_node(request, req.node)
        pane, _, server = self.pane_ref(req.tmux_pane, node)
        return (row.get("node"), row.get("tmux_pane"), row.get("tmux_server")) == (node.name, pane, server)

    def may_manage(self, actor: str, target: dict) -> str | None:
        """Why `actor` may run an admin command on agent `target`, or None.

        "owner"; "queen" when the actor is queen of the target's team; or
        "supervisor" when the actor holds the supervisor role. The role is
        read on every call, so a cleared supervisor loses it at once.
        """
        if actor == OWNER:
            return "owner"
        team = db.get_team(self.conn, target["team_id"]) if target.get("team_id") else None
        if team is not None and team.get("queen") == actor:
            return "queen"
        supervisor = db.get_supervisor(self.conn)
        if supervisor is not None and supervisor["user_id"] == actor:
            return "supervisor"
        return None

    def manager_or_403(self, actor: str, target: dict, action: str) -> str:
        """may_manage, or a 403 that says who may."""
        role = self.may_manage(actor, target)
        if role is None:
            raise HTTPException(
                status_code=403,
                detail={"error": f"{actor} may not {action} {target['user_id']}",
                        "detail": "only the owner, the agent's queen or the swarm supervisor can"},
            )
        return role

    def still_manages(self, actor: str, role: str, user_id: str) -> str | None:
        """Why `actor` no longer holds `role` over `user_id`, or None.

        Checked again right before the action: the supervisor may be cleared
        or replaced, or the target moved to another team, while the hub
        looked at the pane or waited for it.
        """
        if role in ("owner", "self"):
            return None
        target = db.get_recipient(self.conn, user_id)
        if target is None or self.may_manage(actor, target) != role:
            return f"{actor} is no longer {'the swarm supervisor' if role == 'supervisor' else 'its queen'}"
        return None

    def audit_supervisor(self, role: str, actor: str, target: dict, what: str) -> None:
        """Log an admin command the supervisor ran outside its own team, and
        tell the target's queen, unless the queen is the target itself.

        `what` names the action and the target: "switched vole to model opus".
        """
        if role != "supervisor":
            return
        user_id = target["user_id"]
        log.info("supervisor %s %s", actor, what)
        # The team as it is now: the target may have moved while the hub
        # looked at its pane, and the queen to tell is the current one.
        target = db.get_recipient(self.conn, user_id) or target
        team = db.get_team(self.conn, target["team_id"]) if target.get("team_id") else None
        queen = team.get("queen") if team else None
        if not queen or queen in (actor, user_id):
            return
        try:
            self.deliver_as(HUB, queen, f"Supervisor {actor} {what}.", "supervisor-admin")
        except HTTPException:
            log.warning("could not tell %s that supervisor %s %s", queen, actor, what)

    @staticmethod
    def _disconnected(name: str) -> HTTPException:
        """Only before the caller is identified and the write can start."""
        return HTTPException(
            status_code=503, headers={"Retry-After": "3"},
            detail={"code": "node_disconnected", "node": name,
                    "error": f"{name} is not connected at the moment",
                    "detail": "try again when it reconnects"},
        )

    def node_or_422(self, name: str | None) -> nodes.Node:
        """The node a request says its pane is on; the server's own when unsaid."""
        node = self.fleet.get(name)
        if node is None:
            # Only this pre-write refusal is safe for a CLI write to retry.
            if name and db.node_enrolled(self.conn, name):
                raise self._disconnected(name)
            raise HTTPException(
                status_code=422,
                detail={"error": "unknown node", "node": name, "known": self.fleet.names()},
            )
        return node

    def node_of(self, r: dict) -> nodes.Node | None:
        """The node holding a registered agent's pane, or None if unreachable."""
        return self.fleet.get(r.get("node"))

    def remember_snapshot(self, node: nodes.Node, snap: nodes.PaneSnapshot) -> None:
        self.recent_snapshots[node.name] = (node, snap, time.monotonic())

    def try_snapshot(self, node: nodes.Node | None, fresh: bool = False) -> nodes.PaneSnapshot | None:
        """A node's snapshot, or None when it is absent or cannot observe
        its tmux right now. None means nothing is known, not nothing there.

        One look per node per request: a write request takes one fresh
        snapshot and reuses it; a read uses the monitor's recent one when
        there is one. The node object must match, so a reconnected node is
        looked at again. `fresh` looks again even so, for a request that
        waited (for a pane lock) after its first look.
        """
        if node is None:
            return None
        scope = _request_snapshots.get()
        if scope is not None and not fresh:
            held = scope.taken.get(node.name)
            if held is not None and held[0] is node:
                return held[1]
            if scope.read_only and self.snapshot_max_age > 0:
                recent = self.recent_snapshots.get(node.name)
                if recent is not None and recent[0] is node and time.monotonic() - recent[2] <= self.snapshot_max_age:
                    scope.taken[node.name] = (node, recent[1])
                    return recent[1]
        try:
            snap = node.snapshot()
        except nodes.Unavailable as e:
            log.warning("node %s could not be observed: %s", node.name, e)
            snap = None
        if snap is not None:
            self.remember_snapshot(node, snap)
        if scope is not None:
            scope.taken[node.name] = (node, snap)
        return snap

    def pane_ref(self, target: str, node: nodes.Node, *, identifying: bool = False) -> tuple[str, str, str | None]:
        """(pane id, session:window.pane label, tmux server) for a pane target.

        Clients send either form; both are resolved to the pane's id now, while
        the positional one still means what the client meant. Without tmux the
        target is kept as given, tied to no server.
        """
        try:
            resolved = node.resolve(target)
        except nodes.Unavailable as e:
            if identifying and isinstance(e, nodes.ResolveInterrupted):
                raise self._disconnected(node.name) from e
            raise HTTPException(status_code=503, detail={"error": str(e), "retry": True}) from e
        if resolved is None:
            return target, target, None
        # The server id travels with the pane from the node's own look, never
        # from an observation cached earlier.
        return resolved.pane, resolved.label, resolved.tmux_server

    def offline(
        self,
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
        if not snap.known(r["tmux_pane"]):
            return f"recipient offline: node {r['node']} cannot observe Rex right now ({snap.rex_unavailable})"
        return tmux.offline_reason(
            r["tmux_pane"], snap.existing, snap.live, stale=self.stale(r, snap.epoch(r["tmux_pane"]))
        )

    def stale(self, r: dict, server: str | None) -> str | None:
        """Why a row's pane id no longer identifies its pane, or None."""
        if server is None:
            return None  # no tmux to compare against
        bound = r.get("tmux_server")
        if bound is not None and bound != server:
            return "its pane is from an earlier tmux session"
        if bound is None and r["tmux_pane"].startswith("%"):
            return "its pane id was never tied to a tmux session"
        return None

    def annotated_recipients(self) -> list[dict]:
        rows = db.list_recipients(self.conn)
        held = {name: self.fleet.get(name) for name in {r["node"] for r in rows}}
        snaps = {name: self.try_snapshot(node) for name, node in held.items()}
        for r in rows:
            snap = snaps[r["node"]]
            # Only an observed node can confirm a pane is gone or a shell.
            r["observed"] = snap is not None and snap.known(r["tmux_pane"])
            r["offline_reason"] = self.offline(r, held[r["node"]], snap)
            r["alive"] = r["offline_reason"] is None
            # Show where the pane is right now; fall back to where it last was.
            if r["alive"] and snap.label(r["tmux_pane"]):
                r["pane_label"] = snap.label(r["tmux_pane"])
            r["pane_label"] = r.get("pane_label") or r["tmux_pane"]
        return rows

    def is_alive(self, user_id: str) -> bool:
        """Whether the agent may be running: alive, or in a Rex block while
        Rex can't be observed (it may well still run there)."""
        return any(
            r["user_id"] == user_id and (r["alive"] or (not r["observed"] and rex.is_block(r["tmux_pane"])))
            for r in self.annotated_recipients()
        )

    def live_elsewhere(self, user_id: str, node_name: str, pane: str, server: str | None) -> bool:
        """True when `user_id` is registered on another pane that is still live.

        A session id is then not proof of identity: `claude --resume` or
        `--continue` in a second pane runs a live agent's session there too,
        and the copy must not take that agent's record.
        """
        row = db.get_recipient(self.conn, user_id) or {}
        here = (node_name, pane, server)
        if (row.get("node"), row.get("tmux_pane"), row.get("tmux_server")) == here:
            return False
        return self.is_alive(user_id)

    def find_team(self, ref: str, among: list[int] | None = None) -> dict:
        """A team by name (case-insensitive) or id; 404 or 409 otherwise.
        `among`: only these ids, so a refusal says nothing about any other."""
        teams = [t for t in db.list_teams(self.conn) if among is None or t["id"] in among]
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

    def deliver_as(
        self,
        sender: str,
        recipient_id: str,
        content: str,
        context: str | None,
        files: list[str] | None = None,
        client_id: str | None = None,
        reply_original: dict | None = None,
        owner_reply_reminder: bool = True,
        owner_seen: int | None = None,
    ):
        """Deliver a message in `sender`'s name to an agent's pane.

        The owner's dashboard sends as `owner`; a task assigned by an agent
        arrives from that agent, so a node token can never sign as the human.
        """
        files = files or []
        recipient = db.get_recipient(self.conn, recipient_id)
        reply_to = reply_original["id"] if reply_original else None
        try:
            if recipient is None:
                self.missing_recipient(sender, recipient_id, context, content, files, reply_to, client_id, owner_seen)
            mid, status, err = self.enqueue(sender, recipient, context, content, files, client_id, reply_original,
                                            owner_reply_reminder=owner_reply_reminder, owner_seen=owner_seen)
        except Replayed as earlier:
            mid, status, err = self.replayed(earlier.existing)
        except db.WithdrawnMessage:
            mid, status, err = None, "cancelled", db.held.CANCELLED
        return {
            "ok": status == "delivered", "status": status,
            "message_id": mid, "delivery_error": err,
        }

    def missing_recipient(self, sender, recipient, context, content, files=None, reply_to=None, client_id=None, owner_seen=None):
        detail = {"error": "recipient not registered", "recipient": recipient}
        # A stale address must not create history on a name we just freed.
        if not db.was_retired(self.conn, recipient) and not db.is_retired(self.conn, archive_id=recipient):
            detail["message_id"] = self.record_refusal(sender, recipient, context, content, files, reply_to,
                                                       client_id, detail["error"], owner_seen)
        raise HTTPException(status_code=404, detail=detail)

    def record_refusal(self, sender, recipient, context, content, files, reply_to, client_id, reason, owner_seen=None) -> int:
        """Record a message that could not be delivered, under its client id.

        A concurrent attempt may have recorded the same client id in the
        meantime; then that attempt is reported (Replayed) instead.
        """
        try:
            return db.record_message(
                self.conn, sender, recipient, context, content, status="failed",
                delivery_error=reason, attachments=files, reply_to=reply_to, client_id=client_id, owner_seen=owner_seen,
            )
        except db.DuplicateMessage as dup:
            self.require_same(dup.existing, recipient, content, context, files, reply_to)
            raise Replayed(dup.existing) from None

    def same_message(self, row: dict, recipient: str, content: str, context, files, reply_to) -> bool:
        """Whether a request repeats the stored message `row` (same client id).

        The recipient is compared with the handle the first request named,
        stored as it was: a rename or retirement moves the row's `recipient`
        but not that. Rows from before it was stored use `recipient`.
        """
        same_recipient = (row.get("requested_recipient") or row["recipient"]) == recipient
        return (same_recipient and row["content"] == content
                and (row.get("context") or None) == (context or None)
                and list(row.get("attachments") or []) == list(files or [])
                and row.get("reply_to") == reply_to)

    def require_same(self, row: dict, recipient: str, content: str, context, files, reply_to) -> None:
        """Refuse, for good, a client id reused for a different message."""
        if not self.same_message(row, recipient, content, context, files, reply_to):
            raise HTTPException(status_code=422, detail={
                "error": "this client id was already used for a different message",
                "message_id": row["id"]})

    def redeliver(self, failed: dict) -> dict:
        """Queue a failed message again, in its own row and under its own id.

        A retry with the same client id reaches here. The stored message is
        what gets sent, so the history keeps one row per message whatever
        the number of attempts. Its id keeps its place in the agent's queue.
        If another retry got there first, its outcome is reported instead.
        """
        mid = failed["id"]
        current = db.get_recipient(self.conn, failed["recipient"])
        if current is None:
            raise HTTPException(status_code=404, detail={
                "error": "recipient not registered", "recipient": failed["recipient"], "message_id": mid})
        if failed.get("lineage") != current.get("lineage"):
            # Sent to an earlier agent under this handle: a retry must not
            # hand it to this one. Sending it anew is the owner's choice.
            raise HTTPException(status_code=422, detail={"error": failed["delivery_error"], "message_id": mid})
        if db.held.hold_failed(self.conn, mid, HELD_QUEUED, current.get("lineage")):
            self.drain(failed["recipient"], until=mid)
        mid, status, err = self.replayed(db.get_message(self.conn, mid))
        return {"ok": status == "delivered", "status": status, "message_id": mid, "delivery_error": err}

    def withdrawn(self, message_id: int) -> dict:
        """A message after db.held.cancel. If the hub was typing it, wait a
        while for how that ended: only then is it known whether the agent has it."""
        deadline = time.monotonic() + CANCEL_WAIT_SECONDS
        while (m := db.get_message(self.conn, message_id))["status"] == "pending" and time.monotonic() < deadline:
            time.sleep(0.05)
        return m

    def replayed(self, m: dict) -> tuple[int, str, str | None]:
        """An earlier attempt's (id, status, error), for a repeated client id."""
        if m["status"] == "pending":
            # Not unknown: the attempt is still running, and the message is
            # held again if nothing is typed.
            return m["id"], "pending", "the hub is delivering this message now"
        if m["status"] == "held":
            return m["id"], "held", m.get("held_reason") or HELD_QUEUED
        return m["id"], m["status"], m.get("delivery_error")

    def board_lock(self, user_id):
        with self.board_delivery_lock:
            lock = self.board_delivery_locks.get(user_id)
            if lock is None:
                lock = threading.Lock()
                self.board_delivery_locks[user_id] = lock
            return lock

    @staticmethod
    def same_agent(current: dict | None, row: dict) -> bool:
        return current is not None and all(
            current[key] == row[key] for key in ("node", "tmux_pane", "tmux_server", "agent_id"))

    @contextlib.contextmanager
    def transition(self, user_id: str):
        """The one fence for all that starts, replaces, stops or removes an
        agent: one at a time, with nothing typed into its pane and its
        messages held until the block ends. Raises Busy instead of waiting
        for another one. Read the agent's row inside the block.

        It ends once the outcome is recorded, not when a launched harness
        has registered: from there the launch record holds the messages.
        """
        # In-flight typing first (lock order: pane lock, then restart_lock, as in drain and type_into).
        pane_lock = self.pane_lock(user_id)
        if not pane_lock.acquire(timeout=model_switch.PANE_HOLD_SECONDS):
            raise Busy(f"something else is typing into {user_id}'s pane; try again")
        try:
            with self.restart_lock:
                if user_id in self.restarting:
                    raise Busy(f"{TRANSITION.format(user_id)}; try again when it ends")
                if user_id in self.pressing:
                    raise Busy(f"the dashboard is typing into {user_id}'s pane; try again")
                self.restarting.add(user_id)
        finally:
            pane_lock.release()
        try:
            yield
        finally:
            with self.restart_lock:
                self.restarting.discard(user_id)
            self.wake_drain(user_id)

    def snapshot_since(self, node: nodes.Node | None, row: dict,
                       looks: "Looks | None" = None) -> nodes.PaneSnapshot | None:
        """A look at the agent's machine from after the agent's last launch
        and registration, so a pane missing from it is gone. None: nothing
        is known. The latest report of a remote node can be older than that,
        whenever it arrived; a newer one takes a few seconds, so a request
        for many agents keeps its `looks` for those that did not change since."""
        if node is None or node is self.fleet.local:
            return self.try_snapshot(node, fresh=True)
        launch = db.held.launch(self.conn, row["user_id"])
        since = max(row["registered_at"], (launch or {}).get("registered_at") or 0)
        if launch and launch["state"] == "launching":
            since = math.inf  # when it started, if it did, is not known
        looks = {} if looks is None else looks
        held = looks.get(node.name)
        if held and held[0] is node and held[1] > since:
            return held[2]
        asked = time.time()
        try:
            snap = node.snapshot_from_now(row["tmux_pane"])
        except nodes.Unavailable:
            return None
        looks[node.name] = (node, asked, snap)
        return snap

    def launch_may_run(self, user_id: str, node: nodes.Node, snap: nodes.PaneSnapshot | None) -> str | None:
        """Why a second copy of the agent may not be started: its last
        restart, switch or resume never registered, and may still run. None
        only with proof that it is over: its pane is gone, or (on this
        machine) the pane has gone back to a plain shell. Time is no proof.
        `snap` is a snapshot_since of the agent's `node`.
        """
        launch = db.held.launch(self.conn, user_id)
        if launch is None or launch["state"] != "launching":
            return None
        kind, pane, where = launch["kind"], launch["tmux_pane"], launch["node"] or "its machine"
        may_run = f"the last {kind} of {user_id} never registered and may still run"
        if pane == db.held.NEW_PANE:
            return (f"{may_run} in a new window on {where}: that machine did not say whether it opened one. If there "
                    f"is none, start the session by hand and run `buzz restart {user_id} --apply`")
        if snap is None or launch["node"] != node.name or not snap.known(pane):
            return f"{may_run}: {where} cannot be observed right now"
        server = snap.epoch(pane)
        if launch["tmux_server"] and (pane not in snap.existing or (server and server != launch["tmux_server"])):
            return None
        # These are typed into a shell, so there the pane says nothing.
        if node is self.fleet.local and kind not in ("resume", "restore") and launch["respawned"] == 1 \
                and occupant.launch_ended(pane, launch["token"]):
            return None
        return f"{may_run} in pane {pane} on {where}. Close that pane, or wait until it registers, then try again"

    def pending_launch(self, user_id: str) -> str | None:
        """Why automatic input must wait: a restart or switch whose new
        harness has not registered yet. None otherwise."""
        launch = db.held.launch(self.conn, user_id)
        if launch and launch["state"] == "launching":
            return f"{user_id} has not registered since its {launch['kind']}; nothing was typed"
        return None

    def type_into(self, recipient: dict, node: nodes.Node, send: Callable[[], nodes.Result],
                  check: Callable[[], str | None] | None = None, *, by_owner: bool = False) -> nodes.Result:
        """Run `send` (a key press or typed text) on the agent's pane, fenced
        against other input to the pane and against a restart or switch.

        The request was checked against the row read when it came in (a key
        is allowed for that row's harness). The pane lock can take a while
        to get, and the agent may have re-registered or switched harness
        meanwhile, or its harness may have exited to a shell, so the pane
        and the row are checked again once the lock is held. `check` runs
        last, under the lock, and refuses with its reason. Input that is
        not the owner's own (`by_owner`) also waits for a restarted or
        switched agent to register.
        """
        user_id = recipient["user_id"]
        # Messages and model switches type into the pane under this lock.
        pane_lock = self.pane_lock(user_id)
        if not pane_lock.acquire(timeout=model_switch.PANE_HOLD_SECONDS):
            raise HTTPException(status_code=409, detail={
                "error": f"something else is typing into {user_id}'s pane; try again"})
        try:
            if reason := self.offline(recipient, node, self.try_snapshot(node, fresh=True)):
                raise HTTPException(status_code=409, detail={"error": reason})
            with self.restart_lock:
                if user_id in self.restarting:
                    raise HTTPException(status_code=409, detail={
                        "error": f"{TRANSITION.format(user_id)}; try again when it ends"})
                current = db.get_recipient(self.conn, user_id)
                if not self.same_agent(current, recipient) or current["registered_at"] != recipient["registered_at"] \
                        or current["flavor"] != recipient["flavor"]:
                    raise HTTPException(status_code=409, detail={
                        "error": f"{user_id}'s registration changed; reload the page and try again"})
                self.pressing.add(user_id)
            try:
                if by_owner:
                    self.unblock.owner_input(recipient)
                if not by_owner and (reason := self.pending_launch(user_id)):
                    raise HTTPException(status_code=409, detail={"error": reason})
                if check and (reason := check()):
                    raise HTTPException(status_code=409, detail={"error": reason})
                return send()
            finally:
                with self.restart_lock:
                    self.pressing.discard(user_id)
        finally:
            pane_lock.release()

    @contextlib.contextmanager
    def input_paused(self, *user_ids: str):
        """Hold these agents' pane locks (in a fixed order): no input goes
        into their panes until the block ends."""
        taken = []
        try:
            for user_id in sorted(set(user_ids)):
                lock = self.pane_lock(user_id)
                if not lock.acquire(timeout=model_switch.PANE_HOLD_SECONDS):
                    raise HTTPException(status_code=409, detail={
                        "error": f"something is typing into {user_id}'s pane; register again in a moment"})
                taken.append(lock)
            yield
        finally:
            for lock in reversed(taken):
                lock.release()

    def pane_lock(self, user_id: str) -> threading.Lock:
        with self.pane_locks_lock:
            return self.pane_locks.setdefault(user_id, threading.Lock())

    def enqueue(
        self,
        sender: str,
        recipient: dict,
        context: str | None,
        content: str,
        files: list[str] | None = None,
        client_id: str | None = None,
        reply_original: dict | None = None,
        owner_reply_reminder: bool = True,
        owner_seen: int | None = None,
        asks: str | None = None,
    ) -> tuple[int, str, str | None]:
        """Store a message as held, then deliver the agent's queue up to it.

        Every message to an agent goes through its queue, so a newer one
        never passes an older one that is still held. The row is stored
        before anything reaches the pane: a message that cannot be typed now
        stays held and the hub delivers it once the agent is ready. A client
        id seen before returns that message as it stands, never a second paste.
        """
        files = files or []
        reply_to = reply_original["id"] if reply_original else None
        # The owner and the hub are no registered agent, and have neither.
        lineage, session = (sender.lineage, sender.session) if isinstance(sender, Caller) else (None, None)
        try:
            mid = db.record_message(
                self.conn, sender, recipient["user_id"], context, content, status="held",
                delivery_error=HELD_QUEUED, attachments=files, client_id=client_id, reply_to=reply_to,
                reminder=owner_reply_reminder, owner_seen=owner_seen,
                lineage=(db.get_recipient(self.conn, recipient["user_id"]) or recipient).get("lineage"),
                sender_lineage=lineage, sender_session=session, asks=asks,
            )
        except db.DuplicateMessage as dup:
            self.require_same(dup.existing, recipient["user_id"], content, context, files, reply_to)
            return self.replayed(dup.existing)
        self.drain(recipient["user_id"], until=mid)
        m = db.get_message(self.conn, mid)
        return mid, m["status"], m.get("delivery_error")

    def wake_drain(self, *user_ids: str) -> None:
        """Ask the drainer thread to look at these agents' queues soon."""
        with self.drain_lock:
            self.drain_wanted.update(user_ids)
        self.drain_event.set()

    def drain_loop(self) -> None:
        """The drainer thread: delivers held messages outside any request,
        registration or monitor tick, so a slow pane stalls none of them."""
        while not self.drain_stop.is_set():
            self.drain_event.wait(self.drain_interval)
            self.drain_event.clear()
            with self.drain_lock:
                wanted, self.drain_wanted = self.drain_wanted, set()
            try:
                agents = sorted(wanted | set(db.held.held_recipients(self.conn)) | db.held.first_pending(self.conn)
                                | db.held.unregistered_agys(self.conn))
            except Exception:  # noqa: BLE001 - the thread must outlive one bad pass
                log.exception("looking for held messages failed")
                continue
            for user_id in agents:
                try:
                    self.drain(user_id, wait=0.5)
                except Exception:  # noqa: BLE001 - nor may one agent stop the round for those after it
                    log.exception("draining the held messages of %s failed", user_id)

    def drain(self, user_id: str, until: int | None = None, wait: float | None = None) -> None:
        """Deliver the agent's held messages, oldest first, while it is ready.

        Runs under the agent's pane lock, the fence every input to its pane
        and every restart or switch takes, held from the last check through
        the paste, the submit and recording the outcome. Stops at the first
        message that cannot go in yet, with the reason on every held row,
        and after `until` (a sender waiting on its own message).
        """
        try:
            self._register_agy(user_id)
        except Exception:  # noqa: BLE001 - its messages can still go as they do without it
            log.exception("looking for the conversation of %s failed", user_id)
        lock = self.pane_lock(user_id)
        if not lock.acquire(timeout=model_switch.PANE_HOLD_SECONDS if wait is None else wait):
            db.held.note_reason(self.conn, user_id, "held: another input to its pane is still going on")
            return
        try:
            try:
                self._hand_over(user_id)
            except Exception:  # noqa: BLE001 - a sender's own drain comes here too, and its message is stored
                log.exception("giving %s its conversation failed", user_id)
            while (head := db.held.head(self.conn, user_id)) is not None:
                current = db.get_recipient(self.conn, user_id)
                if current is None:
                    reason = "the agent is no longer registered"
                    self.wake_drain(*db.held.fail_held(
                        self.conn, user_id, reason, self.failure_notices(reason, until)))
                    return
                if head.get("lineage") != current.get("lineage"):
                    where = f"{current.get('node') or 'this machine'} {current.get('pane_label') or current['tmux_pane']}"
                    reason = (f"{user_id} is now another agent ({current.get('flavor') or 'harness'} in {where}), "
                              "registered without a restart or switch; send it again if it still applies")
                    self.wake_drain(*db.held.fail_other_lineages(
                        self.conn, user_id, current.get("lineage"), reason, self.failure_notices(
                            "another agent has that name now; send it again if it still applies", until)))
                    continue
                if service_credentials.is_service(head["sender"]) and not services.may_reach(
                        self.conn, head["sender"].removeprefix(service_credentials.HANDLE_PREFIX), user_id):
                    db.held.fail_one(self.conn, head["id"], "not delivered: the owner removed the service's "
                                     "permission, or this agent is no longer the team's queen")
                    continue
                ready = self.release(current)
                if ready.blocker:
                    db.held.note_reason(self.conn, user_id, f"held: {ready.blocker}")
                    return
                # Only the message and the registration just checked: a
                # registration or launch that changed since is checked again.
                # An agy resume's one early message is taken with the claim.
                row = db.held.claim_head(self.conn, user_id, head["id"], current, ready.launch,
                                         resume_token=ready.resume_token)
                if row is None:
                    continue
                status, err = self.type_message(ready.node, current, row, ready.expect_argv)
                if status == "failed":
                    # The node proved nothing was typed: back to its place.
                    if ready.resume_token is not None:
                        db.held.give_back_resume_exception(self.conn, ready.resume_token)
                    db.held.hold_again(self.conn, row["id"], f"held: {err}")
                    # The pane is the reason, so it is the reason for them all.
                    db.held.note_reason(self.conn, user_id, f"held: {err}")
                    return
                if status == "cancelled":
                    if ready.resume_token is not None:
                        db.held.give_back_resume_exception(self.conn, ready.resume_token)
                    if row["id"] == until:
                        return
                    continue
                db.set_message_status(self.conn, row["id"], status, err)
                if row["id"] == until or ready.resume_token is not None or head["id"] == until:
                    return
        finally:
            lock.release()

    def failure_notices(self, reason: str, until: int | None) -> Callable[[list[dict]], list[dict]]:
        """What to store when held messages to one agent fail together: one
        notice from the hub to each agent that sent any of them.

        `reason` is a fixed sentence: nothing an agent set about itself (its
        pane's name, its harness) goes out in the hub's name.

        The owner gets none: the chat shows the failure on the message. The
        sender of `until` has the failure in the answer to its send. (If the
        drainer fails that message just before the send's own drain, the
        sender gets both. Rare, and better than a failure nobody reports.)
        The hub is no registered agent, so a notice that fails makes no
        other one.

        Only the agent that sent it is told, not another one that has its
        handle now. The same lineage or the same session shows it: an agent
        that came back in another pane without a launch by Buzz has a new
        lineage, and one that Buzz switched a new session. A
        message without both (stored before they were, or sent while the
        handle changed) proves nothing: no notice beats one that tells the
        wrong agent to send again.

        Each notice waits in its agent's queue like any message; the drainer
        types it, never this drain, which holds the recipient's pane lock.
        """
        def tell(failed: list[dict]) -> list[dict]:
            agents = {sender: db.get_recipient(self.conn, sender) for sender in {m["sender"] for m in failed}}

            def sent_by_the_agent_there(m: dict) -> bool:
                agent = agents[m["sender"]]
                if agent is None:
                    return False
                lineage, session = m["sender_lineage"], m["sender_session"]
                if not lineage and not session:
                    return False
                # An agent registered before lineages were stored has none
                # until its handle passes on, so None matches None here.
                return lineage == agent["lineage"] or (bool(session) and session == agent["agent_id"])

            waiting = [m for m in failed if m["id"] != until and sent_by_the_agent_there(m)]
            return [{"sender": HUB, "recipient": sender, "context": undelivered.CONTEXT, "content": text,
                     "status": "held", "delivery_error": HELD_QUEUED, "lineage": agents[sender]["lineage"]}
                    for sender, text in undelivered.notices(waiting, reason).items()]
        return tell

    def _register_agy(self, user_id: str) -> None:
        """Register an agy that Buzz launched and that did not do it itself: its
        start hook may not be installed, and does not run for a conversation
        that is opened again or copied. The token says which process it is,
        and the lock it holds says which conversation (agy_session).

        Where Buzz did not name the conversation, the owner may have opened
        another one in it. So its log must also hold what this switch gave it.
        """
        with self.restart_lock:
            if user_id in self.restarting:
                return
        launch, current = db.held.launch(self.conn, user_id), db.get_recipient(self.conn, user_id)
        if (launch is None or launch["state"] != "launching" or launch["flavor"] != "agy" or not launch["respawned"]
                or launch["tmux_pane"] == db.held.NEW_PANE or current is None or current.get("node") != launch["node"]
                or self.pane_lock(user_id).locked()):
            return
        expected, first, given = launch["expected_session"], launch["first"], ()
        if not expected:
            if not first or first["state"] not in ("typed", "typing"):  # "typing": the hub stopped meanwhile
                return
            given = first["plan"], first["which"]
        node = self.node_of(current)
        if self.offline(current, node, self.try_snapshot(node, fresh=True)) or not node.names_agy_session():
            return
        try:
            said = node.agy_session(launch["tmux_pane"], launch["token"], *given)
            if expected and said.session != expected:
                why = f"its agy has the conversation {said.session} open, not {expected}"
            elif given and said.found not in ("whole", "cut"):
                why = f"its agy has the conversation {said.session} open, and what Buzz gave it is not in there"
            else:
                self.register_launched(launch, user_id, said)
                log.info("%s is registered: its agy has the conversation %s open", user_id, said.session)
                self.unproven.pop(user_id, None)
                return
        except nodes.Unavailable as error:
            why = str(error)
        except HTTPException as error:
            why = error.detail["error"] if isinstance(error.detail, dict) else str(error.detail)
        token, before, since = self.unproven.get(user_id, ("", "", 0.0))
        if (token, before) != (launch["token"], why):
            self.unproven[user_id] = launch["token"], why, time.time()
        elif time.time() - since >= self.FIRST_LOG_WAIT:  # agy needs a moment to start
            self.unproven[user_id] = launch["token"], why, math.inf
            log.warning("%s did not register after its %s, and Buzz cannot do it: %s", user_id, launch["kind"], why)

    # How long agy's log may take to show the first message.
    FIRST_LOG_WAIT = 60.0

    def _hand_over(self, user_id: str) -> None:
        """Give an agy that a switch started its conversation, one step per
        call: type it, then look for it in agy's log, and if it did not arrive
        whole, type the prompt that names its files. Under the pane lock.
        """
        with self.restart_lock:
            if user_id in self.restarting:
                return
        launch, current = db.held.launch(self.conn, user_id), db.get_recipient(self.conn, user_id)
        first = launch and launch["first"]
        if not first or first["state"] == "done" or current is None:
            return

        def note(said: str | None, **changes) -> None:
            db.held.set_first(self.conn, launch["token"], first, note=said, **changes)

        node = self.node_of(current)
        if reason := self.offline(current, node, self.try_snapshot(node, fresh=True)):
            return note(reason)
        if not node.gives_first_message():
            return note(f"node {node.name} runs an older Buzz that cannot give it; update Buzz there")
        where = nodes.new_op_id(), launch["tmux_pane"], launch["tmux_server"], launch["token"]
        if first["state"] == "waiting":
            note(first["note"], state="typing")
            sent = node.first_give(*where, first["plan"], first["which"])
            if sent.status == "failed":
                return note(sent.error)
            return note(sent.error, state="typed", proven=sent.ok, at=time.time())
        # "typing" here is from a hub that stopped before it knew: never typed again without a look.
        # Unless Buzz named its conversation, it waits for that, also when the agent's row names a session already.
        if launch["state"] != "registered" and not launch["expected_session"]:
            return
        why = "it is not in agy's log"
        try:
            if not current.get("agent_id"):
                raise nodes.Unavailable("agy did not name its session")
            found = node.first_check(launch["tmux_pane"], current["agent_id"], first["plan"], first["which"])
        except nodes.Unavailable as error:
            found, why = "unseen", str(error)
        if found == "whole":
            log.info("%s has its conversation (%s)", user_id, first["which"])
            if first["which"] == "files":
                return note(first["why"], state="done")
            db.held.set_first(self.conn, launch["token"], None)
        elif found != "cut" and time.time() - max(first["at"], launch["registered_at"] or 0) < self.FIRST_LOG_WAIT:
            return
        elif first["which"] == "message" and (found != "unseen" or not first.get("proven")):
            why = "agy cut the first message" if found == "cut" else f"Buzz cannot see that the first message arrived ({why})"
            log.warning("%s: %s; it gets its files", user_id, why)
            why += "; it is told to read files with the conversation instead"
            note(None, which="files", state="waiting", why=why)
        else:
            # Its messages must not wait for ever.
            log.warning("%s: no proof that it has its conversation (%s)", user_id, why)
            note(f"Buzz cannot see that it has the conversation from before the switch ({why}): ask it", state="done")

    def conversation_waits(self, launch: dict | None) -> str | None:
        """Why agy does not have its conversation yet, or None."""
        first = launch and launch["first"]
        return self.conversation_note(first) if first and first["state"] != "done" else None

    def conversation_note(self, first: dict | None) -> str | None:
        """What the agent's page says about its conversation, or None."""
        if not first or first["state"] == "done":
            return first and first["note"]
        state = {"waiting": "the conversation is not handed over yet",
                 "typing": "Buzz does not know whether the conversation was handed over",
                 "typed": "the conversation was typed, and Buzz looks for it in agy's log"}[first["state"]]
        return "; ".join(filter(None, [first.get("why"), state + (f": {first['note']}" if first["note"] else "")]))

    def release(self, current: dict) -> "Release":
        """Whether held messages may go to this agent now, and through which node.

        After a restart or switch only a registration from the launched
        pane releases them (db.held.launch_registered), not the time spent
        waiting or a live pane. The one exception: an agy session resumed in
        the same pane may get one message once the node sees the resume
        command in front, since agy may take the lock that
        proves its session (_register_agy) only on its first turn.
        """
        user_id = current["user_id"]
        with self.restart_lock:
            if user_id in self.restarting:
                return Release(f"{user_id} is being started, replaced or stopped")
        launch = db.held.launch(self.conn, user_id)
        expect_argv, resume_token = None, None
        if launch and launch["state"] == "registered" and (why := self.conversation_waits(launch)):
            return Release(why)
        if launch and launch["state"] == "launching":
            same_pane = (launch["node"], launch["tmux_pane"], launch["tmux_server"]) == (
                current.get("node"), current["tmux_pane"], current.get("tmux_server"))
            if (launch["flavor"] == "agy" and launch["expected_argv"]
                    and launch["respawned"] == 1 and not launch["resume_used"] and same_pane
                    and current.get("flavor") == "agy" and not self.conversation_waits(launch)):
                expect_argv, resume_token = launch["expected_argv"], launch["token"]
            else:
                # Some harnesses register only at their first turn, and these messages would start it.
                pane = "its pane" if launch["tmux_pane"] == db.held.NEW_PANE else f"pane {launch['tmux_pane']}"
                why = db.held.missing_token(launch) or (
                    f"if it runs in {pane}, type any prompt there, or run `buzz register` from inside it")
                source = db.held.ways_back(self.conn).get(user_id) if launch["kind"] == "switch" else None
                if given := self.conversation_waits(launch):
                    why = given  # its first turn would start without the conversation
                return Release(f"waiting for {user_id} to register after its {launch['kind']}; {why}. " + (
                    f"If it never comes up, `buzz resume {user_id} --source` starts {source['flavor']} again" if source
                    else f"If they still wait then, run `buzz restart {user_id} --apply`"))
        node = self.node_of(current)
        if reason := self.offline(current, node, self.try_snapshot(node, fresh=True)):
            return Release(reason)
        if err := self.blocking_prompt_error(node, current):
            return Release(err)
        return Release(None, node, expect_argv, resume_token, launch)

    def type_message(self, node: nodes.Node, recipient: dict, row: dict,
                     expect_argv: list[str] | None = None) -> tuple[str, str | None]:
        """Type one claimed message into the agent's pane: (status, error).

        "failed" means the node proved nothing was typed; "cancelled", that
        the owner withdrew it before anything was. Each attempt has its own operation id; a node answers a repeated one with its old result.
        """
        user_id, sender = recipient["user_id"], row["sender"]
        reply_note = ""
        if row.get("reply_to") and (original := db.get_message(self.conn, row["reply_to"])):
            reply_note = (f'(in reply to message {original["id"]} from {original["sender"]}: "{snippet(original["content"], 60)}"; '
                          f'buzz messages --id {original["id"]} shows all of it)\n\n')
        reminder = row.get("reminder") != 0 and sender == OWNER and db.owner_reply_reminder_due(
            self.conn, user_id, since=recipient["registered_at"],
            now=time.time(), idle_seconds=OWNER_REPLY_IDLE_SECONDS,
        )
        team_id = recipient.get("team_id")
        with self.board_lock(user_id) if team_id is not None else contextlib.nullcontext():
            hint = None
            if team_id is not None:
                try:
                    hint = boards.hint(self.conn, team_id, user_id)
                except sqlite3.Error:
                    log.exception("could not read board hint for %s", user_id)
            suffix = "\n\n" + hint[1] if hint else ""
            if db.questions.for_owner(self.conn, row["id"]):
                suffix = (f"\n\n(Buzz gives you this question for the owner. Answer {sender}, or ask the "
                          "owner with the background in your own message.)" + suffix)
            content = tmux.quoted(row["content"]) if service_credentials.is_service(sender) else row["content"]
            body = tmux.format_message(sender, row.get("context"), reply_note + content + suffix,
                                       owner_reply_reminder=reminder)
            if not db.held.note_typed(self.conn, row["id"], (recipient.get("message_prefix") or "") + body,
                                      recipient.get("agent_id"), recipient.get("flavor")):
                return "cancelled", None
            try:
                result = node.deliver(
                    f"{row['id']}.{nodes.new_op_id()}",
                    recipient["tmux_pane"],
                    recipient.get("tmux_server"),
                    body,
                    attachments=row.get("attachments") or [],
                    message_prefix=recipient.get("message_prefix"),
                    submit_key=recipient.get("submit_key") or harnesses.DEFAULT_SUBMIT_KEY,
                    flavor=recipient.get("flavor"),
                    purpose="message",
                    expect_argv=expect_argv,
                )
            except Exception as e:  # noqa: BLE001 - anything at all after dispatch is unknown
                log.exception("delivery of message %d to %s raised", row["id"], user_id)
                result = nodes.Result("unknown", f"{type(e).__name__}: {e}")
            # An unknown paste may already be visible. Avoid a duplicate
            # footer on the next message; a definite failure can try again.
            if hint and result.status in {"ok", "unknown"}:
                try:
                    boards.mark_hint(self.conn, team_id, user_id, hint[0])
                except sqlite3.Error:
                    log.exception("could not record board hint for %s", user_id)
        return MESSAGE_STATUS[result.status], result.error

    def blocking_prompt_error(self, node: nodes.Node, recipient: dict) -> str | None:
        """Why nothing may be typed into the recipient's pane now: a modal
        prompt on its screen, or a screen that cannot be read. None otherwise.

        The Enter that submits a message would accept the prompt's default
        (No, exit on Claude's trust prompt; a model downgrade on Codex's
        rate-limit / Luna Reserve modals; Update now on Codex's start-up
        update menu). Unknown screens count as no prompt:
        delivery then reports its own errors. A remote agent's screen is the
        node's latest observation, a few seconds old.
        """
        try:
            screen = node.screen(recipient["tmux_pane"], recipient.get("tmux_server"))
        except Exception as e:  # noqa: BLE001 - unobservable screen must not receive input
            return (f"cannot observe {recipient['user_id']}'s screen "
                    f"({type(e).__name__}: {e}).")
        if not screen:
            return f"cannot observe {recipient['user_id']}'s screen right now."
        # What stands above the input box is conversation, which can quote a prompt.
        screen = input_guard.below_box(recipient.get("flavor"), screen)
        if trust := activity.trust_prompt(screen):
            return (f"{recipient['user_id']} is waiting at {trust}. Answer it in its "
                    "pane first; a pasted message would answer it, and Claude's default there is No, exit.")
        if downgrade := activity.downgrade_prompt(screen):
            return (f"{recipient['user_id']} is waiting at {downgrade}. Answer it in its "
                    "pane first; a pasted message would accept the model downgrade.")
        if update := activity.update_prompt(screen):
            return (f"{recipient['user_id']} is waiting at {update}. Choose Skip in its "
                    "pane first; a pasted message would choose Update now and reinstall the machine's "
                    "global Codex.")
        return None

    def recipients_with_activity(self, summaries: dict | None = None) -> list[dict]:
        recipients = self.annotated_recipients()
        if summaries is None:
            summaries = db.summaries_by_user(self.conn, db.SUMMARY_HISTORY)
        ways_back = db.held.ways_back(self.conn)
        firsts = db.held.firsts(self.conn)
        for r in recipients:
            r["pane_alive"] = r["alive"]
            node = self.node_of(r)
            r["no_switch"] = f"{r['node']} is not connected" if node is None else node.no_handoff()
            r["switched_from"] = (ways_back.get(r["user_id"]) or {}).get("flavor")
            r["conversation_note"] = self.conversation_note(firsts.get(r["user_id"]))
            r["since_switch"] = db.held.taken_in_since_switch(self.conn, r["user_id"]) if r["switched_from"] else 0
            r["summaries"] = summaries.get(r["user_id"], [])
            r["compact_command"] = harnesses.compact_command_for_flavor(r.get("flavor"))
            r["control_keys"] = [
                {"key": k.key, "label": k.label, "title": k.title}
                for k in harnesses.control_keys_for_flavor(r.get("flavor"))
            ]
            row = self.registry.get(r["user_id"])
            if row and row.get("flavor", r["flavor"]) != r["flavor"]:
                row = None  # A capture started before the pane switched harnesses.
            r["activity"] = (
                {
                    "status": row["status"],
                    "detail": row["detail"],
                    "error": row.get("error"),
                    "since": row["since"],
                    "context": row.get("context"),
                    "queued": row.get("queued", False),
                }
                if row
                else dict(UNKNOWN_ACTIVITY)
            )
        return recipients

