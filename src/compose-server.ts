import { $ } from "bun";
import { FHIRServer, resolve, type StartOpts } from "./server";

/** A throwaway Compose project per run. A configured external FHIR base skips both up and down. */
export abstract class ComposeServer extends FHIRServer {
  abstract base: string;
  private project = "";
  private composeFile = "";
  private ports: Record<string, string> = {};

  protected async up({ dir, runId, log }: StartOpts, base: string, ports: Record<string, string>) {
    this.project = runId;
    this.composeFile = `${dir}/docker-compose.yaml`;
    this.ports = ports;
    this.base = base;
    log(`starting compose project ${runId} at ${base}`);
    await this.compose("up", "-d");
  }

  private async compose(...args: string[]) {
    const r = await $`docker compose -p ${this.project} -f ${this.composeFile} ${args}`.env({ ...process.env, ...this.ports }).quiet().nothrow();
    if (r.exitCode) throw new Error(`docker compose ${args.join(" ")}: ${r.stderr.toString().trim()}`);
  }

  async stop() {
    if (this.project) await this.compose("down", "-v");
  }

  protected requestFor(input: RequestInfo | URL, init?: RequestInit) {
    const req = new Request(resolve(this.base, input), init);
    if (!req.headers.has("accept")) req.headers.set("accept", "application/fhir+json");
    if (!req.headers.has("content-type")) req.headers.set("content-type", "application/fhir+json");
    return req;
  }

  fetch(input: RequestInfo | URL, init?: RequestInit) {
    return fetch(this.requestFor(input, init));
  }
}
