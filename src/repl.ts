// `fhirtone repl --server <id> [command…]` — ask a FHIR server NOW, through its adapter (auth, start/stop).
// Read-only by design: metadata, read, search and a plain GET. No code is evaluated, nothing is written to
// the server or to the results store. A managed server (the adapter starts it) is stopped on exit, on Ctrl-C
// and on error; an attached one (<ID>_URL set) is left running — that decision belongs to the adapter's
// start/stop, exactly as in `fhirtone run`.
import type { FHIRServer, FHIRResponse } from "./server";

export const REPL_HELP = `fhirtone repl --server <id> [command …] [--json]
Live, read-only requests to one server through its adapter (auth included). Not saved results — those are
fhirtone runs / results / show.
  metadata [Type]                   software, FHIR version, resources; with a Type: interactions, search params
  read <Type>/<id>                  GET <Type>/<id>
  search <Type> [name=value …]      GET <Type>?…, one line per entry (add _count=N to limit)
  get <relative path>               any GET below the base, e.g. get Patient/1/_history
  help, exit
With commands as arguments each one runs once and the server is released; without, an interactive prompt.
--json prints the response body as JSON. Exit 1 if any command failed (HTTP ≥ 400, a network error or a
refused command) — with arguments and in the interactive prompt alike; the prompt keeps going after a failure.`;

const indent = (s: string) => s.split("\n").map(l => "  " + l).join("\n");
const pathOf = (url: string) => { try { const u = new URL(url); return u.pathname + u.search; } catch { return url; } };

/** Split "search Patient name=a b" into words, keeping quoted parts together. */
export const words = (line: string) => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(m => m[1] ?? m[2] ?? m[3]);

