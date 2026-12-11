/** A game's weekly health check, each part in the language that says it best: SQL to fetch, NumPy to measure, Rust to hash. */
async function weeklyHealth(game: uuid): !Health {
    let days = try await dailyPlayers(game);
    flow {
        players     = days |> map(day => day.players);
        returning   = days |> map(day => day.returning);
        retention   = (returning, players) |> retentionOf;
        trend       = players |> trendOf;
        fingerprint = days |> hashDays;
        (retention, trend, fingerprint) |> Health
    }
}

/** How well a game keeps its players, which way it goes, and a hash of the data behind it. */
record Health(retention: float, trend: float, fingerprint: u64);

/** One day's players, and how many of them also played the day before. */
record DayRow(day: date, players: int, returning: int);

/** Players per day for the last eight weeks, from the session log. */
async function dailyPlayers(game: uuid): !list[DayRow] <?sql
    select s.day, count(distinct s.player) as players,
           count(distinct s.player) filter (where exists (
               select 1 from sessions p where p.player = s.player and p.day = s.day - 1)) as returning
    from sessions s
    where s.game_id = :game
      and s.day >= current_date - 56
    group by s.day
    order by s.day
?>

/** The mean share of each day's players who came back from the day before. */
function retentionOf(returning: list[int], players: list[int]): float <?python
    import numpy as np
    r, p = np.array(returning, dtype=float), np.array(players, dtype=float)
    return float(np.mean(np.divide(r, p, out=np.zeros_like(r), where=p > 0)))
?>

/** The slope of a straight line through the days, as a share of the mean per day. */
function trendOf(players: list[int]): float <?python
    import numpy as np
    y = np.array(players, dtype=float)
    slope = np.polyfit(np.arange(len(y)), y, 1)[0]
    return float(slope / y.mean()) if y.mean() else 0.0
?>

/** A stable hash of the rows, so the check reruns only when the data changed. */
function hashDays(days: list[DayRow]): u64 <?rust
    let mut h = xxhash_rust::xxh3::Xxh3::new();
    for d in days { h.update(&d.players.to_le_bytes()); h.update(&d.returning.to_le_bytes()); }
    h.digest()
?>

/** A game the check runs on. */
record Game(id: uuid, title: str);

/**
 * A player on the leaderboard.
 * @param gained points won this week, for the rising list
 */
record Player(name: str, score: uint, isFriend: bool = false, gained: uint = 0);
