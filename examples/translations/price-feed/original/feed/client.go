package feed

import (
	"context"
	"encoding/json"
	"time"

	"nhooyr.io/websocket"
)

const (
	sendQueue    = 256
	writeTimeout = 5 * time.Second
	pingEvery    = 20 * time.Second
	batchEvery   = 50 * time.Millisecond
)

type Client struct {
	id      string
	conn    *websocket.Conn
	send    chan Tick
	dropped int
}

type subscribeMsg struct {
	Op      string   `json:"op"`
	Symbols []uint32 `json:"symbols"`
}

func Serve(ctx context.Context, hub *Hub, conn *websocket.Conn, id string) error {
	c := &Client{id: id, conn: conn, send: make(chan Tick, sendQueue)}
	defer hub.Unsubscribe(c)
	defer conn.Close(websocket.StatusNormalClosure, "")

	go c.readLoop(ctx, hub)
	return c.writeLoop(ctx)
}

func (c *Client) readLoop(ctx context.Context, hub *Hub) {
	for {
		_, data, err := c.conn.Read(ctx)
		if err != nil {
			return
		}
		var msg subscribeMsg
		if json.Unmarshal(data, &msg) != nil || msg.Op != "subscribe" {
			continue
		}
		for _, s := range msg.Symbols {
			hub.Subscribe(c, s)
		}
	}
}

// writeLoop sends queued ticks in batches, one binary message per batch.
func (c *Client) writeLoop(ctx context.Context) error {
	ping := time.NewTicker(pingEvery)
	flush := time.NewTicker(batchEvery)
	defer ping.Stop()
	defer flush.Stop()
	batch := make([]byte, 0, TickSize*64)
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case t := <-c.send:
			buf := make([]byte, TickSize)
			t.Encode(buf)
			batch = append(batch, buf...)
		case <-flush.C:
			if len(batch) == 0 {
				continue
			}
			wctx, cancel := context.WithTimeout(ctx, writeTimeout)
			err := c.conn.Write(wctx, websocket.MessageBinary, batch)
			cancel()
			if err != nil {
				return err
			}
			batch = batch[:0]
		case <-ping.C:
			if err := c.conn.Ping(ctx); err != nil {
				return err
			}
		}
	}
}
