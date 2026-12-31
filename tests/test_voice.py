"""Owner voice: dictation through Whisper and replies read by xAI, key kept on the hub."""

import asyncio
import hashlib
import json
import logging
import os
import re
import time
import types

import httpx
import pytest
from fastapi.testclient import TestClient

from agent_swarm import server, service_credentials
from agent_swarm.routes import voice

PLANTED_KEY = "xai-PLANTED-test-key-0123456789abcdef"
MP3 = b"ID3\x04fake-mp3-bytes"


@pytest.fixture()
def upstream(monkeypatch):
    """Fake Whisper and xAI servers; records every request they get."""
    calls = []
    answers = {"whisper": httpx.Response(200, json={"text": " Ship it [BLANK_AUDIO] today. "}),
               "xai": httpx.Response(200, content=MP3, headers={"content-type": "audio/mpeg"})}

    def respond(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        if request.url.host == "api.x.ai":
            return answers["xai"]
        if request.url.path == "/":
            return httpx.Response(200, text="whisper")
        return answers["whisper"]

    transport = httpx.MockTransport(respond)
    client_type = httpx.AsyncClient
    monkeypatch.setattr(voice.httpx, "AsyncClient", lambda **kw: client_type(transport=transport, **kw))
    return {"calls": calls, "answers": answers}


@pytest.fixture()
def keyed(tmp_path, monkeypatch):
    path = tmp_path / "xai.key"
    path.write_text(PLANTED_KEY + "\n")
    path.chmod(0o600)
    monkeypatch.setenv("AGENT_SWARM_XAI_KEY_FILE", str(path))
    return path


def owner(app):
    return TestClient(app, client=("127.0.0.1", 40000))


def test_status_reports_what_is_set_up(hub, upstream, keyed):
    body = owner(hub).get("/voice").json()
    assert body["stt"] is True and body["tts"] is True
    assert body["default_voice"] == "eve" and "eve" in body["voices"]
    assert PLANTED_KEY not in json.dumps(body)


def test_status_without_key_or_whisper(hub, monkeypatch):
    def down(request):
        raise httpx.ConnectError("refused", request=request)

    client_type = httpx.AsyncClient
    monkeypatch.setattr(voice.httpx, "AsyncClient",
                        lambda **kw: client_type(transport=httpx.MockTransport(down), **kw))
    body = owner(hub).get("/voice").json()
    assert body["stt"] is False and body["tts"] is False


def test_transcribe_sends_audio_to_whisper_with_a_matching_name(hub, upstream):
    r = owner(hub).post("/voice/transcribe", content=b"\x00\x00ftypM4A fake",
                        headers={"content-type": "audio/mp4"})
    assert r.status_code == 200 and r.json() == {"text": "Ship it today."}
    sent = upstream["calls"][-1]
    assert str(sent.url) == voice.WHISPER_URL
    assert b'filename="speech.m4a"' in sent.content and b"ftypM4A fake" in sent.content


@pytest.mark.parametrize("content_type, fmt", [
    ("audio/webm;codecs=opus", ("webm", "audio/webm")), ("audio/ogg", ("ogg", "audio/ogg")),
    ("Audio/MP4; codecs=mp4a.40.2", ("m4a", "audio/mp4")), ("", ("webm", "audio/webm")),
    ("text/html", ("webm", "audio/webm")),
])
def test_format_follows_the_content_type(content_type, fmt):
    assert voice.audio_format(content_type) == fmt


def test_whisper_gets_the_canonical_type_not_the_clients(hub, upstream):
    r = owner(hub).post("/voice/transcribe", content=b"audio",
                        headers={"content-type": "audio/x-m4a; evil=1"})
    assert r.status_code == 200
    sent = upstream["calls"][-1].content
    assert b'Content-Type: audio/mp4\r\n' in sent and b"evil" not in sent
    owner(hub).post("/voice/transcribe", content=b"audio", headers={"content-type": "text/html"})
    sent = upstream["calls"][-1].content
    assert b'filename="speech.webm"' in sent and b"Content-Type: audio/webm\r\n" in sent
    assert b"text/html" not in sent


def test_transcribe_caps_the_bytes_read_not_the_declared_length(hub, upstream, monkeypatch):
    monkeypatch.setattr(voice, "MAX_AUDIO_BYTES", 1000)

    def chunks():  # A chunked body has no content-length to check.
        for _ in range(5):
            yield b"x" * 400

    r = owner(hub).post("/voice/transcribe", content=chunks(), headers={"content-type": "audio/webm"})
    assert r.status_code == 413
    r = owner(hub).post("/voice/transcribe", content=b"x" * 1001, headers={"content-type": "audio/webm"})
    assert r.status_code == 413
    assert upstream["calls"] == []
    assert owner(hub).post("/voice/transcribe", content=b"", headers={"content-type": "audio/webm"}).status_code == 422


def test_transcribe_logs_the_recording_not_the_words(hub, upstream, caplog):
    caplog.set_level(logging.INFO, logger="uvicorn.error")
    r = owner(hub).post("/voice/transcribe", content=b"x" * 25000, headers={
        "content-type": "audio/webm;codecs=opus", "x-recording-ms": "9840",
        "x-recording-chunks": "10", "x-recording-muted": "1"})
    assert r.status_code == 200
    lines = [rec.getMessage() for rec in caplog.records if rec.name == "uvicorn.error"]
    assert lines == ["transcribe: 25000 bytes audio/webm;codecs=opus, recorded 9840 ms in 10 chunks,"
                     " mic muted 1x, try ?; 14 characters back"]
    assert "Ship it" not in lines[0]
    # Missing or odd numbers show as "?"; the type is cut short and printable.
    caplog.clear()
    owner(hub).post("/voice/transcribe", content=b"audio", headers={
        "content-type": "audio/webm\x07" + "y" * 100, "x-recording-ms": "-5",
        })
    line = [rec.getMessage() for rec in caplog.records if rec.name == "uvicorn.error"][0]
    assert "recorded ? ms in ? chunks, mic muted ?x, try ?" in line and "\x07" not in line and "y" * 60 not in line


def test_transcribe_logs_an_upload_that_is_refused_or_ends_early(hub, upstream, caplog, monkeypatch):
    """The size so far and the time, never the content, so a lost recording can be explained."""
    caplog.set_level(logging.INFO, logger="uvicorn.error")
    monkeypatch.setattr(voice, "MAX_AUDIO_BYTES", 1000)

    def chunks(*parts):  # no content-length
        yield from parts

    def send(content):
        caplog.clear()
        r = owner(hub).post("/voice/transcribe", content=content, headers={"content-type": "audio/webm", "x-recording-try": "2"})
        (line,) = [rec.getMessage() for rec in caplog.records if rec.name == "uvicorn.error"]
        assert line.startswith("transcribe: ") and ", try 2; " in line and "secret" not in line
        return r.status_code, line

    status, line = send(chunks(b"secret" * 100, b"secret" * 100))
    assert status == 413 and "1200 bytes audio/webm" in line and re.search(r"upload ended early after \d+\.\d s \(HTTP 413\)", line)
    status, line = send(b"secret" * 200)
    assert status == 413 and line.endswith("not taken: too large (1200 bytes)")

    # A connection that breaks off after 300 bytes.
    real = voice._read_capped

    async def cut_off(stream, *rest):
        await real(stream, *rest)
        raise voice.ClientDisconnect

    monkeypatch.setattr(voice, "_read_capped", cut_off)
    status, line = send(chunks(b"x" * 300))
    assert status == 499 and "300 bytes" in line and "upload ended early" in line
    assert upstream["calls"] == []


@pytest.mark.parametrize("value, shown", [
    ("9840", "9840"), ("", "?"), ("-5", "?"), ("1e3", "?"), ("1234567890", "?"),
    ("\u00b2", "?"), ("\u0663", "?"),  # superscript two, Arabic-Indic three: isdigit() but not ASCII
])
def test_recording_numbers_are_plain_decimals(value, shown):
    request = types.SimpleNamespace(headers={"x-recording-ms": value})
    assert voice._header_number(request, "x-recording-ms") == shown


def test_transcribe_says_when_whisper_is_down(hub, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="uvicorn.error")
    def down(request):
        raise httpx.ConnectError("refused", request=request)

    client_type = httpx.AsyncClient
    monkeypatch.setattr(voice.httpx, "AsyncClient",
                        lambda **kw: client_type(transport=httpx.MockTransport(down), **kw))
    r = owner(hub).post("/voice/transcribe", content=b"audio", headers={"content-type": "audio/webm"})
    assert r.status_code == 503 and r.json()["detail"]["error"] == "speech to text is not running"
    assert any(rec.getMessage().endswith("; failed") for rec in caplog.records if rec.name == "uvicorn.error")


def test_speak_returns_mp3_from_xai(hub, upstream, keyed):
    r = owner(hub).post("/voice/speak", json={"text": "Tests pass.", "voice": "rex"})
    assert r.status_code == 200
    assert r.headers["content-type"] == "audio/mpeg" and r.content == MP3
    sent = upstream["calls"][-1]
    assert str(sent.url) == voice.XAI_TTS_URL
    assert sent.headers["authorization"] == f"Bearer {PLANTED_KEY}"
    body = json.loads(sent.content)
    assert body["text"] == "Tests pass." and body["voice_id"] == "rex"
    assert body["output_format"]["codec"] == "mp3"


def test_speak_prefers_the_environment_key(hub, upstream, keyed, monkeypatch):
    monkeypatch.setenv("XAI_API_KEY", "xai-from-env")
    owner(hub).post("/voice/speak", json={"text": "hi"})
    assert upstream["calls"][-1].headers["authorization"] == "Bearer xai-from-env"


def test_speak_limits(hub, upstream, keyed, monkeypatch):
    c = owner(hub)
    assert c.post("/voice/speak", json={"text": "x" * (voice.MAX_TEXT + 1)}).status_code == 422
    assert c.post("/voice/speak", json={"text": "hi", "voice": "../etc"}).status_code == 422
    assert c.post("/voice/speak", json={"text": "   "}).status_code == 422
    monkeypatch.setattr(voice, "MAX_SPEECH_BYTES", 4)
    assert c.post("/voice/speak", json={"text": "hi"}).status_code == 502


def test_speak_without_a_key(hub, upstream):
    r = owner(hub).post("/voice/speak", json={"text": "hi"})
    assert r.status_code == 503 and "no valid xAI key" in r.json()["detail"]["error"]
    assert upstream["calls"] == []


@pytest.mark.parametrize("answer", [
    # An error body that quotes the key, even past byte 300 after padding.
    httpx.Response(401, content=b" " * 295 + f"bad key {PLANTED_KEY}".encode()),
    httpx.Response(401, json={"error": f"Incorrect API key provided: {PLANTED_KEY}"}),
    # A 200 that is not audio, echoing the request back.
    httpx.Response(200, json={"authorization": f"Bearer {PLANTED_KEY}"}),
    # Audio that carries the key.
    httpx.Response(200, content=MP3 + PLANTED_KEY.encode(), headers={"content-type": "audio/mpeg"}),
    httpx.Response(200, content=PLANTED_KEY[:20].encode() + PLANTED_KEY[20:].encode(),
                   headers={"content-type": "audio/mpeg"}),
    # No audio at all.
    httpx.Response(200, content=b"", headers={"content-type": "audio/mpeg"}),
])
def test_the_key_never_leaves_the_hub(hub, upstream, keyed, caplog, answer):
    caplog.set_level(logging.DEBUG)
    upstream["answers"]["xai"] = answer
    c = owner(hub)
    failed = c.post("/voice/speak", json={"text": "hi"})
    assert failed.status_code == 502
    assert set(failed.json()["detail"]) == {"error"}
    bodies = [failed.text, c.get("/voice").text,
              c.post("/voice/transcribe", content=b"audio", headers={"content-type": "audio/webm"}).text]
    for text in bodies:
        assert PLANTED_KEY not in text and PLANTED_KEY[:12] not in text
    assert all(PLANTED_KEY not in record.getMessage() for record in caplog.records)


@pytest.mark.parametrize("content", [
    b"\xff\xfe-not-utf8-key", "xai-ключ-1234567".encode(), b"   \n\t ", b"xai-line-one\nxai-line-two",
    b"xai key with spaces", b"short", b"x" * (voice.MAX_KEY_BYTES + 1), b"xai-ctrl\x07-key-123",
])
def test_a_bad_key_file_means_no_key(hub, upstream, tmp_path, monkeypatch, content):
    path = tmp_path / "bad.key"
    path.write_bytes(content)
    monkeypatch.setenv("AGENT_SWARM_XAI_KEY_FILE", str(path))
    assert voice.read_key() is None
    c = owner(hub)
    assert c.get("/voice").json()["tts"] is False
    r = c.post("/voice/speak", json={"text": "hi"})
    assert r.status_code == 503 and "no valid xAI key" in r.json()["detail"]["error"]
    assert not [call for call in upstream["calls"] if call.url.host == "api.x.ai"]


def test_a_bad_environment_key_is_not_used(hub, upstream, keyed, monkeypatch):
    monkeypatch.setenv("XAI_API_KEY", "two\nlines-of-key")
    assert voice.read_key() is None
    assert owner(hub).get("/voice").json()["tts"] is False


def test_a_fifo_key_file_does_not_block(tmp_path, monkeypatch):
    fifo = tmp_path / "xai.key"
    os.mkfifo(fifo)
    monkeypatch.setenv("AGENT_SWARM_XAI_KEY_FILE", str(fifo))
    started = time.monotonic()
    assert voice.read_key() is None
    assert time.monotonic() - started < 1


def test_the_key_file_may_end_with_a_newline(keyed):
    assert voice.read_key() == PLANTED_KEY


def _service_token(hub):
    token = service_credentials.TOKEN_PREFIX + "a" * 43
    registered = owner(hub).post("/service-senders/litter-watch/token",
                                 json={"token_hash": hashlib.sha256(token.encode()).hexdigest()})
    assert registered.status_code == 200
    return token


@pytest.mark.parametrize("route", [("get", "/voice", {}),
                                   ("post", "/voice/speak", {"json": {"text": "hi"}}),
                                   ("post", "/voice/transcribe", {"content": b"audio"})])
def test_voice_is_owner_only(hub, upstream, keyed, route, monkeypatch, tmp_path):
    method, path, kw = route
    token = owner(hub).post("/nodes/macbook/token").json()["token"]
    node = TestClient(hub, client=("100.64.0.9", 40000), headers={"Authorization": f"Bearer {token}"})
    assert getattr(node, method)(path, **kw).status_code == 403
    nobody = TestClient(hub, client=("100.64.0.9", 40000))
    assert getattr(nobody, method)(path, **kw).status_code == 401
    service = TestClient(hub, client=("100.64.0.9", 40000),
                         headers={"Authorization": f"Bearer {_service_token(hub)}"})
    assert getattr(service, method)(path, **kw).status_code == 403
    # A proxied request from a login that is not the owner's.
    monkeypatch.setenv("AGENT_SWARM_OWNER_LOGINS", "owner@example.com")
    app = server.create_app(tmp_path / "other.sqlite", monitor=False)
    stranger = TestClient(app, client=("127.0.0.1", 40000),
                          headers={"Tailscale-User-Login": "stranger@example.com",
                                   "X-Forwarded-For": "100.87.6.39"})
    assert getattr(stranger, method)(path, **kw).status_code == 403
    assert upstream["calls"] == []


def test_http_client_logs_never_carry_the_key(hub, upstream, keyed, caplog):
    caplog.set_level(logging.DEBUG)
    upstream["answers"]["xai"] = httpx.Response(
        401, content=b"", extensions={"reason_phrase": f"Bad key {PLANTED_KEY}".encode()})
    assert owner(hub).post("/voice/speak", json={"text": "hi"}).status_code == 502
    upstream["answers"]["xai"] = httpx.Response(200, content=MP3, headers={
        "content-type": "audio/mpeg", "x-echo": f"Bearer {PLANTED_KEY}"})
    assert owner(hub).post("/voice/speak", json={"text": "hi"}).status_code == 200
    assert all(PLANTED_KEY not in record.getMessage() for record in caplog.records)
    # Other httpx use is still logged.
    import logging as _logging
    _logging.getLogger("httpx").info("ordinary request")
    assert any(r.getMessage() == "ordinary request" for r in caplog.records)


@pytest.mark.parametrize("answer", [
    httpx.Response(200, json=[]), httpx.Response(200, json={"text": 5}),
    httpx.Response(200, content=b"not json"), httpx.Response(500, json={"text": "x"}),
    httpx.Response(200, json={}), httpx.Response(200, json={"error": "no transcript"}),
    httpx.Response(200, json={"text": None}),
])
def test_odd_whisper_answers_are_502(hub, upstream, answer):
    upstream["answers"]["whisper"] = answer
    r = owner(hub).post("/voice/transcribe", content=b"audio", headers={"content-type": "audio/webm"})
    assert r.status_code == 502


@pytest.mark.parametrize("said", ["", "[BLANK_AUDIO]", "  ", "(beep)", " >> ", "-", ">> [BLANK_AUDIO]"])
def test_explicit_silence_is_an_empty_transcript(hub, upstream, said):
    upstream["answers"]["whisper"] = httpx.Response(200, json={"text": said})
    r = owner(hub).post("/voice/transcribe", content=b"audio", headers={"content-type": "audio/webm"})
    assert r.status_code == 200
    assert r.json() == {"text": ""}


@pytest.mark.parametrize("said, words", [
    (" >> Yeah, go ahead and start it.", "Yeah, go ahead and start it."),
    ("It was restarted\n >> Have the team look.\n", "It was restarted Have the team look."),
    ("Done.>>Next one.", "Done. Next one."),
    (">> >> Yes.", "Yes."),
    ("[BLANK_AUDIO] >> Yes.", "Yes."),
    ("- A good candidate", "A good candidate"),
    (">> - Yes.", "Yes."),
    ("(beep) Call me.", "Call me."),
    # Words, and marks that may be meant, stay.
    ("It is -5 outside - really.", "It is -5 outside - really."),
    ("-5 degrees", "-5 degrees"),
    ("- 5 degrees", "- 5 degrees"),
    ("If a > b, go (or stop).", "If a > b, go (or stop)."),
    ("It isn't [INAUDIBLE] going to change.", "It isn't [INAUDIBLE] going to change."),
])
def test_whispers_own_marks_are_not_words(hub, upstream, said, words):
    upstream["answers"]["whisper"] = httpx.Response(200, json={"text": said})
    r = owner(hub).post("/voice/transcribe", content=b"audio", headers={"content-type": "audio/webm"})
    assert r.json() == {"text": words}


def test_whisper_answers_are_bounded(hub, upstream, monkeypatch):
    monkeypatch.setattr(voice, "MAX_TRANSCRIPT_BYTES", 100)
    upstream["answers"]["whisper"] = httpx.Response(200, json={"text": "word " * 100})
    r = owner(hub).post("/voice/transcribe", content=b"audio", headers={"content-type": "audio/webm"})
    assert r.status_code == 502


def test_the_probe_reads_no_body(hub, monkeypatch):
    read = []

    async def endless():
        while True:
            read.append(1)
            yield b"x" * 65536

    def respond(request):
        return httpx.Response(200, content=endless())

    client_type = httpx.AsyncClient
    monkeypatch.setattr(voice.httpx, "AsyncClient",
                        lambda **kw: client_type(transport=httpx.MockTransport(respond), **kw))
    assert owner(hub).get("/voice").json()["stt"] is True
    assert len(read) <= 1


def _asgi(app, path, body_chunks, then_disconnect=True, headers=None):
    """Drive the app at the ASGI level, so a disconnect can be sent while the
    route works. Returns the response status and when it came."""
    messages = [{"type": "http.request", "body": chunk, "more_body": True} for chunk in body_chunks]
    messages.append({"type": "http.request", "body": b"", "more_body": False})
    sent = []

    async def receive():
        if messages:
            return messages.pop(0)
        if then_disconnect:
            return {"type": "http.disconnect"}
        await asyncio.Event().wait()

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
             "scheme": "http", "path": path, "raw_path": path.encode(), "query_string": b"",
             "root_path": "", "client": ("127.0.0.1", 40000), "server": ("127.0.0.1", 8765),
             "headers": [(b"host", b"127.0.0.1:8765"), *(headers or [(b"content-type", b"audio/webm")])]}
    return scope, receive, send, sent


