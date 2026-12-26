"""Owner-only voice: dictation through a local Whisper server, agent replies
read aloud through xAI text to speech, and short spoken summaries of them
from the local LLM (spoken.py).

The xAI key stays on the hub. It is read from XAI_API_KEY, else from a key
file, on every request, and is never logged or returned: upstream error
bodies are dropped, and audio that contains the key is refused. Both
upstream URLs come from server config, never from the client. Every
upstream call has a total deadline, is cancelled when the client goes
away, and reads a bounded number of bytes.
"""

from __future__ import annotations

import asyncio
import contextlib
import contextvars
import json
import logging
import os
import re
import stat
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, Field, ValidationError
from starlette.requests import ClientDisconnect

from .. import spoken
from ..hub import Hub

WHISPER_URL = "http://127.0.0.1:8090/v1/audio/transcriptions"
XAI_TTS_URL = "https://api.x.ai/v1/tts"
KEY_FILE = Path.home() / ".config" / "litter-watch" / "xai.key"

MAX_AUDIO_BYTES = 10 * 1024 * 1024  # about two minutes of phone audio
MAX_SPEECH_BYTES = 8 * 1024 * 1024  # 5,000 characters at 64 kbps is under 3 MB
MAX_TRANSCRIPT_BYTES = 256 * 1024
MAX_KEY_BYTES = 512
MAX_TEXT = 5000
MAX_REPLY = 200_000  # characters; spoken.py refuses most of that itself
MAX_REPLY_BYTES = 1024 * 1024
PROBE_TIMEOUT = 1.0
UPLOAD_TIMEOUT = 60.0
REPLY_UPLOAD_TIMEOUT = 5.0
TRANSCRIBE_TIMEOUT = 60.0
SPEAK_TIMEOUT = 60.0
SPEAK_SLOTS = 2
VOICES = ("eve", "ara", "rex", "sal", "leo")
DEFAULT_VOICE = "eve"
# A key is one printable ASCII token: no spaces, newlines or control bytes.
KEY_RE = re.compile(r"[!-~]{8,256}")
# whisper-server --convert hands the file to ffmpeg, which goes by the name.
# The client's content type picks a (extension, canonical type) pair; the
# client's own string never reaches Whisper.
FORMATS = {
    "audio/webm": ("webm", "audio/webm"),
    "video/webm": ("webm", "audio/webm"),
    "audio/mp4": ("m4a", "audio/mp4"),
    "video/mp4": ("m4a", "audio/mp4"),
    "audio/x-m4a": ("m4a", "audio/mp4"),
    "audio/aac": ("aac", "audio/aac"),
    "audio/ogg": ("ogg", "audio/ogg"),
    "audio/mpeg": ("mp3", "audio/mpeg"),
    "audio/wav": ("wav", "audio/wav"),
    "audio/x-wav": ("wav", "audio/wav"),
}
DEFAULT_FORMAT = FORMATS["audio/webm"]
# What this Whisper writes that nobody said. Each was seen in its answers.
# "[INAUDIBLE]" stays: it says that words are missing there.
NON_SPEECH = ("[BLANK_AUDIO]", "[ Silence ]", "[silence]", "(beep)")
# As in subtitles, it marks a new speaker with ">>", or with a dash in front.
# Markdown would show those as a quote and as a list. A dash before a number
# may be a minus, so it stays.
NEW_SPEAKER = re.compile(r">{2,}")
FIRST_SPEAKER = re.compile(r"^(?:[-–—](?:\s+(?!\d)|$))+")


# The HTTP client libraries log request lines, response reason phrases and
# (at DEBUG) headers. An upstream reason phrase or header may quote the key,
# so their records are dropped while a voice call runs in this task.
_quiet = contextvars.ContextVar("voice_quiet_http_logs", default=False)
HTTP_LOGGERS = ("httpx", "httpcore", "httpcore.connection", "httpcore.http11",
                "httpcore.http2", "httpcore.proxy", "httpcore.socks")


