"""Offline only. No Xcode, GitHub, Apple account or live keys."""

import json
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
    monkeypatch.delenv("BUZZ_APP", raising=False)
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
@pytest.mark.parametrize("selection,folder,scheme", [(None, "App", "Buzz"), ("full", "Full", "BuzzFull")])
def test_private_xcode_output_and_arguments(runner, monkeypatch, step, selection, folder, scheme):
    if selection:
        monkeypatch.setenv("BUZZ_APP", selection)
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
        assert args[args.index("-project") + 1] == f"ios/{folder}/{scheme}.xcodeproj"
        assert args[args.index("-scheme") + 1] == scheme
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


def test_invalid_choice_stops_before_signing(runner, monkeypatch):
    monkeypatch.setenv("BUZZ_APP", "../Full")
    result = run("validate")
    assert result.returncode != 0
    assert result.stderr == "::error::Invalid app selection.\n"
    assert not list(runner.iterdir())


@pytest.mark.parametrize("selection,folder,product", [("simple", "App", "Buzz"), ("full", "Full", "BuzzFull")])
def test_packaged_metadata(tmp_path, monkeypatch, selection, folder, product):
    package = tmp_path / "Products/Applications" / f"{product}.app"
    package.mkdir(parents=True)
    ios = Path(check_archive.__file__).parent
    app = ios / folder
    project = (app / "project.yml").read_text()
    info = plistlib.loads((app / ("AppInfo.plist" if selection == "simple" else "Info.plist")).read_bytes())
    info.update(CFBundleIdentifier=project.split("PRODUCT_BUNDLE_IDENTIFIER: ")[1].splitlines()[0],
                CFBundleShortVersionString=project.split("MARKETING_VERSION: ")[1].splitlines()[0].strip('"'),
                CFBundleVersion="12.2", CFBundleSupportedPlatforms=["iPhoneOS"], UIDeviceFamily=[1, 2],
                CFBundleIcons={"CFBundlePrimaryIcon": {"CFBundleIconName": "AppIcon"}})
    info["CFBundleIcons~ipad"] = info["CFBundleIcons"]
    (package / "Assets.car").touch()
    manifest = package / "PrivacyInfo.xcprivacy"
    manifest.write_bytes((ios / "App" / manifest.name).read_bytes())
    licenses = package / "Licenses.txt"
    licenses.write_bytes((ios / "App/Sources" / licenses.name).read_bytes())
    fonts = package / "SwiftMath_SwiftMath.bundle/mathFonts.bundle"
    fonts.mkdir(parents=True)
    parts = [fonts / "latinmodern-math.otf", fonts / "latinmodern-math.plist"]
    for part in parts:
        part.touch()
    plist = package / "Info.plist"
    plist.write_bytes(plistlib.dumps(info))
    check_archive.check(package, "12.2", selection)
    monkeypatch.setenv("BUZZ_APP", selection)
    monkeypatch.setattr(sys, "argv", ["check_archive.py", str(tmp_path), "12.2"])
    calls = []
    monkeypatch.setattr(subprocess, "run", lambda args, **kwargs: calls.append(args))
    check_archive.main()
    assert calls == [["xcrun", "lipo", str(package / product), "-verify_arch", "arm64"]]
    extra = package.parent / "Extra.app"
    extra.mkdir()
    with pytest.raises(SystemExit, match="one application"):
        check_archive.main()
    extra.rmdir()
    with pytest.raises(SystemExit, match="CFBundleIdentifier"):
        check_archive.check(package, "12.2", "simple" if selection == "full" else "full")
    stray = package / "PlugIns/Tests.xctest"
    stray.mkdir(parents=True)
    with pytest.raises(SystemExit, match="test bundle"):
        check_archive.check(package, "12.2", selection)
    stray.rmdir()
    with pytest.raises(SystemExit, match="build number"):
        check_archive.check(package, "12.3", selection)
    for key, value in [("NSCameraUsageDescription", " "), ("NSMicrophoneUsageDescription", False),
                       ("UIDeviceFamily", [1]), ("ITSAppUsesNonExemptEncryption", True),
                       ("UIApplicationSceneManifest", {"UIApplicationSupportsMultipleScenes": selection != "full"})]:
        plist.write_bytes(plistlib.dumps({**info, key: value}))
        with pytest.raises(SystemExit, match="Archive check failed"):
            check_archive.check(package, "12.2", selection)
    for key in info:
        plist.write_bytes(plistlib.dumps({k: v for k, v in info.items() if k != key}))
        with pytest.raises(SystemExit, match="Archive check failed"):
            check_archive.check(package, "12.2", selection)
    plist.write_bytes(plistlib.dumps(info))
    for part, text in [*((p, "font for formulas") for p in parts), (licenses, "licences")]:
        kept = part.read_bytes()
        part.unlink()
        with pytest.raises(SystemExit, match=text):
            check_archive.check(package, "12.2", selection)
        part.write_bytes(kept)
    manifest.write_bytes(manifest.read_bytes().replace(b"CA92.1", b"other"))
    with pytest.raises(SystemExit, match="UserDefaults"):
        check_archive.check(package, "12.2", selection)


def test_distinct_ios_icons():
    ios = Path(check_archive.__file__).parent
    icons = []
    for base in ("App/Sources", "Full"):
        folder = ios / base / "Assets.xcassets/AppIcon.appiconset"
        image, = json.loads((folder / "Contents.json").read_text())["images"]
        assert image["idiom"] == "universal" and image["platform"] == "ios"
        data = (folder / image["filename"]).read_bytes()
        # PNG header, 1024 by 1024, 8-bit RGB without alpha.
        assert data[:26] == bytes.fromhex("89504e470d0a1a0a 0000000d 49484452 00000400 00000400 0802")
        icons.append(data)
    assert icons[0] != icons[1]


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
