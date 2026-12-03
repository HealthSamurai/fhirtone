// Latest result per suite × server, copied from .fhirtone/results.db (literal sample data).
export default function (_ctx: Context, _d: types.wireframer.Scope, _opts: {}) {
  type C = { pass?: number; fail?: number; error?: number; unsupported?: number };
  const servers = [
    { id: "hapi", title: "HAPI FHIR", version: "8.8.0" },
    { id: "aidbox", title: "Aidbox", version: "edge" },
    { id: "msfhir", title: "MS FHIR Server", version: "5.3.6" },
    { id: "candle", title: "fhir-candle", version: "0.2026.1124" },
    { id: "medplum", title: "Medplum", version: "5.2.17" },
    { id: "sof-js", title: "sof-js", version: "ref" },
  ];
  // Groups of suites; a suite is a folder with metadata (title, version, description) and test cases.
  const groups = [
    { id: "core", title: "FHIR Core", spec: "R4 4.0.1" },
    { id: "sof", title: "SQL on FHIR", spec: "v2 3.0.0-ballot" },
    { id: "fhirtone", title: "fhirtone checks", spec: "smoke" },
  ];
  const suites = [
    { id: "fhir-crud", group: "core", title: "CRUD", version: "1.0.0", tests: 18, asserts: 23, ran: "Dec 2 23:36", about: "create, read, update, delete, vread and history on Patient" },
    { id: "fhir-search", group: "core", title: "Search", version: "1.0.0", tests: 28, asserts: 37, ran: "Dec 2 14:43", about: "parameter types, modifiers, prefixes, paging, _include" },
    { id: "fhir-transaction", group: "core", title: "Transaction & batch", version: "1.0.0", tests: 18, asserts: 27, ran: "Dec 3 00:11", about: "processing order, reference rewriting, rollback, batch independence" },
    { id: "sql-on-fhir", group: "sof", title: "ViewDefinition run", version: "1.0.0", tests: 188, asserts: 376, ran: "Dec 2 21:53", about: "official sql-on-fhir-v2 test cases via $sql-run / $sql-export" },
    { id: "hello", group: "fhirtone", title: "Hello", version: "1.0.0", tests: 1, asserts: 1, ran: "Dec 2 23:40", about: "server answers /metadata with a CapabilityStatement" },
    { id: "fixture-import", group: "fhirtone", title: "Fixture import", version: "1.0.0", tests: 2, asserts: 2, ran: "Dec 2 23:40", about: "linked resources load with stable ids" },
  ];
  // Test cases of the expanded suite (fhir-transaction), latest status per server: p pass, f fail, u unsupported.
  const cases: Record<string, { id: string; section: string; title: string; st: Record<string, string> }[]> = {
    "fhir-transaction": [{"id": "empty", "section": "3.1.0.11.2", "title": "Empty transaction succeeds", "st": {"aidbox": "p", "candle": "p", "hapi": "p", "medplum": "f", "msfhir": "p", "sof-js": "u"}}, {"id": "created-metadata", "section": "3.1.0.11.3", "title": "Created entry identifies the stored resource and version", "st": {"aidbox": "f", "candle": "p", "hapi": "f", "medplum": "f", "msfhir": "p", "sof-js": "u"}}, {"id": "forward-reference", "section": "3.1.0.11.2", "title": "Forward URN is rewritten; existing reference is preserved", "st": {"aidbox": "p", "candle": "p", "hapi": "p", "medplum": "p", "msfhir": "p", "sof-js": "u"}}, {"id": "read-after-update", "section": "3.1.0.11.2", "title": "GET listed first sees the PUT result", "st": {"aidbox": "f", "candle": "p", "hapi": "p", "medplum": "p", "msfhir": "f", "sof-js": "u"}}, {"id": "delete-before-create", "section": "3.1.0.11.2", "title": "DELETE precedes conditional POST even when listed last", "st": {"aidbox": "f", "candle": "f", "hapi": "p", "medplum": "p", "msfhir": "f", "sof-js": "u"}}, {"id": "create-before-update", "section": "3.1.0.11.2", "title": "Conditional PUT cannot update the identity just created by POST", "st": {"aidbox": "f", "candle": "f", "hapi": "p", "medplum": "f", "msfhir": "f", "sof-js": "u"}}, {"id": "rollback", "section": "3.1.0.11.2", "title": "Failed read rolls back a valid update", "st": {"aidbox": "p", "candle": "f", "hapi": "f", "medplum": "f", "msfhir": "p", "sof-js": "u"}}, {"id": "overlapping-writes", "section": "3.1.0.11.2", "title": "Two writes to the same identity fail atomically", "st": {"aidbox": "f", "candle": "f", "hapi": "p", "medplum": "f", "msfhir": "p", "sof-js": "u"}}, {"id": "invalid-entry", "section": "3.1.0.11", "title": "Transaction entry requires request", "st": {"aidbox": "p", "candle": "f", "hapi": "p", "medplum": "f", "msfhir": "p", "sof-js": "u"}}, {"id": "conditional-create", "section": "3.1.0.8.1", "title": "ifNoneExist creates once, then preserves the original", "st": {"aidbox": "p", "candle": "p", "hapi": "p", "medplum": "p", "msfhir": "p", "sof-js": "u"}}, {"id": "ambiguous-create", "section": "3.1.0.8.1", "title": "Ambiguous ifNoneExist rejects the transaction", "st": {"aidbox": "p", "candle": "f", "hapi": "p", "medplum": "f", "msfhir": "p", "sof-js": "u"}}, {"id": "conditional-update", "section": "3.1.0.4.3", "title": "Conditional PUT creates then updates one identity", "st": {"aidbox": "p", "candle": "p", "hapi": "p", "medplum": "p", "msfhir": "p", "sof-js": "u"}}, {"id": "conditional-delete", "section": "3.1.0.7.1", "title": "Conditional DELETE removes only the match", "st": {"aidbox": "p", "candle": "u", "hapi": "p", "medplum": "p", "msfhir": "f", "sof-js": "u"}}, {"id": "stale-if-match", "section": "3.1.0.5", "title": "Stale request.ifMatch cannot overwrite the current version", "st": {"aidbox": "p", "candle": "u", "hapi": "p", "medplum": "u", "msfhir": "u", "sof-js": "u"}}, {"id": "conditional-reference", "section": "3.1.0.11.2", "title": "Search reference resolves to its one Patient", "st": {"aidbox": "p", "candle": "p", "hapi": "p", "medplum": "p", "msfhir": "p", "sof-js": "u"}}, {"id": "missing-reference-match", "section": "3.1.0.11.2", "title": "Unmatched search reference rejects the transaction", "st": {"aidbox": "p", "candle": "f", "hapi": "p", "medplum": "f", "msfhir": "p", "sof-js": "u"}}, {"id": "batch-reads", "section": "3.1.0.11.1", "title": "Independent batch reads preserve entry order", "st": {"aidbox": "p", "candle": "p", "hapi": "p", "medplum": "p", "msfhir": "p", "sof-js": "u"}}, {"id": "batch-mixed", "section": "3.1.0.11.1", "title": "A 404 in a batch neither rolls back nor skips independent creates", "st": {"aidbox": "p", "candle": "p", "hapi": "p", "medplum": "p", "msfhir": "p", "sof-js": "u"}}],
  };
  const cells: Record<string, Record<string, C>> = {
    "fhir-crud": { aidbox: { pass: 14, fail: 4 }, candle: { pass: 11, fail: 3, unsupported: 4 }, hapi: { pass: 17, fail: 1 }, medplum: { pass: 14, fail: 2, unsupported: 2 }, msfhir: { pass: 14, fail: 3, unsupported: 1 }, "sof-js": { pass: 1, unsupported: 17 } },
    "fhir-search": { aidbox: { pass: 27, fail: 1 }, hapi: { pass: 28 } },
    "fhir-transaction": { aidbox: { pass: 13, fail: 5 }, candle: { pass: 9, fail: 7, unsupported: 2 }, hapi: { pass: 16, fail: 2 }, medplum: { pass: 9, fail: 8, unsupported: 1 }, msfhir: { pass: 13, fail: 4, unsupported: 1 }, "sof-js": { unsupported: 18 } },
    "fixture-import": { aidbox: { pass: 2 }, candle: { pass: 2 }, hapi: { pass: 2 }, medplum: { error: 2 }, msfhir: { pass: 2 }, "sof-js": { pass: 2 } },
    "hello": { aidbox: { pass: 1 }, candle: { pass: 1 }, hapi: { pass: 1 }, medplum: { fail: 1 }, msfhir: { pass: 1 }, "sof-js": { pass: 1 } },
    "sql-on-fhir": { aidbox: { fail: 2, unsupported: 186 }, candle: { fail: 2, unsupported: 186 }, hapi: { fail: 2, unsupported: 186 }, medplum: { fail: 2, unsupported: 186 }, msfhir: { fail: 2, unsupported: 186 }, "sof-js": { pass: 179, fail: 9 } },
  };
  const findings = [
    { id: "tx-rollback", suite: "fhir-transaction", section: "3.1.0.11 Transaction", test: "rollback", title: "Failed transaction is not rolled back", servers: ["hapi", "candle", "medplum"], got: "200 transaction-response with 200/404 entries; the update stayed committed" },
    { id: "tx-read-after-update", suite: "fhir-transaction", section: "3.1.0.11.2 Processing order", test: "read-after-update", title: "GET runs before PUT inside a transaction", servers: ["aidbox", "msfhir"], got: "GET returned active:true (pre-update state)" },
    { id: "tx-dup", suite: "fhir-transaction", section: "3.1.0.8 Conditional update", test: "create-before-update", title: "Overlapping conditional writes create two Patients", servers: ["aidbox", "msfhir"], got: "201 / 201; identifier search finds 2 Patients" },
    { id: "tx-embedded", suite: "fhir-transaction", section: "3.1.0.11 Transaction", test: "invalid-entry", title: "Errors hidden inside a 200 response", servers: ["candle", "medplum"], got: "HTTP 200 with entry.response.status 400" },
    { id: "crud-vread", suite: "fhir-crud", section: "3.1.0.8 Update", test: "update-version", title: "Update does not return the new version", servers: ["aidbox", "candle"], got: "meta.versionId unchanged" },
    { id: "hello-mime", suite: "hello", section: "3.1.0.1.3 Content type", test: "metadata", title: "/metadata is application/json", servers: ["medplum"], got: "content-type: application/json" },
  ];
  // Previous run per suite × server (second-latest cell in results.db); missing = first run.
  const prev: Record<string, Record<string, C>> = {
    "fhir-crud": { aidbox: { pass: 14, fail: 4 }, candle: { pass: 11, fail: 3, unsupported: 4 }, hapi: { pass: 16, fail: 1, error: 1 }, "sof-js": { pass: 1, unsupported: 17 } },
    "fhir-search": { aidbox: { unsupported: 30 }, hapi: { pass: 28 } },
    "fhir-transaction": { aidbox: { pass: 13, fail: 5 }, candle: { pass: 9, fail: 6, unsupported: 2 }, hapi: { pass: 15, fail: 3 }, medplum: { pass: 9, fail: 7, unsupported: 1 }, msfhir: { pass: 13, fail: 3, unsupported: 1 }, "sof-js": { unsupported: 17 } },
    "fixture-import": { aidbox: { pass: 2 }, hapi: { pass: 2 }, medplum: { fail: 2 } },
    "hello": { aidbox: { pass: 1 }, candle: { pass: 1 }, hapi: { pass: 1 }, medplum: { fail: 1 }, msfhir: { pass: 1 }, "sof-js": { pass: 1 } },
    "sql-on-fhir": { aidbox: { fail: 2, unsupported: 186 }, hapi: { fail: 2, unsupported: 186 }, "sof-js": { pass: 179, fail: 9 } },
  };
  const sum = (c?: C) => ({ pass: c?.pass ?? 0, fail: (c?.fail ?? 0) + (c?.error ?? 0), unsupported: c?.unsupported ?? 0 });
  const rate = (c?: C) => { const s = sum(c); const a = s.pass + s.fail; return a ? Math.round((100 * s.pass) / a) : null; };
  return { servers, groups, suites, cases, cells, prev, findings, sum, rate, lastRun: "Dec 3, 2026 00:11", lastRunInfo: "6 servers · 6 suites · 1,061 results · fhirtone 0.0.1" };
}
