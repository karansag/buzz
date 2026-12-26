# Multiple machines

Buzz runs one hub (`buzz-server`) and any number of worker machines (`buzz-node`). The hub holds all state in one SQLite database and serves the dashboard. Each worker runs a small daemon that drives its local tmux server. Put the hub on the machine that stays online.

## How it works

- **Outbound WebSocket.** Each `buzz-node` connects outbound to the hub. Worker machines never open a listening port, so laptops and NAT hosts work without port forwarding.
- **Hub-side classification.** Nodes stream pane captures to the hub, which runs the activity monitor in one place.
- **Server-checked addressing.** Every pane command carries the expected tmux server id, so a restarted tmux server cannot reuse a pane id by mistake.
- **Global handles.** Handles are assigned hub-wide across all machines.

## Sending during a reconnect

When the hub knows the sending machine but its node connection is down, it returns HTTP 503 with `detail.code=node_disconnected` before storing the message or task change. The same refusal applies when the connection drops or the node stops answering during the pane lookup that identifies the sender. An unknown machine still gets 422. With an updated CLI on the worker, `buzz send` (including `--reply-to`), board posts and replies, and task creation, updates and comments wait up to about a minute on that specific refusal. A timed-out identity lookup (`/whoami`) also retries with the same identity fields and shares that minute. If the machine stays disconnected, the CLI exits with an error saying the change was **NOT sent**. Retry it manually once connected.

Retries reuse the same client id. The hub deduplicates agent messages by sender and `X-Buzz-Client-Id`, and board entries by author and their existing `client_id`. Task writes rely on refusal before any change. A node-token send or task write gets 23 seconds to allow the hub to finish its pane lookup. The CLI starts no retry whose timeout would take the total past about 80 seconds. A timed-out send or task write might have succeeded. Check before trying again. Board writes retain their separate single retry on a timeout.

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

A worker can paste a message into tmux and lose the network before replying. To avoid duplicate submissions, the hub records each message before dispatch and marks it `held`, `delivered`, `failed`, `unknown`, or `cancelled`.

- **Held until ready.** Every message is stored as `held` first. The hub types an agent's held messages in order, oldest first, once its pane is ready: its node is connected and observed, no prompt or menu is on screen, and it is not restarting or switching harnesses. After a restart, switch or resume, messages wait until the new harness registers from that pane with its own session id and the launch's token. agy has no hook for a conversation that is opened again or copied, so Buzz registers it: the token says which process it is, and the lock which that process holds in agy's `presence` folder says which conversation (read from `/proc`, so only on Linux). When Buzz did not name the conversation, as in a first switch into agy, its log must also hold what the switch gave it. This needs no hook in agy. A restart waits up to 10 seconds for the old agy to end, because the new one does not get the lock before that. If it has not ended by then, nothing is started: the restart fails, the pane says why, and the messages stay held. While that process runs, `buzz resume`, `buzz restore` and a restart refuse to start its conversation a second time and name the process (noted in `~/.agent-swarm/ending`); Buzz never ends it by force. Buzz gives the token only to the command it launches, in `AGENT_SWARM_LAUNCH`, and `buzz register` sends it back. A registration without it holds with a reason to update Buzz on that machine and register again from inside the launched harness. A node whose Buzz cannot send the token is not restarted or resumed. A retry that fails before it touches the pane leaves the earlier launch, and its hold, in place. A registration that arrives before the respawn reports back counts too. A resumed agy session may get one message once the node sees its exact `--conversation` command line in front, since agy may be registered only on its first turn. After a switch to agy that first turn is the conversation, which the node types from its own disk (feature `first_message`): the hub names only the plan, and held messages wait until the node has seen it in agy's log. A registration waits while a message is being typed into the handle's pane. A held message goes only to the agent it was sent to: if the handle is registered by a harness in another pane, on another machine, of another kind or in another session without a restart, switch or resume by Buzz, its held messages fail with the reason, and the owner can send them again. The same happens when the agent is no longer registered. The hub then tells each agent that sent any of them (never another agent that has taken the sender's handle since), in one message with the recipient, the message ids and the reason; the owner sees the failure on the message in the chat. Notices from the hub that fail are not reported again. A pane too small to show the input box holds with "pane too small to see the input box (N rows); enlarge it". A pane too small to show the whole message, counted in terminal cells (wide characters take two), holds before anything is pasted. agy's feedback question ("How's the CLI experience so far?") takes the place of its input box, but holds no message: a paste closes it without a rating (agy 1.5.32 or later), and Buzz presses Enter only once the box shows the text; otherwise the message is marked unknown and not typed again, and further ones stay held until the question is answered. A restart or a switch does wait for it, because a draft under it cannot be seen: press 0 in the pane. Held messages survive a hub restart. The dashboard shows why each one waits, with a Cancel button; a cancelled message is never typed.
- **Checked on the machine that types.** Before any automatic input (messages, `/model`, `/compact`, `/quit`, keys), the node checks the screen: the agent's own harness is in front, its input box is visible and empty, and no menu or prompt is open. If any of that is not proven, nothing is typed. A node running an older Buzz without this check (`input_guard` feature) receives no input until it is updated.
- **Never auto-replayed.** An `unknown` delivery stays marked on the dashboard for manual resend. A restart or switch waits until each message typed into the agent appears as its own user turn in the transcript, exactly as typed and logged after it was typed; each turn counts for one message. The owner can mark a message it waits for as seen on the agent page.
- **Deduplication and deadlines.** Nodes cache recent mutating operation ids and drop expired commands, so a laptop waking from sleep never runs an old queued paste.
- **Attachments.** The hub sends attachment ids; the receiving node fetches, verifies, and caches files locally before pasting their paths.
- **Worktrees.** Tasks store the machine alongside the path. Workers on remote nodes should push their branch and report the remote ref when closing a task.

| Situation | Behaviour |
| --- | --- |
| Node down or asleep | Agents read offline and sends are held. On reconnect, panes re-snapshot, agents return under their handles, and held messages are delivered. |
| Hub restarts | Nodes reconnect automatically; in-flight deliveries become `unknown`. |
| tmux restarts on a node | Old registrations read offline and commands for the old server id are refused until agents re-register. |
| Node crashes mid-delivery | Delivery ends as `unknown`; resend manually from the dashboard if needed. |
| Pane gone on a live node | `buzz prune` removes confirmed-missing panes and ignores disconnected nodes. |

## Updating a machine

Update Buzz there and restart its `buzz-node`. A node says in its hello which package files it runs, as a hash per file. When one differs from the hub's copy, the dashboard shows "Buzz on <machine> is out of date" on the machine and on its agents' pages. Files that a node does not use (the page, the hub's routes, the CLI) do not count. A machine that is offline keeps the last answer. Nothing updates by itself.

## Migrating a standalone hub

Move agents, teams, and tasks from a machine that ran its own hub using a JSON bundle:

```bash
buzz export --out swarm-bundle.json                    # on the old hub (add --with-messages for history)
buzz import swarm-bundle.json --node laptop --dry-run  # on the main hub
buzz import swarm-bundle.json --node laptop
```

Import is transactional: matching live panes reconnect, offline agents reserve their handles, clashing names are remapped (`--merge-teams` merges teams instead), and re-importing the same bundle requires `--again`. Task comment threads come along with their tasks, with authors renamed like message senders; a comment by an agent the bundle does not carry is left behind. Message and comment attachments stay on the original machine.
