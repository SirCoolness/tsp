/** Draws where players died on a map, as a heatmap over the map's image.
 * @param bounds MIN_X MIN_Y MAX_X MAX_Y: the world area the image covers */
@user /* original: heatmap.py, main and its argparse */ @main
function run(events: str, mapName: str, mapImage: str, *, bounds: (f32, f32, f32, f32), out: str = "heatmap.png"): !str {
    context let gpu = Gpu.standalone();
    deathHeatmap(
        events,
        GameMap(mapName, try Texture.load(mapImage), bounds),
        out,
    )
}

/** A game's death heatmap over its map image, binned and coloured on the GPU, distilled from Python and GLSL. */
flow deathHeatmap(events: str, map: GameMap, out: str, context gpu: Gpu): !str {
    deaths = (events, map.name) |> loadDeaths;
    counts = (deaths, map) |> binOnGpu;
    heat   = counts |> smooth |> normalise;
    image  = (map, heat) |> colour;
    (image, out, deaths) |> save
}

/** A map: its name, its image, and the world area the image covers. */
record GameMap(name: str, image: Texture, bounds: (f32, f32, f32, f32));

/** The look, as tuned: cells per side, smoothing, where the colour tops out, and how much the map shows through. */
@user /* original: heatmap.py, the constants */
record Look(grid: u32 = 256, sigma: f32 = 3.0, clipPercentile: f32 = 99.5, opacity: f32 = 0.65);
const LOOK = Look();

/** Where each player died on this map, from the event log. */
function loadDeaths(path: str, map: str): !list[vec2] {
    lines(path)
        |> map(DeathLine.parse)
        |> filter(event => event.type == "death" && event.map == map)
        |> map(event => vec2(event.x, event.y))
}
record DeathLine(type: str, map: str, x: f32 = 0.0, y: f32 = 0.0);

/** One thread per death adds one to its cell. */
async function binOnGpu(deaths: list[vec2], map: GameMap, context gpu: Gpu): !list[u32] {
    if (!deaths) return Err(`no deaths on ${map.name}`);
    let cells = gpu.buffer<Atomic<u32>>(LOOK.grid * LOOK.grid);
    Bin.compile(gpu).count.dispatch(
        {points: gpu.upload(deaths), cells, area: Area(map.bounds, LOOK.grid)},
        groups = (ceil_div(len(deaths), 64), 1, 1),
    );
    try await cells.read()
}

/** A gaussian blur over the grid, in cells. */
function smooth(counts: list[u32]): list[f32] <?python
    from scipy.ndimage import gaussian_filter
    import numpy as np
    return gaussian_filter(np.array(counts, dtype=np.float32).reshape(LOOK.grid, LOOK.grid), LOOK.sigma).ravel().tolist()
?>

/** 0 to 1, the hottest half percent all at 1. */
function normalise(heat: list[f32]): list[f32] {
    let hot: list[f32] = heat |> filter(cell => cell > 0);
    let top = if (hot) { percentile(hot, LOOK.clipPercentile) } else { 1.0 };
    heat |> map(cell => clamp(cell / top, 0.0, 1.0))
}

/** The map with the heat blended over it, drawn by one full-screen pass. */
function colour(map: GameMap, heat: list[f32], context gpu: Gpu): Texture {
    let out = gpu.texture<vec4>(*map.image.size());
    HeatOverlay.compile(gpu).draw(
        out,
        {
            base: map.image,
            heat: gpu.texture2d(heat, LOOK.grid, LOOK.grid),
            smooth: gpu.linearSampler,
            opacity: LOOK.opacity,
        },
        vertices = 4,
    );
    out
}

function save(image: Texture, path: str, deaths: list[vec2]): !str {
    try image.savePng(path);
    `${len(deaths)} deaths -> ${path}`
}
