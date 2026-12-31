"""Thumbnails of image attachments: small previews, the original on tap."""

import asyncio
import io
import os
import struct
import threading
import time
import zlib
from concurrent.futures import ThreadPoolExecutor

import anyio
import httpx
import pytest
from PIL import Image

from agent_swarm import attachments


def encode(image: Image.Image, fmt: str, **kw) -> bytes:
    out = io.BytesIO()
    image.save(out, fmt, **kw)
    return out.getvalue()


def screenshot(width=1600, height=1000, mode="RGB") -> Image.Image:
    """Something with detail, like a screenshot, so it does not compress to nothing."""
    image = Image.effect_noise((width, height), 64).convert(mode)
    return image


def upload(client, data: bytes, **headers):
    r = client.post("/attachments", content=data, headers={"content-type": "application/octet-stream", **headers})
    assert r.status_code == 200, r.text
    return r.json()["name"]


def root(client):
    return client.app.state.hub.attachments_root


def thumb(client, name, **kw):
    return client.get(f"/attachments/{name}/thumb", **kw)


def test_a_large_image_gets_a_small_cached_webp(client, monkeypatch):
    original = encode(screenshot(), "PNG")
    name = upload(client, original)
    r = thumb(client, name)
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/webp"
    assert r.headers["cache-control"] == "private, max-age=31536000, immutable"
    assert r.headers["x-content-type-options"] == "nosniff"
    with Image.open(io.BytesIO(r.content)) as small:
        assert small.format == "WEBP" and small.size == (640, 400)
    assert len(r.content) < len(original) / 4
    # Made once: a second request reads the cache, never decodes again.
    monkeypatch.setattr(attachments, "_make_thumbnail", lambda source: pytest.fail("decoded twice"))
    assert thumb(client, name).content == r.content
    # The original is unchanged.
    full = client.get(f"/attachments/{name}")
    assert full.content == original and full.headers["content-type"] == "image/png"


def test_jpeg_and_webp_sources_and_transparency(client):
    name = upload(client, encode(screenshot(2000, 1000), "JPEG", quality=95))
    with Image.open(io.BytesIO(thumb(client, name).content)) as small:
        assert small.size == (640, 320) and small.mode == "RGB"
    see_through = screenshot(1000, 2000, "RGBA")
    see_through.putalpha(Image.linear_gradient("L").resize((1000, 2000)))
    name = upload(client, encode(see_through, "PNG"))
    with Image.open(io.BytesIO(thumb(client, name).content)) as small:
        assert small.size == (320, 640) and small.mode == "RGBA"
    name = upload(client, encode(screenshot(1200, 1200), "WEBP", quality=95))
    with Image.open(io.BytesIO(thumb(client, name).content)) as small:
        assert small.size == (640, 640)


def test_exif_orientation_is_applied(client):
    image = screenshot(1000, 500)
    exif = Image.Exif()
    exif[0x0112] = 6  # stored sideways: rotate 90 degrees to show
    name = upload(client, encode(image, "JPEG", quality=95, exif=exif))
    with Image.open(io.BytesIO(thumb(client, name).content)) as small:
        assert small.size == (320, 640)


@pytest.mark.parametrize("make", [
    lambda: encode(screenshot(600, 400), "PNG"),  # already small
    lambda: encode(screenshot(800, 600).convert("P"), "GIF"),  # GIFs may move
])
def test_images_without_a_useful_thumbnail_get_the_original(client, make):
    original = make()
    name = upload(client, original)
    r = thumb(client, name)
    assert r.status_code == 200 and r.content == original
    assert r.headers["content-type"] == attachments.media_type(name)
    assert r.headers["cache-control"] == "private, max-age=31536000, immutable"


def test_an_animated_webp_keeps_its_motion(client):
    frames = [screenshot(800, 600), screenshot(800, 600)]
    out = io.BytesIO()
    frames[0].save(out, "WEBP", save_all=True, append_images=frames[1:], duration=100)
    name = upload(client, out.getvalue())
    assert thumb(client, name).content == out.getvalue()


def forged_png(width: int, height: int, idat: bytes) -> bytes:
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", idat) + chunk(b"IEND", b""))


