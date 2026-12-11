/** Work split across cores: a `parallel for` that writes only its own item, and `spawn` for two jobs at once.
 * Pixel's channels are swizzled: p.rgb is a group of three fields, read and written as one. */
function grade(photo: list[Pixel], curve: Curve) {
    parallel for pixel in photo {
        pixel.rgb = pixel.rgb |> map(curve.at);       /* each channel through the curve; alpha left alone */
    }
}

/** One pixel, one byte a channel. @swizzle gives it p.rgb, p.bgr, p.rgba and the rest. */
@swizzle("rgba")
struct Pixel {
    r: u8;
    g: u8;
    b: u8;
    a: u8;
}

/** A tone curve as a 256-entry table. */
record Curve(table: [u8; 256]) {
    at(v: u8): u8 => this.table[v];
}

/** A thumbnail and a histogram, worked out at the same time on two threads. */
async function prepare(photo: list[Pixel]): (list[Pixel], list[u32]) {
    let thumb = spawn shrink(photo, 8);
    let hist = spawn histogram(photo);
    (await thumb, await hist)
}

/** Every eighth pixel of every eighth row. */
function shrink(photo: list[Pixel], by: u8): list[Pixel] {
    ??? "average each by-by-by block rather than sampling one pixel"
}

/** Counts per brightness, 0 to 255. */
function histogram(photo: list[Pixel]): list[u32] {
    let bins = list.repeat(0, 256);
    photo |> map(pixel => { bins[avg(pixel.rgb)] += 1; });
    bins
}
