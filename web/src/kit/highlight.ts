import { createHighlighter, type Highlighter } from "shiki";

// Shiki, the highlighter Hyper uses (hyper-code2 src/markdown/highlight.ts): TextMate grammars, rendered on the
// server, so the browser gets coloured HTML and runs no highlighter. Like Hyper, each token carries its colours as
// CSS variables (--shiki-light, --shiki-dark) and the page picks one; procs' stylesheet forces
// `color: var(--shiki-light)` on every .shiki span, so single-theme inline colours would be wiped out.
const THEMES = { light: "github-light", dark: "github-dark" };
const LANGS = ["typescript", "tsx", "javascript", "json", "http", "shellscript", "sql", "xml", "markdown", "yaml"];
const ALIASES: Record<string, string> = { ts: "typescript", js: "javascript", jsx: "tsx", sh: "shellscript", bash: "shellscript", jsonc: "json" };
let building: Promise<Highlighter> | undefined;

/**
 * Highlight source code into HTML lines: one `<span class="line">` per line inside `<pre class="shiki"><code>`.
 * Unknown languages come back escaped and uncoloured.
 * @param opts.code Source text.
 * @param opts.lang Language id or alias (ts, js, json, sh, sql, …). @default "typescript"
 */
export default async function (ctx: Context, _session: Session | null, opts: { code: string; lang?: string }): Promise<string> {
    const lang = ALIASES[(opts.lang ?? "typescript").toLowerCase()] ?? (opts.lang ?? "typescript").toLowerCase();
    const hl = await (building ??= createHighlighter({ themes: Object.values(THEMES), langs: LANGS }));
    if (hl.getLoadedLanguages().includes(lang)) return hl.codeToHtml(opts.code, { lang, themes: THEMES, defaultColor: false });
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    return `<pre class="shiki"><code>${opts.code.split("\n").map(l => `<span class="line">${esc(l)}</span>`).join("\n")}</code></pre>`;
}
