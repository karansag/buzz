"""The message that tells agents their held messages failed."""

from __future__ import annotations

CONTEXT = "not delivered"
# Ids named in one notice; the rest are counted.
SHOWN = 10


def notices(failed: list[dict], reason: str) -> dict[str, str]:
    """One notice per sender, {sender: text}, for messages to one recipient
    that failed together. `failed` are message rows."""
    by_sender: dict[str, list[dict]] = {}
    for m in failed:
        by_sender.setdefault(m["sender"], []).append(m)
    return {sender: _notice(rows, reason) for sender, rows in by_sender.items()}


def _notice(rows: list[dict], reason: str) -> str:
    to = rows[0]["recipient"]
    # A rename moves an agent's messages along, and a retirement moves them
    # to its archive's name; the sender knows the name it wrote to.
    if wrote_to := sorted({m["requested_recipient"] for m in rows} - {None, to}):
        to += f" (sent to {', '.join(wrote_to)})"
    ids = [str(m["id"]) for m in rows]
    if len(ids) == 1:
        lead = f"Your message {ids[0]} to {to} was not delivered."
    else:
        more = f" and {len(ids) - SHOWN} more" if len(ids) > SHOWN else ""
        lead = f"{len(ids)} of your messages to {to} were not delivered: {', '.join(ids[:SHOWN])}{more}."
    return f"**{lead}** Reason: {reason}. `buzz messages --id {ids[0]}` shows the text."
