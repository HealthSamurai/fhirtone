// Async protocol: the test drives every HTTP step itself, nothing hidden in the server folder.
import { describe, test, setup, expect } from "fhirtone";
import { params, p } from "./client";
import { patientView, patients } from "./fixtures";

describe("$sql-export", { needs: ["op:sql-export", "load"], isolation: "clean", timeoutMs: 120_000 }, () => {
  setup(async ({ server }) => { await server.admin.load(patients); });

  test("kick-off → poll → manifest → download", { anchors: ["exp-1", "exp-2", "exp-6"] }, async ({ server, check }) => {
    const kick = await server.callPOST("/$sql-export",
      params(p("view", { part: [p("viewResource", { resource: patientView })] })),
      { headers: { Prefer: "respond-async" } });
    check("[exp-1] kick-off is 202", kick.status === 202, kick.status);
    const status = kick.headers.get("content-location");
    check("[exp-2] Content-Location present", !!status);
    if (!status) return;

    let poll; for (let i = 0; i < 60; i++) {
      poll = await server.callURL(status);                     // token only if same origin
      if (poll.status !== 202) break;
      await Bun.sleep(Number(poll.headers.get("retry-after") ?? 1) * 1000);
    }
    expect([200, 303]).toContain(poll!.status);
    const manifest = poll!.status === 303 ? await (await server.callURL(poll!.headers.get("location")!)).json() : await poll!.json();
    const outputs = manifest.parameter.filter((x: any) => x.name === "output");
    check("[exp-6] default format is ndjson", outputs.every((o: any) => o.part.find((x: any) => x.name === "format")?.valueCode === "ndjson"));
    const file = await server.callURL(outputs[0].part.find((x: any) => x.name === "location").valueUri);
    expect((await file.text()).trim().split("\n")).toHaveLength(patients.length);
  });

  test("[exp-x] DELETE on status URL cancels (202, then 404)", async ({ server }) => { /* … */ });
});
