import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { openStore, type Store } from "../../../src/store";

/**
 * Open (once per process) the fhirtone results store named in fhirtone.config.ts.
 * The config path comes from FHIRTONE_CONFIG; `store` and `out` are resolved against its folder.
 */
export default async function (ctx: Context, _session: Session | null, _opts: {}): Promise<{ store: Store; baseDir: string; config: any }> {
    const st = ((ctx.state as any).ft ??= {});
    if (st.store) return st.store;
    const configPath = resolve(ctx.env.FHIRTONE_CONFIG ?? "fhirtone.config.ts");
    const baseDir = dirname(configPath);
    const config = existsSync(configPath) ? (await import(configPath)).default ?? {} : {};
    const outDir = resolve(baseDir, config.out ?? ".fhirtone/reports");
    st.store = { store: await openStore(config.store, baseDir, outDir), baseDir, config };
    return st.store;
}
