"""Agent registration, lifecycle, metadata, and terminal routes."""

from __future__ import annotations

import asyncio
import secrets
import threading
import time
from typing import Callable, Literal

import anyio
from fastapi import Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .. import agy_session, db, handoff, harnesses, input_guard, model_switch, names, nodes, occupant, restart, restore, rex, transitions, tmux
from . import shell
from ..hub import TRANSITION, ActorFields, Busy, Hub, Looks, log, protocol_brief

RESTART_WAIT = 30.0


class RegisterReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tmux_pane: str = Field(min_length=1)
    agent_id: str | None = Field(
        default=None,
        description="Stable session identifier (e.g. Claude conversation UUID). "
        "This is the agent's 'real' identity across model changes.",
    )
    launch: str | None = Field(
        default=None,
        description="The token of the restart, switch or resume that started this process "
        "(its AGENT_SWARM_LAUNCH environment variable).",
    )
    harness_process: str | None = Field(
        default=None, max_length=100,
        description="The harness process this registration comes from, as \"pid:start time\". "
        "A restart or switch kills only that process.",
    )
    requested_user: str | None = Field(
        default=None,
        description="Preferred handle. Granted when it is free and well-formed; "
        "a handle held by another agent is a 409 rather than a silent "
        "reassignment. Omit to let the server pick from the name pool.",
    )
    model: str | None = Field(
        default=None,
        description="Model label for telemetry only (e.g. 'claude-opus-4-7'). "
        "Not used for identity.",
    )
    flavor: str | None = Field(
        default=None,
        description="Optional delivery flavor; controls default submit key behavior.",
    )
    node: str | None = Field(
        default=None,
        description="Machine the agent's pane lives on; the CLI sends "
        "$AGENT_SWARM_NODE or its short hostname. Recorded as metadata and "
        "defaults to the server's own machine.",
    )
    instructions: str | None = Field(
        default=None,
        description="Optional human guidance for peers talking to this agent.",
    )
    message_prefix: str | None = Field(
        default=None,
        description="Optional literal prefix inserted before each delivered message.",
    )
    submit_key: str | None = Field(
        default=None,
        description="Optional tmux submit key override (defaults to C-m).",
    )

    @field_validator("flavor")
    @classmethod
    def _plain_flavor(cls, v: str | None) -> str | None:
        # " codex" or "Pi" must name the harness, not fall back to defaults.
        return (v or "").strip().lower() or None


class RetireReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_ids: list[str] = Field(min_length=1)


class RestoringReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_ids: list[str] = Field(min_length=1)
    seconds: float = Field(ge=0, le=3600, description="How long the restore may still take; 0 when it is done.")


class RestoreLaunchReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    agent_id: str = Field(min_length=1, description="The session that is resumed.")
    flavor: str = Field(min_length=1)
    model: str | None = None
    cwd: str | None = Field(default=None, description="The folder it is resumed in.")
    tmux_pane: str = Field(description="The pane whose shell gets the command.")
    node: str | None = None


class RestoreEndedReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    launch: str = Field(min_length=1, description="The token that /recipients/restoring/launch gave.")
    node: str | None = None


class PruneReq(BaseModel):
    include_shells: bool = Field(
        default=False,
        description="Also drop registrations whose pane exists but only runs a bare shell.",
    )


class OwnerNoteReq(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(max_length=1000)


class StatusReq(ActorFields):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=200)


class RestartReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    force: bool = False
    dry_run: bool = True


class SwitchReq(ActorFields):
    model_config = ConfigDict(extra="forbid")

    to: Literal[*harnesses.HANDOFF_TARGETS] = Field(description="The harness to move the agent to.")
    model: str | None = Field(default=None, description="Optional model for the new harness.")
    max_chars: int | None = Field(default=None, ge=2000, le=2_000_000,
                                  description="How much conversation to carry over, in characters. "
                                              "Default: about a quarter of the target model's window.")
    force: bool = Field(default=False, description="Switch even when the agent is busy or holds a draft. "
                                                   "It never replaces a program other than the agent's.")
    rewrite: bool = Field(default=False, description="Allow the harness it is already on: its session is written again.")
    over_window: bool = Field(default=False, description="Switch even when the conversation would fill more "
                                                         "than half of the target model's window.")
    convert: bool = Field(default=False, description="Convert the conversation even when the agent could continue "
                                                     "a copy of its earlier session on that harness.")
    dry_run: bool = Field(default=False, description="Report the plan without writing or launching.")
    fingerprint: str | None = Field(default=None, max_length=200, description=(
        "`plan.fingerprint` of the dry run this switch applies. Required without dry_run: the switch is refused "
        "(409, with the new plan) when the agent, its session, its conversation or the options are not those of "
        "that plan. With force, the conversation may have gone on since."))


class SpawnReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    flavor: Literal[*harnesses.SPAWNABLE_FLAVORS] = "claude"
    model: str | None = Field(
        default=None,
        description="Optional harness model. Only honored when it is one of "
        "the harness's known models; otherwise the harness default is used.",
    )
    effort: str | None = Field(
        default=None, max_length=20,
        description="Optional reasoning effort for the new session, as the harness names its "
        "levels. Refused when the harness or the model does not offer it.",
    )
    node: str | None = Field(
        default=None,
        description="Machine to spawn on. Omitted means the server's own.",
    )
    cwd: str | None = Field(
        default=None,
        description="Folder to start in: one of the machine's AGENT_SWARM_SPAWN_DIRS. "
        "Omitted means the first of them, or the home folder when none are set.",
    )
    terminal: Literal[*nodes.TERMINALS] = Field(
        default="tmux",
        description="Terminal to start in: a tmux window, or a Rex block (needs a Rex "
        "server already running on that machine; see /api/spawn-options).",
    )


class TerminalReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str | None = Field(default=None, max_length=4000)
    key: str | None = None
    send_queued: bool = False


class ResumeReq(ActorFields):
    """Who is resuming the agent. The dashboard's plain resume sends no body."""

    model_config = ConfigDict(extra="forbid")

    source: bool = Field(default=False, description="After a failed switch: start the harness and session from before it.")
    apply: bool = Field(default=False, description="With source: go back even when that leaves messages behind.")


class SwitchModelReq(ActorFields):
    model_config = ConfigDict(extra="forbid")

    model: str | None = Field(
        default=None, min_length=1, max_length=200,
        description="The model to switch to, as the harness names it: a Claude "
        "alias or id (sonnet, claude-opus-5-5), a Codex slug, Pi's provider/id, an "
        "agy id or family (gemini-4-argon-medium, argon). Omitted keeps the model.",
    )
    effort: str | None = Field(
        default=None, min_length=1, max_length=20,
        description="The reasoning effort to set, as the harness names its levels "
        "(Pi: its thinking level). Omitted keeps the level. One of the two is required.",
    )


class AgentModelReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model: str | None = Field(
        default=None,
        max_length=120,
        description="Model label shown on the dashboard, e.g. claude-opus-4-7. "
        "Display only: the running agent is not switched. Blank clears it.",
    )


def _same_lineage(current: dict | None, node: str, pane: str, server: str | None, flavor: str | None,
                  session: str | None) -> bool:
    """Whether a registration continues the handle's harness: the same pane
    and harness, and the same session when both are known. Anything else
    (another pane, machine, harness or session) without a launch Buzz made is
    a different agent to its held messages."""
    if current is None:
        return True
    if (current.get("node"), current["tmux_pane"], current.get("tmux_server")) != (node, pane, server):
        return False
    if current.get("flavor") != flavor:
        return False
    return not (session and current.get("agent_id") and session != current["agent_id"])


