/**
 * A small label: neutral (default), accent, or an outcome tone. Use mono for ids, methods and paths.
 * @param opts.text Label text.
 * @param opts.tone neutral | accent | pass | fail | partial. @default "neutral"
 * @param opts.mono Monospace text. @default false
 * @param opts.title Tooltip.
 */
export default function (ctx: Context, _session: Session | null, opts: { text: string; tone?: "neutral" | "accent" | "pass" | "fail" | "partial"; mono?: boolean; title?: string }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const tones = { neutral: "bg-surface-2 text-ink-muted", accent: "bg-accent/10 text-accent", pass: "bg-pass/10 text-pass", fail: "bg-fail/10 text-fail", partial: "bg-partial/10 text-partial" };
    return `<span class="inline-flex h-5 shrink-0 items-center rounded px-1.5 text-[11px] font-medium leading-4 ${tones[opts.tone ?? "neutral"]} ${opts.mono ? "font-mono" : ""}"${opts.title ? ` title="${esc(opts.title)}"` : ""}>${esc(opts.text)}</span>`;
}
