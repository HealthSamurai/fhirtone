// SQL on FHIR v2 — $sql-run with a SQL subject (StructureDefinition-SQLQuery.html, StructureDefinition-SQLView.html):
// parameters, supporting artefacts in `context` (operations-common.html#context) and dependency resolution.
// Ported in part from sql-on-fhir.js tests/server/sqlRun.test.js (John Grimes, MIT).
//
// Each test is written out: the request as it goes over the wire (GET with its query, POST with its Parameters) and
// the whole expected answer in one ctx.match. ctx.fns.get / ctx.fns.post parse the body by its Content-Type
// (json → rows; an error → the OperationOutcome). ctx.fns.sqlQuery / ctx.fns.sqlView build an inline Library from
// its SQL and its depends-on entries (canonical url → table label).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery/SQLView Libraries, all ids
// "ftsof-", so the views only see our rows even on a server full of other data:
//   Patient ftsof-p1 male (family Alpha, contact Delta, multipleBirth false), ftsof-p2 female (Beta, multipleBirth
//   true), ftsof-p3 female (Gamma, no multipleBirth)
//   ViewDefinition/ftsof-patients (id, gender, birth_date), ViewDefinition/ftsof-births (id, multiple_birth)
//   Library/ftsof-count: SELECT gender, COUNT(*) AS n FROM pts GROUP BY gender ORDER BY gender (pts = ftsof-patients)
//   Library/ftsof-by-gender: SELECT id FROM pts WHERE gender = :gender ORDER BY id (gender: string)
//   Library/ftsof-births-n (SQLView): SELECT id, multiple_birth, 42 AS n FROM b (b = ftsof-births)
import { suite } from "../suite";

