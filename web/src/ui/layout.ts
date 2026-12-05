/**
 * fhirtone page shell (web/DESIGN.md): white canvas, a 44px top bar with the brand and sections, and `#main`.
 * Overrides procs.ui.layout for every page of the app.
 * @param opts.title Browser tab title.
 * @param opts.main Page body HTML.
 * @param opts.nav Current top-bar section href. @default "/"
 */
export default function (ctx: Context, _session: Session | null, opts: { title?: string; main: string; nav?: string }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const css = (ctx.state.procs?.styles ?? []).map((s: any) => `<link rel="stylesheet" href="${esc(s.href)}">`).join("\n");
    const tabs = ctx.fns.kit.tabs({ current: opts.nav ?? "/", items: [{ label: "Results", href: "/" }, { label: "Components", href: "/kit" }] });
    return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title ?? "fhirtone")}</title>
<script src="/procs/ui/htmx.js" defer></script>
${css}
</head>
<body class="kit min-h-screen bg-white">
<header class="sticky top-0 z-10 flex h-11 items-stretch gap-6 border-b border-hairline bg-white/95 px-6 backdrop-blur">
  <a href="/" class="flex items-center gap-2 text-[13px] font-semibold text-ink"><span class="size-2.5 rounded-full bg-accent"></span>fhirtone</a>
  ${tabs}
</header>
<main id="main" class="mx-auto max-w-[1200px] px-6 pb-16 pt-5">${opts.main}</main>
</body>
</html>`;
}
