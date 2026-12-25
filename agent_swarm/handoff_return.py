"""Return an agent to a harness it was in before, with that harness's own session.

A switch turns a conversation into plain turns, so the old harness's full
tool output and thinking stay behind in its session file. When the agent
comes back to that harness, Buzz starts from a copy of that file and adds
only the turns that happened since.

The chain of sessions is kept in the notes of the sessions Buzz wrote (see
handoff._write_session_note): each names the session its switch came from,
how that one stood then (`from`), and how much of its own file the switch
wrote (`base`). Such a note belongs to the session file, not to the agent's
name or pane, so a rename, a restart or a further switch loses nothing.
agy makes its copy itself, and Buzz writes no session of it: see agy_return.

The old file is only read. Whenever something is not certain, `find` says why
and the switch converts the conversation as it always did.
"""

from __future__ import annotations

import json
import re
import shutil
import uuid
from dataclasses import dataclass, field
from pathlib import Path

from . import agy_return, handoff, harnesses

# The largest session that is copied, and what must stay free on the disk
# after it: each return makes one more copy, and none is ever deleted.
MAX_BYTES = 200_000_000
FREE_BYTES = 5_000_000_000

# How much of the target's window the old session and the new turns may fill.
# More than a conversion (half): the session worked at this size before, and
# at half, 29 of 70 Codex sessions here would not have come back.
WINDOW_SHARE = 0.75

# Closes a tool call that the switch away cut off.
STOPPED = "[stopped by the switch to another harness; whether it finished is not known, so check]"

# Nothing may start or act by itself in a Claude copy. Claude builds the jobs
# of a session (CronCreate, ScheduleWakeup) again from `toolUseResult`, its
# own record of what a tool did, which the model never sees: a copy has none.
# It has none of the "*_carry" attachments either, in which Claude keeps such
# things over a compaction. Of the records outside the conversation it has
# only these. Not, for example, messages typed but not read, a worktree, or
# artifacts to watch.
#
# Nor does a copy give more rights than the switch starts Claude with: no
# permission mode of the old session, in no record, and no tools that a
# command had allowed. The agent is told when it had ended in plan mode.
_CLAUDE_KEPT = ("ai-title", "atis-latch", "custom-title", "data-flow-incomplete", "data-flow-records", "derived-from",
                "session-owner", "summary", "tools-used")
_CLAUDE_CARRY = "_carry"
# Tools that plan or watch something, as Claude names them now. A newer one
# may keep its jobs in another way, so with one the conversation is converted.
_CLAUDE_PLANS = ("CronCreate", "CronDelete", "CronList", "ScheduleWakeup", "Monitor", "RemoteTrigger")
_LIKE_A_PLAN = re.compile(r"(?!mcp__).*(?:cron|schedul|wake|remind|loop|monitor|trigger|timer)", re.IGNORECASE)
# Jobs that any Claude session in the folder runs. They are the project's.
_CLAUDE_JOB_FILE = Path(".claude") / "scheduled_tasks.json"


class Uncertain(Exception):
    """Why the old session is not used."""


@dataclass
class Return:
    """The old session, and what happened since."""

    session: str
    path: Path
    size: int
    head: list[handoff.Turn] = field(repr=False)  # the old conversation as it was read
    raw: int  # how many turns the file itself holds
    since: list[handoff.Turn] = field(repr=False)
    through: list[str]  # the harnesses it was in since then, in order
    provider: str | None  # Codex: the model provider the session names
    tokens: int  # about what the old session fills of the window
    rows: list[dict] = field(repr=False)  # for the note of the copy: what its turns are
    jobs: bool  # it had scheduled jobs when the agent left
    planning: bool = False  # it ended in plan mode
    job_file: bool = False  # its folder has jobs of its own


def standing(turns: list[handoff.Turn]) -> dict:
    """How far a session's conversation goes: its turns as the file holds them."""
    return {"count": len(turns), "digest": handoff._progress(turns)[-1] if turns else ""}


def _starts_with(turns: list[handoff.Turn], stand: dict) -> bool:
    return standing(turns[:stand["count"]]) == stand


def _read(flavor: str, session: str, path: Path) -> tuple[list[handoff.Turn], Path]:
    """The session's turns as the file holds them, and the file whose note
    says what switches wrote (handoff.raw_turns). Or Uncertain."""
    intake = handoff.Intake((flavor, session))
    turns, noted = handoff.raw_turns(flavor, path, intake)
    if intake.unclear or intake.unreadable or intake.lost:
        raise Uncertain(f"the {flavor} session {session} cannot be read with certainty")
    return turns, noted