def register_routes(app: FastAPI, hub: Hub) -> None:
    retirement_lock = threading.Lock()

    def _launch(started: db.held.Launch, run: Callable[[], nodes.Result | nodes.Spawned],
                record: Callable[[], None] | None = None):
        """(Re)spawn for a recorded launch, and record what is known of it
        (with `record`, when the node says that it runs). The record goes
        only when the node says that nothing was started."""
        try:
            result = run()
        except BaseException:
            db.held.mark_respawned(hub.conn, started.token, confirmed=False)
            raise
        if result.status == "failed":
            db.held.drop_launch(hub.conn, started.token)
        elif record is not None and result.ok:
            record()
        else:
            made = {"tmux_pane": result.pane, "tmux_server": result.tmux_server} if getattr(result, "pane", None) else {}
            db.held.mark_respawned(hub.conn, started.token, confirmed=result.ok, **made)
        return result

    def _own_row_or_403(request: Request, user_id: str) -> dict | None:
        """The recipient row, after checking a node token may touch it.

        A node may change only agents on its own machine. Moving an agent
        between machines, or clearing someone else's registration, is the
        owner's to do.
        """
        row = db.get_recipient(hub.conn, user_id)
        principal = request.state.principal
        if row is not None and principal.kind == "node" and row.get("node") != principal.node:
            raise HTTPException(
                status_code=403,
                detail={
                    "error": "agent belongs to another node",
                    "user_id": user_id,
                    "node": row.get("node"),
                    "authenticated": principal.node,
                },
            )
        return row

    def _node_failure(error: str, result) -> HTTPException:
        """502 when the node's outcome is unknown, 500 when it reported failure."""
        return HTTPException(
            status_code=502 if result.status == "unknown" else 500,
            detail={"error": error, "status": result.status, "detail": result.error},
        )

    def _wrong_terminal(node, spawned, asked: str) -> HTTPException:
        """The node made a pane in another terminal than the one asked for:
        a buzz-node older than this hub ignores the terminal and may follow
        its own AGENT_SWARM_SPAWN_TERMINAL. Close what it made, when its
        server is known, and refuse. "unknown" while the close is unconfirmed."""
        got = nodes.terminal_of(spawned.pane)
        why = (f"node {node.name} made a {got} window ({spawned.pane}) when asked for {asked}; its "
               "buzz-node is older than this hub. Update it and unset AGENT_SWARM_SPAWN_TERMINAL there")
        if not spawned.tmux_server:
            status, outcome = "unknown", "it was not closed (the node did not say which server made it); close it by hand"
        else:
            closed = node.kill(nodes.new_op_id(), spawned.pane, spawned.tmux_server)
            status = "failed" if closed.ok else "unknown"
            outcome = "it was closed" if closed.ok else f"closing it was not confirmed ({closed.error}); check for it"
        return HTTPException(status_code=502, detail={
            "error": "the agent's window is in the wrong terminal", "status": status, "detail": f"{why}. {outcome}",
        })

    def _not_running_or_409(recipient: dict, node: nodes.Node, running: str) -> None:
        """Within hub.transition: nothing of this agent runs, or may still
        start, so its session can be resumed."""
        user_id, pane = recipient["user_id"], recipient["tmux_pane"]
        snap = hub.snapshot_since(node, recipient)
        # A Rex agent while Rex is unknown may still be running: never start a copy.
        if snap is None or not snap.known(pane):
            raise HTTPException(status_code=409, detail={
                "error": f"node {recipient['node']} cannot be observed right now"})
        if hub.stale(recipient, snap.epoch(pane)) is None and pane in snap.live:
            raise HTTPException(status_code=409, detail={"error": running})
        if reason := hub.launch_may_run(user_id, node, snap):
            raise HTTPException(status_code=409, detail={"error": reason})
        if db.get_recipient(hub.conn, user_id)["registered_at"] != recipient["registered_at"]:
            raise HTTPException(status_code=409, detail={"error": f"{user_id} has just registered; try again"})

    def _begin_resume(recipient: dict, kind: str, pane: str, server: str | None,
                      failed: dict | None = None) -> db.held.Launch:
        """The launch first: from here on the agent's messages wait for the
        resumed harness to register from `pane`, even one that registers
        before the outcome is recorded. With `failed`, the launch of
        a switch, the session before it is resumed instead of the row's, and
        the row names it."""
        user_id, session = recipient["user_id"], failed["source"] if failed else recipient
        spec = harnesses.get(session["flavor"])
        launch = dict(
            node=recipient["node"], tmux_pane=pane, tmux_server=server, flavor=session["flavor"],
            expected_session=session["agent_id"],
            expected_argv=[spec.resume_flag, session["agent_id"]] if spec and spec.resume_flag else None)
        if failed:
            started = db.held.begin_return(hub.conn, recipient, failed, kind, **launch)
            if started is None:
                _failed_switch_or_409(recipient)  # says what changed, when it still shows
                raise HTTPException(status_code=409, detail={"error": f"{user_id} changed meanwhile; try again"})
            return started
        return db.held.begin_launch(hub.conn, user_id, kind, **launch)

    def _failed_switch_or_409(recipient: dict) -> dict:
        """The launch of the failed switch to go back from (its `source`)."""
        user_id = recipient["user_id"]
        failed = db.held.launch(hub.conn, user_id)
        source = db.held.ways_back(hub.conn).get(user_id)
        if source is None:
            raise HTTPException(status_code=409, detail={"error": f"{user_id} has no failed switch to go back from"})
        holder = db.lookup_user_by_agent_id(hub.conn, source["agent_id"])
        if holder not in (None, user_id):
            raise HTTPException(status_code=409, detail={
                "error": f"{holder} has the {source['flavor']} session from before the switch"})
        if db.is_retired(hub.conn, agent_id=source["agent_id"]):
            raise HTTPException(status_code=409, detail={
                "error": f"the {source['flavor']} session from before the switch has been retired"})
        return failed

    def _is_registered_as(row: dict, **claim) -> bool:
        return all(claim[k] == row[k] for k in ("node", "tmux_pane", "tmux_server", "flavor")) \
            and (claim["agent_id"] is None or row["agent_id"] in (None, claim["agent_id"]))

    def _may_register_now(user_id: str, **claim) -> bool:
        """While the agent is being started, replaced or stopped: only the
        agent as it is registered, or the harness being launched."""
        row = db.get_recipient(hub.conn, user_id)
        claim["flavor"] = claim["flavor"] or row["flavor"]
        if _is_registered_as(row, **claim):
            return True
        launch = db.held.launch(hub.conn, user_id)
        # A new window that is not known yet needs the token to be told from any other pane.
        fits = db.held.completes_launch if launch and launch["tmux_pane"] == db.held.NEW_PANE else db.held.claims_launch
        return fits(launch, **claim)

    @app.post("/register")
    def register(req: RegisterReq, request: Request):
        return _register(req, hub.claimed_node(request, req.node), lambda handle: _own_row_or_403(request, handle))

    def _register_launched(launch: dict, user_id: str, said: agy_session.Open) -> None:
        """Hub.register_launched: the agent has that conversation, or an
        HTTPException says why it cannot get it."""
        def still() -> None:
            now = db.held.launch(hub.conn, user_id)
            if now is None or (now["token"], now["state"]) != (launch["token"], "launching"):
                raise HTTPException(status_code=409, detail={"error": "it was started again meanwhile"})
            others = {db.lookup_user_by_agent_id(hub.conn, said.session)} | {
                handle for handle, source in db.held.ways_back(hub.conn).items() if source["agent_id"] == said.session}
            if others := others - {None, user_id}:
                raise HTTPException(status_code=409, detail={
                    "error": f"the conversation {said.session} belongs to {', '.join(sorted(others))}"})

        _register(RegisterReq(tmux_pane=launch["tmux_pane"], agent_id=said.session, launch=launch["token"], flavor="agy",
                              harness_process=said.process, node=launch["node"]),
                  hub.node_or_422(launch["node"]), lambda handle: None, only=user_id, still=still)

    hub.register_launched = _register_launched

    def _register(req: RegisterReq, node: nodes.Node, may_touch: Callable[[str], object], *,
                  only: str | None = None, still: Callable[[], None] = lambda: None):
        """`may_touch` raises for a row that is not the caller's to change.
        With `only`, no other agent is registered; `still` raises when that
        may not be done any more."""
        pane, label, server = hub.pane_ref(req.tmux_pane, node)
        if server is None:
            raise HTTPException(status_code=404, detail={
                "error": f"pane {req.tmux_pane} does not resolve on node {node.name}; "
                         "register from the agent's live pane or supply its --pane explicitly"
            })
        if node is hub.fleet.local and shell.is_shell(label):
            raise HTTPException(status_code=409, detail={"error": "the owner's shell is not an agent"})
        flavor_hint = req.flavor or (harnesses.infer_flavor(req.model) if req.model else None)

        def involved() -> list[tuple]:
            """The rows and launches that decide whose registration this is."""
            asked = (req.requested_user or "").strip().lower()
            return [(db.get_recipient(hub.conn, handle), (db.held.launch(hub.conn, handle) or {}).get("token"))
                    if handle else () for handle in (
                db.lookup_user_by_agent_id(hub.conn, req.agent_id) if req.agent_id else None,
                db.lookup_user_by_pane(hub.conn, node.name, pane, server),
                db.lookup_user_by_restored_label(hub.conn, node.name, label, flavor_hint, server)
                if label and flavor_hint else None,
                asked)]

        before = involved()
        still()
        existing_id = None
        session = req.agent_id or None
        looks: Looks = {}
        ended: set[str] = set()  # tokens of launches proven to be over

        def launch_in_the_way(handle: str) -> str | None:
            """Why this harness may not take `handle` now: its last launch
            never registered and may still run, and this is not it. The agent
            then counts as live, whatever its pane shows. That goes for the
            launched pane too: a late hook of the harness that was replaced
            there would end the wait for the new one."""
            launch, row = db.held.launch(hub.conn, handle), db.get_recipient(hub.conn, handle)
            if row is None or launch is None or launch["state"] != "launching":
                return None
            claim = dict(token=req.launch, node=node.name, tmux_pane=pane, tmux_server=server,
                         flavor=flavor_hint or row["flavor"], agent_id=req.agent_id or None)
            if _is_registered_as(row, **claim) or db.held.claims_launch(launch, **claim):
                return None
            where = hub.node_of(row)
            why = hub.launch_may_run(handle, where, hub.snapshot_since(where, row, looks))
            if why is None:
                ended.add(launch["token"])
            return why

        if session:
            if db.is_retired(hub.conn, agent_id=session):
                raise HTTPException(status_code=409, detail={"error": "this agent session has been retired"})
            existing_id = db.lookup_user_by_agent_id(hub.conn, session)
            if existing_id is not None:
                # A node naming another machine's agent is refused outright.
                may_touch(existing_id)
            if existing_id and (hub.live_elsewhere(existing_id, node.name, pane, server)
                                or launch_in_the_way(existing_id)):
                # A copy of a live agent's session in another pane: this pane
                # is its own agent. It does not record the id, which would
                # replace the live agent's (one row per session id).
                log.warning("pane %s runs a copy of %s's live session %s; not taking its record",
                            pane, existing_id, session[:8])
                existing_id = None
                session = None
        if existing_id is None:
            existing_id = db.lookup_user_by_pane(hub.conn, node.name, pane, server)
        if existing_id is None and server is not None and label and flavor_hint:
            existing_id = db.lookup_user_by_restored_label(
                hub.conn, node.name, label, flavor_hint, server
            )
            if existing_id and launch_in_the_way(existing_id):
                existing_id = None

        if existing_id is not None:
            may_touch(existing_id)
        if only is not None and existing_id != only:
            raise HTTPException(status_code=409, detail={"error": f"its pane is registered as {existing_id or 'no agent'}"})

        def _reservation_allows(handle: str | None) -> None:
            """A handle reserved for a named agent is that agent's alone.

            The registering agent has to say it is that one: leaving the id
            out does not make the handle anybody's, or a second agent on the
            same machine could take it.
            """
            row = db.get_recipient(hub.conn, handle) if handle else None
            if row and row.get("reserved") and row.get("agent_id"):
                if session != row["agent_id"]:
                    raise HTTPException(
                        status_code=409,
                        detail={
                            "error": "that handle is reserved for another agent",
                            "requested_user": handle,
                            "hint": f"register with --agent-id {row['agent_id']} to claim it",
                        },
                    )

        requested = None
        if req.requested_user is not None:
            try:
                requested = names.normalize_requested(req.requested_user)
            except names.InvalidName as e:
                raise HTTPException(
                    status_code=400,
                    detail={"error": str(e), "requested_user": req.requested_user},
                ) from e
            # A handle whose agent is offline can be reclaimed, so a restarted
            # agent gets its name and history back from a new pane; but only
            # on the machine it was on, unless the owner is doing it.
            if db.is_retired(hub.conn, archive_id=requested):
                raise HTTPException(status_code=409, detail={"error": "this handle is a retired archive"})
            may_touch(requested)
            if (
                db.name_taken_by_other(
                    hub.conn, requested, session, node.name, pane, server
                )
                and hub.is_alive(requested)
            ):
                raise HTTPException(
                    status_code=409,
                    detail={
                        "error": "name already taken by another agent",
                        "requested_user": requested,
                    },
                )

        _reservation_allows(requested or existing_id)

        # No input goes into the handle's pane while its registration
        # changes: a message checked for one registration is never typed
        # after another one took the handle.
        # The agent this pane holds now would lose its registration to it.
        touched = {h for h in (existing_id, requested, db.lookup_user_by_pane(hub.conn, node.name, pane, server)) if h}
        for handle in touched:
            if why := launch_in_the_way(handle):
                raise Busy(f"{TRANSITION.format(handle)}; register again when it ends"
                           if handle in hub.restarting else why)
        with hub.input_paused(*touched):
            # The locks can take a while, and all of the above was decided
            # before, panes included. Only a new request looks at it all again.
            if involved() != before:
                raise HTTPException(status_code=409, detail={
                    "error": "the agent's registration changed meanwhile; try again", "retry": True})
            still()
            renamed_from = None
            # Behind the pane locks, so none of these can begin meanwhile.
            with hub.restart_lock:
                moving = hub.restarting & touched
            for handle in moving:
                if touched != {handle} or existing_id != handle or not _may_register_now(
                        handle, token=req.launch, node=node.name, tmux_pane=pane, tmux_server=server,
                        flavor=flavor_hint, agent_id=session):
                    raise Busy(f"{TRANSITION.format(handle)}; register again when it ends")
            if requested is not None:
                # Honor the request, moving an already-registered agent's history
                # over when it is asking for a different handle than it holds.
                if existing_id is not None and existing_id != requested:
                    if db.get_recipient(hub.conn, requested) is not None:
                        raise HTTPException(
                            status_code=409,
                            detail={
                                "error": f"this pane is registered as {existing_id}; "
                                f"unregister it before claiming {requested}",
                                "requested_user": requested,
                            },
                        )
                    db.rename_recipient(hub.conn, existing_id, requested)
                    renamed_from = existing_id
                user_id = requested
            elif existing_id is not None:
                user_id = existing_id
            else:
                # A brand new registration has no stored flavor to fall back on,
                # so what the agent just told us is the whole picture.
                user_id = names.pick_unused(hub.conn)
            # A re-register that omits both model and flavor must not downgrade a
            # known harness to 'generic': the write COALESCEs, but only over NULL,
            # so fall back to what is already stored before defaulting.
            current = db.get_recipient(hub.conn, user_id)
            flavor = flavor_hint or (current["flavor"] if current else None) or harnesses.infer_flavor(None)
            submit_key = req.submit_key or harnesses.submit_key_for_flavor(flavor)
            # Only the session this registration names says which harness it is.
            claim = dict(token=req.launch, node=node.name, tmux_pane=pane, tmux_server=server, flavor=flavor,
                         agent_id=session)
            # The pending launch's own pane, harness and session keep the
            # agent's lineage, proved or not; its messages still wait for
            # the token (db.held.launch_registered).
            launch = db.held.launch(hub.conn, user_id)
            launched = db.held.claims_launch(launch, **claim)
            db.register(
                hub.conn,
                user_id,
                pane,
                session,
                req.model,
                flavor,
                req.instructions,
                req.message_prefix,
                submit_key,
                tmux_server=server,
                pane_label=label,
                # The node is wherever the pane was just resolved, so an agent that
                # re-registers from another machine moves with its handle.
                node=node.name,
                lineage=None if launched or _same_lineage(current, node.name, pane, server, flavor, session)
                else secrets.token_hex(8),
                harness_process=req.harness_process,
                ended_launch=launch["token"] if launch and launch["token"] in ended else None,
            )
            # Whatever it was before, this row is a live registration now.
            db.clear_reservation(hub.conn, user_id)
            node.tag_pane(nodes.new_op_id(), pane, server, user_id)
            hub.refresh_watch(node.name)
            registered = db.get_recipient(hub.conn, user_id)
            if registered:
                # The agent itself registering from its launched pane ends a
                # restart or switch; its held messages go out from the drainer.
                db.held.launch_registered(hub.conn, user_id, **claim)
                if db.held.held_count(hub.conn, user_id) or user_id in db.held.first_pending(hub.conn):
                    hub.wake_drain(user_id)
        peers = [r for r in hub.annotated_recipients() if r["user_id"] != user_id]
        worker = db.questions.queen_of(hub.conn, user_id)
        return {
            "ok": True,
            "user_id": user_id,
            "tmux_pane": pane,
            "pane_label": label,
            "node": registered["node"] if registered else req.node,
            "agent_id": registered["agent_id"] if registered else session,
            "model": registered["model"] if registered else req.model,
            "flavor": registered["flavor"] if registered else flavor,
            "instructions": registered["instructions"] if registered else req.instructions,
            "message_prefix": registered["message_prefix"] if registered else req.message_prefix,
            "submit_key": (
                registered["submit_key"] if registered and registered["submit_key"] else harnesses.DEFAULT_SUBMIT_KEY
            ),
            "assigned": requested is None,
            "requested_user": requested,
            "renamed_from": renamed_from,
            "owner_note": registered.get("owner_note") if registered else None,
            "protocol_brief": protocol_brief(
                user_id, peers, registered.get("owner_note") if registered else None,
                on_team=bool(registered and registered.get("team_id") is not None),
                asks_queen_of=worker and worker["team_id"],
                leads=any(t["queen"] == user_id for t in db.list_teams(hub.conn)),
            ),
        }

    @app.get("/recipients")
    def recipients(include_retired_sessions: bool = False):
        result = {"recipients": hub.annotated_recipients()}
        if include_retired_sessions:
            result["retired_sessions"] = [r["agent_id"] for r in db.retired_agents(hub.conn) if r["agent_id"]]
        return result

    @app.get("/whoami")
    def whoami(
        request: Request,
        tmux_pane: str | None = None,
        node: str | None = None,
        agent_id: str | None = None,
        pane_verified: bool | None = None,
        pane_in_tree: bool | None = None,
        harness: str | None = None,
    ):
        """Which agent, if any, the caller is: by its harness session id when
        it sends one, else by its pane (see Hub.resolve_caller).

        The pane is resolved on its own node and matched with that node's
        tmux server, so the same pane id on another machine, or from an
        earlier tmux, is never mistaken for this one.
        """
        owner_node = hub.claimed_node(request, node)
        user_id, how, why_not, (pane, label) = hub.resolve_caller(
            owner_node, tmux_pane, agent_id, pane_verified, pane_in_tree, harness
        )
        return {
            "user_id": user_id, "node": owner_node.name,
            "tmux_pane": pane, "pane_label": label,
            "identified_by": how if user_id else None, "detail": why_not,
            "owner_note": (db.get_recipient(hub.conn, user_id) or {}).get("owner_note") if user_id else None,
        }

    @app.post("/recipients/prune")
    def prune_recipients(req: PruneReq, _: None = Depends(hub.require_owner)):
        """Drop registrations that can't come back on their own.

        By default only panes that no longer exist are removed: a pane that
        still exists but runs a bare shell keeps its registration, so an agent
        restarted in that pane gets the same identity back.
        """
        removed, kept_offline = [], []
        looks: Looks = {}
        for r in hub.annotated_recipients():
            if r["alive"]:
                continue
            # A reservation has no pane to lose; it is dropped by name, with
            # unregister, not swept up here.
            if r.get("reserved"):
                kept_offline.append(r["user_id"])
                continue
            # Unobserved is not gone: only a node that answered can confirm
            # a pane is missing, so an agent on a node that is disconnected
            # or could not read its tmux is always kept.
            if not r["observed"]:
                kept_offline.append(r["user_id"])
                continue
            gone = "no longer exists" in r["offline_reason"]
            if gone or req.include_shells:
                try:
                    with hub.transition(r["user_id"]):
                        # Looked at again, for a launch that may still be
                        # starting; and removed only as it was before that
                        # look, since it can register meanwhile.
                        now = db.get_recipient(hub.conn, r["user_id"])
                        node = hub.node_of(r)
                        snap = hub.snapshot_since(node, now, looks) if hub.same_agent(now, r) else None
                        if snap is not None and snap.known(now["tmux_pane"]) \
                                and (why := hub.offline(now, node, snap)) \
                                and ("no longer exists" in why or req.include_shells) \
                                and hub.launch_may_run(r["user_id"], node, snap) is None \
                                and db.delete_recipient(hub.conn, now):
                            removed.append(r["user_id"])
                            hub.refresh_watch(r["node"])
                            continue
                except Busy:
                    pass
            kept_offline.append(r["user_id"])
        return {"ok": True, "removed": removed, "kept_offline": kept_offline}

    @app.post("/recipients/retire")
    def retire_recipients(req: RetireReq, _: None = Depends(hub.require_owner)):
        """Archive stopped agents. The bulk action never stops a running pane."""
        retired, live, unknown, failures = [], [], [], {}
        looks: Looks = {}
        for user_id in dict.fromkeys(req.user_ids):
            try:
                _retire(user_id, stop_live=False, looks=looks)
            except HTTPException as exc:
                if exc.status_code == 404:
                    unknown.append(user_id)
                elif exc.detail.get("live"):
                    live.append(user_id)
                else:
                    failures[user_id] = exc.detail["error"]
            else:
                retired.append(user_id)
        return {"ok": True, "retired": retired, "kept_live": live, "unknown": unknown,
                "failures": failures}

    @app.post("/recipients/restoring")
    def restoring(req: RestoringReq, request: Request):
        """`buzz restore` says which agents it is bringing back, so the hub
        does not report their old panes as lost meanwhile."""
        for user_id in req.user_ids:
            _own_row_or_403(request, user_id)
        hub.hold_deaths(req.user_ids, req.seconds)
        return {"ok": True}

    @app.post("/recipients/restoring/launch")
    def restoring_launch(req: RestoreLaunchReq, request: Request):
        """`buzz restore` is about to type a resume command into a pane of
        its own machine. Records that launch, under the same rules as a
        resume, and gives its token. Refused while another launch may still
        run in that pane or for that session. A session that no agent has
        becomes a stopped agent first."""
        node = hub.claimed_node(request, req.node)
        pane, _, server = hub.pane_ref(req.tmux_pane, node)
        if server is None:
            raise HTTPException(status_code=404, detail={
                "error": f"pane {req.tmux_pane} does not resolve on node {node.name}"})
        user_id = _agent_of_session(req, node)
        with hub.transition(user_id):
            recipient = _own_row_or_403(request, user_id)
            if recipient is None or recipient["agent_id"] != req.agent_id:
                raise HTTPException(status_code=409, detail={
                    "error": f"{user_id}'s registration changed meanwhile; try again"})
            if recipient["node"] != node.name:
                raise HTTPException(status_code=409, detail={
                    "error": f"{user_id} runs on {recipient['node']}; run restore there"})
            _not_running_or_409(recipient, node, f"{user_id} is already running")
            return {"ok": True, "launch": _reserve(recipient, node, pane, server)}

    # One restore at a time decides that a pane is free, and takes it.
    reserving = threading.Lock()

    def _agent_of_session(req: RestoreLaunchReq, node: nodes.Node) -> str:
        """The agent with this session, or a new stopped one. That one stays
        when the restore is refused, and the next try uses it."""
        while True:
            if user_id := db.lookup_user_by_agent_id(hub.conn, req.agent_id):
                return user_id
            if db.is_retired(hub.conn, agent_id=req.agent_id):
                raise HTTPException(status_code=409, detail={"error": "this agent session has been retired"})
            for launch in db.held.pending(hub.conn):
                if launch["expected_session"] == req.agent_id:  # a switch whose agent does not name it yet
                    raise HTTPException(status_code=409, detail={
                        "error": f"the last {launch['kind']} of {launch['user_id']} may still run this session"})
            for agent, source in db.held.ways_back(hub.conn).items():
                if source["agent_id"] == req.agent_id:
                    raise HTTPException(status_code=409, detail={
                        "error": f"this is {agent}'s session from before a failed switch; "
                                 f"`buzz resume {agent} --source` starts it again"})
            if agent := db.displaced(hub.conn, req.agent_id):
                raise HTTPException(status_code=409, detail={
                    "error": f"{agent} is going back from this session to the one before it; try again"})
            user_id = names.pick_unused(hub.conn)
            # All of this is checked again in the write; when it changed, look again.
            if db.add_stopped(hub.conn, user_id, agent_id=req.agent_id, flavor=req.flavor, model=req.model,
                              submit_key=harnesses.submit_key_for_flavor(req.flavor), cwd=req.cwd, node=node.name):
                return user_id

    def _reserve(recipient: dict, node: nodes.Node, pane: str, server: str) -> str:
        """Within hub.transition: record the launch once no other agent's
        launch may still run in this pane. A look at a machine can take
        seconds, so it is done outside the lock, and then all is compared
        again."""
        over: set[str] = set()
        while True:
            with reserving:
                holder = db.lookup_user_by_pane(hub.conn, node.name, pane, server)
                launch = next((p for p in db.held.pending(hub.conn) if p["token"] not in over
                               and p["user_id"] != recipient["user_id"] and (
                    p["user_id"] == holder or (p["node"], p["tmux_pane"]) == (node.name, pane))), None)
                if launch is None:
                    return _begin_resume(recipient, "restore", pane, server).token
            row = db.get_recipient(hub.conn, launch["user_id"])
            where = hub.fleet.get(launch["node"])
            if row and (reason := hub.launch_may_run(row["user_id"], where, hub.snapshot_since(where, row))):
                raise HTTPException(status_code=409, detail={"error": reason})
            over.add(launch["token"])

    @app.post("/recipients/restoring/ended")
    def restoring_ended(req: RestoreEndedReq, request: Request):
        """`buzz restore` saw that a launch is over: its command was never
        run, or its harness ended before it registered."""
        node = hub.claimed_node(request, req.node)
        user_id = db.held.drop_restore(hub.conn, req.launch, node.name)
        if user_id is not None:
            hub.wake_drain(user_id)
        return {"ok": True, "ended": user_id is not None}

    @app.delete("/recipients/{user_id}")
    def unregister(user_id: str, request: Request, force: bool = False):
        """Remove a registration. Refused while its last launch may still
        run: that harness would come back under another handle. `force`
        removes it even so, for a machine that will not answer again."""
        with hub.transition(user_id):
            row = _own_row_or_403(request, user_id)
            if row is None:
                raise HTTPException(status_code=404, detail="recipient not registered")
            launch = db.held.launch(hub.conn, user_id)
            pending = launch is not None and launch["state"] == "launching"
            if pending and not force:
                node = hub.node_of(row)
                if may_run := hub.launch_may_run(user_id, node, hub.snapshot_since(node, row)):
                    raise HTTPException(status_code=409, detail={
                        "error": f"{may_run}. To remove the registration anyway, use --force"})
            # Forced, it does not wait to learn whether the launch is over, so it warns.
            if not db.delete_recipient(hub.conn, row):
                raise HTTPException(status_code=409, detail={
                    "error": f"{user_id}'s registration changed meanwhile; try again"})
        hub.refresh_watch(row["node"])
        return {"ok": True, "user_id": user_id, **({"warning": (
            f"the last {launch['kind']} of {user_id} never registered and may still run. If it does, it registers "
            f"under a new handle and does not get {user_id}'s messages")} if pending and force else {})}

    @app.put("/agents/{user_id}/owner-note")
    def owner_note(user_id: str, req: OwnerNoteReq, _: None = Depends(hub.require_owner)):
        recipient = db.set_owner_note(hub.conn, user_id, " ".join(req.text.split()))
        if recipient is None:
            raise HTTPException(status_code=404, detail={"error": "unknown agent"})
        return {"ok": True, "owner_note": recipient["owner_note"]}

    @app.post("/status")
    def set_status(req: StatusReq, request: Request):
        """An agent says, in a line, what it is working on."""
        node = hub.claimed_node(request, req.node)
        user_id = hub.caller(node, req.tmux_pane, req.agent_id, req.pane_verified, req.pane_in_tree, req.harness)
        text = " ".join(req.text.split())
        if not text:
            raise HTTPException(status_code=422, detail={"error": "status is empty"})
        db.record_summary(hub.conn, user_id, text, "agent")
        return {"ok": True, "user_id": user_id, "status": text}

    @app.get("/api/spawn-options")
    def spawn_options(_: None = Depends(hub.require_owner)):
        """The harnesses a spawn can start, the models a switch to each can
        take, and per connected machine the terminals a spawn can use, each
        with why it cannot now."""
        terminals = {}
        for name in hub.fleet.names():
            node = hub.fleet.get(name)
            if node is not None:
                terminals[name] = [{"name": t, "available": why is None, "reason": why}
                                   for t, why in node.terminals().items()]
        return {"harnesses": harnesses.spawn_options(), "switch_models": handoff.switch_models(),
                "terminals": terminals}

    @app.post("/agents/spawn")
    def agents_spawn(req: SpawnReq, _: None = Depends(hub.require_owner)):
        # Only record the model when it is one that actually launched.
        spec = harnesses.HARNESSES.get(req.flavor)
        model = req.model if (spec and req.model in spec.models) else None
        effort = (req.effort or "").strip().lower() or None
        if effort is not None:
            if req.model and model is None:
                # The level would be checked against, and applied to, some other model.
                raise HTTPException(
                    status_code=422,
                    detail={"error": f"{req.model} is not a model {req.flavor} lists, so the effort "
                            "cannot be checked against it", "models": spec.models if spec else []},
                )
            try:
                harnesses.check_effort(req.flavor, effort, model)
                if req.flavor == "agy":
                    # agy's level is the end of its model id.
                    model = harnesses.agy_with_effort(model, effort)
            except harnesses.EffortRefused as e:
                raise HTTPException(status_code=422, detail={"error": str(e), "efforts": e.levels}) from e
        command = harnesses.spawn_launch_command(req.flavor, model, effort=effort)
        node = hub.node_or_422(req.node)
        dirs = node.spawn_dirs
        if req.cwd is not None and req.cwd not in dirs:
            raise HTTPException(
                status_code=422,
                detail={"error": f"{req.cwd} is not a start folder on {node.name}", "spawn_dirs": dirs},
            )
        # Only Rex is probed: a tmux spawn never waits on, or breaks with, Rex.
        why = node.terminals().get(req.terminal) if req.terminal != "tmux" else None
        if why is not None:
            raise HTTPException(
                status_code=422, detail={"error": f"cannot start in {req.terminal} on {node.name}: {why}"},
            )
        cwd = req.cwd or (dirs[0] if dirs else None)
        spawned = node.spawn(nodes.new_op_id(), command, cwd, terminal=req.terminal)
        if spawned.pane is None:
            # Unknown with no pane: nothing to register, and a retry could
            # leave a second window behind, so the caller decides.
            raise _node_failure(f"could not create a {req.terminal} window", spawned)
        if nodes.terminal_of(spawned.pane) != req.terminal:
            raise _wrong_terminal(node, spawned, req.terminal)
        pane = spawned.pane
        user_id = names.pick_unused(hub.conn)
        label, server = spawned.label or pane, spawned.tmux_server
        db.register(
            hub.conn,
            user_id,
            pane,
            None,
            model,
            req.flavor,
            None,
            None,
            harnesses.submit_key_for_flavor(req.flavor),
            tmux_server=server,
            pane_label=label,
            node=node.name,
        )
        if effort is not None:
            db.set_recipient_effort(hub.conn, user_id, effort, pinned=True)
        node.tag_pane(nodes.new_op_id(), pane, server, user_id)
        node.rename_window(nodes.new_op_id(), pane, server, user_id)
        hub.refresh_watch(node.name)
        return {
            "ok": True, "user_id": user_id, "tmux_pane": pane, "pane_label": label,
            "node": node.name,
            # "unknown": the window exists and is registered, but whether the
            # harness launched in it did not report back.
            "launch": "ok" if spawned.ok else spawned.status,
            "launch_error": spawned.error,
            "flavor": req.flavor, "model": model, "effort": effort, "cwd": cwd,
            # Pi lists a model's levels only inside a session, and at launch
            # it takes the nearest level the model has without saying so.
            **({"effort_note": f"Pi takes the nearest level its model offers; `buzz model {user_id}` "
                               "shows the level it took"} if effort and req.flavor == "pi" else {}),
        }

    def _expected(row: dict, force: bool, planned: str | None = None) -> occupant.Expected:
        return occupant.Expected.of(row, hub.registry.get(row["user_id"]), force, planned)

    def _begin_restart(user_id: str, req: RestartReq, request: Request):
        """Plan a restart and respawn the pane.

        Returns (response, None) when there is nothing to wait for, or
        (None, (row, node, pane, token)) once the pane is respawned: the
        caller then waits for that launch to register.
        """
        row = _own_row_or_403(request, user_id)
        if row is None:
            raise HTTPException(status_code=404, detail={"error": "unknown agent"})
        node = hub.node_of(row)
        snap = hub.try_snapshot(node)

        def skipped(reason: str, forceable_activity: str | None = None):
            result = {"ok": True, "status": "skipped", "user_id": user_id, "reason": reason}
            if forceable_activity is not None:
                result.update(forceable=True, activity=forceable_activity)
            return result, None

        if node is None or snap is None:
            return skipped(f"cannot observe tmux on node {row['node']}")
        epoch = snap.epoch(row["tmux_pane"])
        if row.get("reserved") or not epoch or hub.stale(row, epoch):
            return skipped("its pane is not verified on the current tmux server")
        pane = row["tmux_pane"]
        observed = snap.table.get(pane)
        item = restart.plan(
            {**row, "activity": hub.registry.get(user_id)},
            observed if observed and observed.get("command") else None,
            node.name, epoch, force=req.force,
        )
        if item.forceable_activity and (refused := node.check_respawn(pane, epoch, _expected(row, True))):
            # Force would not help: never offer it.
            return skipped(refused.reason)
        if item.skip:
            return skipped(item.skip, item.forceable_activity)
        if refused := node.check_respawn(pane, epoch, _expected(row, req.force)):
            return skipped(refused.reason, "idle" if refused.forceable else None)
        if req.dry_run:
            return {"ok": True, "status": "planned", "user_id": user_id,
                    "node": node.name, "pane": pane, "launch": item.launch}, None

        try:
            with hub.transition(user_id), hub.ending(user_id):
                current = db.get_recipient(hub.conn, user_id)
                if not hub.same_agent(current, row) or current["registered_at"] != row["registered_at"]:
                    return skipped("its registration changed while planning; try again")
                # Nothing new is typed while the transcript is read.
                if gap := transitions.history_gap(hub.conn, current, node):
                    return skipped(gap)
                # Another machine can take seconds to answer.
                after = db.get_recipient(hub.conn, user_id)
                if not hub.same_agent(after, current) or after["registered_at"] != current["registered_at"]:
                    return skipped("its registration changed while its messages were checked; try again")
                # Recorded before the respawn: from here on the agent's messages
                # wait for the new harness to register from this pane.
                spec = harnesses.get(row.get("flavor"))
                started = db.held.begin_launch(
                    hub.conn, user_id, "restart", node=current["node"], tmux_pane=pane,
                    tmux_server=current.get("tmux_server"), flavor=row["flavor"],
                    expected_session=row.get("agent_id"),
                    expected_argv=[spec.resume_flag, row["agent_id"]] if spec and row.get("agent_id") else None,
                )
                result = _launch(started, lambda: node.respawn(
                    nodes.new_op_id(), pane, epoch, item.cwd, db.held.launch_command(item.command, started),
                    _expected(current, req.force)))
                if not result.ok:
                    return {"ok": False, "status": result.status, "user_id": user_id, "reason": result.error}, None
                hub.registry.pop(user_id, None)
        except Busy as busy:
            return skipped(busy.reason)
        return None, (row, node, pane, started.token)

    def _became(token: str) -> tuple[str, str | None] | None:
        """"registered" or "superseded", or None while the launch waits."""
        launch = db.held.launch_with(hub.conn, token)
        if launch is None:
            return "superseded", "another restart, switch or resume replaced this one"
        return ("registered", None) if launch["state"] == "registered" else None

    async def _await_launch(token: str, node: nodes.Node, row: dict) -> tuple[str, str | None]:
        """What became of a respawned launch, within RESTART_WAIT: (status, why).

        "registered"; "superseded" by a later launch; "failed" when its
        harness has ended; "blocked" at a prompt; else "waiting". Sleeps on
        the event loop, so many of these at once do not hold a worker
        thread each. The launch is read last, so the answer is about this
        launch and not about a later one.
        """
        def look() -> tuple[str, str | None] | None:
            return _became(token)

        def look_at_pane() -> tuple[str, str | None] | None:
            if node is hub.fleet.local and occupant.launch_ended(row["tmux_pane"], token):
                return look() or ("failed", "its harness started and ended; see the pane")
            prompt = hub.blocking_prompt_error(node, row)
            if prompt and "cannot observe" not in prompt:
                return look() or ("blocked", prompt)
            return look()

        began, looked = time.monotonic(), 0
        while (waited := time.monotonic() - began) < RESTART_WAIT:
            # The pane once a second. A remote one may still show the old screen.
            pane_too = node is hub.fleet.local and int(waited) > looked
            looked = int(waited)
            if found := await anyio.to_thread.run_sync(look_at_pane if pane_too else look):
                return found
            await asyncio.sleep(0.25)
        return await anyio.to_thread.run_sync(look_at_pane) or ("waiting", None)

    @app.post("/agents/{user_id}/restart")
    async def agents_restart(user_id: str, req: RestartReq, request: Request):
        response, waiting = await anyio.to_thread.run_sync(_begin_restart, user_id, req, request)
        if waiting is None:
            return response
        row, node, pane, token = waiting
        status, why = await _await_launch(token, node, row)
        if status == "registered":
            return {"ok": True, "status": "restarted", "user_id": user_id, "node": node.name, "pane": pane}
        if status == "failed":
            why = f"{why}. Its messages are held"
        elif status == "waiting" and row.get("flavor") == "agy":
            # agy registers only on its first turn. Its messages stay
            # held; the node types the first only once it sees the
            # resumed session in front with an empty input box.
            return {"ok": True, "status": "registering", "user_id": user_id,
                    "node": node.name, "pane": pane,
                    "reason": "respawned; agy registers on its first turn. Its messages wait until the "
                              "resumed session is in front"}
        elif status == "waiting":
            launch = await anyio.to_thread.run_sync(db.held.launch_with, hub.conn, token)
            missing = db.held.missing_token(launch)
            status = "unknown"
            why = (f"pane respawned, but {missing}; its messages are held until it does" if missing else
                   f"pane respawned but the session did not re-register within {RESTART_WAIT:g}s; "
                   "its messages are held until it does")
        return {"ok": False, "status": status, "user_id": user_id, "reason": why}

    @app.post("/agents/{user_id}/resume")
    def agents_resume(user_id: str, request: Request, req: ResumeReq | None = None):
        """Start a stopped agent's own session again in a new window, in the
        folder it last ran in, on its own machine. It keeps its handle,
        conversation, tasks and history. Its old pane is left alone. The
        owner, the agent's queen or the swarm supervisor may resume it.

        `source` goes back after a switch whose harness never registered, or
        registered but has not named its session yet (agy can), so that it
        cannot be resumed or switched: the session from before it starts, as
        it was. It needs the same proof that nothing of the agent runs, and
        never happens by itself. That session does not have the messages the
        agent got since the switch: when there are any, nothing starts
        without `apply`, and the answer says how many."""
        req = req or ResumeReq()
        actor = hub.admin_actor(request, req, user_id)
        with hub.transition(user_id):
            recipient = hub.agent_or_404(user_id)
            role = hub.manager_or_403(actor, recipient, "resume")
            failed = _failed_switch_or_409(recipient) if req.source else None
            source = failed["source"] if failed else None
            session = {**recipient, **(source or {})}
            if not session.get("agent_id") or not session.get("flavor"):
                raise HTTPException(status_code=409, detail={"error": f"{user_id} has no saved session to resume"})
            node = hub.node_of(recipient)
            if node is None:
                raise HTTPException(status_code=409, detail={"error": f"node {recipient['node']} is not connected"})
            _not_running_or_409(recipient, node, f"{recipient['flavor']} still runs in {user_id}'s pane; "
                                f"`buzz stop {user_id}` ends it" if source else f"{user_id} is already running")
            cwd = recipient.get("cwd")
            if not cwd and node is hub.fleet.local:
                place = restore.saved_place(restore.SNAPSHOT_DIR, session["agent_id"])
                cwd = place[2]["cwd"] if place else None
            if not cwd:
                raise HTTPException(
                    status_code=409, detail={"error": f"the hub does not know which folder {user_id} ran in"}
                )
            command = restore.resume_command(session)
            if command is None:
                raise HTTPException(status_code=409, detail={"error": f"no resume command for {session['flavor']}"})
            # Back in the terminal it ran in: a Rex agent in a new Rex block.
            terminal = nodes.terminal_of(recipient["tmux_pane"])
            why = node.terminals().get(terminal) if terminal != "tmux" else None
            if why is not None:
                raise HTTPException(status_code=409, detail={"error": f"cannot resume {user_id} in {terminal}: {why}"})
            if reason := hub.still_manages(actor, role, user_id):
                raise HTTPException(status_code=403, detail={"error": f"{reason}; {user_id} was not resumed"})
            left_behind = db.held.taken_in_since_switch(hub.conn, user_id) if source else 0
            if left_behind and not req.apply:
                return {"ok": True, "status": "planned", "user_id": user_id, "to": source["flavor"],
                        "left": recipient["flavor"], "left_behind": left_behind}
            hub.hold_deaths([user_id], RESTART_WAIT)
            started = _begin_resume(recipient, "resume", db.held.NEW_PANE, None, failed)
            spawned = _launch(started, lambda: node.spawn(
                nodes.new_op_id(), db.held.launch_command(command, started), cwd, resume=True, terminal=terminal))
            if spawned.pane is None:
                raise _node_failure(f"could not create a {terminal} window" + (f": {spawned.error}" if spawned.error else ""), spawned)
            if nodes.terminal_of(spawned.pane) != terminal:
                refused = _wrong_terminal(node, spawned, terminal)
                if refused.detail["status"] == "failed":  # it was closed
                    db.held.drop_launch(hub.conn, started.token)
                raise refused
            pane, label, server = spawned.pane, spawned.label or spawned.pane, spawned.tmux_server
            # Bound to the new pane now, so the harness's own registration from
            # there finds this handle by its session id.
            db.register(hub.conn, user_id, pane, tmux_server=server, pane_label=label, node=node.name)
            node.tag_pane(nodes.new_op_id(), pane, server, user_id)
            node.rename_window(nodes.new_op_id(), pane, server, user_id)
            hub.refresh_watch(node.name)
            hub.audit_supervisor(role, actor, recipient, f"resumed {user_id}"
                                 + (f" on {source['flavor']}, from before its failed switch" if source else ""))
            return {
                "ok": True, "user_id": user_id, "tmux_pane": pane, "pane_label": label, "node": node.name,
                "launch": "ok" if spawned.ok else spawned.status, "launch_error": spawned.error,
                "cwd": cwd,
            }

    @app.post("/agents/{user_id}/stop")
    def agents_stop(user_id: str, _: None = Depends(hub.require_owner)):
        with hub.transition(user_id):
            return _stop_agent(hub.agent_or_404(user_id))

    def _stop_agent(recipient: dict, *, stop_live: bool = True, looks: Looks | None = None) -> dict:
        """Within hub.transition."""
        user_id = recipient["user_id"]
        pane = recipient["tmux_pane"]
        node = hub.node_of(recipient)
        if node is None:
            raise HTTPException(
                status_code=409,
                detail={"error": f"node {recipient['node']} is not connected"},
            )
        snap = hub.try_snapshot(node)
        if snap is None or not snap.known(pane):
            raise HTTPException(
                status_code=409,
                detail={"error": f"node {recipient['node']} cannot be observed right now"},
            )
        def ended(snap: nodes.PaneSnapshot) -> bool:
            return bool(hub.stale(recipient, snap.epoch(pane))) or pane not in snap.live

        # A pane that is gone, or that only holds a bare shell, has no agent
        # to stop; leave the shell (and the registration) alone. Said only
        # on a look that is recent enough, and not of a launch that may
        # still be starting there.
        if ended(snap):
            snap = hub.snapshot_since(node, recipient, looks)
            if snap is None or not snap.known(pane):
                raise HTTPException(status_code=409, detail={
                    "error": f"node {recipient['node']} cannot be observed right now"})
        if ended(snap):
            if reason := hub.launch_may_run(user_id, node, snap):
                raise HTTPException(status_code=409, detail={"error": reason})
            if db.get_recipient(hub.conn, user_id) != recipient:
                raise HTTPException(status_code=409, detail={
                    "error": f"{user_id}'s registration changed meanwhile; try again"})
            return {
                "ok": True, "user_id": user_id, "tmux_pane": pane,
                "already_stopped": True,
            }
        if not stop_live:
            raise HTTPException(status_code=409, detail={"error": "agent is still running", "live": True})
        with hub.ending(user_id):
            killed = node.kill(nodes.new_op_id(), pane, recipient.get("tmux_server"))
        if not killed.ok:
            raise _node_failure("could not stop tmux pane", killed)
        return {
            "ok": True, "user_id": user_id, "tmux_pane": pane,
            "already_stopped": False,
        }

    def _retire(user_id: str, *, stop_live: bool, looks: Looks | None = None) -> dict:
        with retirement_lock, hub.transition(user_id):
            recipient = hub.agent_or_404(user_id)
            stopped = _stop_agent(recipient, stop_live=stop_live, looks=looks)
            archived = db.retire_recipient(hub.conn, recipient)
            if archived is None:
                raise HTTPException(status_code=409, detail={"error": "registration changed during retirement"})
            hub.registry.pop(user_id, None)
            hub.refresh_watch(recipient["node"])
            return {**stopped, **archived}

    @app.post("/agents/{user_id}/retire")
    def agents_retire(user_id: str, _: None = Depends(hub.require_owner)):
        return _retire(user_id, stop_live=True)

    @app.post("/agents/{user_id}/switch")
    async def agents_switch(user_id: str, req: SwitchReq, request: Request):
        """Move an agent to another harness in its own pane, keeping its conversation.

        Reads the source harness's transcript, writes a new resumable session in
        the target's format, respawns the pane and launches the target harness
        on that session. The source transcript is only read. The agent's node
        does all of this on its own machine. The owner, the agent's queen or
        the swarm supervisor may switch it, and an agent may switch itself.

        `status` says how far it came: "switched" (it registered),
        "registering" or "blocked" at a prompt (200, with a warning), or
        "failed", "unknown" or "superseded" (502).
        """
        response, waiting = await anyio.to_thread.run_sync(_begin_switch, user_id, req, request)
        if waiting is None:
            return response
        row, node, item, token = waiting
        status, why = await _await_launch(token, node, row)
        if status == "waiting":
            status, why = await anyio.to_thread.run_sync(_still_starting, token, node, row, req.to)
        done = {"ok": True, "applied": True, "status": "switched", "plan": item.plan}
        if status == "registered":
            return done
        if status != "superseded":
            why = (f"{why}. {user_id}'s messages are held until {req.to} registers. If it never comes up, "
                   f"`buzz resume {user_id} --source` starts {row['flavor']} again")
        if status in ("blocked", "registering"):
            return {**done, "status": status, "warning": why}
        raise HTTPException(status_code=502, detail={
            "error": f"{user_id} was switched to {req.to}, but {why}" if status != "superseded" else why,
            "status": status, "plan": item.plan})

    def _still_starting(token: str, node: nodes.Node, row: dict, flavor: str) -> tuple[str, str | None]:
        """A launched harness that has not registered in time: does it run?
        The launch is read after the pane, as in _await_launch."""
        snap = hub.try_snapshot(node, fresh=True)
        front = (snap.table.get(row["tmux_pane"]) or {}).get("command") if snap else None
        if became := _became(token):
            return became
        if front and tmux.harness_matches(flavor, front):
            if why := hub.conversation_waits(db.held.launch_with(hub.conn, token)):
                return "registering", why
            return "registering", f"{flavor} runs but has not registered yet; it may wait for a login or a first turn"
        return "unknown", (f"it did not register within {RESTART_WAIT:g}s and "
                           + (f"{front} is in front in its pane" if front else "its pane cannot be seen")
                           + "; it may still start")

    def _begin_switch(user_id: str, req: SwitchReq, request: Request):
        """Plan a switch, respawn the pane and record the target.

        Returns (response, None) for a dry run, or (None, (row, node, plan,
        token)) once the pane is respawned.
        """
        actor = hub.admin_actor(request, req, user_id)
        row = hub.agent_or_404(user_id)
        role = "self" if actor == user_id else hub.manager_or_403(actor, row, "switch")
        if rex.is_block(row["tmux_pane"]):
            # Checked before any handoff session is written.
            raise HTTPException(status_code=409, detail={"error": rex.NO_RESTART})
        node = hub.node_of(row)
        if node is None:
            raise HTTPException(status_code=409, detail={"error": f"node {row['node']} is not connected"})
        if why := node.no_handoff():
            raise HTTPException(status_code=409, detail={"error": why})
        snap = hub.try_snapshot(node)
        if snap is None:
            raise HTTPException(status_code=409, detail={"error": f"{node.name} cannot be observed right now"})
        if hub.stale(row, snap.epoch(row["tmux_pane"])) or row["tmux_pane"] not in snap.live:
            raise HTTPException(status_code=409, detail={
                "error": f"{user_id} is not running; `buzz restore {user_id}` starts it again"})
        # The fence goes up before the transcript is read: from here on new
        # messages are held for the new harness, and nothing is typed.
        with hub.transition(user_id), hub.ending(user_id):
            # Messages the agent sends after this one mean it is still at work.
            mark = db.newest_message_id(hub.conn)
            cwd = row.get("cwd")
            if not cwd and node is hub.fleet.local:
                place = restore.saved_place(restore.SNAPSHOT_DIR, row.get("agent_id") or "")
                cwd = place[2]["cwd"] if place else None
            # Before the plan reads the transcript: what is found now is in the
            # plan too. Found after it, a message could count as seen and be
            # missing from the new session.
            gap = None if req.dry_run else transitions.history_gap(hub.conn, row, node)
            status = (hub.registry.get(user_id) or {}).get("status")
            try:
                item = node.handoff_plan(
                    {**row, "cwd": cwd, "status": status},
                    {"to": req.to, "model": req.model, "max_chars": req.max_chars, "force": req.force,
                     "rewrite": req.rewrite, "over_window": req.over_window, "convert": req.convert,
                     # An older node does not know this option.
                     **({"give_message": True} if node.gives_first_message() else {})},
                    _expected(row, req.force), dry_run=req.dry_run, fingerprint=req.fingerprint)
            except nodes.Unavailable as error:
                raise HTTPException(status_code=409, detail={"error": str(error)}) from error
            wrong = item.wrong
            if item.plan["skip"] and wrong is None:
                raise HTTPException(status_code=409, detail={"error": item.plan["skip"], "plan": item.plan})
            if wrong is None and (refused := node.check_respawn(
                    row["tmux_pane"], row["tmux_server"], _expected(row, req.force, item.process))):
                wrong = refused.reason
            if wrong:
                raise HTTPException(status_code=409, detail={"error": wrong, "plan": item.plan})
            if item.changed:
                raise HTTPException(status_code=409, detail={
                    "error": f"{item.changed}; nothing was switched. Look at the new plan, then switch again",
                    "changed": True, "plan": item.plan})
            if gap:
                raise HTTPException(status_code=409, detail={"error": gap, "plan": item.plan})
            if req.dry_run:
                return {"ok": True, "applied": False, "plan": item.plan}, None

            launched: list[db.held.Launch] = []
            recorded: list[bool] = []

            def replace(launch: nodes.Launcher) -> nodes.Result:
                # Reading and writing a long transcript takes seconds; check the
                # agent again right before its pane is replaced.
                if reason := _switch_changed(user_id, row, mark, req.force):
                    return nodes.Result("failed", f"{reason}; nothing was switched, try again")
                if reason := hub.still_manages(actor, role, user_id):
                    return nodes.Result("failed", f"{reason}; nothing was switched")
                # The session its harness will register with. A new agy makes its
                # own at its first turn; of a copy that agy made, the id is known.
                copied = item.plan.get("copied")
                session = copied if item.plan["route"] == "seed" else item.plan["session_id"]
                started = db.held.begin_switch(
                    hub.conn, row, node=row["node"], tmux_pane=row["tmux_pane"],
                    tmux_server=row.get("tmux_server"), flavor=req.to,
                    expected_session=session,
                    expected_argv=[harnesses.HARNESSES["agy"].resume_flag, copied] if copied else None,
                    first=item.plan["session_id"] if item.plan.get("given") else None,
                )
                if started is None:
                    return nodes.Result("failed", f"{user_id}'s registration changed while the switch was prepared; "
                                                  "nothing was switched, try again")
                launched.append(started)

                def record() -> None:
                    # Before the fence lifts, so nothing aimed at the old harness
                    # (a key press) reads the old flavor for the new pane.
                    try:
                        recorded.append(db.held.record_switch(
                            hub.conn, started.token, row, req.to, session, req.model,
                            harnesses.submit_key_for_flavor(req.to)))
                    except Exception as error:
                        log.exception("the switch of %s to %s was not recorded", user_id, req.to)
                        raise HTTPException(status_code=500, detail={
                            "error": f"{req.to} was launched for {user_id}, but the hub could not record it: {error}. "
                                     f"Its messages are held until {req.to} registers",
                            "status": "unknown", "plan": item.plan}) from error

                return _launch(started, lambda: launch(
                    started.token, _expected(row, req.force, item.process)), record)

            status, why = node.handoff_apply(item, snap.epoch(row["tmux_pane"]), replace, force=req.force)
            if status == "ok":
                hub.registry.pop(user_id, None)
        if status != "ok":
            raise HTTPException(status_code=502, detail={"error": why, "status": status, "plan": item.plan})
        hub.refresh_watch(node.name)
        hub.audit_supervisor(role, actor, row, f"switched {user_id} to {req.to}"
                             + (f" ({req.model})" if req.model else ""))
        if recorded != [True]:
            raise HTTPException(status_code=502, detail={
                "error": f"{req.to} was launched, but {user_id}'s registration changed meanwhile and does not name it. "
                         f"Its messages are held until {req.to} registers",
                "status": "unknown", "plan": item.plan})
        return None, (row, node, item, launched[0].token)

    def _switch_changed(user_id: str, row: dict, mark: int, force: bool) -> str | None:
        """Why the agent is no longer the one the switch planned for, or None."""
        current = db.get_recipient(hub.conn, user_id)
        if not hub.same_agent(current, row) or current["registered_at"] != row["registered_at"] \
                or current["flavor"] != row["flavor"]:
            return f"{user_id}'s registration changed while the switch was prepared"
        if hub.conn.execute("SELECT 1 FROM messages WHERE id>? AND sender=? LIMIT 1", (mark, user_id)).fetchone():
            return f"{user_id} sent a message while the switch was prepared"
        status = (hub.registry.get(user_id) or {}).get("status")
        if not force and status not in restart.RESTARTABLE_ACTIVITY:
            return f"{user_id} became {(status or 'unknown').replace('_', ' ')} while the switch was prepared"
        return None

    @app.post("/agents/{user_id}/terminal")
    def agents_terminal(user_id: str, req: TerminalReq, _: None = Depends(hub.require_owner)):
        """Type straight into an agent's pane, as if at its keyboard.

        `text` is pasted and submitted, like a line typed at the prompt
        (`/fast`, `/model sonnet`). `key` presses one key, for menu navigation,
        or one of the harness's control keys (harnesses.ControlKey). Neither is a message: no prefix, no envelope,
        no message row. `send_queued` presses the key that makes this harness
        take its queued messages at once, only while its screen shows one; the
        answer has `queued: false` when it shows none, and nothing was pressed.
        """
        if [req.text is not None, req.key is not None, req.send_queued].count(True) != 1:
            raise HTTPException(status_code=422, detail={"error": "send exactly one of text, key or send_queued"})
        if req.text is not None and not req.text.strip():
            raise HTTPException(status_code=422, detail={"error": "text is empty"})
        recipient = hub.agent_or_404(user_id)
        if req.key is not None:
            # Menu keys for every agent, plus the agent's own harness keys.
            allowed = [*tmux.TERMINAL_KEYS, *(
                k.key for k in harnesses.control_keys_for_flavor(recipient.get("flavor"))
                if k.key not in tmux.TERMINAL_KEYS)]
            if req.key not in allowed:
                raise HTTPException(
                    status_code=422,
                    detail={"error": f"unknown key {req.key}", "keys": allowed},
                )
        flavor = recipient.get("flavor")
        send_now = harnesses.send_now_for_flavor(flavor)
        if req.send_queued and send_now is None:
            raise HTTPException(status_code=422, detail={"error": f"{flavor or 'this harness'} has no key for this"})
        node = hub.node_of(recipient)
        reason = hub.offline(recipient, node, hub.try_snapshot(node))
        if reason is not None:
            raise HTTPException(status_code=409, detail={"error": reason})
        pane, server = recipient["tmux_pane"], recipient.get("tmux_server")
        if req.send_queued:
            sent = hub.type_into(recipient, node, lambda: node.send_key(
                nodes.new_op_id(), pane, server, send_now.key, purpose="send_now", flavor=flavor), by_owner=True)
            if sent.status == "failed" and sent.error == input_guard.NOTHING_QUEUED:
                if row := hub.registry.get(user_id):
                    row["queued"] = False  # newer than the monitor's look
                return {"ok": True, "user_id": user_id, "queued": False}
            if sent.status == "failed":
                raise HTTPException(status_code=409, detail={"error": sent.error})
        elif req.key is not None:
            sent = hub.type_into(recipient, node, lambda: node.send_key(nodes.new_op_id(), pane, server, req.key,
                                                                        purpose="owner"), by_owner=True)
        else:
            sent = hub.type_into(recipient, node, lambda: node.deliver(
                nodes.new_op_id(), pane, server, req.text,
                submit_key=recipient.get("submit_key") or harnesses.DEFAULT_SUBMIT_KEY,
                flavor=recipient.get("flavor"),
                # The owner's own typing: it may answer a menu on purpose.
                purpose="owner",
            ), by_owner=True)
        if sent.status != "ok":
            raise _node_failure("could not type into the pane", sent)
        return {"ok": True, "user_id": user_id}

    switching: set[str] = set()
    switching_lock = threading.Lock()

    @app.post("/agents/{user_id}/switch-model")
    def agents_switch_model(user_id: str, req: SwitchModelReq, request: Request):
        """Switch the model an agent runs, for its current session.

        Drives the harness's own /model command in the agent's pane (see
        model_switch) and reads the result back off the screen. An agy agent
        is restarted into the same conversation instead, and only when idle. The owner
        and the swarm supervisor may switch any agent; an agent may switch the
        members of a team it is queen of.
        """
        actor = hub.admin_actor(request, req, user_id)
        recipient = hub.agent_or_404(user_id)
        if actor == user_id:
            # The switch types into the pane, which would land in the caller's own turn.
            raise HTTPException(
                status_code=403,
                detail={"error": "an agent cannot switch its own model or effort through the hub",
                        "detail": "use your own harness's commands instead"},
            )
        role = hub.manager_or_403(actor, recipient, "switch the model of")
        flavor = recipient.get("flavor")
        if flavor not in harnesses.MODEL_SWITCHABLE:
            raise HTTPException(
                status_code=422,
                detail={"error": f"switching the model or effort is not supported for {flavor} agents",
                        "supported": list(harnesses.MODEL_SWITCHABLE)},
            )
        model = (req.model or "").strip() or None
        effort = (req.effort or "").strip().lower() or None
        if model is None and effort is None:
            raise HTTPException(status_code=422, detail={"error": "name a model, an effort, or both"})
        if flavor == "pi" and model is not None and "/" not in model:
            # Pi takes "provider/id"; a bare name ("sonnet", sent to a mixed
            # team) must not reach Pi's own matching.
            raise HTTPException(
                status_code=422,
                detail={"error": f"Pi needs a provider/id model, not {model!r}",
                        "models": harnesses.pi_models()},
            )
        if effort is not None:
            # Checked against the model the agent will run, before anything is typed.
            target = model or recipient.get("model")
            if flavor == "agy" and model is not None:
                target = model_switch.agy_model(model, recipient.get("model"))
            try:
                harnesses.check_effort(flavor, effort, target)
            except harnesses.EffortRefused as e:
                raise HTTPException(status_code=422, detail={"error": str(e), "efforts": e.levels}) from e
        node = hub.node_of(recipient)
        reason = hub.offline(recipient, node, hub.try_snapshot(node))
        if reason is not None:
            raise HTTPException(status_code=409, detail={"error": reason})
        with switching_lock:
            if user_id in switching:
                raise HTTPException(status_code=409, detail={"error": f"{user_id} is already switching models"})
            switching.add(user_id)
        failed = None
        try:
            # Messages wait for the picker to close; see Hub.pane_lock.
            pane_lock = hub.pane_lock(user_id)
            if not pane_lock.acquire(timeout=model_switch.PANE_HOLD_SECONDS):
                raise HTTPException(
                    status_code=409,
                    detail={"error": f"a message is still being delivered to {user_id}; try again"},
                )
            try:
                # Checked again under the fence: a restart, a switch or a
                # prompt that came up while this request waited.
                with hub.restart_lock:
                    in_transition = user_id in hub.restarting
                current = db.get_recipient(hub.conn, user_id)
                why = (f"{user_id} is being started, replaced or stopped; nothing was typed" if in_transition
                       else hub.pending_launch(user_id)
                       or (None if hub.same_agent(current, recipient)
                           and current["registered_at"] == recipient["registered_at"]
                           else f"{user_id}'s registration changed; nothing was typed")
                       or hub.blocking_prompt_error(node, recipient))
                if why:
                    raise HTTPException(status_code=409, detail={"error": why})
                if reason := hub.still_manages(actor, role, user_id):
                    raise HTTPException(status_code=403, detail={"error": f"{reason}; nothing was switched"})
            except BaseException:
                pane_lock.release()
                raise
            pane = model_switch.Pane(
                node, recipient["tmux_pane"], recipient.get("tmux_server"),
                recipient.get("submit_key") or harnesses.DEFAULT_SUBMIT_KEY, flavor,
                session=recipient.get("agent_id"),
            )
            try:
                changed = model_switch.change(pane, model, effort)
            except model_switch.SwitchRefused as e:
                log.warning("%s could not change %s (model %s, effort %s): %s", actor, user_id, model, effort, e)
                raise HTTPException(status_code=409, detail={"error": str(e)}) from e
            except model_switch.SwitchFailed as e:
                log.warning("%s could not change %s (model %s, effort %s): %s", actor, user_id, model, effort, e)
                tail = "\n".join((e.screen or "").rstrip().splitlines()[-12:])
                detail = {"error": str(e), "screen": tail or None}
                if e.model is not None:
                    # The model step worked before the effort step failed.
                    db.set_recipient_model(hub.conn, user_id, e.model)
                    detail["error"] = f"the model is now {e.model}, but the effort was not changed: {e}"
                    detail["model"] = e.model
                failed = (HTTPException(status_code=502, detail=detail), e)
            finally:
                pane_lock.release()
        finally:
            with switching_lock:
                switching.discard(user_id)
        if failed is not None:
            error, cause = failed
            if cause.model is not None:
                hub.audit_supervisor(role, actor, recipient,
                                     f"switched {user_id} to model {cause.model}; effort {effort} failed")
            raise error from cause
        if changed.model is not None:
            db.set_recipient_model(hub.conn, user_id, changed.model)
        if effort is not None:
            # Set for this agent: a resume passes it again.
            db.set_recipient_effort(hub.conn, user_id, changed.effort or effort, pinned=True)
        elif changed.effort is not None:
            # What the new model left it at; whether it is pinned does not change.
            db.record_observed_effort(hub.conn, db.get_recipient(hub.conn, user_id), changed.effort)
        updated = db.get_recipient(hub.conn, user_id)
        log.info("%s changed %s to model %s, effort %s", actor, user_id, updated["model"], updated["effort"])
        applied = (("model", (changed.model or model) if model else None), ("effort", changed.effort or effort))
        hub.audit_supervisor(role, actor, updated, f"switched {user_id} to "
                             + ", ".join(f"{k} {v}" for k, v in applied if v))
        return {"ok": True, "user_id": user_id, "model": updated["model"], "effort": updated["effort"],
                "previous_effort": recipient.get("effort"), "recipient": updated}

    @app.post("/agents/{user_id}/model")
    def agents_set_model(user_id: str, req: AgentModelReq, _: None = Depends(hub.require_owner)):
        model = (req.model or "").strip() or None
        recipient = db.set_recipient_model(hub.conn, user_id, model)
        if recipient is None:
            raise HTTPException(status_code=404, detail={"error": "unknown agent"})
        return {"ok": True, "recipient": recipient}
