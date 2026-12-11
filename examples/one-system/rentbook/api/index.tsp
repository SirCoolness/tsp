/** Level 1: recording a payment, the stages `recordPayment` names. */

/** The body the landlord's form posts. */
record PaymentForm(lease: LeaseId, amount: decimal(10, 2), paidOn: date, method: PayMethod);

/** What the form gets back. */
record Receipt(lease: LeaseId, paid: decimal(10, 2), owed: decimal(10, 2));

/** The JSON body, checked against the form's own schema. */
function parsePayment(req: HttpRequest): !PaymentForm {
    PaymentForm.parse(req.body) catch |e| Err(`bad payment: ${e}`)
}

/** The lease the payment is for. An unknown id is a 404, not a crash. */
async function findLease(form: PaymentForm): !Lease {
    (await Leases.get(form.lease)) orelse error.NotFound
}

/** Writes the payment and drops the cached balance, in one transaction. */
async function applyPayment(lease: Lease, form: PaymentForm, context ctx: Request): !Payment {
    let tx = try await db.begin();
    errdefer tx.rollback();
    let n = (try await Payments.where(sameDay(_, form))) |> len |> u8;
    let p = Payment(
        lease = Ref(lease.id),
        paidOn = form.paidOn,
        n = n,
        amount = form.amount,
        method = form.method,
    );
    try await tx.insert(p);
    try await tx.commit();
    Balances.drop(lease.id);
    p
}

/** A payment made on the form's lease on the form's day: the new one is numbered after them. */
function sameDay(p: Payment, form: PaymentForm): bool =>
    p.lease == form.lease && p.paidOn == form.paidOn;

/** What the lease owes now: rent for each month begun, less what was paid. */
async function balanceOf(lease: Lease): !decimal {
    let cached = Balances.get(lease.id);
    if (cached is Some(let b)) return b.owed;
    let months = monthsBegun(lease.term, today());
    let paid = (try await lease.payments)
        |> map(payment => payment.amount)
        |> sum;
    let owed = lease.rent * months - paid;
    Balance(lease.id, owed, now()) |> Balances.put;
    owed
}

/** The response: 201 and the receipt. */
function receipt(p: Payment, owed: decimal): HttpResponse {
    HttpResponse.json(201, Receipt(p.lease.id, p.amount, owed))
}

/** Months of the term begun by `day`, the first counted on its first day. */
function monthsBegun(term: range<date>, day: date): uint { ??? }
