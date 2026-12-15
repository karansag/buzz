# Multiple machines

Buzz runs one hub (`buzz-server`) and any number of worker machines (`buzz-node`). The hub holds all state in one SQLite database and serves the dashboard. Each worker runs a small daemon that drives its local tmux server. Put the hub on the machine that stays online.

## How it works

- **Outbound WebSocket.** Each `buzz-node` connects outbound to the hub. Worker machines never open a listening port, so laptops and NAT hosts work without port forwarding.
- **Hub-side classification.** Nodes stream pane captures to the hub, which runs the activity monitor in one place.
- **Server-checked addressing.** Every pane command carries the expected tmux server id, so a restarted tmux server cannot reuse a pane id by mistake.
- **Global handles.** Handles are assigned hub-wide across all machines.

## Setup

On the hub (firewall port 8765 to loopback and your private network before binding `0.0.0.0`):

```bash
AGENT_SWARM_HOST=0.0.0.0 buzz-server
buzz node-token laptop
```

On the worker machine:

```bash
uv tool install --editable .
buzz join http://hub-host:8765 --token <token> --node laptop
buzz-node
```

`buzz join` writes `~/.agent-swarm/node.toml`. Both `buzz` and `buzz-node` read this file, so agents already running in tmux find the hub without restarting their shells. On Linux workers, `systemd/buzz-node.service` runs `buzz-node` as a user service.

Rotate a node's token by running `buzz node-token <name>` again, or revoke it via `DELETE /nodes/<name>`. Both disconnect the active socket immediately.

## Permissions

Each worker gets its own bearer token, stored hashed on the hub. The hub derives the node name from the token and rejects mismatched claims. A node token can manage agents on its own machine and read or update shared tasks, boards, and digests; owner actions (dashboard, spawning, stopping, teams, enrolling nodes) stay restricted to the hub owner.

## Delivery semantics and failure modes

A worker can paste a message into tmux and lose the network before replying. To avoid duplicate submissions, the hub records each message before dispatch and marks it `delivered`, `failed`, or `unknown`.

- **Never auto-replayed.** An `unknown` delivery stays marked on the dashboard for manual resend.
- **Deduplication and deadlines.** Nodes cache recent mutating operation ids and drop expired commands, so a laptop waking from sleep never runs an old queued paste.
- **Attachments.** The hub sends attachment ids; the receiving node fetches, verifies, and caches files locally before pasting their paths.
- **Worktrees.** Tasks store the machine alongside the path. Workers on remote nodes should push their branch and report the remote ref when closing a task.

| Situation | Behaviour |
| --- | --- |
| Node down or asleep | Agents read offline and sends fail with `node unreachable`. On reconnect, panes re-snapshot and agents return under their handles. |
| Hub restarts | Nodes reconnect automatically; in-flight deliveries become `unknown`. |
| tmux restarts on a node | Old registrations read offline and commands for the old server id are refused until agents re-register. |
| Node crashes mid-delivery | Delivery ends as `unknown`; resend manually from the dashboard if needed. |
| Pane gone on a live node | `buzz prune` removes confirmed-missing panes and ignores disconnected nodes. |

## Migrating a standalone hub

Move agents, teams, and tasks from a machine that ran its own hub using a JSON bundle:

```bash
buzz export --out swarm-bundle.json                    # on the old hub (add --with-messages for history)
buzz import swarm-bundle.json --node laptop --dry-run  # on the main hub
buzz import swarm-bundle.json --node laptop
```

Import is transactional: matching live panes reconnect, offline agents reserve their handles, clashing names are remapped (`--merge-teams` merges teams instead), and re-importing the same bundle requires `--again`. Task comment threads come along with their tasks, with authors renamed like message senders; a comment by an agent the bundle does not carry is left behind. Message and comment attachments stay on the original machine.
