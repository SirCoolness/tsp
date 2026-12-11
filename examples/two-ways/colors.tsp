/** The status light on a station's mast, one byte a channel. */
@swizzle("rgba") @componentwise
struct Led { r: u8; g: u8; b: u8; a: u8; }

/** house form: a group reads and writes as one */
function dim(led: Led) {
    led.bgr = led.rgb;
    led.rgb = led.rgb // 2;
}

/** the same, familiar form: field by field, TSP too */
function dimFields(led: Led) {
    let red = led.r;
    led.r = led.b;
    led.b = red;
    led.r = led.r // 2;
    led.g = led.g // 2;
    led.b = led.b // 2;
}

/** house form: the mast's colour from a station's config, 0xRRGGBB, one shift and mask for every channel */
function paint(led: Led, hex: u32) {
    led.rgb = (hex >> (16, 8, 0)) & 0xff;
}

/** the same, familiar form: a shift and a mask a channel, TSP too */
function paintFields(led: Led, hex: u32) {
    led.r = (hex >> 16) & 0xff;
    led.g = (hex >> 8) & 0xff;
    led.b = hex & 0xff;
}

/** A colour as a station's log stores it: 0xRRGGBBAA. The first field takes the lowest bits, so alpha comes first. */
@packed @swizzle("rgba")
struct LoggedColor { a: u8; b: u8; g: u8; r: u8; }

const REC709 = (54, 183, 19);                 /* Rec. 709 weights, out of 256 */

/** house form: the logged value read by name, its brightness a dot product */
function brightness(logged: u32): u8 {
    let c = LoggedColor.fromBits(logged);
    (c.rgb @ REC709) >> 8
}

/** the same, familiar form: the shifts, the masks and the weights written out, TSP too */
function brightnessFields(logged: u32): u8 {
    let r, g, b = (
        (logged >> 24) & 0xff,
        (logged >> 16) & 0xff,
        (logged >> 8) & 0xff,
    );
    (r * 54 + g * 183 + b * 19) >> 8
}
