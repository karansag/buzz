"""Files attached to messages and tasks, stored by content hash.

Delivery into a tmux pane is text-only, so an agent receives an attachment as
an absolute file path it can open with its own file-reading tool. The file
type is decided by sniffing the bytes, never by the client's claimed type, and
raster images are shown inline; all other files are forced downloads.
"""

from __future__ import annotations

import hashlib
import io
import os
import re
import stat
import threading
import time
import warnings
from pathlib import Path

MAX_BYTES = 10 * 1024 * 1024
MAX_PER_MESSAGE = 10

DAY = 24 * 60 * 60
# An upload no message refers to yet is a draft; give it this long to be sent.
ORPHAN_GRACE = DAY
DEFAULT_RETENTION_DAYS = 30.0

MEDIA_TYPES = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "gif": "image/gif",
    "webp": "image/webp",
}

# Thumbnails: the longest side, in pixels. Message images show at most
# 320x180 CSS pixels, so this stays sharp on 2x screens.
THUMB_SIZE = 640
THUMB_QUALITY = 80
THUMB_DIR = ".thumbs"
# Images with more pixels than this are not decoded (a small PNG can claim
# billions): their preview is the original file. 30 MP holds a 5K screenshot.
MAX_THUMB_PIXELS = 30_000_000
# The thumbnail cache is pruned, oldest first, down to this size.
THUMB_CACHE_BYTES = 128 * 1024 * 1024
# A cached thumbnail bigger than this is not one of ours.
MAX_THUMB_BYTES = 2 * 1024 * 1024
# One decode at a time in the process, held by the worker thread itself: a
# request cancelled mid-decode cannot let another decode start alongside.
_decoding = threading.Lock()
# The cache's own files: thumbnails, "the original is the preview" markers,
# and writes in progress. Nothing else in the folder is ever touched.
_THUMB_FILE = re.compile(r"^(?P<hash>[0-9a-f]{64})-\d+\.(?:webp|none)$")
_THUMB_PART = re.compile(r"^\.(?P<hash>[0-9a-f]{64})-\d+\.(?:webp|none)\.\d+\.\d+\.part$")

_NAME = re.compile(r"^[0-9a-f]{64}\.(?:png|jpg|gif|webp|file\.[A-Za-z0-9][A-Za-z0-9._-]{0,119})$")


