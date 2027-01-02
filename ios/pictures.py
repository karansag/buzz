"""Export only the named sample PNGs requested by this app's UI tests."""

import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import sys


def names(folder):
    """Accept literals, including the two alternatives in a light/dark pair."""
    wanted = set()
    for test in folder.glob("*.swift"):
        for line in test.read_text().splitlines():
            code = line.partition("//")[0]
            for call in re.finditer(r"\b(?:picture|snap)\s*\((?!_ )([^)]*)(?:\)|$)", code):
                args = call[1].strip()
                match = re.fullmatch(r'(?:\w+\s*\?\s*"([a-z0-9-]+)"\s*:\s*)?"([a-z0-9-]+)"', args)
                if not match or not call[0].endswith(")"):
                    sys.exit(f"error: use literal picture names in {test.name}: {args}")
                wanted.update(filter(None, match.groups()))
    if not wanted:
        sys.exit(f"error: no picture names in {folder}")
    return wanted


def attachments(source, prefix):
    tests = json.loads((source / "manifest.json").read_text())
    found = defaultdict(list)
    for test in tests:
        for item in test["attachments"]:
            match = re.match(prefix + r"([a-z0-9-]+)[_.]", item["suggestedHumanReadableName"])
            if match:
                found[match[1]].append(item["exportedFileName"])
    return found


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", choices=["App", "Full"])
    parser.add_argument("phone", type=Path)
    parser.add_argument("pad", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    light = args.app == "App"
    wanted = names(Path(__file__).resolve().parent / args.app / "UITests")
    prefix = "buzz-" if light else "full-"
    files = {name if light else "full-" + name: [] for name in wanted}
    if light and "missing-confirmation" in wanted:
        files["pad-missing-confirmation"] = []
    errors = []
    for folder in (args.phone, args.pad):
        try:
            items = attachments(folder, prefix)
        except (OSError, ValueError, TypeError, KeyError) as exc:
            errors.append(f"{folder.name} manifest ({type(exc).__name__})")
            continue
        for name in wanted:
            if light and name == "missing-confirmation":
                # Either device may report this failure, or both.
                stem = "pad-" + name if folder == args.pad else name
            elif light:
                if name.startswith("pad-") != (folder == args.pad):
                    continue
                stem = name
            else:
                stem = "full-" + name
            files[stem].extend((folder, filename) for filename in items.get(name, []))

    args.output.mkdir()
    for stem, matches in sorted(files.items()):
        if not matches and stem in {"missing-confirmation", "pad-missing-confirmation"}:
            continue
        if len(matches) != 1:
            errors.append(f"{stem} ({len(matches)})")
            continue
        folder, filename = matches[0]
        try:
            path = folder / filename
            if path.name != filename or path.is_symlink():
                raise ValueError
            image = path.read_bytes()
            if not image.startswith(b"\x89PNG\r\n\x1a\n"):
                raise ValueError
        except (OSError, ValueError, TypeError):
            errors.append(f"{stem} (unreadable)")
            continue
        (args.output / f"{stem}.png").write_bytes(image)
    if errors:
        sys.exit("error: expected one picture each for: " + ", ".join(errors))


if __name__ == "__main__":
    main()
