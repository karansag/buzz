"""Enrolled machines, their tokens and snapshots."""

from __future__ import annotations

import json
import sqlite3
import time

from .connection import _writes


@_writes
def hub_id(conn: sqlite3.Connection) -> str:
    """A random id minted once per database. Nodes scope their record of
    executed commands by it, since message ids restart with a new database."""
    import uuid

    row = conn.execute("SELECT value FROM meta WHERE key='hub_id'").fetchone()
    if row:
        return row["value"]
    value = uuid.uuid4().hex
    conn.execute("INSERT OR IGNORE INTO meta(key, value) VALUES('hub_id', ?)", (value,))
    return conn.execute("SELECT value FROM meta WHERE key='hub_id'").fetchone()["value"]


def hash_token(token: str) -> str:
    import hashlib

    return hashlib.sha256(token.encode("utf-8")).hexdigest()


@_writes
def set_node_token(conn: sqlite3.Connection, name: str, token: str) -> None:
    """Enrol a node, or rotate its token. Only the hash is kept."""
    now = time.time()
    conn.execute(
        "INSERT INTO nodes(name, token_hash, created_at) VALUES(?,?,?) "
        "ON CONFLICT(name) DO UPDATE SET token_hash=excluded.token_hash",
        (name, hash_token(token), now),
    )


def node_for_token(conn: sqlite3.Connection, token: str) -> str | None:
    """The node a bearer token belongs to, or None."""
    row = conn.execute(
        "SELECT name FROM nodes WHERE token_hash=?", (hash_token(token),)
    ).fetchone()
    return row["name"] if row else None


@_writes
def touch_node(
    conn: sqlite3.Connection,
    name: str,
    version: str | None = None,
    tmux_server: str | None = None,
    harnesses: list[str] | None = None,
) -> None:
    """Record what a node last told us about itself, and when."""
    conn.execute(
        "UPDATE nodes SET last_seen=?, version=COALESCE(?, version), "
        "tmux_server=COALESCE(?, tmux_server), harnesses=COALESCE(?, harnesses) WHERE name=?",
        (
            time.time(),
            version,
            tmux_server,
            json.dumps(harnesses) if harnesses is not None else None,
            name,
        ),
    )


@_writes
def set_node_code(conn: sqlite3.Connection, name: str, code: dict[str, str] | None) -> None:
    """Keep what the node that just connected runs; None when it does not say,
    also after one that did."""
    conn.execute("UPDATE nodes SET code=? WHERE name=?", (json.dumps(code) if code else None, name))


@_writes
def save_node_snapshot(conn: sqlite3.Connection, node: str, snapshot: dict) -> None:
    """Keep `node`'s newest snapshot, replacing the one before it."""
    conn.execute(
        "INSERT INTO node_snapshots(node, taken_at, snapshot) VALUES(?,?,?) "
        "ON CONFLICT(node) DO UPDATE SET taken_at=excluded.taken_at, snapshot=excluded.snapshot",
        (node, str(snapshot.get("taken_at") or ""), json.dumps(snapshot)),
    )


def node_snapshot(conn: sqlite3.Connection, node: str) -> dict | None:
    """The newest snapshot `node` posted, or None if it never did."""
    row = conn.execute("SELECT snapshot FROM node_snapshots WHERE node=?", (node,)).fetchone()
    if row is None:
        return None
    try:
        return json.loads(row["snapshot"])
    except ValueError:
        return None


def node_enrolled(conn: sqlite3.Connection, name: str) -> bool:
    return conn.execute("SELECT 1 FROM nodes WHERE name=?", (name,)).fetchone() is not None


def list_nodes(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        "SELECT name, created_at, last_seen, version, tmux_server, harnesses, code FROM nodes ORDER BY name"
    ).fetchall()
    result = []
    for r in rows:
        d = dict(r)
        d["harnesses"] = json.loads(d["harnesses"]) if d.get("harnesses") else []
        d["code"] = json.loads(d["code"]) if d["code"] else None
        result.append(d)
    return result


@_writes
def delete_node(conn: sqlite3.Connection, name: str) -> bool:
    cur = conn.execute("DELETE FROM nodes WHERE name=?", (name,))
    return cur.rowcount > 0
