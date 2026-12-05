"""A28 demo video: `docs/demo/pawnstorm-demo.mp4` is a real end-to-end recording of the finished
app (watch, play, guided, plug in a model, tournament, leaderboard), 720p, at most 15 MB, with a
manifest that records how it was made. The video's own container is read here (no ffprobe needed).
"""
import hashlib
import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VIDEO = ROOT / "docs/demo/pawnstorm-demo.mp4"
MANIFEST = ROOT / "docs/demo/manifest.json"
PARTS = ["watch", "play", "guided", "plug in a model", "tournament", "leaderboard"]


def boxes(buf: bytes, start: int = 0, end: int | None = None):
    end = len(buf) if end is None else end
    i = start
    while i + 8 <= end:
        size, kind = struct.unpack(">I4s", buf[i:i + 8])
        head = 8
        if size == 1:
            size, head = struct.unpack(">Q", buf[i + 8:i + 16])[0], 16
        elif size == 0:
            size = end - i
        if size < head:
            return
        yield kind.decode("latin-1"), i + head, i + size
        i += size


def find(buf: bytes, path: list[str], start=0, end=None):
    for kind, b, e in boxes(buf, start, end):
        if kind == path[0]:
            return (b, e) if len(path) == 1 else find(buf, path[1:], b, e)
    return None


def probe(buf: bytes):
    """width, height and seconds of the first video track, read from moov/trak/tkhd and mdhd"""
    moov = find(buf, ["moov"])
    assert moov, "no moov box: not an MP4 file"
    for kind, b, e in boxes(buf, *moov):
        if kind != "trak":
            continue
        hdlr = find(buf, ["mdia", "hdlr"], b, e)
        if not hdlr or buf[hdlr[0] + 8:hdlr[0] + 12] != b"vide":
            continue
        tb, _ = find(buf, ["tkhd"], b, e)
        v = buf[tb]
        wh = tb + (88 if v == 1 else 76)
        w, h = struct.unpack(">II", buf[wh:wh + 8])
        mb, _ = find(buf, ["mdia", "mdhd"], b, e)
        if buf[mb] == 1:
            scale, dur = struct.unpack(">IQ", buf[mb + 20:mb + 32])
        else:
            scale, dur = struct.unpack(">II", buf[mb + 12:mb + 20])
        stsd = find(buf, ["mdia", "minf", "stbl", "stsd"], b, e)
        codec = buf[stsd[0] + 12:stsd[0] + 16].decode("latin-1") if stsd else ""
        return w >> 16, h >> 16, dur / scale, codec
    raise AssertionError("no video track")


def manifest():
    assert MANIFEST.exists(), "docs/demo/manifest.json is missing: no demo has been recorded"
    return json.loads(MANIFEST.read_text())


def test_demo_video_is_720p_and_at_most_15_mb():
    assert VIDEO.exists(), "docs/demo/pawnstorm-demo.mp4 is missing: no demo has been recorded"
    buf = VIDEO.read_bytes()
    assert len(buf) <= 15 * 1024 * 1024, f"{len(buf)} bytes is over 15 MB"
    w, h, seconds, codec = probe(buf)
    assert (w, h) == (1280, 720), f"{w}x{h}"
    assert codec == "avc1", codec  # H.264 plays on phones and in every browser
    assert 30 <= seconds <= 600, seconds


def test_demo_manifest_matches_the_video_file():
    m = manifest()
    buf = VIDEO.read_bytes()
    assert m["file"] == "docs/demo/pawnstorm-demo.mp4"
    assert m["sha256"] == hashlib.sha256(buf).hexdigest()
    assert m["bytes"] == len(buf)
    w, h, seconds, _ = probe(buf)
    assert [m["width"], m["height"]] == [w, h]
    assert abs(m["seconds"] - seconds) < 1


def test_demo_covers_every_part_in_order():
    m = manifest()
    names = [c["part"] for c in m["chapters"]]
    assert names == PARTS, names
    ts = [c["start"] for c in m["chapters"]]
    assert ts == sorted(ts) and ts[0] >= 0 and ts[-1] < m["seconds"]
    for c in m["chapters"]:
        assert c["shows"], f"chapter {c['part']} says nothing about what it shows"


def test_demo_records_the_real_app_and_models():
    m = manifest()
    assert m["recorded_with"]["build"] == "dist (production build)"
    assert m["recorded_with"]["browser"].startswith("Chromium")
    pinned = {x["id"]: x["sha256"] for x in json.loads((ROOT / "scripts/model_manifest.json").read_text())["models"]}
    assert m["models"], "no models recorded"
    for used in m["models"]:
        assert pinned.get(used["id"]) == used["sha256"], f"{used['id']} is not the pinned file"
    assert m.get("sped_up") is not None, "the manifest must say whether waiting time was sped up"
