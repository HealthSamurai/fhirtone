// The shared ViewDefinition engine tests (engine/*.json, from sql-on-fhir.js, MIT), run through $sql-run
// with inline resources: one test per JSON case, id "<file>.<title>" (sql-on-fhir/engine/basic.<title>).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cases, defineCase, type Resource, type TestCtx } from "fhirtone";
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

/** The view over inline resources: POST $sql-run, or the server's own viewRun when it has no $sql-run
 *  (Aidbox: the pre-ballot ViewDefinition/$run). */
async function runView(ctx: TestCtx, view: Row, resources: Row[], format: "json" | "csv") {
  if (ctx.server.viewRun) {
    const r = await ctx.server.viewRun({ view: view as Resource, resources: resources as Resource[], format });
    return { status: r.status, text: await r.text() };
  }
  return runPost(ctx, [{ name: "subjectResource", resource: view }, ...resources.map(x => ({ name: "resource", resource: x })), { name: "_format", valueCode: format }]);
}

/** The header row of a CSV text, quotes removed ("id","family" and id,family are the same header). */
function csvHeader(text: string): string[] {
  const line = text.split(/\r?\n/)[0] ?? "";
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  return [...out, cur];
}

/** One cases() table per JSON file: test ids "<file>.<title>", e.g. "basic.two-columns". */
const byFile = (f: string) => cases(f, engineRows.filter(r => r.file === f), {
  title: r => `${r.group}: ${r.t.title}`,
  tags: r => ["engine", ...r.t.tags],
  features: ["op:sql-run or viewRun"],
  readOnly: true,
  test: r => async ctx => {
    const view = { resourceType: "ViewDefinition", status: "active", ...r.t.view };
    const res = await runView(ctx, view, r.resources, "json");
    if (r.t.expectError) {
      ctx.expect([400, 422], `expected an error, got ${res.status}: ${res.text.slice(0, 300)}`).toContain(res.status);
      return;
    }
    ctx.expect(res.status, res.text.slice(0, 500)).toBe(200);
    const actual = rows(json(res.text));
    if (r.t.expectColumns) {
      // column order is only defined for formats with a header: check it on CSV
      const csv = await runView(ctx, view, r.resources, "csv");
      ctx.expect(csvHeader(csv.text), "CSV header").toEqual(r.t.expectColumns);
    }
    ctx.expect(canon(actual)).toEqual(canon(r.t.expect));
  },
});

export default defineCase({
  title: "ViewDefinition engine through $sql-run",
  spec: "StructureDefinition-ViewDefinition.html",
  // $sql-run (and a server's own view run, e.g. Aidbox's ViewDefinition/$run) are safe operations even over POST
  config: { safe: [/\/\$sql-run(\?|$)/, /\/ViewDefinition\/\$run(\?|$)/] },
  tests: Object.assign({}, ...[...new Set(engineRows.map(r => r.file))].map(byFile)) as ReturnType<typeof byFile>,
});
