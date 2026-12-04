/**
 * Resolves which fhirtone CLI and which project folder the fhirtone functions and pages use
 *
 * Use to check the setup before running anything, or to see why a page reads a given project. The project is the
 * first of: opts.project (an existing absolute folder), the calling agent's local workspace when it holds
 * fhirtone.config.ts, the fhirtone.project setting, and the fhirtone checkout this plugin lives in. The CLI is the
 * fhirtone.cli setting (a binary, or a src/cli.ts that this server's Bun runs), else src/cli.ts of that checkout,
 * else fhirtone from PATH. Reads files and settings only; runs nothing.
 * @param opts.project Absolute folder of a fhirtone project (the folder with fhirtone.config.ts); omit to resolve it as described.
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Absolute folder of a fhirtone project (the folder with fhirtone.config.ts); omit to resolve it as described. */
    project?: string;
}): Promise<{
    /** Absolute project folder: the CLI runs there. */
    project: string;
    /** Whether the project has a fhirtone.config.ts. */
    config: boolean;
    /** Where the project came from. */
    from: "opts" | "workspace" | "setting" | "checkout";
    /** Command prefix that starts the CLI. */
    cli: string[];
    /** The fhirtone checkout this plugin lives in, or null for a plugin installed on its own. */
    checkout: string | null;
}> {
    const { existsSync, statSync, realpathSync, readFileSync } = await import("node:fs");
    const { homedir } = await import("node:os");
    const { dirname, isAbsolute, join, resolve } = await import("node:path");
    const expand = (p: string) => p.replace(/^~(?=\/|$)/, homedir());
    const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory();
    const hasConfig = (p: string) => existsSync(join(p, "fhirtone.config.ts"));
    const setting = async (key: string) =>
        String((await ctx.fns.settings.getString({ module: "fhirtone", scopeType: "global", key })) ?? "").trim();

    // The fhirtone checkout this plugin lives in (integrations/hyper/src/fhirtone): the nearest folder up with
    // src/cli.ts and a package.json named fhirtone. Through realpath, so a USER_PLUGINS symlink leads there too.
    const name = (dir: string) => { try { return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name; } catch { return undefined; } };
    let checkout: string | null = null;
    for (let dir = realpathSync(import.meta.dir), i = 0; i < 6 && dir !== dirname(dir); i++, dir = dirname(dir))
        if (existsSync(join(dir, "src", "cli.ts")) && name(dir) === "fhirtone") { checkout = dir; break; }

    const cliSetting = expand(await setting("cli"));
    const onPath = Bun.which("fhirtone");
    const cli = cliSetting ? (cliSetting.endsWith(".ts") ? [process.execPath, cliSetting] : [cliSetting])
        : checkout ? [process.execPath, join(checkout, "src", "cli.ts")]
        : onPath ? [onPath] : [];
    if (!cli.length) throw new Error("fhirtone CLI not found: install the binary (https://github.com/HealthSamurai/fhirtone/releases) or set the fhirtone.cli setting");
    const answer = (project: string, from: "opts" | "workspace" | "setting" | "checkout") =>
        ({ project, config: hasConfig(project), from, cli, checkout });

    if (opts.project !== undefined && opts.project !== "") {
        const p = expand(String(opts.project));
        if (!isAbsolute(p) || !isDir(p)) throw new Error(`fhirtone: project must be an existing absolute folder, got ${JSON.stringify(opts.project)}`);
        return answer(resolve(p), "opts");
    }
    const ws = await ctx.fns.workspace.get({});
    if (ws.agentId && !ws.host && ws.dir && hasConfig(ws.dir)) return answer(ws.dir, "workspace");
    const fromSetting = expand(await setting("project"));
    if (fromSetting) {
        if (!isAbsolute(fromSetting) || !isDir(fromSetting)) throw new Error(`fhirtone.project setting is not an existing absolute folder: ${fromSetting}`);
        return answer(fromSetting, "setting");
    }
    if (checkout && hasConfig(checkout)) return answer(checkout, "checkout");
    throw new Error("fhirtone: no project — pass project, work in a folder with fhirtone.config.ts (fhirtone init creates one), or set fhirtone.project");
}
