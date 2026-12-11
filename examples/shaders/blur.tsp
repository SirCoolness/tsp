/** A box blur in two passes, rows then columns, each through workgroup memory. */
async function blur(gpu: Gpu, photo: Texture, radius: u32): !Texture {
    let w, h = photo.size();
    let across = gpu.texture<vec4>(w, h);
    let out = gpu.texture<vec4>(w, h);
    let kernel = Blur<RADIUS = 6>.compile(gpu);
    if (radius != 6) return Err(`only radius 6 is compiled, asked for ${radius}`);
    kernel.horizontal.dispatch(
        {src: photo, dst: across},
        groups = (ceil_div(w, 64), h, 1),
    );
    kernel.vertical.dispatch(
        {src: across, dst: out},
        groups = (w, ceil_div(h, 64), 1),
    );
    out
}

/** Each group of 64 threads loads its strip plus a margin once, waits, then averages from shared memory. */
@shader module Blur<comptime RADIUS: u32 = 4> {
    @binding(0) texture src: texture2d<f32>;
    @binding(1) storage dst: texture2d<vec4> write;

    workgroup let strip: [vec4; 64 + 2 * RADIUS];

    @compute @workgroup(64, 1)
    function horizontal(@builtin(global_id) g: vec3<u32>, @builtin(local_id) l: vec3<u32>) {
        let size = vec2<i32>(src.size());
        let x = i32(g.x) - i32(RADIUS);
        strip[l.x] = vec2(clamp(x, 0, size.x - 1), i32(g.y)) |> src.load;
        if (l.x < 2 * RADIUS) {
            strip[l.x + 64] = vec2(min(x + 64, size.x - 1), i32(g.y))
                |> src.load;
        }
        barrier();                                     /* every thread has loaded its pixel */
        if (i32(g.x) < size.x) dst.store(g.xy, average(l.x));
    }

    @compute @workgroup(1, 64)
    function vertical(@builtin(global_id) g: vec3<u32>, @builtin(local_id) l: vec3<u32>) {
        let size = vec2<i32>(src.size());
        let y = i32(g.y) - i32(RADIUS);
        strip[l.y] = vec2(i32(g.x), clamp(y, 0, size.y - 1)) |> src.load;
        if (l.y < 2 * RADIUS) {
            strip[l.y + 64] = vec2(i32(g.x), min(y + 64, size.y - 1))
                |> src.load;
        }
        barrier();
        if (i32(g.y) < size.y) dst.store(g.xy, average(l.y));
    }

    /** The mean of the 2 * RADIUS + 1 pixels centred on `at` in the strip. */
    function average(at: u32): vec4 {
        let total = vec4(0.0);
        for i in 0..=2 * RADIUS { total += strip[at + i]; }
        total / f32(2 * RADIUS + 1)
    }
}