def test_a_hang_up_cancels_transcription(hub, monkeypatch):
    started, cancelled = [], []

    async def slow(*args):
        started.append(1)
        try:
            await asyncio.sleep(30)
        except asyncio.CancelledError:
            cancelled.append(1)
            raise

    monkeypatch.setattr(voice, "_transcribe", slow)
    scope, receive, send, sent = _asgi(hub, "/voice/transcribe", [b"audio"])
    begun = time.monotonic()
    asyncio.run(asyncio.wait_for(hub(scope, receive, send), 10))
    assert time.monotonic() - begun < 5
    assert started == [1] and cancelled == [1]
    assert sent[0]["status"] == 499


def test_a_hang_up_cancels_speech(hub, keyed, monkeypatch):
    cancelled = []

    async def slow(*args):
        try:
            await asyncio.sleep(30)
        except asyncio.CancelledError:
            cancelled.append(1)
            raise

    monkeypatch.setattr(voice, "_speak", slow)
    scope, receive, send, sent = _asgi(hub, "/voice/speak", [b'{"text": "hi"}'],
                                       headers=[(b"content-type", b"application/json")])
    asyncio.run(asyncio.wait_for(hub(scope, receive, send), 10))
    assert cancelled == [1] and sent[0]["status"] == 499


def test_upstream_calls_have_a_total_deadline(hub, keyed, monkeypatch):
    async def slow(*args):
        await asyncio.sleep(30)

    monkeypatch.setattr(voice, "_transcribe", slow)
    monkeypatch.setattr(voice, "_speak", slow)
    monkeypatch.setattr(voice, "TRANSCRIBE_TIMEOUT", 0.2)
    monkeypatch.setattr(voice, "SPEAK_TIMEOUT", 0.2)
    c = owner(hub)
    assert c.post("/voice/transcribe", content=b"audio", headers={"content-type": "audio/webm"}).status_code == 504
    assert c.post("/voice/speak", json={"text": "hi"}).status_code == 504


