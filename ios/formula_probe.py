"""One fixed sample, with a separate set of pictures and failure evidence per run."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from failures import export
from pictures import attachments

root, n = Path(sys.argv[1]), sys.argv[2]
source = root / f"raw-{n}"
output = root / "formula-probe"
output.mkdir(exist_ok=True)
summary = json.loads((root / f"summary-{n}.json").read_text())
export("Buzz", f"phone-{n}", summary, source, output)
images = attachments(source, "buzz-")
names = ("math", "light-math", "large-math")
if n == "probe":
    names = ("probe-a-late-first-look", "probe-b1-start", "probe-b2-moved-a-little",
             "probe-b3-at-the-end-again", "probe-b4-opened-again")
for name in names:
    files = images.get(name, [])
    if len(files) != 1:
        print(f"Missing or repeated picture {n} {name}")
        continue
    path = source / files[0]
    if path.name != files[0] or path.is_symlink() or not path.is_file():
        sys.exit("Invalid picture path")
    data = path.read_bytes()
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        sys.exit("Invalid picture")
    (output / f"{n}-{name}.png").write_bytes(data)
if summary["passedTests"] != (3 if n == "probe" else 1) or summary["failedTests"]:
    sys.exit(f"Formula run {n} did not pass")