def test_a_decompression_bomb_is_never_decoded(client, monkeypatch):
    # A few hundred bytes that claim 50,000 x 50,000 pixels (7.5 GB decoded).
    bomb = forged_png(50_000, 50_000, zlib.compress(b"\x00" * 100_000))
    name = upload(client, bomb)
    monkeypatch.setattr(Image.Image, "load", lambda self: pytest.fail("decoded a bomb"))
    r = thumb(client, name)
    assert r.status_code == 200 and r.content == bomb
    # The answer is cached too.
    assert attachments._thumb_paths(root(client), name)[1].is_file()


def test_the_pixel_cap_applies_below_pillows_own_limit(client, monkeypatch):
    monkeypatch.setattr(attachments, "MAX_THUMB_PIXELS", 700 * 700)
    original = encode(screenshot(1000, 600), "PNG")
    name = upload(client, original)
    assert thumb(client, name).content == original


def test_a_corrupt_image_gets_the_original(client):
    broken = forged_png(1600, 1000, b"not zlib at all" * 50)
    name = upload(client, broken)
    r = thumb(client, name)
    assert r.status_code == 200 and r.content == broken


def test_other_files_and_bad_names_have_no_preview(client):
    svg = upload(client, b'<svg xmlns="http://www.w3.org/2000/svg"/>', **{"x-attachment-filename": "x.svg"})
    assert thumb(client, svg).status_code == 404
    for bad in ["0" * 64 + ".png", "..%2Fdb.sqlite", "notahash.png", "..", "%2E%2E%2F%2E%2E%2Fetc%2Fpasswd"]:
        assert thumb(client, bad).status_code == 404, bad


def test_the_preview_has_the_same_access_as_the_file(client):
    name = upload(client, encode(screenshot(), "PNG"))
    for headers, refused in [({"authorization": "Bearer nope"}, True), ({"authorization": "Bearer buzzsvc_nope"}, True),
                             ({"tailscale-user-login": "x@example.com"}, False), ({}, False)]:
        status = thumb(client, name, headers=headers).status_code
        assert status == client.get(f"/attachments/{name}", headers=headers).status_code
        assert (status in (401, 403)) == refused, headers


def test_thumbnail_sweep_follows_originals_and_keeps_the_cache_bounded(client):
    names = [upload(client, encode(screenshot(1600, 1000 + i), "PNG")) for i in range(3)]
    for name in names:
        assert thumb(client, name).headers["content-type"] == "image/webp"
    folder = root(client) / attachments.THUMB_DIR
    paths = [attachments._thumb_paths(root(client), n)[0] for n in names]
    for i, path in enumerate(paths):
        os.utime(path, (1000 + i, 1000 + i))
    stale = folder / f".{paths[1].name}.1.2.part"
    fresh = folder / f".{paths[1].name}.3.4.part"
    fresh.write_bytes(b"x" * 10_000)
    foreign = folder / "notes.txt"
    foreign.write_bytes(b"")
    os.utime(foreign, (0, 0))
    stale.write_bytes(b"")
    os.utime(stale, (0, 0))
    (root(client) / names[2]).unlink()  # the original went
    now = time.time()
    removed = attachments.sweep_thumbnails(root(client), now, cap=paths[1].stat().st_size)
    assert set(removed) == {paths[2].name, paths[0].name, stale.name}
    assert [p.is_file() for p in paths] == [False, True, False]
    # A write in progress is not evicted for room; other names are not ours.
    assert fresh.is_file() and foreign.is_file()


# --- links, damaged caches and races ---

def test_a_linked_cache_folder_is_never_followed(client):
    original = encode(screenshot(), "PNG")
    name = upload(client, original)
    (root(client) / attachments.THUMB_DIR).symlink_to(root(client), target_is_directory=True)
    r = thumb(client, name)
    assert r.status_code == 200 and r.content == original
    assert attachments.sweep_thumbnails(root(client), time.time(), cap=0) == []
    assert (root(client) / name).read_bytes() == original


