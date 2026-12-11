/** A Unity mod that records the local player's match stats from the game's signals, distilled. */

/** Every stat, its JSON name, and how two values combine. */
@user /* original: StatKey.cs, StatRules.Merge, and StatsSerializer.Names */
enum Stat: str {
    Kills = "kills"
    Deaths = "deaths"
    Assists = "assists"
    Headshots = "headshots"
    DamageDealt = "damage_dealt"
    DamageTaken = "damage_taken"
    ShotsFired = "shots_fired"
    ShotsHit = "shots_hit"
    Revives = "revives"
    LongestStreak = "longest_streak"
    TimeAlive = "time_alive_s"

    combine(a: f32, b: f32): f32 => if (this == .LongestStreak) { max(a, b) } else { a + b };
}

/** One match's stats, and the streak and clock the signals move. */
@agent("claude-opus-5-5", 2026-12-11)
class Recorder {
    stats: dict[Stat, f32] = Stat.cases |> map(stat => (stat, 0.0)) |> dict;
    streak: u32 = 0;
    aliveSince: f32 = 0.0;
    match: str = "";

    add(s: Stat, v: f32) { this.stats[s] = s.combine(this.stats[s], v); }
}

let rec = Recorder();

/** What each game signal does to the stats. Only the local player counts. */
@user /* original: StatsRecorder.cs, the On… handlers */
const onSignal: {[k in GameSignal]: (data: k.Data) => void} = {
    MatchStarted: data => { rec = Recorder(
        match = data.match.id,
        aliveSince = now(),
    ); },
    MatchEnded: _ => { rec.add(
        .TimeAlive,
        now() - rec.aliveSince,
    ); save(rec) catch |e| log(`could not save ${rec.match}: ${e}`); },
    PlayerKilled: data => {
        if (data.killer is Some(let k) && k.isLocal) {
            rec.add(.Kills, 1);
            if (data.headshot) rec.add(.Headshots, 1);
            rec.streak += 1;
            rec.add(.LongestStreak, f32(rec.streak));
        }
        if (data.victim is Some(let v) && v.isLocal) {
            rec.add(.Deaths, 1);
            rec.add(.TimeAlive, now() - rec.aliveSince);
            rec.streak = 0;
        }
    },
    PlayerAssisted: data => { if (data.player.isLocal) rec.add(.Assists, 1); },
    PlayerRevived: data => {
        if (data.reviver.isLocal) rec.add(.Revives, 1);
        if (data.revived.isLocal) rec.aliveSince = now();
    },
    WeaponFired: data => {
        if (!data.shooter.isLocal) return;
        rec.add(.ShotsFired, 1);
        if (data.hit) rec.add(.ShotsHit, 1);
    },
};

/** The game has no damage signal, so the mod wraps Player.TakeDamage: the original runs, then the stat. */
@user /* original: Patches.cs, TakeDamagePatch */
@around(Player.takeDamage)
function recordDamage(original: typeof Player.takeDamage, self: Player, info: DamageInfo): f32 {
    let dealt = original(info);
    if (info.source is Some(let from) && from.isLocal) rec.add(
        .DamageDealt,
        dealt,
    );
    if (self.isLocal) rec.add(.DamageTaken, dealt);
    dealt
}
