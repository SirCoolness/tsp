/** A shop's events as one nested enum: groups, a nested handler table with defaults, and a fold into state. */
enum ShopEvent {
    enum Order {
        Placed(order: OrderId, total: Cents)
        Paid(order: OrderId)
        Refunded(order: OrderId, amount: Cents)
    }
    enum Stock {
        Low(sku: str, left: u32)
        Out(sku: str)
    }
    Unknown(raw: json)
}

/** What a handler does with one event. */
type Handler = (e: ShopEvent) => !void;

/** One handler per event; `_` covers the rest of its group, or every group added later. */
const handlers: {[k in ShopEvent]: Handler} = {
    Order: { Placed: sendConfirmation, Refunded: sendRefundNote, _: logOnly },
    Stock: notifyBuyer,
    _: logOnly,
};

/** Runs an event through its handler. */
function handle(e: ShopEvent): !void {
    try handlers[e](e)
}

/** The day's takings, folded from its events: one reducer per order event. */
record Takings(placed: Cents = 0, paid: uint = 0, refunded: Cents = 0);

const apply: {[k in ShopEvent.Order]: (takings: Takings, data: k.Data) => Takings} = {
    Placed: (takings, data) => takings with { placed = takings.placed + data.total },
    Paid: (takings, _) => takings with { paid = takings.paid + 1 },
    Refunded: (takings, data) => takings with { refunded = takings.refunded + data.amount },
};

/** The takings for a day's events: order events only. */
function takings(events: list[ShopEvent]): Takings {
    events |> filter(event => event is ShopEvent.Order) |> fold(Takings(), apply)
}

/** A one-line description for the activity feed. */
function describe(e: ShopEvent): str {
    switch e {
        ShopEvent.Order.Refunded(let order, let amount) => `refunded ${amount} on ${order}`,
        let o: ShopEvent.Order => `order event: ${o.tag.name}`,
        ShopEvent.Stock.Out(let sku) => `${sku} is out`,
        ShopEvent.Stock.Low(let sku, let left) when left < 5 =>
            `${sku}: ${left} left`,
        _ => "other",
    }
}

function sendConfirmation(e: ShopEvent): !void { ??? }
function sendRefundNote(e: ShopEvent): !void { ??? }
function notifyBuyer(e: ShopEvent): !void { ??? }
function logOnly(e: ShopEvent): !void { ??? }
