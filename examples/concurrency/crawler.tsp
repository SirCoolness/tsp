/** A site crawler on threads: workers share a seen-set behind a Mutex and pass links over a Channel. */
async function crawl(start: Url, workers: u8 = 8): !CrawlReport {
    let todo: Channel<Url> = Channel(capacity = 1000);
    try await todo.send(start);
    let tasks = (0..workers) |> map(_ => spawn worker(todo)) |> list;
    let pages = sum([try await task for task in tasks]);
    let s = await seen.lock();
    CrawlReport(pages, len(s))
}

newtype Url = str;

/** What a crawl found. */
record CrawlReport(pages: uint, urls: uint);

/** Every url any worker has met. Shared, so a worker must hold the lock to read or add. */
shared let seen: Mutex<set[Url]> = Mutex(set());

/** Pages fetched across all workers, counted without a lock. */
shared let fetched: Atomic<u64> = Atomic(0);

/** Takes urls until the channel stays empty, fetches each and queues its new links. */
async function worker(todo: Channel<Url>): !uint {
    let mine: uint = 0;
    for url in todo.until(idle = duration.seconds(2)) {
        let page = (await fetch(url)) catch |_| continue;
        mine += 1;
        fetched.add(1);
        for link in page.links {
            if (try await firstSight(link)) try await todo.send(link);
        }
    }
    mine
}

/** True the first time any worker sees the url. The guard unlocks when this returns. */
async function firstSight(url: Url): !bool {
    let s = await seen.lock();
    if (url in s) return false;
    s.add(url);
    true
}
