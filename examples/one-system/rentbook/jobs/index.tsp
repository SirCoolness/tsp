/** Level 1: the nightly job, its start-up steps and the stages `nightly` names. */

/** The job's start-up, logged step by step. */
sequence startJob {
    "Open the database"   => Db.connect
    "Connect the cache"   => Cache.connect
    "Load the mail theme" => Mail.loadTheme
}

/** A lease that is late, and by how much. */
record Late(lease: Lease, tenant: Tenant, owed: decimal(10, 2), daysLate: u16);

/** What the night did. */
record NightReport(checked: uint, notices: uint, failed: list[str]);

/** Leases with rent due on or before today this month. */
async function leasesDue(today: date): !list[Lease] {
    try await Leases.where(lease => lease.dueDay <= today.day && today in lease.term)
}

/** The leases that owe more than nothing past the grace days. */
async function findLate(leases: list[Lease], today: date): !list[Late] {
    let late: list[Late] = [];
    for lease in leases {
        let owed = try await balanceOf(lease);
        let days = u16(today.day - lease.dueDay);
        if (owed > 0 && days >= GRACE_DAYS) late.append(Late(
            lease,
            try await lease.tenant.get(),
            owed + lease.lateFee,
            days,
        ));
    }
    late
}

const GRACE_DAYS: u16 = 5;

/** Sends one notice. A failed send is recorded, not fatal: the others still go. */
async function sendLateNotice(l: Late): !(str, bool) {
    let body = lateNotice(l.tenant, l.lease, l.owed, l.daysLate);
    let sent = (await Mail.send(
        l.tenant.email,
        subject = `Rent for ${l.lease.unit} is late`,
        markdown = body,
    )) catch |_| false;
    (l.tenant.name, sent)
}

/** Counts what was sent and names what wasn't. */
function summarise(results: list[(str, bool)]): NightReport {
    results
        |> (
            checked: len,
            notices: filter((_, ok) => ok) |> count,
            failed:  filter((_, ok) => !ok) |> map((name, _) => name),
        )
        |> NightReport
}
