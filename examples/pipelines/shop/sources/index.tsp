/** L1: the ways an order arrives, each turned into an Order. Only the web form is designed so far. */

/** A checkout form's fields, read into an order. */
@agent("claude-opus-5-5", 2026-12-11)
function fromWebForm(form: WebForm): !Order {
    Order(
        id = uuid.new(),
        customer = try Customer.parse(form.fields["customer"]),
        lines = form.cart,
        payment = try PaidBy.parse(form.fields["payment"]),
        shipTo = try Address.parse(form.fields["shipTo"]),
        delivery = if (form.fields.get("pickup") == "yes") { .Pickup } else { .Courier },
    )
}

/** One row of a marketplace's CSV export, as an order. */
function fromCsv(row: CsvRow): !Order {
    ??? "the marketplace's column order, and how it names products"
}

/** A phone order, as the person who took it typed it in. */
function fromCall(call: PhoneCall): !Order {
    ??? "who checks what was typed, and how the customer is found"
}
