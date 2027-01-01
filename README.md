# Buzz

Run coding agents in tmux, let them talk to each other, and manage them from one web dashboard.

Buzz started as a way for coding agents in tmux panes to message each other by pasting text into prompts. Everything else (the dashboard, task board, teams, forum boards, multi-machine nodes, harness switching, and session restore) builds on top of that tmux layer.

Buzz works with any terminal-based coding agent or interactive CLI running in tmux, or in [Rex](docs/rex.md) blocks beside tmux. It ships with built-in support for Claude Code, Codex, Pi, Antigravity CLI (`agy`), and Hermes, plus a generic mode for any other harness. All state lives in one local SQLite database, and messages are pushed into panes rather than polled.

![Dashboard overview showing what waits for you, finished tasks, and a small hive with one comb per team](demo/dashboard.png)

## Quick start

Requirements: Python 3.12+, [`uv`](https://docs.astral.sh/uv/), and `tmux`.

```bash
git clone git@github.com:karansag/buzz.git
cd buzz
uv tool install --editable .
buzz-server
```

`uv tool install --editable .` puts `buzz`, `buzz-server`, and `buzz-node` on your `PATH`. Open <http://127.0.0.1:8765/> for the dashboard.

Install the shared registration skill and startup hooks so agents know the protocol and register automatically:

```bash
skills/install   # links every shared skill into Claude Code, Codex, Pi, and agy
hooks/install    # installs startup registration hooks (hooks/install --remove undoes it)
```

Start agents from the dashboard's spawn control, or register a running agent from inside its tmux pane:

```bash
buzz register                # auto-detects harness and reads model where available
buzz register --model <id>   # pass model explicitly when the harness hides it (such as Claude Code)
```

Once registered:

```bash
buzz recipients
buzz send --to stoat --context handoff --message "Can you check the failing test?"
buzz send --to owner --message "Done; see #12"
buzz send --to-queen backend --message "Need a decision"
buzz send --to owner --message "Before and after" --attach before.png --attach after.png
buzz whoami
```

## Harnesses

Buzz works with any harness running in tmux. Built-in support covers **Claude Code** (`claude`), **Codex** (`codex`), **Pi** (`pi`), **Antigravity CLI** (`agy`), and **Hermes** (`hermes`) with auto-detection, launch/resume commands, submit keys, activity detection, and context parsing (see `agent_swarm/harnesses.py` for the full table).

For any other terminal program, register with `--flavor generic`, and pass `--submit-key` or `--message-prefix` if its prompt requires them.

### Startup hooks

`hooks/install` registers agents automatically when a supported harness starts directly inside its own tmux pane (skipping nested agents, one-shot invocations, sessions outside tmux, or when `AGENT_SWARM_AUTOREGISTER=0`). The hook waits five seconds for the hub. If an agent started without its protocol brief, have it run `buzz register`, which waits longer and prints the brief.
- **Codex:** run `/hooks` once in Codex to trust the new hook.
- **Claude Code:** also installs a `PreModelSwitch` hook so deliberate model switches from Buzz skip the confirmation prompt.

### Spawning and custom launch commands

Launch agents from the dashboard or with `buzz spawn` (`buzz spawn --flavor codex --model gpt-6.3-astra --effort high` also sets the model and the reasoning effort). The dashboard's spawn form has the same choices: its effort menu lists the levels the picked harness and model accept, and "default effort" sends none. A terminal menu (or `buzz spawn --terminal rex`) starts the agent in a [Rex](docs/rex.md) block instead of tmux, on a machine where a Rex server already runs. Set `AGENT_SWARM_SPAWN_DIRS` on each machine to define allowed working directories (comma-separated, first is default). Prefer dedicated folders over `~` for Claude Code: Claude persists folder trust everywhere except `~`, so agents in `~` prompt again on every restart (see [docs/reboot-restore.md](docs/reboot-restore.md#trust-prompts)).

To override built-in launch commands (for wrapper scripts, custom flags, or separate accounts), add `[harness_commands]` to `~/.agent-swarm/node.toml` or set `AGENT_SWARM_<FLAVOR>_COMMAND`:

```toml
[harness_commands]
claude = 'claude --permission-mode auto'
codex = 'codex --yolo'
```

Custom entries replace the full default launch command; Buzz appends only the startup flags that keep a fresh pane from stopping at a menu (for Codex, `-c check_for_update_on_startup=false`), the selected model and effort flags, and resume arguments. A wrapper must pass its arguments on to the harness. Configure spawn, restart and switch overrides on the hub machine (using paths valid on the target node); `buzz restore` reads the config on the machine being restored.

### Switching models, reasoning effort and harnesses

Change a running agent's model, its reasoning effort, or both (owner or team queen). A change is for that agent's current session only; it never saves a harness default.

```bash
buzz model otter                          # show: "otter: claude claude-opus-5-5, effort high"
buzz model otter --to sonnet
buzz model otter --effort low
buzz model --team --to sonnet --effort medium
```

Levels are the harness's own names, and a level the harness or the model does not offer is refused with the valid ones listed:

| Harness | Levels | At spawn | In a running session |
|---|---|---|---|
| Claude Code | `low` `medium` `high` `xhigh` `max` | `--effort` | the `/effort` slider, applied with `s` (this session only) |
| Codex | per model: `low` … `max`, `ultra` | `-c model_reasoning_effort=` | the level screen of `/model`, applied with `s` |
| Pi (thinking level) | `off` `minimal` `low` `medium` `high` `xhigh` `max`, fewer on some models | `--thinking` | `/thinking <level>` |
| agy | per model family, from `agy models` | the model id of that level | a restart into the same conversation, as for a model change |

- The effort shown is read from the agent's screen or, for Claude Code on the hub machine, its session log. It is `unknown` when neither shows it.
- With `--to` and `--effort` together the level is checked against the new model first. If the model changes and the effort then fails, the error says so.
- After a model change alone, the line shows the level the agent is left at, and the old one when it differs.
- Pi lists a model's levels only inside a session. At spawn it takes the nearest level the model has; `buzz model <handle>` shows the level it took.
- `buzz restart` and `buzz restore` keep the level. Codex, Pi and agy sessions record it themselves. Claude Code does not, so Buzz passes `--effort` again, but only a level that was set for that agent (at spawn, with `buzz model`, or in its pane for "this session only"). Other agents follow your Claude Code default.
- `buzz switch` to another harness does not carry the level over, because the levels differ; it says so.

Move an agent to another supported harness (`claude`, `codex`, `pi`, `agy`) without losing its conversation, for example when hitting provider quota:

```bash
buzz switch otter --to pi                 # dry run: prints the plan, and the command that applies exactly it
buzz switch otter --to pi --apply --plan …  # only if otter is still as in that plan
buzz switch otter --to pi --apply         # makes a new plan and applies it at once
buzz switch --team --to claude --apply    # switch every member of your team
```

A switch, like a restart, kills only the agent's own harness process. That must be the process that registered the agent, or one whose command line resumes its session. If another program, or another copy of the harness, has taken the pane, it refuses, with `--force` too; `buzz register` from inside the harness fixes a wrong record. Without `--force` the agent must also be idle on a fresh look, with no turn in progress on screen and an empty input box. Buzz cannot see subagents or background jobs, and each plan says so.

`buzz switch` reads the source transcript (read-only), preserves the latest compaction summary if present, and launches the target harness in the same pane under the same handle. Claude, Pi and Codex (0.177.3 or later) resume a session Buzz writes for them. agy starts fresh, and its machine then types the conversation as its first message: never in the start command, which every process can read, and only into the empty input box of the agy Buzz started. A welcome, trust or login screen, or a draft, holds it; answer that yourself. Until it is there, the agent's page says so and its messages wait. The message has at most 150,000 bytes, because agy cuts a longer one without a word; older turns that do not fit go into files that it reads first. Buzz then looks in agy's log. If the message did not arrive whole, agy is told to read files instead. An older Codex, and agy on a machine without `/proc` (macOS) or when its last turn alone is too long, read the whole conversation from those handoff files in `~/.agent-swarm/handoffs`, in parts small enough for one read each. The plan says which way it is and why. The plan, the dialog and the command say that the conversation is copied to the other harness and its model provider, and when that harness runs commands without asking (Codex `--yolo`, agy `--dangerously-skip-permissions`, Pi always). A Pi model that Buzz cannot resolve is refused. `--force` allows a busy agent; `--rewrite` allows the harness it is already on. A tool result that the source marks as failed says so in its note (Codex does not mark them). Images stay behind: after one in a message the agent waits for you; for those in tool results, the plan and the handoff note give the number. Turns that were taken back (a rewind, another branch, a Codex rollback) stay behind; where the transcript does not say which branch is active, the text travels and the agent waits for you. A forked Codex session only points to the session it came from. Buzz reads that one too, up to the fork, also when it is archived; if it cannot, the plan says so and the agent waits for you.

An agent that comes back to a harness continues its own earlier session there, with its full tool output and thinking. Buzz makes a copy of that session under a new id and adds only the turns since, also when the agent was on several other harnesses in between. The old file is only read. The first new turn tells the agent where it was, and that files may have changed. Nothing starts by itself in the copy: scheduled jobs of a Claude session do not run again, and the agent is told to set up those it still needs. (Jobs in a project's `.claude/scheduled_tasks.json` belong to the project; the plan names the file.) The copy does not enter a worktree again and has no goal or stop hook of the old session. It brings no permission mode and no allowed tools from before: the agent has the rights that the switch starts Claude with. If the old session was in plan mode, the plan and the first message say so. Buzz converts the conversation as described above, and the plan's `return_note` says why, when:

- it knows no earlier session: the agent was never there, or left it before Buzz kept track of this;
- its own note of what a switch wrote into the old session is gone or damaged;
- the old session has changed since, is gone, or is over 200 MB, or its copy would leave less than 5 GB free on the disk (Buzz never deletes old sessions);
- it is not certain what is new, for example because a Claude, Pi or agy session in between was compacted;
- the old session and the new turns would fill more than three quarters of the target's window (`--over-window` allows it);
- the old Claude session used a tool to schedule or watch something that this Buzz does not know;
- the old Codex session is with another model provider than Codex uses now.

`--convert`, or the checkbox in the dialog, asks for the conversion.

agy makes the copy of its conversation itself: Buzz asks its official editor interface (`agy acp`) for a fork, which sends no message and leaves the original as it is. This is the last step before the old harness is stopped; a plan makes no copy. The turns since then are agy's first message, as above, and when they are over the limit the older ones are in files. Timers and background commands of the old conversation do not start again, and what was allowed "in this conversation" is asked again. Buzz converts, also in the middle of a switch, when agy makes no copy within 20 seconds, asks for a login or anything else, has the old conversation open in another window, or cannot be given a first message. When a switch stops after the copy was made, the error and the hub's log name the unused copy: Buzz deletes no conversation. agy's log of a copy begins at the copy, so Buzz notes which conversation it came from (`~/.agent-swarm/handoffs/forks`) and reads that log first.

An agent on another machine is switched by its own node, which needs a Buzz with this feature. The node reads the transcript, chooses the files it writes, and launches the harness with the command configured on the hub, as a restart does; only the plan goes to the hub. It does this only for an agent that is registered on that machine and runs in its pane, writes only new files, and removes them when nothing was launched.

A switch is bound to its plan. The plan has a fingerprint of the agent's registration and session, its conversation, the options, and what will be launched. The hub refuses a switch when one of these is different now, says which, and returns the new plan; the dashboard then shows that one before you can switch. With `--force` the conversation may have gone on since the plan, but it must still begin with what the plan showed. The switch writes the conversation that it checked. If the agent's transcript changes while that happens, nothing is switched, unless forced.

If the new harness never registers, the agent's messages stay held. `buzz resume otter --source`, or **go back to claude** on the agent's page, starts the harness and session from before the switch, in a new window. The conversation there is as it was: it does not have what the new harness received and did since, and the button asks first and says how many messages that is. The command prints the number and stops when there are any; `--apply` then goes back. Going back also works while the new harness is registered without a session id, which agy can be: until it names one, that session can neither be resumed nor switched. Nothing of the new harness may still run: stop it first with `buzz stop otter`. Buzz never goes back on its own. For an agent on another machine whose new harness never registered, close its pane first: the hub cannot see there whether the launch is over.

The last message from you, and the last one from another agent, always travel whole. When something else may be missing (a message shortened or dropped to fit the budget, an image, a transcript line that cannot be read), the plan's `review_note` says so. The agent then waits for your next message instead of carrying on.

A Codex session names its model provider, and Codex resumes with that one. So a switch into Codex first asks Codex which provider it would use, in the pane's own environment, shell and folder. If that cannot be known, the switch is refused and the running agent is left alone. This happens when `codex` there is an alias, a function or a wrapper, when the configured command has anything but `codex` and common options (`--profile` and `--oss` are not among them), or when Codex's settings do not load. The check covers the provider's name, not the URL its settings give it.

To find Codex, Buzz starts your login shell once for a dry run (the dashboard's preview is one) and twice for a switch, and the launch then starts it again. The second check catches a change since the first. So anything your shell profile does, such as writing files, starting jobs or asking questions, happens each time, also when nothing is switched. The plan's `startup_note` says so.

Buzz shows a command you configured without its values (`KEY=… codex -c …`), because they can hold keys. This is so in switch and restart plans and in a `buzz restore` dry run.

## Messaging

Every message is recorded in SQLite and delivered via bracketed paste into the recipient's tmux pane with a header:

```text
[agent-msg from <sender> · <context>] <content>
```

The hub verifies sender identity from the caller's harness session id or tmux pane. If a message stays unsubmitted in the composer, Buzz presses the harness's submit key once more without re-pasting.

- **Replies:** thread responses with `--reply-to <message-id>` or from the dashboard.
- **A worker asks its queen.** A question for the owner (`--asks`) from a team member goes to the team's queen, with the whole message, and the response says so. The queen answers, or asks the owner with the background in its own message. It goes to the owner only if the team has no queen, the queen is not running, or the message answers the owner: the first message after the owner wrote to the worker, or one with `--reply-to` the owner's newest message. The swarm supervisor asks the owner.
- **Decisions for the owner.** Use `buzz send --to owner --asks "May I start run 7?"` with an optional longer `--message`, or add `--asks` to a notification. Use one short plain question, without links or offers. The same text sent again takes the place of your open question, and the response says so. If you word it differently, add `--replaces 12`; without that it is a second card. The response lists your other open questions with the command to close each. An ordinary result or notification adds nothing. When five questions are already open, or the label is invalid, the message still goes through with a hint in the response. `buzz waiting` lists your open questions, your team's if you are queen, or everyone's if you are supervisor. Use `--state closed` for the last week, and `--offset 10` for the next ten. Withdraw your question with `buzz waiting close 12 --reason "No longer blocked"`. Queens and the supervisor can close for their agents and use `buzz waiting add --message-id 42 --question "Start run 7?" --reason "Blocked on approval"` (or `--task-id 15`: the card then shows the reason and a link to the task; use the message when it has shown the owner the background). If several findings share a message, select one with `--entry-id`.
- **Answers.** A delivered reply from the owner to a single question closes it. An unlinked message closes only a sole confirmed question the owner has seen. Other possible replies keep the item open with a flag. Closing a task settles only entries sourced from that task. Nothing on this list initiates work.
- **Owner alerts:** agents run `buzz notify "Job finished"` for blocking decisions or results the owner is waiting on (rate-limited per agent; triggers browser or Mac notifications).
- **tmux pane borders:** Buzz stores the handle in `@agent_swarm` and leaves `pane_title` to the harness. Show both with:

```tmux
set -g pane-border-status top
set -g pane-border-format "#{@agent_swarm} #{pane_title}"
```

![Claude Code and Codex in two tmux panes exchanging a message through Buzz](demo/conversation.gif)

### Optional import for a morning brief

As the owner, run `buzz waiting-token` on the hub machine to install or rotate a dedicated credential in `~/.agent-swarm/waiting.token` (mode 0600, beside the node config). `buzz waiting-token --revoke` disables it. Buzz stores only the digest in the hub. The credential works exclusively on direct loopback requests to `/waiting/scan`. It cannot send messages. The list works without it.

- GET with this bearer returns `items` (all open and seven days of history), `cursor` and `last_scan_at`. Treat an unavailable list differently from an empty one.
- For a local reader, take the new `through` from `counters.message_rev` and the changed rows from the same read-only snapshot. Read all ties in `cursor < rev <= through`. Revisions include edits to old messages. Use new or newly delivered owner traffic to decide whether a model call is useful. The caller owns scheduling, removing secrets and any model use.
- POST a complete batch, including `found`, `answered` and `still_open` even if empty. Up to 100 changes and 512 KiB. Use a new run id for each scan. Repeat the same payload to recover from a lost response. A refusal commits nothing. A new finding in a team member's message that does not answer the owner adds no card, and the rest of the batch counts. For item conflicts, `detail` includes the group and zero-based index. Re-read a stale item and its replies before resubmitting. Dropping it and advancing the cursor can lose a question.
- Prioritize up to five open findings per agent. When importing older history, filter out answered questions yourself. Only delivered owner chat messages recorded since this feature was installed can serve as answer evidence. Task comments can flag a possible answer, but only a person or agent can settle a question on that evidence alone.

```json
{"run_id":"morning-07","expected_cursor":108,"through":121,
 "found":[{"message_id":42,"key":"backup","action_needed":"Start backup?","task_ids":[7]}],
 "answered":[{"entry_id":2,"version":3,"reply_message_id":46}],
 "still_open":[{"entry_id":3,"version":2}],
 "resolved":[{"entry_id":4,"version":1,"resolution_message_id":57}]}
```

Optionally include `resolved` when the asker or another registered agent has since told the owner that the matter is settled. Cite a later delivered agent-to-owner message within the scan. Use each entry only once per batch. This closes only open findings from the brief, as `not_needed` by `@brief`, with the evidence id in `reply_message_id`. It never counts as an owner answer. For seven days, **Closed by the brief** on Overview links to both messages and offers **put back**. The next scan can also undo the closure with `still_open`. An owner reopen protects the item from further scan edits.

Use stable short keys per message, independent of the wording. Run ids and keys use ASCII letters, digits, underscores and hyphens, start with a letter or digit and have at most 80 characters. For a rewording include the existing version. Omission leaves a decision unchanged. `still_open` clears an ambiguous reply or undoes a closure by the brief itself. The brief cannot override an owner's reopen, a human dismissal or a confirmed question. Task links on findings do not turn them into task decisions.

### Service alerts

The owner or a current team queen can register a pane-free sender with
`buzz service-token litter-watch`. Use `--as-owner` when running with owner
access from inside a tmux pane. The command prints the path to the mode-0600
credential, `~/.agent-swarm/service-tokens/litter-watch.token`, without printing
the token. Running it again with the same file is safe.

```sh
buzz send --as-service litter-watch --to owner --message "Litter box needs attention"
buzz notify --as-service litter-watch "Litter box needs attention"
```

Run these as the account that owns the token file. The sender appears as
`svc:litter-watch` in the owner's Chats. Each service can send 30 plain
messages per rolling hour. Notifications have the usual five-minute interval
per sender and share a six-per-UTC-day budget across services. Service credentials can send only to the owner, unless
the owner allows one team's queen (below), and cannot read messages or act as a node. Use the CLI's exit code to detect a
delivery failure.

For a systemd service on another machine, run `buzz service-token wifi-watch
--prepare` as the service user there and copy the printed SHA-256 digest
to the owner or queen. They run `buzz service-token wifi-watch --register-hash DIGEST`,
which enrolls the credential without moving the token file. Set `hub` to the HTTPS hub URL in that user's
`~/.agent-swarm/node.toml` (an existing Buzz installation can reuse its
current config). A node token and tmux are unnecessary. If the service
doesn't have Buzz on its PATH, use the installed executable's absolute path.

The owner can let one service message the queen of one team:

```sh
buzz service-grant security-review --team system            # --revoke takes it away; without --team it shows what is allowed
buzz send --as-service security-review --to-queen system --context "weekly review" --message "The review is due."
```

The hub finds the queen at each send. The message arrives as a quote under
`[agent-msg from svc:security-review · automated, not the owner · weekly review]`.
Exit code 0 means that it is in the queen's queue. An error means that nothing
was stored: no permission, no queen, the queen is not running, or more than five messages in
24 hours. If the command timed out, send it again: the same text within three hours is
one message. Revoking the service or deleting the team ends the permission.

The owner can revoke a credential with `buzz service-revoke litter-watch`.
To replace it, revoke it, remove the old credential file on the service host,
then repeat the applicable enrollment steps.

## Dashboard

The dashboard at <http://127.0.0.1:8765/> works on desktop and mobile and includes four views: **Overview** (what waits for your answer, what finished since your last visit, and a small hive of all agents), **Chats** (owner threads and agent-to-agent exchanges), **Task history** (a summary card per team, opening to its tasks; a toggle gives one flat list), and **Boards** (per-team tasks and forum threads).

On the overview, a card is something that needs you: an agent's screen that asks, a message that ends with a question and has no answer from you, an agent that cannot take messages, or an error. You answer in the card. First come the questions that agents marked with `--asks`; an agent's older ones that may have an answer are folded under its newest card; any other is found by its question mark, so some are wrong. Of a team member that is not the queen, only an answer to you is here; its other messages are in its chat. "No answer needed" puts a card aside: for a marked question on the hub, for another one in this browser. A card whose box you use stays as it is, even when its agent writes again: your words answer what you read. Chats that end with a message but no question are in one closed line below.

Each agent has a dedicated page with its harness/model info, status line, context-window meter, live terminal capture with direct input and key buttons that fit its harness (for example Esc and Ctrl+C everywhere they apply, Ctrl+B to background work in Claude Code and agy, Alt+M to send a queued message now in agy, Ctrl+X Ctrl+S to send queued messages now in Claude Code), each with a tooltip saying what it does there, a "send now" button on your last message while a busy Claude Code or agy still has it queued (pressed only when its screen shows the queued message and an empty input box), conversations with full-history search and file attachments, and controls to compact, restart, or retire the agent.

**Idle compaction** (off by default) types `/compact` into a queen's or the supervisor's agy pane once it has been idle for a while with a large context: by default 54 minutes and 200,000 tokens, the same as Claude Code's own idle compaction. Turn it on and set both numbers in the overview's "idle compaction" panel or with `buzz idle-compact on --idle-minutes 54 --min-tokens 200000`. It covers agy 1.6.1 or newer, on the hub's machine. Claude Code already does this itself, so Buzz never sends it there; Codex and Pi are left alone. An agent is skipped, with the reason in the panel, while anything it runs shows on screen, while its input box holds text, while a message to it is in flight, when its pane is under 56 columns (under 80 before agy 1.6.4), or when agy's screen is not laid out as expected. It is tried at most once per idle period, one agent a minute. Jobs started outside agy (`nohup`, `setsid`) are not visible to Buzz.

![Agent detail page with live terminal, controls, and owner conversation](demo/agent-page.png)

<p align="center"><img src="demo/phone.png" width="560" alt="Mobile dashboard showing what waits for you and a full-screen agent conversation"></p>

A background monitor classifies each pane as `working`, `idle`, `needs attention`, `unknown`, or `stopped`. `needs attention` flags visible prompts such as permission dialogs; Buzz never answers prompts automatically.

When an agent with an open task loses its pane, the hub tells the owner (in that agent's thread) and the team's queen once, with the open tasks and the `buzz restore` command. Deliberate stops, restarts, switches and restores are not reported, and nothing is restored automatically.

- **Remote access:** expose the dashboard on your tailnet with `tailscale serve --bg --https=8445 http://127.0.0.1:8765` (restrict users on shared tailnets with `AGENT_SWARM_OWNER_LOGINS`).
- **Outbox:** every message the owner sends waits in the browser's localStorage until the hub has stored it, so a failed request, a hub restart or a reload never loses it. Messages to one agent go out one at a time and in order; a failed one holds back the ones after it until it is retried, edited back into the message box, or discarded. Every attempt carries the same `client_id`, and the hub retries a failed message in its own row, so a message is recorded once and pasted at most once.
- **Image previews:** threads show each image attachment as a 640 px WebP thumbnail (`/attachments/<name>/thumb`, made once and cached under `attachments/.thumbs`); tapping it opens the full file. GIFs, animated or small images, and images over 30 MP are shown as the original.
- **Agent terminal:** On an agent’s page in the Buzz app, press `Cmd+Shift+T` (`Ctrl+Shift+T` off the Mac) to show or hide the terminal, even while writing a message. In a browser tab, this shortcut may reopen a closed tab instead. You can always use the **terminal** button.
- **Keyboard shortcuts:** the ⌨ button in the header, `Cmd+/` (`Ctrl+/` off the Mac), or `?` outside a text field, lists them all. They come from one table, `web/src/shortcuts.js`. `Cmd+1` to `Cmd+9` (`Ctrl` off the Mac) open the view at that place in the header; hold `Cmd` or `Ctrl` to see the numbers. Place 2 is always the agent, so the others never move.
- **Updates:** an open page says "Buzz was updated", with a reload button, when the hub serves a newer page; it never reloads by itself. When newer code on the hub's disk has waited more than two minutes for a hub restart, every page says so.
- **Low-bandwidth mode:** the header's "low data" switch (on by default when the browser asks to save data) polls every 10 s instead of 2 s, loads image previews and terminal snapshots only on tap, and pauses auto-read; the choice is kept per browser.
- **Voice:** a 🎤 button in the message box (or hold `Cmd+Shift+D`, `Ctrl+Shift+D` off the Mac, and let go to stop), and one each on the title and details of a new task (the same keys fill the field you are in), dictates through a local OpenAI-compatible Whisper server (`AGENT_SWARM_WHISPER_URL`, default `http://127.0.0.1:8090/v1/audio/transcriptions`). A 🔊 button on agent messages, and an auto-read toggle per conversation, read replies aloud through xAI text to speech. A long message is read in parts, up to 20,000 characters. The hub reads the key from `XAI_API_KEY` or `AGENT_SWARM_XAI_KEY_FILE` (default `~/.config/litter-watch/xai.key`) and never sends it to the browser. Without a key, the browser's own voice reads. Phones need HTTPS for the mic, which Tailscale Serve provides. The hub logs one line per transcription: the upload's size and type, how long the browser recorded, and how often the phone muted the mic. It logs an upload that is refused or cut off too, with the size so far. It never logs the words. A recording is stored in the browser second by second while it runs, so what was said is kept when the phone ends the page; those words go into the text field. The same happens when you leave the chat, the form or walkie-talkie mode while it runs; Cancel in a form drops it. After Send it waits in the outbox as one message with your text and files, and goes by itself when it is transcribed, also after a reload or with another agent open. Without Send its words go into the text field it was made in. When it cannot be transcribed it stays, with play, try again and delete, for 7 days at most; it is never sent without its words.
- **Walkie-talkie mode:** the 📻 button in a conversation swaps the message box for one big talk button. Hold it to talk and let go to send, or tap to start and tap again to send. The words are transcribed and sent like a typed message, and while the mode is on each agent reply is read aloud, also in low-bandwidth mode. Pressing during a reply stops it first. A longer reply is read as a short summary, made by a local llama.cpp server (`AGENT_SWARM_SUMMARY_URL`, default `http://127.0.0.1:8081`); the whole reply stays on screen, and "read in full" reads all of it. The hub reads the full text instead when that server is busy, stopped or takes over 2 seconds, or when the summary fails a check: it has Markdown in it, a number, unit, "not", question or closing remark differs from the reply, a question got lost, or a sentence on a decision or a test result is not copied from the reply word for word. These checks cannot catch every wrong word. The hub logs the sizes, time and outcome of each summary, never the words. Messages sent this way carry a context that tells the agent the owner is listening.
- **Mac app:** [mac/README.md](mac/README.md) builds a native Tauri wrapper with a menu-bar icon, Dock badge, and macOS notifications.
- **Code in messages:** each code block has a **copy** button. While the shell is on, a one-line block also has **to shell**: it puts the line into the shell's field, and you press enter there.
- **Shell (temporary):** the owner's login shell on the hub machine, for a phone: **settings → open the shell**. It is one tmux session, `buzz-shell`, not an agent. Buzz does not store or log what is typed there; the shell keeps its own history as usual. `AGENT_SWARM_SHELL=0` on the hub turns it off (a shell that runs goes on until `tmux kill-session -t =buzz-shell`).
- **Extensions:** mount local web pages as extra tabs via `AGENT_SWARM_TABS="name=url,..."` (they open from the header's **More** menu, which also holds Task history and Boards on a phone) and show weekly quota bars via `AGENT_SWARM_USAGE_URL` (schema in `agent_swarm/routes/usage.py`).
  Each page is shut in a sandbox: a script in it cannot read or use Buzz. It keeps its settings, Buzz's shortcuts work in it (not the ones that open a terminal), and Buzz does for it only what `AGENT_SWARM_TAB_ACTIONS` names: `copy` for its copy buttons, and POSTs with their exact address and fields (after a press only, unless `*` is among the fields), such as `"prs=copy,prs=https://box.example.ts.net:8448/api/star repo number starred"`.

### Automatic help for stuck agents

This is off by default. On the overview, open **stuck agents** to see recent
decisions or turn it on. Put your policy in `~/.agent-swarm/unblock-policy.org`
on the hub. Use a regular file owned by the hub user, at most 32 KiB, with
no group or other write permissions. Keep secrets out of the policy.

After ten observed minutes, a blocked agent appears on the page. Buzz asks
you then if it cannot safely judge the question, including when the policy
is missing, a node is too old, or a login or secret is detected. Otherwise,
at twenty minutes it sends the policy, a public model name if known and
up to 12 rows (2 KiB) of the question to Haiku through your Claude login.
If that service is unavailable it can try Pi’s Codex provider once with
your existing OpenAI login. Each provider has a limit of 12 starts per hour
and 20 seconds per call. Neither gets tools. The checks for sensitive
content are heuristic. Leave this off if no terminal text may leave the hub.

Buzz checks the choice independently. Unfamiliar questions require a
completed turn in a supported session log and one clear way to dismiss
the offer. Permissions, trust, authentication, purchases, destructive
actions and terms stay with you. The node checks the screen again before
typing. Only the Claude cache confirmation can take two keys, with a fresh
check of the highlighted choice between them. A changed screen, uncertain
result or messages still blocked after 30 seconds brings the question to
you. Buzz also tells you when it chooses to stop at a usage limit. It never
tries another choice for the same blockage, even after a hub restart.

## Tasks, teams, boards, and supervisor

- **Tasks:** track work across `open`, `picked_up`, and `done` with dependencies (`--depends-on`), git worktree paths (`task/<id>`), file attachments, and required close notes (`--note`) explaining how to verify finished work. Assigning a task pastes it into the assignee's pane. Each task also has a comment thread (`buzz task-comment N --message ...`, with `--reply-to COMMENT_ID` to answer one comment, `buzz task-comments N`, which shows the ids, or the task's detail dialog). The owner's comments are pasted into the assignee's pane, which answers on the thread; in the dialog the owner can reply to one comment, which goes to its author with the start of the original, and can also pick the team's queen, the assignee and the queen together, everyone in the thread, the whole team, or nobody; agents' comments only show on the dashboard.
- **Teams and queens:** group agents in the sidebar and crown a queen (`♛`) with an objective to split work and track progress (`buzz team`). A queen can also manage its team's membership (`buzz team-add`, `buzz team-remove`) and switch teammates' models (`buzz model`). The swarm supervisor (`buzz supervisor`) can run `buzz model`, `buzz switch` and `buzz resume` on any team's agents; the hub logs each one and tells that agent's queen. See [docs/team-practices.md](docs/team-practices.md).
- **Team boards:** persistent per-team Markdown forums for updates that should not interrupt running panes; unread counts piggyback as one-line footers on normal messages. See [docs/team-boards.md](docs/team-boards.md).
- **Supervisor:** appoint one agent (`buzz supervisor <handle>`) to watch the whole swarm using `buzz digest` and periodic hub nudges. See [docs/supervisor.md](docs/supervisor.md).
- **Retiring agents:** `buzz retire <handle>` stops the pane, archives history under a dated handle, returns unfinished tasks to `open`, and frees the handle.

## Multiple machines

Run `buzz-server` on an always-on hub machine and `buzz-node` on each other machine. Nodes connect outbound over WebSocket so worker machines do not open ports.

```bash
# On the hub (firewall port 8765 to loopback and your private network first)
AGENT_SWARM_HOST=0.0.0.0 buzz-server
buzz node-token laptop

# On the worker machine
uv tool install --editable .
buzz join http://hub-host:8765 --token <token> --node laptop
buzz-node
```

See [docs/multi-machine.md](docs/multi-machine.md) for delivery semantics (`delivered` / `failed` / `unknown`), failure modes, `systemd/buzz-node.service`, and migrating standalone hubs with `buzz export` / `buzz import`.

## Security model

- **Owner:** loopback requests (while `AGENT_SWARM_TRUST_LOOPBACK=1`) or Tailscale Serve requests matching `AGENT_SWARM_OWNER_LOGINS`. Full access.
- **Node:** requests with a per-node bearer token. Scoped to managing agents on that node plus reading/updating shared tasks, boards, and digests; cannot act as `owner`, spawn/stop agents, manage teams, or enroll nodes.
- **Anyone else:** HTTP `401`.
- **Other websites:** a browser sends what any open page tells it to, so the hub also checks an owner request itself. Its `Host` must be `127.0.0.1`, `localhost` or `[::1]`, or through Tailscale Serve a name under `ts.net`. When it has an `Origin`, that must be the dashboard itself; a page on another port of the same machine is another website. Otherwise HTTP `403`. No other website can show the dashboard in a frame.

When binding `AGENT_SWARM_HOST=0.0.0.0`, firewall port 8765 to loopback and your private network (such as `tailscale0`). Never put another reverse proxy in front of the hub without setting `AGENT_SWARM_TRUST_LOOPBACK=0`, since proxied requests arrive from loopback. Because Buzz pastes into tmux panes, owner access controls every registered agent.

## Running and recovery

All hub state lives in `~/.agent-swarm/db.sqlite`. Keep `buzz-server` running under `systemd --user`, `launchd`, or `setsid -f buzz-server > ~/.agent-swarm/server.log 2>&1`, and check health at `http://127.0.0.1:8765/health`.

- **Reboot recovery:** `buzz snapshot` saves tmux layouts and each pane's harness session id; `buzz restore --apply` rebuilds layouts and resumes exact sessions.
- **Harness upgrades:** `buzz restart --all --apply` respawns idle panes in place under the upgraded binary.

See [docs/reboot-restore.md](docs/reboot-restore.md) for snapshots, trust prompts, and single-agent restore.

**Upgrading:** the hub adds new database columns itself when it starts (now the two `recipients` columns for the reasoning effort). Stop the hub, copy `~/.agent-swarm/db.sqlite`, and start the new version. An older Buzz still opens the upgraded file. A database from before commit `f424a0b` must be opened once with Buzz at that commit first.

The Python package, `~/.agent-swarm` config directory, `agent-swarm` skill/hook names, and `AGENT_SWARM_*` environment variables use the `agent-swarm` prefix. Run `buzz --help` for all CLI commands, and see `agent_swarm/config.py`, `agent_swarm/server.py`, and `agent_swarm/routes/` for all configuration variables and HTTP endpoints.

## Development

```bash
uv run pytest -q             # backend and CLI tests (never touches real tmux panes)
npm ci
npm test                     # dashboard unit tests
npm run build                # builds web/ into agent_swarm/portal.html and agent_swarm/static/
npx playwright install chromium
npm run test:browser         # desktop, tablet, and phone browser tests
uv run python tests/manual/webkit_check.py   # the built page in Safari's engine; run it before a page change lands (10 s; 77 = skipped, not checked)
```

- Dashboard source lives in `web/` (Preact + HTM + Vite). Commit rebuilt `agent_swarm/portal.html` and `agent_swarm/static/` assets so running the hub requires only Python.
- The built files are minified, with function names kept, and `git diff` does not show them. To find the source of `portal.js:LINE:COLUMN` in an error, check out the commit that the page runs, build it with a source map outside the repository, and look the place up:

  ```bash
  npm ci
  npx vite build --sourcemap --outDir /tmp/buzz-map
  node -p 'new (require("module").SourceMap)(JSON.parse(fs.readFileSync("/tmp/buzz-map/static/portal.js.map"))).findOrigin(LINE, COLUMN)'
  ```
- Verify live changes against a scratch server (`AGENT_SWARM_DB=./scratch.sqlite AGENT_SWARM_PORT=8799 buzz-server`), never against your production hub on port 8765.
- After a big Claude Code update, run `uv run python tests/manual/claude_copy_jobs.py FOLDER` by hand. It checks with the real Claude that a scheduled job does not start again in the copy that Buzz makes when an agent comes back.
- Keep commit messages plain, with no AI attribution footers.
- Regenerate README screenshots and GIFs via [demo/README.md](demo/README.md).

## Docs

- [docs/multi-machine.md](docs/multi-machine.md): hub and `buzz-node` setup, delivery semantics, failure modes, hub migration
- [docs/reboot-restore.md](docs/reboot-restore.md): snapshots, reboot recovery, trust prompts, in-place harness restarts
- [docs/rex.md](docs/rex.md): running agents in Rex blocks beside tmux panes
- [docs/supervisor.md](docs/supervisor.md): fleet-wide supervisor role, digests, and hub nudges
- [docs/team-boards.md](docs/team-boards.md): persistent per-team forum boards and unread footers
- [docs/team-practices.md](docs/team-practices.md): operating practices for queen-led agent teams
- [mac/README.md](mac/README.md): macOS desktop app
- [demo/README.md](demo/README.md): regenerating README images and GIFs
