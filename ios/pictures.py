"""Pick the explicit sample attachments, never automatic XCTest failure screenshots."""

import json
from pathlib import Path
import sys

phone, tablet, output = map(Path, sys.argv[1:])
output.mkdir()
missing = []
tests = {}
for folder in (phone, tablet):
    try:
        tests[folder] = json.loads((folder / "manifest.json").read_text())
    except (OSError, ValueError):
        tests[folder] = []
for screen in ("connect", "agents", "waiting", "tasks", "chat", "thread", "screen",
               "light-agents", "light-chat", "keyboard", "large", "landscape",
               "text", "light-text", "large-text", "long-text", "text-thread", "text-waiting",
               "files", "light-files", "stuck-files", "files-sent", "file-open", "file-table",
               "math", "light-math", "large-math", "math-limits",
               "reading", "dictating", "dictated", "speaking-sent", "late-words", "reply", "light-reply", "reply-thread", "new-task", "task-done",
               "usage", "light-usage", "large-usage", "pad-usage",
               "supervisor", "light-supervisor",
               "pad-agents", "pad-supervisor-chosen", "pad-tasks", "pad-waiting", "pad-narrow"):
    source = tablet if screen.startswith("pad-") else phone
    matches = [
        a["exportedFileName"]
        for test in tests[source]
        for a in test["attachments"]
        if a["suggestedHumanReadableName"].startswith((f"buzz-{screen}_", f"buzz-{screen}."))
    ]
    if len(matches) != 1:
        missing.append(f"{screen} ({len(matches)})")
        continue
    image = (source / Path(matches[0]).name).read_bytes()
    if not image.startswith(b"\x89PNG\r\n\x1a\n"):
        sys.exit(f"error: invalid PNG for {screen}")
    (output / f"{screen}.png").write_bytes(image)
if missing:
    sys.exit("error: expected one sample picture each for: " + ", ".join(missing))
