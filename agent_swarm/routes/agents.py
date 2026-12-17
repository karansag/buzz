"""Agent registration, lifecycle, metadata, and terminal routes."""

from __future__ import annotations

import asyncio
import threading
import time
from typing import Callable, Literal

import anyio
from fastapi import Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .. import db, handoff, harnesses, model_switch, names, nodes, restart, restore, rex, tmux
from ..hub import ActorFields, Hub, log, OWNER, protocol_brief

RESTART_WAIT = 30.0


class RegisterReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tmux_pane: str = Field(min_length=1)
    agent_id: str | None = Field(
        default=None,
        description="Stable session identifier (e.g. Claude conversation UUID). "
        "This is the agent's 'real' identity across model changes.",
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


class SwitchReq(BaseModel):
    model_config = ConfigDict(extra="forbid")

    to: Literal[*harnesses.HANDOFF_TARGETS] = Field(description="The harness to move the agent to.")
    model: str | None = Field(default=None, description="Optional model for the new harness.")
    max_chars: int | None = Field(default=None, ge=2000, le=2_000_000,
                                  description="How much conversation to carry over, in characters. "
                                              "Default: about a quarter of the target model's window.")
    force: bool = Field(default=False, description="Switch even when the agent is busy or already on that harness.")
    over_window: bool = Field(default=False, description="Switch even when the conversation would fill more "
                                                         "than half of the target model's window.")
    dry_run: bool = Field(default=False, description="Report the plan without writing or launching.")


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


def register_routes(app: FastAPI, hub: Hub) -> None:
    retirement_lock = threading.Lock()
    restart_lock = threading.Lock()
    restarting: set[str] = set()
    # Agents whose pane the dashboard's terminal input is typing into; a
    # restart or switch is refused meanwhile (see _type_into).
    pressing: set[str] = set()

    def _restart_begins(user_id: str) -> None:
        restarting.add(user_id)
        hub.expect_end(user_id)

    def _restart_over(user_id: str) -> None:
        with restart_lock:
            restarting.discard(user_id)
            hub.end_settled(user_id)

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

    @app.post("/register")
    def register(req: RegisterReq, request: Request):
        node = hub.claimed_node(request, req.node)
        pane, label, server = hub.pane_ref(req.tmux_pane, node)
        if server is None:
            raise HTTPException(status_code=404, detail={
                "error": f"pane {req.tmux_pane} does not resolve on node {node.name}; "
                         "register from the agent's live pane or supply its --pane explicitly"
            })
        flavor_hint = req.flavor or (harnesses.infer_flavor(req.model) if req.model else None)
        existing_id = None
        session = req.agent_id or None
        if session:
            if db.is_retired(hub.conn, agent_id=session):
                raise HTTPException(status_code=409, detail={"error": "this agent session has been retired"})
            existing_id = db.lookup_user_by_agent_id(hub.conn, session)
            if existing_id is not None:
                # A node naming another machine's agent is refused outright.
                _own_row_or_403(request, existing_id)
            if existing_id and hub.live_elsewhere(existing_id, node.name, pane, server):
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

        if existing_id is not None:
            _own_row_or_403(request, existing_id)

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
            _own_row_or_403(request, requested)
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

        renamed_from = None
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
        )
        # Whatever it was before, this row is a live registration now.
        db.clear_reservation(hub.conn, user_id)
        node.tag_pane(nodes.new_op_id(), pane, server, user_id)
        hub.refresh_watch(node.name)
        registered = db.get_recipient(hub.conn, user_id)
        peers = [r for r in hub.annotated_recipients() if r["user_id"] != user_id]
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
                db.delete_recipient(hub.conn, r["user_id"])
                removed.append(r["user_id"])
                hub.refresh_watch(r["node"])
            else:
                kept_offline.append(r["user_id"])
        return {"ok": True, "removed": removed, "kept_offline": kept_offline}

    @app.post("/recipients/retire")
    def retire_recipients(req: RetireReq, _: None = Depends(hub.require_owner)):
        """Archive stopped agents. The bulk action never stops a running pane."""
        retired, live, unknown, failures = [], [], [], {}
        for user_id in dict.fromkeys(req.user_ids):
            try:
                _retire(user_id, stop_live=False)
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

    @app.delete("/recipients/{user_id}")
    def unregister(user_id: str, request: Request):
        row = _own_row_or_403(request, user_id)
        if not db.delete_recipient(hub.conn, user_id):
            raise HTTPException(status_code=404, detail="recipient not registered")
        if row:
            hub.refresh_watch(row["node"])
        return {"ok": True, "user_id": user_id}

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
        """The harnesses a spawn can start, and per connected machine the
        terminals it can start them in, each with why it cannot now."""
        terminals = {}
        for name in hub.fleet.names():
            node = hub.fleet.get(name)
            if node is not None:
                terminals[name] = [{"name": t, "available": why is None, "reason": why}
                                   for t, why in node.terminals().items()]
        return {"harnesses": harnesses.spawn_options(), "terminals": terminals}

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
            "flavor": req.flavor, "model": model, "effort": effort, "command": command, "cwd": cwd,
            # Pi lists a model's levels only inside a session, and at launch
            # it takes the nearest level the model has without saying so.
            **({"effort_note": f"Pi takes the nearest level its model offers; `buzz model {user_id}` "
                               "shows the level it took"} if effort and req.flavor == "pi" else {}),
        }

    def _begin_restart(user_id: str, req: RestartReq, request: Request):
        """Plan a restart and respawn the pane.

        Returns (response, None) when there is nothing to wait for, or
        (None, (row, node, pane)) once the pane is respawned and `user_id` is
        in `restarting`: the caller then waits for the agent and releases it.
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
        if item.skip:
            return skipped(item.skip, item.forceable_activity)
        if req.dry_run:
            return {"ok": True, "status": "planned", "user_id": user_id,
                    "node": node.name, "pane": pane, "launch": item.launch}, None

        with restart_lock:
            current = db.get_recipient(hub.conn, user_id)
            if user_id in restarting:
                return skipped("a restart or switch is already in progress")
            if user_id in pressing:
                return skipped("the dashboard is typing into its pane; try again")
            if not _same_agent(current, row) or current["registered_at"] != row["registered_at"]:
                return skipped("its registration changed while planning; try again")
            _restart_begins(user_id)
        try:
            result = node.respawn(nodes.new_op_id(), pane, epoch, item.cwd, item.command)
        except BaseException:
            _restart_over(user_id)
            raise
        if not result.ok:
            _restart_over(user_id)
            return {"ok": False, "status": result.status, "user_id": user_id, "reason": result.error}, None
        hub.registry.pop(user_id, None)
        return None, (row, node, pane)

    def _same_agent(current: dict | None, row: dict) -> bool:
        return current is not None and all(
            current[key] == row[key] for key in ("node", "tmux_pane", "tmux_server", "agent_id"))

    @app.post("/agents/{user_id}/restart")
    async def agents_restart(user_id: str, req: RestartReq, request: Request):
        # The wait for the agent to register again can last RESTART_WAIT. It
        # sleeps on the event loop, so a restart of many agents does not hold
        # one worker thread each for that long; only the short steps use one.
        response, waiting = await anyio.to_thread.run_sync(_begin_restart, user_id, req, request)
        if waiting is None:
            return response
        row, node, pane = waiting
        try:
            deadline = time.monotonic() + RESTART_WAIT
            while True:
                current = await anyio.to_thread.run_sync(db.get_recipient, hub.conn, user_id)
                if not _same_agent(current, row):
                    return {"ok": False, "status": "unknown", "user_id": user_id,
                            "reason": "the agent's registration changed identity after respawn"}
                if current["registered_at"] > row["registered_at"]:
                    return {"ok": True, "status": "restarted", "user_id": user_id,
                            "node": node.name, "pane": pane}
                if time.monotonic() >= deadline:
                    break
                await asyncio.sleep(0.25)
            prompt = await anyio.to_thread.run_sync(hub.blocking_prompt_error, node, row)
            return {"ok": False, "status": "blocked" if prompt else "unknown", "user_id": user_id,
                    "reason": prompt or f"pane respawned but the session did not re-register within {RESTART_WAIT:g}s"}
        finally:
            _restart_over(user_id)

    @app.post("/agents/{user_id}/resume")
    def agents_resume(user_id: str, _: None = Depends(hub.require_owner)):
        """Start a stopped agent's own session again in a new window, in the
        folder it last ran in, on its own machine. It keeps its handle,
        conversation, tasks and history. Its old pane is left alone."""
        recipient = hub.agent_or_404(user_id)
        if not recipient.get("agent_id") or not recipient.get("flavor"):
            raise HTTPException(status_code=409, detail={"error": f"{user_id} has no saved session to resume"})
        node = hub.node_of(recipient)
        if node is None:
            raise HTTPException(status_code=409, detail={"error": f"node {recipient['node']} is not connected"})
        snap = hub.try_snapshot(node)
        # A Rex agent while Rex is unknown may still be running: never start a copy.
        if snap is None or not snap.known(recipient["tmux_pane"]):
            raise HTTPException(
                status_code=409, detail={"error": f"node {recipient['node']} cannot be observed right now"}
            )
        if hub.stale(recipient, snap.epoch(recipient["tmux_pane"])) is None and recipient["tmux_pane"] in snap.live:
            raise HTTPException(status_code=409, detail={"error": f"{user_id} is already running"})
        cwd = recipient.get("cwd")
        if not cwd and node is hub.fleet.local:
            place = restore.saved_place(restore.SNAPSHOT_DIR, recipient["agent_id"])
            cwd = place[2]["cwd"] if place else None
        if not cwd:
            raise HTTPException(
                status_code=409, detail={"error": f"the hub does not know which folder {user_id} ran in"}
            )
        command = restore.resume_command(recipient)
        if command is None:
            raise HTTPException(status_code=409, detail={"error": f"no resume command for {recipient['flavor']}"})
        # Back in the terminal it ran in: a Rex agent in a new Rex block.
        terminal = nodes.terminal_of(recipient["tmux_pane"])
        why = node.terminals().get(terminal) if terminal != "tmux" else None
        if why is not None:
            raise HTTPException(status_code=409, detail={"error": f"cannot resume {user_id} in {terminal}: {why}"})
        hub.hold_deaths([user_id], RESTART_WAIT)
        spawned = node.spawn(nodes.new_op_id(), command, cwd, resume=True, terminal=terminal)
        if spawned.pane is None:
            raise _node_failure(f"could not create a {terminal} window", spawned)
        if nodes.terminal_of(spawned.pane) != terminal:
            raise _wrong_terminal(node, spawned, terminal)
        pane, label, server = spawned.pane, spawned.label or spawned.pane, spawned.tmux_server
        # Bound to the new pane now, so the harness's own registration from
        # there finds this handle by its session id.
        db.register(hub.conn, user_id, pane, tmux_server=server, pane_label=label, node=node.name)
        node.tag_pane(nodes.new_op_id(), pane, server, user_id)
        node.rename_window(nodes.new_op_id(), pane, server, user_id)
        hub.refresh_watch(node.name)
        return {
            "ok": True, "user_id": user_id, "tmux_pane": pane, "pane_label": label, "node": node.name,
            "launch": "ok" if spawned.ok else spawned.status, "launch_error": spawned.error,
            "command": command, "cwd": cwd,
        }

    @app.post("/agents/{user_id}/stop")
    def agents_stop(user_id: str, _: None = Depends(hub.require_owner)):
        recipient = hub.agent_or_404(user_id)
        return _stop_agent(recipient)

    def _stop_agent(recipient: dict, *, stop_live: bool = True) -> dict:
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
        # A pane that is gone, or that only holds a bare shell, has no agent
        # to stop; leave the shell (and the registration) alone.
        if hub.stale(recipient, snap.epoch(recipient["tmux_pane"])) or pane not in snap.live:
            return {
                "ok": True, "user_id": user_id, "tmux_pane": pane,
                "already_stopped": True,
            }
        if not stop_live:
            raise HTTPException(status_code=409, detail={"error": "agent is still running", "live": True})
        hub.expect_end(user_id)
        try:
            killed = node.kill(nodes.new_op_id(), pane, recipient.get("tmux_server"))
        finally:
            hub.end_settled(user_id)
        if not killed.ok:
            raise _node_failure("could not stop tmux pane", killed)
        return {
            "ok": True, "user_id": user_id, "tmux_pane": pane,
            "already_stopped": False,
        }

    def _retire(user_id: str, *, stop_live: bool) -> dict:
        with retirement_lock:
            recipient = hub.agent_or_404(user_id)
            stopped = _stop_agent(recipient, stop_live=stop_live)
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
    def agents_switch(user_id: str, req: SwitchReq, _: None = Depends(hub.require_owner)):
        """Move an agent to another harness in its own pane, keeping its conversation.

        Reads the source harness's transcript, writes a new resumable session in
        the target's format, respawns the pane and launches the target harness
        on that session. The source transcript is only read. Experimental: the
        hub does this for agents on its own machine, where the pane and the
        transcripts are.
        """
        row = hub.agent_or_404(user_id)
        if rex.is_block(row["tmux_pane"]):
            # Checked before any handoff session is written.
            raise HTTPException(status_code=409, detail={"error": rex.NO_RESTART})
        node = hub.node_of(row)
        if node is None:
            raise HTTPException(status_code=409, detail={"error": f"node {row['node']} is not connected"})
        if node is not hub.fleet.local:
            raise HTTPException(status_code=409, detail={
                "error": f"{user_id} runs on {node.name}; switching needs the pane and the harness "
                         f"transcripts, which are on that machine. Run it there."})
        snap = hub.try_snapshot(node)
        if snap is None:
            raise HTTPException(status_code=409, detail={"error": f"{node.name} cannot be observed right now"})
        if hub.stale(row, snap.epoch(row["tmux_pane"])) or row["tmux_pane"] not in snap.live:
            raise HTTPException(status_code=409, detail={
                "error": f"{user_id} is not running; `buzz restore {user_id}` starts it again"})
        # Messages after this one reach the old harness, not the handoff.
        mark = db.newest_message_id(hub.conn)
        cwd = row.get("cwd")
        if not cwd:
            place = restore.saved_place(restore.SNAPSHOT_DIR, row.get("agent_id") or "")
            cwd = place[2]["cwd"] if place else None
        item = handoff.plan({**row, "cwd": cwd, "activity": hub.registry.get(user_id)}, req.to, req.model,
                            max_chars=req.max_chars, force=req.force, over_window=req.over_window)
        if item.skip:
            raise HTTPException(status_code=409, detail={"error": item.skip, "plan": item.describe()})
        if req.dry_run:
            return {"ok": True, "applied": False, "plan": item.describe()}
        with restart_lock:
            if user_id in restarting:
                raise HTTPException(status_code=409, detail={
                    "error": f"a restart or switch of {user_id} is already in progress"})
            if user_id in pressing:
                raise HTTPException(status_code=409, detail={
                    "error": f"the dashboard is typing into {user_id}'s pane; try again"})
            _restart_begins(user_id)
        def respawn(cwd: str, command: str) -> nodes.Result:
            # Reading and writing a long transcript takes seconds; check the
            # agent again right before its pane is replaced.
            if reason := _switch_changed(user_id, row, mark, req.force):
                return nodes.Result("failed", f"{reason}; nothing was switched, try again")
            return node.respawn(nodes.new_op_id(), row["tmux_pane"], snap.epoch(row["tmux_pane"]), cwd, command)

        try:
            state, detail = handoff.apply(item, respawn)
            if state != "failed":
                # Before the fence lifts, so nothing aimed at the old harness
                # (a key press) reads the old flavor for the new pane.
                db.record_harness_switch(
                    hub.conn, row, req.to, None if item.route == "seed" else item.session_id,
                    req.model, harnesses.submit_key_for_flavor(req.to),
                )
                hub.registry.pop(user_id, None)
        finally:
            _restart_over(user_id)
        if state == "failed":
            raise HTTPException(status_code=502, detail={"error": detail, "plan": item.describe()})
        hub.refresh_watch(node.name)
        result = {"ok": True, "applied": True, "plan": item.describe()}
        if state == "blocked":
            result["warning"] = detail
        return result

    def _switch_changed(user_id: str, row: dict, mark: int, force: bool) -> str | None:
        """Why the agent is no longer the one the switch planned for, or None."""
        current = db.get_recipient(hub.conn, user_id)
        if not _same_agent(current, row) or current["registered_at"] != row["registered_at"] \
                or current["flavor"] != row["flavor"]:
            return f"{user_id}'s registration changed while the switch was prepared"
        if db.count_agent_messages_between(hub.conn, user_id, mark, 2**62):
            return f"{user_id} sent or got a message while the switch was prepared"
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
        no message row.
        """
        if (req.text is None) == (req.key is None):
            raise HTTPException(status_code=422, detail={"error": "send exactly one of text or key"})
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
        node = hub.node_of(recipient)
        reason = hub.offline(recipient, node, hub.try_snapshot(node))
        if reason is not None:
            raise HTTPException(status_code=409, detail={"error": reason})
        pane, server = recipient["tmux_pane"], recipient.get("tmux_server")
        if req.key is not None:
            sent = _type_into(recipient, node, lambda: node.send_key(nodes.new_op_id(), pane, server, req.key))
        else:
            sent = _type_into(recipient, node, lambda: node.deliver(
                nodes.new_op_id(), pane, server, req.text,
                submit_key=recipient.get("submit_key") or harnesses.DEFAULT_SUBMIT_KEY,
                flavor=recipient.get("flavor"),
                # A command may open a menu; a retried Enter would pick from it.
                retry_submit=False,
            ))
        if sent.status != "ok":
            raise _node_failure("could not type into the pane", sent)
        return {"ok": True, "user_id": user_id}

    def _type_into(recipient: dict, node: nodes.Node, send: Callable[[], nodes.Result]) -> nodes.Result:
        """Run `send` (a key press or typed text) on the agent's pane, fenced
        against other input to the pane and against a restart or switch.

        The request was checked against the row read when it came in (a key
        is allowed for that row's harness). The pane lock can take a while
        to get, and the agent may have re-registered or switched harness
        meanwhile, or its harness may have exited to a shell, so the pane
        and the row are checked again once the lock is held.
        """
        user_id = recipient["user_id"]
        # Messages and model switches type into the pane under this lock.
        pane_lock = hub.pane_lock(user_id)
        if not pane_lock.acquire(timeout=model_switch.PANE_HOLD_SECONDS):
            raise HTTPException(status_code=409, detail={
                "error": f"something else is typing into {user_id}'s pane; try again"})
        try:
            if reason := hub.offline(recipient, node, hub.try_snapshot(node, fresh=True)):
                raise HTTPException(status_code=409, detail={"error": reason})
            with restart_lock:
                if user_id in restarting:
                    raise HTTPException(status_code=409, detail={
                        "error": f"a restart or switch of {user_id} is in progress; try again when it ends"})
                current = db.get_recipient(hub.conn, user_id)
                if not _same_agent(current, recipient) or current["registered_at"] != recipient["registered_at"] \
                        or current["flavor"] != recipient["flavor"]:
                    raise HTTPException(status_code=409, detail={
                        "error": f"{user_id}'s registration changed; reload the page and try again"})
                pressing.add(user_id)
            try:
                return send()
            finally:
                with restart_lock:
                    pressing.discard(user_id)
        finally:
            pane_lock.release()

    switching: set[str] = set()
    switching_lock = threading.Lock()

    @app.post("/agents/{user_id}/switch-model")
    def agents_switch_model(user_id: str, req: SwitchModelReq, request: Request):
        """Switch the model an agent runs, for its current session.

        Drives the harness's own /model command in the agent's pane (see
        model_switch) and reads the result back off the screen. An agy agent
        is restarted into the same conversation instead, and only when idle. The owner may
        switch any agent; an agent may switch the members of a team it is
        queen of.
        """
        actor = hub.actor(request, req)
        recipient = hub.agent_or_404(user_id)
        if actor == user_id:
            # The switch types into the pane, which would land in the caller's own turn.
            raise HTTPException(
                status_code=403,
                detail={"error": "an agent cannot switch its own model or effort through the hub",
                        "detail": "use your own harness's commands instead"},
            )
        if actor != OWNER:
            team = db.get_team(hub.conn, recipient["team_id"]) if recipient.get("team_id") else None
            if team is None or team.get("queen") != actor:
                raise HTTPException(
                    status_code=403,
                    detail={"error": f"{actor} is not the queen of {user_id}'s team",
                            "detail": "only the owner or the agent's queen can switch its model"},
                )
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
        try:
            # Messages wait for the picker to close; see Hub.pane_lock.
            pane_lock = hub.pane_lock(user_id)
            if not pane_lock.acquire(timeout=model_switch.PANE_HOLD_SECONDS):
                raise HTTPException(
                    status_code=409,
                    detail={"error": f"a message is still being delivered to {user_id}; try again"},
                )
            pane = model_switch.Pane(
                node, recipient["tmux_pane"], recipient.get("tmux_server"),
                recipient.get("submit_key") or harnesses.DEFAULT_SUBMIT_KEY, flavor,
                session=recipient.get("agent_id"),
            )
            try:
                changed = model_switch.change(pane, model, effort)
            except model_switch.SwitchFailed as e:
                tail = "\n".join((e.screen or "").rstrip().splitlines()[-12:])
                detail = {"error": str(e), "screen": tail or None}
                if e.model is not None:
                    # The model step worked before the effort step failed.
                    db.set_recipient_model(hub.conn, user_id, e.model)
                    detail["error"] = f"the model is now {e.model}, but the effort was not changed: {e}"
                    detail["model"] = e.model
                raise HTTPException(status_code=502, detail=detail) from e
            finally:
                pane_lock.release()
        finally:
            with switching_lock:
                switching.discard(user_id)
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
        return {"ok": True, "user_id": user_id, "model": updated["model"], "effort": updated["effort"],
                "previous_effort": recipient.get("effort"), "recipient": updated}

    @app.post("/agents/{user_id}/model")
    def agents_set_model(user_id: str, req: AgentModelReq, _: None = Depends(hub.require_owner)):
        model = (req.model or "").strip() or None
        recipient = db.set_recipient_model(hub.conn, user_id, model)
        if recipient is None:
            raise HTTPException(status_code=404, detail={"error": "unknown agent"})
        return {"ok": True, "recipient": recipient}
