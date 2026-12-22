"""Idle compaction: the hub types /compact into a queen's or the supervisor's
pane after it has been idle a while with a large context (#1063).

Off by default. The owner turns it on and sets the two numbers, which default
to Claude Code's own idle compaction: at least 200k tokens, idle 54 minutes.

Per harness:
  agy     on. What runs shows on screen: "1 task(s)" or "1 subagent" in the
          footer, or a line in the panel under the input box. A new
          "Conversation compacted" line confirms it.
  Codex   on, for agents on this machine only. A background terminal shows on
          screen ("1 background terminal running"), but a running subagent
          shows only in Codex's session log, which also gives the tokens and
          confirms the compaction (a new ContextCompaction item).
  Claude  native: Claude Code compacts idle sessions itself. Never sent.
  Pi      off: its /compact aborts work that is running.

Each check (once a minute) covers the current queens and supervisor, and
types into at most one pane. An agent is skipped, with the reason shown in
the panel, unless all of these hold: it runs on this machine, in a tested
version; its pane is at least 80 columns; the monitor calls it idle, with no
error; it has been idle long enough and had activity since the feature was
turned on; this idle period was not tried yet; no message to it is pending
or unknown; its input box is empty; nothing runs that the harness shows;
its context is known and large enough. The attempt is saved first, then
every check runs again under the pane lock, and the command is typed once,
with no second Enter. An unclear result is recorded and never retried; the
next try waits for the agent's next activity.

Known limits: jobs started outside the harness (nohup, setsid) are not
visible to Buzz, on any harness; in the scratch tests such a job kept
running. A session log or screen layout from an untested version is not
read: that agent is skipped.
"""

from __future__ import annotations

import functools
import json
import logging
import os
import re
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path

from fastapi import HTTPException

from . import activity, db, handoff, harnesses, nodes, tmux

log = logging.getLogger(__name__)

# What the hub does for each harness. Only "on" is ever typed into.
MODES = {"agy": "on", "codex": "on", "claude": "native", "pi": "off"}
NOTES = {
    "agy": "Jobs started outside agy are not visible to Buzz.",
    "codex": "Agents on this machine only: a running subagent shows only in Codex's session log.",
    "claude": "native: Claude Code compacts idle sessions itself, so Buzz never sends /compact.",
    "pi": "off: Pi's /compact stops work that is running.",
}
# The versions the scratch tests ran. Another version may lay out its
# screen or log differently, so it is skipped.
TESTED = {"agy": frozenset({"1.6.1"}), "codex": frozenset({"0.177.4"})}
MIN_COLUMNS = 80
CHECK_EVERY = 60.0
# How long to look for the end of a compaction. agy took 7 s, Codex 2-5 s.
CONFIRM_WAIT = 90.0
CONFIRM_POLL = 2.0
LOG_CHUNK = 4 << 20


# ---- agy's screen -----------------------------------------------------------

_RULE = re.compile(r"^\s*─{8,}")
_AGY_FOOTER = re.compile(r"^\s*\? for shortcuts\b")
_AGY_BUSY = re.compile(r"\b\d+ task\(s\)|\b\d+ subagents?\b")
_AGY_TOKENS = re.compile(r"\bctx\s*\[[█░]+\]\s*[\d.]+%\s*\(\s*([\d.]+)\s*([kKmM]?)\s*/")
_AGY_DONE = re.compile(r"\bConversation compacted\b")
_AGY_WORKING = re.compile(r"\besc to (?:cancel|interrupt)\b|\bCompacting conversation\b")


@dataclass
class Screen:
    """What one capture says. `busy` and `unclear` are reasons, or None."""
    input_empty: bool = False
    busy: str | None = None
    unclear: str | None = None
    compactions: int = 0
    tokens: int | None = None


def _size(number: str, unit: str) -> int:
    return round(float(number) * {"": 1, "k": 1e3, "m": 1e6}[unit.lower()])


