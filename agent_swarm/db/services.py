"""Credential registry for services, separate from agents and enrolled nodes."""

import sqlite3

from .connection import _writes
from .nodes import hash_token


@_writes
def register(conn: sqlite3.Connection, name: str, token_hash: str) -> bool:
    conn.execute(
        "INSERT OR IGNORE INTO service_senders(name, token_hash) VALUES (?, ?)",
        (name, token_hash),
    )
    row = conn.execute("SELECT token_hash FROM service_senders WHERE name=?", (name,)).fetchone()
    return bool(row and row["token_hash"] == token_hash)


def name_for_token(conn: sqlite3.Connection, token: str) -> str | None:
    row = conn.execute("SELECT name FROM service_senders WHERE token_hash=?", (hash_token(token),)).fetchone()
    return row["name"] if row else None


@_writes
def revoke(conn: sqlite3.Connection, name: str) -> bool:
    return conn.execute("DELETE FROM service_senders WHERE name=?", (name,)).rowcount > 0
