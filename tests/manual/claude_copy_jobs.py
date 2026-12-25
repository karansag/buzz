"""Does a scheduled job start again by itself in Buzz's copy of a Claude session?

Run this by hand after a big Claude Code update (pytest does not):

    uv run python tests/manual/claude_copy_jobs.py FOLDER

It needs tmux, a logged-in Claude Code, and a FOLDER that Claude already
trusts; it takes about four minutes and uses the cheapest model. It makes
its own sessions with a job, copies each with the code of
`agent_swarm.handoff_return`, and resumes the copy without a prompt, next to
an unchanged copy. In the unchanged one the job must run, or the trial shows
nothing; in Buzz's copy nothing may. It works in its own tmux server, does
not register with Buzz, and removes the sessions it made.
"""

import json
import os
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

INTERVALS = 135  # seconds: more than two runs of a job that runs every minute
SAY = 'Say only CRON and FIRED joined by a dash'
JOB = f'Use CronCreate: cron "* * * * *", recurring, prompt "{SAY}". Then say only: planned.'
CASES = {
    "job": [JOB],
    "compacted": [JOB, "/compact"],
}
CLAUDE = ("claude --strict-mcp-config --tools CronCreate --allowedTools CronCreate --model haiku")


def main() -> int:
    if len(sys.argv) != 2 or not Path(sys.argv[1]).is_dir():
        print(__doc__)
        return 2
    folder = str(Path(sys.argv[1]).resolve())
    with tempfile.TemporaryDirectory(prefix="buzz-jobs-") as scratch:
        # The harness in between, and Buzz's notes, stay in the scratch folder.
        os.environ |= {"AGENT_SWARM_HANDOFF_DIR": f"{scratch}/handoffs", "PI_CODING_AGENT_DIR": f"{scratch}/pi"}
        env = {key: value for key, value in os.environ.items() if not key.startswith(("TMUX", "CLAUDECODE", "CLAUDE_CODE_"))}
        env |= {"TMUX_TMPDIR": scratch, "AGENT_SWARM_AUTOREGISTER": "0"}
        # Also isolate any tmux call made by Buzz itself during the trial.
        os.environ.pop("TMUX", None)
        os.environ.pop("TMUX_PANE", None)
        os.environ["TMUX_TMPDIR"] = scratch
        return trial(folder, env)


def trial(folder: str, env: dict) -> int:
    from agent_swarm import handoff, nodes

    made: list[Path] = []

    def tmux(*args: str) -> str:
        return subprocess.run(["tmux", "-L", "jobs", "-f", "/dev/null", *args], env=env, capture_output=True, text=True).stdout

    def start(name: str, options: str) -> None:
        tmux("new-window", "-d", "-n", name, "-c", folder, f"{CLAUDE} {options}")

    def file(session: str) -> Path:
        path = handoff.find_source("claude", session)
        if path is None:
            raise SystemExit(f"Claude wrote no session {session}: does it trust {folder}, and is it logged in?")
        made.append(path)
        return path

    def answers(path: Path) -> int:
        return sum(json.loads(line).get("type") == "assistant" for line in path.read_text().splitlines())

    def switch(flavor: str, session: str, to: str, model: str):
        agent = {"user_id": "trial", "flavor": flavor, "agent_id": session, "cwd": folder, "tmux_pane": "%0",
                 "activity": {"status": "idle"}}
        item = handoff.plan(agent, to, model)
        if item.skip or handoff.apply(item, lambda cwd, command: nodes.Result("ok"))[0] != "ok":
            raise SystemExit(f"no switch to {to}: {item.skip}")
        return item

    tmux("new-session", "-d", "-s", "trial", "-x", "110", "-y", "40", "-c", folder, "sleep 900")
    try:
        sessions = {case: str(uuid.uuid4()) for case in CASES}
        for case, session in sessions.items():
            start(case, f"--session-id {session}")
        time.sleep(12)
        for step in range(2):
            for case, prompts in CASES.items():
                if step < len(prompts):
                    tmux("send-keys", "-t", f"trial:{case}", "-l", prompts[step])
                    time.sleep(1)
                    tmux("send-keys", "-t", f"trial:{case}", "Enter")
            time.sleep(20)
        for case in CASES:
            tmux("kill-window", "-t", f"trial:{case}")
        time.sleep(2)

        before = {}
        for case, session in sessions.items():
            path, same = file(session), str(uuid.uuid4())
            unchanged = path.with_name(f"{same}.jsonl")
            unchanged.write_text(path.read_text().replace(session, same))
            made.append(unchanged)
            item = switch("pi", switch("claude", session, "pi", "openai/gpt-5").session_id, "claude", "haiku")
            made.append(item.session_path)
            if not item.back:
                raise SystemExit(f"{case}: Buzz made no copy: {item.return_note}")
            for kind, each in (("unchanged", unchanged), ("copy", item.session_path)):
                before[case, kind] = each, answers(each)
                start(f"{case}-{kind}", f"--resume {each.stem}")
        time.sleep(INTERVALS)

        windows = tmux("list-windows", "-F", "#{window_name}").split()
        good = True
        for case in CASES:
            ran = {kind: answers(before[case, kind][0]) - before[case, kind][1] for kind in ("unchanged", "copy")}
            up = all(f"{case}-{kind}" in windows for kind in ran)
            verdict = ("a window closed, so this shows nothing" if not up else "THE COPY DID SOMETHING BY ITSELF" if ran["copy"]
                       else "ok" if ran["unchanged"] else "the job did not run in the unchanged copy, so this shows nothing")
            good &= verdict == "ok"
            print(f"{case:10} answers without a prompt: unchanged {ran['unchanged']}, Buzz's copy {ran['copy']}: {verdict}")
        return 0 if good else 1
    finally:
        tmux("kill-server")
        time.sleep(1)
        for path in set(made):
            path.unlink(missing_ok=True)


if __name__ == "__main__":
    sys.exit(main())
