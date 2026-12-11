/** The world area the grid covers. */
struct Area { min: vec2; max: vec2; grid: u32; }

/** Counts deaths into grid cells. */
@shader module Bin {
    @binding(0) storage points: list[vec2];
    @binding(1) storage mut cells: list[Atomic<u32>];
    @binding(2) uniform area: Area;

    @compute @workgroup(64)
    function count(@builtin(global_id) g: vec3<u32>) {
        if (g.x >= len(points)) return;
        let t = (points[g.x] - area.min) / (area.max - area.min);
        if (any(t < vec2(0.0)) || any(t >= vec2(1.0))) return;
        let cell = vec2<u32>(t * f32(area.grid));
        cells[cell.y * area.grid + cell.x].add(1);
    }
}

/** A full-screen quad that blends the heat's colour over the map. */
@shader module HeatOverlay {
    @binding(0) texture base: texture2d<f32>;
    @binding(1) texture heat: texture2d<f32>;
    @binding(2) sampler smooth: sampler;
    @binding(3) uniform opacity: f32;

    /** The ramp, as tuned: blue, cyan, green, yellow, red. */
    @user /* original: shaders/heat.frag, ramp */
    const STOPS: [vec3; 5] = [
        vec3(0.10, 0.20, 0.80),
        vec3(0.00, 0.80, 0.90),
        vec3(0.20, 0.85, 0.30),
        vec3(1.00, 0.85, 0.10),
        vec3(0.95, 0.15, 0.10),
    ];

    /** Vertex out, fragment in. */
    struct Varyings {
        @builtin(position) clip: vec4;
        uv: vec2;
    }

    @vertex
    function vs(@builtin(vertex_index) i: u32): Varyings {
        let pos = vec2(f32(i & 1) * 2.0 - 1.0, f32(i >> 1) * 2.0 - 1.0);
        Varyings(clip = vec4(pos, 0.0, 1.0), uv = pos * 0.5 + 0.5)
    }

    @fragment
    function fs(v: Varyings): @location(0) vec4 {
        let h = heat.sample(smooth, v.uv).r;
        let alpha = smoothstep(0.02, 0.25, h) * opacity;
        mix(base.sample(smooth, v.uv).rgb, ramp(h), alpha) |> vec4(1.0)
    }

    function ramp(t: f32): vec3 {
        let x = clamp(t, 0.0, 1.0) * 4.0;
        let i = u32(floor(x));
        if (i >= 4) return STOPS[4];
        mix(STOPS[i], STOPS[i + 1], fract(x))
    }
}
