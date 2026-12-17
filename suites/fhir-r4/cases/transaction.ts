// FHIR R4 transaction and batch (http.html#transaction): processing order, references, rollback, conditional
// interactions inside a Bundle. Each Bundle is written out in full and POSTed to [base] with ctx.fns.post({ path: "", body: … });
// each answer gets one ctx.match. Tests follow the chapters of http.html.
//
// Every test writes under an identifier of its own — system https://example.org/fhirtone/transaction, a fresh
// UUID value — and removes it at the end (ctx.fns.clean), so tests never see each other on a shared server.
// ctx.fns.find(type, "system|value") lists what carries that identifier; ctx.fns.idOf(location, type) takes the
// id out of an entry.response.location. An entry status is a code optionally followed by a reason phrase
// ("201 Created"), and a write's entry.resource is never required.
import { suite } from "../suite";

export default suite.defineCase({
  title: "Transaction and batch",
  spec: "http.html#transaction",
  quote:
    "The batch and transaction interactions submit a set of actions to perform on a server in a single HTTP request/response.",

  fixtures: {
    // Some R4 servers implement batch without listing it (e.g. HAPI 8.8). Probe only if
    // undeclared. An advertised interaction that returns malformed results must still fail.
    batch: {
      resources: {},
      setup: async ctx => {
        const cs = ctx.ok(await ctx.fns.get({ path: "metadata" }));
        if (
          Array.isArray(cs.rest) &&
          cs.rest.some(
            (r: { mode?: string; interaction?: { code?: string }[] }) =>
              r.mode === "server" && r.interaction?.some(i => i.code === "batch"),
          )
        )
          return;
        const probe = await ctx.fns.post({
          path: "",
          body: {
            resourceType: "Bundle",
            type: "batch",
            entry: [{ request: { method: "GET", url: `Patient/${crypto.randomUUID()}` } }],
          },
        });
        if (probe.body?.type !== "batch-response")
          ctx.unsupported(
            `batch not advertised and read-only batch probe returned HTTP ${probe.status} without a batch-response`,
          );
      },
    },
  },

  tests: {
    // ---------------------------------------------------------------- 3.1.0.4.3 Conditional update
    "conditional-update": {
      title: "[3.1.0.4.3] Conditional PUT creates then updates one identity",
      spec: "http.html#cond-update",
      quote: [
        "No matches, no id provided: The server creates the resource.",
        "One Match, no resource id provided OR (resource id provided and it matches the found resource): The server performs the update against the matching resource",
      ],
      features: [
        "interaction:transaction",
        "caps:Patient.conditionalUpdate",
        "search:Patient.identifier",
      ],
      test: async ctx => {
        const value = crypto.randomUUID();
        const url = `Patient?identifier=${encodeURIComponent(`https://example.org/fhirtone/transaction|${value}`)}`;
        try {
          const created = await ctx.fns.matchPost(
            {
              path: "",
              body: {
                resourceType: "Bundle",
                type: "transaction",
                entry: [
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Patient",
                      identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                      active: true,
                    },
                    request: { method: "PUT", url },
                  },
                ],
              },
            },
            {
              status: 200,
              body: {
                resourceType: "Bundle",
                type: "transaction-response",
                entry: ctx.is.all(ctx.is.length(1), [{ response: { status: /^201(?:\s|$)/ } }]),
              },
            },
          );
          await ctx.fns.matchPost(
            {
              path: "",
              body: {
                resourceType: "Bundle",
                type: "transaction",
                entry: [
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Patient",
                      identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                      active: false,
                    },
                    request: { method: "PUT", url },
                  },
                ],
              },
            },
            {
              status: 200,
              body: {
                resourceType: "Bundle",
                type: "transaction-response",
                entry: ctx.is.all(ctx.is.length(1), [{ response: { status: /^200(?:\s|$)/ } }]),
              },
            },
          );
          ctx.match(
            await ctx.fns.find("Patient", `https://example.org/fhirtone/transaction|${value}`),
            ctx.is.all(ctx.is.length(1), [
              {
                id: ctx.fns.idOf(created.body.entry[0].response?.location, "Patient"),
                active: false,
              },
            ]),
          );
        } finally {
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${value}`);
        }
      },
    },

    // ---------------------------------------------------------------- 3.1.0.5 Managing Resource Contention
    "stale-if-match": {
      title: "[3.1.0.5] Stale request.ifMatch cannot overwrite the current version",
      spec: "http.html#concurrency",
      quote:
        "If the version id given in the If-Match header does not match, the server returns a 412 Precondition Failed status code instead of updating the resource.",
      features: ["interaction:transaction", "caps:Patient.versioning=versioned-update"],
      test: async ctx => {
        const { id } = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [
                { system: "https://example.org/fhirtone/transaction", value: crypto.randomUUID() },
              ],
              active: true,
            },
          }),
        );
        const before = ctx.ok(await ctx.fns.get({ path: `Patient/${id}` })).meta?.versionId;
        ctx.ok(
          await ctx.fns.put({
            path: `Patient/${id}`,
            headers: { Prefer: "return=representation" },
            body: { resourceType: "Patient", id, active: false },
          }),
        );
        const after = ctx.ok(await ctx.fns.get({ path: `Patient/${id}` })).meta?.versionId;
        if (!before || !after || before === after)
          throw Error("Version-aware setup requires two distinct Patient versions");
        const r = await ctx.fns.post({
          path: "",
          body: {
            resourceType: "Bundle",
            type: "transaction",
            entry: [
              {
                resource: { resourceType: "Patient", id, active: true },
                request: { method: "PUT", url: `Patient/${id}`, ifMatch: `W/"${before}"` },
              },
            ],
          },
        });
        await ctx.fns.matchGet(
          { path: `Patient/${id}` },
          { status: 200, body: { active: false, meta: { versionId: after } } },
        );
        ctx.match(r, {
          status: (s: number) => s >= 400 && s < 600,
          body: { resourceType: "OperationOutcome", issue: ctx.is.NotEmpty },
        });
      },
    },

    // ---------------------------------------------------------------- 3.1.0.7.1 Conditional delete
    "conditional-delete": {
      title: "[3.1.0.7.1] Conditional DELETE removes only the match",
      spec: "http.html#3.1.0.7.1",
      quote:
        "The conditional delete interaction allows a client to delete an existing resource based on some selection criteria, rather than by a specific logical id.",
      features: [
        "interaction:transaction",
        "caps:Patient.conditionalDelete",
        "search:Patient.identifier",
      ],
      test: async ctx => {
        const value = crypto.randomUUID();
        const target = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
              active: true,
            },
          }),
        ).id;
        const control = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [
                { system: "https://example.org/fhirtone/transaction", value: crypto.randomUUID() },
              ],
              active: true,
            },
          }),
        ).id;
        await ctx.fns.matchPost(
          {
            path: "",
            body: {
              resourceType: "Bundle",
              type: "transaction",
              entry: [
                {
                  request: {
                    method: "DELETE",
                    url: `Patient?identifier=${encodeURIComponent(`https://example.org/fhirtone/transaction|${value}`)}`,
                  },
                },
              ],
            },
          },
          {
            status: 200,
            body: { type: "transaction-response", entry: [{ response: { status: /^2\d\d\b/ } }] },
          },
        );
        await ctx.fns.matchGet({ path: `Patient/${target}` }, { status: { $enum: [404, 410] } });
        await ctx.fns.matchGet(
          { path: `Patient/${control}` },
          { status: 200, body: { id: control } },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.0.8.1 Conditional create
    "conditional-create": {
      title: "[3.1.0.8.1] ifNoneExist creates once, then preserves the original",
      spec: "http.html#ccreate",
      quote: [
        "The conditional create interaction allows a client to create a new resource only if some equivalent resource does not already exist on the server.",
        "One Match: The server ignores the post and returns 200 OK",
      ],
      features: [
        "interaction:transaction",
        "caps:Patient.conditionalCreate",
        "search:Patient.identifier",
      ],
      test: async ctx => {
        const value = crypto.randomUUID();
        const ifNoneExist = `identifier=${encodeURIComponent(`https://example.org/fhirtone/transaction|${value}`)}`;
        try {
          const created = await ctx.fns.matchPost(
            {
              path: "",
              body: {
                resourceType: "Bundle",
                type: "transaction",
                entry: [
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Patient",
                      identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                      active: true,
                    },
                    request: { method: "POST", url: "Patient", ifNoneExist },
                  },
                ],
              },
            },
            {
              status: 200,
              body: {
                resourceType: "Bundle",
                type: "transaction-response",
                entry: ctx.is.all(ctx.is.length(1), [{ response: { status: /^201(?:\s|$)/ } }]),
              },
            },
          );
          await ctx.fns.matchPost(
            {
              path: "",
              body: {
                resourceType: "Bundle",
                type: "transaction",
                entry: [
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Patient",
                      identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                      active: false,
                    },
                    request: { method: "POST", url: "Patient", ifNoneExist },
                  },
                ],
              },
            },
            {
              status: 200,
              body: {
                resourceType: "Bundle",
                type: "transaction-response",
                entry: ctx.is.all(ctx.is.length(1), [{ response: { status: /^200(?:\s|$)/ } }]),
              },
            },
          );
          ctx.match(
            await ctx.fns.find("Patient", `https://example.org/fhirtone/transaction|${value}`),
            ctx.is.all(ctx.is.length(1), [
              {
                id: ctx.fns.idOf(created.body.entry[0].response?.location, "Patient"),
                active: true,
              },
            ]),
          );
        } finally {
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${value}`);
        }
      },
    },

    "ambiguous-create": {
      title: "[3.1.0.8.1] Ambiguous ifNoneExist rejects the transaction",
      spec: "http.html#ccreate",
      quote:
        "Multiple matches: The server returns a 412 Precondition Failed error indicating the client's criteria were not selective enough",
      features: [
        "interaction:transaction",
        "caps:Patient.conditionalCreate",
        "search:Patient.identifier",
      ],
      test: async ctx => {
        const value = crypto.randomUUID();
        const a = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
              active: true,
            },
          }),
        ).id;
        const b = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
              active: true,
            },
          }),
        ).id;
        try {
          const r = await ctx.fns.post({
            path: "",
            body: {
              resourceType: "Bundle",
              type: "transaction",
              entry: [
                {
                  fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                  resource: {
                    resourceType: "Patient",
                    identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                    active: false,
                  },
                  request: {
                    method: "POST",
                    url: "Patient",
                    ifNoneExist: `identifier=${encodeURIComponent(`https://example.org/fhirtone/transaction|${value}`)}`,
                  },
                },
              ],
            },
          });
          ctx.match(
            await ctx.fns.find("Patient", `https://example.org/fhirtone/transaction|${value}`),
            ctx.is.unordered([
              { id: a, active: true },
              { id: b, active: true },
            ]),
          );
          ctx.match(r, {
            status: (s: number) => s >= 400 && s < 600,
            body: { resourceType: "OperationOutcome", issue: ctx.is.NotEmpty },
          });
        } finally {
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${value}`);
        }
      },
    },

    // ---------------------------------------------------------------- 3.1.0.11 batch/transaction
    "invalid-entry": {
      title: "[3.1.0.11] Transaction entry requires request",
      spec: "bundle.html#invs",
      quote: "entry.request mandatory for batch/transaction/history, otherwise prohibited",
      features: ["interaction:transaction"],
      test: async ctx => {
        const value = crypto.randomUUID();
        try {
          const r = await ctx.fns.post({
            path: "",
            body: {
              resourceType: "Bundle",
              type: "transaction",
              entry: [
                {
                  fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                  resource: {
                    resourceType: "Patient",
                    identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                    active: true,
                  },
                },
              ],
            },
          });
          ctx.match(
            await ctx.fns.find("Patient", `https://example.org/fhirtone/transaction|${value}`),
            ctx.is.length(0),
          );
          ctx.match(r, {
            status: (s: number) => s >= 400 && s < 600,
            body: { resourceType: "OperationOutcome", issue: ctx.is.NotEmpty },
          });
        } finally {
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${value}`);
        }
      },
    },

    // ---------------------------------------------------------------- 3.1.0.11.1 Batch Processing Rules
    "batch-reads": {
      title: "[3.1.0.11.1] Independent batch reads preserve entry order",
      spec: "http.html#brules",
      quote:
        "For a batch, there SHALL be no interdependencies between the different entries in the Bundle that cause change on the server.",
      fixtures: ["batch"],
      test: async ctx => {
        const a = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [
                { system: "https://example.org/fhirtone/transaction", value: crypto.randomUUID() },
              ],
              active: true,
            },
          }),
        ).id;
        const b = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [
                { system: "https://example.org/fhirtone/transaction", value: crypto.randomUUID() },
              ],
              active: true,
            },
          }),
        ).id;
        await ctx.fns.matchPost(
          {
            path: "",
            body: {
              resourceType: "Bundle",
              type: "batch",
              entry: [
                { request: { method: "GET", url: `Patient/${b}` } },
                { request: { method: "GET", url: `Patient/${a}` } },
              ],
            },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              type: "batch-response",
              entry: ctx.is.all(ctx.is.length(2), [
                {
                  response: { status: /^200(?:\s|$)/ },
                  resource: { resourceType: "Patient", id: b },
                },
                {
                  response: { status: /^200(?:\s|$)/ },
                  resource: { resourceType: "Patient", id: a },
                },
              ]),
            },
          },
        );
      },
    },

    "batch-mixed": {
      title: "[3.1.0.11.1] A 404 in a batch neither rolls back nor skips independent creates",
      spec: "http.html#brules",
      quote:
        "For a batch, there SHALL be no interdependencies between the different entries in the Bundle that cause change on the server.",
      fixtures: ["batch"],
      test: async ctx => {
        const a = crypto.randomUUID(),
          b = crypto.randomUUID();
        try {
          const r = await ctx.fns.matchPost(
            {
              path: "",
              body: {
                resourceType: "Bundle",
                type: "batch",
                entry: [
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Patient",
                      identifier: [
                        { system: "https://example.org/fhirtone/transaction", value: a },
                      ],
                      active: true,
                    },
                    request: { method: "POST", url: "Patient" },
                  },
                  { request: { method: "GET", url: `Patient/${crypto.randomUUID()}` } },
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Patient",
                      identifier: [
                        { system: "https://example.org/fhirtone/transaction", value: b },
                      ],
                      active: true,
                    },
                    request: { method: "POST", url: "Patient" },
                  },
                ],
              },
            },
            {
              status: 200,
              body: {
                resourceType: "Bundle",
                type: "batch-response",
                entry: ctx.is.all(ctx.is.length(3), [
                  { response: { status: /^201(?:\s|$)/ } },
                  { response: { status: /^404(?:\s|$)/ } },
                  { response: { status: /^201(?:\s|$)/ } },
                ]),
              },
            },
          );
          await ctx.fns.matchGet(
            { path: `Patient/${ctx.fns.idOf(r.body.entry[0].response?.location, "Patient")}` },
            {
              status: 200,
              body: {
                identifier: [{ system: "https://example.org/fhirtone/transaction", value: a }],
              },
            },
          );
          await ctx.fns.matchGet(
            { path: `Patient/${ctx.fns.idOf(r.body.entry[2].response?.location, "Patient")}` },
            {
              status: 200,
              body: {
                identifier: [{ system: "https://example.org/fhirtone/transaction", value: b }],
              },
            },
          );
        } finally {
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${a}`);
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${b}`);
        }
      },
    },

    // ---------------------------------------------------------------- 3.1.0.11.2 Transaction Processing Rules
    empty: {
      title: "[3.1.0.11.2] Empty transaction succeeds",
      spec: "http.html#trules",
      quote: {
        text: "For a transaction, servers SHALL either accept all actions and return a 200 OK, along with a response bundle (see below), or reject all resources and return an HTTP 400 or 500 type response.",
        spec: "http.html#transaction",
      },
      features: ["interaction:transaction"],
      test: async ctx => {
        await ctx.fns.matchPost(
          { path: "", body: { resourceType: "Bundle", type: "transaction" } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              type: "transaction-response",
              entry: ctx.is.oneOf(ctx.is.Nil, ctx.is.length(0)),
            },
          },
        );
      },
    },

    "forward-reference": {
      title: "[3.1.0.11.2] Forward URN is rewritten; existing reference is preserved",
      spec: "http.html#trules",
      quote: [
        "When the server assigns a new id to any resource in the bundle which has a POST method as part of the processing rules above, it SHALL also update any references to that resource in the same bundle as they are processed (see about Ids in a bundle).",
        "References to resources that are not part of the bundle are left untouched.",
      ],
      features: ["interaction:transaction"],
      test: async ctx => {
        const existing = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [
                { system: "https://example.org/fhirtone/transaction", value: crypto.randomUUID() },
              ],
              active: true,
            },
          }),
        ).id;
        const patient = crypto.randomUUID(),
          observation = crypto.randomUUID();
        const patientUrn = `urn:uuid:${crypto.randomUUID()}`;
        try {
          // the Observation comes first and refers forward to the Patient created after it
          const r = await ctx.fns.matchPost(
            {
              path: "",
              body: {
                resourceType: "Bundle",
                type: "transaction",
                entry: [
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Observation",
                      status: "final",
                      code: {
                        coding: [
                          { system: "http://loinc.org", code: "8867-4", display: "Heart rate" },
                        ],
                      },
                      valueQuantity: {
                        value: 72,
                        unit: "/min",
                        system: "http://unitsofmeasure.org",
                        code: "/min",
                      },
                      identifier: [
                        { system: "https://example.org/fhirtone/transaction", value: observation },
                      ],
                      subject: { reference: patientUrn },
                      performer: [{ reference: `Patient/${existing}` }],
                    },
                    request: { method: "POST", url: "Observation" },
                  },
                  {
                    fullUrl: patientUrn,
                    resource: {
                      resourceType: "Patient",
                      identifier: [
                        { system: "https://example.org/fhirtone/transaction", value: patient },
                      ],
                      active: true,
                    },
                    request: { method: "POST", url: "Patient" },
                  },
                ],
              },
            },
            {
              status: 200,
              body: {
                resourceType: "Bundle",
                type: "transaction-response",
                entry: ctx.is.all(ctx.is.length(2), [
                  { response: { status: /^201(?:\s|$)/ } },
                  { response: { status: /^201(?:\s|$)/ } },
                ]),
              },
            },
          );
          const patientId = ctx.fns.idOf(r.body.entry[1].response?.location, "Patient");
          await ctx.fns.matchGet(
            {
              path: `Observation/${ctx.fns.idOf(r.body.entry[0].response?.location, "Observation")}`,
            },
            {
              status: 200,
              body: {
                identifier: [
                  { system: "https://example.org/fhirtone/transaction", value: observation },
                ],
                subject: {
                  reference: new RegExp(`(?:^|/)Patient/${patientId.replaceAll(".", "\\.")}$`),
                }, // relative or absolute
                performer: [{ reference: `Patient/${existing}` }],
              },
            },
          );
        } finally {
          await ctx.fns.clean(
            "Observation",
            `https://example.org/fhirtone/transaction|${observation}`,
          );
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${patient}`);
        }
      },
    },

    "read-after-update": {
      title: "[3.1.0.11.2] GET listed first sees the PUT result",
      spec: "http.html#trules",
      quote: "Process any PUT or PATCH interactions Process any GET or HEAD interactions",
      features: ["interaction:transaction"],
      test: async ctx => {
        const { id } = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [
                { system: "https://example.org/fhirtone/transaction", value: crypto.randomUUID() },
              ],
              active: true,
            },
          }),
        );
        await ctx.fns.matchPost(
          {
            path: "",
            body: {
              resourceType: "Bundle",
              type: "transaction",
              entry: [
                { request: { method: "GET", url: `Patient/${id}` } },
                {
                  resource: { resourceType: "Patient", id, active: false },
                  request: { method: "PUT", url: `Patient/${id}` },
                },
              ],
            },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              type: "transaction-response",
              entry: ctx.is.all(ctx.is.length(2), [
                {
                  response: { status: /^200(?:\s|$)/ },
                  resource: { resourceType: "Patient", id, active: false },
                },
                { response: { status: /^200(?:\s|$)/ } },
              ]),
            },
          },
        );
      },
    },

    "delete-before-create": {
      title: "[3.1.0.11.2] DELETE precedes conditional POST even when listed last",
      spec: "http.html#trules",
      quote: "Process any DELETE interactions Process any POST interactions",
      features: [
        "interaction:transaction",
        "caps:Patient.conditionalCreate",
        "search:Patient.identifier",
      ],
      test: async ctx => {
        const value = crypto.randomUUID();
        const old = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
              active: true,
            },
          }),
        ).id;
        try {
          await ctx.fns.matchPost(
            {
              path: "",
              body: {
                resourceType: "Bundle",
                type: "transaction",
                entry: [
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Patient",
                      identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                      active: false,
                    },
                    request: {
                      method: "POST",
                      url: "Patient",
                      ifNoneExist: `identifier=${encodeURIComponent(`https://example.org/fhirtone/transaction|${value}`)}`,
                    },
                  },
                  { request: { method: "DELETE", url: `Patient/${old}` } },
                ],
              },
            },
            {
              status: 200,
              body: {
                type: "transaction-response",
                entry: [{ response: { status: /^201\b/ } }, { response: { status: /^2\d\d\b/ } }],
              },
            },
          );
          await ctx.fns.matchGet({ path: `Patient/${old}` }, { status: { $enum: [404, 410] } });
          ctx.match(
            await ctx.fns.find("Patient", `https://example.org/fhirtone/transaction|${value}`),
            ctx.is.all(ctx.is.length(1), [{ active: false }]),
          );
        } finally {
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${value}`);
        }
      },
    },

    "create-before-update": {
      title: "[3.1.0.11.2] Conditional PUT cannot update the identity just created by POST",
      spec: "http.html#trules",
      quote:
        "If any resource identities (including resolved identities from conditional update/delete) overlap in steps 1-3, then the transaction SHALL fail.",
      features: [
        "interaction:transaction",
        "caps:Patient.conditionalUpdate",
        "search:Patient.identifier",
      ],
      test: async ctx => {
        const value = crypto.randomUUID();
        try {
          // PUT first would create a second Patient. In the mandated order it resolves to
          // the POST's identity, so R4 requires rejection and neither write may persist.
          const r = await ctx.fns.post({
            path: "",
            body: {
              resourceType: "Bundle",
              type: "transaction",
              entry: [
                {
                  fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                  resource: {
                    resourceType: "Patient",
                    identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                    active: false,
                  },
                  request: {
                    method: "PUT",
                    url: `Patient?identifier=${encodeURIComponent(`https://example.org/fhirtone/transaction|${value}`)}`,
                  },
                },
                {
                  fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                  resource: {
                    resourceType: "Patient",
                    identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                    active: true,
                  },
                  request: { method: "POST", url: "Patient" },
                },
              ],
            },
          });
          ctx.match(r, {
            status: (s: number) => s >= 400 && s < 600,
            body: { resourceType: "OperationOutcome", issue: ctx.is.NotEmpty },
          });
          ctx.match(
            await ctx.fns.find("Patient", `https://example.org/fhirtone/transaction|${value}`),
            ctx.is.length(0),
          );
        } finally {
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${value}`);
        }
      },
    },

    rollback: {
      title: "[3.1.0.11.2] Failed read rolls back a valid update",
      spec: "http.html#trules",
      quote: {
        text: "For a transaction, servers SHALL either accept all actions and return a 200 OK, along with a response bundle (see below), or reject all resources and return an HTTP 400 or 500 type response.",
        spec: "http.html#transaction",
      },
      features: ["interaction:transaction"],
      test: async ctx => {
        const { id } = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [
                { system: "https://example.org/fhirtone/transaction", value: crypto.randomUUID() },
              ],
              active: true,
            },
          }),
        );
        // a valid update, then a read of a Patient that does not exist
        await ctx.fns.matchPost(
          {
            path: "",
            body: {
              resourceType: "Bundle",
              type: "transaction",
              entry: [
                {
                  resource: { resourceType: "Patient", id, active: false },
                  request: { method: "PUT", url: `Patient/${id}` },
                },
                { request: { method: "GET", url: `Patient/${crypto.randomUUID()}` } },
              ],
            },
          },
          {
            status: (s: number) => s >= 400 && s < 600,
            body: { resourceType: "OperationOutcome", issue: ctx.is.NotEmpty },
          },
        );
        await ctx.fns.matchGet({ path: `Patient/${id}` }, { status: 200, body: { active: true } });
      },
    },

    "overlapping-writes": {
      title: "[3.1.0.11.2] Two writes to the same identity fail atomically",
      spec: "http.html#trules",
      quote:
        "If any resource identities (including resolved identities from conditional update/delete) overlap in steps 1-3, then the transaction SHALL fail.",
      features: ["interaction:transaction"],
      test: async ctx => {
        const { id } = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [
                { system: "https://example.org/fhirtone/transaction", value: crypto.randomUUID() },
              ],
              active: true,
            },
          }),
        );
        await ctx.fns.matchPost(
          {
            path: "",
            body: {
              resourceType: "Bundle",
              type: "transaction",
              entry: [
                {
                  resource: { resourceType: "Patient", id, active: false },
                  request: { method: "PUT", url: `Patient/${id}` },
                },
                {
                  resource: { resourceType: "Patient", id, active: false },
                  request: { method: "PUT", url: `Patient/${id}` },
                },
              ],
            },
          },
          {
            status: (s: number) => s >= 400 && s < 600,
            body: { resourceType: "OperationOutcome", issue: ctx.is.NotEmpty },
          },
        );
        await ctx.fns.matchGet({ path: `Patient/${id}` }, { status: 200, body: { active: true } });
      },
    },

    "conditional-reference": {
      title: "[3.1.0.11.2] Search reference resolves to its one Patient",
      spec: "http.html#trules",
      quote:
        "if there is a single match, the server replaces the search URI with a reference to the matching resource",
      features: ["interaction:transaction", "search:Patient.identifier"],
      test: async ctx => {
        const value = crypto.randomUUID(),
          observation = crypto.randomUUID();
        const { id } = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
              active: true,
            },
          }),
        );
        try {
          const r = await ctx.fns.matchPost(
            {
              path: "",
              body: {
                resourceType: "Bundle",
                type: "transaction",
                entry: [
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Observation",
                      status: "final",
                      code: {
                        coding: [
                          { system: "http://loinc.org", code: "8867-4", display: "Heart rate" },
                        ],
                      },
                      valueQuantity: {
                        value: 72,
                        unit: "/min",
                        system: "http://unitsofmeasure.org",
                        code: "/min",
                      },
                      identifier: [
                        { system: "https://example.org/fhirtone/transaction", value: observation },
                      ],
                      subject: {
                        reference: `Patient?identifier=${encodeURIComponent(`https://example.org/fhirtone/transaction|${value}`)}`,
                      },
                    },
                    request: { method: "POST", url: "Observation" },
                  },
                ],
              },
            },
            {
              status: 200,
              body: {
                resourceType: "Bundle",
                type: "transaction-response",
                entry: ctx.is.all(ctx.is.length(1), [{ response: { status: /^201(?:\s|$)/ } }]),
              },
            },
          );
          await ctx.fns.matchGet(
            {
              path: `Observation/${ctx.fns.idOf(r.body.entry[0].response?.location, "Observation")}`,
            },
            {
              status: 200,
              body: {
                subject: { reference: new RegExp(`(?:^|/)Patient/${id.replaceAll(".", "\\.")}$`) },
              }, // relative or absolute
            },
          );
        } finally {
          await ctx.fns.clean(
            "Observation",
            `https://example.org/fhirtone/transaction|${observation}`,
          );
        }
      },
    },

    "missing-reference-match": {
      title: "[3.1.0.11.2] Unmatched search reference rejects the transaction",
      spec: "http.html#trules",
      quote:
        "if there are no matches, or multiple matches, the transaction fails, and an error is returned to the user",
      features: ["interaction:transaction", "search:Patient.identifier"],
      test: async ctx => {
        const observation = crypto.randomUUID();
        try {
          // no Patient carries this identifier
          const r = await ctx.fns.post({
            path: "",
            body: {
              resourceType: "Bundle",
              type: "transaction",
              entry: [
                {
                  fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                  resource: {
                    resourceType: "Observation",
                    status: "final",
                    code: {
                      coding: [
                        { system: "http://loinc.org", code: "8867-4", display: "Heart rate" },
                      ],
                    },
                    valueQuantity: {
                      value: 72,
                      unit: "/min",
                      system: "http://unitsofmeasure.org",
                      code: "/min",
                    },
                    identifier: [
                      { system: "https://example.org/fhirtone/transaction", value: observation },
                    ],
                    subject: {
                      reference: `Patient?identifier=${encodeURIComponent(`https://example.org/fhirtone/transaction|${crypto.randomUUID()}`)}`,
                    },
                  },
                  request: { method: "POST", url: "Observation" },
                },
              ],
            },
          });
          ctx.match(
            await ctx.fns.find(
              "Observation",
              `https://example.org/fhirtone/transaction|${observation}`,
            ),
            ctx.is.length(0),
          );
          ctx.match(r, {
            status: (s: number) => s >= 400 && s < 600,
            body: { resourceType: "OperationOutcome", issue: ctx.is.NotEmpty },
          });
        } finally {
          await ctx.fns.clean(
            "Observation",
            `https://example.org/fhirtone/transaction|${observation}`,
          );
        }
      },
    },

    // ---------------------------------------------------------------- 3.1.0.11.3 Batch/Transaction Response
    "created-metadata": {
      title: "[3.1.0.11.3] Created entry identifies the stored resource and version",
      spec: "http.html#transaction-response",
      quote:
        "Each entry element SHALL contain a response element which details the outcome of processing the entry - the HTTP status code, and the location and ETag header values, which are used for identifying and versioning the resources.",
      features: ["interaction:transaction"],
      test: async ctx => {
        const value = crypto.randomUUID();
        try {
          const r = await ctx.fns.matchPost(
            {
              path: "",
              body: {
                resourceType: "Bundle",
                type: "transaction",
                entry: [
                  {
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: {
                      resourceType: "Patient",
                      identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
                      active: true,
                    },
                    request: { method: "POST", url: "Patient" },
                  },
                ],
              },
            },
            {
              status: 200,
              body: {
                resourceType: "Bundle",
                type: "transaction-response",
                entry: ctx.is.all(ctx.is.length(1), [{ response: { status: /^201(?:\s|$)/ } }]),
              },
            },
          );
          const response = r.body.entry[0].response;
          const id = ctx.fns.idOf(response?.location, "Patient");
          const stored = await ctx.fns.matchGet(
            { path: `Patient/${id}` },
            {
              status: 200,
              body: {
                id,
                identifier: [{ system: "https://example.org/fhirtone/transaction", value }],
              },
            },
          );
          const version = stored.body?.meta?.versionId;
          if (version) ctx.match(response, { etag: { $enum: [`W/"${version}"`, `"${version}"`] } });
        } finally {
          await ctx.fns.clean("Patient", `https://example.org/fhirtone/transaction|${value}`);
        }
      },
    },
  },
});