/** Run one REPL command against a ready adapter; returns the text to print and whether it succeeded. */
export async function replCommand(server: FHIRServer, line: string, opts: { json?: boolean } = {}): Promise<{ ok: boolean; text: string; quit?: boolean }> {
  const [cmd, ...rest] = words(line.trim());
  if (!cmd) return { ok: true, text: "" };
  if (cmd === "exit" || cmd === "quit") return { ok: true, text: "", quit: true };
  if (cmd === "help") return { ok: true, text: REPL_HELP };
  let url: string;
  if (cmd === "metadata" && rest.length <= 1) url = "metadata";
  else if (cmd === "read" && rest.length === 1 && /^[A-Z][A-Za-z]+\/[A-Za-z0-9\-.]{1,64}$/.test(rest[0])) url = rest[0];
  else if (cmd === "search" && rest.length >= 1 && /^[A-Z][A-Za-z]+$/.test(rest[0])) {
    const q = new URLSearchParams();
    for (const p of rest.slice(1)) { const i = p.indexOf("="); if (i < 1) return { ok: false, text: `search parameters are name=value: ${p}` }; q.append(p.slice(0, i), p.slice(i + 1)); }
    url = rest[0] + (q.size ? "?" + q : "");
  } else if (cmd === "get" && rest.length === 1 && !/^[a-z]+:|^\/\/|\.\./i.test(rest[0])) url = rest[0].replace(/^\//, "");
  else return { ok: false, text: `unknown or malformed command: ${line.trim()} (help lists them)` };

  let r: FHIRResponse<any>;
  const t0 = performance.now();
  try { r = await server.request("GET", url); }
  catch (e) { return { ok: false, text: `GET ${url} → network error: ${(e as Error).message}` }; }
  const ms = Math.round(performance.now() - t0);
  const head = `GET ${pathOf(r.response.url || url)} → ${r.status} (${ms} ms)`;
  const ok = r.status < 400;
  if (opts.json) return { ok, text: r.body !== null ? JSON.stringify(r.body, null, 2) : r.text };
  const b = r.body;
  let summary: string;
  if (!b) summary = r.text ? r.text.slice(0, 2000) : "(empty body)";
  else if (b.resourceType === "OperationOutcome") summary = (b.issue ?? []).map((i: any) => `${i.severity}: ${i.code}${i.diagnostics ? " — " + i.diagnostics : i.details?.text ? " — " + i.details.text : ""}`).join("\n") || "OperationOutcome";
  else if (cmd === "metadata" && b.resourceType === "CapabilityStatement") {
    const res: any[] = b.rest?.[0]?.resource ?? [];
    const one = rest[0] && res.find(x => x.type === rest[0]);
    if (rest[0] && !one) return { ok: false, text: `${head}\n  no ${rest[0]} in metadata (resources: ${res.length})` };
    summary = one
      ? [`${one.type}`, `  interactions: ${(one.interaction ?? []).map((i: any) => i.code).join(", ") || "none"}`,
         `  search: ${(one.searchParam ?? []).map((p: any) => p.name).join(", ") || "none"}`,
         ...(one.operation?.length ? [`  operations: ${one.operation.map((o: any) => "$" + o.name).join(", ")}`] : [])].join("\n")
      : [`software: ${b.software?.name ?? "?"} ${b.software?.version ?? ""}`.trimEnd(), `fhirVersion: ${b.fhirVersion ?? "?"}`,
         `resources (${res.length}): ${res.map(x => x.type).join(", ")}`, `metadata <Type> lists its interactions and search parameters`].join("\n");
  } else if (b.resourceType === "Bundle") {
    const es = b.entry ?? [];
    summary = [`Bundle ${b.type}${b.total !== undefined ? `, total ${b.total}` : ""}, ${es.length} entries${b.link?.some((l: any) => l.relation === "next") ? ", more pages" : ""}`,
      ...es.map((e: any) => `  ${e.search?.mode ?? "-"}  ${e.resource?.resourceType ?? "?"}/${e.resource?.id ?? "?"}${e.resource?.meta?.versionId ? ` v${e.resource.meta.versionId}` : ""}`)].join("\n");
  } else summary = JSON.stringify(b, null, 2);
  return { ok, text: `${head}\n${indent(summary)}` };
}

/** Start (when the adapter manages the server), run the commands or a prompt, always release the server. */
export async function repl(server: FHIRServer, dir: string, commands: string[], opts: { json?: boolean; log: (m: string) => void }): Promise<number> {
  let started = false, released = false, failed = false;
  const release = async () => {
    if (released) return; released = true;
    if (started && !process.env.FHIRTONE_KEEP) {
      try { await server.stop?.(); opts.log(`[${server.id}] stop() done (a managed server is shut down; an attached one is left running by its adapter)`); } catch (e) { opts.log(`[${server.id}] stop failed: ${(e as Error).message}`); }
    }
  };
  const onSignal = async () => { await release(); process.exit(130); };
  process.on("SIGINT", onSignal); process.on("SIGTERM", onSignal);
  try {
    if (server.start) {
      const { freePortBlock } = await import("./class-server");
      const port = await freePortBlock();
      started = true;
      await server.start({ port, dir, runId: `${server.id}-repl-${crypto.randomUUID().slice(0, 8)}`.toLowerCase().replace(/[^a-z0-9-]/g, "-"), log: m => opts.log(`[${server.id}] ${m}`) });
    }
    await server.ready();
    const base = "base" in server && typeof (server as any).base === "string" ? (server as any).base : "";
    opts.log(`[${server.id}] live ${base} — ${new Date().toISOString()} (not saved)`);
    if (commands.length) {
      for (const c of commands) { const r = await replCommand(server, c, opts); if (r.text) console.log(r.text); failed ||= !r.ok; if (r.quit) break; }
    } else {
      if (process.stdin.isTTY) process.stdout.write(`${server.id}> `);   // no prompt noise when commands are piped in
      for await (const line of console) {
        const r = await replCommand(server, line, opts);
        if (r.text) console.log(r.text);
        failed ||= !r.ok;   // the session goes on; the exit code still reports that a command failed
        if (r.quit) break;
        if (process.stdin.isTTY) process.stdout.write(`${server.id}> `);
      }
    }
  } finally {
    await release();
    process.off("SIGINT", onSignal); process.off("SIGTERM", onSignal);
  }
  return failed ? 1 : 0;
}
