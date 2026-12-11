/** house form: every case covered, each arm binds what it reads */
function describe(sky: Sky): str {
    switch sky {
        Sky.Clear => "clear",
        Sky.Cloudy => "cloudy",
        Sky.Rain(let mm) when mm > 10.0 => "heavy rain",
        Sky.Rain(_) => "rain",
        Sky.Snow(let cm) => `${cm} cm of snow`,
    }
}

/** the same, familiar form: an if chain, TSP too */
function describeIfs(sky: Sky): str {
    if (sky == Sky.Clear) return "clear";
    if (sky == Sky.Cloudy) return "cloudy";
    if (sky is Sky.Rain(let mm)) {
        if (mm > 10.0) return "heavy rain";
        return "rain";
    }
    if (sky is Sky.Snow(let cm)) return `${cm} cm of snow`;
    panic("a sky this chain doesn't cover")
}
