/**
 * A compact button (28px): primary (accent fill), secondary (hairline border) or ghost. A link when href is given.
 * @param opts.label Button text (HTML allowed, e.g. an icon).
 * @param opts.href Makes it an <a>.
 * @param opts.variant primary | secondary | ghost. @default "secondary"
 * @param opts.attrs Extra raw attributes, e.g. hx-get="…" hx-target="…".
 */
export default function (_ctx: Context, _session: Session | null, opts: { label: string; href?: string; variant?: "primary" | "secondary" | "ghost"; attrs?: string }): string {
    const v = { primary: "bg-accent text-white hover:bg-accent-hover", secondary: "border border-hairline-strong bg-white text-ink hover:bg-surface-1", ghost: "text-ink-muted hover:bg-surface-1 hover:text-ink" }[opts.variant ?? "secondary"];
    const cls = `inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors duration-100 ${v}`;
    return opts.href ? `<a href="${opts.href}" class="${cls}" ${opts.attrs ?? ""}>${opts.label}</a>` : `<button type="button" class="${cls}" ${opts.attrs ?? ""}>${opts.label}</button>`;
}