def sniff(data: bytes) -> str | None:
    """File extension for a supported image, from its leading bytes."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def save(root: Path, data: bytes, filename: str | None = None) -> str:
    """Store bytes. Non-image uploads require a filename and are downloads."""
    if not data:
        raise ValueError("empty upload")
    if len(data) > MAX_BYTES:
        raise ValueError(f"file larger than {MAX_BYTES // (1024 * 1024)} MB")
    ext = sniff(data)
    if ext is None:
        if not filename:
            raise ValueError("not a PNG, JPEG, GIF, or WebP image; provide a filename for other files")
        safe = re.sub(r"[^A-Za-z0-9._-]+", "_", filename.replace("\\", "/").rsplit("/", 1)[-1])
        safe = safe.lstrip("._-")[:120] or "attachment"
        ext = f"file.{safe}"
    name = f"{hashlib.sha256(data).hexdigest()}.{ext}"
    root.mkdir(parents=True, exist_ok=True)
    path = root / name
    if path.exists():
        # Re-pasting an old image restarts its orphan grace period.
        os.utime(path)
    else:
        tmp = root / f".{name}.{os.getpid()}.{time.monotonic_ns()}.part"
        tmp.write_bytes(data)
        tmp.replace(path)
    return name


def resolve(root: Path, name: str) -> Path | None:
    """Path of a stored attachment, or None if the name is malformed or unknown."""
    if not _NAME.match(name):
        return None
    path = root / name
    return path if _regular(path) else None


def _regular(path: Path) -> bool:
    """A regular file itself, not a link to one."""
    try:
        return stat.S_ISREG(path.lstat().st_mode)
    except OSError:
        return False


def is_image(name: str) -> bool:
    return bool(_NAME.fullmatch(name)) and ".file." not in name


def download_name(name: str) -> str:
    return name.split(".file.", 1)[-1] if ".file." in name else name


def media_type(name: str) -> str:
    return MEDIA_TYPES[name.rsplit(".", 1)[1]] if is_image(name) else "application/octet-stream"


def _thumb_paths(root: Path, name: str) -> tuple[Path, Path]:
    """(thumbnail, marker that the original is its own preview) for a name."""
    stem = f"{name.split('.', 1)[0]}-{THUMB_SIZE}"
    folder = root / THUMB_DIR
    return folder / f"{stem}.webp", folder / f"{stem}.none"


def _cache_folder(root: Path, create: bool) -> Path | None:
    """The thumbnail folder, if it is a real directory (never a link)."""
    folder = root / THUMB_DIR
    try:
        mode = folder.lstat().st_mode
    except FileNotFoundError:
        if not create:
            return None
        try:
            folder.mkdir()
        except FileExistsError:
            pass
        except OSError:
            return None
        return _cache_folder(root, create=False)
    except OSError:
        return None
    return folder if stat.S_ISDIR(mode) else None


def _read_cached(path: Path) -> bytes | None:
    """A cached thumbnail's bytes, read through one descriptor that never
    follows a link; None unless it is a non-empty regular file of sane size."""
    try:
        # Non-blocking: a planted FIFO must not wait for a writer.
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return None
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= MAX_THUMB_BYTES:
            return None
        with os.fdopen(fd, "rb", closefd=False) as f:
            data = f.read(MAX_THUMB_BYTES + 1)
        return data if 0 < len(data) <= MAX_THUMB_BYTES and _whole_webp(data) else None
    except OSError:
        return None
    finally:
        os.close(fd)


def _whole_webp(data: bytes) -> bool:
    """A complete WebP: RIFF framing whose length is the file's, and a
    readable canvas size. A cut-short write is not served for a year."""
    return (len(data) >= 30 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
            and int.from_bytes(data[4:8], "little") + 8 == len(data)
            and webp_size(data[:30]) is not None)


def _write_cached(target: Path, data: bytes) -> None:
    """Write a cache file whole (temp file, then rename); errors are ignored."""
    tmp = target.parent / f".{target.name}.{os.getpid()}.{time.monotonic_ns()}.part"
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.replace(tmp, target)
    except OSError:
        tmp.unlink(missing_ok=True)


# cached_thumbnail's answer when the cache has nothing yet.
MISS = "miss"


def cached_thumbnail(root: Path, name: str) -> bytes | None | str:
    """The cached preview of an attachment, without decoding anything.

    Bytes: a small WebP. None: the original is the preview (not a PNG,
    JPEG or WebP still image, already small, too many pixels to decode
    safely, unreadable, a thumbnail would not be meaningfully smaller, or
    there is no usable cache folder). MISS: make_thumbnail has not run yet.
    """
    source = resolve(root, name)
    if source is None or not is_image(name) or name.endswith(".gif"):
        return None
    if _cache_folder(root, create=False) is None and (root / THUMB_DIR).exists():
        return None  # something else holds the folder's name
    thumb, none = _thumb_paths(root, name)
    data = _read_cached(thumb)
    if data is not None:
        return data
    return None if _regular(none) else MISS


def make_thumbnail(root: Path, name: str) -> bytes | None:
    """Decode an image once and cache the answer (cached_thumbnail's meaning).
    The caller runs one at a time, which bounds decode memory."""
    source = resolve(root, name)
    if source is None or _cache_folder(root, create=True) is None:
        return None
    thumb, none = _thumb_paths(root, name)
    with _decoding:
        # Again under the lock: a decode that outlived its request may have
        # made it already.
        if (found := cached_thumbnail(root, name)) != MISS:
            return found
        data = _make_thumbnail(source)
        _write_cached(thumb if data is not None else none, data or b"")
        return data


def webp_size(header: bytes) -> tuple[int, int] | None:
    """A WebP's canvas size from its first 30 bytes, or None if unreadable.

    Pillow allocates an animated WebP's whole canvas inside Image.open, so
    the size has to be known before Pillow sees the file.
    """
    if len(header) < 30 or header[:4] != b"RIFF" or header[8:12] != b"WEBP":
        return None
    kind = header[12:16]
    if kind == b"VP8 " and header[23:26] == b"\x9d\x01\x2a":
        return (int.from_bytes(header[26:28], "little") & 0x3FFF,
                int.from_bytes(header[28:30], "little") & 0x3FFF)
    if kind == b"VP8L" and header[20] == 0x2F:
        bits = int.from_bytes(header[21:25], "little")
        return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
    if kind == b"VP8X":
        return (int.from_bytes(header[24:27], "little") + 1,
                int.from_bytes(header[27:30], "little") + 1)
    return None


def _make_thumbnail(source: Path) -> bytes | None:
    from PIL import Image, ImageOps

    if source.name.endswith(".webp"):
        with source.open("rb") as f:
            size = webp_size(f.read(30))
        if size is None or size[0] * size[1] > MAX_THUMB_PIXELS:
            return None
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            # Opening reads only the header; nothing is decoded yet.
            with Image.open(source, formats=["PNG", "JPEG", "WEBP"]) as image:
                width, height = image.size
                if width * height > MAX_THUMB_PIXELS or max(width, height) <= THUMB_SIZE:
                    return None
                if getattr(image, "is_animated", False):
                    return None  # a still would lose the motion
                # Transparency in any form (an alpha channel, or a PNG tRNS
                # colour on an RGB, L or palette image) becomes an alpha
                # channel before resizing, so it survives.
                if image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info:
                    image = image.convert("RGBA")
                else:
                    # JPEG decodes straight at a fraction of its size.
                    image.draft("RGB", (THUMB_SIZE, THUMB_SIZE))
                image.thumbnail((THUMB_SIZE, THUMB_SIZE), Image.Resampling.LANCZOS)
                image = ImageOps.exif_transpose(image)
                if image.mode != "RGBA":
                    image = image.convert("RGB")
                out = io.BytesIO()
                image.save(out, "WEBP", quality=THUMB_QUALITY, method=4)
    except (OSError, ValueError, SyntaxError, MemoryError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        return None
    data = out.getvalue()
    return data if len(data) < source.stat().st_size * 0.8 else None


def sweep_thumbnails(root: Path, now: float, cap: int = THUMB_CACHE_BYTES) -> list[str]:
    """Drop thumbnails whose original is gone, then the oldest past `cap`.
    Interrupted writes go after an hour. Only the cache's own regular files
    are ever removed; links and other names are left alone."""
    folder = _cache_folder(root, create=False)
    if folder is None:
        return []
    originals = {name.split(".", 1)[0] for name in os.listdir(root)
                 if _NAME.match(name) and _regular(root / name)}
    removed, kept = [], []
    for name in os.listdir(folder):
        own = _THUMB_FILE.match(name) or _THUMB_PART.match(name)
        if not own:
            continue
        path = folder / name
        try:
            info = path.lstat()
        except FileNotFoundError:
            continue
        if not stat.S_ISREG(info.st_mode):
            continue
        writing = name.startswith(".")
        if writing:
            gone = now - info.st_mtime > 3600
        else:
            gone = own["hash"] not in originals
        if gone:
            path.unlink(missing_ok=True)
            removed.append(name)
        elif not writing:  # a write in progress is never evicted for room
            kept.append((info.st_mtime, info.st_size, path))
    total = sum(size for _, size, _ in kept)
    for _, size, path in sorted(kept, key=lambda k: k[0]):
        if total <= cap:
            break
        path.unlink(missing_ok=True)
        removed.append(path.name)
        total -= size
    return removed


def sweep(
    root: Path,
    last_used: dict[str, float],
    now: float,
    retention: float | None,
    orphan_grace: float = ORPHAN_GRACE,
) -> list[str]:
    """Delete attachments nobody needs any more; return the names removed.

    `last_used` maps each name to the time of the newest message carrying it.
    A file no message refers to is an abandoned draft upload and goes once it
    is older than `orphan_grace`. A referenced file goes once its newest
    message is older than `retention` seconds; None keeps those forever.
    Interrupted uploads (`.part` files) are cleared after the grace period.
    """
    if not root.is_dir():
        return []
    removed = []
    for path in root.iterdir():
        name = path.name
        try:
            if name.startswith(".") and name.endswith(".part"):
                if now - path.stat().st_mtime > orphan_grace:
                    path.unlink()
                continue
            if not _NAME.match(name):
                continue  # not ours; leave it alone
            used = last_used.get(name)
            if used is None:
                expired = now - path.stat().st_mtime > orphan_grace
            else:
                expired = retention is not None and now - used > retention
            if expired:
                path.unlink()
                removed.append(name)
        except FileNotFoundError:
            continue  # removed concurrently
    return removed
