/** house form: the error is in the type, and try passes it up */
function loadReadings(path: str): !list[Reading] {
    let text = try read(path);
    text.split("\n") |> filter(line => line) |> map(Reading.parse)
}

/** the same, familiar form */
<?ts
function loadReadings(path: string): Reading[] {
    const text = read(path);                       // throws; the type doesn't say so
    return text.split("\n").filter(line => line).map(line => Reading.parse(line));
}
?>

/** house form: handled where it matters */
function readingsOrNone(path: str): list[Reading] {
    loadReadings(path) catch |e| {
        log(e);
        []
    }
}

/** the same, familiar form */
<?ts
function readingsOrNone(path: string): Reading[] {
    try {
        return loadReadings(path);
    } catch (e) {
        console.log(e);
        return [];
    }
}
?>

/** house form: the cleanup sits beside the setup */
function lastReading(path: str): !Reading {
    let f = try open(path);
    defer f.close();
    try Reading.parse(try f.lastLine())
}

/** the same, familiar form */
<?ts
function lastReading(path: string): Reading {
    const f = open(path);
    try {
        return Reading.parse(f.lastLine());
    } finally {
        f.close();
    }
}
?>
