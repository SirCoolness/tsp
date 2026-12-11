/** Taking a payment: error unions, `try`, `orelse`, `catch`, `defer` and `errdefer`, enums that carry data. */

newtype OrderId = uuid;
newtype Cents = int;

/** How the customer pays. Stored as one JSON value under its tag. */
@json(tag = "type")
enum Method {
    Card(last4: str, token: str)
    Bank(routing: str, account: str)
    Wallet(provider: WalletProvider, id: str)
}

/** The wallets taken. */
enum WalletProvider { Apple, Google }

/** The ways a charge fails that the caller acts on. */
type ChargeError = error.Declined | error.Expired | error.Limit;

/** Charges an order: the order row is locked for the whole call, and its hold is released if anything fails. */
async function pay(order: OrderId, method: Method): !Receipt {
    let lock = try await Orders.lock(order);
    defer lock.release();
    let o = try await Orders[order];
    if (o.paid) return Err(`order ${order} is already paid`);
    let hold = try await Holds.place(o.total);
    errdefer Holds.release(hold);
    let charge = try await charge(method, o.total);
    try await Orders.markPaid(order, charge.id);
    Receipt(order, charge.id, o.total)
}

/** One charge with the processor. The errors it can return are part of its contract. */
async function charge(method: Method, amount: Cents): ChargeError!Charge {
    switch method {
        Method.Card(let last4, let token) =>
            try await cards.charge(token, amount),
        Method.Bank(let routing, let account) =>
            try await ach.debit(routing, account, amount),
        Method.Wallet(.Apple, let id) => try await applePay.charge(id, amount),
        Method.Wallet(.Google, let id) =>
            try await googlePay.charge(id, amount),
    }
}

/** What the checkout page says about a failed payment. */
async function payOrExplain(order: OrderId, method: Method): str {
    let r = (await pay(order, method)) catch |e| return switch e {
        error.Declined => "Your bank declined the card.",
        error.Expired => "The card has expired.",
        error.Limit => "That's over the card's limit.",
        Err(let m) => { log(m); "Something went wrong; you were not charged." },
        _ => "Something went wrong; you were not charged.",
    };
    `Paid. Receipt ${r.charge}.`
}

/** The card's last four digits, or None for other methods. */
function last4(m: Method): ?str {
    if (m is Method.Card(let last4, _)) return Some(last4);
    None
}

/** The display name of an order's method, "card" when the order has none on file. */
function methodName(o: Order): str {
    let m = o.method orelse return "card";
    m.tag.name.lower()
}

/** An order as the shop stores it. */
@table
record Order {
    @key id: OrderId;
    total: Cents;
    paid: bool = false;
    method: ?Method = None;
}

/** A finished payment. */
record Receipt(order: OrderId, charge: str, amount: Cents);

/** A charge the processor accepted. */
record Charge(id: str, amount: Cents);
