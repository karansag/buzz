"""What the server asks of a machine's tmux, behind one interface.

The server never touches tmux directly. It asks the Node that owns the
recipient's pane, found by the recipient's `node` column. LocalNode is the
tmux the server runs beside; a node for another machine arrives with the
node daemon. Every method maps onto one tmux operation, so a remote
implementation is a transport, not a reinterpretation.
"""

from __future__ import annotations

import asyncio
import logging
import shlex
import threading
import time
import uuid
from collections.abc import Awaitable, Callable
from concurrent.futures import TimeoutError as FutureTimeout
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol

from . import activity, agy_session, config, ending, first_delivery, handoff, harnesses, input_guard, loaded_code, occupant, protocol, rex, tmux, transcript_check, unblock

log = logging.getLogger("agent_swarm.nodes")

# How long the hub waits for a node to answer, by command. A paste includes
# the verify-and-retry wait, so it gets the longest.
DELIVER_TTL = 30.0
COMMAND_TTL = 15.0
COMMAND_GRACE = 5.0
# Allow a remote caller's HTTP write to outlast resolve() in _call by 3 s.
NODE_WRITE_TIMEOUT = COMMAND_TTL + COMMAND_GRACE + 3.0
CHECK_TYPED_TTL = 25.0  # reads a whole transcript
HANDOFF_TTL = 90.0  # the same, and may ask the machine's login shell and Codex (codex_launch)


@dataclass(frozen=True)
class Result:
    """Outcome of an operation with a side effect.

    `unknown` means the node cannot say whether the side effect happened: a
    message may have been pasted and its result lost. The caller must not
    retry an unknown operation on its own, or the agent gets it twice.
    """

    status: Literal["ok", "failed", "unknown"]
    error: str | None = None

    @property
    def ok(self) -> bool:
        return self.status == "ok"


@dataclass(frozen=True)
class Resolved:
    """A pane target resolved on its node: the id, its positional label, and
    the tmux server that issued the id, all from one coherent look. The
    server travels with the pane so the hub never pairs a fresh pane with
    a server id it cached earlier."""

    pane: str
    label: str
    tmux_server: str | None


# What a plan needs to know of an agent, from its registration (`status`: its activity).
HANDOFF_AGENT = ("user_id", "node", "tmux_pane", "tmux_server", "flavor", "agent_id", "lineage", "effort", "cwd")


def _with_unused_copy(done: tuple[str, str | None], plan: dict) -> tuple[str, str | None]:
    """Name the copy that agy made for a switch that did not happen: Buzz
    deletes no conversation, so it stays in agy's list."""
    if done[0] != "failed" or not plan.get("copied"):
        return done
    unused = f"agy keeps an unused copy of its conversation, {plan['copied']}"
    log.warning("%s was not switched: %s", plan["handle"], unused)
    return "failed", f"{done[1]}; {unused}"


@dataclass
class Planned:
    """A harness switch as the agent's node planned it."""

    plan: dict  # handoff.Switch.describe()
    process: str | None  # the harness process (Occupant.key) in the pane, from before the transcript was read
    wrong: str | None  # why that is not known to be the agent's
    changed: str | None  # why this is not the plan the caller saw (handoff.changed_since)
    item: handoff.Switch | None = None  # only on the machine that made it


# Replaces the pane's process, given the launch's token and what must be in the pane at that moment.
Launcher = Callable[[str, occupant.Expected], Result]


@dataclass(frozen=True)
class Spawned:
    """Outcome of a spawn: a Result plus the pane it made, when it did, with
    the label and the tmux server that created it."""

    status: Literal["ok", "failed", "unknown"]
    pane: str | None = None
    error: str | None = None
    label: str | None = None
    tmux_server: str | None = None

    @property
    def ok(self) -> bool:
        return self.status == "ok"


@dataclass(frozen=True)
class Grown:
    """Outcome of grow_pane: a Result, the pane's height now, and the layout
    to restore afterwards (None when the pane was not resized)."""

    status: Literal["ok", "failed", "unknown"]
    error: str | None = None
    rows: int | None = None
    layout: str | None = None

    @property
    def ok(self) -> bool:
        return self.status == "ok"


class Unavailable(Exception):
    """The node could not observe its tmux coherently right now.

    Distinct from an empty snapshot: nothing is known, so nothing may be
    treated as confirmed absent.
    """


class ResolveInterrupted(Unavailable):
    """The remote pane lookup lost its connection or got no answer."""


def new_op_id() -> str:
    """An id for a side-effecting operation that has no message row of its own."""
    return uuid.uuid4().hex


@dataclass(frozen=True)
class PaneSnapshot:
    """One look at a node's tmux: which panes exist and which hold an agent."""

    server: str | None  # tmux server id; None when tmux is not running
    existing: frozenset[str]
    live: frozenset[str]  # existing panes running something other than a shell
    table: dict[str, dict[str, str]]  # pane id -> {label, command, title}
    # Why the node's Rex blocks are unknown right now, or None. Then no Rex
    # rows are in `table`, and a Rex agent is unobserved, not gone.
    rex_unavailable: str | None = None

    def label(self, pane: str) -> str | None:
        row = self.table.get(pane)
        return row["label"] if row else None

    def title(self, pane: str) -> str | None:
        row = self.table.get(pane)
        return row["title"] if row else None

    def cwd(self, pane: str) -> str | None:
        """The folder the pane's foreground program runs in, or None."""
        row = self.table.get(pane)
        return (row.get("cwd") or None) if row else None

    def known(self, pane: str) -> bool:
        """Whether this snapshot can say anything about `pane`."""
        return not (self.rex_unavailable and rex.is_block(pane))

    def epoch(self, pane: str) -> str | None:
        """The server that issued `pane`'s id: `server` for a tmux pane, the
        Rex server for a Rex block (its table row says which; None if gone)."""
        if rex.is_block(pane):
            row = self.table.get(pane)
            return row.get("server") if row else None
        return self.server