def _boxed(lines: list[str], at: int) -> bool:
    """The input box is the one row at `at`, between two rules: a draft of
    several lines has more rows before the closing rule."""
    above = [ln for ln in lines[:at] if ln.strip()]
    below = [ln for ln in lines[at + 1:] if ln.strip()]
    return bool(above) and bool(below) and bool(_RULE.match(above[-1])) and bool(_RULE.match(below[0]))


def read_agy(plain: str) -> Screen:
    lines = plain.splitlines()
    screen = Screen(compactions=sum(bool(_AGY_DONE.search(ln)) for ln in lines))
    prompts = [i for i, ln in enumerate(lines) if re.match(r"^>(?: |$)", ln)]
    if not prompts:
        screen.unclear = "cannot find agy's input box"
        return screen
    at = prompts[-1]
    after = [ln for ln in lines[at + 1:] if ln.strip()]
    screen.input_empty = lines[at].strip() == ">" and _boxed(lines, at)
    footer = next((i for i, ln in enumerate(after) if _AGY_FOOTER.match(ln)), None)
    if footer is None:
        screen.unclear = "cannot see agy's footer"
        return screen
    # The footer may wrap, and the status line follows it: all of it counts.
    if any(_AGY_BUSY.search(ln) for ln in after[footer:]):
        screen.busy = "a task or subagent runs (agy's footer)"
    elif any("●" in ln for ln in after[:footer]):
        screen.busy = "a job shows in agy's panel"
    elif any(_AGY_WORKING.search(ln) for ln in lines):
        screen.busy = "agy is working"
    if m := next(filter(None, map(_AGY_TOKENS.search, after[footer:])), None):
        screen.tokens = _size(m[1], m[2])
    return screen


# ---- Codex's screen and session log -----------------------------------------

_CODEX_BUSY = re.compile(r"\b\d+ background terminals? running\b")
_CODEX_WORKING = re.compile(r"\besc to interrupt\b|\bWorking \(")
_CODEX_FOOTER = re.compile(r"\? for shortcuts\b")
_SGR = re.compile(r"\x1b\[[0-9;]*m")


def read_codex(colored: str) -> Screen:
    plain = activity.strip_colors(colored)
    lines = plain.splitlines()
    screen = Screen()
    if _CODEX_BUSY.search(plain):
        screen.busy = "a background terminal runs"
    elif _CODEX_WORKING.search(plain):
        screen.busy = "Codex is working"
    prompts = [i for i, ln in enumerate(lines) if ln.lstrip().startswith("›")]
    if not prompts:
        screen.unclear = "cannot find Codex's input box"
        return screen
    at = prompts[-1]
    if not any(_CODEX_FOOTER.search(ln) for ln in lines[at + 1:]):
        screen.unclear = "cannot see Codex's footer"
        return screen
    # After the prompt mark: nothing, or only the dim placeholder text, in a
    # box of one row.
    rest = re.sub(r"^\s*(?:\x1b\[[0-9;]*m)*›(?:\x1b\[[0-9;]*m)*\s?", "", colored.splitlines()[at]).rstrip()
    screen.input_empty = _boxed(lines, at) and (not _SGR.sub("", rest).strip() or bool(
        re.fullmatch(r"\x1b\[2m[^\x1b]*\x1b\[0m\s*", rest)))
    return screen


@dataclass
class _LogState:
    inode: int = -1
    offset: int = 0
    # Subagents started and not yet completed, in the order of the log.
    open: set = field(default_factory=set)
    compactions: int = 0
    tokens: int | None = None
    # Why the log cannot be trusted now: a line that does not parse, or a
    # last line still being written. Then the agent is skipped.
    unclear: str | None = None
    broken: bool = False


