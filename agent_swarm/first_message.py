"""The conversation as the first message of a new session (a switch into agy).

agy takes a message of about 190 KB; what is longer loses its end, and nothing
on its screen says so. So the message has a hard limit well below that, says
in its first line which line ends it, and names the files to read when that
line is missing. What does not fit, the oldest turns, is only in those files.

This module knows the text and its note on disk. first_delivery types it.
"""

from __future__ import annotations

import re

# In bytes, with everything around the turns.
LIMIT = 150_000

OPENING = "This conversation was handed over from another harness. It is below, oldest turns first"
_HEAD = re.compile(
    rf'{re.escape(OPENING)}, and its last line is "=== end of the handoff\. (HANDOFF-END-[0-9A-F]{{32}}) ==="\. '
    r"If you do not see that line, this message was cut: do not go on from it, but read "
    r"(/.+?-index\.md) \(lines 1-(\d{1,9})\)[^\n]*")
_OLDER = re.compile(r" The (\d{1,9}) older turns? ")
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]")


def end_line(marker: str) -> str:
    return f"=== end of the handoff. {marker} ==="


def head(index, index_lines: int, marker: str, then: str, *, older: int = 0, older_files: int = 0) -> str:
    """The message's first line. `older` turns are only in the first
    `older_files` files of the index."""
    first = "file" if older_files == 1 else f"{older_files} files"
    missing = (f" The {older} older turn{'' if older == 1 else 's'} did not fit: before you go on, read the first {first} "
               f"that {index} (lines 1-{index_lines}) lists, in order.") if older else ""
    return (f'{OPENING}, and its last line is "{end_line(marker)}". If you do not see that line, this message was cut: '
            f"do not go on from it, but read {index} (lines 1-{index_lines}) and every file it lists instead."
            f"{missing} {then}")


def typeable(text: str) -> str:
    """`text` without what a terminal takes for more than text: an escape
    sequence in it could end the paste, and the rest would be typed as keys."""
    return _CONTROL.sub("", text.replace("\r\n", "\n").replace("\r", "\n"))


def block(role: str, text: str) -> str:
    return typeable(f"**{role}**\n\n{text}")


def compose(first: str, blocks: list[str], marker: str) -> str:
    return "\n\n".join([first, *blocks, end_line(marker)])


def newest(blocks: list[str], room: int) -> int:
    """How many of the last `blocks` fit into `room` bytes together."""
    count = 0
    for each in reversed(blocks):
        room -= len(each.encode("utf-8")) + 2
        if room < 0:
            break
        count += 1
    return count


def parse(text: str) -> tuple[str, int, str, int, str] | None:
    """(index, its lines, marker, older turns, what follows the message) of a
    message that starts like one from compose. What follows is empty when the
    end line is missing: then the rest of the text is the message, cut."""
    if (found := _HEAD.match(text)) is None:
        return None
    older = _OLDER.search(found.group(0))
    end = f"\n{end_line(found.group(1))}"
    at = text.rfind(end)
    return (found.group(2), int(found.group(3)), found.group(1), int(older.group(1)) if older else 0,
            text[at + len(end):].strip() if at >= 0 else "")


_TRUNCATED = re.compile(r"<truncated \d+ bytes>")


def arrived(logged: str, message: str) -> bool:
    """Whether a message that a log shows as `logged` arrived whole. `logged`
    is what the harness stored, so its own cut is in it."""
    if message.strip() in logged:
        return True
    end = message.rstrip().rsplit("\n", 1)[-1]
    # The first line names the end line too.
    return (logged.count(end) >= message.count(end)
            and len(_TRUNCATED.findall(logged)) <= len(_TRUNCATED.findall(message)))
