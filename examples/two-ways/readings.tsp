/**
 * Each TSP idiom twice: the house form, then the familiar form a TypeScript or JavaScript reader knows.
 * Where TSP allows both, both are TSP. Where it doesn't, the familiar form is that language's own code in a
 * <?ts ?> or <?js ?> block, named the same as the house form so go to definition links the two.
 * The spec's "Two ways" table lists the pairs; the code browser's Familiar view rewrites any file this way.
 */

/** One reading from a weather station. */
record Reading(station: StationId, at: instant, celsius: f32, humidity: f32, sky: Sky);

newtype StationId = str;

enum Sky {
    Clear
    Cloudy
    Rain(mm: f32)
    Snow(cm: f32)
}

record Station(id: StationId, name: str, nick: ?str = None, retired: bool = false);

let stations: dict[StationId, Station] = {};
