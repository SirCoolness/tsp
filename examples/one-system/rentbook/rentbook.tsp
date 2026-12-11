/** Rentbook, a rent book for small landlords, whole in one language: schema, stores, API, job, email, screen and shader.
 *  Level 0: the two ways money and time move through it. Each stage opens one level down. */
flow recordPayment(req: HttpRequest, context ctx: Request): !HttpResponse {
    body    = req |> parsePayment;
    lease   = body |> findLease;
    payment = (lease, body) |> applyPayment;
    balance = lease |> balanceOf;
    (payment, balance) |> receipt
}

/** Every night: who is late, what they owe, and the email that tells them. */
flow nightly(today: date, context ctx: Job): !NightReport {
    leases  = today |> leasesDue;
    late    = (leases, today) |> findLate;
    notices = late |> map(sendLateNotice);
    notices |> summarise
}
