import { expect, test } from "bun:test";
import Aidbox from "../servers/aidbox/server";
import Medplum from "../servers/medplum/server";
import SofJs from "../servers/sof-js/server";

// Exercise the real fetch boundary without a licensed instance or a Docker daemon.
test("authenticated adapters keep credentials on their FHIR origin", async () => {
  const echo = () => Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: req => Response.json({ auth: req.headers.get("authorization"), accept: req.headers.get("accept") }) });
  const own = echo(), other = echo();
  try {
    const aidbox = new Aidbox();
    aidbox.clientId = "test"; aidbox.secret = "example";
    const medplum = new Medplum(); medplum.token = "example";
    for (const [server, auth] of [[aidbox, `Basic ${btoa("test:example")}`], [medplum, "Bearer example"]] as const) {
      server.base = own.url.href;
      expect(await (await server.fetch("metadata")).json()).toEqual({ auth, accept: "application/fhir+json" });
      expect(await (await server.fetch(other.url)).json()).toEqual({ auth: null, accept: "application/fhir+json" });
    }
  } finally { own.stop(true); other.stop(true); }
});

test("sof-js exposes a redirect before the client follows the opaque result URL", async () => {
  const source = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: req => new URL(req.url).pathname === "/job" ? new Response(null, { status: 303, headers: { location: new URL("/output/opaque", req.url).href } }) : new Response("one,two", { headers: { "content-type": "text/csv" } }) });
  try {
    const server = new SofJs(); server.base = source.url.href;
    const status = await server.sof.request("GET", "job");
    expect(status.status).toBe(303);
    expect(status.body).toBeNull();
    const output = await server.sof.request("GET", status.headers.location!);
    expect(output.status).toBe(200);
    expect(output.body).toBe("one,two");
  } finally { source.stop(true); }
});
