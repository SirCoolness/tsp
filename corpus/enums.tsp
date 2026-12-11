/** Enums: backed, aliased, nested, payload types, folds and JSON storage. */
enum Step: int {
    Placed = 1
    Paid = 2
    alias Submitted = Placed
/*  ^ keyword */
}
@json(tag = "type")
/* <- attribute */
/*          ^ string */
enum Payment {
    Ach(routing: str, account: str)
    Card(last4: str)
    Wire
}
type Shipping = OrderEvent.Shipped.Data;
/* <- keyword */
/*   ^ type */
const apply: {[k in OrderEvent]: (s: OrderState, d: k.Data) => OrderState} = {
/*                ^ keyword */
/*                                                          ^ operator */
    Shipped: (s, d) => s with { shippedOn = d.on },
/*                       ^ keyword */
};
let state = events |> fold(OrderState(), apply);
/*                    ^ function */
enum Event {
    enum Billing { InvoiceSent(invoice: InvoiceId), PaymentFailed(reason: str) }
/*  ^ keyword */
/*       ^ type */
}
let e: Event = .Billing.InvoiceSent(invoice);
/*              ^ enum-member */
let s: Step = .Paid;
/*             ^ enum-member */
let handlers: {[k in Event]: Handler} = {
/*                 ^ keyword */
    Billing: { InvoiceSent: notifyCustomer, _: logOnly },
/*                                          ^ keyword */
    Delivery: { Packed: printLabel, Shipped: emailTracking },
    _: logOnly,
/*  ^ keyword */
};
