/** L1: what is on the shelf, what is not, and what an order costs. Nothing here routes: all code. */

/** The stock room has enough of this line. */
@agent("claude-opus-5-5", 2026-12-11)
function inStock(line: Line, context ctx: Shop): bool => ctx.stock.onHand(line.sku) >= line.qty;

/** Lines the shelf can't fill, reordered from the supplier. */
@agent("claude-opus-5-5", 2026-12-11)
function backorder(lines: list[Line], context ctx: Shop): !void {
    lines |> map(line => ctx.stock.reorder(line.sku, line.qty));
}

/** The order's total, over the lines that will ship. */
@agent("claude-opus-5-5", 2026-12-11)
function price(order: Order, lines: list[Line]): Priced {
    Priced(order, lines, total) where {
        total = lines |> map(line => line.unitPrice * line.qty) |> sum;
    }
}
