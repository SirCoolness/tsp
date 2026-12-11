/** One pixel packed in a u32: 0xRRGGBBAA. The first field takes the lowest bits, so alpha comes first. */
@packed @swizzle("rgba")
struct Rgba { a: u8; b: u8; g: u8; r: u8; }

/** 256 brightness bins for a photo, counted on the GPU. */
async function histogram(gpu: Gpu, photo: Texture): !list[u32] {
    let pixels: list[Rgba] = photo.pixels();
    let bins = gpu.buffer<Atomic<u32>>(256);
    Histogram.compile(gpu).count.dispatch(
        {pixels: gpu.upload(pixels), bins},
        groups = (ceil_div(len(pixels), 64), 1, 1),
    );
    try await bins.read()
}

/** Every thread reads one pixel and adds one to its brightness bin. */
@shader module Histogram {
    const REC709 = (54, 183, 19);                         /* Rec. 709 weights, out of 256 */

    @binding(0) storage pixels: list[Rgba];               /* a u32 each on the GPU; alpha unused */
    @binding(1) storage mut bins: list[Atomic<u32>];      /* every thread writes here, so atomic */

    @compute @workgroup(64)
    function count(@builtin(global_id) id: vec3<u32>) {
        if (id.x >= len(pixels)) return;
        let p = pixels[id.x];
        let luma = (p.rgb @ REC709) >> 8;
        bins[luma].add(1);
    }
}