class CodexLog:
    """Reads Codex session logs as they grow: open subagents, compactions
    and the context size after the last model call."""

    def __init__(self):
        self.paths: dict[str, Path] = {}
        self.states: dict[Path, _LogState] = {}

    def path(self, session: str | None) -> Path | None:
        if not session:
            return None
        found = self.paths.get(session)
        if found is None or not found.is_file():
            found = handoff.find_source("codex", session)
            if found is None:
                return None
            self.paths[session] = found
        return found

    def read(self, session: str | None) -> _LogState | None:
        path = self.path(session)
        if path is None:
            return None
        try:
            stat = path.stat()
            state = self.states.get(path)
            if state is None or state.inode != stat.st_ino or stat.st_size < state.offset:
                state = self.states[path] = _LogState(inode=stat.st_ino)
            with path.open("rb") as stream:
                stream.seek(state.offset)
                pending = b""
                # Whole lines only. One line can be far longer than a chunk
                # (a compaction holds the history); the last may be half written.
                while chunk := stream.read(LOG_CHUNK):
                    pending += chunk
                    end = pending.rfind(b"\n") + 1
                    if end:
                        self._take(state, pending[:end])
                        state.offset += end  # only once every line in it is read
                        pending = pending[end:]
        except OSError:
            return None
        if state.broken:
            state.unclear = "its Codex session log has a line that does not parse"
        elif pending:
            state.unclear = "its Codex session log is being written"
        else:
            state.unclear = None
        return state

    @staticmethod
    def _take(state: _LogState, whole: bytes) -> None:
        for line in whole.splitlines():
            if not line.strip():
                continue
            try:
                CodexLog._line(state, json.loads(line))
            except Exception:
                # Not the shape Codex 0.177.4 writes: trust nothing after it.
                state.broken = True

    @staticmethod
    def _line(state: _LogState, entry) -> None:
        payload = entry.get("payload") if isinstance(entry, dict) else None
        if not isinstance(payload, dict):
            return
        if payload.get("type") == "token_count" and (info := payload.get("info")) is not None:
            usage = info["last_token_usage"] if isinstance(info, dict) else None
            total = usage.get("total_tokens") if isinstance(usage, dict) else None
            if type(total) is not int:
                raise ValueError("a token count without a total")
            state.tokens = total
        if payload.get("type") != "item_completed":
            return
        item = payload.get("item")
        if not isinstance(item, dict):
            raise ValueError("an item that is not an object")
        if item.get("type") == "ContextCompaction":
            state.compactions += 1
        elif item.get("type") == "SubAgentActivity":
            thread, kind = item.get("agent_thread_id"), item.get("kind")
            if not isinstance(thread, str) or not thread or not isinstance(kind, str):
                raise ValueError("a subagent entry without a thread id and kind")
            # Any kind but "completed" leaves it open: unsure means busy.
            if kind == "completed":
                state.open.discard(thread)
            else:
                state.open.add(thread)


# ---- This machine's processes -------------------------------------------------

def _children() -> dict[int, list[int]]:
    tree: dict[int, list[int]] = {}
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        try:
            stat = Path(f"/proc/{name}/stat").read_text()
        except OSError:
            continue
        ppid = int(stat[stat.rfind(")") + 2:].split()[1])
        tree.setdefault(ppid, []).append(int(name))
    return tree


# The binary a running harness was started from. An update replaces the file
# on disk ("agy.1797….old (deleted)"), so the name may have a suffix.
_EXECUTABLE = {"agy": re.compile(r"agy(?:\.\d+\.old)?"), "codex": re.compile(r"codex")}


def _stat(pid: int) -> list[str] | None:
    """/proc/PID/stat after the command name: state, ppid, pgrp, session,
    tty, tpgid, ..."""
    try:
        text = Path(f"/proc/{pid}/stat").read_text()
    except OSError:
        return None
    return text[text.rfind(")") + 2:].split()


