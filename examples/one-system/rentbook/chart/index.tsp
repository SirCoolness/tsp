/** Level 1: the dashboard's chart: a compute pass sums payments into days, a draw pass turns days into bars. */
async function drawDaily(gpu: Gpu, payments: list[Payment], days: u8, target: Texture) {
    let rows = payments
        |> map(payment => (u32(payment.paidOn.day - 1), u32(payment.amount * 100)))
        |> list;
    let totals = gpu.buffer<Atomic<u32>>(31);
    DailyTotals.compile(gpu).sum.dispatch(
        {payments: gpu.upload(rows), totals},
        groups = (ceil_div(len(rows), 64), 1, 1),
    );
    let top = (try await totals.read()) |> max |> f32;
    Bars.compile(gpu).draw(
        target,
        {totals, style: BarStyle(days = f32(days), top = top)},
        instances = u32(days),
    );
}

/** Each thread adds one payment's cents to its day. */
@shader module DailyTotals {
    @binding(0) storage payments: list[(u32, u32)];
    @binding(1) storage mut totals: list[Atomic<u32>];

    @compute @workgroup(64)
    function sum(@builtin(global_id) g: vec3<u32>) {
        if (g.x >= len(payments)) return;
        let day, cents = payments[g.x];
        totals[day].add(cents);
    }
}

/** How the bars are laid out. */
struct BarStyle {
    days: f32;
    top: f32;
}

/** One instanced quad per day, its height the day's total over the month's top. */
@shader module Bars {
    @group(0) @binding(0) storage totals: list[u32];
    @group(0) @binding(1) uniform style: BarStyle;

    /** A quad's corner and which day it is. */
    struct BarIn {
        @location(0) corner: vec2;
        @builtin(instance) day: u32;
    }

    /** Vertex out, fragment in. */
    struct BarOut {
        @builtin(position) clip: vec4;
        height: f32;
    }

    @vertex
    function vs(v: BarIn): BarOut {
        let h = f32(totals[v.day]) / max(style.top, 1.0);
        let x = (f32(v.day) + v.corner.x * 0.8) / style.days * 2.0 - 1.0;
        let y = v.corner.y * h * 2.0 - 1.0;
        BarOut(clip = vec4(x, y, 0.0, 1.0), height = h)
    }

    @fragment
    function fs(b: BarOut): @location(0) vec4 {
        mix(
            vec3(0.31, 0.80, 0.77),
            vec3(1.0, 0.80, 0.42),
            b.height,
        ) |> vec4(1.0)
    }
}
