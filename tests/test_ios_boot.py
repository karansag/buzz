"""Check the choice of a simulator and the wait for a calm machine, with invented tools."""

import json
import os
from pathlib import Path
import runpy
import subprocess
import sys

import pytest

BOOT = Path(__file__).resolve().parents[1] / "ios" / "boot.py"
boot = runpy.run_path(str(BOOT))


def runtime(version, *devices):
    return {f"com.apple.CoreSimulator.SimRuntime.{version}": [{"name": n, "udid": u} for n, u in devices]}


LISTING = {"devices": {
    **runtime("iOS-26-5", ("iPhone 17", "new"), ("iPhone 17 Pro", "pro")),
    **runtime("iOS-26-10", ("iPhone 17", "newest")),
    **runtime("iOS-27-2", ("iPhone 17", "next")),
    **runtime("watchOS-26-5", ("iPhone 17", "watch")),
}}


def test_newest_of_this_xcode():
    assert boot["newest"](LISTING, "iPhone 17", 26) == "newest"
    assert boot["newest"](LISTING, "iPhone 17", 27) == "next"
    with pytest.raises(SystemExit):
        boot["newest"](LISTING, "iPhone 17 Pro", 27)


@pytest.mark.parametrize("loads,seconds,end", [
    ([20], 60, "calm"),  # Low at once: the load can still rise.
    ([500] * 7 + [140], 105, "calm"),
    ([500], 240, "still busy, the tests start anyway"),
])
def test_wait(loads, seconds, end):
    clock = [0]
    result = boot["settle"](
        lambda: (loads[min(clock[0] // 15, len(loads) - 1)], 0, 0), lambda: clock[0],
        lambda wait: clock.__setitem__(0, clock[0] + wait))
    assert (clock[0], result) == (seconds, end)


def test_only_the_id_is_printed(tmp_path):
    """The workflow takes the output as the id; a failed start stops it."""
    (tmp_path / "list.json").write_text(json.dumps(LISTING))
    tool = tmp_path / "xcrun"
    tool.write_text(f"""#!/bin/sh
echo "$@" >> {tmp_path}/calls
case "$*" in
  *show-sdk-version) echo 26.5 ;;
  *"list devices"*) cat {tmp_path}/list.json ;;
  *bootstatus*) echo "Booting"; exit ${{BROKEN:-0}} ;;
esac
""")
    tool.chmod(0o700)
    env = {**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}"}
    broken = subprocess.run([sys.executable, "-I", BOOT, "iPhone 17"], env={**env, "BROKEN": "1"}, capture_output=True, text=True)
    assert broken.returncode and not broken.stdout
    quick = f"import runpy; m = runpy.run_path({str(BOOT)!r}); m['main'].__globals__['AT_LEAST'] = 0; m['main'].__globals__['CALM'] = 1e9; m['main']('iPhone 17')"
    done = subprocess.run([sys.executable, "-I", "-c", quick], env=env, capture_output=True, text=True, check=True)
    assert done.stdout == "newest\n" and "load" in done.stderr
    assert (tmp_path / "calls").read_text().splitlines()[-2:] == ["simctl shutdown all", "simctl bootstatus newest -b"]