def test_a_second_recording_is_refused_before_its_body_is_read(hub, monkeypatch):
    running = asyncio.Event
    state = {}

    async def held(*args):
        state["running"].set()
        await state["release"].wait()
        return "first"

    monkeypatch.setattr(voice, "_transcribe", held)
    read = []

    async def body():
        read.append(1)
        yield b"second"

    async def run():
        state["running"], state["release"] = running(), running()
        transport = httpx.ASGITransport(app=hub, client=("127.0.0.1", 40000))
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:8765") as c:
            first = asyncio.create_task(c.post("/voice/transcribe", content=b"first",
                                               headers={"content-type": "audio/webm"}))
            await asyncio.wait_for(state["running"].wait(), 5)
            second = await c.post("/voice/transcribe", content=body(),
                                  headers={"content-type": "audio/webm"})
            state["release"].set()
            return (await first), second

    first, second = asyncio.run(run())
    assert first.status_code == 200 and first.json() == {"text": "first"}
    assert second.status_code == 429
    assert read == []


def test_an_unresolvable_key_path_means_no_key(hub, upstream, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_XAI_KEY_FILE", "~no-such-user-for-voice-test/xai.key")
    c = owner(hub)
    assert c.get("/voice").json()["tts"] is False
    assert c.post("/voice/speak", json={"text": "hi"}).status_code == 503


def test_a_malformed_whisper_url_only_disables_dictation(hub, upstream, keyed, monkeypatch):
    monkeypatch.setenv("AGENT_SWARM_WHISPER_URL", "http://[::1/v1/audio/transcriptions")
    c = owner(hub)
    body = c.get("/voice").json()
    assert body["stt"] is False and body["tts"] is True
    r = c.post("/voice/transcribe", content=b"audio", headers={"content-type": "audio/webm"})
    assert r.status_code == 503
    assert c.post("/voice/speak", json={"text": "hi"}).status_code == 200
