// The suite object of SQL on FHIR: every helper its cases use, called in tests as ctx.fns.<name>(...).
// The first group takes the test's ctx (bound by the runner): each call is a step on the test's web page — name,
// arguments, result — with the HTTP calls it made under it. The second group is plain functions (parsers, builders)
// on ctx.fns as they are. The code lives in lib.ts, json.ts and view.ts; only constants (U, VD, …) are imported.
import { defineFns } from "fhirtone";
import {
  baseUrl, download, exportJob, exportRun, kickOff, operationDefinition, outputUrl, pollDone, run, runPost, skipIfNoFhirFormat, sqlRunDefinition,
  P, canon, csvRows, exactNumber, fhirRows, outputPart, param, reply, sqlQuery, sqlView, subject,
} from "./lib";
import { ids, json, list, ndjson, object, rows, string } from "./json";
import { csvHeader, runView } from "./view";

export const suite = defineFns({
  run, runPost, runView, baseUrl, operationDefinition, sqlRunDefinition, skipIfNoFhirFormat,
  kickOff, pollDone, exportRun, exportJob, outputUrl, download,
}, {
  P, sqlQuery, sqlView, subject,
  reply, json, ndjson, ids, rows, object, list, string, canon, csvRows, csvHeader, fhirRows, exactNumber, outputPart, param,
});
