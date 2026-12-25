"""Isolate pytest from the user's tmux, including programs started by a test."""

import fcntl
import itertools
import os
import shlex
import shutil
import stat
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path

import pytest


REAL_TMUX = shutil.which("tmux")
_POPEN_INIT = subprocess.Popen.__init__


# A late child can outlive both wrappers. tmux silently falls back to /tmp
# if TMUX_TMPDIR has disappeared. Keep a final refusal on PATH and keep the
# socket roots themselves. Even an absolute tmux inside a shell (which skips
# logging) then finds no default server. This protects inherited environments,
# not a program deliberately resetting its environment or using an absolute -S.
def _fallback() -> Path:
    base = Path(f"/tmp/bz-guard-{os.getuid()}")
    base.mkdir(mode=0o700, exist_ok=True)
    info = base.lstat()
    if info.st_uid != os.getuid() or info.st_mode != (stat.S_IFDIR | 0o700):
        raise RuntimeError(f"unsafe tmux guard directory: {base}")
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        guard = Path(tmp) / "tmux"
        guard.write_text('#!/bin/sh\necho "blocked late test tmux: $1" >&2\nexit 97\n')
        guard.chmod(0o700)
        guard.replace(base / "tmux")
    return base


_FALLBACK = _fallback()


@contextmanager
def short_root():
    # Reuse one short socket directory per concurrent fixture. A dead server
    # can leave a socket behind. Remove those sockets, never the root.
    for number in itertools.count():
        sockets = _FALLBACK / str(number)
        sockets.mkdir(mode=0o700, exist_ok=True)
        with (_FALLBACK / f"{number}.lock").open("a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                continue
            if any(sockets.iterdir()):  # a crashed test may have left a server
                continue
            with tempfile.TemporaryDirectory(dir=_FALLBACK) as tmp:
                try:
                    yield Path(tmp), sockets
                finally:
                    folder = sockets / f"tmux-{os.getuid()}"
                    if folder.is_dir() and not folder.is_symlink():
                        folder.rename(Path(tmp) / "old-sockets")
            return


def isolate(dirs: tuple[Path, Path], patch: pytest.MonkeyPatch) -> Path:
    root, sockets = dirs
    patch.delenv("TMUX", raising=False)
    patch.delenv("TMUX_PANE", raising=False)
    patch.setenv("TMUX_TMPDIR", str(sockets))

    # A subprocess can swallow a non-zero exit status. Leave a record for
    # teardown too. Never pass through -S, a second selector or a config file.
    refused = root / "refused"
    guard = root / "tmux"
    guard.write_text(f"""#!/bin/sh
unset TMUX TMUX_PANE
export TMUX_TMPDIR={shlex.quote(str(sockets))}
case "$2" in
    ''|default|*[!a-zA-Z0-9_-]*) ;;
    *) if [ "$1" = -L ] && [ "$3" = -f ] && [ "$4" = /dev/null ]; then
           case "$5" in
               ''|-*) ;;
               *) exec {shlex.quote(REAL_TMUX or '/nonexistent/tmux')} "$@" ;;
           esac
       fi ;;
esac
echo "blocked test tmux: $1" >> {shlex.quote(str(refused))}
echo "blocked test tmux: $1" >&2
exit 97
""")
    guard.chmod(0o700)
    prefix = f"{root}{os.pathsep}{_FALLBACK}{os.pathsep}"
    if REAL_TMUX:
        patch.setenv("PATH", prefix + os.environ["PATH"])

    # Also cover direct calls by absolute path, or with an explicit PATH.
    # Lower than subprocess.run so tests can fake run, or insert -L, first.
    def checked(self, args, *pos, **kwargs):
        # Even a child with an explicit, stripped environment (including
        # a shell with a system-only PATH) needs the private socket root.
        if kwargs.get("env") is not None:
            env = kwargs["env"] = dict(kwargs["env"], TMUX_TMPDIR=str(sockets))
            # Codex launch tests model a pane on this private server.
            socket = env.get("TMUX", "").split(",", 1)[0]
            if os.path.dirname(socket) != f"{sockets}/tmux-{os.getuid()}":
                env.pop("TMUX", None)
                env.pop("TMUX_PANE", None)
            if REAL_TMUX and prefix not in env.get("PATH", ""):
                env["PATH"] = prefix + env.get("PATH", os.defpath)
        command = args[0] if isinstance(args, (tuple, list)) else args
        if os.path.basename(os.fsdecode(kwargs.get("executable") or command)) == "tmux":
            kwargs["executable"] = str(guard)
        _POPEN_INIT(self, args, *pos, **kwargs)

    patch.setattr(subprocess.Popen, "__init__", checked)
    return refused


def check(refused: Path):
    # Some tests monkeypatch Path methods until after fixture teardown.
    if os.path.exists(refused):
        with open(refused) as log:
            pytest.fail(f"unexpected tmux call (fake it or use a private -L server): {log.read(500)}")
