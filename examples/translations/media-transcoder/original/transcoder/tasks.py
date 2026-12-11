"""Celery tasks: an upload is probed, encoded into each rendition, packaged as HLS, and published."""
from __future__ import annotations

import logging
import os
import shutil
import subprocess
import tempfile

from celery import Celery, chord, group

from .ladder import CHUNK_OVER_SECONDS, CHUNK_SECONDS, Rendition, renditions_for
from .probe import ProbeError, probe
from .storage import download, upload

app = Celery("transcoder", broker=os.environ.get("BROKER_URL", "redis://localhost:6379/0"))
app.conf.task_acks_late = True
app.conf.worker_prefetch_multiplier = 1
log = logging.getLogger(__name__)


@app.task(bind=True, autoretry_for=(ConnectionError,), retry_backoff=True, max_retries=5)
def transcode(self, video_id: str, source_key: str):
    src = download(source_key)
    try:
        info = probe(src)
    except ProbeError as e:
        mark_failed.delay(video_id, f"unreadable: {e}")
        os.remove(src)
        return
    renditions = renditions_for(info.height)
    log.info("video %s: %dx%d, %.0fs -> %s", video_id, info.width, info.height, info.duration,
             [r.name for r in renditions])
    if info.duration > CHUNK_OVER_SECONDS:
        parts = int(info.duration // CHUNK_SECONDS) + 1
        jobs = [encode_chunk.s(video_id, source_key, r.__dict__, i) for r in renditions for i in range(parts)]
        chord(group(jobs))(join_and_package.s(video_id, [r.__dict__ for r in renditions], parts))
    else:
        chord(group(encode.s(video_id, source_key, r.__dict__) for r in renditions))(package.s(video_id))
    os.remove(src)


def ffmpeg_args(src: str, r: Rendition, out: str, start: float | None = None, length: float | None = None) -> list[str]:
    args = ["ffmpeg", "-y", "-v", "error"]
    if start is not None:
        args += ["-ss", str(start)]
    args += ["-i", src]
    if length is not None:
        args += ["-t", str(length)]
    args += [
        "-vf", f"scale=-2:{r.height}",
        "-c:v", "libx264", "-preset", "medium", "-b:v", f"{r.video_kbps}k",
        "-maxrate", f"{int(r.video_kbps * 1.07)}k", "-bufsize", f"{r.video_kbps * 2}k",
        "-c:a", "aac", "-b:a", f"{r.audio_kbps}k",
        "-g", "48", "-keyint_min", "48", "-sc_threshold", "0",
        out,
    ]
    return args


@app.task(acks_late=True)
def encode(video_id: str, source_key: str, rendition: dict) -> dict:
    r = Rendition(**rendition)
    src = download(source_key)
    out = os.path.join(tempfile.mkdtemp(), f"{r.name}.mp4")
    try:
        subprocess.run(ffmpeg_args(src, r, out), check=True, timeout=4 * 60 * 60)
        key = f"videos/{video_id}/{r.name}.mp4"
        upload(out, key, "video/mp4")
        return {"name": r.name, "key": key, "height": r.height, "kbps": r.video_kbps + r.audio_kbps}
    finally:
        os.remove(src)
        shutil.rmtree(os.path.dirname(out), ignore_errors=True)


@app.task(acks_late=True)
def encode_chunk(video_id: str, source_key: str, rendition: dict, index: int) -> dict:
    r = Rendition(**rendition)
    src = download(source_key)
    out = os.path.join(tempfile.mkdtemp(), f"{r.name}-{index:03d}.mp4")
    try:
        subprocess.run(ffmpeg_args(src, r, out, start=index * CHUNK_SECONDS, length=CHUNK_SECONDS), check=True)
        key = f"videos/{video_id}/chunks/{r.name}-{index:03d}.mp4"
        upload(out, key, "video/mp4")
        return {"name": r.name, "index": index, "key": key}
    finally:
        os.remove(src)
        shutil.rmtree(os.path.dirname(out), ignore_errors=True)


@app.task
def join_and_package(chunks: list[dict], video_id: str, renditions: list[dict], parts: int):
    by_name: dict[str, list[dict]] = {}
    for c in chunks:
        by_name.setdefault(c["name"], []).append(c)
    results = []
    for rd in renditions:
        r = Rendition(**rd)
        pieces = sorted(by_name.get(r.name, []), key=lambda c: c["index"])
        if len(pieces) != parts:
            mark_failed.delay(video_id, f"{r.name}: {len(pieces)} of {parts} chunks")
            return
        results.append(concat(video_id, r, [p["key"] for p in pieces]))
    package(results, video_id)


def concat(video_id: str, r: Rendition, keys: list[str]) -> dict:
    raise NotImplementedError


@app.task
def package(results: list[dict], video_id: str):
    master = ["#EXTM3U"]
    for res in sorted(results, key=lambda x: -x["height"]):
        master.append(f'#EXT-X-STREAM-INF:BANDWIDTH={res["kbps"] * 1000},RESOLUTION=x{res["height"]}')
        master.append(f'{res["name"]}/index.m3u8')
    path = os.path.join(tempfile.mkdtemp(), "master.m3u8")
    with open(path, "w") as f:
        f.write("\n".join(master) + "\n")
    upload(path, f"videos/{video_id}/master.m3u8", "application/vnd.apple.mpegurl")
    publish.delay(video_id)


@app.task
def publish(video_id: str):
    raise NotImplementedError


@app.task
def mark_failed(video_id: str, reason: str):
    log.error("video %s failed: %s", video_id, reason)
