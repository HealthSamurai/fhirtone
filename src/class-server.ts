import type { FHIRServer } from "./server";
import type { Resource } from "./types";

/** Start when supported, wait for readiness, and release the adapter even after a failed start/probe. */
export async function withClassServer<T>(inst: FHIRServer, dir: string, runId: string, log: (msg: string) => void, use: (statement: Resource) => Promise<T>): Promise<T> {
  let started = false;
  try {
    if (inst.start) {
      const port = await freePortBlock();
      log(`[${inst.id}] starting on port ${port}…`);
      started = true;
      await inst.start({ port, dir, runId: `${inst.id}-${runId}`.toLowerCase().replace(/[^a-z0-9-]/g, "-"), log: m => log(`[${inst.id}] ${m}`) });
    }
    await inst.ready();
    const cs = await inst.capabilities();
    if (cs.status !== 200) throw new Error(`metadata → ${cs.status}`);
    if (!cs.body || typeof cs.body.resourceType !== "string") throw new Error("metadata is not a FHIR resource");
    return await use(cs.body);
  } finally {
    if (started && !process.env.FHIRTONE_KEEP) {
      try { await inst.stop?.(); } catch (e) { log(`[${inst.id}] stop failed: ${(e as Error).message}`); }
    }
  }
}

/** A block of 10 free host ports; returns the first. */
export async function freePortBlock(): Promise<number> {
  for (let i = 0; i < 50; i++) {
    const base = 20000 + Math.floor(Math.random() * 4000) * 10;
    const held: { stop(): void }[] = [];
    try {
      for (let p = base; p < base + 10; p++) held.push(Bun.listen({ hostname: "0.0.0.0", port: p, socket: { data() {} } }));
      return base;
    } catch { /* taken — try another block */ } finally { for (const h of held) h.stop(); }
  }
  throw new Error("no free block of 10 ports");
}
