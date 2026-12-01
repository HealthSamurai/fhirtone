import type { CallOpts, Exchange, Http, Res } from "./types";

const CAP = 20_000;
const cut = (s: string) => s.length > CAP ? s.slice(0, CAP) + `\n… (${s.length - CAP} more chars)` : s;
const hide = (h: Record<string, string>) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, /^(authorization|cookie|x-api-key)$/i.test(k) ? "***" : v]));

/** Raw FHIR HTTP client: no retries, redirects are not followed, the response is returned as is. */
/** onExchange: called after every call with the request/response pair (credentials hidden) — the report shows it. */
export function makeHttp(baseUrl: string, headers: () => Record<string, string> = () => ({}), onExchange?: (x: Exchange) => void): Http {
  const base = baseUrl.replace(/\/$/, "");
  async function call(method: string, path: string, body?: unknown, opts: CallOpts = {}): Promise<Res> {
    const url = new URL(path.startsWith("http") ? path : base + (path.startsWith("/") ? path : "/" + path));
    for (const [k, v] of Object.entries(opts.query ?? {}))
      for (const one of Array.isArray(v) ? v : [v]) url.searchParams.append(k, one);
    const sameOrigin = url.origin === new URL(base).origin;
    const h: Record<string, string> = {
      accept: "application/fhir+json",
      ...(body !== undefined ? { "content-type": "application/fhir+json" } : {}),
      ...(sameOrigin ? headers() : {}),   // never send credentials to another origin
      ...opts.headers,
    };
    const payload = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
    const t0 = performance.now();
    const x: Exchange = { method, url: url.toString(), reqHeaders: hide(h), reqBody: payload === undefined ? undefined : cut(payload), ms: 0 };
    let r: Response, text: string;
    try {
      r = await fetch(url, { method, headers: h, redirect: "manual", body: payload });
      text = await r.text();
    } catch (e: any) {
      x.error = String(e?.message ?? e); x.ms = Math.round(performance.now() - t0); onExchange?.(x);
      throw e;
    }
    Object.assign(x, { status: r.status, resHeaders: Object.fromEntries(r.headers), resBody: cut(text), ms: Math.round(performance.now() - t0) });
    onExchange?.(x);
    return {
      status: r.status, headers: r.headers, body: text,
      json() {
        try { return JSON.parse(text); }
        catch { throw new Error(`${method} ${url.pathname}: response is not JSON (status ${r.status}): ${text.slice(0, 200)}`); }
      },
    };
  }
  return {
    baseUrl: base,
    call,
    callGET: (p, o) => call("GET", p, undefined, o),
    callPOST: (p, b, o) => call("POST", p, b, o),
    callPUT: (p, b, o) => call("PUT", p, b, o),
    callDELETE: (p, o) => call("DELETE", p, undefined, o),
  };
}