class Node(Protocol):
    """One machine's tmux.

    Every operation on a pane also names the tmux server that issued the
    pane id, and the node checks it before acting: pane ids start over when
    tmux restarts, so an id checked only at the hub could reach a different
    pane by the time the command runs. The check narrows that window; it is
    not atomic with the tmux calls that follow it.

    Every operation with a side effect (deliver, spawn, kill, tag_pane,
    rename_window) carries an op id, the message id for a delivery and a
    fresh id otherwise, and returns a Result that can be unknown. A node
    that may execute a command more than once (a remote one, after a
    reconnect) uses the id to return the earlier result instead of acting
    twice.

    snapshot() raises Unavailable when the node cannot observe its tmux
    coherently; callers treat that as nothing known, never as empty.
    """

    name: str
    spawn_dirs: list[str]  # folders a new agent may start in (AGENT_SWARM_SPAWN_DIRS)

    def snapshot(self) -> PaneSnapshot: ...
    def server_id(self) -> str | None: ...
    def snapshot_from_now(self, pane: str) -> PaneSnapshot:
        """A snapshot surely taken after this call began: whatever happened
        on the machine before it shows. `pane` is any pane id there."""
        ...
    def resolve(self, target: str) -> Resolved | None: ...
    def capture(
        self, pane: str, tmux_server: str | None, colors: bool = False
    ) -> tuple[str | None, str | None]: ...
    def screen(self, pane: str, tmux_server: str | None) -> str | None:
        """The pane's plain screen if it can be had without waiting on a node, else None."""
        ...
    def deliver(
        self,
        op_id: str,
        pane: str,
        tmux_server: str | None,
        text: str,
        *,
        attachments: list[str] = (),
        message_prefix: str | None = None,
        submit_key: str = harnesses.DEFAULT_SUBMIT_KEY,
        flavor: str | None = None,
        purpose: str,
        expect_argv: list[str] | None = None,
    ) -> Result:
        """Type `text` and submit it, through the input check on the machine
        that types (input_guard). "failed" means nothing typed is left in the pane."""
        ...
    def spawn(
        self, op_id: str, command: str | None, cwd: str | None = None, resume: bool = False, terminal: str = "tmux"
    ) -> Spawned: ...
    def terminals(self) -> dict[str, str | None]:
        """Each terminal in TERMINALS, with why a spawn there cannot work now
        (None when it can)."""
        ...
    def unblock_offer(self, pane: str, tmux_server: str, flavor: str, session: str | None,
                      model: str | None) -> unblock.Offer: ...
    def unblock_choose(self, pane: str, tmux_server: str, flavor: str, session: str | None,
                       model: str | None, stamp: str, rule: str, key: str) -> bool: ...
    def check_respawn(self, pane: str, tmux_server: str, expected: occupant.Expected) -> occupant.Refusal | None:
        """Why respawn would refuse the pane's process now, or None."""
        ...
    def respawn(self, op_id: str, pane: str, tmux_server: str, cwd: str, command: str,
                expected: occupant.Expected) -> Result:
        """Replace the pane's process, only while it is the `expected`
        agent's harness; "failed" means nothing was killed."""
        ...
    def check_typed(self, pane: str, flavor: str | None, session: str | None, messages: list[dict],
                    used: list[str]) -> list[str]:
        """Look for messages typed into `pane` in the session's transcript on
        this machine (transcript_check.turn_keys). Raises Unavailable with the
        reason when that cannot be done."""
        ...
    def no_handoff(self) -> str | None:
        """Why agents here cannot switch harness, or None."""
        ...
    def handoff_plan(self, agent: dict, options: dict, expected: occupant.Expected, *, dry_run: bool,
                     fingerprint: str | None) -> Planned:
        """Plan a harness switch from the agent's transcript on this machine;
        nothing is written. `agent` has HANDOFF_AGENT and `status`, `options`
        are those of handoff.plan. Without `dry_run` the plan is kept for
        handoff_apply. Raises Unavailable with the reason."""
        ...
    def handoff_apply(self, planned: Planned, tmux_server: str, replace: Callable[[Launcher], Result], *,
                      force: bool) -> tuple[str, str | None]:
        """Write the planned session on this machine, then call `replace`
        with what launches it. `replace` may refuse with a failed Result; the
        files are removed again whenever nothing was launched. Returns the
        status and why, as handoff.apply."""
        ...
    def gives_first_message(self) -> bool:
        """Whether it can type a new agy's conversation as its first message."""
        ...
    def first_give(self, op_id: str, pane: str, tmux_server: str, token: str, plan_id: str, which: str) -> Result:
        """Type what the switch of this plan wrote for agy (first_delivery),
        only into the agy of the launch with `token`. "failed" means nothing
        was typed."""
        ...
    def first_check(self, pane: str, session: str, plan_id: str, which: str) -> str:
        """"whole", "cut" or "missing", from agy's log (first_delivery.check).
        Raises Unavailable with the reason when that cannot be told."""
        ...
    def names_agy_session(self) -> bool: ...
    def agy_session(self, pane: str, token: str, plan_id: str | None = None, which: str | None = None) -> agy_session.Open:
        """The conversation that the agy of the launch with `token` has open in
        `pane` (agy_session.of_launch). Raises Unavailable with the reason when
        that cannot be told."""
        ...
    def kill(self, op_id: str, pane: str, tmux_server: str | None) -> Result: ...
    def send_key(self, op_id: str, pane: str, tmux_server: str | None, key: str, literal: bool = False, *,
                 purpose: str, flavor: str | None = None, expect: str | None = None) -> Result:
        """Press a key (or type `key` as text with `literal`), through the
        input check for `purpose`; "failed" means nothing was typed."""
        ...
    def tag_pane(self, op_id: str, pane: str, tmux_server: str | None, handle: str) -> Result: ...
    def rename_window(self, op_id: str, pane: str, tmux_server: str | None, name: str) -> Result: ...
    def grow_pane(self, op_id: str, pane: str, tmux_server: str | None, rows: int) -> Grown:
        """Make the pane at least `rows` high inside its window; see tmux.grow_pane."""
        ...
    def restore_layout(self, op_id: str, pane: str, tmux_server: str | None, layout: str) -> Result: ...


END_WAIT = 10  # seconds for an agy to end


