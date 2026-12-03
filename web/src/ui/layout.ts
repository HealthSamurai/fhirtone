/**
 * fhirtone page shell: stylesheets, htmx, the top bar (brand, sections, New run) and `#main`.
 * Overrides procs.ui.layout for every page of the app.
 * @param opts.title Browser tab title.
 * @param opts.main Page body HTML.
 * @param opts.nav Current top-bar section. @default "results"
 */
export default function (ctx: Context, _session: Session | null, opts: { title?: string; main: string; nav?: string }): string {
    const ui = ctx.fns.procs.ui;
    const esc = (s: unknown) => ui.escape({ text: s });
    const css = (ctx.state.procs?.styles ?? []).map((s: any) => `<link rel="stylesheet" href="${esc(s.href)}">`).join("\n");
    const tabs = ui.tabs({ current: opts.nav ?? "results", items: [
        { value: "results", label: "Results", href: "/" },
    ] });
    return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title ?? "fhirtone")}</title>
<script src="/procs/ui/htmx.js" defer></script>
${css}
</head>
<body class="min-h-screen bg-base-200 text-sm text-base-content">
<header class="flex h-12 items-center gap-6 border-b border-base-300 bg-base-100 px-6">
  <a href="/" class="flex items-center gap-2 font-semibold"><span class="size-2 rounded-full bg-success"></span>fhirtone</a>
  ${tabs}
</header>
<main id="main" class="mx-auto max-w-[1400px] p-6">${opts.main}</main>
</body>
</html>`;
}