def test_a_linked_cache_file_is_replaced_not_read_or_written_through(client, tmp_path):
    name = upload(client, encode(screenshot(), "PNG"))
    outside = tmp_path / "outside.webp"
    outside.write_bytes(b"not yours")
    (root(client) / attachments.THUMB_DIR).mkdir()
    link = attachments._thumb_paths(root(client), name)[0]
    link.symlink_to(outside)
    r = thumb(client, name)
    assert r.headers["content-type"] == "image/webp" and r.content != b"not yours"
    assert outside.read_bytes() == b"not yours"
    assert not link.is_symlink() and link.read_bytes() == r.content


def test_a_linked_original_is_not_served(client, tmp_path):
    secret = tmp_path / "secret.png"
    secret.write_bytes(encode(screenshot(), "PNG"))
    name = "e" * 64 + ".png"
    root(client).mkdir(parents=True, exist_ok=True)
    (root(client) / name).symlink_to(secret)
    assert client.get(f"/attachments/{name}").status_code == 404
    assert thumb(client, name).status_code == 404


def test_an_empty_cached_thumbnail_is_made_again(client):
    name = upload(client, encode(screenshot(), "PNG"))
    (root(client) / attachments.THUMB_DIR).mkdir()
    attachments._thumb_paths(root(client), name)[0].write_bytes(b"")
    r = thumb(client, name)
    assert r.headers["content-type"] == "image/webp" and len(r.content) > 100


def test_a_broken_cache_serves_the_original(client, monkeypatch):
    original = encode(screenshot(), "PNG")
    name = upload(client, original)
    (root(client) / attachments.THUMB_DIR).write_bytes(b"a file, not a folder")
    r = thumb(client, name)
    assert r.status_code == 200 and r.content == original
    (root(client) / attachments.THUMB_DIR).unlink()

    def evicted(*a):
        raise FileNotFoundError("evicted meanwhile")

    monkeypatch.setattr(attachments, "cached_thumbnail", evicted)
    r = thumb(client, name)
    assert r.status_code == 200 and r.content == original


# --- WebP sizes are read before Pillow opens the file ---

@pytest.mark.parametrize("options", [{"quality": 80}, {"lossless": True}, {"quality": 80, "exif": b"Exif\x00\x00x"}])
def test_webp_size_reads_each_header_kind(options):
    data = encode(screenshot(1234, 567, "RGBA" if options.get("lossless") else "RGB"), "WEBP", **options)
    assert attachments.webp_size(data[:30]) == (1234, 567)


def test_an_oversized_webp_is_never_opened(client, monkeypatch):
    # An animated WebP header that claims a 16384 x 16384 canvas.
    header = b"VP8X" + struct.pack("<I", 10) + b"\x02\x00\x00\x00" + (16383).to_bytes(3, "little") * 2
    bomb = b"RIFF" + struct.pack("<I", 4 + len(header) + 8) + b"WEBP" + header + b"ANIM" + struct.pack("<I", 0)
    name = upload(client, bomb)
    monkeypatch.setattr(Image, "open", lambda *a, **k: pytest.fail("Pillow opened an oversized WebP"))
    r = thumb(client, name)
    assert r.status_code == 200 and r.content == bomb


@pytest.mark.parametrize("mode", ["RGB", "L"])
def test_png_trns_transparency_survives(client, mode):
    image = screenshot(1600, 1000).convert(mode).point(lambda v: min(v, 200))  # no stray key pixels
    key = (255, 255, 255) if mode == "RGB" else 255
    image.paste(key, (0, 0, 800, 1000))  # the left half is the transparent colour
    name = upload(client, encode(image, "PNG", transparency=key))
    with Image.open(io.BytesIO(thumb(client, name).content)) as small:
        assert small.mode == "RGBA"
        assert small.getpixel((10, 10))[3] == 0 and small.getpixel((600, 300))[3] == 255


