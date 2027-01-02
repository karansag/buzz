"""Keep XCTest's recording and Buzz UI hierarchy for failed sample tests only."""

import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess


def export(project, device, summary, source, output):
    target = project + "UITests"
    # Xcode marks even the failing test's movie and tree as
    # isAssociatedWithFailure=false. Match the test case itself.
    failed = {f["testIdentifierURL"] for f in summary["testFailures"]
              if f.get("targetName") == target and f.get("testIdentifierURL")}
    if not failed:
        return
    manifest = source / "manifest.json"
    if source.is_symlink() or manifest.is_symlink():
        raise ValueError("unexpected link")
    for test in json.loads(manifest.read_text()):
        url = test.get("testIdentifierURL")
        if url not in failed:
            continue
        prefix = f"test://com.apple.xcode/{project}/{target}/"
        match = re.fullmatch(re.escape(prefix) + r"(\w+)/(test\w+)", url, re.ASCII)
        if not match:
            continue
        stem = f"{device}-{match[1]}-{match[2]}"
        for index, item in enumerate(test["attachments"]):
            name = item["suggestedHumanReadableName"]
            filename = item["exportedFileName"]
            if not re.fullmatch(r"[A-Fa-f0-9-]{36}\.(txt|mp4)", filename):
                continue
            path = source / filename
            if path.is_symlink() or not path.is_file():
                continue
            dest = output / f"{stem}-{index}{path.suffix}"
            if path.suffix == ".mp4" and name.startswith("Screen Recording "):
                with path.open("rb") as movie:
                    if movie.read(8)[4:] == b"ftyp":
                        shutil.copyfile(path, dest)
            elif path.suffix == ".txt" and name.startswith("App UI hierarchy for org.karansag"):
                body = path.read_text(encoding="utf-8")
                app = "Buzz Full" if project == "BuzzFull" else "Buzz"
                if body.startswith("Application,") and f"label: '{app}'" in body.partition("\n")[0]:
                    dest.write_text(body, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", choices=("Buzz", "BuzzFull"))
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    output = args.root / "failed-samples"
    output.mkdir()
    for device, name in [("phone", "iPhone 17"), ("pad", "iPad (A16)")]:
        try:
            raw = subprocess.check_output([
                "xcrun", "xcresulttool", "get", "test-results", "summary",
                "--path", args.root / (name + ".xcresult"),
            ], stderr=subprocess.DEVNULL)
            export(args.project, device, json.loads(raw), args.root / name, output)
        except (OSError, ValueError, TypeError, KeyError, subprocess.CalledProcessError) as exc:
            print(f"::warning::Could not export {device} failure attachments ({type(exc).__name__})")


if __name__ == "__main__":
    main()
