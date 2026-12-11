using System;
using System.Collections.Generic;
using UnityEngine;

namespace ArenaStats
{
    /// <summary>
    /// Listens to the game's signals for the local player and keeps this match's stats.
    /// Saved when the match ends.
    /// </summary>
    public class StatsRecorder : MonoBehaviour
    {
        private readonly Dictionary<StatKey, float> _stats = new Dictionary<StatKey, float>();
        private int _streak;
        private float _aliveSince;
        private string _matchId;
        private bool _listening;

        public static StatsRecorder Instance { get; private set; }

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
            DontDestroyOnLoad(gameObject);
        }

        private void OnEnable()
        {
            if (_listening) return;
            GameSignals.MatchStarted += OnMatchStarted;
            GameSignals.MatchEnded += OnMatchEnded;
            GameSignals.PlayerKilled += OnPlayerKilled;
            GameSignals.PlayerAssisted += OnPlayerAssisted;
            GameSignals.PlayerRevived += OnPlayerRevived;
            GameSignals.WeaponFired += OnWeaponFired;
            _listening = true;
        }

        private void OnDisable()
        {
            if (!_listening) return;
            GameSignals.MatchStarted -= OnMatchStarted;
            GameSignals.MatchEnded -= OnMatchEnded;
            GameSignals.PlayerKilled -= OnPlayerKilled;
            GameSignals.PlayerAssisted -= OnPlayerAssisted;
            GameSignals.PlayerRevived -= OnPlayerRevived;
            GameSignals.WeaponFired -= OnWeaponFired;
            _listening = false;
        }

        private void OnMatchStarted(MatchInfo match)
        {
            _stats.Clear();
            foreach (StatKey key in Enum.GetValues(typeof(StatKey)))
            {
                _stats[key] = 0f;
            }
            _streak = 0;
            _aliveSince = Time.time;
            _matchId = match.Id;
        }

        private void OnMatchEnded(MatchInfo match)
        {
            Add(StatKey.TimeAlive, Time.time - _aliveSince);
            try
            {
                StatsSerializer.Save(_matchId, _stats);
            }
            catch (Exception e)
            {
                Debug.LogError($"[ArenaStats] could not save match {_matchId}: {e}");
            }
        }

        private void OnPlayerKilled(KillInfo kill)
        {
            if (kill.Killer != null && kill.Killer.IsLocal)
            {
                Add(StatKey.Kills, 1);
                if (kill.Headshot) Add(StatKey.Headshots, 1);
                _streak++;
                Add(StatKey.LongestStreak, _streak);
            }
            if (kill.Victim != null && kill.Victim.IsLocal)
            {
                Add(StatKey.Deaths, 1);
                Add(StatKey.TimeAlive, Time.time - _aliveSince);
                _streak = 0;
            }
        }

        private void OnPlayerAssisted(AssistInfo assist)
        {
            if (assist.Player.IsLocal) Add(StatKey.Assists, 1);
        }

        private void OnPlayerRevived(ReviveInfo revive)
        {
            if (revive.Reviver.IsLocal) Add(StatKey.Revives, 1);
            if (revive.Revived.IsLocal) _aliveSince = Time.time;
        }

        private void OnWeaponFired(ShotInfo shot)
        {
            if (!shot.Shooter.IsLocal) return;
            Add(StatKey.ShotsFired, 1);
            if (shot.Hit) Add(StatKey.ShotsHit, 1);
        }

        /// <summary>Called by the damage patch.</summary>
        public void RecordDamage(Player from, Player to, float amount)
        {
            if (from != null && from.IsLocal) Add(StatKey.DamageDealt, amount);
            if (to != null && to.IsLocal) Add(StatKey.DamageTaken, amount);
        }

        private void Add(StatKey key, float value)
        {
            _stats.TryGetValue(key, out var current);
            _stats[key] = StatRules.Combine(key, current, value);
        }
    }
}
