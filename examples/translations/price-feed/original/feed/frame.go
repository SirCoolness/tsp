package feed

import (
	"encoding/binary"
	"errors"
	"math"
)

// A tick on the wire: 24 bytes, big-endian.
//
//	0  u32  symbol id
//	4  u64  time, unix nanoseconds
//	12 f64  price
//	20 u16  size, in lots
//	22 u8   flags: bit 0 trade, bit 1 bid, bit 2 ask, bits 3-7 venue
//	23 u8   sequence, wraps at 256
const TickSize = 24

type Tick struct {
	Symbol uint32
	TimeNs uint64
	Price  float64
	Lots   uint16
	Trade  bool
	Bid    bool
	Ask    bool
	Venue  uint8
	Seq    uint8
}

var ErrShortFrame = errors.New("frame shorter than a tick")

func (t Tick) Encode(buf []byte) {
	binary.BigEndian.PutUint32(buf[0:], t.Symbol)
	binary.BigEndian.PutUint64(buf[4:], t.TimeNs)
	binary.BigEndian.PutUint64(buf[12:], math.Float64bits(t.Price))
	binary.BigEndian.PutUint16(buf[20:], t.Lots)
	var flags uint8
	if t.Trade {
		flags |= 1
	}
	if t.Bid {
		flags |= 2
	}
	if t.Ask {
		flags |= 4
	}
	flags |= (t.Venue & 0x1f) << 3
	buf[22] = flags
	buf[23] = t.Seq
}

func Decode(buf []byte) (Tick, error) {
	if len(buf) < TickSize {
		return Tick{}, ErrShortFrame
	}
	flags := buf[22]
	return Tick{
		Symbol: binary.BigEndian.Uint32(buf[0:]),
		TimeNs: binary.BigEndian.Uint64(buf[4:]),
		Price:  math.Float64frombits(binary.BigEndian.Uint64(buf[12:])),
		Lots:   binary.BigEndian.Uint16(buf[20:]),
		Trade:  flags&1 != 0,
		Bid:    flags&2 != 0,
		Ask:    flags&4 != 0,
		Venue:  flags >> 3,
		Seq:    buf[23],
	}, nil
}
