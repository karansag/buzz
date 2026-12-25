"""What Buzz knows of agy's conversations, for a way back to them.

agy makes the copy itself (agy_fork), and its log begins at the copy. So Buzz
notes from which conversation it was made and how long that one's log was then
(note_fork), and reads that part first (records).

Nor does Buzz write an agy session: what a switch gave it is in the first
message or in the files its first prompt names. The turns behind that prompt
are what came along, those after it are new (handed_over).
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from . import agy_fork, first_message, handoff


# How the first message of a copy begins (first_message.head, handoff._returned).
_RETURNED = re.compile(re.escape(first_message.OPENING) + r"[^\n]*\n\n\*\*user\*\*\n\n"
                       r"\[handoff\] This conversation continues as the agent \S+, back on agy with ")


def _conversation(log: Path) -> str:
    return log.parents[2].name  # brain/<id>/.system_generated/logs/<log>


def _fork_note(conversation: str) -> Path:
    return handoff.handoff_dir() / "forks" / f"{conversation}.json"


def note_fork(new: str, log: Path, written: list) -> None:
    """Keep that `new` is a copy of the conversation with this log, and all the
    logs before that one: no note needs another. The notes of conversations
    that were deleted since go."""
    size = log.stat().st_size
    before = [*(_noted(log) or []), {"of": _conversation(log), "log": log.name, "size": size, "sha256": handoff._file_digest(log, size)}]
    note = _fork_note(new)
    handoff._refuse_link(handoff.handoff_dir(), note.parent)
    for old in note.parent.glob("*.json"):
        if not agy_fork.database(old.stem).exists() and old.is_file() and not old.is_symlink():
            old.unlink(missing_ok=True)
    handoff._create(handoff.handoff_dir(), note, json.dumps({"before": before}) + "\n", written)


def _noted(log: Path) -> list[dict] | None:
    """What note_fork kept of the conversation with this log, oldest first, or
    None without a note."""
    note = _fork_note(_conversation(log))
    handoff._refuse_link(handoff.handoff_dir(), note)
    try:
        return json.loads(note.read_text(encoding="utf-8"))["before"]
    except FileNotFoundError:
        return None


def _older(log: Path, said: dict) -> tuple[Path, int]:
    """A log from the note of `log`, and how much of it. ValueError when that part is not there."""
    of, name, size = said["of"], said["log"], said["size"]
    if (not handoff._SESSION_ID.fullmatch(of) or of == _conversation(log) or type(size) is not int
            or name not in ("transcript_full.jsonl", "transcript.jsonl")):
        raise ValueError("the note is damaged")
    older = log.parents[3] / of / ".system_generated" / "logs" / name
    if handoff._through_link(log.parents[3], older):
        raise ValueError("a symbolic link")
    if older.stat().st_size < size or handoff._file_digest(older, size) != said["sha256"]:
        raise ValueError("it has changed")
    return older, size


def _is_copy(log: Path) -> bool:
    """Whether a switch opened this conversation as a copy, by its first prompt."""
    for record in handoff._lines(log, None):
        try:
            turn = handoff._agy_turn(record)
        except handoff.Malformed:
            continue
        if turn and turn.role == "user":
            prompt = _prompt(turn.text)
            return bool(_RETURNED.match(turn.text) or prompt and _link(prompt[0]).get("copy"))
    return False


def lineage(log: Path, intake: handoff.Intake) -> list[tuple[Path, int | None]]:
    """The logs that hold this conversation, oldest first, each with how much
    of it. Sets intake.lost when an older part is missing."""
    out: list[tuple[Path, int | None]] = [(log, None)]
    try:
        before = _noted(log)
        if before is None and _is_copy(log):
            raise ValueError("its note is gone")
        for said in reversed(before or []):
            out.insert(0, _older(log, said))
    except (OSError, ValueError, KeyError, TypeError):
        intake.lost = "copied from another agy conversation, and the log of that one is gone or has changed"
    return out


def handed_over(turns: list[handoff.Turn]) -> tuple[dict, list[handoff.Turn]] | None:
    """The session the last switch into this conversation came from, and the
    turns since. None when no switch did, or from a Buzz that kept no link."""
    prompts = {at: prompt for at, turn in enumerate(turns) if turn.role == "user" and (prompt := _prompt(turn.text))}
    if not prompts:
        return None
    stem, marker, _ = prompts[max(prompts)]
    first = next(at for at, prompt in prompts.items() if prompt[1] == marker)
    since: list[handoff.Turn] = []
    for at, turn in enumerate(turns[first:], first):
        # The owner can add words to a first message; it can also be there again.
        since += prompts[at][2] if at in prompts else [turn]
    link = _link(stem)
    return (link["from"], since) if link else None


def link_path(stem: Path) -> Path:
    return stem.with_name(f"{stem.name}.link.json")


def _link(stem: Path) -> dict:
    """What the switch that wrote these files noted: the session it came
    `from`, and whether agy was to open a `copy`. Empty without a note."""
    link = link_path(stem)
    handoff._refuse_link(handoff.handoff_dir(), link)
    try:
        return json.loads(link.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def _prompt(text: str) -> tuple[Path, str, list[handoff.Turn]] | None:
    """(the handoff's stem, its marker, what was added) of a prompt Buzz wrote."""
    if handoff._seeded_turns(text) is None:
        return None
    if said := first_message.parse(text):
        index, _, marker, _, after = said
    else:
        index, marker, after = (handoff._SEED_INDEX.search(text).group(1), handoff._SEED_MARKER.search(text).group(1), "")
    stem = handoff.handoff_dir().resolve() / Path(index).name.removesuffix("-index.md")
    return stem, marker, [handoff.Turn("user", after, voice=handoff._typed_voice(after))] if after else []


def size(conversation: str) -> int:
    """How much agy copies. FileNotFoundError without its database."""
    database = agy_fork.database(conversation)
    wal = database.with_name(f"{database.name}-wal")
    return database.stat().st_size + (wal.stat().st_size if wal.exists() else 0)


def in_use(conversation: str) -> bool | None:
    """Whether an agy has it open: it holds a lock on this file as long. Only
    the kernel's list of locks is read, no lock is tried. None when this
    machine has no such list."""
    try:
        at = agy_fork.database(conversation).parents[1].joinpath("presence", f"{conversation}.lock").stat()
        there = f"{os.major(at.st_dev):02x}:{os.minor(at.st_dev):02x}:{at.st_ino}"
    except FileNotFoundError:
        there = None
    try:
        held = Path("/proc/locks").read_text()
    except OSError:
        return None
    return there is not None and any(there in line.split() for line in held.splitlines())


def survey(log: Path) -> tuple[int, bool]:
    """About how many tokens the conversation fills, and whether it had timers
    or commands in the background. They end with their agy, and neither a copy
    nor a resumed conversation starts them again (tried with agy 1.6.4)."""
    chars, jobs = 0, False
    for path, end in lineage(log, handoff.Intake()):
        for record in handoff._lines(path, None, end):
            if record.get("type") == "CHECKPOINT" and record.get("status") == "DONE":
                chars = 0
            chars += len(json.dumps(record, ensure_ascii=False))
            for call in record.get("tool_calls") or []:
                if isinstance(call, dict):
                    given = call.get("args")
                    jobs = jobs or call.get("name") == "schedule" or (isinstance(given, dict) and given.get("IsDaemon") is True)
    return chars // handoff.CHARS_PER_TOKEN, jobs
