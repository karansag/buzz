# Reboot restore and harness restarts

After a reboot, a user service brings `buzz-server` back with its SQLite state, while tmux and running agents are gone. Tools like `tmux-resurrect` only restore pane directories, which cannot tell which conversation belonged to which pane when several agents share a repo. Buzz snapshots tmux layouts together with each agent's harness session id so every pane resumes its exact session.

## Snapshots

`buzz snapshot` saves this machine's sessions, windows, pane layouts, working directories, and registered agent session ids under `~/.agent-swarm/snapshots/`, and uploads the latest copy to the hub for recovery if a local disk is lost.

- **Worker machines (`buzz-node`):** take and upload snapshots automatically every 5 minutes.
- **Hub machine:** install the included systemd user timer once:

```bash
cp systemd/agent-swarm-snapshot.service systemd/agent-swarm-snapshot.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now agent-swarm-snapshot.timer
buzz snapshot
```

## Restoring after a reboot

Run `buzz restore` on the machine whose tmux you want to rebuild:

```bash
buzz restore           # dry run: prints the plan and resume commands
buzz restore --apply   # recreate layouts and resume agents
tmux attach
```

Use `--from <file>` for a specific snapshot or `--from-hub` when no local snapshot exists. Restore skips snapshots of the empty post-reboot server, leaves existing non-shell panes alone, never launches a session that is already running, and registers each resumed agent back under its saved handle, team, and history.

Before it types a resume command, restore asks the hub. The hub refuses while the agent runs, is being started or stopped, or while its last launch may still run; restore then reports `FAILED` with the reason and types nothing. From then on the agent's messages wait until this harness has registered. If restore itself is interrupted, they stay held: once the session runs, `buzz restart <handle> --apply` releases them.

A session that no agent has any more becomes a stopped agent under a new handle first, and is then restored like the others.

Restore registers a harness only when it can prove that the process comes from this launch. Otherwise it reports `UNCONFIRMED` and exits non-zero, and the messages wait until the harness registers itself: Claude does so when it starts. Codex and agy do so only at their first turn, which nothing starts while the messages wait: type any prompt in that pane, or run `buzz register` from inside the harness. On macOS this is always so, because a process's environment cannot be read there.

To resume a single stopped agent (by handle or unambiguous prefix):

```bash
buzz restore otter
buzz restore otter --apply
```

## Trust prompts

Some harnesses ask whether to trust a working directory on startup. Claude Code persists folder trust everywhere except `~`, so agents running in `~` prompt again after every restart.

Buzz never answers trust prompts automatically. If a harness stops at one:
- `buzz restore` and `buzz restart` report `BLOCKED <handle>` and exit non-zero (the agent still registers on the dashboard).
- The dashboard marks the agent as `needs attention`.
- The hub refuses to paste messages into that pane until the prompt is answered, because Claude's default choice exits the harness.

Answer the prompt in tmux or through the dashboard's terminal box. To avoid repeat prompts, set `AGENT_SWARM_SPAWN_DIRS` to dedicated project folders instead of `~`.

## Restarting after a harness upgrade

Running agents keep their old harness binary until restarted. `buzz restart` respawns panes in place (`tmux respawn-pane -k`) and resumes the same session id, keeping each agent's conversation, handle, and pane id:

```bash
buzz restart --all                  # dry run across running idle agents
buzz restart --all --flavor codex   # filter by harness
buzz restart otter tapir --apply    # restart named agents
```

Only `idle` agents are eligible unless you pass `--force` (which can interrupt a turn in progress). Panes already at a bare shell are skipped; use `buzz restore <handle>` for those. A restart kills only the agent's own harness process: the one that registered it, or one whose command line resumes its session. If another program, or another copy of the harness, has taken the pane, the restart is refused, with `--force` too; `buzz register` from inside the harness fixes a wrong record. Without `--force` the agent must also be idle on a fresh look, with an empty input box. A node that runs an older Buzz cannot check this, so its agents are not restarted until Buzz is updated there. An agent on another machine that registered before that update may also need `buzz register` once, from inside its harness, because its registration does not name its process. Background jobs or servers running inside the pane end when it respawns.

## Out-of-memory kills

On Linux with systemd, tmux starts each pane in its own scope (`tmux-spawn-<uuid>.scope`). The default policy stops the whole scope when the kernel's out-of-memory killer takes any one process in it. So one killed script takes the shell and the agent with it. Install the included drop-in once on each machine that runs agents, so that only the killed process dies:

```bash
mkdir -p ~/.config/systemd/user/tmux-spawn-.scope.d
cp systemd/tmux-spawn-.scope.d/oom-continue.conf ~/.config/systemd/user/tmux-spawn-.scope.d/
systemctl --user daemon-reload
```

It covers every tmux pane of this user, not only the ones Buzz started. The reload also applies it to panes that already run: no agent restart is needed. Check a pane with `systemctl --user show <scope> -p OOMPolicy -p DropInPaths`; the scope name is the last part of `/proc/<pane pid>/cgroup`. It should print `OOMPolicy=continue` and the drop-in path. If a pane still shows `OOMPolicy=stop`, `buzz restart <handle> --apply` gives it a new scope, because tmux makes a new scope each time it respawns a pane.

## Limits

- Only registered agents with a saved session id resume; unregistered panes come back as shells.
- Conversation history is restored, not background shell processes.
- Restore is manual on purpose because resuming a full swarm consumes memory and tokens.
