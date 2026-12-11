#version 330
uniform sampler2D u_map;
uniform sampler2D u_heat;
uniform float u_opacity;
in vec2 v_uv;
out vec4 fragColor;

// A five-stop ramp: transparent blue, cyan, green, yellow, red.
vec3 ramp(float t) {
    const vec3 stops[5] = vec3[5](
        vec3(0.10, 0.20, 0.80),
        vec3(0.00, 0.80, 0.90),
        vec3(0.20, 0.85, 0.30),
        vec3(1.00, 0.85, 0.10),
        vec3(0.95, 0.15, 0.10)
    );
    float x = clamp(t, 0.0, 1.0) * 4.0;
    int i = int(floor(x));
    if (i >= 4) return stops[4];
    return mix(stops[i], stops[i + 1], fract(x));
}

void main() {
    vec4 base = texture(u_map, v_uv);
    float heat = texture(u_heat, v_uv).r;
    float alpha = smoothstep(0.02, 0.25, heat) * u_opacity;
    fragColor = vec4(mix(base.rgb, ramp(heat), alpha), 1.0);
}
