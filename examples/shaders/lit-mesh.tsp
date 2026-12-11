/** The camera every vertex is projected through. */
struct Camera {
    viewProj: mat4;
    eye: vec3;
}

/** One directional light. */
struct Light {
    dir: vec3;
    color: vec3;
}

/** A textured mesh lit by one light, with fog as a compile-time variant. */
@shader module LitMesh<comptime FOG: bool> {
    @group(0) @binding(0) uniform camera: Camera;
    @group(0) @binding(1) uniform light: Light;
    @group(1) @binding(0) texture albedo: texture2d<f32>;
    @group(1) @binding(1) sampler smooth: sampler;

    const FOG_COLOR = vec3(0.62, 0.70, 0.78);
    const SHINE: f32 = 32.0;

    /** One vertex as the mesh buffer stores it. */
    struct VertexIn {
        @location(0) pos: vec3;
        @location(1) normal: vec3;
        @location(2) uv: vec2;
    }

    /** Vertex out, fragment in. */
    struct Varyings {
        @builtin(position) clip: vec4;
        world: vec3;
        normal: vec3;
        uv: vec2;
    }

    @vertex
    function vs(v: VertexIn): Varyings {
        let world = vec4(v.pos, 1.0);
        Varyings(
            clip = camera.viewProj @ world,
            world = world.xyz,
            normal = normalize(v.normal),
            uv = v.uv,
        )
    }

    @fragment
    function fs(f: Varyings): @location(0) vec4 {
        let base = albedo.sample(smooth, f.uv).rgb;
        let toEye = normalize(camera.eye - f.world);
        let lambert = max(dot(f.normal, -light.dir), 0.0);
        let half = normalize(toEye - light.dir);
        let spec = dot(f.normal, half) |> max(0.0) |> pow(SHINE);
        let color = base * light.color * lambert
            + light.color * spec * 0.3
            + base * 0.05;
        let shaded = comptime if (FOG) {
            distance(f.world, camera.eye)
                |> smoothstep(10.0, 60.0, _)
                |> mix(color, FOG_COLOR, _)
        } else { color };
        vec4(shaded, 1.0)
    }
}
