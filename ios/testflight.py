"""Private Xcode output. Only fixed diagnostics and the public build number may leave this process."""

import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys


def credentials():
    fields = {
        "ASC_KEY_ID": r"[A-Z0-9]{10}",
        "ASC_ISSUER_ID": r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}",
        "APPLE_TEAM_ID": r"[A-Z0-9]{10}",
        "ASC_KEY_P8": r"-----BEGIN PRIVATE KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PRIVATE KEY-----",
    }
    # Do not pass the secret environment on to openssl, Xcode or build tools.
    values = {name: os.environ.pop(name, "").strip().replace("\r\n", "\n") for name in fields}
    failed = False
    for name, pattern in fields.items():
        value = values[name]
        valid = re.fullmatch(pattern, value)
        if valid and name == "ASC_KEY_P8":
            valid = subprocess.run(
                ["openssl", "ec", "-check", "-noout", "-passin", "pass:"],
                input=value.encode(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
            ).returncode == 0
        if not valid:
            print(f"::error::{name} " + ("has the wrong format." if value else "is missing."))
            failed = True
    if failed:
        raise SystemExit(1)
    return values


# Do not redact and echo lines. A path, a build setting or even an error
# description from Apple can contain personal information.
def reason(log, *, uploading):
    # File paths in normal build commands mention every asset and plist.
    text = "\n".join(line for line in log.lower().splitlines()
                     if re.search(r"\berror:|\berror domain=|\bitms-", line))
    for patterns, message in (
        (("invalid api key", "invalid credentials", "authentication failed", "unauthorized", "401 unauthorized"),
         "Check the team key, issuer and key ID."),
        (("forbidden", "cloud signing permission", "not authorized", "insufficient privileges"),
         "Check the key role and cloud signing permissions."),
        (("agreement", "license has expired"), "Check the agreements in App Store Connect."),
        (("no suitable application records", "app record", "bundle identifier is not available"),
         "Check the explicit bundle ID and the App Store Connect app record."),
        (("redundant binary upload", "previously used", "must be higher", "itms-90189"),
         "Check the last processed build number and start a new run."),
        (("no team found in archive", "not signed", "unsigned", "missing application-identifier",
          "invalid code signature", "does not contain a team", "missing entitlements"),
         "Check the archive signature and team. For an unsigned archive, try signing at archive time."),
        (("no profiles for", "provisioning profile", "signing certificate", "no signing identity"),
         "Check the team's signing certificates, profiles and registered devices."),
        (("app icon", "appicon"), "Check the packaged app icon."),
        (("privacy manifest", "privacyinfo", "itms-910"), "Check the privacy manifest."),
        (("invalid bundle", "info.plist"), "Check the archived bundle and its Info.plist."),
        (("timed out", "network connection"), "Check Apple's service status and whether the build arrived."),
    ):
        if any(pattern in text for pattern in patterns):
            return message
    if not uploading:
        return "Build failed. Check the iOS simulator run for this commit."
    return "No known diagnostic. Check App Store Connect before trying again."


def xcode(stage, arguments, log):
    with log.open("wb") as output:
        result = subprocess.run(["xcodebuild", *arguments], stdout=output, stderr=subprocess.STDOUT)
    if result.returncode:
        try:
            detail = reason(log.read_text(errors="replace"), uploading="-exportArchive" in arguments)
        except Exception:
            detail = "Could not classify the private log."
        raise SystemExit(f"::error::{stage} failed. {detail}")


def main(step):
    os.umask(0o077)
    app = os.environ.get("BUZZ_APP", "simple")
    if app not in ("simple", "full"):
        raise SystemExit("::error::Invalid app selection.")
    folder, scheme = ("Full", "BuzzFull") if app == "full" else ("App", "Buzz")
    auth = []
    if step != "archive":
        secrets = credentials()
        if step == "validate":
            print("Apple credential formats checked.")
            return
    root = Path(os.environ["RUNNER_TEMP"])
    archive = root / "Buzz.xcarchive"
    key = root / "Buzz.p8"
    log = root / "xcodebuild.log"
    build = os.environ["BUILD_NUMBER"]
    if not re.fullmatch(r"[1-9][0-9]*\.[1-9][0-9]*", build):
        raise SystemExit("::error::Invalid build number.")
    if step != "archive":
        team = secrets["APPLE_TEAM_ID"]
        auth = ["-allowProvisioningUpdates", "-authenticationKeyPath", str(key),
                "-authenticationKeyID", secrets["ASC_KEY_ID"], "-authenticationKeyIssuerID", secrets["ASC_ISSUER_ID"]]
        with key.open("x") as stream:
            stream.write(secrets["ASC_KEY_P8"] + "\n")
    try:
        if step == "upload":
            options = root / "ExportOptions.plist"
            options.write_bytes(plistlib.dumps({
                "method": "app-store-connect", "destination": "upload", "teamID": team,
                "signingStyle": "automatic", "manageAppVersionAndBuildNumber": False,
            }))
            xcode("Cloud signing or upload", [
                "-exportArchive", "-archivePath", str(archive), "-exportPath", str(root / "BuzzExport"),
                "-exportOptionsPlist", str(options), *auth,
            ], log)
            print(f"Build {build} uploaded. Check processing in TestFlight.")
        else:
            signing = (["CODE_SIGN_STYLE=Automatic", f"DEVELOPMENT_TEAM={team}", *auth] if auth
                       else ["CODE_SIGNING_ALLOWED=NO", "CODE_SIGNING_REQUIRED=NO"])
            xcode("Signed archive" if auth else "Unsigned archive", [
                "archive", "-project", f"ios/{folder}/{scheme}.xcodeproj", "-scheme", scheme,
                "-configuration", "Release",
                "-destination", "generic/platform=iOS", "-archivePath", str(archive),
                f"CURRENT_PROJECT_VERSION={build}", *signing,
            ], log)
            print(f"Archived build {build}.")
    finally:
        if auth:
            key.unlink(missing_ok=True)


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except Exception:
        # Exception text can contain subprocess arguments and environment data.
        sys.exit("::error::TestFlight helper failed. Private output withheld.")
