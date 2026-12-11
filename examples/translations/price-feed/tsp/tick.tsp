/** A tick on the wire: 24 bytes, big-endian. The layout is the struct; nothing reads or writes it by hand. */
@user /* original: frame.go, the layout comment and Encode / Decode */
struct Tick {
    symbol: u32;
    time: u64;
    price: f64;
    lots: u16;
    flags: TickFlags;
    seq: u8;
}

/** One byte: what the tick is, and which venue sent it. */
@packed struct TickFlags {
    trade: bool;
    bid: bool;
    ask: bool;
    venue: u5;
}
