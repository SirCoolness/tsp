package feed

import (
	"log"
	"sync"
)

// Hub fans ticks out to subscribers by symbol. A subscriber that can't keep up
// has ticks dropped, oldest first, rather than slowing the upstream reader.
type Hub struct {
	mu   sync.RWMutex
	subs map[uint32]map[*Client]struct{}
}

func NewHub() *Hub {
	return &Hub{subs: make(map[uint32]map[*Client]struct{})}
}

func (h *Hub) Subscribe(c *Client, symbol uint32) {
	h.mu.Lock()
	defer h.mu.Unlock()
	set, ok := h.subs[symbol]
	if !ok {
		set = make(map[*Client]struct{})
		h.subs[symbol] = set
	}
	set[c] = struct{}{}
}

func (h *Hub) Unsubscribe(c *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for symbol, set := range h.subs {
		delete(set, c)
		if len(set) == 0 {
			delete(h.subs, symbol)
		}
	}
}

func (h *Hub) Publish(t Tick) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.subs[t.Symbol] {
		select {
		case c.send <- t:
		default:
			// full: drop the oldest queued tick and queue this one
			select {
			case <-c.send:
				c.dropped++
			default:
			}
			select {
			case c.send <- t:
			default:
				log.Printf("client %s: still full, tick dropped", c.id)
			}
		}
	}
}

// Run reads frames from upstream until it closes.
func (h *Hub) Run(upstream <-chan []byte) {
	var lastSeq uint8
	first := true
	for frame := range upstream {
		for len(frame) >= TickSize {
			t, err := Decode(frame[:TickSize])
			frame = frame[TickSize:]
			if err != nil {
				log.Printf("bad frame: %v", err)
				continue
			}
			if !first && t.Seq != lastSeq+1 {
				log.Printf("gap: expected seq %d, got %d", lastSeq+1, t.Seq)
			}
			lastSeq, first = t.Seq, false
			h.Publish(t)
		}
	}
}
