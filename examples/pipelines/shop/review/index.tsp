/** L1: which orders a person looks at, and what happens to the rest. */

/** A person looks at big orders, and a new customer's order abroad. */
@agent("claude-opus-5-5", 2026-12-11)
function needsReview(priced: Priced, context ctx: Shop): bool => any(
    priced.total > ctx.reviewAbove,
    all(priced.order.customer.isNew, priced.order.shipTo.abroad),
);

/** A person looks at the order before it is charged. */
function review(priced: Priced, context ctx: Shop): !Checked {
    ??? "who is asked, and how long an order may wait for them"
}

/** Let through by the rules alone. */
@agent("claude-opus-5-5", 2026-12-11)
function approve(priced: Priced): Checked => Checked(priced, priced.order.payment, .Rules);
