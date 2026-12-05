/**
 * One recorded HTTP call as a disclosure row: method, path, note (fixture, incoming), status and time; request
 * and response bodies when opened. Bodies are shown as recorded (already redacted and cut by fhirtone).
 * @param opts.exchange Exchange from a fhirtone result.
 */
export default function (ctx: Context, _session: Session | null, opts: { exchange: { method: string; url: string; status?: number; error?: string; ms?: number; note?: string; reqBody?: string; resBody?: string } }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const x = opts.exchange;
    let path = x.url; try { const u = new URL(x.url); path = u.pathname + u.search; } catch {}
    const bad = x.error || (x.status ?? 0) >= 400;
    const pretty = (s: string) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };
    const pre = (label: string, s?: string) => s ? `<div class="min-w-0 flex-1"><div class="mb-1 text-[11px] font-medium text-ink-subtle">${label}</div><pre class="max-h-80 overflow-auto rounded-md bg-surface-2 p-2.5 text-[11.5px] leading-[17px] text-ink-muted">${esc(pretty(s))}</pre></div>` : "";
    const summary = `<span class="w-14 shrink-0 font-mono text-[12px] font-medium text-ink-muted">${esc(x.method)}</span><span class="min-w-0 truncate font-mono text-[12px] text-ink" title="${esc(x.url)}">${esc(path)}</span>${x.note ? ctx.fns.kit.chip({ text: x.note }) : ""}<span class="ml-auto shrink-0 font-mono text-[12px] ${bad ? "text-fail" : "text-pass"}">${esc(x.status ?? x.error ?? "?")}</span><span class="w-14 shrink-0 text-right text-[12px] tabular-nums text-ink-faint">${x.ms != null ? x.ms + " ms" : ""}</span>`;
    const body = x.reqBody || x.resBody ? `<div class="flex gap-3">${pre("Request", x.reqBody)}${pre("Response", x.resBody)}</div>` : `<div class="text-[12px] text-ink-faint">No bodies</div>`;
    return ctx.fns.kit.disclosure({ summary, body });
}
