import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import where from "./where";
import cliJson from "./cliJson";
import results from "./results";
import show from "./show";
import run from "./run";

const checkout = resolve(realpathSync(import.meta.dir), "../../../..");   // integrations/hyper/src/fhirtone → the checkout
const settings = (values: Record<string, string> = {}) => ({ getString: async ({ key }: { key: string }) => values[key] });
const workspace = (dir: string, agentId?: string) => ({ get: () => ({ dir, host: "", agentId }) });
const folder = (config: boolean) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "fhirtone-plugin-")));
    if (config) writeFileSync(join(dir, "fhirtone.config.ts"), "export default {};\n");
    return dir;
};

test("where takes an explicit project and the CLI of the checkout the plugin lives in", async () => {
    expect(existsSync(join(checkout, "src", "cli.ts"))).toBe(true);
    const dir = folder(true);
    const ctx: any = { fns: { settings: settings(), workspace: workspace("/") } };
    const w = await where(ctx, null, { project: dir });
    expect(w).toMatchObject({ project: dir, config: true, from: "opts", checkout });
    expect(w.cli).toEqual([process.execPath, join(checkout, "src", "cli.ts")]);
    await expect(where(ctx, null, { project: "relative/dir" })).rejects.toThrow(/absolute folder/);
    const binary = await where({ fns: { settings: settings({ cli: "/opt/fhirtone" }), workspace: workspace("/") } } as any, null, { project: dir });
    expect(binary.cli).toEqual(["/opt/fhirtone"]);
    rmSync(dir, { recursive: true, force: true });
});

test("where falls back to the agent workspace with a config, then the setting, then the checkout", async () => {
    const withConfig = folder(true), without = folder(false);
    const at = (dir: string, values: Record<string, string> = {}) => where({ fns: { settings: settings(values), workspace: workspace(dir, "ab") } } as any, null, {});
    expect(await at(withConfig)).toMatchObject({ from: "workspace", project: withConfig });
    expect(await at(without, { project: withConfig })).toMatchObject({ from: "setting", project: withConfig });
    expect(await at(without)).toMatchObject({ from: "checkout", project: checkout });
    for (const dir of [withConfig, without]) rmSync(dir, { recursive: true, force: true });
});

test("cliJson adds --json, returns the answer and throws fhirtone's own error message", async () => {
    let args: string[] = [];
    const ctx = (r: Record<string, unknown>): any => ({ fns: { fhirtone: { cli: async (o: { args: string[] }) => {
        args = o.args;
        return { project: "/p", command: o.args, exitCode: 0, stdout: "", stderr: "", timedOut: false, ...r };
    } } } });
    expect(await cliJson(ctx({ stdout: '{"a":1}\n' }), null, { args: ["runs"] })).toEqual({ a: 1 });
    expect(args).toEqual(["runs", "--json"]);
    expect(await cliJson(ctx({ exitCode: 1, stdout: '{"kind":"search","matches":[]}' }), null, { args: ["suites", "zzz"] }))
        .toEqual({ kind: "search", matches: [] });
    await expect(cliJson(ctx({ exitCode: 2, stderr: 'loading\n{"error":"run not found: x"}' }), null, { args: ["results", "x"] }))
        .rejects.toThrow("fhirtone results x: run not found: x");
    await expect(cliJson(ctx({ stdout: "not json" }), null, { args: ["runs"] })).rejects.toThrow(/not JSON/);
    await expect(cliJson(ctx({ timedOut: true }), null, { args: ["runs"] })).rejects.toThrow(/timed out/);
});

test("results and show pass their filters and flags to the CLI", async () => {
    const calls: string[][] = [];
    const ctx: any = { fns: { fhirtone: { cliJson: async (o: { args: string[] }) => { calls.push(o.args); return {}; } } } };
    await results(ctx, null, { status: ["fail", "error"], server: ["hapi"] });
    await show(ctx, null, { test: "fhir-r4#crud/read", server: "hapi", run: "r1", body: true, previous: true });
    expect(calls).toEqual([
        ["results", "latest", "--server", "hapi", "--status", "fail,error"],
        ["show", "fhir-r4#crud/read", "--server", "hapi", "--run", "r1", "--body", "--previous"],
    ]);
    await expect(show(ctx, null, { test: "crud/read", server: "hapi" })).rejects.toThrow(/suite#case\/test/);
});

test("run starts one background job with a new run id and returns the address of its page", async () => {
    let job: any;
    const ctx: any = { fns: {
        fhirtone: { where: async () => ({ project: "/p", config: true, from: "opts", cli: ["/opt/fhirtone"], checkout: null }) },
        jobs: { start: async (o: unknown) => { job = o; return { id: "j1" }; } },
        rpc: { url: ({ fn, params }: { fn: string; params: unknown }) => `/rpc/${fn}?${JSON.stringify(params)}` },
    } };
    const r = await run(ctx, null, { selectors: ["fhir-r4#crud"], servers: ["hapi", "candle"], env: { HAPI_URL: "http://h/fhir", "not a name": "x" } });
    expect(r.runId).toMatch(/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[0-9a-f]{8}$/);
    expect(job.command).toBe(`'/opt/fhirtone' 'run' 'fhir-r4#crud' '--server' 'hapi,candle' '--run-id' '${r.runId}'`);
    expect(job).toMatchObject({ cwd: "/p", host: "local" });
    expect(job.env).toEqual({ HAPI_URL: "http://h/fhir" });
    expect(r).toEqual({ runId: r.runId, jobId: "j1", project: "/p", command: job.command, page: `/rpc/fhirtone.runView?${JSON.stringify({ project: "/p", run: r.runId })}` });
    for (const selectors of [[], ["--config=/x"], ["a b"], ["it's"]])
        await expect(run(ctx, null, { selectors, servers: ["hapi"] })).rejects.toThrow(/selectors/);
    await expect(run(ctx, null, { selectors: ["smoke"], servers: ["a;b"] })).rejects.toThrow(/servers/);
});