def _marks(flavor: str, turns: list[handoff.Turn], noted: Path) -> list[dict]:
    """A row for each turn of the session, for the note of its copy: what its
    own note says, else what the harness's record says. Or Uncertain, when a
    switch wrote into it and nothing says what. None for agy: it makes the copy."""
    if flavor == "agy":
        return []
    try:
        note = handoff._read_session_note(noted)
    except ValueError as error:
        raise Uncertain(f"Buzz's note of its earlier {flavor} session is damaged") from error
    if note is None and any(handoff._is_notice(turn) for turn in turns):
        raise Uncertain(f"Buzz has no note of what a switch wrote into its earlier {flavor} session")
    written = note[1] if note else {}
    return [handoff._row_of(turn, written) or handoff._row(turn) for turn in turns if turn.voice != "tool"]


def _left(source: dict) -> tuple[Path, list[handoff.Turn], Path]:
    """The file of a session a switch left, its turns and the file with its
    note (_read), if it is still as it was then.
    Lines without a turn may follow: Claude writes some when it is stopped."""
    flavor, session = source["flavor"], source["session"]
    path = handoff.find_source(flavor, session)
    if path is None:
        raise Uncertain(f"the file of the {flavor} session {session} is gone")
    changed = Uncertain(f"the {flavor} session {session} has changed since the agent left it")
    if path.stat().st_size < source["size"] or handoff._file_digest(path, source["size"]) != source["sha256"]:
        raise changed
    turns, noted = _read(flavor, session, path)
    if standing(turns) != source["stand"]:
        raise changed
    return path, turns, noted


def find(item: handoff.Switch, raw: list[handoff.Turn], intake: handoff.Intake) -> Return:
    """The session to return to, or Uncertain with the reason. `raw` are the
    turns of the session the agent is in now."""
    unknown = Uncertain(f"Buzz knows no earlier {item.to} session of this agent")
    flavor, session, path = item.from_flavor, item.from_agent_id, item.source_path
    segments: list[list[handoff.Turn]] = []
    through: list[str] = []
    seen = {session}
    try:
        while True:
            if not segments and (intake.unclear or intake.unreadable or intake.lost):
                raise Uncertain(f"its {flavor} session does not say with certainty what is new")
            if flavor == "agy":
                handed = agy_return.handed_over(raw)
                if handed is None:
                    raise unknown if not (raw and raw[0].summary) else Uncertain(
                        "its agy session was compacted, so what is new there is not certain")
                source, new = handed
            else:
                link = handoff.session_link(path)
                if link is None:
                    raise unknown
                if not _starts_with(raw, link["base"]):
                    raise Uncertain(f"its {flavor} session was compacted or taken back, so what is new there is not certain")
                source, new = link["from"], raw[link["base"]["count"]:]
            segments.insert(0, new)
            through.insert(0, flavor)
            flavor, session = source["flavor"], source["session"]
            if session in seen:
                raise unknown
            seen.add(session)
            path, raw, noted = _left(source)
            if flavor == item.to:
                break
        try:
            size = agy_return.size(session) if item.to == "agy" else path.stat().st_size
        except FileNotFoundError:
            raise Uncertain("its earlier agy conversation is gone") from None
        if size > MAX_BYTES:
            raise Uncertain(f"its earlier {item.to} session is {_megabytes(size)}, over the {_megabytes(MAX_BYTES)} "
                            "that Buzz copies")
        if shutil.disk_usage(harnesses.home(item.to)).free - size < FREE_BYTES:
            raise Uncertain(f"a copy of {_megabytes(size)} would leave less than {_megabytes(FREE_BYTES)} free on the disk")
        rows = _marks(item.to, raw, noted)
        survey = _SURVEYS[item.to](path)
        if item.to == "agy" and agy_return.in_use(session) is not False:
            raise Uncertain("its earlier agy conversation is open in another agy, or this machine cannot show that")
        if survey.leaf is None and item.to in ("claude", "pi"):
            raise Uncertain(f"its earlier {item.to} session has no record that new turns could follow")
        if survey.unknown:
            raise Uncertain(f"its earlier {item.to} session used {survey.unknown}, and Buzz does not know whether that would "
                            "start again by itself in a copy")
        # The prompts and notes of the switches in between are answered.
        since = [turn for segment in segments for turn in segment if not handoff._is_notice(turn)]
        return Return(session, path, size, handoff._expand_seed(handoff._restore_handoff(raw, noted)), len(raw), since, through,
                      survey.provider, survey.tokens, rows, bool(survey.jobs), survey.mode == "plan",
                      item.to == "claude" and bool(item.cwd) and (Path(item.cwd) / _CLAUDE_JOB_FILE).exists())
    except (OSError, ValueError) as error:
        raise Uncertain(f"an earlier session cannot be read: {error}") from error
    except (KeyError, TypeError, AttributeError) as error:
        raise Uncertain("an earlier session, or Buzz's note of it, is not in a form Buzz knows") from error


