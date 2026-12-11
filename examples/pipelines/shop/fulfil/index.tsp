/** L1: a paid order packed and sent. How it is delivered picks the path, and a big order gets a note. */
@agent("claude-opus-5-5", 2026-12-11)
flow fulfil(paid: Paid, lines: list[Line], context ctx: Shop): !Receipt {
    parcels = lines |> packParcels;
    sent    = parcels |> switch paid.order.delivery {
        .Courier => bookCourier,
        .Pickup  => holdForPickup,
    };
    noted   = paid |> if (_.total > 500) { addNote };
    (noted, sent) |> receipt
}

/** Parcels as the packing bench made them up. */
record Parcel(lines: list[Line], weightGrams: u32);

/** Where the parcels went: a tracking link, or the shelf they wait on. */
record Dispatch(parcels: list[Parcel], note: str);

function packParcels(lines: list[Line], context ctx: Shop): !list[Parcel] { ??? "which lines share a box" }

function bookCourier(parcels: list[Parcel], context ctx: Shop): !Dispatch { ??? "which courier, by weight and country" }

function holdForPickup(parcels: list[Parcel], context ctx: Shop): !Dispatch { ??? "the shelf, and how long it is held" }

/** A big order gets a handwritten note in its box. */
function addNote(paid: Paid, context ctx: Shop): Paid { ??? "who writes it, and what it says" }

/** The receipt the customer is sent. */
@agent("claude-opus-5-5", 2026-12-11)
function receipt(paid: Paid, sent: Dispatch): Receipt => Receipt(paid.order.id, paid.total, sent.note);
