/** A podcast episode from a recording to the feed: a flow whose stages are flows, each one level down. */
flow publishEpisode(recording: Recording, show: Show, context ctx: Job): !Episode {
    audio   = recording |> switch recording.kind {
        .Audio => master,
        .Video => extractAudio |> master,
    };
    notes   = (audio, show) |> writeNotes;
    artwork = (show, notes) |> pickArtwork;
    (audio, notes, artwork) |> addToFeed
}

/** The recording cleaned up, evened out and encoded. */
flow master(recording: Recording): !Audio {
    clean  = recording |> denoise;
    level  = clean |> loudnessOf;
    evened = (clean, level) |> normalise;
    evened |> encode
}

/** Show notes from what was said: the words, their chapters, and a summary of them. */
flow writeNotes(audio: Audio, show: Show): !Notes {
    words    = audio |> transcribe;
    chapters = words |> splitChapters;
    summary  = (chapters, show) |> summarise;
    (chapters, summary) |> Notes
}

/** Speech to text, a stretch between silences at a time. */
flow transcribe(audio: Audio): !list[Word] {
    stretches = audio |> splitOnSilence;
    heard     = stretches |> map(recognise);
    heard |> flatten
}

/** What was uploaded, who recorded it, and whether it was filmed. */
record Recording(path: str, host: str, seconds: uint, kind: .Audio | .Video);

/** The show an episode belongs to. */
record Show(title: str, language: str, artwork: list[str]);

/** The job a publish runs in: its id and its log. */
record Job(id: uuid, log: Log);

/** An encoded file, with how loud it is. */
record Audio(path: str, seconds: uint, loudness: float);

/** A word and the second it was said at. */
record Word(text: str, at: float);

/** A stretch of the episode with one subject. */
record Chapter(title: str, start: float, end: float);

/** What the feed says about an episode. */
record Notes(chapters: list[Chapter], summary: str);

/** An episode as listeners get it. */
record Episode(audio: Audio, notes: Notes, artwork: str);

/** A filmed episode's sound track, as a recording of its own. */
function extractAudio(recording: Recording): !Recording { ??? "which track, when a video has several" }

/** Hum and hiss taken out. */
function denoise(recording: Recording): !Audio { ??? }

/** How loud the whole file is, in LUFS. */
function loudnessOf(audio: Audio): float { ??? }

/** Brought to the loudness podcast apps expect. */
function normalise(audio: Audio, level: float): Audio {
    let gain = TARGET_LUFS - level;
    audio |> amplify(gain)
}

const TARGET_LUFS = -16.0;

/** The same sound, louder or quieter by `gain`. */
function amplify(audio: Audio, gain: float): Audio { ??? }

/** The file listeners download. */
function encode(audio: Audio): !Audio { ??? }

/** The audio cut where nobody speaks for a second. */
function splitOnSilence(audio: Audio): list[Audio] { ??? }

/** One stretch's words, timed from the start of the episode. */
function recognise(stretch: Audio): !list[Word] { ??? }

/** A new chapter wherever the talk pauses for longer than ten seconds. */
function splitChapters(words: list[Word]): list[Chapter] { ??? }

/** A paragraph naming each chapter, in the show's language. */
function summarise(chapters: list[Chapter], show: Show): str {
    let titles = chapters |> map(chapter => chapter.title);
    `${show.title}: ${titles.join(", ")}`
}

/** The show's artwork that fits the first chapter best, or its first. */
function pickArtwork(show: Show, notes: Notes): str { ??? }

/** Adds the episode to the feed and logs it. */
function addToFeed(audio: Audio, notes: Notes, artwork: str, context ctx: Job): !Episode {
    ctx.log.info(`published ${audio.path}`);
    Episode(audio, notes, artwork)
}
