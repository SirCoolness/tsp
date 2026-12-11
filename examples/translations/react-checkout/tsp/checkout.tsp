/** A React PWA checkout: steps, a reducer keyed by action, prices, and orders queued while offline, distilled. */

/** The steps in order, each with its title. */
@user /* original: types.ts, STEP_ORDER and STEP_TITLES */
enum Step: str {
    Cart = "Your cart",
    Shipping = "Shipping",
    Payment = "Payment",
    Review = "Review",
    Done = "Thank you",
}

/** Everything the screen holds. */
record CheckoutState {
    step: Step = .Cart;
    lines: list[CartLine] = [];
    address: ?Address = None;
    speed: Speed = .Standard;
    payment: ?PaymentDetails = None;
    submitting: bool = false;
    error: ?str = None;
    outcome: ?Outcome = None;
}

record CartLine(sku: str, name: str, qty: u16, unitPrice: decimal(10, 2));
record Address(
    name: str,
    line1: str,
    line2: ?str = None,
    city: str,
    postcode: str,
    country: str,
);
record PaymentDetails(method: PayMethod, token: str, last4: ?str = None);
enum PayMethod { Card, PayPal }

/** Shipping speeds and their prices; standard is free over $50. */
@user /* original: reducer.ts, SHIPPING_CENTS and FREE_SHIPPING_OVER_CENTS */
enum Speed: decimal { Standard = 4.99, Express = 12.99 }
const FREE_OVER: decimal = 50.00;

/** Everything the user and the network can do. */
enum Action {
    AddLine(line: CartLine)
    SetQty(sku: str, qty: u16)
    RemoveLine(sku: str)
    SetAddress(address: Address)
    SetSpeed(speed: Speed)
    SetPayment(payment: PaymentDetails)
    Next
    Back
    Submit
    Finished(outcome: Outcome)
}

/** How a submitted order ended. */
enum Outcome { Placed(orderId: str), Queued, Failed(error: str) }

/** One reducer per action: a new action won't compile without its entry. */
const reduce: {[k in Action]: (state: CheckoutState, data: k.Data) => CheckoutState} = {
    AddLine: (state, data) => state with {
        lines = if (state.lines |> map(line => line.sku == data.line.sku) |> any) {
            state.lines |> map(line => addQty(line, data.line))
        } else {
            [*state.lines, data.line]
        },
    },
    SetQty: (state, data) => state with {
        lines = state.lines
            |> filter(line => line.sku != data.sku || data.qty > 0)
            |> map(line => if (line.sku == data.sku) { line with { qty = data.qty } } else { line }),
    },
    RemoveLine: (state, data) => state with {
        lines = state.lines |> filter(line => line.sku != data.sku),
    },
    SetAddress: (state, data) => state with { address = Some(data.address) },
    SetSpeed: (state, data) => state with { speed = data.speed },
    SetPayment: (state, data) => state with { payment = Some(data.payment) },
    Next: (state, _) => if (blocker(state) is Some(let why)) {
        state with { error = Some(why) }
    } else {
        move(state, 1)
    },
    Back: (state, _) => move(state, -1),
    Submit: (state, _) => state with { submitting = true, error = None },
    Finished: (state, data) => switch data.outcome {
        Outcome.Failed(let e) => state with { submitting = false, error = Some(e) },
        let o => state with { submitting = false, outcome = Some(o), step = .Done },
    },
};

/** Why the user can't leave this step yet. */
@user /* original: reducer.ts, canLeave */
function blocker(s: CheckoutState): ?str {
    switch s.step {
        .Cart when !s.lines => Some("Your cart is empty."),
        .Shipping when !s.address => Some("Add a shipping address."),
        .Payment when !s.payment => Some("Add a payment method."),
        _ => None,
    }
}

function move(s: CheckoutState, by: i8): CheckoutState {
    let i = clamp(
        Step.cases.index(s.step) + by,
        0,
        len(Step.cases) - 1,
    );
    s with { step = Step.cases[i], error = None }
}

/** A line with more of its item, when it is the item added. */
function addQty(l: CartLine, added: CartLine): CartLine =>
    if (l.sku == added.sku) { l with { qty = l.qty + added.qty } } else { l };

/** The order's prices. */
function subtotal(s: CheckoutState): decimal =>
    s.lines |> map(line => line.qty * line.unitPrice) |> sum;
function shipping(s: CheckoutState): decimal {
    let free = s.speed == .Standard && subtotal(s) >= FREE_OVER;
    if (free) { 0 } else { s.speed.value }
}
function total(s: CheckoutState): decimal => subtotal(s) + shipping(s);

/** Places the order; offline, or when the network drops, it waits in the outbox for the service worker to send. */
@user /* original: submit.ts, the offline outbox and the 409 */
async function submitOrder(s: CheckoutState): Outcome {
    let address = s.address orelse return .Failed("Missing address or payment.");
    let payment = s.payment orelse return .Failed("Missing address or payment.");
    let req = OrderRequest(
        s.lines |> map(line => (line.sku, line.qty)),
        address,
        s.speed,
        payment.token,
        total(s),
        uuid(),
    );
    if (!navigator.onLine) return await queue(req);
    let res = (await api.post(
        "/api/orders",
        req,
        headers = {"idempotency-key": str(req.key)},
    )) catch |_| return await queue(req);
    switch res.status {
        409 => .Failed("Prices changed. Please review your cart."),
        let code when !res.ok => .Failed(`The order failed (${code}).`),
        _ => .Placed(
            try res.json<OrderCreated>().id catch |_| return .Failed("The order failed."),
        ),
    }
}

/** An order the service worker sends when the network is back. Kept in IndexedDB by its key. */
@document(.indexeddb, collection = "outbox")
record OrderRequest(
    lines: list[(str, u16)],
    address: Address,
    speed: Speed,
    paymentToken: str,
    expectedTotal: decimal,
    @key key: uuid,
);

record OrderCreated(id: str);

async function queue(req: OrderRequest): Outcome {
    await Outbox.put(req);
    await serviceWorker.sync("send-orders");
    .Queued
}