def _megabytes(size: int) -> str:
    return f"{max(size, 100_000) / 1e6:,.1f} MB" if size < 1e9 else f"{size / 1e9:,.0f} GB"


def says(back: Return, to: str) -> str:
    since = f"plus the {handoff._count(len(back.since), 'turn', 'turns')} since then" if back.since else "with nothing new since then"
    jobs = "; scheduled jobs it had set up there do not start again" if back.jobs else ""
    if back.planning:
        jobs += "; that session was in plan mode, and the copy is not"
    if back.job_file:
        jobs += f"; the jobs in {_CLAUDE_JOB_FILE} of its folder are the project's and may run, as in any session there"
    return f"it was on {to} before and continues a copy of that session ({_megabytes(back.size)}), {since}{jobs}"


# ---------- the old session's own records ----------


@dataclass
class _Survey:
    leaf: str | None = None  # the record the next one follows
    calls: dict[str, str] = field(default_factory=dict)  # tool calls with no result: id and name or kind
    number: int | None = None  # Codex: the last record's number
    provider: str | None = None
    tokens: int = 0
    # Claude: the jobs scheduled and not deleted, by the id of the call or of
    # the job. True for the one wake-up a session can have.
    jobs: dict[str, bool] = field(default_factory=dict)
    mode: str | None = None  # Claude: its last permission mode
    unknown: str | None = None  # a tool that may have planned something, in a way Buzz does not know


class _Meter:
    """What fills the window: what the harness counted last, or, after a
    compaction, about what the records since then hold."""

    def __init__(self) -> None:
        self.counted, self.chars = 0, 0

    def count(self, tokens) -> None:
        if isinstance(tokens, int) and tokens > 0:
            self.counted, self.chars = tokens, 0

    def add(self, content) -> None:
        self.chars += len(json.dumps(content))

    def compacted(self, content) -> None:
        self.counted, self.chars = 0, 0
        self.add(content)

    def tokens(self) -> int:
        return self.counted + self.chars // handoff.CHARS_PER_TOKEN


def _claude_carry(record: dict) -> dict | None:
    attachment = record.get("attachment")
    return attachment if isinstance(attachment, dict) and str(attachment.get("type")).endswith(_CLAUDE_CARRY) else None


def _claude_stays_behind(record: dict) -> bool:
    attachment = record.get("attachment")
    kind = attachment.get("type") if isinstance(attachment, dict) else None
    return _claude_carry(record) is not None or kind == "goal_status" or (
        kind == "command_permissions" and bool(attachment.get("allowedTools")))


def _plan(out: _Survey, block: dict) -> None:
    """Note what a tool call plans or takes back."""
    name, given = str(block.get("name")), block.get("input") or {}
    if name == "CronCreate":
        out.jobs[block["id"]] = False
    elif name == "CronDelete":
        out.jobs.pop(given.get("id"), None)
    elif name == "ScheduleWakeup":
        out.jobs = {job: False for job, wakeup in out.jobs.items() if not wakeup}
        if not given.get("stop"):
            out.jobs[block["id"]] = True
    elif name not in _CLAUDE_PLANS and _LIKE_A_PLAN.match(name):
        out.unknown = name


