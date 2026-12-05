/**
 * Structured values (a test's `data`) as an accordion: one row per key with a short hint, opening in place to the
 * whole value. One switch for the group shows every value as YAML (default) or JSON — no script, CSS :has. A value is
 * never cut or put in its own scroll box: an open row is as long as its value, the page is the only scroll.
 * @param opts.entries Key → value pairs in order: objects and arrays (scalars belong in kit.props).
 * @param opts.id Unique on the page: names the YAML/JSON switch of this group.
 * @param opts.label Group label. @default "Data"
 */
export default async function (ctx: Context, _session: Session | null, opts: { entries: [string, unknown][]; id: string; label?: string }): Promise<string> {
    if (!opts.entries.length) return "";
    const kit = ctx.fns.kit;
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const hint = (v: unknown) => {
        if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? "" : "s"}`;
        if (!v || typeof v !== "object") return "";
        const type = (v as { resourceType?: unknown }).resourceType;
        return typeof type === "string" ? type : `${Object.keys(v).length} keys`;
    };
    const name = `fmt-${opts.id.replace(/[^\w-]/g, "_")}`;
    const fmt = (f: "yaml" | "json") => `<label><input type="radio" name="${name}" value="${f}"${f === "yaml" ? " checked" : ""}>${f.toUpperCase()}</label>`;
    const rows = await Promise.all(opts.entries.map(async ([k, v]) => {
        const [yaml, json] = await Promise.all([
            kit.highlight({ code: Bun.YAML.stringify(v, null, 2).trimEnd(), lang: "yaml" }),
            kit.highlight({ code: JSON.stringify(v, null, 2), lang: "json" }),
        ]);
        return kit.disclosure({
            summary: `<span class="font-mono text-[12px] text-ink">${esc(k)}</span><span class="min-w-0 truncate text-[12px] text-ink-subtle">${esc(hint(v))}</span>`,
            body: `<div class="kit-code kit-body rounded-lg border border-hairline"><div class="kit-yaml">${yaml}</div><div class="kit-json">${json}</div></div>`,
        });
    }));
    return `<div class="kit-data"><div class="mb-1 flex items-center"><span class="text-[11px] font-medium text-ink-subtle">${esc(opts.label ?? "Data")}</span><span class="kit-fmt ml-auto">${fmt("yaml")}${fmt("json")}</span></div><div class="border-t border-hairline">${rows.join("")}</div></div>`;
}
