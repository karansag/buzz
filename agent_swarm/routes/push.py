"""Owner controls for phone alerts. Device tokens never appear in a response."""

import asyncio
from typing import Literal
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .. import apns
from ..db import push
from ..db.connection import _writes


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Kinds(Strict):
    questions: bool
    notify: bool
    answers: Literal["phone", "all", "none"]
    attention: bool


class Registration(Strict):
    app: Literal["light", "full"]
    vendor: UUID | None = None
    name: str = Field(min_length=1, max_length=80, pattern=r"^[^\x00-\x1f\x7f]+$")
    token: str = Field(max_length=512)
    environment: Literal["sandbox", "production"]
    turn_on: bool
    kinds: Kinds


class Change(Strict):
    kinds: Kinds | None = None
    on: bool | None = None


def reject(status, error):
    raise HTTPException(status, detail={"error": error})


async def parse(request, model):
    # The default validation response would echo the input, including tokens.
    body = await request.body()
    if len(body) <= 4096:
        try:
            return model.model_validate_json(body)
        except ValidationError:
            pass
    reject(422, "Invalid phone alert settings.")


def write(action, *args, **kwargs):
    try:
        return action(*args, **kwargs)
    except KeyError:
        reject(404, "Unknown device.")
    except push.Conflict as error:
        reject(409, str(error))


@_writes
def acknowledge(conn, change):
    conn.execute("DELETE FROM push_changes WHERE id<=?", (change,))


def register_routes(app, hub, logins):
    conn = hub.conn

    def login(request: Request):
        hub.require_owner(request)
        # Serve supplies this identity. A process on the hub can supply it too.
        if not logins:
            reject(403, "Set AGENT_SWARM_OWNER_LOGINS on the hub before changing phone alerts.")
        if request.state.principal.node not in logins or len(request.headers.getlist("tailscale-user-login")) != 1:
            reject(403, "Open Buzz through Tailscale to change phone alerts.")

    def ready():
        if hub.push is None:
            reject(409, "Your hub is not set up for alerts yet.")

    @app.get("/push/devices", dependencies=[Depends(hub.require_owner)])
    def devices():
        return {"ready": hub.push is not None,
                "changes": [dict(row) for row in conn.execute("SELECT * FROM push_changes ORDER BY id")],
                "devices": [push.public(row) for row in conn.execute("SELECT * FROM push_devices ORDER BY registered_at")]}

    @app.put("/push/devices/{ident}", dependencies=[Depends(login)])
    async def register(ident: UUID, request: Request):
        ready()
        req = await parse(request, Registration)
        if not apns.TOKEN.fullmatch(req.token):
            reject(422, "Invalid device token.")
        fields = req.model_dump(mode="json")
        fields["token"] = req.token.lower()
        return {"device": await asyncio.to_thread(write, push.register, conn, str(ident), **fields)}

    @app.patch("/push/devices/{ident}", dependencies=[Depends(hub.require_owner)])
    async def settings(ident: UUID, request: Request):
        req = await parse(request, Change)
        if req.kinds or req.on is not False:
            login(request)
        if not ((req.kinds and req.on is None) or (req.kinds is None and req.on is False)):
            reject(422, "Choose alert kinds or switch alerts off.")
        kinds = req.kinds.model_dump() if req.kinds else None
        return {"device": await asyncio.to_thread(write, push.update, conn, str(ident), kinds)}

    @app.delete("/push/devices/{ident}", dependencies=[Depends(hub.require_owner)])
    def forget(ident: UUID):
        write(push.remove, conn, str(ident))
        return {"ok": True}

    @app.post("/push/devices/{ident}/test", dependencies=[Depends(login)])
    async def test(ident: UUID):
        ready()
        job = await asyncio.to_thread(write, push.claim, conn, str(ident))
        result = await hub.push.deliver(conn, job)
        if result != "accepted":
            reject(502, {"expired": "Register this device again.", "offline": "Could not connect to Apple.",
                         "unknown": "No answer from Apple."}.get(
                result, "Apple did not accept the alert. Try again later."))
        return {"result": result}

    @app.post("/push/changes/{change}/seen", dependencies=[Depends(login)])
    def seen(change: int):
        if not 0 < change <= 2**63 - 1:
            reject(422, "Invalid change number.")
        acknowledge(conn, change)
        return {"ok": True}
