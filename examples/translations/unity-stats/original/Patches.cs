using HarmonyLib;

namespace ArenaStats
{
    /// <summary>The game has no damage signal, so the mod patches Player.TakeDamage.</summary>
    [HarmonyPatch(typeof(Player), nameof(Player.TakeDamage))]
    public static class TakeDamagePatch
    {
        public static void Postfix(Player __instance, DamageInfo info, float __result)
        {
            if (StatsRecorder.Instance == null) return;
            StatsRecorder.Instance.RecordDamage(info.Source, __instance, __result);
        }
    }

    public class Plugin : BepInEx.BaseUnityPlugin
    {
        private void Awake()
        {
            new Harmony("arena.stats").PatchAll();
            var go = new UnityEngine.GameObject("ArenaStats");
            go.AddComponent<StatsRecorder>();
            Logger.LogInfo("ArenaStats loaded");
        }
    }
}
