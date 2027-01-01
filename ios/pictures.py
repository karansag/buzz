"""Pick the explicit sample attachments, never automatic XCTest failure screenshots."""

import json
from pathlib import Path
import sys

phone, tablet, output = map(Path, sys.argv[1:])
output.mkdir()
tests = {folder: json.loads((folder / "manifest.json").read_text()) for folder in (phone, tablet)}
for screen in ("connect", "agents", "waiting", "tasks", "chat", "thread", "screen",
               "light-agents", "light-chat", "keyboard", "large", "landscape",
               "text", "light-text", "large-text", "long-text", "text-thread", "text-waiting",
               "dictating", "dictated",
               "pad-agents", "pad-tasks", "pad-waiting", "pad-narrow"):
    source = tablet if screen.startswith("pad-") else phone
    matches = [
        a["exportedFileName"]
        for test in tests[source]
        for a in test["attachments"]
        if a["suggestedHumanReadableName"].startswith((f"buzz-{screen}_", f"buzz-{screen}."))
    ]
    if len(matches) != 1:
        sys.exit(f"error: expected one sample picture for {screen}, got {len(matches)}")
    image = (source / Path(matches[0]).name).read_bytes()
    if not image.startswith(b"\x89PNG\r\n\x1a\n"):
        sys.exit(f"error: invalid PNG for {screen}")
    (output / f"{screen}.png").write_bytes(image)
