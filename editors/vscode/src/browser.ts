import { ChildProcess, spawn } from "node:child_process";

/** A `tsp site serve` child for one folder: its URL once bound, or why it didn't start. */
interface Server {
    process: ChildProcess;
    url: Promise<string>;
}

const STARTUP_MS = 120_000;
const TAIL_LINES = 20;
const TAIL_CHARS = 8192;

/**
 * The code browser servers, one per workspace folder. A second open of a folder while its server
 * starts or runs gets the same one, and every child stays owned here until `stop` or `stopAll`.
 */
export class Browsers {
    private servers = new Map<string, Server>();

    constructor(private log: (text: string) => void) {}

    /** How many servers are starting or running. */
    get size(): number {
        return this.servers.size;
    }

    /**
     * The URL of `folder`'s server, starting it when there is none. The child binds `port`
     * (0: a free one) and prints the URL it bound; an exit or error before that line rejects.
     */
    url(tsp: string, folder: string, port: number): Promise<string> {
        const running = this.servers.get(folder);
        if (running && running.process.exitCode === null && running.process.signalCode === null) return running.url;
        const proc = spawn(tsp, ["site", "serve", folder, "--port", String(port)], { cwd: folder, stdio: ["ignore", "pipe", "pipe"] });
        let stderr = "";
        let bound = false;
        const url = new Promise<string>((resolve, reject) => {
            let stdout = "";
            const timer = setTimeout(() => fail("it printed no URL in time"), STARTUP_MS);
            const fail = (why: string) => {
                clearTimeout(timer);
                proc.kill();
                const tail = stderr.trim().split("\n").slice(-3).join(" ");
                reject(new Error(tail ? `${why}: ${tail}` : why));
            };
            proc.stdout!.on("data", (b: Buffer) => {
                this.log(b.toString());
                if (bound) return;
                stdout = (stdout + b.toString()).split("\n").slice(-TAIL_LINES).join("\n").slice(-TAIL_CHARS);
                const m = /^(https?:\/\/\S+)\s*$/m.exec(stdout);
                if (m) {
                    clearTimeout(timer);
                    bound = true;
                    stdout = stderr = "";
                    resolve(m[1]);
                }
            });
            // Until it binds, the last lines of stderr say why a start failed; after, only the log keeps them.
            proc.stderr!.on("data", (b: Buffer) => {
                this.log(b.toString());
                if (bound) return;
                stderr = (stderr + b.toString()).split("\n").slice(-TAIL_LINES).join("\n").slice(-TAIL_CHARS);
            });
            proc.once("error", (e) => fail(e.message));
            proc.once("exit", (code, signal) => fail(signal ? `it was stopped (${signal})` : `it exited with code ${code}`));
        });
        const server = { process: proc, url };
        this.servers.set(folder, server);
        const forget = () => this.servers.get(folder) === server && this.servers.delete(folder);
        proc.once("exit", forget);
        url.catch(forget);
        return url;
    }

    /** Stops `folder`'s server, if it has one. */
    stop(folder: string): void {
        this.servers.get(folder)?.process.kill();
        this.servers.delete(folder);
    }

    /** Stops every server and waits, a little, for them to exit. */
    async stopAll(): Promise<void> {
        const procs = [...this.servers.values()].map((s) => s.process);
        this.servers.clear();
        await Promise.all(
            procs.map(
                (p) =>
                    new Promise<void>((resolve) => {
                        if (p.exitCode !== null || p.signalCode !== null) return resolve();
                        const t = setTimeout(() => (p.kill("SIGKILL"), resolve()), 2000);
                        p.once("exit", () => (clearTimeout(t), resolve()));
                        p.kill();
                    }),
            ),
        );
    }
}
