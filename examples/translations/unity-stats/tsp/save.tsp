/** A match's stats on disk: one record, its JSON and its schema derived, version 1 migrated as it's read. */
@user /* original: StatsSerializer.cs, Version 2 and the file's fields */
@version(2)
record SavedMatch {
    match: str;
    savedAt: instant;
    stats: dict[Stat, f32];

    @version(1) record V1(match: str, savedAt: instant, stats: dict[str, f32]);

    /** Version 1 stored time alive in milliseconds, as time_alive_ms. */
    static migrate(old: V1): SavedMatch {
        @user /* original: StatsSerializer.Load, the version 1 branch */ {
            let seconds = old.stats.get("time_alive_ms", 0.0) / 1000.0;
            let stats = Stat.cases
                |> map(stat => (stat, old.stats.get(stat.value, 0.0)))
                |> dict;
            SavedMatch(
                old.match,
                old.savedAt,
                stats | {Stat.TimeAlive: seconds},
            )
        }
    }
}

/** Writes the match under the game's data folder, rounded to two places. */
@agent("claude-opus-5-5", 2026-12-11)
function save(r: Recorder): !void {
    let m = SavedMatch(
        r.match,
        now(),
        r.stats.items() |> map((stat, value) => (stat, round(value, 2))) |> dict,
    );
    try writeText(dataPath("ArenaStats", `${r.match}.json`), m |> json.dumps)
}

/** Reads a saved match, whichever version wrote it. */
function load(match: str): !SavedMatch {
    try SavedMatch.parse(try readText(dataPath("ArenaStats", `${match}.json`)))
}
