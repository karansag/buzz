"""Does a machine's node run the same code as the hub?

A node hashes the files of this package that it has loaded, once at its start,
and says so in its hello. The hub compares each with its own copy. Files that a
node does not load (the page, the hub's routes, docs, tests, the CLI) are not in
its list, so a change to them does not make it out of date.
"""

from __future__ import annotations

import hashlib
import sys
import time
from pathlib import Path

PACKAGE = Path(__file__).parent


def _hashes(paths) -> dict[str, str]:
    """A short sha256 per file, by its path in the package."""
    found = {}
    for path in paths:
        try:
            found[path.relative_to(PACKAGE).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()[:16]
        except OSError:
            continue  # being replaced
    return found


def loaded() -> dict[str, str]:
    """The files of this package that this process has loaded, as they are on
    disk now: call it at the start, before an update can change them."""
    files = (getattr(m, "__file__", None) for name, m in list(sys.modules.items())
             if name.split(".")[0] == __name__.split(".")[0])
    return _hashes(sorted({Path(f) for f in files if f and f.endswith(".py")}))


def reported(code) -> dict[str, str] | None:
    """What a node's hello says it runs, or None when it does not say."""
    ok = isinstance(code, dict) and code and all(isinstance(x, str) for pair in code.items() for x in pair)
    return code if ok else None


class HubCode:
    """The package as it was when this hub started."""

    # How long a look at the files on disk holds.
    LOOK_S = 10.0

    def __init__(self):
        self._disk = self._own = _hashes(PACKAGE.rglob("*.py"))
        self._looked = time.monotonic()

    def outdated(self, code: dict[str, str] | None) -> bool:
        """Whether a node that runs `code` has another version than this hub.

        A node can be updated before the hub restarts. It then has the newer
        files that are on the hub's disk, and it is the hub that is behind."""
        if not code:
            return True
        if code.items() <= self._own.items():
            return False
        if time.monotonic() - self._looked >= self.LOOK_S:
            self._disk, self._looked = _hashes(PACKAGE.rglob("*.py")), time.monotonic()
        return not code.items() <= self._disk.items()
