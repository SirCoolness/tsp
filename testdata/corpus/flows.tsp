/** Flows, inline flows and fan-outs, sequences, labels and the ordered merge of streams. */
flow publishVideo(upload: Upload, context ctx: JobContext): !Listing {
/* <- keyword */
/*   ^ function */
/*                                ^ keyword */
    probes = upload.files |> map(probeFile(_, upload));
/*                           ^ function */
    (probes, upload) |> publishListing
}
sequence boot {
/* <- keyword */
    "Read the command line" => CommandLine.read
/*  ^ string */
}
function connect(dev: Device): !Session {
    open: {
/*  ^ label */
        try dev.open();
    }
    goto open;
/*  ^ keyword */
    Session(dev)
}
let timeline = merge(shipEvents, refundEvents, by = e => e.at);
/*             ^ function */
/*                                                    ^ operator */
ts
    |> map(pack)
    |> (
/*  ^ operator */
        header: count |> Header.forCount,
/*            ^ punctuation */
/*                    ^ operator */
        body:   bytes.concat,
    )
    |> socket.sendFramed;
let sent = flow {
/*         ^ keyword */
/*              ^ punctuation */
    packed = ts |> map(pack);
/*              ^ operator */
    header = packed |> count |> Header.forCount;
    body   = packed |> bytes.concat;
    (header, body) |> socket.sendFramed
};
/** Branches and filters in a flow, a type switch on its input, and an `if` on the value's field. */
flow intake(input, context ctx: Shop): !Receipt {
/* <- keyword */
    order   = input |> switch {
/*                     ^ keyword */
        let order: Order  => order,
/*      ^ keyword */
/*          ^ variable */
/*                 ^ type */
/*                        ^ operator */
        let form: WebForm => fromWebForm(form),
    };
    lines   = order.lines |> filter(inStock, rest = backorder);
/*                           ^ function */
/*                                                ^ operator */
    priced  = (order, lines) |> price;
    checked = priced |> if (needsReview) { review } else { approve };
/*                      ^ keyword */
/*                                                  ^ keyword */
    held    = checked |> if (_.total > 1000) { hold };
/*                           ^ keyword */
    paid    = held |> switch held.payment {
/*                    ^ keyword */
        .Card | .Wallet => charge,
/*               ^ enum-member */
/*            ^ operator */
/*                      ^ operator */
        .Invoice        => invoice |> awaitTransfer,
/*                                 ^ operator */
    };
    (paid, lines) |> fulfil
}
flow load(input: Order | WebForm): !Order {
/*                     ^ operator */
/*                       ^ type */
    input |> switch { let order: Order => order, let form: WebForm => fromWebForm(form) }
}
