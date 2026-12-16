/**
 * The body of one test row on the case page: the test's metadata (id, spec, features, fixtures that open their code
 * in a popup, read-only, tags, order, scalar values of its `data`), the objects and arrays of its `data` as an accordion (YAML or JSON),
 * the highlighted body of its test function, and only the
 * servers where it failed, each with its message and a link to the HTTP evidence (the row already marks the rest).
 * @param opts.suite Suite id.
 * @param opts.test Test id.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; test: string }): Promise<string> {
    const kit = ctx.fns.kit;
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const M = await ctx.fns.ft.model({});
    const su = M.suites.find(s => s.id === opts.suite);
    if (!su) return kit.empty({ title: "No such suite" });
    const run = await ctx.fns.ft.run({ id: su.runId });
    const t = run?.plan[su.id]?.find(p => p.id === opts.test);
    if (!t) return kit.empty({ title: "This test is not in the latest run" });
    const name = t.id.slice(t.id.indexOf("/") + 1);
    const [src, def, res] = await Promise.all([
        ctx.fns.ft.testSource({ suite: su.id, file: t.file, line: t.line, name }),
        ctx.fns.ft.testDef({ suite: su.id, file: t.file, name }),
        ctx.fns.ft.statuses({ model: M, suite: su.id }),
    ]);
    const label = (text: string) => `<div class="mb-1 text-[11px] font-medium text-ink-subtle">${text}</div>`;
    const chips = (xs: string[]) => `<span class="flex flex-wrap gap-1">${xs.map(x => kit.chip({ text: x, mono: true })).join("")}</span>`;
    // The test's data: scalars go into the props, objects and arrays into an accordion (kit.data), in key order.
    const data = Object.entries(def?.data ?? {});
    const short = (v: unknown) => v === null || typeof v !== "object";
    const inline = (v: unknown) => typeof v === "string" ? esc(v) : `<span class="font-mono text-[12px]">${esc(JSON.stringify(v))}</span>`;

    // A fixture opens its code in a native popover: no script, closes on a click outside or Esc.
    const uid = t.id.replace(/[^\w-]/g, "_");
    const fixtures = await Promise.all((def?.fixtures ?? []).map(async f => {
        const fx = await ctx.fns.ft.fixtureSource({ suite: su.id, file: t.file, name: f });
        if (!fx) return kit.chip({ text: f, mono: true });
        const id = `fx-${uid}-${f.replace(/[^\w-]/g, "_")}`;
        const close = `<button type="button" popovertarget="${id}" popovertargetaction="hide" class="text-ink-subtle hover:text-ink" aria-label="Close">✕</button>`;
        return `<button type="button" popovertarget="${id}" class="inline-flex h-5 items-center rounded bg-accent/10 px-1.5 font-mono text-[11px] font-medium text-accent hover:bg-accent/15" title="Show the fixture">${esc(f)}</button>`
            + `<div popover id="${id}" class="kit-popover">${await kit.code({ code: fx.code, from: fx.from, file: t.file, links: close })}</div>`;
    }));
    // The suite helpers the test calls (ctx.fns.<name>) open their source the same way.
    const used = new Set([...(src?.code ?? "").matchAll(/ctx\.fns\.(\w+)/g)].map(m => m[1]!));
    const helpers = await Promise.all((await ctx.fns.ft.suiteFns({ suite: su.id })).filter(h => used.has(h.name)).map(async h => {
        const id = `fn-${uid}-${h.name}`;
        const close = `<button type="button" popovertarget="${id}" popovertargetaction="hide" class="text-ink-subtle hover:text-ink" aria-label="Close">✕</button>`;
        return `<button type="button" popovertarget="${id}" class="inline-flex h-5 items-center rounded bg-accent/10 px-1.5 font-mono text-[11px] font-medium text-accent hover:bg-accent/15" title="${esc(h.doc || "Show the helper")}">${esc(h.name)}</button>`
            + `<div popover id="${id}" class="kit-popover">${await kit.code({ code: h.code, from: h.from, file: h.file, links: close })}</div>`;
    }));
    const props = kit.props({ items: [
        { label: "Id", value: `<span class="font-mono text-[12px] text-ink-muted">${esc(`${su.id}#${t.id}`)}</span>` },
        ...(t.spec ? [{ label: "Spec", value: `<a class="text-accent hover:underline" href="${esc(t.spec)}" target="_blank" rel="noopener">${esc(t.anchors?.length ? t.anchors.join(" ") : t.spec)} ↗</a>` }] : []),
        ...(def?.features.length ? [{ label: "Features", value: chips(def.features) }] : []),
        ...(fixtures.length ? [{ label: "Fixtures", value: `<span class="flex flex-wrap gap-1">${fixtures.join("")}</span>` }] : []),
        ...(helpers.length ? [{ label: "Helpers", value: `<span class="flex flex-wrap gap-1">${helpers.join("")}</span>` }] : []),
        ...(def?.readOnly ? [{ label: "Read-only", value: "yes" }] : []),
        ...(def?.tags.length ? [{ label: "Tags", value: chips(def.tags) }] : []),
        ...(def?.after.length ? [{ label: "Runs after", value: chips(def.after) }] : []),
        ...(def?.timeoutMs ? [{ label: "Timeout", value: `${def.timeoutMs / 1000} s` }] : []),
        ...data.filter(([, v]) => short(v)).map(([k, v]) => ({ label: k, value: inline(v) })),
    ] });
    // The spec's own words for the rule, under the link to it.
    const quote = def?.quote ? `<blockquote class="mt-3 border-l-2 border-accent/40 pl-3 text-[13px] leading-5 text-ink-muted">${esc(def.quote)}${t.spec ? ` <a class="whitespace-nowrap text-[12px] text-accent hover:underline" href="${esc(t.spec)}" target="_blank" rel="noopener">${esc(t.anchors?.length ? t.anchors.join(" ") : "spec")} ↗</a>` : ""}</blockquote>` : "";
    const large = data.filter(([, v]) => !short(v));
    const blocks = large.length ? `<div class="mt-3">${await kit.data({ entries: large, id: uid })}</div>` : "";
    // A key of the test's data, where the code reads it (a line with test.data / ctx.data), opens its value in a popover.
    const dataPops: string[] = [];
    const linkData = async (html: string) => {
        const keys = data.map(([k]) => k).filter(k => /^[A-Za-z_$][\w$]*$/.test(k));
        if (!keys.length) return html;
        const re = new RegExp(`(<span style="[^"]*">)(\\s*)(${keys.join("|")})(</span>)`, "g");
        const used = new Set<string>();
        const out = html.replace(/<span class="line">([\s\S]*?)(?=<span class="line">|<\/code>)/g, (line: string) => {
            const text = line.replace(/<[^>]+>/g, "");
            if (!/\b(test\.data|ctx\.data)\b/.test(text)) return line;
            return line.replace(re, (_m: string, open: string, sp: string, k: string, close: string) => {
                used.add(k);
                return `${open}${sp}<button type="button" popovertarget="dt-${uid}-${k}" class="cursor-pointer underline decoration-dotted underline-offset-2 hover:bg-accent/10" title="Show ${esc(k)}">${k}</button>${close}`;
            });
        });
        for (const k of used) {
            const v = data.find(([x]) => x === k)![1];
            const close = `<button type="button" popovertarget="dt-${uid}-${k}" popovertargetaction="hide" class="text-ink-subtle hover:text-ink" aria-label="Close">✕</button>`;
            const yaml = typeof v === "object" && v !== null ? Bun.YAML.stringify(v, null, 2).trimEnd() : JSON.stringify(v);
            dataPops.push(`<div popover id="dt-${uid}-${k}" class="kit-popover">${await kit.code({ code: yaml, lang: "yaml", file: `ctx.test.data.${k}`, links: close })}</div>`);
        }
        return out;
    };
    const code = src ? await linkData(await kit.code({ code: src.code, from: src.from, file: t.file })) + dataPops.join("")
        : `<div class="text-[12px] text-ink-subtle">Source not found in <span class="font-mono">${esc(t.file)}</span></div>`;

    const ran = M.servers.filter(s => M.latest[su.id]?.[s.id]);
    const failed = ran.flatMap(s => {
        const r = res[t.id]?.[s.id];
        return r && (r.status === "fail" || r.status === "error") ? [{ s, r }] : [];
    });
    const failures = failed.map(({ s, r }) => {
        const msg = r.message?.split(/\n\s+at /)[0]?.trim();
        const evidence = `<a class="ml-auto shrink-0 text-[12px] text-ink-subtle hover:text-accent" href="/cell/${encodeURIComponent(su.id)}/${encodeURIComponent(s.id)}#${encodeURIComponent(t.id)}">Evidence →</a>`;
        return `<div class="py-1"><div class="flex min-h-6 items-center gap-2.5">${kit.status({ status: r.status })}<span class="shrink-0 text-ink">${esc(s.title)}</span><span class="min-w-0 flex-1 truncate text-[12px] text-ink-subtle">${esc(r.reason ?? "")}</span>${evidence}</div>${msg && msg !== r.reason ? `<pre class="ml-6 mt-1 overflow-auto whitespace-pre-wrap rounded-md bg-fail/5 px-2.5 py-1.5 text-[11.5px] leading-[17px] text-fail">${esc(msg)}</pre>` : ""}</div>`;
    }).join("");
    return `${props}${quote}${blocks}<div class="mt-3">${code}</div>${failures ? `<div class="mt-3">${label(`Failed on ${failed.length} of ${ran.length} servers`)}${failures}</div>` : ""}`;
}
