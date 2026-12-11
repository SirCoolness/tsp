/** house form: a loop for steps that branch or stop early, with the same header a comprehension has */
function firstFrost(readings: list[Reading]): ?instant {
    for reading in readings {
        if (reading.celsius < 0.0) return Some(reading.at);
    }
    None
}

/** the same, familiar form */
<?ts
function firstFrost(readings: Reading[]): Temporal.Instant | null {
    for (const reading of readings) {
        if (reading.celsius < 0) return reading.at;
    }
    return null;
}
?>

/** house form: one thing per item is a pipe, run to its end as a statement */
function warnFrost(readings: list[Reading]) {
    readings
        |> filter(reading => reading.celsius < 0.0)
        |> map(reading => warn(reading.station));
}

/** the same, familiar form: a loop, TSP too */
function warnFrostLoop(readings: list[Reading]) {
    for reading in readings {
        if (reading.celsius < 0.0) warn(reading.station);
    }
}

/** house form: the items to keep, then what to make of each */
function humidStations(readings: list[Reading]): list[StationId] {
    readings
        |> filter(reading => reading.humidity > 90.0)
        |> map(reading => reading.station)
}

/** the same, familiar form: Python's comprehension, TSP too */
function humidStationsComprehension(readings: list[Reading]): list[StationId] {
    [reading.station for reading in readings if reading.humidity > 90.0]
}

/** the same, familiar form: a method chain, TSP too */
function humidStationsChained(readings: list[Reading]): list[StationId] {
    readings.filter(reading => reading.humidity > 90.0).map(reading => reading.station)
}

function warn(s: StationId) { ??? "a frost warning to the station's subscribers" }
