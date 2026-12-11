"""Where players died on a map, as a heatmap over the map's image.

Deaths are binned on the CPU with NumPy, smoothed, uploaded as a float texture,
and coloured by a fragment shader that blends the heat over the map.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import moderngl
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

GRID = 256          # heat cells per side
SIGMA = 3.0         # smoothing, in cells
CLIP_PERCENTILE = 99.5  # the hottest 0.5% all show as the top colour
OPACITY = 0.65


def load_deaths(path: Path, map_name: str) -> np.ndarray:
    """(x, y) of every death on this map, in world units."""
    points = []
    with path.open() as f:
        for line in f:
            e = json.loads(line)
            if e.get("type") == "death" and e.get("map") == map_name:
                points.append((e["x"], e["y"]))
    return np.array(points, dtype=np.float32).reshape(-1, 2)


def bin_deaths(points: np.ndarray, bounds: tuple[float, float, float, float]) -> np.ndarray:
    min_x, min_y, max_x, max_y = bounds
    heat, _, _ = np.histogram2d(
        points[:, 1], points[:, 0],
        bins=GRID,
        range=[[min_y, max_y], [min_x, max_x]],
    )
    heat = gaussian_filter(heat, sigma=SIGMA)
    top = np.percentile(heat[heat > 0], CLIP_PERCENTILE) if np.any(heat > 0) else 1.0
    return np.clip(heat / top, 0.0, 1.0).astype(np.float32)


def render(map_image: Path, heat: np.ndarray, out: Path) -> None:
    base = Image.open(map_image).convert("RGBA").transpose(Image.FLIP_TOP_BOTTOM)
    width, height = base.size

    ctx = moderngl.create_standalone_context()
    shaders = Path(__file__).parent / "shaders"
    prog = ctx.program(
        vertex_shader=(shaders / "fullscreen.vert").read_text(),
        fragment_shader=(shaders / "heat.frag").read_text(),
    )

    map_tex = ctx.texture((width, height), 4, base.tobytes())
    heat_tex = ctx.texture((GRID, GRID), 1, heat.tobytes(), dtype="f4")
    heat_tex.filter = (moderngl.LINEAR, moderngl.LINEAR)
    map_tex.use(location=0)
    heat_tex.use(location=1)
    prog["u_map"].value = 0
    prog["u_heat"].value = 1
    prog["u_opacity"].value = OPACITY

    quad = ctx.buffer(np.array([-1, -1, 1, -1, -1, 1, 1, 1], dtype="f4").tobytes())
    vao = ctx.vertex_array(prog, [(quad, "2f", "in_pos")])
    fbo = ctx.simple_framebuffer((width, height))
    fbo.use()
    vao.render(moderngl.TRIANGLE_STRIP)

    pixels = fbo.read(components=4)
    Image.frombytes("RGBA", (width, height), pixels).transpose(Image.FLIP_TOP_BOTTOM).save(out)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("events", type=Path)
    ap.add_argument("map_name")
    ap.add_argument("map_image", type=Path)
    ap.add_argument("--bounds", type=float, nargs=4, required=True, metavar=("MIN_X", "MIN_Y", "MAX_X", "MAX_Y"))
    ap.add_argument("--out", type=Path, default=Path("heatmap.png"))
    args = ap.parse_args()

    points = load_deaths(args.events, args.map_name)
    if len(points) == 0:
        raise SystemExit(f"no deaths on {args.map_name}")
    heat = bin_deaths(points, tuple(args.bounds))
    render(args.map_image, heat, args.out)
    print(f"{len(points)} deaths -> {args.out}")


if __name__ == "__main__":
    main()
