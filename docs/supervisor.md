# Swarm supervisor

The supervisor is one agent designated to answer questions about the whole swarm, delegate work, and flag blockers for the owner.

## Design

A supervisor is an ordinary agent in a tmux pane, given a role prompt by the owner. The hub stores who holds the role and its objective in SQLite, without running a model inside the server.

- Any harness can hold the role, and swapping takes one command.
- You talk to the supervisor through its normal owner thread on the dashboard.
- The role is keyed by handle, so it survives restarts and compaction. Re-run `buzz supervisor <handle>` if the agent compacts and loses its brief.

## Commands

```bash
buzz supervisor heron --objective "watch the task board and report blockers"
buzz supervisor
buzz supervisor --clear
```

Unregistering or retiring the agent also clears the role. The dashboard marks the supervisor with `✪`.

## Digests and nudges

Pasting every swarm message into the supervisor's pane would burn its context. Instead:

- `buzz digest` returns one compact summary of live agent states, recent task changes, unassigned open tasks, and new messages, ending with a cursor (`--after-message <id>`) for the next call.
- On the monitor loop (controlled by `AGENT_SWARM_SUPERVISOR_INTERVAL`, `0` disables), if there are new messages outside the supervisor's own threads or task changes, the hub sends one short nudge from `hub` pointing at `buzz digest --after-message <id>`.

## Authority and limits

The role grants three admin commands on any team's agents: `buzz model` (model and effort), `buzz switch` (harness) and `buzz resume` (start a stopped agent). The owner and an agent's queen can run them too. The hub reads the role on every request, and again right before it acts, so a cleared or replaced supervisor loses them at once. It logs each command the supervisor runs outside its own team and tells the agent's queen, unless the queen is the agent acted on.

These commands are taken from an agent only when it runs inside its own registered pane (the CLI finds the pane's process among its ancestors), not from a background host or with `--pane`. That check is the client's word: whoever holds the supervisor node's token can forge it, so that machine as a whole holds the supervisor's rights.

Everything else follows the standard security model:
- On the hub machine (with default `AGENT_SWARM_TRUST_LOOPBACK=1`), loopback CLI calls have owner privileges, so `buzz spawn` and `buzz stop` work. Messages and task updates still go out under the supervisor's own handle.
- On a remote node (or with `AGENT_SWARM_TRUST_LOOPBACK=0`), calls use a node token and cannot spawn or stop agents.

Status lines are self-reported and pane activity is heuristic, so the supervisor prompt instructs the agent to report `unknown` rather than guess, and to ask before stopping agents or changing teams.
