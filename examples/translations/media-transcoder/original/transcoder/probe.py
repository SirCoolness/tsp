import json
import subprocess
from dataclasses import dataclass


@dataclass(frozen=True)
class Probe:
    duration: float
    width: int
    height: int
    fps: float
    has_audio: bool


class ProbeError(Exception):
    pass


def probe(path: str) -> Probe:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", path],
        capture_output=True, text=True, timeout=60,
    )
    if out.returncode != 0:
        raise ProbeError(out.stderr.strip() or "ffprobe failed")
    data = json.loads(out.stdout)
    video = next((s for s in data["streams"] if s["codec_type"] == "video"), None)
    if video is None:
        raise ProbeError("no video stream")
    num, den = (int(x) for x in video.get("r_frame_rate", "30/1").split("/"))
    return Probe(
        duration=float(data["format"]["duration"]),
        width=int(video["width"]),
        height=int(video["height"]),
        fps=num / den if den else 30.0,
        has_audio=any(s["codec_type"] == "audio" for s in data["streams"]),
    )