def test_waiting_previews_do_not_hold_worker_threads(client, monkeypatch):
    names = [upload(client, encode(screenshot(1600, 1000 + i), "PNG")) for i in range(3)]
    looked_up, decodes, served = set(), [], []
    release = threading.Event()
    lookup, decode = attachments.cached_thumbnail, attachments._make_thumbnail

    def noted_lookup(root, name):
        looked_up.add(name)
        return lookup(root, name)

    def held_decode(source):
        decodes.append(source)
        release.wait(30)
        return decode(source)

    monkeypatch.setattr(attachments, "cached_thumbnail", noted_lookup)
    monkeypatch.setattr(attachments, "_make_thumbnail", held_decode)

    async def main():
        # One worker thread for plain (sync) routes, as if the pool were busy.
        # In asyncio's own pool the three previews could hold every thread.
        anyio.to_thread.current_default_thread_limiter().total_tokens = 1
        asyncio.get_running_loop().set_default_executor(ThreadPoolExecutor(3))
        transport = httpx.ASGITransport(app=client.app, client=("127.0.0.1", 1234))
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:8765") as http:
            async with anyio.create_task_group() as group:
                for name in names:
                    group.start_soon(http.get, f"/attachments/{name}/thumb")
                # A ceiling for a broken hub, not a measurement: the decode is
                # held until this block ends, however long that takes.
                with anyio.move_on_after(10):
                    while len(looked_up) < 3 or not decodes:
                        await anyio.sleep(0.01)
                    await anyio.wait_all_tasks_blocked()
                    # One preview decodes and two wait. Both pools still serve.
                    served.append((await http.get(f"/attachments/{names[0]}")).status_code)
                    served.append(await asyncio.to_thread(lambda: "asyncio"))
                    served.append(len(decodes))
                release.set()

    anyio.run(main)
    # Both answered while the previews were held, with one decode at a time.
    assert served == [200, "asyncio", 1]
    assert len(decodes) == 3


def test_the_sweep_leaves_links_in_the_cache_alone(client):
    original = encode(screenshot(), "PNG")
    name = upload(client, original)
    folder = root(client) / attachments.THUMB_DIR
    folder.mkdir()
    gone_hash = "f" * 64  # no such original: a regular file by this name would go
    link = folder / f"{gone_hash}-640.webp"
    link.symlink_to(root(client) / name)
    assert attachments.sweep_thumbnails(root(client), time.time(), cap=0) == []
    assert link.is_symlink() and (root(client) / name).read_bytes() == original


def test_decodes_never_overlap_even_without_the_request_lock(client, monkeypatch):
    # As after a cancelled request: two workers reach make_thumbnail at once.
    import threading
    name = upload(client, encode(screenshot(), "PNG"))
    running, most, calls = [0], [0], [0]
    real = attachments._make_thumbnail

    def slow(source):
        calls[0] += 1
        running[0] += 1
        most[0] = max(most[0], running[0])
        time.sleep(0.3)
        try:
            return real(source)
        finally:
            running[0] -= 1

    monkeypatch.setattr(attachments, "_make_thumbnail", slow)
    results = []
    workers = [threading.Thread(target=lambda: results.append(attachments.make_thumbnail(root(client), name)))
               for _ in range(2)]
    for w in workers:
        w.start()
    for w in workers:
        w.join(10)
    assert most[0] == 1 and calls[0] == 1  # the second found the first's result
    assert len(results) == 2 and results[0] == results[1] and results[0][:4] == b"RIFF"


@pytest.mark.parametrize("cut", [4, 29, -10])
def test_a_cut_short_cached_webp_is_made_again(client, cut):
    name = upload(client, encode(screenshot(), "PNG"))
    good = thumb(client, name).content
    path = attachments._thumb_paths(root(client), name)[0]
    path.write_bytes(good[:cut])
    r = thumb(client, name)
    assert r.content == good


def test_a_planted_fifo_in_the_cache_does_not_hang(client):
    import threading
    name = upload(client, encode(screenshot(), "PNG"))
    (root(client) / attachments.THUMB_DIR).mkdir()
    os.mkfifo(attachments._thumb_paths(root(client), name)[0])
    got = []
    worker = threading.Thread(target=lambda: got.append(thumb(client, name)), daemon=True)
    worker.start()
    worker.join(10)
    assert not worker.is_alive(), "the preview hung on a FIFO"
    assert got[0].status_code == 200 and got[0].headers["content-type"] == "image/webp"
