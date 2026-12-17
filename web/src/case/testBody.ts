import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reportJson } from "../../../src/ui/privacy";

type Exchange = { method: string; url: string; status?: number; error?: string; ms?: number; note?: string; step?: number; reqHeaders?: Record<string, string>; resHeaders?: Record<string, string>; reqBody?: string; resBody?: string };
type Step = { name: string; args: string; result?: string; error?: string; ms: number };
type Outcome = { status: string; reason?: string; message?: string; ms?: number; exchanges?: Exchange[]; steps?: Step[] };

/**
 * The opened test, opened in place under its row in the results matrix: the spec block (suite › page
 * › section › anchor, the spec's own words from TestDef.quote, "open in spec ↗"), one line of metadata chips
 * (features, fixtures and the suite helpers it calls, each opening its code in a popover, read-only; the full id on
 * the right), the body of its test function (keys of its data open their values), and the evidence: an accordion
 * per server (the failing one open) → per step (ctx.fns call, fixture, or direct calls) → per HTTP exchange that
 * opens to request and response headers and bodies. One page scroll, no tabs.
 * @param opts.suite Suite id.
 * @param opts.test Test id.
 */
/** Link text for a quote's source: "zulip › <stream> › <topic>" for chat.fhir.org, else the #anchor, else "spec". */
const sourceLabel = (href: string): string => {
    const z = href.match(/chat\.fhir\.org\/#narrow\/(?:stream|channel)\/(?:\d+-)?([^/]+)\/topic\/([^/]+)/);
    if (z) { const dec = (x: string) => { try { return decodeURIComponent(x.replace(/\.([0-9A-F]{2})/g, "%$1")).replace(/-/g, " "); } catch { return x; } }; return `zulip › ${dec(z[1]!)} › ${dec(z[2]!)}`; }
    return href.includes("#") ? href.slice(href.indexOf("#") + 1) : "spec";
};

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
    const [src, def] = await Promise.all([
        ctx.fns.ft.testSource({ suite: su.id, file: t.file, line: t.line, name }),
        ctx.fns.ft.testDef({ suite: su.id, file: t.file, name }),
    ]);
    const data = Object.entries(def?.data ?? {});
    const uid = t.id.replace(/[^\w-]/g, "_");
    const closeBtn = (id: string) => `<button type="button" popovertarget="${id}" popovertargetaction="hide" class="text-ink-subtle hover:text-ink" aria-label="Close">✕</button>`;
    const chip = (text: string) => `<span class="inline-flex h-6 shrink-0 items-center rounded bg-surface-2 px-2 font-mono text-[12px] text-ink-muted">${esc(text)}</span>`;
    const linkChip = (id: string, text: string, title: string) => `<button type="button" popovertarget="${id}" class="inline-flex h-6 shrink-0 items-center rounded bg-accent/10 px-2 font-mono text-[12px] text-accent underline decoration-dotted underline-offset-2 hover:bg-accent/15" title="${esc(title)}">${esc(text)}</button>`;

    // ① The spec: suite › page (the case title before its colon) › section (the "// ---- name" comment above the test) › anchor.
    const caseTitle = su.cases.find(k => k.id === t.case || t.id.startsWith(k.id + "/"))?.title ?? "";
    const page = caseTitle.split(":")[0]!.trim();
    const section = sectionOf(await ctx.fns.ft.suiteDir({ suite: su.id }), t.file, t.line);
    const trail = [`${su.title}${page ? " · " + page : ""}`, section, t.anchors.join(" ")].filter(Boolean)
        .map((x, i, a) => `<span class="${i === a.length - 1 && t.anchors.length ? "font-mono" : i === 0 ? "font-medium" : ""}">${esc(x)}</span>`).join(`<span class="text-ink-faint">›</span>`);
    const quotes = def?.quote.length ? def.quote : t.quote ?? [];
    const quoteHtml = quotes.map(q => {
        let href = t.spec;
        if (q.spec) { try { href = new URL(q.spec, t.spec).href; } catch { href = q.spec; } }
        const who = q.author ?? (href && /chat\.fhir\.org/.test(href) ? "" : "FHIR spec");
        const own = `<div class="mt-1 text-[12px] text-ink-subtle">— ${who ? `<span class="font-medium text-ink-muted">${esc(who)}</span>` : ""}${who && href ? " · " : ""}${href ? `<a class="text-accent hover:underline" href="${esc(href)}" target="_blank" rel="noopener">${esc(sourceLabel(href))} ↗</a>` : ""}</div>`;
        return `<blockquote class="whitespace-pre-line border-l-2 border-hairline pl-3 text-[14px] leading-6 text-ink">${esc(q.text)}${own}</blockquote>`;
    }).join("");
    const quoteList = quoteHtml ? `<div class="mt-2 space-y-3">${quoteHtml}</div>` : "";
    const spec = trail || quotes.length ? `<div data-part="spec">
    <div class="flex flex-wrap items-center gap-2 text-[12px] text-ink-subtle">${trail}${t.spec ? `<a class="ml-auto text-accent underline underline-offset-2" href="${esc(t.spec)}" target="_blank" rel="noopener">open in spec ↗</a>` : ""}</div>
    ${quoteList}</div>` : "";

    // ② One line of metadata: features, fixtures and helpers (their code in a popover), read-only, the full id on the right.
    const fixtures = await Promise.all((def?.fixtures ?? []).map(async f => {
        const fx = await ctx.fns.ft.fixtureSource({ suite: su.id, file: t.file, name: f });
        if (!fx) return chip(f);
        const id = `fx-${uid}-${f.replace(/[^\w-]/g, "_")}`;
        return linkChip(id, f, "Show the fixture") + `<div popover id="${id}" class="kit-popover">${await kit.code({ code: fx.code, from: fx.from, file: t.file, links: closeBtn(id) })}</div>`;
    }));
    const used = new Set([...(src?.code ?? "").matchAll(/ctx\.fns\.(\w+)/g)].map(m => m[1]!));
    const helpers = await Promise.all((await ctx.fns.ft.suiteFns({ suite: su.id })).filter(h => used.has(h.name)).map(async h => {
        const id = `fn-${uid}-${h.name}`;
        return linkChip(id, h.name, h.doc || "Show the helper") + `<div popover id="${id}" class="kit-popover">${await kit.code({ code: h.code, from: h.from, file: h.file, links: closeBtn(id) })}</div>`;
    }));
    const label = (s: string) => `<span class="text-ink-subtle">${s}</span>`;
    const scalars = data.filter(([, v]) => v === null || typeof v !== "object");
    const meta = `<div class="flex flex-wrap items-center gap-2 text-[12px]" data-part="meta">
    ${def?.level ? `<span class="inline-flex h-6 items-center rounded px-2 font-mono text-[12px] font-bold ${def.level === "SHALL" ? "bg-ink text-white" : def.level === "SHOULD" ? "border border-ink text-ink" : "border border-hairline text-ink-subtle"}" title="conformance level of the rule">${def.level}</span>` : ""}
    ${(def?.features ?? []).map(chip).join("")}
    ${fixtures.length ? label("fixture") + fixtures.join("") : ""}
    ${helpers.length ? label("helpers") + helpers.join("") : ""}
    ${def?.readOnly ? `<span class="inline-flex h-6 items-center rounded bg-pass/10 px-2 font-mono text-[12px] text-pass">read-only</span>` : ""}
    ${(def?.tags ?? []).map(x => chip("#" + x)).join("")}
    ${def?.after.length ? label("after") + def.after.map(chip).join("") : ""}
    ${def?.timeoutMs ? label(`timeout ${def.timeoutMs / 1000} s`) : ""}
    ${scalars.map(([k, v]) => label(`${esc(k)} <span class="font-mono text-ink-muted">${esc(typeof v === "string" ? v : JSON.stringify(v))}</span>`)).join("")}
    <span class="ml-auto font-mono text-[12px] text-ink-faint">${esc(`${su.id}#${t.id}`)}</span></div>`;

    // ③ The test code; a key of its data, where the code reads it, opens its value in a popover.
    const large = data.filter(([, v]) => v !== null && typeof v === "object");
    const blocks = large.length ? await kit.data({ entries: large, id: uid }) : "";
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

    // ④ Evidence: every server that ran the suite, failed first; inside, the calls grouped by step.
    const { store } = await ctx.fns.ft.store({});
    const outcomes = await Promise.all(M.servers.map(async s => {
        const c = M.latest[su.id]?.[s.id];
        const r = c ? (await store.results(c.runId, su.id, s.id)).find(x => x.test === t.id) : undefined;
        return { s, r: r ? JSON.parse(reportJson(r)) as Outcome : undefined };
    }));
    const kind = (r?: Outcome) => !r ? "none" : r.status === "fail" || r.status === "error" ? "fail" : r.status === "pass" ? "pass" : "na";
    const order: Record<string, number> = { fail: 0, pass: 1, na: 2, none: 3 };
    outcomes.sort((a, b) => order[kind(a.r)]! - order[kind(b.r)]!);
    const count = (k: string) => outcomes.filter(o => kind(o.r) === k).length;
    const counts = [`${count("fail")} failed`, `${count("pass")} passed`, `${count("na")} n/s`, `${count("none")} not run`].join(" · ");
    const calls = (n: number) => `${n} call${n === 1 ? "" : "s"}`;
    const chevron = `<svg class="kit-chevron size-3.5 shrink-0 text-ink-faint transition-transform duration-150" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>`;
    const box = (inner: string) => `<span class="grid size-5 shrink-0 place-items-center">${inner}</span>`;
    const mark = (r?: Outcome) => box(kit.status({ status: r?.status }));

    const server = async (s: (typeof M.servers)[number], r: Outcome | undefined, open: boolean) => {
        const xs = r?.exchanges ?? [], steps = r?.steps ?? [];
        const ms = r?.ms ?? xs.reduce((n, x) => n + (x.ms ?? 0), 0);
        const why = !r ? "not run" : r.reason ?? (r.status === "pass" ? "" : r.status === "unsupported" ? "not supported" : r.status);
        const summary = `${chevron}${mark(r)}<span class="shrink-0 font-medium text-ink">${esc(s.title)}</span><span class="min-w-0 flex-1 truncate text-ink-subtle" title="${esc(why)}">${esc(why)}</span>${r ? `<span class="shrink-0 text-[12px] tabular-nums text-ink-subtle">${calls(xs.length)} · ${ms} ms</span>` : ""}`;
        if (!r) return `<div class="flex min-h-10 items-center gap-2.5 border-t border-hairline first:border-t-0">${summary.replace(chevron, `<span class="size-3.5 shrink-0"></span>`)}</div>`;
        // Groups: the fixtures (exchanges with a note), each ctx.fns step in order, then the calls the test made itself.
        const groups: { name: string; xs: Exchange[]; ms: number; bad: boolean; mono: boolean }[] = [];
        for (const x of xs) if (x.step === undefined && x.note) {
            let g = groups.find(y => y.name === x.note);
            if (!g) groups.push(g = { name: x.note, xs: [], ms: 0, bad: false, mono: true });
            g.xs.push(x); g.ms += x.ms ?? 0;
        }
        steps.forEach((st, i) => {
            const mine = xs.filter(x => x.step === i);
            const args = st.args.replace(/^\[|\]$/g, "");
            const short = args.length > 60 ? args.slice(0, 60).replace(/[{[][^]*$/, "{…}") : args;
            groups.push({ name: `ctx.fns.${st.name}(${short})`, xs: mine, ms: st.ms, bad: !!st.error, mono: true });
        });
        const direct = xs.filter(x => x.step === undefined && !x.note);
        if (direct.length) groups.push({ name: "direct calls", xs: direct, ms: direct.reduce((n, x) => n + (x.ms ?? 0), 0), bad: false, mono: false });
        const failed = kind(r) === "fail";
        // A failing server opens its failing step: one that threw or got an error status, else the last step with calls.
        const badAt = groups.findIndex(g => g.bad);
        const lastWithCalls = groups.map(g => g.xs.length > 0).lastIndexOf(true);
        const pickOpen = !failed ? -1 : badAt >= 0 ? badAt : lastWithCalls;
        const isBad = (x: Exchange) => !!x.error || (x.status ?? 0) >= 400;
        const exchange = async (x: Exchange, open: boolean) => {
            let path = x.url; try { const u = new URL(x.url); path = u.pathname + u.search; } catch {}
            const bad = !!x.error || (x.status ?? 0) >= 400;
            const pretty = (b: string) => { try { return JSON.stringify(JSON.parse(b), null, 2); } catch { return b; } };
            const isJson = (b: string) => { try { JSON.parse(b); return true; } catch { return false; } };
            const part = async (title: string, h?: Record<string, string>, b?: string) => {
                const head = Object.entries(h ?? {}).map(([k, v]) => `${k}: ${v}`).join("\n");
                if (!head && !b) return "";
                return `<div class="min-w-0"><div class="mb-1 text-[11px] font-medium text-ink-subtle">${title}</div>${head ? `<pre class="whitespace-pre-wrap break-all font-mono text-[11.5px] leading-[17px] text-ink-muted">${esc(head)}</pre>` : ""}${b ? `<div class="kit-code kit-body kit-wrap mt-1">${await kit.highlight({ code: pretty(b), lang: isJson(b) ? "json" : "text" })}</div>` : ""}</div>`;
            };
            const body = `${await part("Request", x.reqHeaders, x.reqBody)}${await part("Response", x.resHeaders, x.resBody)}${x.error ? `<div class="font-mono text-[12px] text-fail">${esc(x.error)}</div>` : ""}`;
            return `<details class="kit-disclosure border-t border-hairline first:border-t-0"${open ? " open" : ""}>
<summary class="flex h-8 cursor-pointer select-none items-center gap-2.5 font-mono text-[12px] hover:bg-surface-1">${chevron}<span class="w-12 shrink-0 font-semibold text-ink-muted">${esc(x.method)}</span><span class="min-w-0 flex-1 truncate text-ink" title="${esc(x.url)}">${esc(path)}</span><span class="shrink-0 ${bad ? "text-fail" : "text-pass"}">${esc(x.status ?? x.error ?? "?")}</span><span class="w-14 shrink-0 text-right tabular-nums text-ink-faint">${x.ms != null ? x.ms + " ms" : ""}</span></summary>
<div class="space-y-3 pb-3 pl-6 pt-1">${body || `<div class="text-[12px] text-ink-faint">No headers or bodies recorded</div>`}</div></details>`;
        };
        const group = async (g: (typeof groups)[number], gi: number) => {
            // In the open step the first failing exchange opens, else its last one (usually the checked answer).
            const firstBad = g.xs.findIndex(isBad);
            const openX = gi !== pickOpen ? -1 : firstBad >= 0 ? firstBad : g.xs.length - 1;
            const rows = (await Promise.all(g.xs.map((x, i) => exchange(x, i === openX)))).join("");
            return `<details class="kit-disclosure border-t border-hairline"${gi === pickOpen ? " open" : ""}>
<summary class="flex h-8 cursor-pointer select-none items-center gap-2.5 hover:bg-surface-1">${chevron}<span class="min-w-0 flex-1 truncate ${g.mono ? "font-mono text-[12px] font-semibold" : "text-[12px] text-ink-muted"} ${g.bad ? "text-fail" : "text-ink"}" title="${esc(g.name)}">${esc(g.name)}</span><span class="shrink-0 font-mono text-[12px] text-ink-subtle">${calls(g.xs.length)} · ${g.ms} ms</span></summary>
<div class="pb-2 pl-6">${rows || `<div class="py-1 text-[12px] text-ink-faint">no HTTP calls</div>`}</div></details>`;
        };
        const msg = r.message?.split(/\n\s+at /)[0]?.trim();
        const message = msg && msg !== r.reason ? `<pre class="mb-2 whitespace-pre-wrap font-mono text-[12px] leading-[18px] text-fail">${esc(msg)}</pre>` : "";
        const inner = (await Promise.all(groups.map(group))).join("") || `<div class="py-1 text-[12px] text-ink-faint">no HTTP calls recorded</div>`;
        return `<details class="kit-disclosure border-t border-hairline first:border-t-0"${open ? " open" : ""} data-server="${esc(s.id)}">
<summary class="flex min-h-10 cursor-pointer select-none items-center gap-2.5 hover:bg-surface-1">${summary}</summary>
<div class="pb-3 pl-6">${message}${inner}</div></details>`;
    };
    const firstFail = outcomes.findIndex(o => kind(o.r) === "fail");
    const servers = (await Promise.all(outcomes.map((o, i) => server(o.s, o.r, i === firstFail)))).join("");
    const evidence = `<details open class="kit-disclosure" data-part="evidence">
<summary class="flex h-9 cursor-pointer select-none items-center gap-2.5 border-b border-hairline text-[12px]">${chevron}<span class="font-semibold text-ink">Evidence</span><span class="text-ink-subtle">${counts}</span><span class="ml-auto text-ink-subtle">last run · ${esc(su.ran)}</span></summary>
<div class="pl-0">${servers}</div></details>`;

    return `<div class="space-y-5 py-4" data-test-detail="${esc(t.id)}">${spec}${meta}${blocks}<div>${code}</div>${evidence}</div>`;
}

/** The section of a test: the nearest `// ---- name` comment above its line in the case file. */
function sectionOf(dir: string | null, file: string, line?: number): string {
    if (!dir || !line) return "";
    let text: string;
    try { text = readFileSync(join(dir, file), "utf8"); } catch { return ""; }
    const lines = text.split("\n").slice(0, line);
    for (let i = lines.length - 1; i >= 0; i--) {
        const m = /^\s*\/\/\s*-{6,}\s*(.+?)\s*$/.exec(lines[i]!);
        if (m) return m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1);
    }
    return "";
}
