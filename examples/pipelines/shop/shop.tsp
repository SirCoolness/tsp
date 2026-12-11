/** A small online shop taking orders, in three levels: this L0 flow a person decided, the flows an agent drew
 *  under it where a stage forks, and code where nothing is left to route. */

/** L0: an order, however it arrives, in; a receipt out. */
@user
flow intake(input, context ctx: Shop): !Receipt {
    order   = input |> switch {
        let order: Order    => order,
        let form: WebForm   => fromWebForm(form),
        let row: CsvRow     => fromCsv(row),
        let call: PhoneCall => fromCall(call),
    };
    lines   = order.lines |> filter(inStock, rest = backorder);
    priced  = (order, lines) |> price;
    checked = priced |> if (needsReview) { review } else { approve };
    paid    = checked |> switch checked.payment {
        .Card | .Wallet => charge,
        .Invoice        => invoice,
        .GiftCard       => redeem,
    };
    (paid, lines) |> fulfil
}
