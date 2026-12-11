// Runs the suites in a real editor: VS Code from @vscode/test-electron, or any fork's binary in
// TSP_EDITOR (VSCodium, Cursor, Windsurf). TSP_SUITES picks them: stub (default), real.
// `real` needs TSP_BIN (a tsp binary) and writes screenshots to TSP_SHOTS.
const { runTests, downloadAndUnzipVSCode } = require("@vscode/test-electron");
const { mkdtempSync, writeFileSync, mkdirSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");

const ext = resolve(__dirname, "..");
const repo = resolve(ext, "..", "..");

const suites = {
    stub: join(ext, "test", "fixtures", "workspace"),
    real: join(repo, "examples"),
};

async function main() {
    const editor = process.env.TSP_EDITOR || (await downloadAndUnzipVSCode(process.env.TSP_VSCODE_VERSION || "stable"));
    let failed = false;
    for (const suite of (process.env.TSP_SUITES || "stub").split(",")) {
        const user = mkdtempSync(join(tmpdir(), `tsp-${suite}-`));
        mkdirSync(join(user, "User"), { recursive: true });
        writeFileSync(
            join(user, "User", "settings.json"),
            JSON.stringify({
                "workbench.colorTheme": process.env.TSP_THEME || "Default Dark Modern",
                "workbench.startupEditor": "none",
                "workbench.tips.enabled": false,
                "security.workspace.trust.enabled": false,
                "update.mode": "none",
                "telemetry.telemetryLevel": "off",
                "window.titleBarStyle": "custom",
                "window.newWindowDimensions": "maximized",
                "editor.minimap.enabled": false,
                "chat.commandCenter.enabled": false,
                "workbench.secondarySideBar.defaultVisibility": "hidden",
                "git.enabled": false,
                ...(suite === "real" && process.env.TSP_BIN ? { "tsp.path": process.env.TSP_BIN } : {}),
            }),
        );
        try {
            await runTests({
                vscodeExecutablePath: editor,
                extensionDevelopmentPath: ext,
                extensionTestsPath: join(ext, "test", "suite", "index.js"),
                extensionTestsEnv: { TSP_SUITE: suite },
                launchArgs: [suites[suite], "--user-data-dir", user, "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes", "--no-sandbox", "--disable-gpu"],
            });
        } catch (e) {
            console.error(`suite ${suite} failed: ${e}`);
            failed = true;
        }
    }
    process.exit(failed ? 1 : 0);
}

main();
