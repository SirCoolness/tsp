using System;
using System.Collections.Generic;
using System.IO;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace ArenaStats
{
    /// <summary>Writes a match's stats as JSON, with the names the stats website expects.</summary>
    public static class StatsSerializer
    {
        public const int Version = 2;

        public static readonly Dictionary<StatKey, string> Names = new Dictionary<StatKey, string>
        {
            { StatKey.Kills, "kills" },
            { StatKey.Deaths, "deaths" },
            { StatKey.Assists, "assists" },
            { StatKey.Headshots, "headshots" },
            { StatKey.DamageDealt, "damage_dealt" },
            { StatKey.DamageTaken, "damage_taken" },
            { StatKey.ShotsFired, "shots_fired" },
            { StatKey.ShotsHit, "shots_hit" },
            { StatKey.Revives, "revives" },
            { StatKey.LongestStreak, "longest_streak" },
            { StatKey.TimeAlive, "time_alive_s" },
        };

        private static string Folder => Path.Combine(Application.persistentDataPath, "ArenaStats");

        public static void Save(string matchId, Dictionary<StatKey, float> stats)
        {
            Directory.CreateDirectory(Folder);
            var obj = new JObject
            {
                ["version"] = Version,
                ["match"] = matchId,
                ["saved_at"] = DateTime.UtcNow.ToString("o"),
            };
            var values = new JObject();
            foreach (var pair in stats)
            {
                if (!Names.TryGetValue(pair.Key, out var name))
                {
                    throw new InvalidOperationException($"No JSON name for {pair.Key}");
                }
                values[name] = Math.Round(pair.Value, 2);
            }
            obj["stats"] = values;
            File.WriteAllText(Path.Combine(Folder, $"{matchId}.json"), obj.ToString(Formatting.Indented));
        }

        public static Dictionary<StatKey, float> Load(string matchId)
        {
            var text = File.ReadAllText(Path.Combine(Folder, $"{matchId}.json"));
            var obj = JObject.Parse(text);
            var version = obj.Value<int?>("version") ?? 1;
            var result = new Dictionary<StatKey, float>();
            var values = (JObject)obj["stats"];
            foreach (var pair in Names)
            {
                var token = values[pair.Value];
                if (version == 1 && pair.Key == StatKey.TimeAlive)
                {
                    token = values["time_alive_ms"];
                    result[pair.Key] = token == null ? 0f : token.Value<float>() / 1000f;
                    continue;
                }
                result[pair.Key] = token == null ? 0f : token.Value<float>();
            }
            return result;
        }
    }
}
