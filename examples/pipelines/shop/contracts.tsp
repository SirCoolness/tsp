/** The shop's contracts: what an order is at each step, and what the stages share. */

/** An amount in the shop's one currency. */
type Money = decimal(12, 2);

/** How a customer pays. */
enum PaidBy { Card, Wallet, Invoice, GiftCard }

/** Someone who orders. */
record Customer(id: uuid, email: str, isNew: bool);

/** Where an order goes. */
record Address(lines: list[str], country: str, abroad: bool);

/** One line of an order: a product and how many. */
record Line(sku: str, qty: u16, unitPrice: Money);

/** An order, whichever way it arrived. */
record Order(
    id: uuid,
    customer: Customer,
    lines: list[Line],
    payment: PaidBy,
    shipTo: Address,
    delivery: .Courier | .Pickup,
);

/** A checkout form as the web shop posts it. */
record WebForm(fields: dict[str, str], cart: list[Line]);

/** One row of a marketplace's CSV export. */
record CsvRow(cells: list[str]);

/** An order a person took on the phone, as they typed it in. */
record PhoneCall(takenBy: str, notes: str, lines: list[Line]);

/** An order with its total worked out. */
record Priced(order: Order, lines: list[Line], total: Money);

/** A priced order let through, and by what. */
record Checked(priced: Priced, payment: PaidBy, approvedBy: .Rules | .Person);

/** The money is the shop's. */
record Paid(order: Order, total: Money, ref: str, fee: Money);

/** What the customer gets at the end. */
record Receipt(order: uuid, total: Money, delivery: str);

/** What every stage of the shop runs with. */
record Shop(stock: Stock, processor: Processor, reviewAbove: Money);

/** The stock room's counts. */
interface Stock {
    onHand(sku: str): u32;
    reorder(sku: str, qty: u16): !void;
}

/** A processor's hold on the money, and its answer. */
record Auth(ref: str, held: Money, total: Money, paidBy: PaidBy, answer: .Approved | .Challenge | .Declined);

/** The card and wallet processor. */
interface Processor {
    authorise(total: Money, paidBy: PaidBy): !Auth;
    capture(auth: str, amount: Money): !str;
}
