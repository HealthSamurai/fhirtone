/**
 * Quotes of the spec under one link each: the spec's own words, a left rule, and "anchor ↗" after the text. A quote
 * without its own place links to `spec` (the test's or the case's rule).
 * @param opts.quotes The quotes: text and, when it comes from another place than the rule, its spec page or anchor.
 * @param opts.spec Full URL of the rule; a quote's own `spec` is resolved against it.
 * @param opts.label Link text when the URL has no #anchor. @default "spec"
 */
export default async function (ctx: Context, _session: Session | null, opts: { quotes: { text: string; spec?: string }[]; spec?: string; label?: string }): Promise<string> {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const url = (s?: string) => { if (!s) return opts.spec; try { return new URL(s, opts.spec).href; } catch { return s; } };
    const link = (u?: string) => u ? ` <a class="whitespace-nowrap text-[12px] text-accent hover:underline" href="${esc(u)}" target="_blank" rel="noopener">${esc(u.includes("#") ? u.slice(u.indexOf("#") + 1) : opts.label ?? "spec")} ↗</a>` : "";
    return opts.quotes.map(q => `<blockquote class="mt-3 border-l-2 border-accent/40 pl-3 text-[13px] leading-5 text-ink-muted">${esc(q.text)}${link(url(q.spec))}</blockquote>`).join("");
}
