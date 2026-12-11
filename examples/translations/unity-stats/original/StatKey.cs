using System;
using System.Collections.Generic;

namespace ArenaStats
{
    /// <summary>Every stat the mod records. The JSON name of each is in StatsSerializer.Names.</summary>
    public enum StatKey
    {
        Kills,
        Deaths,
        Assists,
        Headshots,
        DamageDealt,
        DamageTaken,
        ShotsFired,
        ShotsHit,
        Revives,
        LongestStreak,
        TimeAlive,
    }

    /// <summary>How a stat combines when two values meet: summed, or the larger kept.</summary>
    public enum StatMerge
    {
        Sum,
        Max,
    }

    public static class StatRules
    {
        public static readonly Dictionary<StatKey, StatMerge> Merge = new Dictionary<StatKey, StatMerge>
        {
            { StatKey.Kills, StatMerge.Sum },
            { StatKey.Deaths, StatMerge.Sum },
            { StatKey.Assists, StatMerge.Sum },
            { StatKey.Headshots, StatMerge.Sum },
            { StatKey.DamageDealt, StatMerge.Sum },
            { StatKey.DamageTaken, StatMerge.Sum },
            { StatKey.ShotsFired, StatMerge.Sum },
            { StatKey.ShotsHit, StatMerge.Sum },
            { StatKey.Revives, StatMerge.Sum },
            { StatKey.LongestStreak, StatMerge.Max },
            { StatKey.TimeAlive, StatMerge.Sum },
        };

        public static float Combine(StatKey key, float a, float b)
        {
            if (!Merge.TryGetValue(key, out var rule))
            {
                throw new ArgumentException($"No merge rule for {key}");
            }
            switch (rule)
            {
                case StatMerge.Sum:
                    return a + b;
                case StatMerge.Max:
                    return Math.Max(a, b);
                default:
                    throw new ArgumentOutOfRangeException();
            }
        }
    }
}
