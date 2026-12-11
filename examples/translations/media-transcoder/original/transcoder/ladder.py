"""The renditions every upload is encoded into. A rendition taller than the source is skipped."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Rendition:
    name: str
    height: int
    video_kbps: int
    audio_kbps: int
    codec: str = "h264"


LADDER = [
    Rendition("1080p", 1080, 5000, 192),
    Rendition("720p", 720, 2800, 128),
    Rendition("480p", 480, 1200, 96),
    Rendition("240p", 240, 400, 64),
]

# Above this many seconds, a video is encoded in 10-minute chunks in parallel and joined.
CHUNK_OVER_SECONDS = 20 * 60
CHUNK_SECONDS = 10 * 60


def renditions_for(source_height: int) -> list[Rendition]:
    picked = [r for r in LADDER if r.height <= source_height]
    return picked or [LADDER[-1]]
