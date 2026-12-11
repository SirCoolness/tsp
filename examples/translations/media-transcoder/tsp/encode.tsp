/** One encode: a rendition, or a piece of one, on a worker. The temp folder goes whatever happens. */
async function encode(file: LocalFile, r: Rendition, *, start: ?duration = None, length: ?duration = None, context job: Job): !Encoded {
    let dir = try tempDir();
    defer dir.remove();
    let out = dir / `${r.name}.mp4`;
    try run(
        ffmpegArgs(file.path, r, out, start, length),
        timeout = duration.hours(4),
    );
    let part = if (start is Some(let s)) { `-${str(int(s / CHUNK)).zfill(3)}` } else { "" };
    let key = StorageKey(`videos/${job.video}/${r.name}${part}.mp4`);
    try upload(out, key, contentType = "video/mp4");
    Encoded(r, key)
}

/** An encoded file and the rung it's for. */
record Encoded(rendition: Rendition, key: StorageKey);

/** The encoder's settings, as tuned: 7% over the bitrate at most, a two-second buffer, a keyframe every 48 frames. */
@user /* original: tasks.py, ffmpeg_args */
function ffmpegArgs(src: str, r: Rendition, out: str, start: ?duration, length: ?duration): list[str] {
    [
        "ffmpeg", "-y", "-v", "error",
        if (start is Some(let s)) "-ss", if (start is Some(let s)) str(s.seconds),
        "-i", src,
        if (length is Some(let l)) "-t", if (length is Some(let l)) str(l.seconds),
        "-vf", `scale=-2:${r.height}`,
        "-c:v", "libx264", "-preset", "medium", "-b:v", `${r.videoKbps}k`,
        "-maxrate", `${int(r.videoKbps * 1.07)}k`, "-bufsize", `${r.videoKbps * 2}k`,
        "-c:a", "aac", "-b:a", `${r.audioKbps}k`,
        "-g", "48", "-keyint_min", "48", "-sc_threshold", "0",
        out,
    ]
}