def _survey_claude(path: Path) -> _Survey:
    out, meter, reply = _Survey(), _Meter(), None
    for record in handoff._claude_active(path, handoff.Intake()):
        if isinstance(uid := record.get("uuid"), str):
            out.leaf = uid
        out.mode = record.get("permissionMode") or out.mode
        if (carry := _claude_carry(record)) and carry["type"] == "session_cron_carry":
            out.jobs = {str(task.get("id")): False for task in carry.get("tasks") or []} | (
                {"wakeup": True} if carry.get("wakeup") else {})
        if record.get("subtype") == "compact_boundary":
            meter.compacted("")
            out.calls = {}
        message = record.get("message") if record.get("type") in ("user", "assistant") else None
        if not isinstance(message, dict):
            continue
        blocks = message.get("content") if isinstance(message.get("content"), list) else []
        meter.add(message.get("content"))
        if record["type"] == "assistant":
            if message.get("id") != reply:  # a call before another reply was dealt with by Claude
                reply, out.calls = message.get("id"), {}
            for block in blocks:
                if block.get("type") == "tool_use":
                    _plan(out, block)
            out.calls |= {block["id"]: block.get("name") or "?" for block in blocks if block.get("type") == "tool_use"}
            usage = message.get("usage") or {}
            meter.count(sum(usage.get(key) or 0 for key in (
                "input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens")))
        elif results := [block.get("tool_use_id") for block in blocks if block.get("type") == "tool_result"]:
            for each in results:
                out.calls.pop(each, None)
                if each in out.jobs:
                    done, wakeup = record.get("toolUseResult"), out.jobs.pop(each)
                    if isinstance(done, dict):  # without it, this is a copy, where the job ended before
                        out.jobs[done.get("id") or each] = wakeup  # the name that CronDelete uses
        else:
            out.calls = {}
    out.tokens = meter.tokens()
    return out


_CODEX_RESULTS = {"function_call": "function_call_output", "custom_tool_call": "custom_tool_call_output"}


def _survey_codex(path: Path) -> _Survey:
    out, meter = _Survey(), _Meter()
    intake = handoff.Intake()
    lineage = handoff._codex_lineage(path, intake)
    for record in handoff._codex_records(lineage, intake):
        kind, payload = record.get("type"), record.get("payload") or {}
        if kind == "compacted":
            meter.compacted(payload.get("replacement_history"))
            out.calls = {}
        elif kind == "event_msg" and payload.get("type") == "token_count":
            meter.count(((payload.get("info") or {}).get("last_token_usage") or {}).get("total_tokens"))
        elif kind == "response_item":
            meter.add(payload)
            if payload.get("type") in _CODEX_RESULTS:
                out.calls[payload["call_id"]] = payload["type"]
            elif payload.get("type") in _CODEX_RESULTS.values():
                out.calls.pop(payload.get("call_id"), None)
            elif payload.get("type") == "message" and payload.get("role") == "user":
                out.calls = {}
    out.number = record.get("ordinal")
    out.provider = next(handoff._lines(path, None))["payload"].get("model_provider")
    out.tokens = meter.tokens()
    return out


def _survey_pi(path: Path) -> _Survey:
    out, meter = _Survey(), _Meter()
    for record in handoff._records(path):
        if record.get("type") == "session":
            continue
        out.leaf = record["id"]
        if record.get("type") == "compaction":
            meter.compacted(record.get("summary"))
        message = record.get("message") if record.get("type") == "message" else None
        if not isinstance(message, dict):
            continue
        meter.add(message.get("content"))
        if message.get("role") == "assistant":
            meter.count((message.get("usage") or {}).get("totalTokens"))
            content = message.get("content") if isinstance(message.get("content"), list) else []
            out.calls = {block["id"]: block.get("name") or "?" for block in content if block.get("type") == "toolCall"}
        elif message.get("role") == "toolResult":
            out.calls.pop(message.get("toolCallId"), None)
        elif message.get("role") == "user":
            out.calls = {}
    out.tokens = meter.tokens()
    return out


def _survey_agy(path: Path) -> _Survey:
    tokens, jobs = agy_return.survey(path)
    return _Survey(tokens=tokens, jobs={"?": False} if jobs else {})


_SURVEYS = {"claude": _survey_claude, "codex": _survey_codex, "pi": _survey_pi, "agy": _survey_agy}


# ---------- the copy ----------


def _line(record: dict) -> bytes:
    try:
        return json.dumps(record, ensure_ascii=False).encode() + b"\n"
    except UnicodeEncodeError:  # half of a surrogate pair
        return json.dumps(record).encode() + b"\n"


