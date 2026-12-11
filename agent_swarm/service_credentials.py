"""Names and local credentials for the send-only service principal."""

import os
import re
import secrets
import stat
import tempfile
from pathlib import Path

from . import config

TOKEN_PREFIX = "buzzsvc_"
TOKEN_PATTERN = TOKEN_PREFIX + r"[A-Za-z0-9_-]{43}"
NAME_PATTERN = r"[a-z0-9][a-z0-9-]{0,47}"
HANDLE_PREFIX = "svc:"
DELIVERY_PATH = "/service-senders/deliver"


def validate_name(name: str) -> None:
    if not re.fullmatch(NAME_PATTERN, name):
        raise ValueError("invalid service name (use lowercase letters, digits and hyphens)")


def token_path(name: str) -> Path:
    validate_name(name)
    return config.config_path().parent / "service-tokens" / f"{name}.token"


def read_token(path: Path) -> str:
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) != 0o600 or info.st_uid != os.getuid():
            raise ValueError("service token file must be a regular file owned by the current user with mode 0600")
        token = stream.read(128).decode("ascii").rstrip("\n")
    if not re.fullmatch(TOKEN_PATTERN, token):
        raise ValueError("invalid service token file")
    return token


def create_token(path: Path) -> str:
    """Reuse a credential on retry and publish new files without overwriting one."""
    try:
        return read_token(path)
    except FileNotFoundError:
        pass
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    token = TOKEN_PREFIX + secrets.token_urlsafe(32)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent) as temporary:
        temporary.write(token + "\n")
        temporary.flush()
        os.fsync(temporary.fileno())
        try:
            os.link(temporary.name, path)
        except FileExistsError:
            return read_token(path)
    return token
