"""Offline only. No Xcode, GitHub, Apple account or live keys."""

from pathlib import Path
import os
import plistlib
import subprocess
import sys

import pytest

from ios import check_archive, testflight


FAKE = {
    "ASC_KEY_ID": "XYZ234ABCD",
    "APPLE_TEAM_ID": "FAKE123456",
    "ASC_ISSUER_ID": "01234567-1234-1234-1234-abcdef123456",
}
PRIVATE = """Example Person (FAKE123456) <person@example.invalid>
XYZ234ABCD 01234567-1234-1234-1234-abcdef123456
-----BEGIN PRIVATE KEY-----
MADEUP
-----END PRIVATE KEY-----"""


@pytest.fixture
def runner(tmp_path, monkeypatch):
    # A throwaway key of the right type. Never inherit credentials from the caller.
    for name in (*FAKE, "ASC_KEY_P8"):
        monkeypatch.delenv(name, raising=False)
    key = subprocess.check_output(
        ["openssl", "genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:prime256v1"], text=True
    )
    for name, value in dict(FAKE, ASC_KEY_P8=key).items():
        monkeypatch.setenv(name, value)
    monkeypatch.setenv("BUILD_NUMBER", "42.2")
    monkeypatch.setenv("RUNNER_TEMP", str(tmp_path))
    return tmp_path


def run(step):
    return subprocess.run([sys.executable, "-I", testflight.__file__, step], text=True,
                          capture_output=True, check=False)


@pytest.mark.parametrize("field", [*FAKE, "ASC_KEY_P8"])
@pytest.mark.parametrize("bad", ["", "wrong\n::notice::secret"])
def test_reports_only_the_field_name(runner, monkeypatch, field, bad):
    monkeypatch.setenv(field, bad)
    result = run("validate")
    assert result.returncode != 0
    assert result.stdout == f"::error::{field} " + ("has the wrong format.\n" if bad else "is missing.\n")
    assert not result.stderr and not list(runner.iterdir())


def test_validation_never_writes_a_key(runner, monkeypatch):
    monkeypatch.setenv("ASC_KEY_P8", os.environ["ASC_KEY_P8"].replace("\n", "\r\n"))
    assert run("validate").returncode == 0
    assert not list(runner.iterdir())
    monkeypatch.setenv("ASC_KEY_P8", "-----BEGIN PRIVATE KEY-----\nMADEUP\n-----END PRIVATE KEY-----")
    assert run("validate").stdout == "::error::ASC_KEY_P8 has the wrong format.\n"


@pytest.mark.parametrize("step", ["archive", "signed-archive", "upload"])
def test_private_xcode_output_and_arguments(runner, monkeypatch, step):
    stub = runner / "xcodebuild"
    stub.write_text("""#!/bin/sh
set -eu
test -z "${ASC_KEY_P8:-}${APPLE_TEAM_ID:-}${ASC_KEY_ID:-}${ASC_ISSUER_ID:-}"
printf '%s\\n' "$@" > "$RUNNER_TEMP/arguments"
if test -e "$RUNNER_TEMP/Buzz.p8"; then
  ls -l "$RUNNER_TEMP/Buzz.p8" > "$RUNNER_TEMP/permissions"
fi
echo '""" + PRIVATE + """'
echo '::error::Example Person' >&2
""")
    stub.chmod(0o700)
    monkeypatch.setenv("PATH", f"{runner}:{os.environ['PATH']}")
    if step == "archive":
        for name in (*FAKE, "ASC_KEY_P8"):
            monkeypatch.delenv(name)
    result = run(step)
    assert result.returncode == 0 and not result.stderr
    assert result.stdout in ["Archived build 42.2.\n", "Build 42.2 uploaded. Check processing in TestFlight.\n"]
    assert PRIVATE in (runner / "xcodebuild.log").read_text()
    assert not (runner / "Buzz.p8").exists()
    args = (runner / "arguments").read_text().splitlines()
    if step != "upload":
        assert {"archive", "Release", "generic/platform=iOS", "CURRENT_PROJECT_VERSION=42.2"} <= set(args)
    if step == "archive":
        assert "CODE_SIGNING_ALLOWED=NO" in args and "-allowProvisioningUpdates" not in args
        assert not (runner / "permissions").exists()
    else:
        assert (runner / "permissions").read_text().startswith("-rw-------")
        assert {"-allowProvisioningUpdates", "-authenticationKeyPath", "-authenticationKeyID",
                "-authenticationKeyIssuerID"} <= set(args)
    if step == "upload":
        assert "-exportArchive" in args
        assert plistlib.loads((runner / "ExportOptions.plist").read_bytes()) == {
            "method": "app-store-connect", "destination": "upload", "teamID": FAKE["APPLE_TEAM_ID"],
            "signingStyle": "automatic", "manageAppVersionAndBuildNumber": False,
        }