class _QuietDuringVoice(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        return not _quiet.get()


_QUIET_FILTER = _QuietDuringVoice()
for _name in HTTP_LOGGERS:
    _logger = logging.getLogger(_name)
    if _QUIET_FILTER not in _logger.filters:
        _logger.addFilter(_QUIET_FILTER)


# One line per transcription in the hub's log: the upload's size and type
# and what the browser says about the recording (clock time, chunks, times
# the phone muted the mic), never the words. #1056 had only access lines,
# which could not tell a cut-short recording from a short press. App
# loggers print warnings only here, so this goes through uvicorn's logger.
server_log = logging.getLogger("uvicorn.error")


def _header_number(request: Request, name: str) -> str:
    value = request.headers.get(name, "")
    return value if value.isascii() and value.isdigit() and len(value) <= 9 else "?"


def recording_note(request: Request, size: int, outcome: str) -> str:
    kind = "".join(c for c in request.headers.get("content-type", "")[:60] if c.isprintable()) or "?"
    return (f"transcribe: {size} bytes {kind}, recorded {_header_number(request, 'x-recording-ms')} ms"
            f" in {_header_number(request, 'x-recording-chunks')} chunks,"
            f" mic muted {_header_number(request, 'x-recording-muted')}x, try {_header_number(request, 'x-recording-try')}; {outcome}")


def whisper_url() -> str:
    return os.environ.get("AGENT_SWARM_WHISPER_URL", "").strip() or WHISPER_URL


def key_file() -> Path | None:
    """The configured key file, or None when the path cannot be resolved
    (for example `~nosuchuser/key`)."""
    configured = os.environ.get("AGENT_SWARM_XAI_KEY_FILE", "").strip()
    if not configured:
        return KEY_FILE
    try:
        return Path(configured).expanduser()
    except (RuntimeError, OSError):
        return None


def _valid_key(raw: str) -> str | None:
    key = raw.strip()
    return key if KEY_RE.fullmatch(key) else None


def _read_key_file(path: Path | None) -> str | None:
    """The key from a small regular file, or None. Never blocks: a FIFO or
    device is refused after a non-blocking open."""
    if path is None:
        return None
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | getattr(os, "O_CLOEXEC", 0))
    except OSError:
        return None
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_KEY_BYTES:
            return None
        data = os.read(fd, MAX_KEY_BYTES + 1)
    except OSError:
        return None
    finally:
        os.close(fd)
    if len(data) > MAX_KEY_BYTES:
        return None
    try:
        return _valid_key(data.decode("ascii"))
    except UnicodeDecodeError:
        return None


def read_key() -> str | None:
    """A valid key from XAI_API_KEY, else from the key file. A set but
    invalid XAI_API_KEY counts as no key, so a mistake is not hidden."""
    env = os.environ.get("XAI_API_KEY", "")
    if env.strip():
        return _valid_key(env)
    return _read_key_file(key_file())


def audio_format(content_type: str) -> tuple[str, str]:
    return FORMATS.get(content_type.split(";")[0].strip().lower(), DEFAULT_FORMAT)


def _error(error: str, status: int = 503) -> HTTPException:
    return HTTPException(status_code=status, detail={"error": error})


async def _read_capped(stream, cap: int, error: str, status: int = 413) -> bytes:
    data = bytearray()
    async for chunk in stream:
        data.extend(chunk)
        if len(data) > cap:
            raise _error(error, status)
    return bytes(data)


async def _counted(stream, seen: list[int]):
    async for chunk in stream:
        seen[0] += len(chunk)
        yield chunk


async def _read_body(request: Request, cap: int, seconds: float, what: str, seen: list[int] | None = None) -> bytes:
    """The request's body, with a limit on its size and on the time it takes.
    `seen`, a list of one number, gets the bytes that came, also when it fails."""
    try:
        async with asyncio.timeout(seconds):
            return await _read_capped(_counted(request.stream(), seen if seen is not None else [0]), cap, f"{what} too large")
    except TimeoutError:
        raise _error(f"the {what} took too long to upload", 408) from None
    except ClientDisconnect:
        raise _error("the client went away", 499) from None


async def _disconnected(request: Request) -> None:
    """Return when the client hangs up. Called after the body is read, so the
    next ASGI message can only be the disconnect."""
    try:
        while (await request.receive())["type"] != "http.disconnect":
            pass
    except Exception:
        await asyncio.Event().wait()  # no signal: let the deadline decide