def harness_process(flavor: str, pane: str) -> int:
    """The pid of the harness in a local pane. Unready unless it is plainly
    the program in front: tmux names it as the pane's command, and it is the
    only such binary below the pane, running in the terminal's foreground
    process group and not stopped. Anything else is ambiguous."""
    pattern = _EXECUTABLE.get(flavor)
    out = tmux._tmux_out("display-message", "-p", "-t", pane, "#{pane_pid} #{pane_current_command}")
    root, _, command = (out or "").strip().partition(" ")
    if pattern is None or not root.isdigit():
        raise Unready("cannot see the program in its pane")
    if command != flavor:
        raise Unready(f"the program in front is {command or 'unknown'}, not {flavor}")
    stat = _stat(int(root))
    foreground = int(stat[5]) if stat else -1
    tree, todo, found = _children(), [int(root)], []
    while todo:
        pid = todo.pop()
        try:
            exe = os.readlink(f"/proc/{pid}/exe")
        except OSError:
            exe = ""
        if exe and pattern.fullmatch(Path(exe.removesuffix(" (deleted)")).name):
            found.append(pid)
        todo += tree.get(pid, [])
    if len(found) != 1:
        raise Unready(f"{len(found)} {flavor} processes in its pane, not one")
    stat = _stat(found[0])
    if stat is None or foreground <= 0 or int(stat[2]) != foreground:
        raise Unready(f"{flavor} is not the program in front of its pane")
    if stat[0] in "Tt":
        raise Unready(f"{flavor} is stopped")
    return found[0]


# Exactly what a tested build prints for --version, and nothing else.
_VERSION_OUTPUT = {"agy": re.compile(r"(\d+\.\d+\.\d+)\n"),
                   "codex": re.compile(r"codex-cli (\d+\.\d+\.\d+)\n")}


def _exe_id(pid: int) -> tuple[int, int] | None:
    """Which file the process runs now (it changes on exec, even for the same pid)."""
    try:
        st = os.stat(f"/proc/{pid}/exe")
    except OSError:
        return None
    return st.st_dev, st.st_ino


@functools.lru_cache(maxsize=64)
def _version(flavor: str, pid: int, _started_at: str, exe: tuple[int, int]) -> str | None:
    # /proc/PID/exe runs the very binary the process started from, even
    # after an update replaced the file: its version, not the new one's.
    # (agy is one binary with no package file beside it to read instead.)
    try:
        done = subprocess.run([f"/proc/{pid}/exe", "--version"], capture_output=True, text=True, timeout=15)
    except (subprocess.SubprocessError, OSError):
        return None
    if _exe_id(pid) != exe:
        return None  # it ran another binary meanwhile: what we ran is not what runs
    m = _VERSION_OUTPUT[flavor].fullmatch(done.stdout) if done.returncode == 0 else None
    return m[1] if m else None


def harness_version(flavor: str, pane: str) -> str | None:
    pid = harness_process(flavor, pane)
    stat, exe = _stat(pid), _exe_id(pid)
    if stat is None or exe is None:
        return None
    found = _version(flavor, pid, stat[19], exe)
    if found is None:
        _version.cache_clear()  # unsure is never kept: ask again next time
    return found


def pane_width(pane: str) -> int | None:
    out = tmux._tmux_out("display-message", "-p", "-t", pane, "#{pane_width}")
    try:
        return int((out or "").strip())
    except ValueError:
        return None


# ---- The check -----------------------------------------------------------------

@dataclass
class Look:
    screen: Screen
    tokens: int | None
    compactions: int
    base: float = 0.0  # the last real activity: claims since then count


class Unready(Exception):
    """Why an agent is not compacted now."""


