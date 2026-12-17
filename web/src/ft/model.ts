import type { CellRecord, Counts } from "../../../src/store";

export type ServerCol = { id: string; title: string; version: string };
export type CaseRow = { id: string; title: string; tests: number };
export type SuiteRow = { id: string; title: string; about: string; version?: string; tests: number; ran: string; runId: string; spec?: { canonical: string; version: string }; specLabel: string; cases: CaseRow[] };
/** A group of the matrix: FHIR Core, one per other spec, fhirtone's own checks last. */
export type GroupRow = { id: string; title: string; spec: string; suites: string[] };
export type Model = {
    servers: ServerCol[];
    /** Groups in display order; each lists its suite ids in the order of `suites`. */
    groups: GroupRow[];
    /** Suite packages, FHIR Core first and fhirtone's own checks last. */
    suites: SuiteRow[];
    latest: Record<string, Record<string, CellRecord>>;   // suite → server → newest cell
    prev: Record<string, Record<string, CellRecord>>;     // suite → server → the cell before it
    lastAt: string | null;
    results: number;
    fhirtone?: string;
};

const fmt = (iso?: string) => iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "";

// Sort key of a suite: FHIR Core first, then other specs, fhirtone's own checks (no spec) last.
const rank = (spec?: { canonical: string }) => !spec ? 2 : /hl7\.org\/fhir\/R\d/i.test(spec.canonical) ? 0 : 1;
const isCore = (spec?: { canonical: string }) => rank(spec) === 0;

// "HAPI FHIR JPA 8.8.0" / "Aidbox (edge)" + software version → short name and a version line.
function serverCol(id: string, title: string | undefined, cell: CellRecord): ServerCol {
    const t = title ?? cell.software ?? id;
    const paren = /\(([^)]*)\)\s*$/.exec(t)?.[1];
    const name = t.replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+v?\d+(\.\d+)+\S*$/, "").trim() || id;
    const version = (cell.softwareVersion || "").replace(/-[0-9a-f]{6,}$/, "") || /\d+(\.\d+)+/.exec(t)?.[0] || paren || "";
    return { id, title: name, version };
}

const sum = (c?: Counts) => ({ pass: c?.pass ?? 0, fail: (c?.fail ?? 0) + (c?.error ?? 0), unsupported: (c?.unsupported ?? 0) + (c?.skip ?? 0) });

/**
 * Build the home-page model from the store: newest and previous cell per suite × server,
 * suite metadata from the newest run of each suite, servers ranked by passes in FHIR suites.
 */
export default async function (ctx: Context, _session: Session | null, _opts: {}): Promise<Model> {
    const { store, config } = await ctx.fns.ft.store({});
    // a project that fixes its servers / suites (fhirtone.config.ts) shows only those
    const only = (list: unknown, id: string) => !Array.isArray(list) || list.includes(id);
    const all = (await store.cells()).filter(c => only(config.servers, c.server) && only(config.suites, c.suite)); // newest first
    const latest: Model["latest"] = {}, prev: Model["prev"] = {};
    for (const c of all) {
        const l = (latest[c.suite] ??= {});
        if (!l[c.server]) l[c.server] = c;
        else if (!(prev[c.suite] ??= {})[c.server]) prev[c.suite]![c.server] = c;
    }
    const infos = new Map((await store.listRuns()).map(r => [r.id, r.info]));
    const suites: SuiteRow[] = [];
    let results = 0, lastAt: string | null = null, fhirtone: string | undefined;
    const serverTitles: Record<string, string | undefined> = {};
    const current = await ctx.fns.ft.suiteIds({});
    for (const [suite, byServer] of Object.entries(latest)) {
        if (current && !current.has(suite)) continue;                 // renamed or removed suite: kept in the store, not shown
        const cells = Object.values(byServer);
        const newest = cells.reduce((a, b) => ((a.finishedAt ?? a.startedAt) >= (b.finishedAt ?? b.startedAt) ? a : b));
        const info = infos.get(newest.runId);
        const meta = info?.suites.find(s => s.id === suite);
        if (!meta) continue;                                          // a cell without its run: nothing to show
        for (const c of cells) {
            const i = infos.get(c.runId);
            serverTitles[c.server] ??= i?.servers.find(s => s.id === c.server)?.title;
            const k = sum(c.counts); results += k.pass + k.fail + k.unsupported;
            const at = c.finishedAt ?? c.startedAt;
            if (!lastAt || at > lastAt) { lastAt = at; fhirtone = i?.fhirtone; }
        }
        const [title, about] = (meta.title ?? suite).split(/\s+—\s+/);
        const cases = (meta.cases ?? []).map(c => ({ id: c.id, title: c.title ?? c.id, tests: c.tests }));
        suites.push({ id: suite, title: title!, about: meta.description ?? about ?? "", version: meta.version ?? newest.suiteVersion, tests: meta.tests, ran: fmt(newest.finishedAt ?? newest.startedAt), runId: newest.runId, spec: meta.spec, specLabel: meta.spec ? `spec ${meta.spec.version}` : "", cases });
    }
    suites.sort((a, b) => rank(a.spec) - rank(b.spec) || a.id.localeCompare(b.id));
    // Columns: every server with a cell, ranked by passes in FHIR Core suites, then overall.
    const ids = [...new Set(all.map(c => c.server))];
    const score = (sv: string, core: boolean) => suites.reduce((n, s) => n + (core && !isCore(s.spec) ? 0 : sum(latest[s.id]?.[sv]?.counts).pass), 0);
    ids.sort((a, b) => score(b, true) - score(a, true) || score(b, false) - score(a, false) || a.localeCompare(b));
    const servers = ids.map(id => serverCol(id, serverTitles[id], all.find(c => c.server === id)!));
    // Groups: FHIR Core by its canonical, one group per other spec (title without its version token), fhirtone's own checks last.
    const groups: GroupRow[] = [];
    for (const su of suites) {
        const id = !su.spec ? "fhirtone" : isCore(su.spec) ? `core:${su.spec.canonical}` : su.spec.canonical;
        let g = groups.find(x => x.id === id);
        if (!g) {
            const token = /\s+((?:v|R)\d+)$/.exec(su.title)?.[1];
            g = !su.spec ? { id, title: "fhirtone checks", spec: "", suites: [] }
                : isCore(su.spec) ? { id, title: "FHIR Core", spec: `${su.spec.canonical.split("/").pop()} ${su.spec.version}`, suites: [] }
                : { id, title: token ? su.title.slice(0, -token.length).trim() : su.title, spec: [token, su.spec.version].filter(Boolean).join(" "), suites: [] };
            groups.push(g);
        }
        g.suites.push(su.id);
    }
    const own = groups.find(g => g.id === "fhirtone");
    if (own) own.spec = own.suites.join(", ");
    return { servers, groups, suites, latest, prev, lastAt: lastAt ? fmt(lastAt) : null, results, fhirtone };
}