async def _until_done(request: Request, work, seconds: float, what: str):
    """Run `work` with a total deadline; cancel it if the client hangs up."""
    task = asyncio.ensure_future(work)
    watcher = asyncio.ensure_future(_disconnected(request))
    try:
        async with asyncio.timeout(seconds):
            await asyncio.wait({task, watcher}, return_when=asyncio.FIRST_COMPLETED)
    except TimeoutError:
        raise _error(f"{what} took too long", 504) from None
    finally:
        for pending in (task, watcher):
            if not pending.done():
                pending.cancel()
                with contextlib.suppress(BaseException):
                    await pending
    if task.done() and not task.cancelled():
        return task.result()
    raise _error("the client went away", 499)


async def _whisper_up() -> bool:
    try:
        parts = urlsplit(whisper_url())
        async with asyncio.timeout(PROBE_TIMEOUT):
            async with httpx.AsyncClient(trust_env=False, timeout=PROBE_TIMEOUT) as client:
                # Only the status matters; the body is never read.
                async with client.stream("GET", f"{parts.scheme}://{parts.netloc}/"):
                    return True
    except (httpx.HTTPError, httpx.InvalidURL, TimeoutError, ValueError):
        return False


def spoken_words(text: str) -> str:
    """Whisper's text on one line, without its own marks."""
    for marker in NON_SPEECH:
        text = text.replace(marker, " ")
    text = " ".join(NEW_SPEAKER.sub(" ", text).split())
    return FIRST_SPEAKER.sub("", text)


async def _transcribe(audio: bytes, name: str, mime: str) -> str:
    _quiet.set(True)  # this task only
    try:
        async with httpx.AsyncClient(trust_env=False, timeout=TRANSCRIBE_TIMEOUT) as client:
            request = client.build_request(
                "POST", whisper_url(),
                data={"model": "whisper-1", "response_format": "json"},
                files={"file": (name, audio, mime)},
            )
            response = await client.send(request, stream=True)
            try:
                if response.status_code != 200:
                    raise _error(f"speech to text failed (HTTP {response.status_code})", 502)
                raw = await _read_capped(response.aiter_bytes(), MAX_TRANSCRIPT_BYTES,
                                         "speech to text sent too much", 502)
            finally:
                await response.aclose()
    except (httpx.HTTPError, httpx.InvalidURL, ValueError):
        raise _error("speech to text is not running") from None
    try:
        body = json.loads(raw)
    except ValueError:
        body = None
    # Only a present string is an answer: "" is real silence, which is not tried
    # again, so a missing field must never pass for it.
    if not isinstance(body, dict) or not isinstance(body.get("text"), str):
        raise _error("speech to text sent an unreadable answer", 502)
    return spoken_words(body["text"])


async def _speak(text: str, voice: str, key: str) -> bytes:
    body = {"text": text, "voice_id": voice, "language": "en",
            "output_format": {"codec": "mp3", "sample_rate": 24000, "bit_rate": 64000}}
    _quiet.set(True)  # this task only
    try:
        async with httpx.AsyncClient(trust_env=False, timeout=SPEAK_TIMEOUT) as client:
            async with client.stream("POST", XAI_TTS_URL, json=body,
                                     headers={"Authorization": f"Bearer {key}"}) as response:
                # The error body is never read: it may quote the key.
                if response.status_code != 200:
                    raise _error(f"text to speech failed (HTTP {response.status_code})", 502)
                kind = response.headers.get("content-type", "").split(";")[0].strip().lower()
                if kind != "audio/mpeg":
                    raise _error("text to speech sent something other than audio", 502)
                audio = await _read_capped(response.aiter_bytes(), MAX_SPEECH_BYTES,
                                           "text to speech sent too much", 502)
    except (httpx.HTTPError, httpx.InvalidURL) as exc:
        raise _error(f"text to speech is unreachable ({type(exc).__name__})", 502) from None
    if not audio:
        raise _error("text to speech sent no audio", 502)
    if key.encode() in audio:
        raise _error("text to speech sent something other than audio", 502)
    return audio


async def _summarize(text: str) -> str:
    _quiet.set(True)  # this task only
    return await spoken.summarize(text)


class SummaryReq(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_REPLY)


class SpeakReq(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT)
    voice: str = DEFAULT_VOICE


