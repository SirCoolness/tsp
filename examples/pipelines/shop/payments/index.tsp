/** L1: the three ways an order is paid. A card or wallet, and an invoice, fork on what comes back, so they are
 *  flows; a gift card doesn't, so it is code. */

/** An authorisation the shop may capture. */
record Cleared(auth: str, held: Money, total: Money, paidBy: PaidBy);

/** The money taken: the processor's reference, the amount and its fee. */
record Captured(ref: str, amount: Money, fee: Money);

/** L1: a card or wallet payment. The processor's answer picks the path. */
@agent("claude-opus-5-5", 2026-12-11)
flow charge(checked: Checked, context ctx: Shop): !Paid {
    auth     = checked |> authorise;
    cleared  = auth |> switch auth.answer {
        .Approved  => accept,
        .Challenge => challenge,
        .Declined  => refuse,
    };
    captured = cleared |> capture;
    (checked, captured) |> markPaid
}

/** L1: an order paid by invoice. What arrives, and when, picks the path. */
@agent("claude-opus-5-5", 2026-12-11)
flow invoice(checked: Checked, context ctx: Shop): !Paid {
    sent     = checked |> sendInvoice;
    transfer = sent |> awaitTransfer;
    settled  = transfer |> switch transfer.status {
        .Received => settle,
        .Short    => askForRest,
        .Expired  => cancelUnpaid,
    };
    (checked, settled) |> markPaid
}

/** A gift card's balance pays the order whole, or the order is refused. */
@agent("claude-opus-5-5", 2026-12-11)
function redeem(checked: Checked, context ctx: Shop): !Paid {
    ??? "a part-paid gift card: the rest by card, or refused"
}

/** The processor's hold, asked for the order's total. */
@agent("claude-opus-5-5", 2026-12-11)
function authorise(checked: Checked, context ctx: Shop): !Auth => ctx.processor.authorise(checked.priced.total, checked.payment);

/** An approved hold, ready to capture. */
@agent("claude-opus-5-5", 2026-12-11)
function accept(auth: Auth): Cleared => Cleared(auth.ref, auth.held, auth.total, auth.paidBy);

/** A declined card ends the flow with its error. */
@agent("claude-opus-5-5", 2026-12-11)
function refuse(auth: Auth): !Cleared => error.Declined;

/** The customer confirms with their bank. */
function challenge(auth: Auth): !Cleared {
    ??? "the customer confirms with their bank; not designed"
}

/** The order marked paid, with what the processor kept. */
@agent("claude-opus-5-5", 2026-12-11)
function markPaid(checked: Checked, captured: Captured): Paid =>
    Paid(checked.priced.order, captured.amount, captured.ref, captured.fee);

/** An invoice sent, and when it is due. */
record Sent(invoice: str, due: date);

/** What came in against an invoice. */
record Transfer(invoice: str, amount: Money, status: .Received | .Short | .Expired);

function sendInvoice(checked: Checked, context ctx: Shop): !Sent { ??? "the invoice's layout, and its terms" }

function awaitTransfer(sent: Sent, context ctx: Shop): !Transfer { ??? "how the bank feed is matched to an invoice" }

function settle(transfer: Transfer): Captured { ??? }

function askForRest(transfer: Transfer, context ctx: Shop): !Captured { ??? "how long the shop waits for the rest" }

function cancelUnpaid(transfer: Transfer, context ctx: Shop): !Captured { ??? "the order released, and the customer told" }
