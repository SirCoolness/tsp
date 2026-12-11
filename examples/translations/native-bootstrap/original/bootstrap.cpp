#include "steps.h"

#include <chrono>
#include <cstdio>

#ifdef _WIN32
#include <windows.h>
#endif

namespace boot {

Context g_ctx;

// The order matters: hooks need the runtime, mods need the hooks.
static std::vector<Step> BuildSteps() {
    std::vector<Step> steps;
    steps.push_back({"Read the command line", ReadCommandLine, false});
    steps.push_back({"Find the game module", FindGameModule, false});
#if defined(__ANDROID__) || defined(QUEST_BUILD)
    steps.push_back({"Initializing Android data", InitAndroidData, false});
#endif
    steps.push_back({"Load the scripting runtime", LoadRuntime, false});
    steps.push_back({"Install hooks", InstallHooks, false});
#ifndef NO_HAPTICS
    steps.push_back({"Initializing bHaptics", InitHaptics, true});
#endif
    steps.push_back({"Load mods", LoadMods, false});
    steps.push_back({"Show the welcome message", ShowWelcome, true});
    return steps;
}

static bool RunSteps(const std::vector<Step>& steps) {
    for (size_t i = 0; i < steps.size(); ++i) {
        const Step& step = steps[i];
        LogStepStart(step.label, i, steps.size());
        SetOverlayText(step.label);
        auto start = std::chrono::steady_clock::now();
        std::string error;
        bool ok = false;
        try {
            ok = step.run(error);
        } catch (const std::exception& e) {
            error = e.what();
            ok = false;
        }
        auto ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
        LogStepEnd(step.label, ok, ms);
        if (!ok) {
            if (step.optional) {
                std::fprintf(stderr, "[boot] optional step '%s' failed: %s\n", step.label, error.c_str());
                continue;
            }
            std::fprintf(stderr, "[boot] step '%s' failed: %s\n", step.label, error.c_str());
            SetOverlayText(("Failed: " + std::string(step.label)).c_str());
            return false;
        }
    }
    SetOverlayText("");
    return true;
}

static void Bootstrap() {
    static bool started = false;
    if (started) return;
    started = true;
    RunSteps(BuildSteps());
}

}  // namespace boot

#ifdef _WIN32
static DWORD WINAPI BootThread(LPVOID) {
    boot::Bootstrap();
    return 0;
}

BOOL APIENTRY DllMain(HMODULE module, DWORD reason, LPVOID) {
    if (reason == DLL_PROCESS_ATTACH) {
        DisableThreadLibraryCalls(module);
        HANDLE t = CreateThread(nullptr, 0, BootThread, nullptr, 0, nullptr);
        if (t) CloseHandle(t);
    }
    return TRUE;
}
#else
__attribute__((constructor)) static void OnLoad() {
    std::thread([] { boot::Bootstrap(); }).detach();
}
#endif