def _once_ended(process: occupant.Occupant | None) -> str:
    """Shell words that wait until `process` is gone. If it still runs after
    END_WAIT, what follows does not start, and the pane says so.

    tmux starts the new command as it kills the old one. An agy that opens a
    conversation while the one before it still ends does not get its lock, and
    goes on without it (agy_session)."""
    if process is None:
        return ""
    pid = int(process.pid)
    said = (f"The agy from before (process {pid}) has not ended after {END_WAIT} seconds, so Buzz did not start a new one. "
            "Wait until it has ended, or end that process yourself; then resume the agent.")
    wait = (f"n=0; while kill -0 {pid} 2>/dev/null; do [ $n -ge {END_WAIT * 10} ] && echo '{said}' && exit 1; "
            "sleep 0.1; n=$((n+1)); done")
    return f"sh -c {shlex.quote(wait)} && "


def _stale_server(expected: str | None, pane: str = "") -> str | None:
    """Why a pane id from `expected` cannot be used now, or None if it can."""
    if expected is None:
        return None
    current = rex.terminal_for(pane).server_id()
    if current == expected:
        return None
    if rex.is_block(pane):
        return f"Rex server changed ({expected} is gone); the block id is from another server"
    return f"tmux server changed ({expected} is gone); the pane id is from an earlier session"


# The terminals a new agent can start in. tmux is the default.
TERMINALS = ("tmux", "rex")


def terminal_of(pane: str | None) -> str:
    """The terminal holding `pane`: "rex" for a Rex block, else "tmux"."""
    return "rex" if rex.is_block(pane) else "tmux"


def local_terminals() -> dict[str, str | None]:
    """Each terminal on this machine, with why a spawn there cannot work now
    (None when it can)."""
    return {"tmux": None, "rex": rex.spawn_unavailable()}


