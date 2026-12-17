// Running a ViewDefinition over inline resources, for the engine tests (cases/engine-*.ts).
import { type Resource, type TestCtx } from "fhirtone";
import { post } from "./lib";

/** The view over the given resources: POST $sql-run, or the server's own viewRun() when it has no $sql-run
 *  (Aidbox: the pre-ballot ViewDefinition/$run). Raw status and body text. */
export async function runView(
  ctx: TestCtx,
  view: Resource,
  resources: Resource[],
  format: "json" | "csv",
) {
  if (ctx.server.viewRun) {
    const r = await ctx.server.viewRun({ view, resources, format });
    return { status: r.status, text: await r.text() };
  }
  return post(ctx, {
    path: "$sql-run",
    body: {
      resourceType: "Parameters",
      parameter: [
        { name: "subjectResource", resource: view },
        ...resources.map(resource => ({ name: "resource", resource })),
        { name: "_format", valueCode: format },
      ],
    },
  });
}

/** The header row of a CSV text, quotes removed ("id","family" and id,family are the same header). */
export function csvHeader(text: string): string[] {
  const line = text.split(/\r?\n/)[0] ?? "";
  const out: string[] = [];
  let cur = "",
    quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  return [...out, cur];
}
