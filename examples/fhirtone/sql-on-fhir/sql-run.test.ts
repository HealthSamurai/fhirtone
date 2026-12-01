import { describe, test, setup, expect } from "fhirtone";
import { params, p } from "./client";
import { patientView, patients } from "./fixtures";

describe("$sql-run", { needs: ["op:sql-run"] }, () => {
  describe("stored definitions", { needs: ["load", "sof.storeDefinition"], isolation: "clean" }, () => {
    setup(async ({ server }) => {
      await server.admin.load(patients);
      await server.admin.sof.storeDefinition(patientView);   // module admin, namespaced
    });

    test("GET with subjectReference returns rows", { anchors: ["run-1"] }, async ({ server }) => {
      const res = await server.callGET("/$sql-run", { query: { subjectReference: `ViewDefinition/${patientView.id}`, _format: "json" } });
      expect(res.status).toBe(200);
      expect(await res.json()).toHaveLength(patients.length);
    });

    test("unknown subjectReference is 404", async ({ server }) => {
      const res = await server.callGET("/$sql-run", { query: { subjectReference: "ViewDefinition/nope" } });
      expect(res.status).toBe(404);
    });
  });

  describe("format negotiation", () => {
    test("[com-3] ndjson when neither _format nor Accept", { anchors: ["com-3"] }, async ({ server }) => {
      const res = await server.callPOST("/$sql-run", params(p("viewResource", { resource: patientView }), ...patients.map(r => p("resource", { resource: r }))));
      expect(res.headers.get("content-type")).toContain("ndjson");
    });
    test("[com-2] _format wins over Accept", { anchors: ["com-2"], needs: ["format:csv"] }, async ({ server }) => {
      const res = await server.callPOST("/$sql-run",
        params(p("viewResource", { resource: patientView }), p("_format", { valueCode: "csv" })),
        { headers: { Accept: "application/json" } });
      expect(res.headers.get("content-type")).toContain("csv");
    });
  });

  test("no subject is 400 with OperationOutcome", async ({ server }) => {
    const res = await server.callPOST("/$sql-run", params());
    expect(res.status).toBe(400);
    expect((await res.json()).resourceType).toBe("OperationOutcome");
  });
});
