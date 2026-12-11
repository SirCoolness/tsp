/** The data, once: each record names the stores it lives in, and every query, form and email reads these types. */

newtype TenantId = uuid;
newtype LeaseId = uuid;
newtype Email = str;

/** A person who rents. A Postgres row, searchable by name and unit. */
@table
@search(.meilisearch, index = "tenants")
record Tenant {
    @key id: TenantId;
    @searchable name: str;
    email: Email;
    @searchable @filterable unit: str;
    leases: many Lease.tenant;
}

/** Who rents which unit, from when, for how much, due on which day of the month. */
@table
record Lease {
    @key id: LeaseId;
    tenant: Ref<Tenant>;
    unit: str;
    rent: decimal(10, 2);
    dueDay: u8 = 1;
    lateFee: decimal(10, 2) = 50.00;
    term: range<date>;
    payments: many Payment.lease;
}

@index(Lease.dueDay)

/** Money in. The lease and the day it was paid are the key, with a number for two payments in a day. */
@table
record Payment {
    @key lease: Ref<Lease>;
    @key paidOn: date;
    @key n: u8;
    amount: decimal(10, 2);
    method: PayMethod;
}

/** How rent arrives. Stored as one jsonb column under its tag. */
enum PayMethod {
    Cash
    Check(number: str)
    Transfer(reference: str)
}

/** A lease's balance, cached for the dashboard for an hour. */
@cache(.redis)
record Balance {
    @key lease: LeaseId;
    owed: decimal(10, 2);
    @ttl(duration.hours(1)) asOf: instant;
}

/** A calendar month, as the dashboard heads it. */
record Month(year: u16, month: u8) {
    lazy name: str => date(this.year, this.month, 1).format("MMMM yyyy");
    lazy days: u8 => u8(date(this.year, this.month, 1).daysInMonth());
}

/** An amount as a reader says it: "$1,250.00". */
function money(x: decimal): str { ??? }

/** What an API call runs in: its id and the landlord who made it. Stages get it with nothing written. */
record Request(id: uuid, landlord: uuid, log: Log);

/** What the nightly job runs in. */
record Job(id: uuid, started: instant, log: Log);
