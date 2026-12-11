/** A binary sensor packet: a 12-byte header with a packed flags byte, read and written by layout. */

/** What the payload holds. Backed by one byte. */
enum Kind: u8 { Reading = 1, Batch = 2, Heartbeat = 3 }

/** One byte, bit by bit. */
@packed struct Flags {
    compressed: bool;
    level: u3;
    channel: u4;
}

/** The header every packet starts with: 12 bytes, little-endian. */
struct Header {
    magic: u32;
    version: u16;
    flags: Flags;
    kind: Kind;
    length: u32;
}

const MAGIC: u32 = 0x53_4E_53_31;

/** Reads a packet's header and payload, checking the magic and the length. */
function readPacket(buf: bytes): !(Header, bytes) {
    if (len(buf) < sizeof(Header)) return error.Short;
    let h = try Header.unpack(buf[0:12], endian = .little);
    if (h.magic != MAGIC) return error.BadMagic;
    let body = buf[12:12 + h.length];
    if (len(body) != h.length) return error.Short;
    (h, body)
}

/** A reading's payload: a sensor id, a timestamp in ms and a value, big-endian as the sensor sends it. */
function readingOf(body: bytes): (u16, u64, f32) {
    let sensor, at, value = unpack(">HQf", body[0:14]);
    (sensor, at, value)
}

/** A heartbeat for a channel: a header and no payload. */
function heartbeat(channel: u4): bytes {
    let h = Header(
        magic = MAGIC,
        version = 1,
        flags = Flags(compressed = false, level = 0, channel = channel),
        kind = .Heartbeat,
        length = 0,
    );
    h |> pack
}
