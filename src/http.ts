import type { CallOpts, Http, Res } from "./types";

/** Raw FHIR HTTP client: no retries, redirects are not followed, the response is returned as is. */
export function makeHttp(baseUrl: string, headers: () => Record<string, string> = () => ({})): Http {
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
    const r = await fetch(url, {
      method, headers: h, redirect: "manual",
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await r.text();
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
