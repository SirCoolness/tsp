/** Field groups, swizzles and per-component math: presets that edit a declaration while it compiles. */
@attribute
comptime function swizzle(T: type, letters: str) {
/* <- keyword */
/*                ^ function */
    for combo in permutations(letters, 1..=4) { T.addGroup(combo, [T.field(c) for c in combo]); }
}
@swizzle("rgba") struct Pixel { r: u8; g: u8; b: u8; a: u8; }
/* <- attribute */
/*       ^ string */
/*               ^ keyword */
struct Color {
    r: u8; g: u8; b: u8; a: u8;
    group rgb = (r, g, b);
/*  ^ keyword */
    @componentwise group lit = (r, g);
/*  ^ attribute */
/*                 ^ keyword */
}
let ra = c.(r, a);
/*        ^ punctuation */
/*  ^ variable */
p.rgb = p.rgb |> map(curve.at);
/*        ^ property */
/*               ^ function */
let level = avg(p.rgb);
/*          ^ function */
const REC709 = (54, 183, 19);
let rgb = (n >> (24, 16, 8)) & 0xff;
/*           ^ operator */
/*                           ^ operator */
let luma = (rgb @ REC709) >> 8;
/*              ^ operator */
/*                        ^ operator */
@packed @swizzle("rgba")
/* <- attribute */
/*      ^ attribute */
struct Rgba { a: u8; b: u8; g: u8; r: u8; }
let c = Rgba.fromBits(n);
/*    ^ operator */