class LocalNode:
    """The tmux on this machine.

    Looks tmux functions up at call time rather than binding them, so tests
    that monkeypatch the tmux module keep working through the node.
    """

    def __init__(self, name: str, attachments_root: Path | None = None):
        self.name = name
        # Where attachments live on this machine. Delivery is text-only, so
        # an attachment reaches an agent as a path it can open; the path has
        # to be one on the machine the pane is on.
        self.attachments_root = attachments_root

    def render_attachments(self, text: str, paths: list[str]) -> str:
        """The message text plus one line per attachment, as a local path."""
        lines = [f"[attached {'file' if '.file.' in Path(p).name else 'image'}: {p}]" for p in paths]
        return "\n\n".join(part for part in (text, "\n".join(lines)) if part)

    def snapshot(self) -> PaneSnapshot:
        # One read of the pane table, bracketed by the server id, so a tmux
        # restart in between cannot mix one server's panes with another's
        # identity. Existing and live panes derive from that same read. Two
        # restarts in a row is not something to guess about.
        for _ in range(2):
            before = tmux.server_id()
            table = tmux.pane_table()
            server = tmux.server_id()
            if server == before:
                break
        else:
            raise Unavailable("tmux restarted during every attempt to read its panes")
        # A running tmux has at least one pane, so either of these means tmux
        # is not running or did not answer. Only the first is an observation.
        if (server is None or not table) and not tmux.no_server():
            raise Unavailable("tmux did not answer")
        # Rex blocks, when a Rex server runs here. Each row names its own
        # epoch, so the tmux server above stays the snapshot's server. A Rex
        # failure leaves the tmux rows as they are and makes Rex unknown.
        rex_unavailable = None
        try:
            table = {**table, **rex.pane_table()}
        except Exception as e:  # noqa: BLE001 - any Rex fault (bad JSON shapes too) stays in Rex
            rex_unavailable = f"Rex did not answer: {e}"
        return PaneSnapshot(
            rex_unavailable=rex_unavailable,
            server=server,
            existing=frozenset(table),
            live=frozenset(
                p for p, row in table.items() if row["command"] not in tmux.SHELL_COMMANDS
            ),
            table=table,
        )

    def server_id(self) -> str | None:
        return tmux.server_id()

    def snapshot_from_now(self, pane: str) -> PaneSnapshot:
        return self.snapshot()

    def resolve(self, target: str) -> Resolved | None:
        if rex.is_block(target):
            found = rex.resolve_pane(target)
            server = rex.server_id()
            return Resolved(found[0], found[1], server) if found and server else None
        # Bracketed by the server id like a snapshot: a restart in between
        # would pair the new server's pane with the old server's identity.
        before = tmux.server_id()
        found = tmux.resolve_pane(target)
        after = tmux.server_id()
        if found is None:
            return None
        if before != after:
            raise Unavailable("tmux restarted while resolving the pane")
        return Resolved(found[0], found[1], after)

    def capture(
        self, pane: str, tmux_server: str | None, colors: bool = False
    ) -> tuple[str | None, str | None]:
        if stale := _stale_server(tmux_server, pane):
            return None, stale
        return rex.terminal_for(pane).capture_pane(pane, colors)

    def screen(self, pane: str, tmux_server: str | None) -> str | None:
        return self.capture(pane, tmux_server)[0]

    def deliver(
        self,
        op_id: str,
        pane: str,
        tmux_server: str | None,
        text: str,
        *,
        attachments: list[str] = (),
        message_prefix: str | None = None,
        submit_key: str = harnesses.DEFAULT_SUBMIT_KEY,
        flavor: str | None = None,
        purpose: str,
        expect_argv: list[str] | None = None,
    ) -> Result:
        if stale := _stale_server(tmux_server, pane):
            return Result("failed", stale)
        if attachments:
            root = self.attachments_root
            text = self.render_attachments(
                text, [str(root / name) if root else name for name in attachments]
            )
        # The input check runs inside, right before the paste: after any
        # slow attachment fetch, on the machine that types. It refuses
        # ("failed") only while nothing reached the pane; once the paste may
        # have landed, any doubt is Uncertain, the unknown outcome.
        try:
            ok, err = rex.terminal_for(pane).deliver(
                pane, text, purpose=purpose, message_prefix=message_prefix, submit_key=submit_key,
                flavor=flavor, expect_argv=expect_argv,
            )
        except tmux.Uncertain as e:
            return Result("unknown", str(e))
        return Result("ok" if ok else "failed", err)

    @property
    def spawn_dirs(self) -> list[str]:
        return config.spawn_dirs()

    def terminals(self) -> dict[str, str | None]:
        return local_terminals()

    def spawn(
        self, op_id: str, command: str | None, cwd: str | None = None, resume: bool = False, terminal: str = "tmux"
    ) -> Spawned:
        # Only a folder this machine's owner listed: the hub is not trusted
        # to pick an arbitrary folder for a new agent to start (and be trusted)
        # in. A resumed session goes back to the folder it already ran in.
        if cwd is not None and not resume and cwd not in self.spawn_dirs:
            return Spawned("failed", None, f"{cwd} is not a start folder on this machine")
        if not isinstance(terminal, str) or terminal not in TERMINALS:
            return Spawned("failed", None, f"unknown terminal {terminal!r}; expected one of {', '.join(TERMINALS)}")
        if terminal == "rex" and (why := rex.spawn_unavailable()):
            return Spawned("failed", None, f"cannot start in Rex: {why}")
        if command and (why := ending.refusal(command)):
            return Spawned("failed", None, why)
        # The pane's identity comes from the command that created it, never
        # from a later look: a restart in between would pair the id with an
        # unrelated pane on the new server.
        try:
            created, err = (rex if terminal == "rex" else tmux).spawn_window(command=command, cwd=cwd)
        except tmux.Uncertain as e:
            created, err, status = e.created, str(e), "unknown"
        else:
            status = "ok" if created else "failed"
        if created is None:
            return Spawned(status, None, err)
        return Spawned(status, created.pane, err, label=created.label, tmux_server=created.tmux_server)

    def unblock_offer(self, pane, tmux_server, flavor, session, model):
        if not tmux_server or _stale_server(tmux_server, pane):
            return unblock.Offer()
        return unblock.look(rex.terminal_for(pane).BACKEND, pane, flavor, session, model)

    def unblock_choose(self, pane, tmux_server, flavor, session, model, stamp, rule, key):
        if not tmux_server or _stale_server(tmux_server, pane):
            return False
        return unblock.choose(rex.terminal_for(pane).BACKEND, pane, flavor, session, model, stamp, rule, key)

    def check_respawn(self, pane: str, tmux_server: str, expected: occupant.Expected) -> occupant.Refusal | None:
        if stale := _stale_server(tmux_server, pane):
            return occupant.Refusal(stale, False)
        return occupant.refusal(pane, expected)

    def respawn(self, op_id: str, pane: str, tmux_server: str, cwd: str, command: str,
                expected: occupant.Expected) -> Result:
        if rex.is_block(pane):
            return Result("failed", rex.NO_RESTART)
        if not tmux_server:
            return Result("failed", "restart requires a verified tmux server")
        try:
            snapshot = self.snapshot()
            if snapshot.epoch(pane) != tmux_server or pane not in snapshot.live:
                return Result("failed", "the pane is no longer running on the expected tmux server")
            # Check the observed directory again before replacing the process.
            if snapshot.cwd(pane) not in (None, cwd):
                return Result("failed", "the pane changed directory; plan the restart again")
            process = occupant.read(pane, "agy")[0] if expected.flavor == "agy" else None
            if why := ending.refusal(command, process):
                return Result("failed", why)
            if process:
                ending.note(expected.agent_id, process)
            # Last before the kill.
            if refused := occupant.refusal(pane, expected):
                return Result("failed", refused.reason)
            ok, err = tmux.respawn_pane(pane, cwd, launch=f"cd {shlex.quote(cwd)} && {_once_ended(process)}{command}")
        except Unavailable as e:
            return Result("failed", str(e))
        except OSError as e:
            return Result("failed", f"which process it replaces cannot be noted ({type(e).__name__}); nothing was stopped")
        except tmux.Uncertain as e:
            return Result("unknown", str(e))
        return Result("ok" if ok else "failed", err)

    def check_typed(self, pane: str, flavor: str | None, session: str | None, messages: list[dict],
                    used: list[str]) -> list[str]:
        try:
            return transcript_check.turn_keys(flavor, session, messages, used)
        except handoff.Unreadable as e:
            raise Unavailable(str(e)) from e

    def no_handoff(self) -> str | None:
        return None

    def handoff_plan(self, agent: dict, options: dict, expected: occupant.Expected, *, dry_run: bool,
                     fingerprint: str | None) -> Planned:
        # The process this switch may kill, noted before the transcript is read.
        process, wrong = occupant.find(agent["tmux_pane"], expected)
        item = handoff.plan({**agent, "activity": {"status": agent.get("status")}}, **options)
        changed = None
        if not dry_run and not item.skip:
            changed = handoff.changed_since(item, fingerprint, force=options["force"])
        return Planned(item.describe(), process, wrong, changed, item)

    def handoff_apply(self, planned: Planned, tmux_server: str, replace: Callable[[Launcher], Result], *,
                      force: bool) -> tuple[str, str | None]:
        item = planned.item

        def launch(cwd: str, command: str) -> Result:
            planned.plan = item.describe()  # what was written is known now, also which session agy opens
            return replace(lambda token, expected: self.respawn(
                new_op_id(), item.pane, tmux_server, cwd, config.with_launch_token(command, token), expected))

        done = handoff.apply(item, launch, force=force)
        planned.plan = item.describe()
        return _with_unused_copy(done, planned.plan)

    def gives_first_message(self) -> bool:
        return True

    def first_give(self, op_id: str, pane: str, tmux_server: str, token: str, plan_id: str, which: str) -> Result:
        if stale := _stale_server(tmux_server, pane):
            return Result("failed", stale)
        try:
            ok, err = first_delivery.give(pane, token, plan_id, which)
        except tmux.Uncertain as e:
            return Result("unknown", str(e))
        return Result("ok" if ok else "failed", err)

    def first_check(self, pane: str, session: str, plan_id: str, which: str) -> str:
        try:
            return first_delivery.check(session, plan_id, which)
        except (OSError, ValueError) as e:
            raise Unavailable(f"agy's log cannot be read ({type(e).__name__})") from e

    def names_agy_session(self) -> bool:
        return Path("/proc/self/fdinfo").exists()

    def agy_session(self, pane: str, token: str, plan_id: str | None = None, which: str | None = None) -> agy_session.Open:
        try:
            return agy_session.of_launch(pane, token, plan_id, which)
        except agy_session.Unknown as e:
            raise Unavailable(str(e)) from e

    def kill(self, op_id: str, pane: str, tmux_server: str | None) -> Result:
        if stale := _stale_server(tmux_server, pane):
            return Result("failed", stale)
        try:
            ok, err = rex.terminal_for(pane).kill_pane(pane)
        except tmux.Uncertain as e:
            return Result("unknown", str(e))
        return Result("ok" if ok else "failed", err)

    def send_key(self, op_id: str, pane: str, tmux_server: str | None, key: str, literal: bool = False, *,
                 purpose: str, flavor: str | None = None, expect: str | None = None) -> Result:
        if stale := _stale_server(tmux_server, pane):
            return Result("failed", stale)
        term = rex.terminal_for(pane)
        if purpose != "owner" and (why := input_guard.check_key(term.BACKEND, pane, flavor=flavor, purpose=purpose,
                                                              expect=expect)):
            return Result("failed", why if purpose == "send_now" else f"{why}; nothing was typed")
        try:
            ok, err = term.send_key(pane, key, literal=True) if literal else term.send_key(pane, key)
        except tmux.Uncertain as e:
            return Result("unknown", str(e))
        return Result("ok" if ok else "failed", err)

    def tag_pane(self, op_id: str, pane: str, tmux_server: str | None, handle: str) -> Result:
        if stale := _stale_server(tmux_server, pane):
            return Result("failed", stale)
        ok, err = rex.terminal_for(pane).tag_pane(pane, handle)
        return Result("ok" if ok else "failed", err)

    def rename_window(self, op_id: str, pane: str, tmux_server: str | None, name: str) -> Result:
        if stale := _stale_server(tmux_server, pane):
            return Result("failed", stale)
        ok, err = rex.terminal_for(pane).rename_window(pane, name)
        return Result("ok" if ok else "failed", err)

    def grow_pane(self, op_id: str, pane: str, tmux_server: str | None, rows: int) -> Grown:
        if stale := _stale_server(tmux_server, pane):
            return Grown("failed", stale)
        try:
            layout, height, err = rex.terminal_for(pane).grow_pane(pane, rows)
        except tmux.Uncertain as e:
            return Grown("unknown", str(e))
        return Grown("ok" if err is None else "failed", err, height, layout)

    def restore_layout(self, op_id: str, pane: str, tmux_server: str | None, layout: str) -> Result:
        if stale := _stale_server(tmux_server, pane):
            return Result("failed", stale)
        try:
            ok, err = rex.terminal_for(pane).restore_layout(pane, layout)
        except tmux.Uncertain as e:
            return Result("unknown", str(e))
        return Result("ok" if ok else "failed", err)


