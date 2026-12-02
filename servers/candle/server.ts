import { ComposeServer, type StartOpts } from "fhirtone";

export default class Candle extends ComposeServer {
  title = "fhir-candle (latest)";
  base = process.env.CANDLE_URL ?? "";

  async start(opts: StartOpts) {
    if (this.base) return;
    const port = process.env.FHIRTONE_CANDLE_PORT ?? String(opts.port);
    await this.up(opts, `http://localhost:${port}/fhir/r4`, { FHIRTONE_CANDLE_PORT: port });
  }
}
