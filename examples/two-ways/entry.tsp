/** house form: the station's tools. The signature is the command line, and the return is the exit status */
@main
function run(cmd: Command): !uint {
    switch cmd {
        Command.Count(let a) => countWarm(a),
        Command.Stations(let verbose) => listStations(verbose),
    }
}

/** Each subcommand, its arguments the member's data and its help the doc comment. */
enum Command {
    /**
     * Counts the readings above a temperature.
     * @param path the readings file, one JSON object a line
     * @param above in degrees Celsius
     */
    Count(path: str, @short("a") above: f32 = 20.0),
    /** Lists the stations that sent readings. */
    Stations(@flag verbose: bool = false),
}

function countWarm(a: Command.Count.Data): !uint {
    let readings = try loadReadings(a.path);
    let warm = readings |> filter(reading => reading.celsius > a.above) |> count;
    print(`${warm} readings above ${a.above} °C`);
    0
}

function listStations(verbose: bool): !uint { ??? }

/** the same, familiar form: C, argv read by hand, the help and the exit codes written out */
<?c
int main(int argc, char** argv) {
    if (argc < 2) { usage(); return 2; }
    if (strcmp(argv[1], "count") == 0) {
        float above = 20.0f;
        const char* path = NULL;
        for (int i = 2; i < argc; i++) {
            if ((strcmp(argv[i], "-a") == 0 || strcmp(argv[i], "--above") == 0) && i + 1 < argc) above = strtof(argv[++i], NULL);
            else if (!path) path = argv[i];
            else { usage(); return 2; }
        }
        if (!path) { usage(); return 2; }
        return count_warm(path, above);
    }
    if (strcmp(argv[1], "stations") == 0) {
        int verbose = argc > 2 && strcmp(argv[2], "--verbose") == 0;
        return list_stations(verbose);
    }
    usage();
    return 2;
}
?>
