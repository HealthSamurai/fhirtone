import { expect, test } from "bun:test";
import { rest } from "./rest";
import { match, explain } from "./match";
import type { TestCtx } from "./suite";

/** A ctx whose server.fetch answers from a handler and keeps the requests it saw. */
function fakeCtx(handler: (req: Request) => Response) {
  const seen: { method: string; url: string; headers: Headers; body: string }[] = [];
  const ctx = {
    server: {
      async fetch(input: string, init: RequestInit = {}) {
        const req = new Request(new URL(input, "http://fhir.test/base/"), init);
        seen.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: await req.clone().text(),
        });
        return handler(req);
      },
    },
    match(actual: unknown, pattern: unknown) {
      const ms = match(actual, pattern);
      if (ms.length) throw new Error(explain(ms));
    },
  } as unknown as TestCtx;
  return { ctx, seen };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/fhir+json", ...headers },
  });

test("get/post/put/delete send method, path, query, headers and body as written, and parse the answer", async () => {
  const { ctx, seen } = fakeCtx(req =>
    req.method === "DELETE"
      ? new Response(null, { status: 204 })
      : json(200, { resourceType: "Patient", id: "pt-1" }),
  );
  const g = await rest.get(ctx, {
    path: "Patient",
    query: { identifier: "urn:x|1", _include: ["a", "b"] },
  });
  const p = await rest.post(ctx, {
    path: "Patient",
    headers: { Prefer: "return=minimal" },
    body: { resourceType: "Patient" },
  });
  await rest.put(ctx, {
    path: "Patient/pt-1",
    headers: { "If-Match": 'W/"1"' },
    body: { resourceType: "Patient", id: "pt-1" },
  });
  const d = await rest.delete(ctx, { path: "Patient/pt-1" });
  expect(g).toMatchObject({ status: 200, body: { id: "pt-1" } });
  expect(p.headers.get("content-type")).toBe("application/fhir+json");
  expect(d).toMatchObject({ status: 204, body: null, text: "" });
  expect(seen.map(s => `${s.method} ${new URL(s.url).pathname}${new URL(s.url).search}`)).toEqual([
    "GET /base/Patient?identifier=urn%3Ax%7C1&_include=a&_include=b",
    "POST /base/Patient",
    "PUT /base/Patient/pt-1",
    "DELETE /base/Patient/pt-1",
  ]);
  expect(seen[0].headers.get("accept")).toBe("application/fhir+json");
  expect(seen[0].headers.has("content-type")).toBe(false);
  expect(seen[1].headers.get("content-type")).toBe("application/fhir+json");
  expect(seen[1].headers.get("prefer")).toBe("return=minimal");
  expect(seen[1].body).toBe('{"resourceType":"Patient"}');
  expect(seen[2].headers.get("if-match")).toBe('W/"1"');
});

test("answer bodies parse by Content-Type: ndjson → rows, csv → row objects, other text stays text", async () => {
  const bodies: Record<string, Response> = {
    "/nd": new Response('{"a":1}\n{"a":2}\n', {
      headers: { "content-type": "application/ndjson" },
    }),
    "/csv": new Response('id,name\r\n1,"x, y"\r\n', { headers: { "content-type": "text/csv" } }),
    "/txt": new Response("plain", { headers: { "content-type": "text/plain" } }),
  };
  const { ctx } = fakeCtx(req => bodies[new URL(req.url).pathname]);
  expect((await rest.get(ctx, { path: "/nd" })).body).toEqual([{ a: 1 }, { a: 2 }]);
  expect((await rest.get(ctx, { path: "/csv" })).body).toEqual([{ id: "1", name: "x, y" }]);
  expect((await rest.get(ctx, { path: "/txt" })).body).toBe("plain");
});

test("matchGet/matchPost/matchDelete match the answer, return it, and fail on a mismatch", async () => {
  const { ctx, seen } = fakeCtx(req =>
    req.method === "POST"
      ? json(201, { id: "new" }, { location: "Patient/new/_history/1" })
      : req.method === "DELETE"
        ? new Response(null, { status: 204 })
        : json(200, { id: "pt-1" }),
  );
  const r = await rest.matchGet(
    ctx,
    { path: "Patient/pt-1" },
    { status: 200, body: { id: "pt-1" } },
  );
  expect(r.body).toEqual({ id: "pt-1" });
  await rest.matchPost(
    ctx,
    {
      path: "Patient",
      headers: { Prefer: "return=representation" },
      body: { resourceType: "Patient" },
    },
    { status: 201, headers: { location: /Patient\// } },
  );
  expect(seen[1].headers.get("prefer")).toBe("return=representation");
  await rest.matchDelete(ctx, { path: "Patient/pt-1" }, { status: { $enum: [200, 204] } });
  await expect(rest.matchGet(ctx, { path: "Patient/pt-1" }, { status: 404 })).rejects.toThrow(
    /status/,
  );
});
