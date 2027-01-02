"""Feed invented UI tests and exported attachments to the simulator filter."""

import json
import runpy
from pathlib import Path
import shutil
import subprocess
import sys

import pytest


IOS = Path(__file__).resolve().parents[1] / "ios"
PNG = b"\x89PNG\r\n\x1a\n"


def export(folder, names):
    folder.mkdir()
    items = []
    for i, name in enumerate(names):
        file = folder / f"{i}.png"
        file.write_bytes(PNG + name.encode())
        items.append({"exportedFileName": file.name, "suggestedHumanReadableName": name})
    (folder / "manifest.json").write_text(json.dumps([{"attachments": items}]))


def run(root, app, swift):
    tests = root / app / "UITests"
    tests.mkdir(parents=True)
    (tests / "Scenes.swift").write_text(swift)
    script = shutil.copy(IOS / "pictures.py", root)
    return subprocess.run([sys.executable, "-I", script, app, root / "phone", root / "pad", root / "out"],
                          text=True, capture_output=True)


def output(root):
    return {p.name for p in (root / "out").iterdir()}


def test_light_uses_literals_and_device(tmp_path):
    export(tmp_path / "phone", ["buzz-day.x", "buzz-night_1", "buzz-day-extra_1", "buzz-pad-day_1",
                                "Automatic Screenshot", "buzz-unknown_1", "buzz-comment_1"])
    export(tmp_path / "pad", ["buzz-pad-day_2", "buzz-night_2"])
    result = run(tmp_path, "App", '''
    func snap(_ name: String) {}
    snap(light ? "day" : "night")
    picture("pad-day") // picture("comment")
    picture("missing-confirmation")
    ''')
    assert result.returncode == 0, result.stderr
    assert output(tmp_path) == {"day.png", "night.png", "pad-day.png"}
    assert (tmp_path / "out/pad-day.png").read_bytes() == PNG + b"buzz-pad-day_2"


def test_full_takes_both_branches_even_if_one_export_failed(tmp_path):
    export(tmp_path / "pad", ["full-left_1", "full-unknown_1", "buzz-left_1", "Automatic Screenshot"])
    result = run(tmp_path, "Full", 'if pad { picture("left") } else { picture("right") }')
    assert result.returncode and "full-right (0)" in result.stderr
    assert output(tmp_path) == {"full-left.png"}


def test_failures_keep_other_pictures(tmp_path):
    export(tmp_path / "phone", ["buzz-missing-confirmation_1", "buzz-chat_1", "buzz-chat_2",
                                "buzz-file_1", "buzz-secret_1"])
    export(tmp_path / "pad", ["buzz-missing-confirmation_1"])
    (tmp_path / "phone/3.png").write_bytes(b"not an image")
    (tmp_path / "phone/4.png").unlink()
    (tmp_path / "phone/4.png").symlink_to(tmp_path / "phone/1.png")
    result = run(tmp_path, "App", '''
    picture("missing-confirmation")
    picture("chat")
    picture("file")
    picture("secret")
    ''')
    assert result.returncode and "chat (2)" in result.stderr
    assert "file (unreadable)" in result.stderr and "secret (unreadable)" in result.stderr
    assert output(tmp_path) == {"missing-confirmation.png", "pad-missing-confirmation.png"}


@pytest.mark.parametrize("expression", ['"../outside"', 'pad ? prefix : "chat"', 'name'])
def test_reject_dynamic_or_unsafe_names(tmp_path, expression):
    result = run(tmp_path, "Full", f"picture({expression})")
    assert result.returncode and "literal picture names" in result.stderr
    assert not (tmp_path / "out").exists()


@pytest.mark.parametrize("app", ["App", "Full"])
def test_ui_tests_use_literal_picture_names(app):
    names = runpy.run_path(str(IOS / "pictures.py"))["names"]
    assert names(IOS / app / "UITests")
