/** A Python video transcoding worker: probe an upload, encode its renditions in parallel, package HLS and publish, distilled. */
@wrap(retry(
    on = error.Connection,
    times = 5,
    backoff = true,
))
flow transcode(video: VideoId, source: StorageKey, context job: Job): !Published {
    file      = source |> download;
    info      = file |> probe;
    plan      = info |> renditionsFor;
    encoded   = (file, info, plan) |> encodeAll;
    playlist  = (video, encoded) |> package;
    (video, playlist) |> publish
}

newtype VideoId = uuid;
newtype StorageKey = str;

/** One rung of the ladder: its height, bitrates and codec. */
record Rendition(name: str, height: u16, videoKbps: u32, audioKbps: u32, codec: Codec = .H264);
enum Codec { H264, H265 }

/** The ladder, as tuned. A rung taller than the source is skipped, but there is always the smallest. */
@user /* original: ladder.py, LADDER */
const LADDER = [
    Rendition("1080p", 1080, 5000, 192),
    Rendition("720p", 720, 2800, 128),
    Rendition("480p", 480, 1200, 96),
    Rendition("240p", 240, 400, 64),
];

/** Longer than 20 minutes: encoded in 10-minute chunks in parallel, then joined. */
@user /* original: ladder.py, CHUNK_OVER_SECONDS and CHUNK_SECONDS */
const CHUNK_OVER = duration.minutes(20);
const CHUNK = duration.minutes(10);

/** The rungs no taller than the source. */
function renditionsFor(p: Probe): list[Rendition] {
    let picked: list[Rendition] = LADDER
        |> filter(rung => rung.height <= p.height);
    if (picked) { picked } else { [LADDER[-1]] }
}

/** What ffprobe says about a file. */
record Probe(duration: duration, width: u16, height: u16, fps: float, hasAudio: bool);

/** Reads the file's streams; a file with no video is an error the upload page shows. */
function probe(file: LocalFile): !Probe {
    let out = try run(
        [
            "ffprobe",
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_streams",
            "-show_format",
            file.path,
        ],
        timeout = duration.seconds(60),
    );
    let data = try FfprobeOutput.parse(out);
    let video: list[FfprobeStream] = data.streams
        |> filter(stream => stream.codec_type == "video")
        |> take(1);
    if (!video) return Err("no video stream");
    let num, den = video[0].r_frame_rate.split("/");
    Probe(
        float(data.format.duration) |> duration.seconds,
        u16(video[0].width),
        u16(video[0].height),
        fps = float(num) / float(den),
        hasAudio = data.streams
            |> map(stream => stream.codec_type == "audio")
            |> any,
    )
}

/** The renditions on the worker pool, one job each, or one per chunk for a long video, then joined. */
async function encodeAll(file: LocalFile, info: Probe, plan: list[Rendition], context job: Job): !list[Encoded] {
    if (info.duration <= CHUNK_OVER) {
        return try await (
            plan
                |> parallel(len(plan), rendition => job.pool.run(encode, file, rendition))
                |> list
        );
    }
    let parts = int(info.duration / CHUNK) + 1;
    let chunks = try await (
        plan
            |> map(rendition => chunksOf(rendition, parts))
            |> flatten
            |> parallel(job.pool.size, (rendition, i) => job.pool.run(
                encode,
                file,
                rendition,
                start = CHUNK * i,
                length = CHUNK,
            ))
            |> list
    );
    plan |> map(rendition => joinChunks(rendition, chunks))
}

/** One encode per chunk of a rendition: the rendition and the chunk's number. */
function chunksOf(r: Rendition, parts: int): list[(Rendition, int)] =>
    (0..parts) |> map(i => (r, i));

/** A rendition's chunks, joined back into one file. */
function joinChunks(r: Rendition, chunks: list[Encoded]): !Encoded =>
    concat(r, chunks |> filter(chunk => chunk.rendition == r));

/** The HLS master playlist: the tallest rendition first. */
function package(video: VideoId, encoded: list[Encoded]): !StorageKey {
    let streams = sorted(encoded, by = encoding => -encoding.rendition.height)
        |> map(streamLines)
        |> flatten;
    let lines = ["#EXTM3U", *streams];
    try upload(
        "\n".join(lines) + "\n",
        StorageKey(`videos/${video}/master.m3u8`),
        contentType = "application/vnd.apple.mpegurl",
    )
}

/** A rendition's two lines in the master playlist. */
function streamLines(e: Encoded): list[str] {
    [
        `#EXT-X-STREAM-INF:BANDWIDTH=${(e.rendition.videoKbps + e.rendition.audioKbps) * 1000},RESOLUTION=x${e.rendition.height}`,
        `${e.rendition.name}/index.m3u8`,
    ]
}

/** The job a transcode runs in: its video and the worker pool its encodes go to. */
record Job(video: VideoId, pool: WorkerPool);

/** A file downloaded to the worker's disk. */
record LocalFile(path: str);

/** The parts of ffprobe's JSON the probe reads. */
record FfprobeOutput(streams: list[FfprobeStream], format: FfprobeFormat);
record FfprobeStream(codec_type: str, width: int = 0, height: int = 0, r_frame_rate: str = "30/1");
record FfprobeFormat(duration: str);

/** A video live on the site. */
record Published(video: VideoId, playlist: StorageKey);

/** Tries again on the errors named, up to `times`, waiting longer each time when `backoff`. */
function retry(on: error, times: u8, backoff: bool): <F extends callable>(original: F) => F { ??? }

function publish(video: VideoId, playlist: StorageKey): !Published { ??? }
function concat(r: Rendition, chunks: list[Encoded]): !Encoded { ??? }
