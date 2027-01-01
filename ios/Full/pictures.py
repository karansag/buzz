"""Take the named pictures of the UI tests out of the test results, and nothing else.

python3 -I pictures.py NEW_FOLDER EXPORTED... (folders of `xcresulttool export attachments`)
"""

import json
from pathlib import Path
import re
import sys

output, *sources = map(Path, sys.argv[1:])
tests = (Path(__file__).resolve().parent / "UITests").glob("*.swift")
wanted = {name for test in tests for name in re.findall(r'\bpicture\("([a-z0-9-]+)"\)', test.read_text())}
found = {}
for source in sources:
    for test in json.loads((source / "manifest.json").read_text()):
        for item in test["attachments"]:
            match = re.match(r"full-([a-z0-9-]+)[_.]", item["suggestedHumanReadableName"])
            if match and match[1] in wanted:
                found.setdefault(match[1], []).append(source / Path(item["exportedFileName"]).name)
output.mkdir()
missing = []
for name in sorted(wanted):
    files = found.get(name, [])
    if len(files) != 1:
        missing.append(f"{name} ({len(files)})")
        continue
    image = files[0].read_bytes()
    if not image.startswith(b"\x89PNG\r\n\x1a\n"):
        sys.exit(f"error: {name} is not a PNG")
    (output / f"full-{name}.png").write_bytes(image)
if missing:
    sys.exit("error: expected one picture each for: " + ", ".join(missing))
print(f"{len(wanted)} pictures")
