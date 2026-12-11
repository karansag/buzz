"""The message about agents that lost their pane while holding open tasks."""

from __future__ import annotations

import time

from . import digest, restore

CONTEXT = "pane lost"


def _when(ts: float, now: float) -> str:
    return f"{time.strftime('%Y-%m-%d %H:%M %Z', time.localtime(ts))} ({digest._ago(now - ts)} ago)"


def _restore_line(r: dict) -> str:
    if not r.get("agent_id") or restore.resume_command(r) is None:
        return "It has no saved session, so `buzz restore` cannot bring it back."
    return f"To restore it, run on {r['node']}: `buzz restore {r['user_id']} --apply`"


def message(dead: list[dict], now: float) -> str:
    """`dead` are recipient rows with `seen_at` and their open `tasks`."""
    if len(dead) == 1:
        lead = f"**{dead[0]['user_id']} lost its pane while it held an open task.**"
    else:
        lead = f"**{len(dead)} agents lost their panes while they held open tasks.**"
    parts = [f"{lead} The hub did not restore anything."]
    for r in dead:
        lines = [f"**{r['user_id']}** on {r['node']}, last seen running {_when(r['seen_at'], now)}"]
        lines += [f"- #{t['id']} {digest._clip(t['title'])} ({t['status'].replace('_', ' ')})" for t in r["tasks"]]
        lines += ["", _restore_line(r)]
        parts.append("\n".join(lines))
    return "\n\n".join(parts)