class NodeRegistry:
    """The nodes this server can reach right now, by name.

    Always holds the local node. A node that is absent is one the server
    cannot reach: its agents read offline and nothing is sent to it.
    """

    def __init__(self, local: Node):
        self.local = local
        self._nodes: dict[str, Node] = {local.name: local}

    def add(self, node: Node) -> None:
        # The local node is fixed for the server's life; a connection
        # claiming its name is misconfigured, never a replacement.
        if node.name == self.local.name:
            raise ValueError(f"{node.name} is this server's own node")
        self._nodes[node.name] = node

    def remove(self, name: str) -> None:
        if name != self.local.name:
            self._nodes.pop(name, None)

    def get(self, name: str | None) -> Node | None:
        return self._nodes.get(name or self.local.name)

    def names(self) -> list[str]:
        return list(self._nodes)


def _observed(observation: dict, pane: str, colors: bool) -> str | None:
    """A pane's screen from a node's colored observation, with or without colors."""
    text = (observation.get("screens") or {}).get(pane)
    if text is None:
        return None
    return text if colors else activity.strip_colors(text)


def _observed_epoch(observation: dict, pane: str) -> str | None:
    """The epoch of `pane` in a node's observation: its own row's for a Rex
    block, the frame's tmux server otherwise (as PaneSnapshot.epoch)."""
    if rex.is_block(pane):
        return ((observation.get("table") or {}).get(pane) or {}).get("server")
    return observation.get("tmux_server")


