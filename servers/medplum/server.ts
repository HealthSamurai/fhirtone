import { defineServer } from "fhirtone";
import { $ } from "bun";

// Medplum server (Postgres + Redis). FHIR R4 at /fhir/R4. Every request needs a bearer token:
// login() runs the PKCE login of the seeded admin user and keeps the token. Ported from fhir262 impl/medplum.
const port = process.env.FHIRTONE_MEDPLUM_PORT ?? "18120";
const email = process.env.MEDPLUM_EMAIL ?? "admin@example.com";
const password = process.env.MEDPLUM_PASSWORD ?? "medplum_admin";

export default defineServer(({ dir, log }) => {
  let token = "";
  return {
    title: "Medplum (latest)",
    fhirVersion: "4.0.1",
    headers: () => (token ? { authorization: `Bearer ${token}` } : {}),

    async login(baseUrl: string) {
      const root = baseUrl.replace(/\/fhir\/R4\/?$/, "");
      const challenge = "fhirtone_challenge";
      const login = await fetch(`${root}/auth/login`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, codeChallengeMethod: "plain", codeChallenge: challenge }),
      });
      if (!login.ok) throw new Error(`medplum auth/login: ${login.status} ${await login.text()}`);
      const { code } = await login.json() as { code: string };
      const tok = await fetch(`${root}/oauth2/token`, {
        method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
        body: `grant_type=authorization_code&code=${encodeURIComponent(code)}&code_verifier=${challenge}`,
      });
      if (!tok.ok) throw new Error(`medplum oauth2/token: ${tok.status} ${await tok.text()}`);
      token = ((await tok.json()) as { access_token: string }).access_token;
    },

    // Only used when MEDPLUM_URL is not set.
    async start() {
      log("docker compose up (medplum + postgres + redis)…");
      const up = await $`docker compose -f ${dir}/docker-compose.yaml up -d`.quiet().nothrow();
      if (up.exitCode) throw new Error(`docker compose up: ${up.stderr.toString().trim().split("\n").pop()}`);
      for (let i = 0; i < 240; i++) {
        try { if ((await fetch(`http://localhost:${port}/healthcheck`)).ok) break; } catch {}
        await Bun.sleep(1000);
      }
      return { baseUrl: `http://localhost:${port}/fhir/R4` };
    },
    async stop() {
      await $`docker compose -f ${dir}/docker-compose.yaml down -v`.quiet();
    },
  };
});
