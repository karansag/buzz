"""Connections, and the lock and transaction every write function runs under."""

from __future__ import annotations

import sqlite3
import threading
import weakref
from functools import wraps
from pathlib import Path

from .. import message_index
from .schema import SCHEMA, _add_columns, _check_columns


_UNSET = object()


# Write functions take this lock, so the read-then-write steps inside each
# one are atomic across the hub's threads. Reads skip it: each thread reads
# through its own connection (see Connections), and WAL lets them run while
# a write commits. Reentrant, so write helpers can call one another.
_write_lock = threading.RLock()


_write_depth = threading.local()


def _writes(func):
    """Run a write function under the lock. When the outermost one ends, its
    thread's transaction is closed: rolled back if it raised, else committed.
    An open transaction would hold SQLite's write lock and stall every other
    thread's writes."""
    @wraps(func)
    def locked(conn, *args, **kwargs):
        with _write_lock:
            depth = getattr(_write_depth, "n", 0)
            _write_depth.n = depth + 1
            try:
                result = func(conn, *args, **kwargs)
            except BaseException:
                if depth == 0 and conn.in_transaction:
                    conn.rollback()
                raise
            finally:
                _write_depth.n = depth
            if depth == 0 and conn.in_transaction:
                conn.commit()
            return result
    return locked


def _reads(func):
    """Run a function's queries in one read transaction, so that they all see
    the same commit. Each thread has its own connection (see Connections), so
    WAL keeps it apart from other threads' writes, and it needs no lock.
    Inside a transaction this thread already has open, it reads within that."""
    @wraps(func)
    def together(conn, *args, **kwargs):
        if conn.in_transaction:
            return func(conn, *args, **kwargs)
        conn.execute("BEGIN")
        try:
            return func(conn, *args, **kwargs)
        finally:
            conn.rollback()
    return together


def _open(path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(path), check_same_thread=False, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.create_function("casefold", 1, lambda value: (value or "").casefold(), deterministic=True)
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn


class _ThreadConnection:
    """One thread's connection. Only that thread's local storage holds it, so
    it is dropped, and the connection closed, when the thread ends."""

    __slots__ = ("conn", "__weakref__")

    def __init__(self, conn: sqlite3.Connection):
        self.conn = conn

    def __del__(self):
        self.conn.close()


class Connections:
    """One SQLite connection per thread, all on one database file.

    The hub's request threads, its event loop and its monitor each get their
    own connection on first use, so one slow read no longer holds up the
    rest. It stands in for a sqlite3.Connection: the db functions take it as
    `conn`, and anything else is passed to the calling thread's connection.
    """

    def __init__(self, path: Path):
        self.path = path
        self.push_enabled = False
        self._local = threading.local()
        # Weak, so a thread's connection closes when the thread ends: the
        # server's worker threads come and go (anyio retires idle ones), and
        # strong references here leaked a connection and two file
        # descriptors per retired thread until the hub hit its fd limit.
        self._opened: weakref.WeakSet[_ThreadConnection] = weakref.WeakSet()
        self._opened_lock = threading.Lock()

    def _conn(self) -> sqlite3.Connection:
        held = getattr(self._local, "held", None)
        if held is None:
            held = self._local.held = _ThreadConnection(_open(self.path))
            with self._opened_lock:
                self._opened.add(held)
        return held.conn

    def execute(self, sql: str, params=()):
        return self._conn().execute(sql, params)

    def executemany(self, sql: str, params):
        return self._conn().executemany(sql, params)

    def executescript(self, sql: str):
        return self._conn().executescript(sql)

    def commit(self) -> None:
        self._conn().commit()

    def rollback(self) -> None:
        self._conn().rollback()

    def __enter__(self):
        return self._conn().__enter__()

    def __exit__(self, *exc):
        return self._conn().__exit__(*exc)

    def __getattr__(self, name: str):
        return getattr(self._conn(), name)

    def close(self) -> None:
        """Close every thread's connection. Call it when no thread is using them."""
        with self._opened_lock:
            opened, self._opened = list(self._opened), weakref.WeakSet()
        for held in opened:
            held.conn.close()
        self._local = threading.local()


def connect(path: str | Path) -> Connections:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conns = Connections(path)
    with _write_lock:
        # WAL is a property of the file: set once, every later connection uses it.
        conns.execute("PRAGMA journal_mode=WAL")
        # The old file is checked first: SCHEMA's indexes name its newest columns.
        _add_columns(conns)
        _check_columns(conns)
        conns.executescript(SCHEMA)
        message_index.ensure(conns, path)
    return conns
