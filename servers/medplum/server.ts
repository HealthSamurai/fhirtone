import { ComposeServer, type StartOpts } from "fhirtone";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default class Medplum extends ComposeServer {
  title = "Medplum (latest)";
  base = process.env.MEDPLUM_URL ?? "";
  token = "";
  private work = "";

  async start(opts: StartOpts) {
    if (!this.base) {
      const port = process.env.FHIRTONE_MEDPLUM_PORT ?? String(opts.port);
      const db = process.env.FHIRTONE_MEDPLUM_DB_PORT ?? String(opts.port + 1);
      const redis = process.env.FHIRTONE_MEDPLUM_REDIS_PORT ?? String(opts.port + 2);
      const root = `http://localhost:${port}`;
      this.work = await mkdtemp(join(tmpdir(), "fhirtone-medplum-"));
      const file = join(this.work, "config.json");
      const config = await Bun.file(join(opts.dir, "config.json")).json();
      config.baseUrl = `${root}/`;
      config.storageBaseUrl = `${root}/storage/`;
      config.database.port = Number(db);
      config.redis.port = Number(redis);
      await Bun.write(file, JSON.stringify(config));
      await this.up(opts, `${root}/fhir/R4`, { FHIRTONE_MEDPLUM_PORT: port, FHIRTONE_MEDPLUM_DB_PORT: db, FHIRTONE_MEDPLUM_REDIS_PORT: redis, FHIRTONE_MEDPLUM_CONFIG: file });
      const deadline = AbortSignal.timeout(180_000);
      while (true) {
        deadline.throwIfAborted();
        const r = await fetch(`${root}/healthcheck`, { signal: deadline }).catch(() => null);
        await r?.body?.cancel();
        if (r?.ok) break;
        await Bun.sleep(1000);
      }
    }
    const root = this.base.replace(/\/fhir\/R4\/?$/, "");
    const challenge = "fhir262_challenge";
    const login = await fetch(`${root}/auth/login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: process.env.MEDPLUM_EMAIL ?? "admin@example.com", password: process.env.MEDPLUM_PASSWORD ?? "medplum_admin", codeChallengeMethod: "plain", codeChallenge: challenge }),
    });
    if (!login.ok) throw new Error(`Medplum /auth/login: HTTP ${login.status}`);
    const { code } = await login.json();
    if (!code) throw new Error("Medplum login did not return an authorization code");
    const response = await fetch(`${root}/oauth2/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: challenge }) });
    if (!response.ok) throw new Error(`Medplum /oauth2/token: HTTP ${response.status}`);
    this.token = (await response.json()).access_token;
    if (!this.token) throw new Error("Medplum did not return an access token");
  }

  async stop() {
    try { await super.stop(); } finally { if (this.work) await rm(this.work, { recursive: true, force: true }); }
  }

  fetch(input: RequestInfo | URL, init?: RequestInit) {
    const req = this.requestFor(input, init);
    if (new URL(req.url).origin === new URL(this.base).origin && !req.headers.has("authorization")) req.headers.set("authorization", `Bearer ${this.token}`);
    return fetch(req);
  }
}
