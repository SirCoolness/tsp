/** One frame on the GPU: blur the photo, count its brightness, then draw the lit mesh over it. */
async function renderFrame(gpu: Gpu, scene: Scene, photo: Texture, target: Texture): !FrameStats {
    let soft = try await blur(gpu, photo, radius = 6);
    let bins = try await histogram(gpu, photo);
    let mesh = if (scene.foggy) {
        LitMesh<FOG = true>.compile(gpu)
    } else {
        LitMesh<FOG = false>.compile(gpu)
    };
    mesh.draw(
        target,
        {
            camera: scene.camera,
            light: scene.sun,
            albedo: soft,
            smooth: gpu.linearSampler,
        },
        vertices = scene.mesh,
    );
    FrameStats(bins = bins, exposure = exposureFrom(bins))
}

/** What the frame reports back to the camera's auto exposure. */
record FrameStats(bins: list[u32], exposure: f32);

/** What a frame draws. */
record Scene {
    camera: Camera;
    sun: Light;
    mesh: Mesh;
    foggy: bool;
}

/** The middle of the brightness range: the bin where half the pixels are darker. */
function exposureFrom(bins: list[u32]): f32 {
    let half = sum(bins) // 2;
    let seen: u32 = 0;
    for i, bin in enumerate(bins) {
        seen += bin;
        if (seen >= half) return f32(i) / 255.0;
    }
    1.0
}
