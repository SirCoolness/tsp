/** A photo library import: a flow, its stages, and a stream with back pressure from the files to the database.
 *  A file that isn't a photo is routed to the log by the filter's `rest`. */
flow importLibrary(upload: Upload, context ctx: Job): !ImportReport {
    files   = upload |> listFiles |> filter(isPhoto, rest = logSkipped);
    photos  = files |> map(readPhoto);
    tagged  = photos |> tagAll;
    stored  = tagged |> storeAll;
    byMonth = tagged |> countByMonth;
    (stored, byMonth) |> report
}

/** A folder someone uploaded, and whose it is. */
record Upload(folder: str, owner: uuid);

/** The job an import runs in: its id and its log. */
record Job(id: uuid, log: Log);

/** A photo, read: when it was taken, its size, and its tags once tagged. */
record Photo(path: str, taken: datetime, width: u32, height: u32, tags: list[str] = []);

/** What the import says when it ends. */
record ImportReport(stored: uint, months: dict[str, int]);

/** The folder's files as a stream, read as the disk gives them, never listed whole. */
function listFiles(u: Upload, context ctx: Job): stream<str> => walk(u.folder);

/** What isn't a photo is named in the job's log, and goes no further. */
function logSkipped(paths: stream<str>, context ctx: Job) {
    paths |> map(path => ctx.log.info(`skipped ${path}: not a photo`));
}

/** A JPEG or HEIC file, by its extension. */
function isPhoto(path: str): bool =>
    path.lower().endswith(".jpg") || path.lower().endswith(".heic");

/** A photo's EXIF header: when it was taken and its size. */
function readPhoto(path: str): !Photo {
    let exif = try Exif.read(path);
    let taken = exif.taken orelse return Err(`${path} has no date`);
    Photo(path, taken, exif.width, exif.height)
}

/** Tags on four threads, in order: the slow model paces the reader. */
function tagAll(photos: stream<Photo>): stream<Photo> {
    photos |> parallel(4, photo => photo with { tags = tagsFor(photo) })
}

/** Inserts 200 at a time; a slow database slows the whole pipe instead of filling memory. */
async function storeAll(photos: stream<Photo>, context ctx: Job): !uint {
    await (
        photos
            |> batch(200)
            |> map(batch => db.insert("photos", batch))
            |> sum
    )
}

/** Photos per month, "2026-11" to a count. */
function countByMonth(photos: stream<Photo>): dict[str, int] {
    photos |> fold({}, countMonth)
}

/** One more photo in its month's count. */
function countMonth(counts: dict[str, int], p: Photo): dict[str, int] {
    let month = p.taken.isoformat()[0:7];
    counts | {[month]: counts.get(month, 0) + 1}
}

/** The report, logged. */
function report(stored: uint, months: dict[str, int], context ctx: Job): ImportReport {
    ctx.log.info(`${stored} photos over ${len(months)} months`);
    ImportReport(stored, months)
}

/** Labels from the image model, the confident ones only. */
function tagsFor(p: Photo): list[str] {
    Vision.labels(p.path)
        |> filter(label => label.score > 0.8)
        |> map(label => label.name)
}
