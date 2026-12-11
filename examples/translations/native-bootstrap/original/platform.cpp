#include "steps.h"

#include <cstdlib>
#include <cstring>
#include <filesystem>

#ifdef _WIN32
#include <windows.h>
#else
#include <dlfcn.h>
#endif

namespace boot {

bool ReadCommandLine(std::string& error) {
#ifdef _WIN32
    g_ctx.platform = Platform::Windows;
    const char* dir = std::getenv("GAME_DIR");
#elif defined(QUEST_BUILD)
    g_ctx.platform = Platform::Quest;
    const char* dir = "/sdcard/Android/data/com.arena.game/files";
#elif defined(__ANDROID__)
    g_ctx.platform = Platform::Android;
    const char* dir = "/sdcard/Android/data/com.arena.game/files";
#else
    g_ctx.platform = Platform::Linux;
    const char* dir = std::getenv("GAME_DIR");
#endif
    if (!dir) {
        error = "GAME_DIR is not set";
        return false;
    }
    g_ctx.gameDir = dir;
    g_ctx.modsDir = (std::filesystem::path(dir) / "Mods").string();
    return true;
}

bool FindGameModule(std::string& error) {
#ifdef _WIN32
    g_ctx.gameModule = GetModuleHandleA("GameAssembly.dll");
#else
    g_ctx.gameModule = dlopen("libil2cpp.so", RTLD_NOLOAD | RTLD_NOW);
#endif
    if (!g_ctx.gameModule) {
        error = "the game's module is not loaded yet";
        return false;
    }
    return true;
}

bool LoadRuntime(std::string& error) {
    auto path = std::filesystem::path(g_ctx.gameDir) / "runtime" /
#ifdef _WIN32
        "modruntime.dll";
    g_ctx.runtimeHandle = LoadLibraryA(path.string().c_str());
#else
        "libmodruntime.so";
    g_ctx.runtimeHandle = dlopen(path.c_str(), RTLD_NOW);
#endif
    if (!g_ctx.runtimeHandle) {
        error = "could not load " + path.string();
        return false;
    }
    return true;
}

bool InitHaptics(std::string& error) {
    if (g_ctx.platform == Platform::Linux) {
        error = "bHaptics has no Linux player";
        return false;
    }
    g_ctx.hapticsReady = true;
    return true;
}

}  // namespace boot