class IdleCompactor:
    def __init__(self, hub):
        self.hub = hub
        self.codex = CodexLog()
        # Each covered agent's state for the panel: {user_id: {...}}.
        self.seen: dict[str, dict] = {}

    # The parts that read the outside world, so tests can replace them.
    def version(self, flavor: str, pane: str) -> str | None:
        return harness_version(flavor, pane)

    def width(self, pane: str) -> int | None:
        return pane_width(pane)

    def look(self, r: dict, node: nodes.Node, settled: bool = True) -> Look:
        """The agent's screen now, and for Codex its session log. `settled`:
        the screen must be the one the monitor last saw and called idle."""
        text, err = node.capture(r["tmux_pane"], r.get("tmux_server"), True)
        if err is not None or text is None:
            raise Unready("cannot read its screen")
        # The monitor called it idle from a screen that has not changed since.
        seen = (self.hub.registry.get(r["user_id"]) or {}).get("hash")
        if settled and (seen is None or activity.snapshot_hash(activity.strip_colors(text)) != seen):
            raise Unready("its screen changed since the monitor's last look")
        if r["flavor"] == "agy":
            screen = read_agy(activity.strip_colors(text))
            tokens = screen.tokens
            context = (self.hub.registry.get(r["user_id"]) or {}).get("context") or {}
            if tokens is None and context.get("estimated") and context.get("percent") is not None:
                tokens = round(context["percent"] * 10_000)  # agy's estimate is a share of 1.0M
            return Look(screen, tokens, screen.compactions)
        screen = read_codex(text)
        state = self.codex.read(r.get("agent_id"))
        if state is None:
            raise Unready("cannot read its Codex session log")
        if state.unclear:
            raise Unready(state.unclear)
        if state.open:
            screen.busy = screen.busy or "a subagent runs (Codex session log)"
        return Look(screen, state.tokens, state.compactions)

    def _ready(self, r: dict, node: nodes.Node | None, settings: dict, now: float,
               attempt: int | None = None) -> tuple[float, Look]:
        """(idle since, look) when the agent may be compacted now; else Unready.
        `attempt` is the claim being typed under the pane lock: its own claim
        and its own place in the fence do not count against it."""
        user_id, flavor = r["user_id"], r.get("flavor")
        mode = MODES.get(flavor or "", "off")
        if mode != "on":
            raise Unready(mode if mode == "native" else f"off for {flavor or 'this harness'}")
        if node is None or node is not self.hub.fleet.local:
            raise Unready("on another machine: the hub cannot check its harness version"
                          + (" or session log" if flavor == "codex" else ""))
        state = self.hub.registry.get(user_id) or {}
        if state.get("status") != "idle":
            raise Unready(f"not idle ({(state.get('status') or 'unknown').replace('_', ' ')})")
        if state.get("error"):
            raise Unready("an error shows on its screen")
        base = max(filter(None, [db.last_activity(self.hub.conn, user_id), r.get("registered_at")]), default=0.0)
        last = db.last_idle_compaction(self.hub.conn, user_id)
        if last and last["id"] != attempt and last["claimed_at"] >= base:
            raise Unready(f"already tried this idle period ({last['result']})")
        if settings.get("enabled_at") and base < settings["enabled_at"]:
            raise Unready("idle since before this was turned on; waits for its next activity")
        since = max(base, state.get("changed_at") or 0.0)
        if now - since < settings["idle_minutes"] * 60:
            raise Unready(f"idle {int((now - since) // 60)} of {settings['idle_minutes']} min")
        if why := db.undelivered_message(self.hub.conn, user_id):
            raise Unready(f"a message to it is {why}")
        with self.hub.restart_lock:
            if user_id in self.hub.restarting or (attempt is None and user_id in self.hub.pressing):
                raise Unready("a restart, switch or terminal input is in progress")
        width = self.width(r["tmux_pane"])
        if width is None or width < MIN_COLUMNS:
            raise Unready(f"pane is {width or 'of unknown'} columns, under {MIN_COLUMNS}")
        if not settings["enabled"]:
            raise Unready("idle compaction is off")  # never run its program then
        version = self.version(flavor, r["tmux_pane"])
        if version not in TESTED[flavor]:
            raise Unready(f"{flavor} {version or 'version unknown'} is not tested")
        look = self.look(r, node)
        if look.screen.unclear:
            raise Unready(look.screen.unclear)
        if look.screen.busy:
            raise Unready(look.screen.busy)
        if not look.screen.input_empty:
            raise Unready("its input box is not empty")
        if look.tokens is None:
            raise Unready("context unknown")
        if look.tokens < settings["min_tokens"]:
            raise Unready(f"context {look.tokens:,} tokens, under {settings['min_tokens']:,}")
        look.base = base
        return since, look

    def tick(self, now: float | None = None) -> str | None:
        """One check. Returns the agent typed into, if any."""
        now = time.time() if now is None else now
        settings = db.idle_compact_settings(self.hub.conn)
        covered = db.queens_and_supervisor(self.hub.conn)
        rows = [r for r in db.list_recipients(self.hub.conn) if r["user_id"] in covered]
        ready, seen = [], {}
        for r in rows:
            entry = {"user_id": r["user_id"], "flavor": r.get("flavor"), "at": now}
            try:
                since, look = self._ready(r, self.hub.node_of(r), settings, now)
                entry.update(state="ready", idle_since=since, tokens=look.tokens)
                ready.append((since, r, look))
            except Unready as why:
                entry.update(state="skipped", reason=str(why))
            except Exception:
                log.exception("idle compaction check of %s failed", r["user_id"])
                entry.update(state="skipped", reason="the check failed")
            seen[r["user_id"]] = entry
        self.seen = seen
        if not settings["enabled"] or not ready:
            return None
        since, r, look = min(ready, key=lambda t: t[0])
        done = self.compact(r, since, look, settings, now)
        seen[r["user_id"]].update(done)
        return None if done["state"] == "skipped" else r["user_id"]

    def compact(self, r: dict, since: float, look: Look, settings: dict, now: float) -> dict:
        user_id, node = r["user_id"], self.hub.fleet.local
        start = time.monotonic()
        row_id = db.claim_idle_compaction(self.hub.conn, user_id, r["flavor"], since, look.tokens, look.base)
        if row_id is None:
            return {"state": "skipped", "reason": "already tried this idle period"}
        before = {}

        def recheck() -> str | None:
            # Under the pane lock: everything again, from a fresh look and
            # with the settings and roles as they are now.
            fresh = db.idle_compact_settings(self.hub.conn)
            if not fresh["enabled"]:
                return "turned off"
            if user_id not in db.queens_and_supervisor(self.hub.conn):
                return "no longer a queen or the supervisor"
            try:
                _, again = self._ready(r, node, fresh, now + time.monotonic() - start, attempt=row_id)
            except Unready as why:
                return str(why)
            before["compactions"] = again.compactions
            return None

        command = harnesses.compact_command_for_flavor(r["flavor"]) or "/compact"
        try:
            sent = self.hub.type_into(r, node, lambda: node.deliver(
                nodes.new_op_id(), r["tmux_pane"], r.get("tmux_server"), command,
                submit_key=r.get("submit_key") or harnesses.DEFAULT_SUBMIT_KEY,
                flavor=r["flavor"], retry_submit=False,
            ), check=recheck)
        except HTTPException as exc:
            detail = exc.detail.get("error") if isinstance(exc.detail, dict) else str(exc.detail)
            return self._finish(row_id, "not sent", detail)
        if sent.status == "failed":
            return self._finish(row_id, "failed", sent.error or "nothing reached the pane")
        # "unknown": the command may have gone in. Watch for the end as if it
        # had, and never type it again.
        unsure = f"; delivery unknown: {sent.error}" if sent.status == "unknown" else ""
        deadline = time.monotonic() + CONFIRM_WAIT
        while time.monotonic() < deadline:
            time.sleep(CONFIRM_POLL)
            try:
                if self.look(r, node, settled=False).compactions > before["compactions"]:
                    return self._finish(row_id, "compacted", None)
            except Unready:
                continue
        return self._finish(row_id, "not confirmed", "no end of the compaction seen" + unsure)

    def _finish(self, row_id: int, result: str, detail: str | None) -> dict:
        db.finish_idle_compaction(self.hub.conn, row_id, result, detail)
        log.info("idle compaction %d: %s%s", row_id, result, f" ({detail})" if detail else "")
        return {"state": result, "reason": detail}

    def view(self) -> dict:
        settings = db.idle_compact_settings(self.hub.conn)
        return {
            "settings": {k: settings[k] for k in ("enabled", "min_tokens", "idle_minutes", "enabled_at")},
            "harnesses": [{"flavor": f, "mode": m, "note": NOTES[f]} for f, m in MODES.items()],
            "agents": sorted(self.seen.values(), key=lambda e: e["user_id"]),
            "recent": db.recent_idle_compactions(self.hub.conn, 20),
        }