class RemoteNode:
    """A machine reached over the websocket it opened to the hub.

    One instance per connection. Commands become futures resolved by the
    result frames the socket reader hands back; observations replace the
    last one seen. `fence` ends the instance: every pending command resolves
    unknown, and later calls answer unknown without sending anything, so a
    replaced or dropped connection can never act again.

    The Node methods are synchronous because the server's endpoints are;
    they hand work to the event loop and wait, with a deadline. The ttl
    the node applies starts when it receives the command; the hub's wait
    is that ttl plus a little, so a command the network delayed is judged
    by the node from its own receipt, never refreshed by a reconnect.
    """

    def __init__(
        self,
        name: str,
        generation: int,
        loop: asyncio.AbstractEventLoop,
        send: Callable[[dict], Awaitable[None]],
        close: Callable[[], Awaitable[None]],
        interval: float,
        stale_after: int = protocol.STALE_AFTER,
    ):
        self.name = name
        self.generation = generation
        self.interval = interval
        self.stale_after = stale_after
        self._loop = loop
        self._send = send
        self._close = close
        self._send_lock = asyncio.Lock()
        self._pending: dict[str, asyncio.Future] = {}
        self._last: dict | None = None
        self._last_at: float | None = None
        self._reports = 0
        self._reported = threading.Condition()
        self.fenced: str | None = None
        self.tmux_server: str | None = None
        self.version: str | None = None
        self.harnesses: list[str] = []
        self.spawn_dirs: list[str] = []
        self.features: frozenset[str] = frozenset()
        self.code: dict[str, str] | None = None

    # ---- driven by the socket reader, on the loop -------------------------

    def hello(self, frame: dict) -> None:
        self.tmux_server = frame.get("tmux_server")
        self.version = frame.get("version")
        self.harnesses = list(frame.get("harnesses") or [])
        self.spawn_dirs = list(frame.get("spawn_dirs") or [])
        self.features = frozenset(frame.get("features") or ())
        self.code = loaded_code.reported(frame.get("code"))

    def observed(self, frame: dict) -> None:
        with self._reported:
            self._last = frame
            self._last_at = time.monotonic()
            self.tmux_server = frame.get("tmux_server")
            self._reports += 1
            self._reported.notify_all()

    def resolved(self, frame: dict) -> None:
        fut = self._pending.pop(frame.get("op_id"), None)
        if fut is not None and not fut.done():
            fut.set_result(frame)

    def fence(self, reason: str) -> None:
        """This connection is over. Pending commands are unknown, not failed:
        the node may have executed them.

        Safe from any thread: the flag is set at once, so later calls answer
        unknown without sending, and the futures and the close are handled
        on the loop that owns them.
        """
        if self.fenced:
            return
        self.fenced = reason
        with self._reported:
            self._reported.notify_all()
        try:
            on_loop = asyncio.get_running_loop() is self._loop
        except RuntimeError:
            on_loop = False
        if on_loop:
            self._fence_on_loop(reason)
        else:
            self._loop.call_soon_threadsafe(self._fence_on_loop, reason)

    def _fence_on_loop(self, reason: str) -> None:
        for op_id, fut in list(self._pending.items()):
            if not fut.done():
                fut.set_result(protocol.result(op_id, "unknown", reason))
        self._pending.clear()
        self._loop.create_task(self._closed_safely())

    async def _closed_safely(self) -> None:
        try:
            await self._close()
        except Exception:  # noqa: BLE001 - already going away
            pass

    async def _submit(self, frame: dict) -> dict:
        op_id = frame["op_id"]
        fut = self._loop.create_future()
        self._pending[op_id] = fut
        try:
            async with self._send_lock:
                # Decided again with the lock held: a fence, or the caller
                # giving up, may have happened while this waited its turn,
                # and a frame sent after that could act with nobody waiting.
                if self.fenced:
                    return protocol.result(op_id, "unknown", f"node {self.name}: {self.fenced}")
                if self._pending.get(op_id) is not fut:
                    return protocol.result(op_id, "unknown", "abandoned before it was sent")
                await self._send(frame)
            return await fut
        except Exception as e:  # noqa: BLE001 - the send failed: unknown whether it left
            return protocol.result(op_id, "unknown", f"send failed: {e}")
        finally:
            # Whatever ended this, by result, cancellation, or error, the
            # entry goes, but only if it is still ours.
            if self._pending.get(op_id) is fut:
                del self._pending[op_id]

    async def push_watch(self, panes: list[dict]) -> None:
        async with self._send_lock:
            if not self.fenced:
                await self._send(protocol.watch(panes))

    def set_watch(self, panes: list[dict]) -> None:
        """Tell the node which panes to capture; fire and forget, from any thread."""
        if not self.fenced:
            asyncio.run_coroutine_threadsafe(self.push_watch(panes), self._loop)

    # ---- the Node interface, from worker threads --------------------------

    def _call(self, kind: str, ttl: float, op_id: str | None = None, **args) -> dict:
        op_id = op_id or new_op_id()
        if self.fenced:
            return protocol.result(op_id, "unknown", f"node {self.name}: {self.fenced}")
        frame = protocol.command(op_id, kind, ttl, **args)
        future = asyncio.run_coroutine_threadsafe(self._submit(frame), self._loop)
        try:
            return future.result(timeout=ttl + COMMAND_GRACE)
        except FutureTimeout:
            # Cancelling ends the submit coroutine on the loop, which drops
            # its pending entry; a result arriving later finds nothing.
            future.cancel()
            return protocol.result(op_id, "unknown", f"no result from node {self.name} within {ttl:.0f}s")

    def snapshot(self) -> PaneSnapshot:
        if self._last is None or self._last_at is None:
            raise Unavailable(f"node {self.name} has not reported its panes yet")
        age = time.monotonic() - self._last_at
        if age > self.stale_after * self.interval:
            raise Unavailable(f"node {self.name} has not reported for {age:.0f}s")
        if self._last.get("table") is None:
            raise Unavailable(self._last.get("unavailable") or f"node {self.name} cannot read its tmux")
        table = self._last["table"]
        server = self._last.get("tmux_server")
        return PaneSnapshot(
            server=server,
            existing=frozenset(table),
            live=frozenset(
                p for p, row in table.items() if row.get("command") not in tmux.SHELL_COMMANDS
            ),
            table=table,
            rex_unavailable=self._last.get("rex_unavailable"),
        )

    def snapshot_from_now(self, pane: str) -> PaneSnapshot:
        """The time a report arrives does not say when its pane table was
        read. The node reads and sends one report at a time, on the same
        ordered socket as command results. So after its answer to a command
        sent now, at most the next report has an older table: that one is
        skipped. A lost connection proves nothing."""
        self.resolve(pane)
        with self._reported:
            wanted = self._reports + 2
            self._reported.wait_for(lambda: self.fenced or self._reports >= wanted,
                                    timeout=self.stale_after * self.interval + 5.0)
            if self.fenced or self._reports < wanted:
                raise Unavailable(f"node {self.name} did not report its panes again"
                                  + (f": {self.fenced}" if self.fenced else ""))
            return self.snapshot()

    def server_id(self) -> str | None:
        return self.tmux_server

    def terminals(self) -> dict[str, str | None]:
        """As the node last reported them. A node that reports none runs an
        older Buzz, which would start every agent in tmux."""
        if self._last is None:
            return {"tmux": None, "rex": f"node {self.name} has not reported yet"}
        reported = self._last.get("terminals")
        if not isinstance(reported, dict):
            return {"tmux": None, "rex": f"node {self.name} runs a Buzz that cannot start agents in Rex"}
        why = reported.get("rex", "not reported")
        return {"tmux": None, "rex": None if why is None else str(why)}

    def resolve(self, target: str) -> Resolved | None:
        r = self._call("resolve", COMMAND_TTL, target=target)
        data = r.get("data") or {}
        if r.get("status") == "unknown":
            raise ResolveInterrupted(r.get("error") or f"node {self.name} did not answer")
        if r.get("status") != "ok":
            raise Unavailable(r.get("error") or f"node {self.name} could not resolve {target}")
        if not data.get("pane"):
            return None
        # The server id comes from the same node-side look as the pane.
        return Resolved(data["pane"], data.get("label") or data["pane"], data.get("tmux_server"))

    def capture(
        self, pane: str, tmux_server: str | None, colors: bool = False
    ) -> tuple[str | None, str | None]:
        # The node captures watched panes, with colors, every observation;
        # use that when it is fresh rather than asking again.
        last, at = self._last, self._last_at
        if last and at and time.monotonic() - at <= self.interval * 1.5:
            if tmux_server is None or _observed_epoch(last, pane) == tmux_server:
                text = _observed(last, pane, colors)
                if text is not None:
                    return text, None
        r = self._call("capture", COMMAND_TTL, pane=pane, tmux_server=tmux_server, colors=colors)
        if r.get("status") != "ok":
            return None, r.get("error") or "capture failed"
        return (r.get("data") or {}).get("text"), None

    def screen(self, pane: str, tmux_server: str | None) -> str | None:
        # The latest observation only: a message send must not wait on a round trip.
        last = self._last
        if not last or (tmux_server is not None and _observed_epoch(last, pane) != tmux_server):
            return None
        return _observed(last, pane, colors=False)

    def deliver(
        self,
        op_id: str,
        pane: str,
        tmux_server: str | None,
        text: str,
        *,
        attachments: list[str] = (),
        message_prefix: str | None = None,
        submit_key: str = harnesses.DEFAULT_SUBMIT_KEY,
        flavor: str | None = None,
        purpose: str,
        expect_argv: list[str] | None = None,
    ) -> Result:
        if "input_guard" not in self.features:
            return Result("failed", f"node {self.name} runs an older Buzz that types without checking the "
                                    "screen first; update Buzz on that machine")
        r = self._call(
            "deliver", DELIVER_TTL, op_id=op_id,
            pane=pane, tmux_server=tmux_server, text=text, attachments=list(attachments),
            message_prefix=message_prefix, submit_key=submit_key, flavor=flavor,
            purpose=purpose, expect_argv=expect_argv,
        )
        return Result(r.get("status", "unknown"), r.get("error"))

    def spawn(
        self, op_id: str, command: str | None, cwd: str | None = None, resume: bool = False, terminal: str = "tmux"
    ) -> Spawned:
        if resume and (why := self._no_launch_token()):
            return Spawned("failed", None, why)
        r = self._call("spawn", COMMAND_TTL, op_id=op_id, command=command, cwd=cwd, resume=resume,
                       terminal=terminal)
        data = r.get("data") or {}
        return Spawned(
            r.get("status", "unknown"), data.get("pane"), r.get("error"),
            label=data.get("label"), tmux_server=data.get("tmux_server"),
        )

    def _no_launch_token(self) -> str | None:
        if "launch_token" in self.features:
            return None
        return (f"node {self.name} runs an older Buzz whose agents cannot prove they are the launched "
                "harness, so its messages would wait forever; update Buzz on that machine first")

    def _no_respawn(self) -> str | None:
        if why := self._no_launch_token():
            return why
        if "respawn_check" in self.features:
            return None
        return (f"node {self.name} runs an older Buzz that would replace the pane without checking which program "
                "runs in it; update Buzz on that machine first")

    def unblock_offer(self, pane, tmux_server, flavor, session, model):
        if "unblock" not in self.features:
            return unblock.Offer("an older node that cannot check this question")
        r = self._call("unblock_offer", COMMAND_TTL, pane=pane, tmux_server=tmux_server,
                       flavor=flavor, session=session, model=model)
        if r.get("status") == "ok":
            return unblock.from_wire(r.get("data", {}).get("offer"))
        return unblock.Offer()

    def unblock_choose(self, pane, tmux_server, flavor, session, model, stamp, rule, key):
        if "unblock" not in self.features:
            return False
        r = self._call("unblock_choose", COMMAND_TTL, pane=pane, tmux_server=tmux_server,
                       flavor=flavor, session=session, model=model, stamp=stamp, rule=rule, key=key)
        return r.get("status") == "ok"

    def check_respawn(self, pane: str, tmux_server: str, expected: occupant.Expected) -> occupant.Refusal | None:
        if why := self._no_respawn():
            return occupant.Refusal(why, False)
        r = self._call("check_respawn", COMMAND_TTL, pane=pane, tmux_server=tmux_server, expected=expected.to_wire())
        if r.get("status") == "ok":
            return None
        return occupant.Refusal(r.get("error") or f"node {self.name} did not check its pane",
                                bool((r.get("data") or {}).get("forceable")))

    def respawn(self, op_id: str, pane: str, tmux_server: str, cwd: str, command: str,
                expected: occupant.Expected) -> Result:
        if why := self._no_respawn():
            return Result("failed", why)
        r = self._call("respawn", COMMAND_TTL, op_id=op_id, pane=pane,
                       tmux_server=tmux_server, cwd=cwd, command=command, expected=expected.to_wire())
        return Result(r.get("status", "unknown"), r.get("error"))

    def check_typed(self, pane: str, flavor: str | None, session: str | None, messages: list[dict],
                    used: list[str]) -> list[str]:
        if "check_typed" not in self.features:
            raise Unavailable(f"node {self.name} runs an older Buzz that cannot look for them in the agent's "
                              f"transcript; update Buzz on {self.name}")
        # The pane only orders this after what is being typed there.
        r = self._call("check_typed", CHECK_TYPED_TTL, pane=pane, flavor=flavor, session=session,
                       messages=messages, used=used)
        if r.get("status") != "ok":
            why = r.get("error") or "it did not say why"
            raise Unavailable(f"node {self.name}: {why}" if r.get("status") == "failed" else why)
        keys = (r.get("data") or {}).get("keys")
        if (not isinstance(keys, list) or len(keys) > len(messages)
                or not all(isinstance(key, str) and key for key in keys)
                or len({*keys, *used}) != len(keys) + len(used)):
            raise Unavailable(f"node {self.name} gave an answer the hub cannot use")
        return keys

    def no_handoff(self) -> str | None:
        if {"handoff", "hub_commands"} <= self.features:
            return None
        return f"node {self.name} runs an older Buzz that cannot switch harnesses; update Buzz on {self.name}"

    def handoff_plan(self, agent: dict, options: dict, expected: occupant.Expected, *, dry_run: bool,
                     fingerprint: str | None) -> Planned:
        if why := self.no_handoff():
            raise Unavailable(why)
        if "handoff_return" not in self.features:  # it always converts, and does not know the option
            options = {key: value for key, value in options.items() if key != "convert"}
        r = self._call("handoff_plan", HANDOFF_TTL, pane=agent["tmux_pane"],
                       agent={k: agent.get(k) for k in (*HANDOFF_AGENT, "status")}, options=options,
                       expected=expected.to_wire(), dry_run=dry_run, fingerprint=fingerprint,
                       commands={options["to"]: config.harness_command(options["to"])})
        if r.get("status") != "ok":
            why = r.get("error") or "it did not say why"
            raise Unavailable(f"node {self.name}: {why}" if r.get("status") == "failed" else why)
        data = r.get("data") or {}
        plan = data.get("plan")
        if not isinstance(plan, dict) or not {"skip", "route", "session_id", "fingerprint"} <= set(plan) \
                or not data.get("process"):
            raise Unavailable(f"node {self.name} gave an answer the hub cannot use")
        return Planned(plan, data["process"], None, data.get("changed"))

    def handoff_apply(self, planned: Planned, tmux_server: str, replace: Callable[[Launcher], Result], *,
                      force: bool) -> tuple[str, str | None]:
        # The node keeps the plan, with the launch command, which can hold keys.
        plan = planned.plan
        pane, plan_id = plan["pane"], plan["session_id"]
        r = self._call("handoff_write", HANDOFF_TTL, pane=pane, plan_id=plan_id, force=force)
        if r.get("status") == "ok":
            planned.plan = (r.get("data") or {}).get("plan") or plan

            def launch(token: str, expected: occupant.Expected) -> Result:
                r = self._call("handoff_launch", COMMAND_TTL, pane=pane, plan_id=plan_id, tmux_server=tmux_server,
                               token=token, expected=expected.to_wire())
                return Result(r.get("status", "unknown"), r.get("error"))

            done = handoff.outcome(replace(launch), plan["handle"], plan["to"])
        else:
            done = "failed", f"node {self.name} did not write the {plan['to']} session: {r.get('error')}"
        if done[0] == "failed":
            # Nothing was launched, so nothing reads the files.
            left = self._call("handoff_discard", COMMAND_TTL, pane=pane, plan_id=plan_id)
            if left.get("status") != "ok":
                log.warning("%s did not say that it removed the files of a switch that did not happen: %s",
                            self.name, left.get("error"))
        return _with_unused_copy(done, planned.plan)

    def gives_first_message(self) -> bool:
        return "first_message" in self.features

    def first_give(self, op_id: str, pane: str, tmux_server: str, token: str, plan_id: str, which: str) -> Result:
        r = self._call("first_give", DELIVER_TTL, op_id=op_id, pane=pane, tmux_server=tmux_server, token=token,
                       plan_id=plan_id, which=which)
        return Result(r.get("status", "unknown"), r.get("error"))

    def first_check(self, pane: str, session: str, plan_id: str, which: str) -> str:
        r = self._call("first_check", HANDOFF_TTL, pane=pane, session=session, plan_id=plan_id, which=which)
        found = (r.get("data") or {}).get("found")
        if r.get("status") != "ok" or found not in ("whole", "cut", "missing"):
            raise Unavailable(r.get("error") or f"node {self.name} gave an answer the hub cannot use")
        return found

    def names_agy_session(self) -> bool:
        return "agy_session" in self.features

    def agy_session(self, pane: str, token: str, plan_id: str | None = None, which: str | None = None) -> agy_session.Open:
        r = self._call("agy_session", HANDOFF_TTL, pane=pane, token=token, plan_id=plan_id, which=which)
        said = r.get("data") or {}
        session, process, found = said.get("session"), said.get("process"), said.get("found")
        if r.get("status") != "ok" or not (isinstance(session, str) and session and isinstance(process, str)) \
                or found not in (None, "whole", "cut", "missing"):
            raise Unavailable(r.get("error") or f"node {self.name} gave an answer the hub cannot use")
        return agy_session.Open(session, process, found)

    def kill(self, op_id: str, pane: str, tmux_server: str | None) -> Result:
        r = self._call("kill", COMMAND_TTL, op_id=op_id, pane=pane, tmux_server=tmux_server)
        return Result(r.get("status", "unknown"), r.get("error"))

    def send_key(self, op_id: str, pane: str, tmux_server: str | None, key: str, literal: bool = False, *,
                 purpose: str, flavor: str | None = None, expect: str | None = None) -> Result:
        if purpose != "owner" and "input_guard" not in self.features:
            return Result("failed", f"node {self.name} runs an older Buzz that types without checking the "
                                    "screen first; update Buzz on that machine")
        if purpose == "send_now" and purpose not in self.features:
            return Result("failed", f"node {self.name} runs an older Buzz that cannot see queued messages; "
                                    "update Buzz on that machine")
        if not literal and " " in key and "key_chords" not in self.features:
            return Result("failed", f"node {self.name} runs an older Buzz that cannot press the key chord "
                                    f"{key}; update Buzz on that machine")
        r = self._call("send_key", COMMAND_TTL, op_id=op_id, pane=pane, tmux_server=tmux_server, key=key,
                       literal=literal, purpose=purpose, flavor=flavor, expect=expect)
        return Result(r.get("status", "unknown"), r.get("error"))

    def tag_pane(self, op_id: str, pane: str, tmux_server: str | None, handle: str) -> Result:
        r = self._call("tag_pane", COMMAND_TTL, op_id=op_id, pane=pane, tmux_server=tmux_server, handle=handle)
        return Result(r.get("status", "unknown"), r.get("error"))

    def rename_window(self, op_id: str, pane: str, tmux_server: str | None, name: str) -> Result:
        r = self._call("rename_window", COMMAND_TTL, op_id=op_id, pane=pane, tmux_server=tmux_server, name=name)
        return Result(r.get("status", "unknown"), r.get("error"))

    def grow_pane(self, op_id: str, pane: str, tmux_server: str | None, rows: int) -> Grown:
        r = self._call("grow_pane", COMMAND_TTL, op_id=op_id, pane=pane, tmux_server=tmux_server, rows=rows)
        data = r.get("data") or {}
        return Grown(r.get("status", "unknown"), r.get("error"), data.get("rows"), data.get("layout"))

    def restore_layout(self, op_id: str, pane: str, tmux_server: str | None, layout: str) -> Result:
        r = self._call("restore_layout", COMMAND_TTL, op_id=op_id, pane=pane, tmux_server=tmux_server,
                       layout=layout)
        return Result(r.get("status", "unknown"), r.get("error"))
