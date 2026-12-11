/**
 * A Go WebSocket price feed: binary ticks from upstream fanned out by symbol, slow clients dropping their oldest, distilled.
 * @param upstreamAddr host:port of the upstream tick feed
 * @param port where clients connect, at /ws
 */
@main
async function serveFeed(*, @env("UPSTREAM_ADDR") upstreamAddr: str, port: u16 = 8080): !void {
    spawn run(try Tcp.connect(upstreamAddr) |> frames(Tick) |> checkSequence);
    try await Http.listen(
        port,
        {"/ws": (req) => WebSocket.accept(req) |> serveClient},
    );
}

/** Who wants which symbol. Shared between the reader and every client, so it's locked. */
shared let subscribers: RwLock<dict[u32, set[Client]]> = RwLock({});

/** Upstream ticks, each to its symbol's clients. A full client drops its oldest tick: one slow reader never slows the feed. */
@user /* original: hub.go, Publish: drop the oldest, never block upstream */
async function run(ticks: stream<Tick>) {
    for tick in ticks {
        let subs = await subscribers.read();
        (subs.get(tick.symbol) orelse set())
            |> map(client => client.queue.pushDroppingOldest(tick));
    }
}

/** A gap in the sequence is logged, and the ticks go on. The sequence wraps at 256. */
function checkSequence(ticks: stream<Tick>): stream<Tick> {
    let last: ?u8 = None;
    ticks |> map(tick => {
        if (last is Some(let l) && tick.seq != u8.wrap(l + 1)) log(`gap: expected seq ${u8.wrap(l + 1)}, got ${tick.seq}`);
        last = Some(tick.seq);
        tick
    })
}

/** A client's queue and its socket: JSON in, binary batches out. */
@user /* original: client.go, the constants */
class Client(public socket: WebSocket<SubscribeMsg, bytes>) {
    queue: Channel<Tick> = Channel(capacity = 256);
    static const WRITE_TIMEOUT: duration = duration.seconds(5);
    static const PING_EVERY: duration = duration.seconds(20);
    static const BATCH_EVERY: duration = duration.millis(50);
}

/** What a client sends: the symbols it wants. */
record SubscribeMsg(op: .Subscribe | .Unsubscribe, symbols: list[u32]);

/** Reads subscriptions and writes ticks, batched every 50 ms into one binary message, with a ping every 20 s. */
async function serveClient(socket: WebSocket<SubscribeMsg, bytes>): !void {
    let c = Client(socket);
    defer unsubscribe(c);
    spawn readSubscriptions(c);
    spawn every(Client.PING_EVERY, () => socket.ping());
    c.queue
        |> batchEvery(Client.BATCH_EVERY)
        |> map(packBatch)
        |> socket.sendWithin(Client.WRITE_TIMEOUT);
}

/** One binary message for a batch of ticks. */
function packBatch(ts: list[Tick]): bytes => ts |> map(pack) |> bytes.concat;

/** Each subscribe message the client sends, as it arrives. */
async function readSubscriptions(c: Client) {
    c.socket
        |> filter(message => message.op is .Subscribe)
        |> map(message => subscribe(c, message.symbols));
}

async function subscribe(c: Client, symbols: list[u32]) {
    let subs = await subscribers.lock();
    symbols
        |> map(symbol => { subs[symbol] = (subs.get(symbol) orelse set()) | {c}; });
}

async function unsubscribe(c: Client) {
    let subs = await subscribers.lock();
    subs.values() |> map(members => members.discard(c));
}