export default suite.defineCase({
  title: "$sql-run: SQLQuery and SQLView subjects",
  spec: "StructureDefinition-SQLQuery.html",
  quote: [
    "Use SQLQuery for shareable SQL over ViewDefinition outputs and over reusable SQLView queries.",
    {
      spec: "operations-common.html#context",
      text: "A server may be unable to resolve every dependency: a client may hold a view that exists only locally. The repeating context parameter carries such artefacts inline.",
    },
  ],
  config: { safe: [/\/\$sql-run(\?|$)/] }, // $sql-run is a safe operation even over POST

  fixtures: {
    data: {
      title: "ftsof-* patients, observations, groups, views, libraries",
      import: ["data/sof.ndjson"],
    },
  },

  tests: {
    // ---------------------------------------------------------------- SQLQuery: dependencies and table aliases
    "run-sqlquery": {
      title: "a SQLQuery Library runs over its ViewDefinition dependency",
      spec: "StructureDefinition-SQLQuery.html#dependencies",
      quote:
        'Use relatedArtifact with type = "depends-on" to list required ViewDefinitions and SQLViews. Use label to define the table name in SQL.',
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // Library/ftsof-count: SELECT gender, COUNT(*) AS n FROM pts GROUP BY gender ORDER BY gender
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "Library/ftsof-count",
            _format: "json",
          },
        });
        ctx.match(r, {
          status: 200,
          body: [
            { gender: "female", n: 2 },
            { gender: "male", n: 1 },
          ],
        });
      },
    },
    "sqlquery-duplicate-label": {
      title: "a SQLQuery with two dependencies sharing a label is 422 invalid",
      spec: "StructureDefinition-SQLQuery.html#table-aliases",
      quote: [
        "Labels SHALL be unique within the Library and valid SQL identifiers (start with letter or underscore, contain only letters/digits/underscores, avoid reserved words).",
        {
          spec: "OperationDefinition-SQLRun.html#error-handling",
          text: "422 Unprocessable Entity | invalid | subject | A conformant subject that cannot be processed, such as an invalid FHIRPath expression or an SQL syntax error",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT 1 AS n FROM p", [
                  { resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", label: "p" },
                  { resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-obs", label: "p" },
                ]),
              },
            ],
          },
        });
        ctx.match(r, {
          status: 422,
          body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid" }) },
        });
      },
    },

    // ---------------------------------------------------------------- SQLQuery: parameters
    "run-sqlquery-params": {
      title: "parameters bind by name to Library.parameter",
      spec: "StructureDefinition-SQLQuery.html#parameter-types",
      quote:
        "each entry is bound by name to the matching Library.parameter, and the appropriate value[x] element SHALL be used for the declared type",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // Library/ftsof-by-gender: SELECT id FROM pts WHERE gender = :gender ORDER BY id
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectReference",
                valueReference: { reference: "Library/ftsof-by-gender" },
              },
              {
                name: "parameters",
                resource: {
                  resourceType: "Parameters",
                  parameter: [{ name: "gender", valueString: "female" }],
                },
              },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        ctx.match(r, { status: 200, body: [{ id: "ftsof-p2" }, { id: "ftsof-p3" }] });
      },
    },
    "sqlquery-params-wrong-type": {
      title:
        "parameters: a value whose type does not match the declared type is 400 invalid naming parameters",
      spec: "OperationDefinition-SQLRun.html#error-handling",
      quote: [
        "400 Bad Request | invalid | parameters | A parameter name the subject does not declare, or a value whose type does not match the declared type",
        {
          spec: "StructureDefinition-SQLQuery.html#parameter-types",
          text: "Each Library.parameter declares a type that callers SHALL honour when supplying values.",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // Library/ftsof-by-gender declares gender as a string; a valueInteger does not match it
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectReference",
                valueReference: { reference: "Library/ftsof-by-gender" },
              },
              {
                name: "parameters",
                resource: {
                  resourceType: "Parameters",
                  parameter: [{ name: "gender", valueInteger: 1 }],
                },
              },
            ],
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("parameters") }),
          },
        });
      },
    },
    "run-params-on-view": {
      title: "parameters with a ViewDefinition subject is 400 invalid naming parameters",
      spec: "OperationDefinition-SQLRun.html#error-handling",
      quote:
        "A ViewDefinition declares no Library.parameter, so there is nothing for a value to bind to, and supplying parameters alongside a ViewDefinition subject is rejected with 400 Bad Request and an OperationOutcome naming parameters.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
              {
                name: "parameters",
                resource: {
                  resourceType: "Parameters",
                  parameter: [{ name: "x", valueString: "y" }],
                },
              },
            ],
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("parameters") }),
          },
        });
      },
    },
    "run-resource-on-sql": {
      title: "resource with a SQLQuery subject is 400 invalid naming resource",
      spec: "OperationDefinition-SQLRun.html#error-handling",
      quote: [
        "400 Bad Request | invalid | resource | Supplied where the subject is a SQLQuery or SQLView",
        "The resource parameter carries the latter, and requires a ViewDefinition subject",
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
              { name: "resource", resource: { resourceType: "Patient", id: "x" } },
            ],
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("resource") }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- SQLView
    "sqlview-types": {
      title: "[viewdef-7] booleans and numbers keep their JSON types through a stored SQLView",
      spec: "StructureDefinition-SQLView.html#notes",
      quote: [
        "References made through relatedArtifact form a directed graph of ViewDefinitions, SQLViews, and SQLQueries, in which each referenced result acts as a virtual table for the referencing query.",
        {
          spec: "StructureDefinition-ViewDefinition.html#viewdef-7",
          text: "If implementations do not natively support SQL types, they SHOULD map each of these types to the closest equivalent in their output format.",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // Library/ftsof-births-n is the SQLView "SELECT id, multiple_birth, 42 AS n FROM b" over ViewDefinition/ftsof-births
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery(
                  "SELECT id, multiple_birth, n FROM v WHERE id = 'ftsof-p1'",
                  [{ resource: "http://fhirtone.dev/sof/Library/ftsof-births-n", label: "v" }],
                ),
              },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([{ id: "ftsof-p1", multiple_birth: false, n: 42 }]),
        });
      },
    },
    "sqlview-subject": {
      title: "a stored SQLView runs as the subject itself",
      spec: "OperationDefinition-SQLRun.html",
      quote:
        "Execute one subject - a ViewDefinition, a SQLQuery Library or a SQLView Library - synchronously, returning the result in the requested output format.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // Library/ftsof-births-n is the SQLView "SELECT id, multiple_birth, 42 AS n FROM b" over ViewDefinition/ftsof-births
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "Library/ftsof-births-n",
            _format: "json",
          },
        });
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([
            { id: "ftsof-p1", n: 42 },
            { id: "ftsof-p2", n: 42 },
            { id: "ftsof-p3", n: 42 },
          ]),
        });
      },
    },

    // ---------------------------------------------------------------- supporting artefacts (context): matching
    "context-adhoc": {
      title: "fully ad hoc: an inline SQLQuery over an inline ViewDefinition supplied as context",
      spec: "OperationDefinition-SQLRun.html",
      quote:
        "Supplying every dependency inline alongside an inline subjectResource makes a fully ad-hoc query possible, with nothing stored on the server.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS n FROM p", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-patients",
                    label: "p",
                  },
                ]),
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-patients",
                  status: "active",
                  resource: "Patient",
                  where: [{ path: "id.startsWith('ftsof-')" }],
                  select: [
                    {
                      column: [
                        { name: "id", path: "getResourceKey()", type: "id" },
                        { name: "gender", path: "gender", type: "code" },
                      ],
                    },
                  ],
                },
              },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        ctx.match(r, { status: 200, body: [{ n: 3 }] });
      },
    },
    "context-precedence": {
      title: "a context entry outranks the stored artefact with the same canonical url",
      spec: "operations-common.html#context-matching",
      quote:
        "Step 2.1 preceding step 2.2 is the precedence rule: a supplied context entry takes precedence over an artefact with the same canonical URL that the server could itself resolve. A client that supplies an entry gets the artefact it supplied.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // the stored ftsof-patients view has no column "source": the query only works with the supplied entry
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT DISTINCT source FROM pts", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
                    label: "pts",
                  },
                ]),
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
                  status: "active",
                  resource: "Patient",
                  where: [{ path: "id.startsWith('ftsof-')" }],
                  select: [
                    {
                      column: [
                        { name: "id", path: "getResourceKey()", type: "id" },
                        { name: "source", path: "'context'", type: "string" },
                      ],
                    },
                  ],
                },
              },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        ctx.match(r, { status: 200, body: [{ source: "context" }] });
      },
    },
    "context-transitive": {
      title: "context entries are matched through a supplied SQLView's own dependencies",
      spec: "operations-common.html#context-matching",
      quote: [
        "If the resolved artefact is a SQLView, add its own depends-on entries to the worklist. If it is a ViewDefinition, it is a leaf.",
        "Step 6 runs after the traversal rather than during it, because an entry may match a dependency reached only through a supplied SQLView.",
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS n FROM f", [
                  { resource: "http://fhirtone.dev/sof/Library/ftsof-adhoc-females", label: "f" },
                ]),
              },
              {
                name: "context",
                resource: ctx.fns.sqlView(
                  "http://fhirtone.dev/sof/Library/ftsof-adhoc-females",
                  "SELECT id FROM p WHERE gender = 'female'",
                  [
                    {
                      resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-patients",
                      label: "p",
                    },
                  ],
                ),
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-patients",
                  status: "active",
                  resource: "Patient",
                  where: [{ path: "id.startsWith('ftsof-')" }],
                  select: [
                    {
                      column: [
                        { name: "id", path: "getResourceKey()", type: "id" },
                        { name: "gender", path: "gender", type: "code" },
                      ],
                    },
                  ],
                },
              },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        ctx.match(r, { status: 200, body: [{ n: 2 }] });
      },
    },
    "context-union-view": {
      title: "a unionAll ViewDefinition supplied as context is one table to the SQL",
      spec: "operations-common.html#context",
      quote:
        "A dependency resolves to either a ViewDefinition, which projects FHIR resources into a table, or a SQLView, which wraps a query over other table sources and so carries dependencies of its own.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(DISTINCT family) AS n FROM u", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-names",
                    label: "u",
                  },
                ]),
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-names",
                  status: "active",
                  resource: "Patient",
                  where: [{ path: "id.startsWith('ftsof-')" }],
                  select: [
                    { column: [{ name: "id", path: "getResourceKey()", type: "id" }] },
                    {
                      unionAll: [
                        {
                          forEach: "name",
                          column: [{ name: "family", path: "family", type: "string" }],
                        },
                        {
                          forEach: "contact.name",
                          column: [{ name: "family", path: "family", type: "string" }],
                        },
                      ],
                    },
                  ],
                },
              },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        // Alpha, Beta, Gamma from name and Delta from contact.name
        ctx.match(r, { status: 200, body: [{ n: 4 }] });
      },
    },

    // ---------------------------------------------------------------- supporting artefacts (context): rejected requests
    "context-no-url": {
      title: "a context entry without url is 400 invalid naming context",
      spec: "operations-common.html#context-errors",
      quote:
        "400 Bad Request | A context entry with no url, which cannot be bound to any dependency",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT 1 AS n FROM pts", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
                    label: "pts",
                  },
                ]),
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  status: "active",
                  resource: "Patient",
                  select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
                },
              },
            ],
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }),
          },
        });
      },
    },
    "context-duplicate-url": {
      title: "two context entries sharing a url are 400 invalid naming context",
      spec: "operations-common.html#context-errors",
      quote:
        "400 Bad Request | Two context entries sharing a url, which makes the binding ambiguous",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT 1 AS n FROM p", [
                  { resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-dup", label: "p" },
                ]),
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-dup",
                  status: "active",
                  resource: "Patient",
                  where: [{ path: "id.startsWith('ftsof-')" }],
                  select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
                },
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-dup",
                  status: "active",
                  resource: "Patient",
                  where: [{ path: "id.startsWith('ftsof-')" }],
                  select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
                },
              },
            ],
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }),
          },
        });
      },
    },
    "context-unmatched": {
      title:
        "a context entry matching no dependency is 400 invalid naming context and identifying the entry",
      spec: "operations-common.html#context-errors",
      quote: [
        "400 Bad Request | A ViewDefinition or SQLView context entry matching no dependency of any subject in the job",
        "Every such response carries an OperationOutcome identifying the offending resource or the unresolved canonical URL.",
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS n FROM pts", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
                    label: "pts",
                  },
                ]),
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-typo",
                  status: "active",
                  resource: "Patient",
                  select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
                },
              },
            ],
          },
        });
        ctx.match(r, {
          status: 400,
          // the OperationOutcome identifies the offending entry by its url
          text: /http:\/\/fhirtone\.dev\/sof\/ViewDefinition\/ftsof-typo/,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }),
          },
        });
      },
    },
    "context-typo-beats-404": {
      title:
        "a mistyped context entry is reported as 400 naming context, not as a 404 on the dependency it missed",
      spec: "operations-common.html#context-errors",
      quote:
        "Such an entry is a table source: it exists to satisfy a named dependency, so one that matches nothing is almost always a typo in its url, and rejecting it reports the mistake where it was made rather than letting it resurface as a 404 on the dependency or an SQL error naming a table the client believes it supplied.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // the dependency is on neither the server nor in context, because its entry has a typo (veiw)
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS n FROM p", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patient-view",
                    label: "p",
                  },
                ]),
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patient-veiw",
                  status: "active",
                  resource: "Patient",
                  select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
                },
              },
            ],
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }),
          },
        });
      },
    },
    "context-on-view": {
      title:
        "context with a ViewDefinition subject is 400 invalid naming context: nothing can match it",
      spec: "OperationDefinition-SQLRun.html",
      quote:
        "A ViewDefinition subject contributes no dependencies at all, so a request naming one has nothing for context to match; a supplied entry would be unmatched and rejected with 400 Bad Request.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
              {
                name: "context",
                resource: {
                  resourceType: "ViewDefinition",
                  url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-unused",
                  status: "active",
                  resource: "Patient",
                  select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
                },
              },
            ],
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }),
          },
        });
      },
    },
    "dependency-missing": {
      title:
        "a dependency neither supplied as context nor resolvable by the server is 404 not-found",
      spec: "operations-common.html#context-errors",
      quote:
        "404 Not Found | A dependency neither supplied as a context entry nor resolvable by the server",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT 1 AS n FROM ghost", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-ghost",
                    label: "ghost",
                  },
                ]),
              },
            ],
          },
        });
        ctx.match(r, {
          status: 404,
          body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-found" }) },
        });
      },
    },
  },
});
