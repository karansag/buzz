---
name: pr-recap
description: Write a themed recap of every open and draft PR by the owner and the agent swarm (marin, the tpu-inference and vllm forks, upstream tpu-inference, MarinSkyRL), with live GitHub state, opened dates, next actions, owners, a "Landed since" section and a "Recommend close" section. Use when asked to recap, refresh or triage open PRs, or to "do the PR recap again". Read-only on GitHub.
---

# PR recap by theme

Produce one dated file that tells the owner, per theme, what is open, what state
it is in, and what to do next. **Read-only: never close, undraft, comment on or
change a PR** while making the recap. Act on its recommendations only when the
owner asks.

This skill runs under any harness (Claude Code, Codex, Pi, Antigravity `agy`,
Hermes, or a generic one). It uses plain `python3` and `gh`, with no
harness-specific tool names; where a step says "delegate", use subagents only if
your harness has them, otherwise do the step yourself.

## Requirements

- `gh`, authenticated with read access to all five repos (its login also needs
  to be the PR author or able to read them; the owner's token works).
- `buzz` on the hub, to map head branches to agents (step 2).
- `pandoc` and `emacs`, only if you also write the `.org` copy.

## Where the skill is

Each harness scans its own skill directory; all three symlink to the same
agent-swarm checkout. Pick the one for your harness:

```
SKILL_DIR="$HOME/.agents/skills/pr-recap"          # Codex and Pi
SKILL_DIR="$HOME/.claude/skills/pr-recap"          # Claude Code
SKILL_DIR="$HOME/.gemini/config/skills/pr-recap"   # Antigravity CLI (agy)
```

All of them point at `~/agent-swarm/skills/pr-recap`. If yours is missing, run
`~/agent-swarm/skills/install` (it links every shared skill into all three
directories, after backing up any old copies).

## Inputs

- **Since date:** the date of the previous recap. Find the newest
  `$HOME/Dropbox/marin-notes/open-prs-recap-*.md`. Use its date unless the
  requester gives one.
- **Authors:** `karansag` by default. Swarm agents commit and open PRs as the
  owner. Add others if asked, such as `loom-oa-dev`.
- **Repos:** defaults are in `scripts/gather.py`.
- **Prior triage**, if one exists, such as a close-candidates report from another
  agent: re-check each verdict against today's state.

## Steps

1. **Gather live state** (about 1 minute):
   ```
   SCRATCH="${TMPDIR:-/tmp}/pr-recap-$(date +%Y%m%d)"
   mkdir -p "$SCRATCH"
   python3 "$SKILL_DIR/scripts/gather.py" "$SCRATCH/prs.json" --since YYYY-MM-DD
   python3 "$SKILL_DIR/scripts/summarize.py" "$SCRATCH/prs.json"
   ```
   Each open PR line carries draft/ready, CI, mergeability, review decision,
   unresolved threads, requested reviewers, base and head branches, the opened
   and updated dates, referenced issues and the title. The script marks PRs in
   archived repos with `ARCHIVED-REPO`; nobody can close those without an admin.
   Notes on the data: `gh` pages 50 at a time and GitHub caps a search at 1,000
   results, so many authors × repos can hit the search rate limit (30/min);
   `mergeable` reads `UNKNOWN` right after a push, so re-query before calling a
   PR `CONFLICTING`; `merged:>=since` is inclusive of the since date, so drop
   rows the previous recap already listed.
2. **Find owners.** Map head branches to agents: `task/<N>` is buzz task N
   (`buzz tasks`, which gives the assignee), and `<agent>/...` names the agent.
   Write "—" when unknown; do not guess.
3. **Check stacks.** A PR whose base is not `main` is stacked. Note what it waits
   on, and whether its base has merged (then it needs a rebase or retarget).
4. **Group by theme.** Use 6–10 themes that follow the work, not the repo.
   Examples: TPU serving, CoreWeave inference, SFT data and recipe, training
   correctness, eval harness, Iris and infra, research prototypes, stale external
   repos. Keep the theme names from the previous recap when the work is the same,
   so readers can diff them.
5. **Write the file** `$HOME/Dropbox/marin-notes/open-prs-recap-YYYY-MM-DD.md`.
   Never edit an older recap. If asked, also write `.org`:
   `pandoc -f gfm -t org --wrap=none X.md -o X.org`. Then strip the
   `:PROPERTIES:` drawers, promote the headings one level, and align the tables
   with `emacs --batch X.org --eval '(progn (require (quote org)) (org-mode)
   (org-table-map-tables (quote org-table-align)) (save-buffer))'`.
6. **Verify before sending.** Every count in the intro matches the tables. Every
   "landed" PR is really merged. No claim comes from memory. Re-run `gather.py`
   if more than an hour has passed.
7. **Report:** send the owner a short summary with the file path (counts, what
   needs a reviewer, approved but blocked, needs a rebase, the owner's calls).
   Close the task with a note.

## File layout

```
# Open PRs by theme (refreshed YYYY-MM-DD, ~HH:MM UTC)

<1 paragraph: total open per repo; landed and closed since the last recap; how the status columns are derived>

## Theme map
| # | Theme | Open PRs | Top action |

## Landed since <last date>
| PR | Opened | Merged | Theme |
(+ one line: closed without merging, with numbers)

---

## N. <Theme>
**Why this exists:** 2–3 sentences: the goal, and the parent issues as links.

| PR | Opened | Issue | State | Next action | Owner | Notes |

... one section per theme ...

---

## Recommend close
(prior triage re-checked: verdict → today's state; then your own close list with one reason each)

I closed, undrafted and changed nothing.
```

Column rules:
- **PR:** a link with the repo and number, plus a short title.
- **Opened:** the PR's creation date, like `Nov 19`. Add the age when it is over
  2 weeks, like `Nov 19 (22 d)`.
- **Issue:** the referenced issue number(s) as links; "—" when none. Treat the
  numbers `gather.py` extracts as a hint: they can name another repo's issue.
- **State:** `DRAFT|READY · green|CI running|fail:<checks> ·
  MERGEABLE|**CONFLICTING** · **APPROVED** (reviewer) · N threads`. Bold the
  states that block a merge.
- **Next action:** one imperative. Examples: "Rebase, then undraft", "Needs a
  reviewer", "Waits on PR X".
- **Owner:** the agent name, or "—".
- **Notes:** context a reader needs, such as what changed since the last recap, a
  measured result, or a design call it waits on. Leave it empty when there is
  nothing to say.

Special-case tables keep only the columns they need: `| PR | Opened | Merged |
Theme |` for Landed since, and `| PR | State | Recommendation |` for Recommend
close.

## Style

- Simplified technical English: short sentences, one idea each, common words.
- Use issue and PR numbers with links, never local paths. Nothing about the PR
  process belongs in the PR text itself.
- Separate facts from recommendations. Label a recommendation as one ("Recommend
  close: ...").
