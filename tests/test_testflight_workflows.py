"""Exercise the upload gate with local run metadata and no GitHub or Apple access."""

from pathlib import Path
import subprocess

import pytest
import yaml


WORKFLOWS = Path(__file__).resolve().parents[1] / ".github/workflows"
KEYS = {"ASC_KEY_P8", "ASC_KEY_ID", "ASC_ISSUER_ID", "APPLE_TEAM_ID"}


def workflow(filename):
    return yaml.load((WORKFLOWS / filename).read_text(), Loader=yaml.BaseLoader)


def test_approval_and_credentials_stay_on_shared_upload_job():
    shared = workflow("testflight.yml")
    assert set(shared["on"]) == {"workflow_call"}
    assert set(shared["on"]["workflow_call"]["secrets"]) == KEYS
    job = shared["jobs"]["upload"]
    assert job["environment"] == "testflight"
    assert job["concurrency"] == {"group": "testflight", "cancel-in-progress": "false"}
    steps = job["steps"]
    assert steps[0]["env"]["CALLER"] == "${{ github.workflow_ref }}"
    assert [s["run"].split()[-1] for s in steps if KEYS.intersection(s.get("env", {}))] == [
        "validate", "signed-archive", "upload"
    ]
    for app in ("light", "full"):
        caller = workflow(f"testflight-{app}.yml")
        assert set(caller["on"]["workflow_dispatch"]["inputs"]) == {"sign_archive"}
        assert app in caller["run-name"].lower()
        assert caller["permissions"] == shared["permissions"] == {"contents": "read", "actions": "read"}
        call = caller["jobs"]["upload"]
        assert call["uses"] == "./.github/workflows/testflight.yml"
        assert call["secrets"] == {name: "${{ secrets." + name + " }}" for name in KEYS}
        assert "concurrency" not in call


def gate(folder, filename, run, attempt, latest, branch="master"):
    gh = folder / "gh"
    gh.write_text("""#!/bin/sh
test "$1" = api && test "$2" = "$EXPECTED_PATH" && test "$3" = --jq || exit 2
printf '%s\\n' "$LATEST"
""")
    gh.chmod(0o700)
    env_file = folder / "env"
    result = subprocess.run(
        ["/bin/bash", "-eo", "pipefail", "-c", workflow("testflight.yml")["jobs"]["upload"]["steps"][0]["run"]],
        env={
            "PATH": str(folder),
            "CALLER": f"karansag/buzz/.github/workflows/{filename}@refs/heads/{branch}",
            "EXPECTED_PATH": f"/repos/karansag/buzz/actions/workflows/{filename}/runs"
                             "?event=workflow_dispatch&branch=master&per_page=1",
            "LATEST": latest,
            "GITHUB_RUN_ID": "123",
            "GITHUB_RUN_NUMBER": str(run),
            "GITHUB_RUN_ATTEMPT": str(attempt),
            "GITHUB_ENV": str(env_file),
        },
        text=True, capture_output=True,
    )
    return result, env_file


@pytest.mark.parametrize("workflow_name,app,run,attempt,build", [
    ("light", "simple", 1, 1, "6.1"),
    ("full", "full", 1, 1, "7.1"),
    ("full", "full", 1, 2, "7.2"),
    ("light", "simple", 2, 1, "7.1"),
    ("full", "full", 2, 1, "8.1"),
])
def test_app_build_numbers(tmp_path, workflow_name, app, run, attempt, build):
    result, env = gate(tmp_path, f"testflight-{workflow_name}.yml", run, attempt, f"123:{run}")
    assert result.returncode == 0, result.stderr
    assert env.read_text().splitlines() == [f"BUZZ_APP={app}", f"BUILD_NUMBER={build}"]


@pytest.mark.parametrize("filename,branch,latest", [
    ("testflight-light.yml", "master", "124:2"),
    ("testflight-full.yml", "master", "123:2"),
    ("testflight-full.yml", "master", ""),
    ("testflight-light.yml", "other", "123:1"),
    ("testflight.yml", "master", "123:1"),
])
def test_old_or_unverified_run_stops_before_build(tmp_path, filename, branch, latest):
    result, env = gate(tmp_path, filename, 1, 2, latest, branch)
    assert result.returncode != 0
    assert not env.exists()
