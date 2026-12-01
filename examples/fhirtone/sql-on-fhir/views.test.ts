// The ~144 shared ViewDefinition cases (JSON, unchanged) → one test each, per FHIR version variant.
// Data goes inline in $sql-run, so no admin.load is needed: works on any server with $sql-run.
import { describe, test, expect } from "fhirtone";
import { sqlRunInline } from "./client";
import { canon } from "./canon";
const files = Object.values(import.meta.glob("../../tests/*.json", { eager: true })) as any[]; // shared cases

for (const file of files)
  describe(file.title, { needs: ["op:sql-run"], fhirVersions: file.fhirVersion }, () => {
    for (const c of file.tests)
      test(c.title, { id: `${file.title}/${c.title}` }, async ({ server }) => {
        const res = await sqlRunInline(server, c.view, file.resources);
        if (c.expectError) { expect(res.status).toBeGreaterThanOrEqual(400); return; }
        expect(res.status).toBe(200);
        expect(canon(await res.json())).toEqual(canon(c.expect));
      });
  });
