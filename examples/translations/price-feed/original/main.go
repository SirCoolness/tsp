package main

import (
	"context"
	"log"
	"net"
	"net/http"
	"os"

	"example.com/ticks/feed"
	"github.com/google/uuid"
	"nhooyr.io/websocket"
)

func main() {
	hub := feed.NewHub()
	upstream := make(chan []byte, 1024)
	go readUpstream(os.Getenv("UPSTREAM_ADDR"), upstream)
	go hub.Run(upstream)

	http.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{CompressionMode: websocket.CompressionDisabled})
		if err != nil {
			return
		}
		if err := feed.Serve(r.Context(), hub, conn, uuid.NewString()); err != nil && context.Cause(r.Context()) == nil {
			log.Printf("client closed: %v", err)
		}
	})
	log.Fatal(http.ListenAndServe(":8080", nil))
}

func readUpstream(addr string, out chan<- []byte) {
	conn, err := net.Dial("tcp", addr)
	if err != nil {
		log.Fatalf("upstream: %v", err)
	}
	defer conn.Close()
	buf := make([]byte, feed.TickSize*128)
	for {
		n, err := conn.Read(buf)
		if err != nil {
			close(out)
			return
		}
		frame := make([]byte, n)
		copy(frame, buf[:n])
		out <- frame
	}
}
