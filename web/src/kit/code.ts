/**
 * Highlighted code (kit.highlight: Shiki, github-light) on white in a hairline frame with line numbers from `from`, under an optional file header.
 * @param opts.code Source text.
 * @param opts.lang Language. @default "typescript"
 * @param opts.from Number of the first line. @default 1
 * @param opts.file File name shown in the header.
 * @param opts.links HTML links on the right of the header (e.g. spec ↗).
 */
export default async function (ctx: Context, _session: Session | null, opts: { code: string; lang?: string; from?: number; file?: string; links?: string }): Promise<string> {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const body = await ctx.fns.kit.highlight({ code: opts.code, lang: opts.lang });
    const head = opts.file ? `<div class="flex h-8 items-center gap-3 border-b border-hairline bg-white px-3 text-[12px]"><span class="font-mono text-ink-muted">${esc(opts.file)}${opts.from ? `<span class="text-ink-faint">:${opts.from}</span>` : ""}</span>${opts.links ? `<span class="ml-auto flex items-center gap-3 text-ink-subtle">${opts.links}</span>` : ""}</div>` : "";
    return `<div class="kit-code overflow-hidden rounded-lg border border-hairline">${head}<div style="--from:${Math.max(0, (opts.from ?? 1) - 1)}">${body}</div></div>`;
}
