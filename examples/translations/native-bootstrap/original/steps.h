#pragma once
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace boot {

// One start-up step: a label for the log and the loading overlay, and the function that runs it.
struct Step {
    const char* label;
    std::function<bool(std::string& error)> run;
    bool optional;
};

enum class Platform : uint8_t { Windows, Linux, Android, Quest };

struct Context {
    Platform platform;
    std::string gameDir;
    std::string modsDir;
    void* gameModule = nullptr;
    void* runtimeHandle = nullptr;
    bool hapticsReady = false;
};

extern Context g_ctx;

bool ReadCommandLine(std::string& error);
bool FindGameModule(std::string& error);
bool InitAndroidData(std::string& error);
bool LoadRuntime(std::string& error);
bool InstallHooks(std::string& error);
bool InitHaptics(std::string& error);
bool LoadMods(std::string& error);
bool ShowWelcome(std::string& error);

void LogStepStart(const char* label, size_t index, size_t count);
void LogStepEnd(const char* label, bool ok, double ms);
void SetOverlayText(const char* text);

}  // namespace boot