def _claude_copy(back: Return, item: handoff.Switch, turns: list[handoff.Turn], now: float):
    survey = _survey_claude(back.path)
    path, added = handoff._claude_session(turns, cwd=item.cwd, model=item.model, session_id=item.session_id, now=now)
    # What followed a record that stays behind follows the one before it.
    instead: dict[str, str | None] = {}
    for record in handoff._records(back.path):
        if _claude_stays_behind(record) and isinstance(record.get("uuid"), str):
            before = record.get("parentUuid")
            instead[record["uuid"]] = instead.get(before, before)
    parent = instead.get(survey.leaf, survey.leaf)
    if survey.calls:
        closed = {**added[0], "uuid": str(uuid.uuid4()), "parentUuid": parent, "message": {"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": call, "content": STOPPED, "is_error": True} for call in survey.calls]}}
        parent = closed["uuid"]
        added.insert(0, closed)
        added[1]["parentUuid"] = parent
    else:
        added[0]["parentUuid"] = parent

    def lines():
        for record in handoff._records(back.path):
            kind = record.get("type")
            if _claude_stays_behind(record) or not (record.get("uuid") or kind in _CLAUDE_KEPT):
                continue
            record.pop("toolUseResult", None)
            record.pop("permissionMode", None)
            record.pop("permissionDecision", None)
            for key in ("parentUuid", "logicalParentUuid", "leafUuid"):
                if record.get(key) in instead:
                    record[key] = instead[record[key]]
            for key in ("sessionId", "requestSessionId"):
                if record.get(key) == back.session:
                    record[key] = item.session_id
            if kind == "derived-from" and isinstance(record.get("sessions"), list):
                # As Claude's own fork says it.
                record["sessions"].append({"type": "claude_code_session", "id": back.session, "via": "fork"})
            yield _line(record)
        yield from map(_line, added)
    return path, lines()


def _renamed(value, old: str, new: str):
    """A Codex record with the thread's id replaced where it is one."""
    if isinstance(value, dict):
        return {key: new if each == old and key in ("id", "session_id", "thread_id") else _renamed(each, old, new)
                for key, each in value.items()}
    return [_renamed(each, old, new) for each in value] if isinstance(value, list) else value


def _codex_copy(back: Return, item: handoff.Switch, turns: list[handoff.Turn], now: float):
    survey = _survey_codex(back.path)
    path, added = handoff._codex_session(turns, cwd=item.cwd, session_id=item.session_id, now=now, provider=back.provider)
    added[:1] = [{"timestamp": handoff._iso(now), "type": "response_item", "payload": {
        "type": _CODEX_RESULTS[kind], "call_id": call, "output": STOPPED}} for call, kind in survey.calls.items()]
    if survey.number is not None:  # Codex does not open a numbered file with a record that has none
        for number, record in enumerate(added, survey.number + 1):
            record["ordinal"] = number

    def lines():
        for record in handoff._records(back.path):
            yield _line(_renamed(record, back.session, item.session_id))
        yield from map(_line, added)
    return path, lines()


def _pi_copy(back: Return, item: handoff.Switch, turns: list[handoff.Turn], now: float):
    survey = _survey_pi(back.path)
    path, added = handoff._pi_session(turns, cwd=item.cwd, pair=item.pi_model, session_id=item.session_id, now=now)
    added = added[1:]
    parent, closed = survey.leaf, []
    for call, name in survey.calls.items():
        closed.append({"type": "message", "id": handoff._token(), "parentId": parent, "timestamp": handoff._iso(now),
                       "message": {"role": "toolResult", "toolCallId": call, "toolName": name, "isError": True,
                                   "content": [{"type": "text", "text": STOPPED}], "timestamp": int(now * 1000)}})
        parent = closed[-1]["id"]
    added[0]["parentId"] = parent

    def lines():
        for record in handoff._records(back.path):
            if record.get("type") == "session":
                record = {**record, "id": item.session_id, "cwd": item.cwd, "timestamp": handoff._iso(now),
                          "parentSession": str(back.path)}
            yield _line(record)
        yield from map(_line, [*closed, *added])
    return path, lines()


_COPIES = {"claude": _claude_copy, "codex": _codex_copy, "pi": _pi_copy}


def write(item: handoff.Switch, turns: list[handoff.Turn]) -> Path:
    """Write the copy with `turns` at its end, and read it back: it must hold
    the old conversation and then these turns, before the old harness is stopped."""
    back = item.back
    path, lines = _COPIES[item.to](back, item, turns, handoff._now())
    handoff._create(harnesses.home(item.to), path, lines, item.written)
    try:
        (old, _), (new, _) = _read(item.to, back.session, back.path), _read(item.to, item.session_id, path)
    except Uncertain as why:
        raise ValueError(str(why)) from why
    said = [(turn.role, turn.text.strip()) for turn in turns]
    if len(old) != back.raw or new[:len(old)] != old or [(t.role, t.text) for t in new[-len(turns):]] != said:
        raise ValueError("the copy does not hold the same conversation")
    return path
