"""The built-in app themes must follow edits on the web side."""
import runpy
from pathlib import Path


def test_web_and_phone_themes_match():
    script = Path(__file__).resolve().parents[1] / "ios/themes.py"
    themes = runpy.run_path(str(script))
    assert themes["OUTPUT"].read_text() == themes["generate"](), "Run python3 ios/themes.py"
