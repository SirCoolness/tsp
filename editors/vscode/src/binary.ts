import { ChildProcess, spawn } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";

/** The `tsp` binary, and how it was found. */
export interface Found {
    path: string;
    from: "setting" | "PATH" | "home";
}

/** Why there is no binary: none anywhere, or `tsp.path` names something that isn't ours. */
export type Missing = { reason: "none" } | { reason: "setting"; path: string; why: string };

/** What every TSP plugin and INSTALL.md look for in `tsp --help`. */
export const IDENTITY = "Type-Safe Prototyping";
const PROBE_MS = 3000;
const KILL_MS = 1000;

const executable = (path: string): boolean => {
    try {
        if (!statSync(path).isFile()) return false;
        accessSync(path, constants.X_OK);
        return true;
    } catch {
        return false;
    }
};

const names = process.platform === "win32" ? ["tsp.exe", "tsp"] : ["tsp"];

const expand = (path: string): string => (path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path);

/**
 * Whether `path` is TSP's binary: `--help` and nothing else, bounded, must name Type-Safe
 * Prototyping. Other programs are called `tsp` too (TypeSpec, task-spooler, which would queue
 * any other arguments as a job), so nothing else ever runs on a binary this hasn't passed.
 */
export function identify(path: string): Promise<boolean> {
    return new Promise((resolve) => {
        let out = "";
        let done = false;
        const finish = (ok: boolean) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve(ok);
        };
        let child: ChildProcess;
        try {
            child = spawn(path, ["--help"], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
        } catch {
            return finish(false);
        }
        // Slow to answer is a failed probe at once; one slow to exit after SIGTERM gets SIGKILL.
        const timer = setTimeout(() => {
            finish(false);
            child.kill();
            setTimeout(() => child.exitCode === null && child.signalCode === null && child.kill("SIGKILL"), KILL_MS).unref();
        }, PROBE_MS);
        const take = (b: Buffer) => {
            if (out.length < 1 << 16) out += b.toString();
            if (out.includes(IDENTITY)) finish(true);
        };
        child.stdout!.on("data", take);
        child.stderr!.on("data", take);
        child.once("error", () => finish(false));
        child.once("close", () => finish(out.includes(IDENTITY)));
    });
}

/** Every `tsp` on PATH, then in `~/.local/bin` and `~/go/bin` (a desktop launcher's PATH often lacks them). */
function candidates(env: NodeJS.ProcessEnv): Found[] {
    const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
    const home = [join(homedir(), ".local", "bin"), join(homedir(), "go", "bin")];
    const seen = new Set<string>();
    const found: Found[] = [];
    for (const [list, from] of [[dirs, "PATH"], [home, "home"]] as const) {
        for (const dir of list) {
            for (const name of names) {
                const path = join(dir, name);
                if (!seen.has(path) && executable(path)) {
                    seen.add(path);
                    found.push({ path, from });
                }
            }
        }
    }
    return found;
}

/**
 * The `tsp` binary. A `tsp.path` setting (a path, or a name looked up on PATH) is the only
 * candidate when set; otherwise the first `tsp` on PATH or in the home bins that identifies as
 * TSP's, skipping any other program of that name.
 */
export async function findBinary(setting: string, env: NodeJS.ProcessEnv = process.env): Promise<Found | Missing> {
    const configured = expand(setting.trim());
    if (configured) {
        let path: string | undefined = configured;
        if (!isAbsolute(configured) && !configured.includes("/") && !configured.includes("\\")) {
            const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean);
            path = dirs.map((d) => join(d, configured)).find(executable);
        } else if (!executable(configured)) {
            path = undefined;
        }
        if (!path) return { reason: "setting", path: configured, why: "isn't an executable file" };
        if (!(await identify(path))) return { reason: "setting", path, why: `isn't TSP's binary: its --help doesn't say ${IDENTITY}` };
        return { path, from: "setting" };
    }
    for (const c of candidates(env)) {
        if (await identify(c.path)) return c;
    }
    return { reason: "none" };
}
