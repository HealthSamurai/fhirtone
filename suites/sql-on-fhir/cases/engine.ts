// The shared ViewDefinition engine tests (engine/*.json, from sql-on-fhir.js, MIT), run through $sql-run
// with inline resources: one test per JSON case, id "<file>.<title>" (sql-on-fhir/engine/basic.<title>).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cases, defineCase } from "fhirtone";
import { json, list, object, rows, string, type Row } from "../json";
import { canon, runPost } from "../lib";

// ------------------------------------------------------------------ engine tests (shared JSON test suite)

function engineCase(t: Row) {
  if (t.expectError !== undefined && typeof t.expectError !== "boolean") throw new Error("Expected boolean expectError");
  return {
    title: string(t.title), tags: list(t.tags ?? []).map(string), view: object(t.view),
    expect: rows(t.expect ?? []), expectColumns: t.expectColumns === undefined ? undefined : list(t.expectColumns).map(string),
    expectError: t.expectError,
  };
}
const engineDir = join(import.meta.dir, "..", "engine");
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const engineRows = readdirSync(engineDir).filter(f => f.endsWith(".json")).sort().flatMap(f => {
  const file = object(json(readFileSync(join(engineDir, f), "utf8")));
  const group = string(file.title), resources = rows(file.resources);
  return rows(file.tests).map(engineCase).map(t => ({ id: slug(t.title), file: f.replace(/\.json$/, ""), group, resources, t }));
});

/** One cases() table per JSON file: test ids "<file>.<title>", e.g. "basic.two-columns". */
const byFile = (f: string) => cases(f, engineRows.filter(r => r.file === f), {
  title: r => `${r.group}: ${r.t.title}`,
  tags: r => ["engine", ...r.t.tags],
  features: ["op:sql-run"],
  readOnly: true,
  test: r => async ctx => {
    const view = { resourceType: "ViewDefinition", status: "active", ...r.t.view };
    const res = await runPost(ctx, [
      { name: "subjectResource", resource: view },
      ...r.resources.map(x => ({ name: "resource", resource: x })),
      { name: "_format", valueCode: "json" },
    ]);
    if (r.t.expectError) {
      ctx.expect([400, 422], `expected an error, got ${res.status}: ${res.text.slice(0, 300)}`).toContain(res.status);
      return;
    }
    ctx.expect(res.status, res.text.slice(0, 500)).toBe(200);
    const actual = rows(json(res.text));
    if (r.t.expectColumns) {
      // column order is only defined for formats with a header: check it on CSV
      const csv = await runPost(ctx, [{ name: "subjectResource", resource: view }, ...r.resources.map(x => ({ name: "resource", resource: x })), { name: "_format", valueCode: "csv" }]);
      ctx.expect(csv.text.split(/\r?\n/)[0].split(","), "CSV header").toEqual(r.t.expectColumns);
    }
    ctx.expect(canon(actual)).toEqual(canon(r.t.expect));
  },
});

export default defineCase({
  title: "ViewDefinition engine through $sql-run",
  spec: "StructureDefinition-ViewDefinition.html",
  config: { safe: [/\/\$sql-run(\?|$)/] }, // $sql-run is a safe operation even over POST
  tests: Object.assign({}, ...[...new Set(engineRows.map(r => r.file))].map(byFile)) as ReturnType<typeof byFile>,
});
