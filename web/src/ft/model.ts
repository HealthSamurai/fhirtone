import type { CellRecord, Counts } from "../../../src/store";

export type ServerCol = { id: string; title: string; version: string };
export type SuiteRow = { id: string; title: string; about: string; version?: string; tests: number; ran: string; runId: string; spec?: { canonical: string; version: string } };
export type Group = { id: string; title: string; spec: string; suites: SuiteRow[] };
export type Model = {
    servers: ServerCol[];
    groups: Group[];
    latest: Record<string, Record<string, CellRecord>>;   // suite → server → newest cell
    prev: Record<string, Record<string, CellRecord>>;     // suite → server → the cell before it
    lastAt: string | null;
    results: number;
    fhirtone?: string;
};

const fmt = (iso?: string) => iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "";

// Suites are grouped by the spec they test: FHIR core pages, an IG, or fhirtone's own checks (no spec).
function groupOf(spec?: { canonical: string; version: string }): { id: string; title: string; spec: string } {
    if (!spec) return { id: "fhirtone", title: "fhirtone checks", spec: "smoke" };
    const m = /hl7\.org\/fhir\/(R4B?|R5|R6)\//i.exec(spec.canonical);
    if (m) return { id: `core-${m[1]!.toLowerCase()}`, title: "FHIR Core", spec: `${m[1]} ${spec.version}` };
    if (/sql-on-fhir/i.test(spec.canonical)) return { id: "sof", title: "SQL on FHIR", spec: `v2 ${spec.version}` };
    const name = spec.canonical.replace(/^https?:\/\//, "").replace(/\/$/, "");
    return { id: name, title: name, spec: spec.version };
}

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
    const { store } = await ctx.fns.ft.store({});
    const all = await store.cells();                                  // newest first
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
    for (const [suite, byServer] of Object.entries(latest)) {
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
        suites.push({ id: suite, title: title!, about: about ?? "", version: meta.version ?? newest.suiteVersion, tests: meta.tests, ran: fmt(newest.finishedAt ?? newest.startedAt), runId: newest.runId, spec: meta.spec });
    }
    const groups: Group[] = [];
    for (const s of suites.sort((a, b) => a.id.localeCompare(b.id))) {
        const g = groupOf(s.spec);
        let grp = groups.find(x => x.id === g.id);
        if (!grp) groups.push(grp = { ...g, suites: [] });
        grp.suites.push(s);
    }
    groups.sort((a, b) => (a.id === "fhirtone" ? 1 : 0) - (b.id === "fhirtone" ? 1 : 0) || a.id.localeCompare(b.id));
    // Columns: every server with a cell, ranked by passes in FHIR Core suites, then overall.
    const ids = [...new Set(all.map(c => c.server))];
    const score = (sv: string, core: boolean) => suites.reduce((n, s) => n + (core && !groupOf(s.spec).id.startsWith("core") ? 0 : sum(latest[s.id]?.[sv]?.counts).pass), 0);
    ids.sort((a, b) => score(b, true) - score(a, true) || score(b, false) - score(a, false) || a.localeCompare(b));
    const servers = ids.map(id => serverCol(id, serverTitles[id], all.find(c => c.server === id)!));
    return { servers, groups, latest, prev, lastAt: lastAt ? fmt(lastAt) : null, results, fhirtone };
}
