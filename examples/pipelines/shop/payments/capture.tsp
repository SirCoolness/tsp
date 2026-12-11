/** L2: takes the money an authorisation holds. */
@agent("claude-opus-5-5", 2026-12-11)
async function capture(cleared: Cleared, context ctx: Shop): !Captured {
    let amount = min(cleared.held, cleared.total);
    if (amount <= 0) return error.NothingToCapture;
    let fee = FEE[cleared.paidBy](amount);
    let ref = try await ctx.processor.capture(cleared.auth, amount);
    Captured(ref, amount, fee)
}

/** What the processor keeps. A new way to pay is a new row; invoices and gift cards never reach it. */
const FEE: {[k in PaidBy]: (amount: Money) => Money} = {
    Card:   amount => amount * 0.029 + 0.30,
    Wallet: amount => amount * 0.015,
    _:      amount => 0,
};
