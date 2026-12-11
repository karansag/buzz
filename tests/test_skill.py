"""The shared agent-swarm-register skill and its installer."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

SKILLS = Path(__file__).parents[1] / "skills"
SKILL = SKILLS / "agent-swarm-register"


def test_one_skill_in_agent_skills_format():
    front = (SKILL / "SKILL.md").read_text().split("---")[1]
    assert "name: agent-swarm-register" in front
    assert "description: " in front
    # Only fields every harness reads; the skill must load in all three.
    keys = {line.split(":")[0] for line in front.strip().splitlines()}
    assert keys == {"name", "description"}
    assert sorted(p.name for p in SKILLS.iterdir() if p.name != "install") == [
        "agent-swarm-register",
        "pr-recap",
    ]


def test_pr_recap_is_harness_generic():
    text = (SKILL / "../pr-recap/SKILL.md").read_text()
    front = text.split("---")[1]
    assert "name: pr-recap" in front
    keys = {line.split(":")[0] for line in front.strip().splitlines()}
    assert keys == {"name", "description"}
    # No hardcoded home or harness path: the skill resolves its own location.
    assert "/home/karan" not in text and "/Users/" not in text
    assert "$HOME/.agents/skills/pr-recap" in text
    assert "Read-only" in text


def test_skill_tells_agents_not_to_pass_flavor():
    text = (SKILL / "SKILL.md").read_text()
    assert "buzz register" in text
    assert "Do not pass `--flavor`" in text


def test_install_links_every_shared_skill(tmp_path):
    _install(tmp_path)
    for name in ("agent-swarm-register", "pr-recap"):
        for dest_dir in (".agents/skills", ".claude/skills"):
            dest = tmp_path / dest_dir / name
            assert dest.is_symlink() and dest.resolve() == (SKILLS / name).resolve()


def _install(home: Path) -> None:
    env = {k: v for k, v in os.environ.items() if k not in ("CODEX_HOME", "PI_CODING_AGENT_DIR")}
    subprocess.run([str(SKILLS / "install")], check=True, capture_output=True, env=env | {"HOME": str(home)})


def test_install_links_the_skill_where_each_harness_looks(tmp_path):
    _install(tmp_path)
    for dest_dir in (".agents/skills", ".claude/skills"):
        dest = tmp_path / dest_dir / "agent-swarm-register"
        assert dest.is_symlink() and dest.resolve() == SKILL.resolve()


def test_install_moves_old_copies_out(tmp_path):
    (tmp_path / ".claude/skills/agent-swarm-register").mkdir(parents=True)
    _install(tmp_path)
    # Only symlinks remain, one per shared skill, so no harness loads one twice.
    dests = sorted((tmp_path / ".claude/skills").iterdir())
    assert [p.name for p in dests] == ["agent-swarm-register", "pr-recap"]
    assert all(p.is_symlink() for p in dests)
    assert list(tmp_path.glob(".claude/skills.bak-*/agent-swarm-register"))