@pytest.mark.parametrize("failure,expected", [
    ("no profiles for", "Check the team's signing certificates, profiles and registered devices."),
    ("archive not signed", "Check the archive signature and team. For an unsigned archive, try signing at archive time."),
    ("unknown fault", "No known diagnostic. Check App Store Connect before trying again."),
    ("filter failure", "Could not classify the private log."),
])
def test_failing_xcode_never_prints_private_data(runner, monkeypatch, failure, expected):
    stub = runner / "xcodebuild"
    stub.write_text("#!/bin/sh\necho '" + PRIVATE + "'\necho 'error: " + failure + "' >&2\n"
                    + ('unlink "$RUNNER_TEMP/xcodebuild.log"\n' if failure == "filter failure" else "")
                    + "kill -TERM $$\n")
    stub.chmod(0o700)
    monkeypatch.setenv("PATH", f"{runner}:{os.environ['PATH']}")
    result = run("upload")
    assert result.returncode != 0 and not result.stdout
    assert result.stderr == f"::error::Cloud signing or upload failed. {expected}\n"
    assert not (runner / "Buzz.p8").exists()


def test_missing_plist_is_private(tmp_path):
    result = subprocess.run([sys.executable, check_archive.__file__, str(tmp_path), "42.2"],
                            text=True, capture_output=True)
    assert result.returncode != 0 and not result.stdout
    assert result.stderr == "Archive check failed: cannot inspect the app or read its property lists.\n"


def test_packaged_metadata(tmp_path):
    app = Path(check_archive.__file__).parent / "App"
    project = (app / "project.yml").read_text()
    info = plistlib.loads((app / "AppInfo.plist").read_bytes())
    info.update(CFBundleIdentifier=project.split("PRODUCT_BUNDLE_IDENTIFIER: ")[1].splitlines()[0],
                CFBundleShortVersionString=project.split("MARKETING_VERSION: ")[1].splitlines()[0].strip('"'),
                CFBundleVersion="12.2", CFBundleSupportedPlatforms=["iPhoneOS"], UIDeviceFamily=[1, 2],
                CFBundleIcons={"CFBundlePrimaryIcon": {"CFBundleIconName": "AppIcon"}})
    info["CFBundleIcons~ipad"] = info["CFBundleIcons"]
    (tmp_path / "Assets.car").touch()
    manifest = tmp_path / "PrivacyInfo.xcprivacy"
    manifest.write_bytes((app / manifest.name).read_bytes())
    licenses = tmp_path / "Licenses.txt"
    licenses.write_bytes((app / "Sources" / licenses.name).read_bytes())
    fonts = tmp_path / "SwiftMath_SwiftMath.bundle/mathFonts.bundle"
    fonts.mkdir(parents=True)
    parts = [fonts / "latinmodern-math.otf", fonts / "latinmodern-math.plist"]
    for part in parts:
        part.touch()
    plist = tmp_path / "Info.plist"
    plist.write_bytes(plistlib.dumps(info))
    check_archive.check(tmp_path, "12.2")
    with pytest.raises(SystemExit, match="build number"):
        check_archive.check(tmp_path, "12.3")
    for key in info:
        plist.write_bytes(plistlib.dumps({k: v for k, v in info.items() if k != key}))
        with pytest.raises(SystemExit, match="Archive check failed"):
            check_archive.check(tmp_path, "12.2")
    plist.write_bytes(plistlib.dumps(info))
    for part, text in [*((p, "font for formulas") for p in parts), (licenses, "licences")]:
        kept = part.read_bytes()
        part.unlink()
        with pytest.raises(SystemExit, match=text):
            check_archive.check(tmp_path, "12.2")
        part.write_bytes(kept)
    manifest.write_bytes(manifest.read_bytes().replace(b"CA92.1", b"other"))
    with pytest.raises(SystemExit, match="UserDefaults"):
        check_archive.check(tmp_path, "12.2")


@pytest.mark.parametrize("uploading", [True, False])
def test_normal_build_lines_are_not_diagnostics(uploading):
    output = '''CompileAssetCatalog AppIcon.appiconset
Copy PrivacyInfo.xcprivacy
ProcessInfoPlistFile Buzz.app/Info.plist
error: Swift compilation failed in Main.swift
''' + PRIVATE
    expected = ("No known diagnostic. Check App Store Connect before trying again." if uploading
                else "Build failed. Check the iOS simulator run for this commit.")
    assert testflight.reason(output, uploading=uploading) == expected
    for hint in ["ITMS-90189", "Error Domain=Codesign provisioning profile", "error: invalid bundle"]:
        assert testflight.reason(output + "\n" + hint, uploading=uploading) != expected
