"""Owner questions. Managing another agent requires proof of the registered pane."""

from __future__ import annotations

import time
import re
from typing import Annotated, Literal

from fastapi import Path, Depends, FastAPI, HTTPException, Query, Request
from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from .. import db
from ..db import decisions as store
from ..hub import ActorFields, Hub, OWNER

MAX_ID = 2**63 - 1
EntryId = Annotated[int, Path(ge=1, le=MAX_ID)]
Id = Annotated[int, Field(strict=True, ge=1, le=MAX_ID)]
State = Literal["open", "closed"]


Line = Annotated[str, Field(max_length=320), AfterValidator(store.plain)]


def offer(text):
    return re.match(r"(?i)^(?:(?:would you like|do you want|want) me to|can I help)\b", text)


class Command(ActorFields):
    model_config = ConfigDict(extra="forbid")


class ListReq(Command):
    state: State = "open"
    limit: int = Field(default=10, ge=1, le=100)
    offset: int = Field(default=0, ge=0, le=MAX_ID)


class AddReq(Command):
    message_id: Id | None = None
    task_id: Id | None = None
    entry_id: Id | None = None
    question: Line
    reason: Line


class CloseReq(Command):
    reason: Line
    version: Id | None = None


class OwnerReq(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Id


def _actor(hub, request, req):
    actor = hub.actor(request, req)
    if actor == OWNER:
        raise HTTPException(403, "use a registered agent identity for waiting commands")
    return actor, hub.in_registered_pane(request, req, actor)


def _versioned(conn, ident, version):
    row = store.get(conn, ident)
    if not row:
        raise HTTPException(404, "unknown entry")
    if version is not None and row["version"] != version:
        raise store.Conflict("entry changed, reload it")
    return row


@db._writes
def _command(conn, hub, identity, req, ident=None):
    actor, verified = identity
    conn.execute("BEGIN IMMEDIATE")
    actor_row = db.get_recipient(conn, actor)
    if not actor_row or (getattr(actor, "lineage", None) and actor_row["lineage"] != actor.lineage):
        raise HTTPException(403, "registration changed")
    all_teams = verified and (db.get_supervisor(conn) or {}).get("user_id") == actor
    if isinstance(req, ListReq):
        return store.page(
            conn, req.state, req.limit, req.offset, None if all_teams else actor, own_only=not verified
        )
    if isinstance(req, CloseReq):
        row = _versioned(conn, ident, req.version)
        target = db.get_recipient(conn, row["source_agent"])
        if (
            actor != row["source_agent"]
            and not all_teams
            and not (verified and target and hub.may_manage(actor, target))
        ):
            raise HTTPException(403, "only the asker, queen or supervisor can withdraw this")
        return store.change(conn, ident, row["version"], "not_needed", actor, req.reason)

    if not verified:
        raise HTTPException(403, "add questions from your registered pane")
    if bool(req.message_id) == bool(req.task_id):
        raise HTTPException(422, "give one message id or task id")
    if req.message_id:
        message = store.source(conn, req.message_id)
        if not message:
            raise HTTPException(422, "need a delivered message to the owner")
        agent, created = message["sender"], message["ts"]
    else:
        task = db.get_task(conn, req.task_id)
        if not task or task["status"] == "done":
            raise HTTPException(422, "need an open task")
        team = db.get_team(conn, task["team_id"]) if task["team_id"] else {}
        agent, created = task["assignee"] or (team or {}).get("queen"), time.time()
    target = db.get_recipient(conn, agent) if agent else None
    role = hub.may_manage(actor, target) if target else None
    if not role:
        raise HTTPException(403, "only the agent's queen or the supervisor may add this")
    entry = store.add(
        conn, agent, role, actor, req.question, req.reason, created, req.message_id, req.task_id, req.entry_id
    )
    if req.task_id:
        entry["hint"] = ("The card shows your reason and a link to the task. If a message has already shown the "
                         "owner the background, close this one and add it with --message-id instead.")
    return entry


def register_routes(app: FastAPI, hub: Hub):
    @app.exception_handler(store.Conflict)
    async def conflict(request, exc):
        from fastapi.responses import JSONResponse

        return JSONResponse({"detail": str(exc)}, status_code=409)

    @app.get("/waiting")
    def waiting(
        state: State = "open",
        limit: int = Query(10, ge=1, le=100),
        offset: int = Query(0, ge=0, le=MAX_ID),
        _: None = Depends(hub.require_owner),
    ):
        return store.page(hub.conn, state, limit, offset)

    @app.post("/waiting/list")
    def agent_list(req: ListReq, request: Request):
        return _command(hub.conn, hub, _actor(hub, request, req), req)

    @app.post("/waiting/add")
    def add(req: AddReq, request: Request):
        return _command(hub.conn, hub, _actor(hub, request, req), req)

    @app.post("/waiting/{entry_id}/withdraw")
    def withdraw(entry_id: EntryId, req: CloseReq, request: Request):
        return _command(hub.conn, hub, _actor(hub, request, req), req, entry_id)

    @app.post("/waiting/{entry_id}/close")
    def close(entry_id: EntryId, req: OwnerReq, _: None = Depends(hub.require_owner)):
        return store.change(hub.conn, entry_id, req.version, "not_needed", OWNER)

    @app.post("/waiting/{entry_id}/reopen")
    def reopen(entry_id: EntryId, req: OwnerReq, _: None = Depends(hub.require_owner)):
        return store.change(hub.conn, entry_id, req.version, "open", OWNER)
