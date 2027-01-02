"""Invented xcresulttool output in the shapes of both simulator targets."""

import json
from pathlib import Path
import runpy
from uuid import uuid4

import pytest

export = runpy.run_path(Path(__file__).resolve().parents[1] / "ios/failures.py")["export"]


@pytest.mark.parametrize("project,label,device", [
    ("Buzz", "Buzz", "phone"), ("BuzzFull", "Buzz Full", "pad")
])
def test_failed_sample_only(tmp_path, project, label, device):
    target = project + "UITests"
    prefix = f"test://com.apple.xcode/{project}/{target}/"
    case = prefix + "Files/testOpen"
    summary = {"testFailures": [{"targetName": target}, {"targetName": target, "testIdentifierURL": case}]}
    tree = f"Application, 0x1, pid: 123, label: '{label}' <App element pid: 123>\n  Window (Main)".encode()
    movie = b"\0\0\0 ftypisom"
    hierarchy = "App UI hierarchy for org.karansag_0_123.buzz"
    recording = "Screen Recording 2027-01-02 at 12.48.43 AM.mp4"

    def item(name, data, ext):
        filename = str(uuid4()).upper() + ext
        (tmp_path / filename).write_bytes(data)
        return {"suggestedHumanReadableName": name, "exportedFileName": filename,
                "isAssociatedWithFailure": False}

    link = item(recording, movie, ".mp4")
    path = tmp_path / link["exportedFileName"]
    path.unlink()
    path.symlink_to(tmp_path / item(recording, movie, ".mp4")["exportedFileName"])
    escape = item(hierarchy, tree, ".txt")
    escape["exportedFileName"] = "../" + escape["exportedFileName"]
    attachments = [
        item(hierarchy, tree, ".txt"), item(recording, movie, ".mp4"),
        item("Debug description", tree, ".txt"), item("Other", movie, ".mp4"),
        item(hierarchy, b"Application, label: 'Other'", ".txt"),
        item(recording, b"not a recording", ".mp4"), link, escape,
    ]
    (tmp_path / "manifest.json").write_text(json.dumps([
        {"testIdentifierURL": url, "attachments": attachments}
        for url in [case, prefix + "Files/testSuccess", prefix + "Files/testOpenAgain"]
    ]))
    out = tmp_path / "out"
    out.mkdir()
    export(project, device, summary, tmp_path, out)
    assert {f.name: f.read_bytes() for f in out.iterdir()} == {
        f"{device}-Files-testOpen-0.txt": tree, f"{device}-Files-testOpen-1.mp4": movie,
    }
    for failure in [{"targetName": "Other", "testIdentifierURL": case},
                    {"targetName": target, "testIdentifierURL": prefix + "../testOpen"}]:
        for file in out.iterdir():
            file.unlink()
        export(project, device, {"testFailures": [failure]}, tmp_path, out)
        assert not list(out.iterdir())
