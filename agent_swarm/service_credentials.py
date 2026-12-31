"""Names and local credentials for the send-only service principal."""

import os
import re
import secrets
import stat
import tempfile
import unicodedata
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


def is_service(handle: str) -> bool:
    return handle.startswith(HANDLE_PREFIX)


def _hidden(char: str) -> bool:
    """A character that ends a paste, or that an agent reads and the owner
    does not see in the chat. Two joiners are part of some scripts and emoji."""
    return (unicodedata.category(char) in ("Cc", "Cf", "Cs") and char not in "\n\r\t\u200c\u200d"
            or "\U000e0000" <= char <= "\U000e0fff")


def check_for_agent(content: str, context: str | None) -> None:
    """Refuse text that could pass for more than a service's message once it
    is typed, or that the owner cannot see: brackets or a line
    break in the context can end the header (tmux.format_message)."""
    if any(map(_hidden, content)):
        raise ValueError("message text for a queen may contain no control characters or invisible characters")
    if not content.strip("\u200c\u200d \n\r\t"):
        raise ValueError("message text must be nonempty")
    if context is not None and not re.fullmatch(r"[\w .,:;/#()+'&-]{1,80}", context):
        raise ValueError("context for a queen is one line of up to 80 letters, digits, spaces and . , : ; / # ( ) + ' & -")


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
