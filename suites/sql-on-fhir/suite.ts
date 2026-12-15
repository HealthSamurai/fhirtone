// The suite object of SQL on FHIR: helpers shared by its cases, called in tests as ctx.fns.<name>(...) without ctx.
// Each call is a step on the test's web page — name, arguments, result — with the HTTP calls it made under it.
// Only helpers that talk to the server belong here; parsers and builders stay plain imports from lib.ts / json.ts.
import { defineFns } from "fhirtone";
import { baseUrl, run, runPost, sqlRunDefinition } from "./lib";

export const suite = defineFns({
  /** GET $sql-run with query parameters: { status, headers, text }. */
  run,
  /** POST $sql-run with these Parameters.parameter entries: { status, headers, text }. */
  runPost,
  /** The server's base URL, from where its /metadata answered. */
  baseUrl,
  /** The $sql-run definition the CapabilityStatement cites: "guide", the server's own OperationDefinition, or null. */
  sqlRunDefinition,
});
