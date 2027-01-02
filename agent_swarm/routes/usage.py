"""Optional, owner-only weekly usage summary."""

from __future__ import annotations

import asyncio
import os
from time import monotonic
from typing import Literal

import httpx
from fastapi import Depends, FastAPI
from pydantic import BaseModel, Field

from ..hub import Hub

CACHE_SECONDS = 60
FETCH_TIMEOUT = 9
MAX_BYTES = 32 * 1024


class Limit(BaseModel):
    label: str
    percent: int | None = Field(strict=True, ge=0, le=100)
    resets_at: str | None
    severity: Literal["normal", "warning", "critical"]


class Provider(Limit):
    id: str
    limits: list[Limit] = Field(default_factory=list)
    error: str | None = None
    fetched_at: str | None = None


class Summary(BaseModel):
    providers: list[Provider]
    fetched_at: str


async def _fetch(url: str) -> dict:
    async with asyncio.timeout(FETCH_TIMEOUT):
        async with httpx.AsyncClient(trust_env=False) as client:
            async with client.stream("GET", url) as response:
                response.raise_for_status()
                body = bytearray()
                async for chunk in response.aiter_bytes(chunk_size=4096):
                    if len(body) + len(chunk) > MAX_BYTES:
                        raise ValueError("usage summary is too large")
                    body.extend(chunk)
    return Summary.model_validate_json(body).model_dump(exclude_unset=True)


def register_routes(app: FastAPI, hub: Hub) -> None:
    url = os.environ.get("AGENT_SWARM_USAGE_URL", "").strip()
    lock = asyncio.Lock()
    expires = 0.0
    last_good: dict | None = None
    cached: dict = {"providers": [], "configured": False}

    @app.get("/api/usage-summary")
    async def usage_summary(_: None = Depends(hub.require_owner)):
        nonlocal expires, last_good, cached
        if not url:
            return cached
        async with lock:
            if monotonic() < expires:
                return cached
            try:
                last_good = await _fetch(url)
                cached = last_good
            except (httpx.HTTPError, httpx.InvalidURL, TimeoutError, ValueError):
                cached = (
                    {**last_good, "stale": True} if last_good is not None
                    else {"providers": [], "error": "Usage summary unavailable"}
                )
            expires = monotonic() + CACHE_SECONDS
            return cached
