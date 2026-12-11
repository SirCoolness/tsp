/** An audit trail built by the compiler: a "before" type made from any table's fields, and timing wrappers. */
@attribute record audited(level: AuditLevel = .Basic);

/** How much an audit row keeps. */
enum AuditLevel { Basic, Full }

/** A customer row, audited in full. */
@table @audited(level = .Full)
record Customer {
    @key id: uuid;
    name: str;
    email: str;
    storageQuota: u64;
}

/** T's fields with a prefix, each made optional: the old values beside the new. */
comptime function prefixed<T>(prefix: str): type {
    reflect<T>().fields
        |> map(field => Field(`${prefix}${field.name}`, Type.optional(field.type)))
        |> Type.record
}

type CustomerBefore = prefixed<Customer>("old_");

/** One change to a customer: who, when, and the values before it. */
record CustomerChange(id: uuid, at: instant, before: CustomerBefore);

/** The fields an audit of level Full keeps, read from the attributes at compile time. */
comptime function auditedFields<T>(): list[str] {
    let level = reflect<T>().attrs(@audited)[0].level;
    reflect<T>().fields
        |> filter(field => level == .Full || field.has(@key))
        |> map(field => field.name)
}

/** Saves a customer and its change row; timed, and retried on a lost connection. */
@wrap(timed)
@wrap(retry(times = 3))
async function saveCustomer(c: Customer, old: Customer): !void {
    let change = CustomerChange(
        c.id,
        now(),
        CustomerBefore(
            old_name = old.name,
            old_email = old.email,
            old_storageQuota = old.storageQuota,
        ),
    );
    try await Customers.upsert(c);
    try await CustomerChanges.insert(change);
}

/** Logs how long each call took. */
function timed<F extends callable>(original: F): F => (*args) => {
    let start = now();
    let result = original(*args);
    log(`${nameof(original)} took ${now() - start}`);
    result
};

/** Calls again on an error, up to `times` tries in all. */
function retry(times: u8): <F extends callable>(original: F) => F { ??? }
