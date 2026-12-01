// Request builders, owned by the module, identical for every server. They do NOT parse/normalise responses.
import type { Server } from "fhirtone";

export const p = (name: string, value: Record<string, unknown>) => ({ name, ...value });
export const params = (...parameter: object[]) => ({ resourceType: "Parameters", parameter });

export function sqlRunInline(server: Server, view: object, resources: object[], format = "json") {
  return server.callPOST("/$sql-run", params(
    p("viewResource", { resource: view }),
    ...resources.map(r => p("resource", { resource: r })),
    p("_format", { valueCode: format }),
  ));
}