def register_routes(app: FastAPI, hub: Hub) -> None:
    # One transcription at a time: the Whisper server is shared and on the
    # GPU. A second one is refused before its body is read, so waiting
    # requests cannot pile up recordings in memory.
    whisper_turn = asyncio.Lock()
    speak_slots = asyncio.Semaphore(SPEAK_SLOTS)
    # The LLM has one slot, so a second summary here would only wait.
    summary_turn = asyncio.Lock()

    @app.get("/voice")
    async def voice_status(_: None = Depends(hub.require_owner)):
        stt, key = await asyncio.gather(_whisper_up(), asyncio.to_thread(read_key))
        return {"stt": stt, "tts": key is not None,
                "voices": list(VOICES), "default_voice": DEFAULT_VOICE,
                "max_text": MAX_TEXT, "max_audio_bytes": MAX_AUDIO_BYTES}

    @app.post("/voice/transcribe")
    async def voice_transcribe(request: Request, _: None = Depends(hub.require_owner)):
        declared = request.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > MAX_AUDIO_BYTES:
            server_log.info("%s", recording_note(request, 0, f"not taken: too large ({int(declared)} bytes)"))
            raise _error("recording too large", 413)
        if whisper_turn.locked():
            server_log.info("%s", recording_note(request, 0, "not taken: another one is being transcribed"))
            raise _error("another recording is being transcribed; try again in a moment", 429)
        async with whisper_turn:
            began, seen = time.monotonic(), [0]
            try:
                audio = await _read_body(request, MAX_AUDIO_BYTES, UPLOAD_TIMEOUT, "recording", seen)
            except HTTPException as exc:
                server_log.info("%s", recording_note(
                    request, seen[0], f"upload ended early after {time.monotonic() - began:.1f} s (HTTP {exc.status_code})"))
                raise
            if not audio:
                raise _error("empty recording", 422)
            ext, mime = audio_format(request.headers.get("content-type", ""))
            outcome = "failed"
            try:
                text = await _until_done(request, _transcribe(audio, f"speech.{ext}", mime),
                                         TRANSCRIBE_TIMEOUT, "speech to text")
                outcome = f"{len(text)} characters back"
            finally:
                server_log.info("%s", recording_note(request, len(audio), outcome))
        return {"text": text}

    @app.post("/voice/summary")
    async def voice_summary(request: Request, _: None = Depends(hub.require_owner)):
        """A short spoken version of a reply: {summary, reason}. The summary
        is null, and the reason says why, when the reply should be read in
        full. That is an ordinary answer, not an error."""
        # As for any JSON route: a page on another site cannot send this type.
        if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
            raise _error("send JSON", 415)
        try:
            req = SummaryReq.model_validate_json(
                await _read_body(request, MAX_REPLY_BYTES, REPLY_UPLOAD_TIMEOUT, "reply"))
        except ValidationError:
            raise _error("send {text}, 1 to 200,000 characters", 422) from None
        began, summary, reason = time.monotonic(), None, "client went away"
        try:
            if summary_turn.locked():
                reason = "busy"
            else:
                async with summary_turn:
                    try:
                        summary = await _until_done(request, _summarize(req.text),
                                                    spoken.SUMMARY_TIMEOUT + 1, "the summary")
                        reason = None
                    except spoken.Unavailable as exc:
                        reason = str(exc)
        finally:
            server_log.info("summary: %d characters in, %d out, %d ms; %s", len(req.text),
                            len(summary or ""), (time.monotonic() - began) * 1000, reason or "ok")
        return {"summary": summary, "reason": reason}

    @app.post("/voice/speak")
    async def voice_speak(req: SpeakReq, request: Request, _: None = Depends(hub.require_owner)):
        if req.voice not in VOICES:
            raise _error("unknown voice", 422)
        if not req.text.strip():
            raise _error("nothing to read", 422)
        key = await asyncio.to_thread(read_key)
        if not key:
            raise _error("text to speech is not set up: no valid xAI key on the hub")
        if speak_slots.locked():
            raise _error("already reading other messages; try again in a moment", 429)
        async with speak_slots:
            audio = await _until_done(request, _speak(req.text, req.voice, key),
                                      SPEAK_TIMEOUT, "text to speech")
        return Response(audio, media_type="audio/mpeg", headers={"cache-control": "no-store"})
