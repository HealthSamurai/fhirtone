import { expect, test } from "bun:test";
import { openReceiver } from "./receiver";

// The server under test reaches the receiver through host.docker.internal; this test calls it on loopback.
const local = (url: string) => url.replace("host.docker.internal", "127.0.0.1");
const post = (url: string, body: unknown, method = "POST") => fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("a receiver returns requests in order, waits for a matching one and answers 404 after close", async () => {
  const seen: string[] = [];
  const r = openReceiver({ onIncoming: x => seen.push(x.method) });
  expect(r.url).toMatch(/^http:\/\/host\.docker\.internal:\d+\/r\/[0-9a-f-]{36}$/);

  expect((await post(local(r.url), { n: 1 })).status).toBe(200);
  expect(await r.next()).toMatchObject({ method: "POST", body: { n: 1 }, headers: { "content-type": "application/json" } });

  const third = r.wait(x => (x.body as { n: number }).n === 3, { timeoutMs: 2000 });
  await post(local(r.url) + "/Patient/1?x=y", { n: 2 }, "PUT");
  await post(local(r.url), { n: 3 });
  expect((await third).body).toEqual({ n: 3 });
  expect((await r.next()).path).toEndWith("/Patient/1?x=y");   // skipped by wait, still unread
  await expect(r.next({ timeoutMs: 100 })).rejects.toThrow(/no request within 100 ms \(3 received\)/);
  await r.none({ forMs: 50 });

  r.close();
  expect((await post(local(r.url), { n: 4 })).status).toBe(404);
  expect(seen).toEqual(["POST", "PUT", "POST"]);
});

test("status sets the answer; none throws when a request arrives; FHIRTONE_RECEIVER_URL replaces the base", async () => {
  const failing = openReceiver({ status: 500 });
  const quiet = failing.none({ forMs: 300 });
  expect((await post(local(failing.url), {})).status).toBe(500);
  await expect(quiet).rejects.toThrow(/expected nothing for 300 ms, got POST/);
  failing.close();

  process.env.FHIRTONE_RECEIVER_URL = "https://tunnel.example/";
  try { expect(openReceiver().url).toMatch(/^https:\/\/tunnel\.example\/r\/[0-9a-f-]{36}$/); }
  finally { delete process.env.FHIRTONE_RECEIVER_URL; }
});
