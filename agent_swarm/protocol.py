"""What a node and the hub say to each other over one websocket.

Every frame is a JSON object with a "type". The node dials the hub, so the
hub never needs to reach a node's address, and the node never listens.

    node -> hub   hello     once, first: who I am and what I can do
                  observe   every interval: my panes, and colored screens of the
                            ones the hub watches; doubles as the heartbeat
                  result    the outcome of one command, by op id
    hub -> node   welcome   the interval to observe at, the panes to watch
                  watch     the watched panes changed
                  command   do something; carries an op id and a ttl

Commands with side effects (deliver, spawn, respawn, kill, send_key, tag_pane,
rename_window, grow_pane, restore_layout, handoff_write, handoff_launch,
handoff_discard) are idempotent by op id on the node: a command the hub
resends after a reconnect gets the earlier result back rather than running
twice. The ttl is in seconds from when the node receives the command, not
an absolute time, so the two clocks never have to agree.
"""

from __future__ import annotations

PROTOCOL = 1

MUTATING = frozenset({
    "deliver", "spawn", "respawn", "kill", "send_key", "tag_pane", "rename_window", "grow_pane", "restore_layout",
    "handoff_write", "handoff_launch", "handoff_discard", "first_give", "unblock_choose",
})
READ_ONLY = frozenset({"unblock_offer", "capture", "resolve", "check_respawn", "check_typed", "handoff_plan", "first_check", "agy_session"})
KINDS = MUTATING | READ_ONLY

# How long a node's silence lasts before the hub considers it gone, as a
# multiple of the observation interval.
STALE_AFTER = 3


def command(op_id: str, kind: str, ttl: float, **args) -> dict:
    if kind not in KINDS:
        raise ValueError(f"unknown command kind: {kind}")
    return {"type": "command", "op_id": op_id, "kind": kind, "ttl": ttl, "args": args}


def result(op_id: str, status: str, error: str | None = None, **data) -> dict:
    return {"type": "result", "op_id": op_id, "status": status, "error": error, "data": data}


# What a node's code can do beyond the protocol's first version. A node
# that does not list a feature is older code that lacks it.
#   key_chords: send_key takes space-separated keys and presses each one
#               (older nodes would type "C-x C-s" as literal text).
#   input_guard: deliver and send_key take a purpose and check the screen
#                before any input (input_guard); older nodes type blind.
#   launch_token: its `buzz register` sends back the token a restart, switch
#                 or resume gives the launched harness (AGENT_SWARM_LAUNCH).
#   respawn_check: respawn takes what the hub expects in the pane and kills
#                  only that process (occupant); check_respawn asks first.
#   check_typed: looks for typed messages in a session's transcript and answers
#                with a key per message found, never with transcript text.
#   handoff: plans a harness switch from the agent's transcript, writes the
#            new session and launches it (handoff_plan, handoff_write,
#            handoff_launch, handoff_discard).
#   hub_commands: a switch starts the harness with the hub's configured command,
#                 like a restart, and not with the node's own.
#   send_now: send_key knows the purpose "send_now" (queued messages).
#   first_message: a switch into agy can start it without a prompt; the node
#                  then types the conversation as its first message and looks
#                  for it in agy's log (first_give, first_check).
#   agy_session: names the conversation that the agy of a launch has open.
#   unblock: read the question, then compare the complete view at the key.
FEATURES = ("unblock", "key_chords", "input_guard", "launch_token", "respawn_check", "check_typed", "handoff",
            "hub_commands", "send_now", "handoff_return", "first_message", "agy_session")


def hello(
    node: str, version: str, tmux_server: str | None, harnesses: list[str],
    spawn_dirs: list[str] = (), features: tuple[str, ...] = FEATURES,
    code: dict[str, str] | None = None,
) -> dict:
    """`code`: a hash per package file the node runs (loaded_code)."""
    return {
        "type": "hello",
        "protocol": PROTOCOL,
        "node": node,
        "version": version,
        "tmux_server": tmux_server,
        "harnesses": harnesses,
        "spawn_dirs": list(spawn_dirs),
        "features": list(features),
        "code": code,
    }


def welcome(interval: float, watch: list[dict], generation: int, hub_id: str) -> dict:
    """`hub_id` identifies this hub's database for the life of the database,
    so a node's record of executed op ids never collides with a recreated
    hub whose message ids start over."""
    return {
        "type": "welcome",
        "interval": interval,
        "watch": watch,
        "generation": generation,
        "hub_id": hub_id,
    }


def watch(panes: list[dict]) -> dict:
    return {"type": "watch", "panes": panes}


def observe(
    tmux_server: str | None,
    table: dict[str, dict[str, str]] | None,
    screens: dict[str, str],
    unavailable: str | None = None,
    rex_unavailable: str | None = None,
    terminals: dict[str, str | None] | None = None,
) -> dict:
    """One tick of what the node sees. `table` is None, with `unavailable`
    saying why, when the node could not read its tmux coherently; that is
    nothing known, not an empty machine."""
    return {
        "type": "observe",
        "tmux_server": tmux_server,
        "table": table,
        "screens": screens,
        "unavailable": unavailable,
        "rex_unavailable": rex_unavailable,
        # Each terminal a spawn can use, with why it cannot now (None: it can).
        "terminals": terminals,
    }
