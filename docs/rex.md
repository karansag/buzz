# Rex blocks as panes

[Rex](https://www.superlogical.com/rex) is a terminal multiplexer with a CLI
and an API. Buzz can run agents in Rex blocks as well as in tmux panes, on the
same machine at the same time. tmux stays the default.

## How it works

An agent's address says which terminal holds it:

| Terminal | Address              | Epoch (`tmux_server` column)  | Set in the agent's shell |
| -------- | -------------------- | ----------------------------- | ------------------------ |
| tmux     | `%12`                | tmux server pid and start     | `TMUX_PANE`              |
| Rex      | `block:01a2…` (UUID) | `rex:<Rex server host id>`    | `REX_BLOCK`              |

`nodes.LocalNode` sends each operation to `agent_swarm/tmux.py` or
`agent_swarm/rex.py` by the address. Both modules have the same functions with
the same results. A node's snapshot holds tmux panes and Rex blocks together.
`PaneSnapshot.epoch(pane)` gives the epoch to check for each one.

Only a full block id (`block:` and a UUID) goes to Rex. A tmux target such as
`block:0.0` stays with tmux.

Buzz never starts a Rex server. Every call passes `--autostart=false`. If
`rex` is not installed, Buzz never calls it. If no Rex server is running,
there are no blocks.

Each terminal has its own availability. If Rex fails to answer, tmux panes
are observed as usual. Rex agents then read "cannot observe Rex", not gone,
until Rex answers again.

## Setup

1. Install Rex and run a Rex server as the same user as the hub (or
   `buzz-node`).
2. Optional: `AGENT_SWARM_REX=/path/to/rex` if `rex` is not on `PATH`.
3. To start a new agent in Rex, pick **Rex** in the dashboard's spawn form
   (the terminal menu beside the start folder), or run
   `buzz spawn --terminal rex`. tmux stays the default. New agents go to a
   Rex session named `agents`, in a 220x50 block.

Each machine says whether Rex can take a new agent now.
`GET /api/spawn-options` lists, for each connected machine, its terminals
with `available` and a `reason`:

- `rex is not installed`: no `rex` on that machine's `PATH`.
- `no Rex server answers`: start a Rex server there yourself. Buzz never
  starts one.
- `node … runs a Buzz that cannot start agents in Rex`: update `buzz-node`
  on that machine.

The dashboard shows Rex disabled with that reason. The hub refuses a Rex
spawn it knows cannot work, and the node checks again before it makes a
block.

Update `buzz-node` on every machine with this hub, and unset
`AGENT_SWARM_SPAWN_TERMINAL` there. Buzz no longer reads that variable. An
older `buzz-node` ignores the terminal the hub asks for and follows the
variable, so it may make a Rex block for a tmux spawn. The hub checks the
address it gets back. If the terminal is wrong, it closes that window and
refuses the spawn or resume, with this advice in the error.

Resume starts an agent in the terminal it ran in: a Rex agent in a new Rex
block, a tmux agent in a new tmux window. If Rex cannot take it, resume
fails with the reason.

An agent that starts inside a Rex block registers itself through its startup
hook, as in tmux. The hook reads `REX_BLOCK`. If both `TMUX_PANE` and
`REX_BLOCK` are set, tmux wins.

A `REX_BLOCK` identity is used only when the client sees the block's own
process among its ancestors. When it can't check (no `rex`, no Rex server, no
`ps`), it refuses. tmux would allow an unchecked pane here. The hub likewise
refuses a Rex block caller that is not marked verified.

## What works

All of these go through the same code as tmux:

- delivery
- liveness
- peek and the activity monitor
- terminal keys and model switch
- spawn (picked per agent), resume (in the agent's own terminal) and stop
- remote nodes: `buzz-node` drives the Rex on its own machine

Checked against a real Codex agent in Rex 1.0.1 on Linux: delivery of a
multi-line message, peek, typed text, Ctrl-C and Escape, spawn, stop, and a
hub restart. That trial ran before the review fixes (refusals, separate
availability, identity checks); those have unit tests only. Model switch, Claude Code, `buzz-node` and a Rex
server on macOS have unit tests only, or none.

## Differences from tmux

- **Delivery** first checks again that the agent's harness is the block's
  foreground program. It refuses a bare shell, and a block whose paste mode
  it can't read. It writes the text with the block's `write` method. It adds
  bracketed-paste markers only when the program turned bracketed paste on,
  as `tmux paste-buffer -p` does. Then it presses the submit key.
- **Restart and harness switch are refused** for Rex agents. Rex has no
  respawn-in-place. Stop the agent and resume it instead. Resume starts it
  in a new block, and it registers at the new address.
- **An Antigravity (agy) model or effort change is refused** in a Rex block.
  agy needs a restart for it, so Buzz refuses before it types `/quit`. The
  other harnesses change theirs in place.
- **Folder:** Codex hides its `/proc` entry, so its folder is read from the
  shell that started it.
- **Not supported for Rex:** `buzz snapshot` / `buzz restore` (tmux layouts)
  and `buzz export` / `buzz import` pane binding. After a Rex server restart,
  Rex restores its own sessions and block ids. Each block comes back with a
  fresh shell, so the agent reads offline until it is resumed
  (`POST /agents/{agent}/resume`).

Tested with Rex 1.0.1 (API revision 31). Rex's docs describe `rex send
--submit` and an `input` block method; 1.0.1 has neither, so Buzz does not use
them.
