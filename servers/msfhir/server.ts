import { ComposeServer, type StartOpts } from "fhirtone";

export default class MicrosoftFHIR extends ComposeServer {
  title = "Microsoft FHIR Server (R4, SQL Server)";
  base = process.env.MSFHIR_URL ?? "";

  async start(opts: StartOpts) {
    if (this.base) return;
    const port = process.env.FHIRTONE_MSFHIR_PORT ?? String(opts.port);
    await this.up(opts, `http://localhost:${port}`, {
      FHIRTONE_MSFHIR_PORT: port, FHIRTONE_MSFHIR_SQL_PORT: process.env.FHIRTONE_MSFHIR_SQL_PORT ?? String(opts.port + 1),
    });
    // Metadata can answer before the SQL database and its schema have finished initializing.
    const deadline = AbortSignal.timeout(400_000);
    while (true) {
      deadline.throwIfAborted();
      const r = await this.fetch("health/check", { signal: deadline }).catch(() => null);
      await r?.body?.cancel();
      if (r?.ok) return;
      await Bun.sleep(1000);
    }
  }
}
