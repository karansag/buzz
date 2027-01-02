"""Check the released Xcode selection with invented tool output."""

import os
from pathlib import Path
import subprocess
import sys

import pytest

IOS = Path(__file__).resolve().parents[1] / "ios"


@pytest.mark.parametrize("build,sdk,ok", [
    ("27B52", "27.2", True),
    ("27C47", "27.2", False),
    ("27B52", "26.5", False),
])
def test_release_selection(tmp_path, build, sdk, ok):
    for name, output in [("xcodebuild", f"Xcode 27.2\nBuild version {build}"), ("xcrun", sdk)]:
        tool = tmp_path / name
        tool.write_text(f"#!/bin/sh\necho '{output}'\n")
        tool.chmod(0o700)
    env = tmp_path / "env"
    result = subprocess.run(["bash", IOS / "xcode.sh"], env={
        **os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}", "GITHUB_ENV": str(env),
    })
    assert (result.returncode == 0) == ok
    if ok:
        assert env.read_text() == "DEVELOPER_DIR=/Applications/Xcode_27.2.app/Contents/Developer\n"
    else:
        assert not env.exists()
