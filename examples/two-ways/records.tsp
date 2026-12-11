/** house form: the result first, its parts after */
function report(readings: list[Reading]): str {
    `${len(readings)} readings, ${high} °C high, ${low} °C low` where {
        high = readings |> map(reading => reading.celsius) |> max;
        low = readings |> map(reading => reading.celsius) |> min;
    }
}

/** the same, familiar form: locals first, TSP too */
function reportLocals(readings: list[Reading]): str {
    let high = readings |> map(reading => reading.celsius) |> max;
    let low = readings |> map(reading => reading.celsius) |> min;
    `${len(readings)} readings, ${high} °C high, ${low} °C low`
}

/** house form: a changed copy of a record */
function retire(s: Station): Station {
    s with { retired = true }
}

/** the same, familiar form */
<?ts
function retire(s: Station): Station {
    return { ...s, retired: true };
}
?>

/** house form: a const doesn't change, and nothing changes through it */
function levels(): list[f32] {
    const fixed = [0.0, 10.0, 25.0];
    let open = copy(fixed);
    open.append(50.0);                /* fixed.append(50.0) would not compile */
    open
}

/** the same, familiar form */
<?js
function levels() {
    const fixed = [0, 10, 25];
    fixed.push(50);                   // allowed: a JS const only stops reassignment
    return fixed;
}
?>

/** house form: a struct is copied when passed, so `ref` passes the caller's own, written at both ends */
struct Tally { readings: u32; rainMm: f32; }

function tallyOne(ref t: Tally, r: Reading) {
    t.readings += 1;
    if (r.sky is Sky.Rain(let mm)) t.rainMm += mm;
}

function tally(readings: list[Reading]): Tally {
    let t = Tally(0, 0.0);
    readings |> map(reading => tallyOne(ref t, reading));
    t
}

/** the same, familiar form: TS has no ref, so the changed value is returned and assigned */
<?ts
function tallyOne(t: Tally, r: Reading): Tally {
    const rain = r.sky.kind === "Rain" ? r.sky.mm : 0;
    return { readings: t.readings + 1, rainMm: t.rainMm + rain };
}
?>
