/** house form: the steps in the order they run */
function feelsLike(r: Reading): f32 {
    heatIndex(r) |> clamp(-40.0, 60.0) |> round(1)
}

/** the same, familiar form: nested calls, TSP too */
function feelsLikeNested(r: Reading): f32 {
    round(clamp(heatIndex(r), -40.0, 60.0), 1)
}

/** house form: a long chain, one stage per line */
function rainyAverage(readings: list[Reading]): str {
    readings
        |> filter(reading => reading.sky is Sky.Rain)
        |> map(reading => reading.celsius)
        |> avg
        |> format("{:.1f} °C on rainy days", _)
}

/** the same, familiar form: nested calls, TSP too */
function rainyAverageNested(readings: list[Reading]): str {
    format(
        "{:.1f} °C on rainy days",
        avg(map(filter(readings, reading => reading.sky is Sky.Rain), reading => reading.celsius)),
    )
}

function heatIndex(r: Reading): f32 { ??? "the heat index from celsius and humidity" }
