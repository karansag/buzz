"""Local, least-privilege import of findings from the owner's brief."""

from __future__ import annotations

import re
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from starlette.concurrency import run_in_threadpool

from ..db import scan
from ..hub import Hub
from .waiting import Id, Line, MAX_ID, offer

Cursor = Annotated[int, Field(ge=0, le=MAX_ID)]
Key = Annotated[str, Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$")]
MAX_BATCH = 100


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Credential(Strict):
    token_hash: str = Field(pattern=r"^[0-9a-f]{64}$")


class Finding(Strict):
    message_id: Id
    key: Key
    version: Id | None = None
    action_needed: Line
    task_ids: list[Id] = Field(default_factory=list, max_length=20)

    @field_validator("action_needed")
    @classmethod
    def question(cls, text):
        if offer(text) or re.search(r"(?i)`|\b[\w.-]+\.[a-z]{2,}/|^# |^[-*] |\[[^]]*\]\[", text):
            raise ValueError("need a plain decision, not an offer")
        return text


class Entry(Strict):
    entry_id: Id
    version: Id


class Answer(Entry):
    reply_message_id: Id


class Resolution(Entry):
    resolution_message_id: Id


class Batch(Strict):
    run_id: Key
    expected_cursor: Cursor
    through: Cursor
    found: list[Finding] = Field(max_length=MAX_BATCH)
    answered: list[Answer] = Field(max_length=MAX_BATCH)
    still_open: list[Entry] = Field(max_length=MAX_BATCH)
    resolved: list[Resolution] = Field(default_factory=list, max_length=MAX_BATCH)


def register_routes(app: FastAPI, hub: Hub):
    @app.post("/waiting/token")
    def replace(req: Credential, _: None = Depends(hub.require_owner)):
        scan.credential(hub.conn, req.token_hash)
        return {"ok": True}

    @app.delete("/waiting/token")
    def revoke(_: None = Depends(hub.require_owner)):
        scan.credential(hub.conn, None)
        return {"ok": True}

    @app.exception_handler(scan.Revoked)
    async def revoked(request, exc):
        return JSONResponse({"detail": "scan credential revoked"}, status_code=403)

    @app.exception_handler(scan.InvalidBatch)
    async def bad_batch(request, exc):
        return JSONResponse({"detail": exc.args[0]}, status_code=409)

    @app.get(scan.PATH)
    def read(request: Request):
        return scan.snapshot(hub.conn, request.state.scan_token)

    @app.post(scan.PATH)
    async def submit(request: Request):
        data = bytearray()
        async for chunk in request.stream():
            if len(data) + len(chunk) > 512 * 1024:
                raise HTTPException(413, "scan batch too large")
            data.extend(chunk)
        try:
            batch = Batch.model_validate_json(data)
        except ValidationError as exc:
            raise HTTPException(422, [{"loc": e["loc"], "type": e["type"]} for e in exc.errors()]) from None
        if len(batch.found) + len(batch.answered) + len(batch.still_open) + len(batch.resolved) > MAX_BATCH:
            raise HTTPException(422, "at most 100 changes per batch")
        return await run_in_threadpool(scan.submit, hub.conn, request.state.scan_token, batch)
